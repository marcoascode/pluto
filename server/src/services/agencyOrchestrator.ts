/**
 * 0.18.39 · 0.18.63 · Agência Autônoma — executor do Orquestrador (job agency.orchestrator, a cada 15 min).
 *
 * 0.18.63 · teste de LP de uma semana (antes: uma campanha por LP; se ela fosse encerrada, a LP ficava de lado).
 * Para cada site "Em operação", a partir da data de início:
 *  1. confere o checklist da Fase 0, as travas do Guardião de risco, a conta de anúncio na sincronização da Meta do Pluto
 *     e o teto mensal de IA;
 *  2. julga os testes de LP cuja janela terminou (lpTests.ts): ROI da LP ≥ ROI mínimo do site → aprovada; abaixo →
 *     descartada (não recebe mais campanhas);
 *  3. só na véspera de um dia de campanha (0.18.66; Skill: workDays = dias em que as campanhas COMEÇAM, padrão segunda a
 *     sexta → o Orquestrador trabalha de domingo a quinta e cada campanha começa no dia seguinte, às 00:00 do site):
 *     a. LPs novas: garante lpsPerWorkday LP(s) nova(s) por dia (padrão 1), pedindo pauta à Pesquisa de palavras-chave;
 *     b. campanhas: para cada LP em teste dentro da janela (testDays, padrão 7, contados do início da primeira campanha), abre UMA
 *        tarefa "Novo teste" por dia para a próxima variante com o bloco rewarded ativo na Publeno (cada variante = um
 *        gatilho diferente: quiz de 1/2/3 perguntas, Elemento Customizado ou Elemento próprio). O Gestor de mídia cria
 *        a campanha com criativos novos, diferentes dos das campanhas anteriores da mesma LP. maxNewTestsPerDay limita o
 *        total de campanhas novas por dia no site.
 *
 * 0.18.81 · Uma campanha por PÁGINA do teste (a LP, com o A/B da Publeno, e a página do Elemento próprio), e não uma por
 * dia: a primeira campanha de cada página abre no primeiro dia de campanha em que o bloco dela está ativo (uma campanha
 * nova por LP por dia; a LP espera o A/B da Publeno estar no ar); campanha NOVA para a mesma página só quando o
 * Otimizador encerrou a anterior (todos os criativos pausados pelas regras: ação end_campaign) e nenhuma campanha da
 * página (nem cópia de escala) segue ativa, num dia de campanha dentro da janela do teste.
 *
 * O Orquestrador não chama a IA: as decisões são regras sobre os dados do Pluto. Tudo o que decide vai para
 * arb_agent_events (Atividade dos agentes).
 */
import { config } from '../config.js';
import { one, q } from '../db.js';
import { addDays, today } from '../lib/dates.js';
import { checklist } from './agencyChecks.js';
import { activeSites, agentEvent, aiSpendThisMonth, COPY_ACTIONS_SQL, ddmm, skillParams, syncedMetaAccount, type AgentSite, holdText } from './agencyAgents.js';
import { decideLpTests, LEGACY_VARIANT_SQL, variantLabel, weekday } from './lpTests.js';
import type { JobResult } from './sync/index.js';
import type { MediaBuyerParams } from './agencyMediaBuyer.js';
import { campaignSpecs, CYCLE_DEFAULTS, insertCampaignTasks, runLpCycle } from './lpCycles.js';

export interface OrchestratorParams {
  /** 0.18.63 · LPs novas por dia útil */
  lpsPerWorkday: number;
  /** 0.18.63 · dias da janela de teste de cada LP, contados da primeira campanha */
  testDays: number;
  /** 0.18.63 · dias de início das campanhas (0 = domingo … 6 = sábado); 0.18.66: o trabalho é na véspera */
  workDays: number[];
  /** teto de campanhas de teste novas por dia no site (todas as LPs) */
  maxNewTestsPerDay: number;
  /** até a 0.18.62: tamanho do portfólio; ignorado desde o teste de LP de uma semana */
  targetActiveTests?: number;
  /** 0.18.88 · produção de LPs: diária (padrão) ou em ciclos (lpCycles.ts) */
  lpMode?: 'daily' | 'cycle'; lpsPerCycle?: number; cycleDays?: number; onCycleEnd?: 'ask' | 'keep' | 'new';
}
export const ORCHESTRATOR_DEFAULTS: OrchestratorParams = { lpsPerWorkday: 1, testDays: 7, workDays: [1, 2, 3, 4, 5], maxNewTestsPerDay: 10 };
const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Categorias especiais da Meta por nicho: vagas de emprego declaram "Emprego". */
export const nicheSpecialCategories = (niche: string): string[] => (niche === 'jobs' ? ['EMPLOYMENT'] : []);

const TZ = config.appTz.replace(/[^A-Za-z0-9_/+-]/g, '');

export async function runAgencyOrchestrator(): Promise<JobResult> {
  const sites = await activeSites();
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência em operação' };
  const { params, version, invalid } = await skillParams<OrchestratorParams>('orchestrator');
  const p: OrchestratorParams = { ...ORCHESTRATOR_DEFAULTS, ...params };
  if (invalid.length) await agentEvent(null, 'orchestrator', 'warn', `Parâmetros da Skill Orquestrador (v${version}) inválidos, usando os padrões: ${invalid.join('; ')}`, { dedupeKey: 'params', everyHours: 24 });
  // 0.18.88 · campanhas por LP: estratégia ativa do Gestor de mídia (uma campanha ou o par CBO + ABO)
  const mb = (await skillParams<MediaBuyerParams>('media-buyer')).params;

  const notes: string[] = [];
  let failed = 0;
  for (const site of sites) {
    try {
      notes.push(`${site.hostname}: ${await orchestrateSite(site, p, mb)}`);
    } catch (e) {
      failed++;
      const msg = (e as Error).message;
      notes.push(`${site.hostname}: erro (${msg})`);
      await agentEvent(site.id, 'orchestrator', 'error', `Falha ao orquestrar o site: ${msg}`, { dedupeKey: 'crash', everyHours: 6 }).catch(() => {});
    }
  }
  return { status: failed === sites.length ? 'failed' : 'success', message: notes.join(' · ').slice(0, 500) };
}

async function orchestrateSite(site: AgentSite, p: OrchestratorParams, mb: Partial<MediaBuyerParams>): Promise<string> {
  const day = today();
  if (!site.operation_start_date) {
    await agentEvent(site.id, 'orchestrator', 'warn', 'Site em operação sem data de início: defina a data no cadastro.', { dedupeKey: 'no-start', everyHours: 24 });
    return 'sem data de início';
  }
  if (site.operation_start_date > day) {
    await agentEvent(site.id, 'orchestrator', 'info', `Aguardando o início da operação em ${ddmm(site.operation_start_date)}.`, { dedupeKey: 'waiting-start', everyHours: 24 });
    return `aguardando ${ddmm(site.operation_start_date)}`;
  }

  // 1 · testes de LP cuja janela terminou: decididos mesmo com trava ou teto de IA (decidir não gasta nada)
  const decided = await decideLpTests(site);
  const notes: string[] = decided ? [`${decided} teste(s) de LP decidido(s)`] : [];

  // 2 · travas
  const items = await checklist(site);
  const left = items.filter((i) => i.status !== 'ok');
  if (left.length) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Checklist da Fase 0 com pendências, nenhuma LP ou campanha nova aberta: ${left.map((i) => `${i.label} (${i.message})`).join('; ')}`, { dedupeKey: 'checklist', everyHours: 6 });
    return [...notes, 'checklist com pendências'].join('; ');
  }
  const hold = holdText(site.risk_holds);
  if (hold) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Site travado pelo Guardião de risco, nenhuma LP ou campanha nova aberta: ${hold}.`, { dedupeKey: 'risk-hold', everyHours: 6 });
    return [...notes, 'travado pelo Guardião de risco'].join('; ');
  }
  const account = await syncedMetaAccount(site.meta_ad_account_id);
  if (!account) {
    await agentEvent(site.id, 'orchestrator', 'error',
      `A conta de anúncio act_${site.meta_ad_account_id} não está na sincronização da Meta do Pluto (Integrações → Contas). Sem ela o Otimizador não enxerga custo nem receita das campanhas, então nenhuma campanha nova é aberta.`,
      { dedupeKey: 'account-not-synced', everyHours: 6 });
    return [...notes, 'conta de anúncio fora da sincronização'].join('; ');
  }
  const cap = site.ai_monthly_cap_usd;
  const spent = await aiSpendThisMonth(site.id);
  const capReached = cap != null && cap > 0 && spent >= cap;
  if (capReached) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Teto mensal de IA atingido (US$ ${spent.toFixed(2)} de US$ ${cap!.toFixed(2)}): nenhuma LP ou campanha nova é aberta até o mês virar ou o teto subir.`, { dedupeKey: 'ai-cap', everyHours: 12 });
    return [...notes, 'teto de IA atingido'].join('; ');
  }

  // 0.18.88 · estratégia de ciclos: lpsPerCycle LPs de uma vez a cada cycleDays dias (lpCycles.ts), sem a cadência diária
  if (p.lpMode === 'cycle') {
    const cfg = { lpsPerCycle: p.lpsPerCycle ?? CYCLE_DEFAULTS.lpsPerCycle, cycleDays: p.cycleDays ?? CYCLE_DEFAULTS.cycleDays, onCycleEnd: p.onCycleEnd ?? CYCLE_DEFAULTS.onCycleEnd };
    notes.push(await runLpCycle(site, { cfg, mb, specialAdCategories: nicheSpecialCategories(site.niche) }));
    return notes.filter(Boolean).join('; ');
  }

  // 3 · cadência (0.18.66): na véspera de um dia de campanha. Padrão: trabalha de domingo a quinta, campanhas de segunda a sexta
  const next = addDays(day, 1);
  if (!p.workDays.includes(weekday(next))) return [...notes, `${WEEKDAY[weekday(day)]}: amanhã (${WEEKDAY[weekday(next)]}) não começa campanha, nada aberto`].join('; ');
  notes.push(await requestLps(site, p, day));
  notes.push(await openCampaigns(site, p, day, mb));
  return notes.filter(Boolean).join('; ');
}

/** 3a · LPs novas do dia: pede pauta à Pesquisa de palavras-chave até completar lpsPerWorkday (LPs já pedidas hoje contam). */
async function requestLps(site: AgentSite, p: OrchestratorParams, day: string): Promise<string> {
  if (p.lpsPerWorkday <= 0) return '';
  const r = await one<{ asked: number; open: number }>(`
    SELECT COALESCE(sum(CASE WHEN t.created_at >= (date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}') THEN GREATEST(1, COALESCE((t.payload->>'needed')::int, 1)) ELSE 0 END), 0)::int AS asked,
           count(*) FILTER (WHERE t.status IN ('pending', 'in_progress', 'review'))::int AS open
      FROM arb_tasks t WHERE t.site_id = $1 AND t.kind = 'new_topic'`, [site.id]);
  const missing = p.lpsPerWorkday - (r?.asked ?? 0);
  if (missing <= 0) return `LP(s) do dia já pedida(s)`;
  if ((r?.open ?? 0) > 0) return 'pesquisa de pauta em andamento';
  const ins = await one<{ id: string }>(`
    INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key) VALUES ($1, 'keyword-research', 'new_topic', $2, $3, 'topic')
    ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
    [site.id, `Nova pauta para ${site.hostname} (${ddmm(day)})`, JSON.stringify({ niche: site.niche, languages: site.languages, countries: site.target_geos, needed: missing })]);
  if (ins) await agentEvent(site.id, 'orchestrator', 'action', `LP(s) nova(s) do dia ${ddmm(day)}: pedido de ${missing} pauta(s) à Pesquisa de palavras-chave (tarefa #${ins.id}). Meta: ${p.lpsPerWorkday} LP nova por dia, na véspera de cada dia de campanha.`);
  // 0.18.74: dispara o job de conteúdo na hora (pauta → LP), sem esperar a próxima rodada de 15 min; import dinâmico evita ciclo
  if (ins) await import('./sync/index.js').then((m) => m.requestRun('agency.content')).catch((e) => console.error('[agency.orchestrator] disparo do conteúdo', (e as Error).message));
  return ins ? `${missing} pauta(s) pedida(s)` : '';
}

interface TestRow { id: string; title: string; lp_url: string; started_on: string | null; ends_on: string | null; today_opened: number }
interface VariantRow { id: string; seq: number; trigger: 'quiz' | 'element_custom' | 'element_custom_user'; quiz_questions: number | null; lp_url: string; lp_path: string; campaigns: number; relaunch: boolean }

/**
 * 3b · campanhas das LPs em teste, para começar amanhã (0.18.81): a 1ª de cada página com o bloco ativo, e uma nova para
 * a página cuja campanha o Otimizador encerrou (sem outra campanha ativa dela). No máximo uma campanha nova por LP por dia.
 */
async function openCampaigns(site: AgentSite, p: OrchestratorParams, day: string, mb: Partial<MediaBuyerParams>): Promise<string> {
  const tests = await q<TestRow>(`
    SELECT t.id::text, t.title, t.lp_url, t.started_on::text, t.ends_on::text,
           (SELECT count(*) FROM arb_lp_variants v WHERE v.test_id = t.id AND v.launched_on = $2::date)::int AS today_opened
      FROM arb_lp_tests t
     WHERE t.site_id = $1 AND t.status = 'testing' AND (t.ends_on IS NULL OR t.ends_on >= $3::date)
     ORDER BY t.started_on NULLS LAST, t.id`, [site.id, day, addDays(day, 1)]);
  if (!tests.length) return 'nenhuma LP em teste';
  const opened = await one<{ n: number }>(`SELECT count(*)::int AS n FROM arb_lp_variants v WHERE v.site_id = $1 AND v.launched_on = $2::date`, [site.id, day]);
  let budget = p.maxNewTestsPerDay - (opened?.n ?? 0);
  let n = 0;
  const waiting: string[] = [];
  for (const t of tests) {
    if (t.today_opened > 0) continue;
    if (budget <= 0) {
      await agentEvent(site.id, 'orchestrator', 'info', `Limite de ${p.maxNewTestsPerDay} campanha(s) de teste nova(s) por dia atingido: as LPs restantes recebem a campanha do dia no próximo dia de trabalho.`, { dedupeKey: 'daily-limit', everyHours: 24 });
      break;
    }
    // página pronta sem campanha (bloco ativo; a LP espera o A/B da Publeno sair do preparo) ou página cuja campanha o
    // Otimizador encerrou e que não tem outra campanha ativa (nem cópia de escala)
    const v = await one<VariantRow>(`
      WITH camp AS (
        SELECT v.id AS vid, tk.id AS task_id, tk.result->>'metaCampaignId' AS ext FROM arb_lp_variants v JOIN arb_tasks tk
            ON tk.kind = 'new_test' AND tk.payload->>'variantId' = v.id::text WHERE v.test_id = $1 AND tk.result ? 'metaCampaignId')
      SELECT v.id::text, v.seq, v.trigger, v.quiz_questions, v.lp_url, v.lp_path, v.campaigns, (v.status = 'launched') AS relaunch
        FROM arb_lp_variants v JOIN arb_rewarded_blocks b ON b.id = v.block_id
       WHERE v.test_id = $1 AND b.status = 'active' AND v.retired_at IS NULL AND NOT ${LEGACY_VARIANT_SQL} AND (
         (v.status = 'created' AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.lp_test_id = $1 AND r.status = 'preparing' AND v.seq = 1))
         OR (v.status = 'launched'
             AND EXISTS (SELECT 1 FROM arb_tasks tk JOIN arb_optimizer_actions x ON x.meta_campaign_id = tk.result->>'metaCampaignId'
                          WHERE tk.id = v.task_id AND x.action = 'end_campaign' AND x.status = 'ok')
             AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.platform = 'meta' AND c.status = 'ENABLED'
                              AND c.external_id IN (SELECT ext FROM camp WHERE vid = v.id
                                                    UNION SELECT x.budget_object_id FROM arb_optimizer_actions x
                                                     WHERE x.action IN ${COPY_ACTIONS_SQL} AND x.status = 'ok' AND x.meta_campaign_id IN (SELECT ext FROM camp WHERE vid = v.id)))
             AND NOT EXISTS (SELECT 1 FROM arb_tasks tk WHERE tk.id = v.task_id AND tk.status IN ('pending', 'in_progress', 'review'))))
       ORDER BY (v.status = 'launched'), v.seq LIMIT 1`, [t.id]);
    if (!v) {
      const pendingFirst = await one(`SELECT 1 FROM arb_lp_variants v WHERE v.test_id = $1 AND v.status IN ('pending', 'created', 'failed') AND v.retired_at IS NULL AND NOT ${LEGACY_VARIANT_SQL} LIMIT 1`, [t.id]);
      if (pendingFirst) waiting.push(t.title);
      continue;
    }
    // a campanha começa amanhã; a janela do teste conta do início da primeira campanha (0.18.66)
    const start = { date: addDays(day, 1), time: site.campaign_start_time };
    const startedOn = t.started_on ?? start.date;
    const endsOn = t.ends_on ?? addDays(startedOn, p.testDays - 1);
    const testDay = Math.round((Date.parse(`${start.date}T12:00:00Z`) - Date.parse(`${startedOn}T12:00:00Z`)) / 86_400_000) + 1;
    const label = `${v.seq === 1 ? 'LP (A/B do rewarded)' : variantLabel(v.trigger, v.quiz_questions)}${v.relaunch ? ` · campanha ${v.campaigns + 1}` : ''}`;
    const payload = {
      lpPath: v.lp_path, lpUrl: v.lp_url, adAccountId: site.meta_ad_account_id, pageId: site.meta_page_id, pixelId: site.meta_pixel_id,
      dailyBudgetBrl: site.test_budget_brl, start, endDate: null, countries: site.target_geos, languages: site.languages,
      specialAdCategories: nicheSpecialCategories(site.niche), minRoiPct: site.min_roi_pct,
      lpTestId: t.id, variantId: v.id, variantSeq: v.seq, variantLabel: label, testDay, testDays: p.testDays,
    };
    // 0.18.88: uma campanha, ou o par CBO + ABO (eventos alternados pela LP: o ID do teste decide a vez)
    const specs = campaignSpecs(mb, site.test_budget_brl, Number(t.id));
    const made = await insertCampaignTasks(site.id, payload, specs, `Novo teste: ${site.hostname}${v.lp_path || '/'} · dia ${testDay} · ${label}`, `lpv:${v.id}${v.campaigns > 0 ? `:${v.campaigns + 1}` : ''}`);
    const ins = made.ids.length ? { id: made.ids[0] } : null;
    if (!ins) continue;
    await q(`UPDATE arb_lp_variants SET status = 'launched', task_id = $2, launched_on = $3::date, campaigns = campaigns + 1, updated_at = now() WHERE id = $1`, [v.id, ins.id, day]);
    if (!t.started_on) await q(`UPDATE arb_lp_tests SET started_on = $2::date, ends_on = $3::date, updated_at = now() WHERE id = $1`, [t.id, startedOn, endsOn]);
    budget--; n++;
    await agentEvent(site.id, 'orchestrator', 'action',
      `${v.relaunch ? `Campanha nova (a anterior foi encerrada pelo Otimizador)` : 'Campanha'} do dia ${testDay}/${p.testDays} da LP "${t.title}": página ${v.seq} (${label}, ${v.lp_path}), ${made.labels.join(' e ')}, início em ${ddmm(start.date)} às ${start.time}${payload.specialAdCategories.length ? ', categoria especial Emprego' : ''}. Teste até ${ddmm(endsOn)}. Tarefa(s) #${made.ids.join(', #')} para o Gestor de mídia.`,
      { data: { taskId: ins.id, ...payload } });
  }
  if (waiting.length) {
    await agentEvent(site.id, 'orchestrator', 'warn',
      `${waiting.length} LP(s) em teste com página ainda sem campanha esperando o bloco rewarded ativo na Publeno (ou o A/B da Publeno sair do preparo): ${waiting.slice(0, 5).map((x) => `"${x}"`).join(', ')}${waiting.length > 5 ? '…' : ''}. Veja os blocos na aba "LPs e rewarded" do site (no envio automático, o motivo aparece no bloco que a Publeno não aceitou).`,
      { dedupeKey: 'no-variant', everyHours: 12 });
  }
  return `${n} campanha(s) de teste aberta(s)${waiting.length ? `, ${waiting.length} LP(s) esperando bloco` : ''}`;
}
