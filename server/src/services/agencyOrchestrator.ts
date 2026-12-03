/**
 * 0.18.39 · Agência Autônoma — executor do Orquestrador (job agency.orchestrator, a cada 15 min).
 *
 * Para cada site "Em operação", a partir da data de início:
 *  1. confere o checklist da Fase 0, o teto mensal de IA e se a conta de anúncio está na sincronização da Meta do Pluto
 *     (sem ela o Otimizador não enxerga custo nem receita, então nenhum teste novo é aberto);
 *  2. conta o portfólio: campanhas Meta ativas do site na conta de anúncio + testes já abertos na fila;
 *  3. abaixo da meta (Skill orchestrator: targetActiveTests, maxNewTestsPerDay), abre tarefas "Novo teste" para o
 *     Gestor de mídia, uma por LP pronta. LP pronta = LP com bloco rewarded ativo e sem campanha ativa nem teste aberto;
 *  4. sem LP pronta, abre uma tarefa "Nova pauta" para a Pesquisa de palavras-chave.
 *
 * O Orquestrador não chama a IA: as decisões são regras sobre os dados do Pluto. Tudo o que decide vai para
 * arb_agent_events (Atividade dos agentes). Quem executa as tarefas são os próximos agentes; até eles existirem,
 * a tarefa fica na fila para uma pessoa executar (ex.: em Criar campanhas Meta) e marcar como concluída.
 */
import { config } from '../config.js';
import { one, q } from '../db.js';
import { addDays, today } from '../lib/dates.js';
import { checklist } from './agencyChecks.js';
import { activeSites, agentEvent, aiSpendThisMonth, brl, ddmm, skillParams, syncedMetaAccount, type AgentSite, holdText } from './agencyAgents.js';
import type { JobResult } from './sync/index.js';

export interface OrchestratorParams { targetActiveTests: number; maxNewTestsPerDay: number }
export const ORCHESTRATOR_DEFAULTS: OrchestratorParams = { targetActiveTests: 3, maxNewTestsPerDay: 2 };

/** Categorias especiais da Meta por nicho: vagas de emprego declaram "Emprego". */
export const nicheSpecialCategories = (niche: string): string[] => (niche === 'jobs' ? ['EMPLOYMENT'] : []);

const TZ = config.appTz.replace(/[^A-Za-z0-9_/+-]/g, '');

export async function runAgencyOrchestrator(): Promise<JobResult> {
  const sites = await activeSites();
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência em operação' };
  const { params, version, invalid } = await skillParams<OrchestratorParams>('orchestrator');
  const p: OrchestratorParams = { ...ORCHESTRATOR_DEFAULTS, ...params };
  if (invalid.length) await agentEvent(null, 'orchestrator', 'warn', `Parâmetros da Skill Orquestrador (v${version}) inválidos, usando os padrões: ${invalid.join('; ')}`, { dedupeKey: 'params', everyHours: 24 });

  const notes: string[] = [];
  let failed = 0;
  for (const site of sites) {
    try {
      notes.push(`${site.hostname}: ${await orchestrateSite(site, p)}`);
    } catch (e) {
      failed++;
      const msg = (e as Error).message;
      notes.push(`${site.hostname}: erro (${msg})`);
      await agentEvent(site.id, 'orchestrator', 'error', `Falha ao orquestrar o site: ${msg}`, { dedupeKey: 'crash', everyHours: 6 }).catch(() => {});
    }
  }
  return { status: failed === sites.length ? 'failed' : 'success', message: notes.join(' · ').slice(0, 500) };
}

async function orchestrateSite(site: AgentSite, p: OrchestratorParams): Promise<string> {
  const day = today();
  if (!site.operation_start_date) {
    await agentEvent(site.id, 'orchestrator', 'warn', 'Site em operação sem data de início: defina a data no cadastro.', { dedupeKey: 'no-start', everyHours: 24 });
    return 'sem data de início';
  }
  if (site.operation_start_date > day) {
    await agentEvent(site.id, 'orchestrator', 'info', `Aguardando o início da operação em ${ddmm(site.operation_start_date)}.`, { dedupeKey: 'waiting-start', everyHours: 24 });
    return `aguardando ${ddmm(site.operation_start_date)}`;
  }

  // 1 · travas
  const items = await checklist(site);
  const left = items.filter((i) => i.status !== 'ok');
  if (left.length) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Checklist da Fase 0 com pendências, nenhum teste novo aberto: ${left.map((i) => `${i.label} (${i.message})`).join('; ')}`, { dedupeKey: 'checklist', everyHours: 6 });
    return 'checklist com pendências';
  }
  const hold = holdText(site.risk_holds);
  if (hold) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Site travado pelo Guardião de risco, nenhum teste novo aberto: ${hold}.`, { dedupeKey: 'risk-hold', everyHours: 6 });
    return 'travado pelo Guardião de risco';
  }
  const account = await syncedMetaAccount(site.meta_ad_account_id);
  if (!account) {
    await agentEvent(site.id, 'orchestrator', 'error',
      `A conta de anúncio act_${site.meta_ad_account_id} não está na sincronização da Meta do Pluto (Integrações → Contas). Sem ela o Otimizador não enxerga custo nem receita das campanhas, então nenhum teste novo é aberto.`,
      { dedupeKey: 'account-not-synced', everyHours: 6 });
    return 'conta de anúncio fora da sincronização';
  }
  const cap = site.ai_monthly_cap_usd;
  const spent = await aiSpendThisMonth(site.id);
  const capReached = cap != null && cap > 0 && spent >= cap;
  if (capReached) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Teto mensal de IA atingido (US$ ${spent.toFixed(2)} de US$ ${cap!.toFixed(2)}): nenhum teste novo é aberto até o mês virar ou o teto subir.`, { dedupeKey: 'ai-cap', everyHours: 12 });
    return 'teto de IA atingido';
  }

  // 2 · portfólio
  const port = await one<{ active: number; open: number; today: number }>(`
    SELECT (SELECT count(*) FROM campaigns c JOIN integration_accounts a ON a.id = c.account_id
             WHERE c.platform = 'meta' AND c.status = 'ENABLED' AND c.domain_id = $2 AND a.external_id = $3)::int AS active,
           (SELECT count(*) FROM arb_tasks t WHERE t.site_id = $1 AND t.kind = 'new_test'
             AND (t.status IN ('pending', 'in_progress', 'review')
            OR (t.status = 'done' AND t.result ? 'metaCampaignId'
                AND NOT EXISTS (SELECT 1 FROM campaigns c2 WHERE c2.platform = 'meta' AND c2.external_id = t.result->>'metaCampaignId'))))::int AS open,
           (SELECT count(*) FROM arb_tasks t WHERE t.site_id = $1 AND t.kind = 'new_test' AND t.created_by = 'orchestrator'
             AND t.created_at >= (date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}'))::int AS today`,
    [site.id, site.domain_id, site.meta_ad_account_id]);
  const { active, open, today: openedToday } = port!;
  const gap = p.targetActiveTests - active - open;
  const allowed = Math.max(0, Math.min(gap, p.maxNewTestsPerDay - openedToday));
  const summary = `${active} campanha(s) ativa(s), ${open} teste(s) na fila, meta ${p.targetActiveTests}`;
  if (gap <= 0) return `${summary}: portfólio completo`;
  if (allowed <= 0) {
    await agentEvent(site.id, 'orchestrator', 'info', `Faltam ${gap} teste(s) para a meta, mas o limite de ${p.maxNewTestsPerDay} teste(s) novo(s) por dia já foi usado.`, { dedupeKey: 'daily-limit', everyHours: 24 });
    return `${summary}: limite diário atingido`;
  }

  // 3 · LPs prontas: bloco rewarded ativo, sem campanha ativa apontando para ela e sem teste aberto
  //     (0.18.43: teste publicado pelo Gestor de mídia conta como aberto até a campanha chegar na sincronização da Meta)
  const lps = await q<{ lp_path: string; lp_url: string }>(`
    SELECT b.lp_path, min(b.lp_url) AS lp_url
      FROM arb_rewarded_blocks b
     WHERE b.site_id = $1 AND b.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM arb_tasks t WHERE t.site_id = b.site_id AND t.dedupe_key = 'lp:' || b.lp_path
                     AND (t.status IN ('pending', 'in_progress', 'review')
            OR (t.status = 'done' AND t.result ? 'metaCampaignId'
                AND NOT EXISTS (SELECT 1 FROM campaigns c2 WHERE c2.platform = 'meta' AND c2.external_id = t.result->>'metaCampaignId'))))
       AND NOT EXISTS (
         SELECT 1 FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id JOIN campaigns c ON c.id = g.campaign_id
          WHERE c.platform = 'meta' AND c.status = 'ENABLED' AND c.domain_id = $2
            AND rtrim(COALESCE(substring(a.final_url from '^https?://[^/]+(/[^?#]*)'), ''), '/') = rtrim(b.lp_path, '/'))
     GROUP BY b.lp_path ORDER BY min(b.created_at) LIMIT $3`, [site.id, site.domain_id, allowed]);

  const start = { date: addDays(day, 1), time: site.campaign_start_time };
  for (const lp of lps) {
    const payload = {
      lpPath: lp.lp_path, lpUrl: lp.lp_url, adAccountId: site.meta_ad_account_id, pageId: site.meta_page_id, pixelId: site.meta_pixel_id,
      dailyBudgetBrl: site.test_budget_brl, start, endDate: null, countries: site.target_geos, languages: site.languages,
      specialAdCategories: nicheSpecialCategories(site.niche), minRoiPct: site.min_roi_pct,
    };
    const ins = await one<{ id: string }>(`
      INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key) VALUES ($1, 'media-buyer', 'new_test', $2, $3, $4)
      ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
      [site.id, `Novo teste: ${site.hostname}${lp.lp_path || '/'}`, JSON.stringify(payload), `lp:${lp.lp_path}`]);
    if (ins) {
      await agentEvent(site.id, 'orchestrator', 'action',
        `Teste aberto para a LP ${lp.lp_path || '/'}: orçamento de teste ${brl(site.test_budget_brl)}/dia, início em ${ddmm(start.date)} às ${start.time}${payload.specialAdCategories.length ? ', categoria especial Emprego' : ''}. Tarefa #${ins.id} para o Gestor de mídia.`,
        { data: { taskId: ins.id, ...payload } });
    }
  }

  // 4 · sem LP suficiente: pede pauta nova. 0.18.45: LPs já a caminho (sendo escritas, em revisão, ou publicadas há
  //     até 14 dias esperando o bloco rewarded ficar ativo) contam como vindo, para não pedir pauta de novo
  const missing = allowed - lps.length;
  if (missing > 0) {
    const pipe = await one<{ n: number }>(`
      SELECT count(*)::int AS n FROM arb_tasks t
       WHERE t.site_id = $1 AND t.kind = 'new_lp'
         AND (t.status IN ('pending', 'in_progress', 'review')
              OR (t.status = 'done' AND t.finished_at > now() - interval '14 days'
                  AND NOT EXISTS (SELECT 1 FROM arb_rewarded_blocks b WHERE b.site_id = t.site_id AND b.status = 'active'
                                   AND b.lp_url = t.result->>'url')))`, [site.id]);
    const coming = pipe?.n ?? 0;
    const ask = missing - coming;
    if (ask > 0) {
      await one<{ id: string }>(`
        INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key) VALUES ($1, 'keyword-research', 'new_topic', $2, $3, 'topic')
        ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
        [site.id, `Nova pauta para ${site.hostname}`, JSON.stringify({ niche: site.niche, languages: site.languages, countries: site.target_geos, needed: ask })]);
    }
    await agentEvent(site.id, 'orchestrator', 'warn',
      `Faltam ${missing} LP(s) pronta(s) para completar o portfólio (LP pronta = bloco rewarded ativo e sem campanha ativa). ${coming} LP(s) a caminho na cadeia de conteúdo${ask > 0 ? `; pedido de ${ask} pauta(s) nova(s) para a Pesquisa de palavras-chave` : ''}.`,
      { dedupeKey: 'no-lp', everyHours: 12 });
  }
  return `${summary}: ${lps.length} teste(s) aberto(s)${missing > 0 ? `, faltam ${missing} LP(s)` : ''}`;
}
