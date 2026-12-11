/**
 * 0.18.88 · Agência Autônoma — ciclo de LPs (estratégia "4 LPs a cada 12 dias" do Orquestrador, lpMode "cycle").
 *
 * Por site, um ciclo de cycleDays dias (padrão 12) com lpsPerCycle LPs (padrão 4):
 *  - source "new": o Orquestrador pede as pautas de uma vez à Pesquisa de palavras-chave; as LPs publicadas depois da
 *    abertura do ciclo (com o teste e o bloco rewarded de sempre) entram no ciclo, na ordem, até completar;
 *  - source "keep": as mesmas LPs do ciclo anterior;  source "existing": LPs existentes escolhidas por um SuperAdmin.
 * Cada LP do ciclo recebe, UMA vez por ciclo, o par CBO + ABO (campaignSpecs; 0.18.89: sempre o par, qualquer que seja
 * a estratégia ativa do Gestor de mídia), com os eventos do pixel alternados entre as LPs (conversionRotation). A
 * campanha só abre com o bloco rewarded da página principal da LP ativo na Publeno. LP do ciclo que só tem campanha
 * única (antes da 0.18.89) recebe o par na rodada seguinte.
 * O ciclo começa no dia seguinte à abertura (as campanhas começam às 00:00 do horário do site). Passado o último dia,
 * onCycleEnd decide: "ask" (padrão) espera um SuperAdmin escolher na tela das Skills (manter, escolher existentes ou
 * criar novas) e nada novo abre até lá; "keep" ou "new" decidem sozinhos. As campanhas do ciclo anterior seguem com o
 * Otimizador.
 */
import { one, q, tx } from '../db.js';
import { addDays, today } from '../lib/dates.js';
import { agentEvent, brl, ddmm, notify, type AgentSite } from './agencyAgents.js';
import type { MediaBuyerParams } from './agencyMediaBuyer.js';
import { LEGACY_VARIANT_SQL } from './lpTests.js';
import { HttpError } from '../lib/http.js';

export type CycleSource = 'new' | 'keep' | 'existing';
export type CycleStatus = 'generating' | 'running' | 'awaiting_decision' | 'closed' | 'cancelled';
export interface CycleRow {
  id: string; site_id: string; seq: number; source: CycleSource; status: CycleStatus; lps_target: number; cycle_days: number;
  lp_test_ids: string[]; open_campaigns: boolean; starts_on: string; ends_on: string; created_at: Date;
}
export interface CycleConfig { lpsPerCycle: number; cycleDays: number; onCycleEnd: 'ask' | 'keep' | 'new' }
export const CYCLE_DEFAULTS: CycleConfig = { lpsPerCycle: 4, cycleDays: 12, onCycleEnd: 'ask' };
export const DEFAULT_ROTATION = ['AdImpression', 'LinkClick'];

const CYCLE_COLS = `id::text, site_id::text, seq, source, status, lps_target, cycle_days, lp_test_ids::text[] AS lp_test_ids, open_campaigns,
  starts_on::text, ends_on::text, created_at`;

/** Ciclo aberto (gerando, rodando ou aguardando decisão) do site. */
export function openCycle(siteId: string): Promise<CycleRow | null> {
  return one<CycleRow>(`SELECT ${CYCLE_COLS} FROM arb_lp_cycles WHERE site_id = $1 AND status IN ('generating', 'running', 'awaiting_decision')`, [siteId]);
}

/* ───────────────────────── campanhas por LP (estratégia ativa do Gestor de mídia) ───────────────────────── */

export interface CampaignSpec { role: 'single' | 'cbo' | 'abo'; payload: Record<string, unknown>; label: string }

/**
 * Campanhas de uma LP pela estratégia do Gestor de mídia. No par CBO + ABO, os eventos se alternam pela posição da LP
 * no ciclo: com [AdImpression, LinkClick], a LP 1 tem CBO+AdImpression e ABO+LinkClick, a LP 2 CBO+LinkClick e
 * ABO+AdImpression, e assim por diante (4 LPs = as 4 combinações 2 vezes cada).
 *
 * 0.18.89 · forcePair (ciclo de LPs): o ciclo sempre abre o par CBO + ABO, mesmo com a estratégia "1 campanha por LP"
 * ativa no Gestor de mídia; aí a estrutura é a da base do par (5 conjuntos × 5 anúncios, R$ 30 na CBO, mínimo da Meta
 * por conjunto na ABO), sem herdar adSetsPerCampaign/adsPerAdSet da campanha única.
 * Copies: o Copywriter escreve 2 × conjuntos copies por criativo (padrão 10); a CBO usa as primeiras (copyOffset 0) e a
 * ABO as seguintes (copyOffset = conjuntos). Cada imagem testa 10 copies diferentes nas 2 campanhas.
 */
export function campaignSpecs(mb: Partial<MediaBuyerParams>, siteBudgetBrl: number, lpIndex: number, forcePair = false): CampaignSpec[] {
  const pairSkill = mb.campaignPlan === 'cbo-abo-pair';
  if (!pairSkill && !forcePair) return [{ role: 'single', payload: { dailyBudgetBrl: siteBudgetBrl }, label: `${brl(siteBudgetBrl)}/dia` }];
  const src: Partial<MediaBuyerParams> = pairSkill ? mb : {};
  const ev = src.conversionRotation?.length ? src.conversionRotation : DEFAULT_ROTATION;
  const cboEvent = ev[lpIndex % ev.length], aboEvent = ev[(lpIndex + 1) % ev.length];
  const adSets = src.adSetsPerCampaign ?? PAIR_DEFAULTS.adSets, adsPerAdSet = src.adsPerAdSet ?? PAIR_DEFAULTS.adsPerAdSet;
  const cbo = src.cboBudgetBrl ?? PAIR_DEFAULTS.cboBudgetBrl, abo = src.aboAdSetBudgetBrl ?? null;
  const common = { adSets, adsPerAdSet, copyPerAd: true, copyCount: adSets * 2 };
  return [
    { role: 'cbo', payload: { ...common, copyOffset: 0, budgetLevel: 'campaign', dailyBudgetBrl: cbo, optimizationEvent: cboEvent, pairRole: 'cbo' },
      label: `CBO + ${cboEvent}, ${adSets} conjuntos × ${adsPerAdSet} anúncios, ${brl(cbo)}/dia na campanha` },
    { role: 'abo', payload: { ...common, copyOffset: adSets, budgetLevel: 'adset', dailyBudgetBrl: abo ?? 0, adsetBudgetBrl: abo, optimizationEvent: aboEvent, pairRole: 'abo' },
      label: `ABO + ${aboEvent}, ${adSets} conjuntos × ${adsPerAdSet} anúncios, ${abo == null ? 'orçamento mínimo da Meta' : brl(abo) + '/dia'} por conjunto` },
  ];
}

/** 0.18.89 · estrutura do par CBO + ABO quando a estratégia ativa do Gestor de mídia não é a do par (ciclo de LPs). */
export const PAIR_DEFAULTS = { adSets: 5, adsPerAdSet: 5, cboBudgetBrl: 30 };

/**
 * Abre as tarefas "Novo teste" das campanhas de uma LP (a ABO do par aponta para a CBO: pairOf). Devolve os IDs das
 * tarefas criadas (vazio se a 1ª já estava aberta: dedupe).
 */
export async function insertCampaignTasks(siteId: string, common: Record<string, unknown>, specs: CampaignSpec[], title: string, dedupe: string): Promise<{ ids: string[]; labels: string[] }> {
  const ids: string[] = [], labels: string[] = [];
  let cboId: string | null = null;
  for (const s of specs) {
    if (s.role === 'abo' && !cboId) break;
    const payload: Record<string, unknown> = { ...common, ...s.payload, ...(s.role === 'abo' ? { pairOf: cboId } : {}) };
    const ins: { id: string } | null = await one<{ id: string }>(`
      INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key) VALUES ($1, 'media-buyer', 'new_test', $2, $3, $4)
      ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
      [siteId, `${title}${s.role === 'single' ? '' : ` · ${s.role.toUpperCase()}`}`, JSON.stringify(payload), `${dedupe}${s.role === 'single' ? '' : `:${s.role}`}`]);
    if (!ins) break;
    if (s.role === 'cbo') cboId = ins.id;
    ids.push(ins.id); labels.push(s.label);
  }
  return { ids, labels };
}

/* ───────────────────────── execução (Orquestrador, a cada 15 min) ───────────────────────── */

export interface CycleCtx {
  cfg: CycleConfig; mb: Partial<MediaBuyerParams>; specialAdCategories: string[];
}

/** Um passo do ciclo do site: abre o 1º ciclo, completa as LPs, abre as campanhas e fecha o ciclo no fim. */
export async function runLpCycle(site: AgentSite, ctx: CycleCtx): Promise<string> {
  const day = today();
  let c = await openCycle(site.id);
  if (!c) {
    c = await createCycle(site, { source: 'new', lpTestIds: [], cfg: ctx.cfg, openCampaigns: true, userId: null });
    await agentEvent(site.id, 'orchestrator', 'action', `Ciclo de LPs ${c.seq} aberto: ${c.lps_target} LP(s) nova(s) de uma vez, de ${ddmm(c.starts_on)} a ${ddmm(c.ends_on)} (${c.cycle_days} dias).`);
  }
  if (c.status === 'awaiting_decision') {
    await notify(site.id, 'orchestrator', 'warn', `Ciclo de LPs ${c.seq} terminou: ${site.hostname}`, endText(c), { link: '/agencia/skills?skill=orchestrator', dedupeKey: `cycle-end:${c.id}`, everyHours: 24 }).catch(() => {});
    return `ciclo ${c.seq} aguardando a escolha do próximo`;
  }
  if (day > c.ends_on) {
    if (ctx.cfg.onCycleEnd === 'ask') {
      await q(`UPDATE arb_lp_cycles SET status = 'awaiting_decision', updated_at = now() WHERE id = $1 AND status IN ('generating', 'running')`, [c.id]);
      await agentEvent(site.id, 'orchestrator', 'action', `Ciclo de LPs ${c.seq} terminou em ${ddmm(c.ends_on)}. ${endText(c)}`);
      await notify(site.id, 'orchestrator', 'warn', `Ciclo de LPs ${c.seq} terminou: ${site.hostname}`, endText(c), { link: '/agencia/skills?skill=orchestrator', dedupeKey: `cycle-end:${c.id}`, everyHours: 24 }).catch(() => {});
      return `ciclo ${c.seq} terminou: aguardando a escolha do próximo`;
    }
    const next = await decideCycle(c.id, { choice: ctx.cfg.onCycleEnd }, null, ctx.cfg);
    return `ciclo ${c.seq} encerrado; ciclo ${next.seq} aberto (${ctx.cfg.onCycleEnd === 'keep' ? 'mesmas LPs' : 'LPs novas'})`;
  }
  const notes: string[] = [];
  if (c.status === 'generating') notes.push(await fillCycle(site, c));
  if (c.open_campaigns) notes.push(await openCycleCampaigns(site, (await openCycle(site.id)) ?? c, ctx));
  return [`ciclo ${c.seq} (${ddmm(c.starts_on)}–${ddmm(c.ends_on)})`, ...notes.filter(Boolean)].join(': ');
}

const endText = (c: CycleRow) => `Escolha o próximo ciclo na tela Skills dos agentes → Orquestrador: manter as ${c.lp_test_ids.length} LP(s) do ciclo, escolher LPs existentes ou criar ${c.lps_target} LP(s) nova(s). Nenhuma LP ou campanha nova abre até lá; as campanhas atuais seguem com o Otimizador.`;

/** Liga ao ciclo as LPs publicadas depois da abertura e pede as pautas que faltam (todas de uma vez). */
async function fillCycle(site: AgentSite, c: CycleRow): Promise<string> {
  const need = c.lps_target - c.lp_test_ids.length;
  if (need > 0) {
    const fresh = await q<{ id: string }>(`
      SELECT id::text FROM arb_lp_tests WHERE site_id = $1 AND created_at >= $2 AND status <> 'cancelled' AND NOT (id = ANY($3::bigint[]))
       ORDER BY id LIMIT $4`, [site.id, c.created_at, c.lp_test_ids, need]);
    if (fresh.length) {
      await q(`UPDATE arb_lp_cycles SET lp_test_ids = lp_test_ids || $2::bigint[], updated_at = now() WHERE id = $1`, [c.id, fresh.map((f) => f.id)]);
      c.lp_test_ids = [...c.lp_test_ids, ...fresh.map((f) => f.id)];
    }
  }
  const have = c.lp_test_ids.length;
  if (have >= c.lps_target) {
    await q(`UPDATE arb_lp_cycles SET status = 'running', updated_at = now() WHERE id = $1 AND status = 'generating'`, [c.id]);
    await agentEvent(site.id, 'orchestrator', 'info', `Ciclo de LPs ${c.seq}: as ${have} LP(s) estão publicadas.`);
    return `${have} LP(s) prontas`;
  }
  // pautas e LPs em andamento: espera (cada pauta escolhida vira uma tarefa "Nova LP")
  const busy = await one<{ n: number }>(`SELECT count(*)::int AS n FROM arb_tasks WHERE site_id = $1 AND kind IN ('new_topic', 'new_lp') AND status IN ('pending', 'in_progress', 'review')`, [site.id]);
  if ((busy?.n ?? 0) > 0) return `${have}/${c.lps_target} LP(s), ${busy!.n} pauta(s)/LP(s) em andamento`;
  const missing = c.lps_target - have;
  const ins = await one<{ id: string }>(`
    INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key) VALUES ($1, 'keyword-research', 'new_topic', $2, $3, 'topic')
    ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
    [site.id, `Pautas do ciclo ${c.seq} de ${site.hostname}`, JSON.stringify({ niche: site.niche, languages: site.languages, countries: site.target_geos, needed: missing, cycleId: c.id })]);
  if (!ins) return `${have}/${c.lps_target} LP(s)`;
  await agentEvent(site.id, 'orchestrator', 'action', `Ciclo de LPs ${c.seq}: pedido de ${missing} pauta(s) de uma vez à Pesquisa de palavras-chave (tarefa #${ins.id}). Cada LP sai com o bloco rewarded dela.`);
  await import('./sync/index.js').then((m) => m.requestRun('agency.content')).catch((e) => console.error('[agency.orchestrator] disparo do conteúdo', (e as Error).message));
  return `${missing} pauta(s) pedida(s)`;
}

/** Abre as campanhas de cada LP do ciclo que ainda não as tem, quando o bloco rewarded da página principal está ativo. */
async function openCycleCampaigns(site: AgentSite, c: CycleRow, ctx: CycleCtx): Promise<string> {
  if (!c.lp_test_ids.length) return '';
  const day = today();
  const tests = await q<{ id: string; title: string; lp_url: string; lp_path: string; started_on: string | null; has_tasks: boolean; variant_id: string | null; ready: boolean }>(`
    SELECT t.id::text, t.title, t.lp_url, t.lp_path, t.started_on::text,
           EXISTS (SELECT 1 FROM arb_tasks k WHERE k.site_id = t.site_id AND k.kind = 'new_test' AND k.payload->>'cycleId' = $2::text AND k.payload->>'lpTestId' = t.id::text
                     AND k.payload->>'pairRole' = 'cbo') AS has_tasks,
           v.id::text AS variant_id,
           -- 0.18.91 · a LP só abre campanhas com o A/B do rewarded do ciclo já criado e fora do preparo (ou 24 h depois
           -- de o bloco ligar, para não travar o ciclo quando a Publeno não aceita o experimento)
           (b.status = 'active'
            AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = t.site_id AND r.lp_path = t.lp_path AND r.status = 'preparing')
            AND (EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = t.site_id AND r.lp_path = t.lp_path
                          AND (r.lp_cycle_id = $2::bigint OR r.created_at >= $3::timestamptz))
                 OR b.activated_at < now() - interval '24 hours')) AS ready
      FROM arb_lp_tests t
      LEFT JOIN LATERAL (SELECT v.id, v.block_id FROM arb_lp_variants v WHERE v.test_id = t.id AND v.seq = 1 AND v.retired_at IS NULL AND NOT ${LEGACY_VARIANT_SQL} LIMIT 1) v ON true
      LEFT JOIN arb_rewarded_blocks b ON b.id = v.block_id
     WHERE t.id = ANY($1::bigint[])`, [c.lp_test_ids, c.id, c.created_at]);
  const order = new Map(c.lp_test_ids.map((id, i) => [id, i]));
  tests.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const start = { date: c.starts_on > addDays(day, 1) ? c.starts_on : addDays(day, 1), time: site.campaign_start_time };
  let opened = 0;
  const waiting: string[] = [];
  for (const t of tests) {
    if (t.has_tasks) continue;
    if (!t.ready) { waiting.push(t.title); continue; }
    const i = order.get(t.id)!;
    const specs = campaignSpecs(ctx.mb, site.test_budget_brl, i, true);
    const common = {
      lpPath: t.lp_path, lpUrl: t.lp_url, adAccountId: site.meta_ad_account_id, pageId: site.meta_page_id, pixelId: site.meta_pixel_id,
      start, endDate: null, countries: site.target_geos, languages: site.languages, specialAdCategories: ctx.specialAdCategories, minRoiPct: site.min_roi_pct,
      lpTestId: t.id, variantId: t.variant_id, variantSeq: 1, variantLabel: `Ciclo ${c.seq} · LP ${i + 1}`, cycleId: c.id, cycleSeq: c.seq,
    };
    const r = await insertCampaignTasks(site.id, common, specs, `Ciclo ${c.seq}: ${site.hostname}${t.lp_path || '/'} · LP ${i + 1}`, `cycle:${c.id}:lp:${t.id}`);
    if (!r.ids.length) continue;
    opened += r.ids.length;
    // o teste da LP passa a contar a janela do ciclo (o resultado dele fica como referência no fim do ciclo)
    if (!t.started_on) await q(`UPDATE arb_lp_tests SET started_on = $2::date, ends_on = $3::date, updated_at = now() WHERE id = $1 AND started_on IS NULL`, [t.id, start.date, c.ends_on]);
    await agentEvent(site.id, 'orchestrator', 'action',
      `Ciclo de LPs ${c.seq}, LP ${i + 1} "${t.title}" (${t.lp_path}): ${r.labels.join(' e ')}, início em ${ddmm(start.date)} às ${start.time}${ctx.specialAdCategories.length ? ', categoria especial Emprego' : ''}. Tarefa(s) #${r.ids.join(', #')} para o Gestor de mídia.`,
      { data: { taskIds: r.ids, ...common } });
  }
  if (waiting.length) {
    await agentEvent(site.id, 'orchestrator', 'warn', `Ciclo de LPs ${c.seq}: ${waiting.length} LP(s) esperando o bloco rewarded ativo na Publeno e o A/B do rewarded do ciclo no ar (ou 24 h de bloco ligado) para abrir as campanhas: ${waiting.slice(0, 5).map((x) => `"${x}"`).join(', ')}.`,
      { dedupeKey: `cycle-wait:${c.id}`, everyHours: 12 });
  }
  return [opened && `${opened} campanha(s) aberta(s)`, waiting.length && `${waiting.length} LP(s) esperando bloco`].filter(Boolean).join(', ');
}

/* ───────────────────────── abertura e decisão (tela das Skills) ───────────────────────── */

/** Cria o ciclo seguinte do site. Começa amanhã (as campanhas começam às 00:00 do site). */
export async function createCycle(site: { id: string }, o: { source: CycleSource; lpTestIds: string[]; cfg: CycleConfig; openCampaigns: boolean; userId: string | null }): Promise<CycleRow> {
  const starts = addDays(today(), 1);
  const ends = addDays(starts, o.cfg.cycleDays - 1);
  return tx(async (cx) => {
    const seq = (await one<{ n: number }>(`SELECT COALESCE(max(seq), 0)::int + 1 AS n FROM arb_lp_cycles WHERE site_id = $1`, [site.id], cx))!.n;
    const status: CycleStatus = o.source === 'new' ? 'generating' : 'running';
    const target = o.source === 'new' ? o.cfg.lpsPerCycle : o.lpTestIds.length;
    return (await one<CycleRow>(`
      INSERT INTO arb_lp_cycles (site_id, seq, source, status, lps_target, cycle_days, lp_test_ids, open_campaigns, starts_on, ends_on, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7::bigint[], $8, $9::date, $10::date, $11) RETURNING ${CYCLE_COLS}`,
      [site.id, seq, o.source, status, target, o.cfg.cycleDays, o.lpTestIds, o.openCampaigns, starts, ends, o.userId], cx))!;
  });
}

/** LPs existentes que podem entrar num ciclo: do site, não canceladas e com a página principal (o bloco é conferido ao abrir as campanhas). */
export async function assertCycleLps(siteId: string, ids: string[], max: number): Promise<void> {
  if (!ids.length) throw new HttpError(422, 'invalid_input', 'Escolha pelo menos uma LP existente.');
  if (ids.length > max) throw new HttpError(422, 'invalid_input', `Escolha no máximo ${max} LP(s) por ciclo.`);
  if (new Set(ids).size !== ids.length) throw new HttpError(422, 'invalid_input', 'LP repetida.');
  const ok = await one<{ n: number }>(`SELECT count(*)::int AS n FROM arb_lp_tests WHERE site_id = $1 AND id = ANY($2::bigint[]) AND status <> 'cancelled'`, [siteId, ids]);
  if ((ok?.n ?? 0) !== ids.length) throw new HttpError(422, 'invalid_input', 'LP não encontrada neste site (ou cancelada).');
}

export type CycleChoice = { choice: 'keep' } | { choice: 'new' } | { choice: 'existing'; lpTestIds: string[] };

/** Fecha o ciclo e abre o seguinte: mesmas LPs, LPs existentes escolhidas ou LPs novas. */
export async function decideCycle(cycleId: string, d: CycleChoice, userId: string | null, cfg: CycleConfig): Promise<CycleRow> {
  const c = await one<CycleRow>(`SELECT ${CYCLE_COLS} FROM arb_lp_cycles WHERE id = $1`, [cycleId]);
  if (!c) throw new HttpError(404, 'not_found', 'Ciclo não encontrado.');
  if (!['generating', 'running', 'awaiting_decision'].includes(c.status)) throw new HttpError(409, 'cycle_closed', 'Este ciclo já foi encerrado.');
  if (d.choice === 'existing') await assertCycleLps(c.site_id, d.lpTestIds, cfg.lpsPerCycle);
  if (d.choice === 'keep' && !c.lp_test_ids.length) throw new HttpError(422, 'invalid_input', 'O ciclo não tem LPs para manter: escolha LPs existentes ou crie LPs novas.');
  const closed = await one(`UPDATE arb_lp_cycles SET status = 'closed', decision = $2, updated_at = now() WHERE id = $1 AND status IN ('generating', 'running', 'awaiting_decision') RETURNING id`,
    [c.id, JSON.stringify({ ...d, by: userId, at: new Date().toISOString() })]);
  if (!closed) throw new HttpError(409, 'cycle_closed', 'Este ciclo já foi encerrado.');
  const lps = d.choice === 'keep' ? c.lp_test_ids : d.choice === 'existing' ? d.lpTestIds : [];
  const next = await createCycle({ id: c.site_id }, { source: d.choice, lpTestIds: lps, cfg, openCampaigns: true, userId });
  const what = d.choice === 'keep' ? `com as mesmas ${lps.length} LP(s)` : d.choice === 'existing' ? `com ${lps.length} LP(s) existente(s) escolhida(s)` : `com ${next.lps_target} LP(s) nova(s)`;
  await agentEvent(c.site_id, 'orchestrator', 'action', `Ciclo de LPs ${c.seq} encerrado${userId ? '' : ' (onCycleEnd da Skill)'}; ciclo ${next.seq} aberto ${what}, de ${ddmm(next.starts_on)} a ${ddmm(next.ends_on)}. As campanhas do ciclo anterior seguem com o Otimizador.`);
  await import('./sync/index.js').then((m) => m.requestRun('agency.orchestrator')).catch(() => {});
  return next;
}

/** Cancela os ciclos abertos (ao trocar o Orquestrador para uma estratégia sem ciclo). Devolve quantos. */
export async function cancelOpenCycles(): Promise<number> {
  return (await q(`UPDATE arb_lp_cycles SET status = 'cancelled', updated_at = now() WHERE status IN ('generating', 'running', 'awaiting_decision') RETURNING id`)).length;
}

/** Ciclos (aberto e o último encerrado) e LPs existentes de cada site em operação, para a tela das Skills. */
export async function cycleOverview() {
  const sites = await q<{ id: string; hostname: string; status: string }>(`SELECT s.id::text, d.hostname, s.status FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.status = 'active' ORDER BY d.hostname`);
  if (!sites.length) return [];
  const cycles = await q<CycleRow>(`SELECT DISTINCT ON (site_id, (status IN ('generating', 'running', 'awaiting_decision'))) ${CYCLE_COLS}
      FROM arb_lp_cycles WHERE site_id = ANY($1::bigint[]) ORDER BY site_id, (status IN ('generating', 'running', 'awaiting_decision')), seq DESC`, [sites.map((s) => s.id)]);
  const lps = await q<{ id: string; site_id: string; title: string; lp_url: string; status: string; created_at: Date; block_active: boolean }>(`
    SELECT t.id::text, t.site_id::text, t.title, t.lp_url, t.status, t.created_at,
           COALESCE((SELECT b.status = 'active' FROM arb_lp_variants v JOIN arb_rewarded_blocks b ON b.id = v.block_id WHERE v.test_id = t.id AND v.seq = 1 LIMIT 1), false) AS block_active
      FROM arb_lp_tests t WHERE t.site_id = ANY($1::bigint[]) AND t.status <> 'cancelled' ORDER BY t.created_at DESC`, [sites.map((s) => s.id)]);
  const open = (c: CycleRow) => ['generating', 'running', 'awaiting_decision'].includes(c.status);
  const shape = (c: CycleRow | undefined) => c && ({ id: c.id, seq: c.seq, source: c.source, status: c.status, lpsTarget: c.lps_target, cycleDays: c.cycle_days,
    lpTestIds: c.lp_test_ids, openCampaigns: c.open_campaigns, startsOn: c.starts_on, endsOn: c.ends_on });
  return sites.map((s) => ({
    siteId: s.id, hostname: s.hostname,
    current: shape(cycles.find((c) => c.site_id === s.id && open(c))) ?? null,
    last: shape(cycles.find((c) => c.site_id === s.id && !open(c))) ?? null,
    lps: lps.filter((l) => l.site_id === s.id).map((l) => ({ id: l.id, title: l.title, url: l.lp_url, status: l.status, createdAt: l.created_at, blockActive: l.block_active })),
  }));
}
