/**
 * 0.18.79 · Agência Autônoma — testes de gatilho do rewarded rodando no A/B da Publeno (API), decididos pelo Pluto.
 *
 * Antes, o teste de gatilho por nicho dependia de alguém montar a divisão de tráfego e lançar os resultados à mão. Com o
 * parâmetro test.publenoAb = "auto" (padrão) da Skill do Configurador do rewarded, o job agency.content, por site:
 *  1. CRIA um teste de gatilho do site (quiz × card) quando o site tem LP com bloco ligado na Publeno, nenhum gatilho
 *     decidido (do site ou do nicho) e nenhum teste anterior; teste planejado que usa o A/B da Publeno começa sozinho;
 *  2. PREPARA cada LP do escopo: o bloco ligado na LP é o controle; os blocos dos outros gatilhos da mesma LP (gerados
 *     pela IA quando faltam, nunca ligados à parte) entram como versões. Cria o experimento "rewarded_copy" na Publeno
 *     (rascunho, decisão manual: quem decide é o Pluto) e o inicia;
 *  3. LÊ os resultados (get_ab_test, no máximo 1 vez por hora por LP): sessões, receita total, pageviews e rewards de
 *     cada versão, somados dia a dia, e a probabilidade de cada versão ser a melhor;
 *  4. DECIDE pelas travas do teste (dias, sessões, vantagem, páginas por sessão) mais a confiança da Publeno; sem
 *     vencedor até max_days, o teste termina inconclusivo e fica o controle;
 *  5. APLICA: o vencedor é gravado na Publeno (apply_ab_test_winner) em cada LP e vira o gatilho padrão do escopo; no
 *     Pluto, o bloco vencedor assume o bloco da Publeno e os outros são arquivados. Teste cancelado ou decidido na tela
 *     também encerra os experimentos na rodada seguinte.
 * Enquanto a LP está em experimento, os blocos dela ficam travados (sem edição nem envio à Publeno): mudar o controle
 * no meio invalidaria a comparação, e um envio comum desfaria o vencedor aplicado.
 * O "Elemento próprio" fica fora: a Publeno não troca esse gatilho numa versão (o botão depende do HTML da LP).
 */
import { one, q, tx } from '../db.js';
import { agentEvent, notify } from './agencyAgents.js';
import { pushBlock, publenoSyncMode } from './publenoRewarded.js';
import { checkBlock, lpOf, parseConfig, toPublenoValues, TRIGGER_LABEL, type Trigger } from './rewardedBlock.js';
import { generateBlock } from './rewardedBlockAi.js';
import { AB_TRIGGERS, evaluateTest, recordDecision, testDefaults, type ArmResult, type TestRow } from './rewardedTests.js';
import { publenoDomainId, publenoTool, publenoWriteTool } from './sync/publenoMcp.js';

export const MAX_RUN_ATTEMPTS = 5;
const NEW_RUNS_PER_PASS = 2;
const SYNC_EVERY_MIN = 60;
const AB_TYPE = 'rewarded_copy';
const AB_METRIC = 'total_revenue_per_mille_sessions';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const rawPath = (url: string) => { try { return new URL(url).pathname || '/'; } catch { return '/'; } };

/** Modo dos testes de gatilho (test.publenoAb; ausente = automático). Depende também do envio dos blocos pela API. */
export async function abTestsMode(): Promise<'auto' | 'manual'> {
  if ((await publenoSyncMode()) !== 'auto') return 'manual';
  return (await testDefaults()).publenoAb;
}

/* ---------------- versões: campos que o tipo rewarded_copy aceita (list_ab_test_types, conferido em 12/2026) ---------------- */
const AB_FIELDS: { name: string; when?: 'quiz' | '!quiz' | 'element_custom' }[] = [
  { name: 'trigger' }, { name: 'message_loading' }, { name: 'message_view_ad' }, { name: 'color_button' }, { name: 'color_text_button' }, { name: 'show_modal_close_button' },
  { name: 'quiz_manual', when: 'quiz' }, { name: 'quiz_destination_mode', when: 'quiz' }, { name: 'quiz_destination_link', when: 'quiz' },
  { name: 'quiz_url_search', when: 'quiz' }, { name: 'quiz_url_replace', when: 'quiz' }, { name: 'message_congratulation', when: 'quiz' },
  { name: 'button_text_congratulation', when: 'quiz' },
  { name: 'title', when: '!quiz' }, { name: 'description', when: '!quiz' }, { name: 'text_button', when: '!quiz' }, { name: 'icon', when: '!quiz' },
  { name: 'color_title', when: '!quiz' }, { name: 'color_description', when: '!quiz' },
  { name: 'element_custom', when: 'element_custom' }, { name: 'element_custom_offset', when: 'element_custom' },
  { name: 'element_custom_lock_scroll', when: 'element_custom' }, { name: 'element_custom_background', when: 'element_custom' },
];

/** Alterações (overrides) de uma versão: os campos do A/B do bloco, como texto (o quiz vai como JSON). */
export function armOverrides(config: unknown, lpUrl: string): Record<string, string> {
  const cfg = parseConfig(config);
  const v = toPublenoValues(cfg, rawPath(lpUrl), true);
  const out: Record<string, string> = {};
  for (const f of AB_FIELDS) {
    if (f.when === 'quiz' && cfg.trigger !== 'quiz') continue;
    if (f.when === '!quiz' && cfg.trigger === 'quiz') continue;
    if (f.when === 'element_custom' && cfg.trigger !== 'element_custom') continue;
    const x = v[f.name];
    if (x === undefined) continue;
    out[f.name] = typeof x === 'string' ? x : JSON.stringify(x);
  }
  return out;
}

/* ---------------- Publeno ---------------- */
interface AbArm { id_experiment_arm: number; code: string; name: string; is_control: boolean; prob_best: number | null }
interface AbTest {
  id_experiment: number; name: string; status: 'draft' | 'running' | 'paused' | 'finished'; result: string | null; id_experiment_arm_winner: number | null;
  arms: AbArm[]; daily?: { id_experiment_arm: number; metrics?: Record<string, unknown> }[]; daily_truncated?: boolean;
}
const getAb = (id: number) => publenoTool<AbTest>('get_ab_test', { id_experiment: id, daily_days: 120 });
const armName = (t: Trigger) => (t === 'quiz' ? 'Quiz' : t === 'element_custom' ? 'Card (Elemento Customizado)' : TRIGGER_LABEL[t]);

/** Liga cada gatilho ao id da versão na Publeno (pelo nome; na falta, pela ordem em que as versões foram enviadas). */
function mapArms(ab: AbTest, order: Trigger[]): Record<string, number> {
  const sorted = [...ab.arms].sort((a, b) => a.code.localeCompare(b.code));
  return Object.fromEntries(order.map((t, i) => [t, (ab.arms.find((a) => a.name === armName(t)) ?? sorted[i])?.id_experiment_arm]).filter(([, v]) => v != null));
}

/* ---------------- execuções (uma por teste × LP) ---------------- */
interface RunRow {
  id: string; test_id: string; site_id: string; lp_path: string; lp_url: string; control_block_id: string; arm_blocks: Record<string, string>;
  publeno_experiment_id: string | null; arm_ids: Record<string, number>; status: 'preparing' | 'running' | 'applied' | 'stopped' | 'failed';
  results: Record<string, ArmResult>; attempts: number; synced_at: string | null; started_at: string | null;
  hostname: string; publeno_domain_id: string | null; created_by: string | null;
}
const RUN_SQL = `
  SELECT r.id::text, r.test_id::text, r.site_id::text, r.lp_path, r.lp_url, r.control_block_id::text, r.arm_blocks, r.publeno_experiment_id::text,
         r.arm_ids, r.status, r.results, r.attempts, r.synced_at, r.started_at, d.hostname, d.publeno_domain_id::text, s.created_by::text
    FROM arb_rewarded_test_runs r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id`;

interface TestDb extends TestRow {
  id: string; niche: string; site_id: string | null; name: string; status: string; winner: Trigger | null; max_days: number; auto: boolean;
}
const TEST_SQL = `SELECT id::text, niche, site_id::text, name, arms, split_method, status, winner, min_days, min_sessions_per_arm, min_lift_pct::float,
  max_pps_drop_pct::float, min_confidence::float, max_days, auto, results, started_at, ended_at FROM arb_rewarded_tests`;

/** Bloco travado por um experimento vivo (controle ou versão): sem edição nem envio à Publeno até o fim. */
export async function abLockOf(blockId: string): Promise<{ runId: string; testId: string; testName: string; role: 'control' | 'arm' } | null> {
  const r = await one<{ id: string; test_id: string; name: string; control: boolean }>(`
    SELECT r.id::text, r.test_id::text, t.name, (r.control_block_id = $1::bigint) AS control
      FROM arb_rewarded_test_runs r JOIN arb_rewarded_tests t ON t.id = r.test_id
     WHERE r.status IN ('preparing', 'running') AND (r.control_block_id = $1::bigint OR EXISTS (SELECT 1 FROM jsonb_each_text(r.arm_blocks) e WHERE e.value = $1::text))
     LIMIT 1`, [blockId]);
  return r ? { runId: r.id, testId: r.test_id, testName: r.name, role: r.control ? 'control' : 'arm' } : null;
}

async function runFail(run: RunRow, e: unknown, what: string) {
  const msg = errText(e).slice(0, 1000);
  const last = run.attempts + 1 >= MAX_RUN_ATTEMPTS;
  await q(`UPDATE arb_rewarded_test_runs SET error = $2, attempts = attempts + 1, status = CASE WHEN $3 AND status = 'preparing' THEN 'failed' ELSE status END, updated_at = now() WHERE id = $1`,
    [run.id, msg, last]);
  await agentEvent(run.site_id, 'content', last ? 'error' : 'warn', `Teste de gatilho na LP ${run.lp_url}: não consegui ${what} na Publeno (${msg})${last && run.status === 'preparing' ? '. Sem novas tentativas automáticas.' : ' (nova tentativa na próxima execução).'}`,
    { dedupeKey: `rw-ab:${run.id}:${what}` });
  if (last) {
    await notify(run.site_id, 'content', 'warn', `Teste de gatilho travado (${run.hostname})`,
      `O Pluto não conseguiu ${what} o experimento da LP ${run.lp_url} no A/B da Publeno depois de ${MAX_RUN_ATTEMPTS} tentativas (${msg}). Veja em Testes de gatilho do rewarded.`,
      { link: '/agencia/testes-rewarded', dedupeKey: `rw-ab:${run.id}:${what}`, everyHours: 24 * 365, userId: run.created_by });
  }
}

/** Cria (ou reaproveita, pelo nome) o rascunho do experimento e o inicia. */
async function startRun(run: RunRow, testName: string) {
  const pid = await publenoDomainId({ hostname: run.hostname, publeno_domain_id: run.publeno_domain_id });
  if (pid == null) throw new Error(`o domínio ${run.hostname} não aparece na conta da Publeno`);
  const blocks = await q<{ id: string; trigger: Trigger; config: unknown; publeno_config_id: string | null; publeno_state: string | null; status: string }>(
    `SELECT id::text, trigger, config, publeno_config_id::text, publeno_state, status FROM arb_rewarded_blocks WHERE id = ANY($1::bigint[])`, [Object.values(run.arm_blocks)]);
  const control = blocks.find((b) => b.id === run.control_block_id);
  if (!control || control.status !== 'active' || control.publeno_state !== 'on' || !control.publeno_config_id) throw new Error('o bloco de controle não está mais ligado na Publeno');
  const order = [control.trigger, ...(Object.keys(run.arm_blocks) as Trigger[]).filter((t) => t !== control.trigger)];
  let expId = run.publeno_experiment_id ? Number(run.publeno_experiment_id) : null;
  const name = `Pluto #${run.test_id} · ${run.lp_path}`.slice(0, 255);

  if (expId == null) {
    // o controle na Publeno precisa estar igual ao do Pluto (o experimento compara contra o que está lá)
    await pushBlock(control.id, true);
    const found = await publenoTool<{ tests?: { id_experiment: number; name: string }[] }>('list_ab_tests', { id_domain: pid, status: 'draft', type: AB_TYPE, limit: 200 });
    expId = found?.tests?.find((t) => t.name === name)?.id_experiment ?? null;
    const arms = order.map((t, i) => {
      const b = blocks.find((x) => x.trigger === t)!;
      return i === 0 ? { name: armName(t) } : { name: armName(t), overrides: armOverrides(b.config, run.lp_url) };
    });
    const res = await publenoWriteTool<{ id_experiment?: number; experiment?: { id_experiment?: number } }>('create_ab_test', {
      type: AB_TYPE, id_domain: pid, subject_id: Number(control.publeno_config_id), name, primary_metric: AB_METRIC, decision_mode: 'manual',
      arms, max_days: 90, hypothesis: `Teste de gatilho do Pluto "${testName}": ${order.map(armName).join(' × ')} pela receita por mil sessões.`,
      ...(expId != null ? { id_experiment: expId } : {}),
    });
    expId = res?.id_experiment ?? res?.experiment?.id_experiment ?? expId
      ?? (await publenoTool<{ tests?: { id_experiment: number; name: string }[] }>('list_ab_tests', { id_domain: pid, status: 'draft', type: AB_TYPE, limit: 200 }))?.tests?.find((t) => t.name === name)?.id_experiment ?? null;
    if (expId == null) throw new Error('a Publeno não devolveu o id do experimento criado');
    const ab = await getAb(expId);
    await q(`UPDATE arb_rewarded_test_runs SET publeno_experiment_id = $2, arm_ids = $3, updated_at = now() WHERE id = $1`, [run.id, expId, JSON.stringify(mapArms(ab, order))]);
  }
  await publenoWriteTool('set_ab_test_status', { id_experiment: expId, action: 'start' });
  await q(`UPDATE arb_rewarded_test_runs SET status = 'running', started_at = now(), error = NULL, attempts = 0, updated_at = now() WHERE id = $1`, [run.id]);
  return expId;
}

/** Soma a série diária da Publeno por versão. */
function resultsOf(ab: AbTest, armIds: Record<string, number>): Record<string, ArmResult> {
  const out: Record<string, ArmResult> = {};
  const now = new Date().toISOString();
  for (const [t, aid] of Object.entries(armIds)) {
    const days = (ab.daily ?? []).filter((d) => d.id_experiment_arm === aid);
    const sum = (k: string) => days.reduce((s, d) => s + (Number(d.metrics?.[k]) || 0), 0);
    out[t] = {
      sessions: Math.round(sum('sessions')), revenueUsd: Number(sum('total_usd').toFixed(4)), pageViews: Math.round(sum('pageviews')),
      rewards: days.some((d) => d.metrics?.reward_rate != null) ? Math.round(sum('reward_rate')) : null,
      probBest: ab.arms.find((a) => a.id_experiment_arm === aid)?.prob_best ?? null, source: `A/B Publeno #${ab.id_experiment}`, updatedAt: now,
    };
  }
  return out;
}

/**
 * Fim do experimento no Pluto: o vencedor assume o bloco da Publeno (o controle é arquivado sem desligar: a configuração
 * lá agora é a do vencedor); as outras versões são arquivadas. winner nulo ou igual ao controle: fica o controle.
 */
async function settleBlocks(run: RunRow, winner: Trigger | null) {
  const control = await one<{ trigger: Trigger; publeno_config_id: string | null }>(`SELECT trigger, publeno_config_id::text FROM arb_rewarded_blocks WHERE id = $1`, [run.control_block_id]);
  const winnerBlock = winner && control && winner !== control.trigger ? run.arm_blocks[winner] ?? null : null;
  const losers = Object.values(run.arm_blocks).filter((id) => id !== run.control_block_id && id !== winnerBlock);
  await tx(async (c) => {
    if (winnerBlock && control?.publeno_config_id) {
      await q(`UPDATE arb_rewarded_blocks SET status = 'archived', publeno_config_id = NULL, publeno_state = NULL, updated_at = now() WHERE id = $1`, [run.control_block_id], c);
      await q(`UPDATE arb_rewarded_blocks SET status = 'active', activated_at = now(), activated_by = NULL, publeno_config_id = $2, publeno_state = 'on',
                 publeno_sync_hash = NULL, publeno_synced_at = now(), publeno_sync_error = NULL, publeno_sync_attempts = 0, updated_at = now() WHERE id = $1`,
        [winnerBlock, control.publeno_config_id], c);
    }
    if (losers.length) await q(`UPDATE arb_rewarded_blocks SET status = 'archived', updated_at = now() WHERE id = ANY($1::bigint[]) AND status <> 'active'`, [losers], c);
  });
  // alinha na Publeno o que o A/B não troca (nome da configuração, dispositivo, textos do modal…): best-effort
  if (winnerBlock) await pushBlock(winnerBlock, true).catch((e) => agentEvent(run.site_id, 'content', 'warn', `Vencedor aplicado na LP ${run.lp_url}, mas o ajuste final do bloco na Publeno falhou: ${errText(e)}.`));
}

/** Encerra o experimento de um teste já decidido ou cancelado (aplica o vencedor ou para, mantendo o controle). */
async function closeRun(run: RunRow, test: TestDb) {
  if (!run.publeno_experiment_id) {
    await q(`UPDATE arb_rewarded_test_runs SET status = 'stopped', ended_at = now(), updated_at = now() WHERE id = $1`, [run.id]);
    await settleBlocks(run, null);
    return;
  }
  const expId = Number(run.publeno_experiment_id);
  const winner = test.status === 'decided' ? test.winner : null;
  const armId = winner ? run.arm_ids[winner] : undefined;
  const ab = await getAb(expId);
  let applied: Trigger | null = null;
  if (ab.status === 'finished') {
    // já encerrado (no painel ou numa tentativa anterior cuja resposta se perdeu): vale o que a Publeno aplicou
    applied = (Object.entries(run.arm_ids).find(([, id]) => id === ab.id_experiment_arm_winner)?.[0] as Trigger | undefined) ?? null;
  } else if (ab.status === 'draft') {
    applied = null;   // rascunho nunca iniciado: nada mudou no site
  } else if (armId != null) {
    await publenoWriteTool('apply_ab_test_winner', { id_experiment: expId, id_experiment_arm: armId });
    applied = winner;
  } else {
    await publenoWriteTool('set_ab_test_status', { id_experiment: expId, action: 'stop' });
  }
  await q(`UPDATE arb_rewarded_test_runs SET status = $2, winner = $3, results = $4, ended_at = now(), error = NULL, updated_at = now() WHERE id = $1`,
    [run.id, applied ? 'applied' : 'stopped', applied, JSON.stringify(ab.status === 'draft' ? run.results : resultsOf(ab, run.arm_ids))]);
  await settleBlocks(run, applied);
}

/** Lê os números do experimento; encerrado no painel da Publeno → acompanha (e assume o vencedor que foi aplicado lá). */
async function syncRun(run: RunRow) {
  const ab = await getAb(Number(run.publeno_experiment_id));
  const results = resultsOf(ab, run.arm_ids);
  if (ab.status === 'finished') {
    const applied = (Object.entries(run.arm_ids).find(([, id]) => id === ab.id_experiment_arm_winner)?.[0] as Trigger | undefined) ?? null;
    await q(`UPDATE arb_rewarded_test_runs SET status = $2, winner = $3, results = $4, synced_at = now(), ended_at = now(), updated_at = now() WHERE id = $1`,
      [run.id, applied ? 'applied' : 'stopped', applied, JSON.stringify(results)]);
    await settleBlocks(run, applied);
    await agentEvent(run.site_id, 'content', 'warn', `O experimento da LP ${run.lp_url} foi encerrado no painel da Publeno (${ab.result ?? 'sem resultado'}${applied ? `, vencedor aplicado: ${armName(applied)}` : ''}). Os números até aqui seguem no teste.`);
    return;
  }
  await q(`UPDATE arb_rewarded_test_runs SET results = $2, synced_at = now(), error = NULL, attempts = 0, updated_at = now() WHERE id = $1`, [run.id, JSON.stringify(results)]);
}

/** Soma as LPs do teste: totais por gatilho e confiança da Publeno ponderada pelas sessões (só experimentos vivos). */
async function aggregate(testId: string, arms: Trigger[]) {
  const runs = await q<{ status: string; results: Record<string, ArmResult> }>(`SELECT status, results FROM arb_rewarded_test_runs WHERE test_id = $1 AND status <> 'failed'`, [testId]);
  const now = new Date().toISOString();
  const out: Record<string, ArmResult> = {};
  for (const t of arms) {
    let sessions = 0, revenue = 0, pv = 0, rewards: number | null = null, pbW = 0, pbS = 0;
    for (const r of runs) {
      const x = r.results?.[t];
      if (!x) continue;
      sessions += x.sessions; revenue += x.revenueUsd; pv += x.pageViews;
      if (x.rewards != null) rewards = (rewards ?? 0) + x.rewards;
      if (r.status === 'running' && x.probBest != null && x.sessions > 0) { pbW += x.probBest * x.sessions; pbS += x.sessions; }
    }
    out[t] = { sessions, revenueUsd: Number(revenue.toFixed(4)), pageViews: pv, rewards, probBest: pbS > 0 ? Number((pbW / pbS).toFixed(4)) : null,
      source: `A/B Publeno (${runs.filter((r) => r.results?.[t]).length} LP)`, updatedAt: now };
  }
  return out;
}

/** Prepara as versões de uma LP: os blocos dos outros gatilhos (gerados pela IA quando faltam), desligados na Publeno. */
async function prepareLp(site: { id: string; hostname: string }, test: TestDb, ctrl: { id: string; lp_url: string; lp_path: string; trigger: Trigger }): Promise<Record<string, string> | null> {
  const arms = test.arms.filter((t) => AB_TRIGGERS.includes(t));
  const armBlocks: Record<string, string> = { [ctrl.trigger]: ctrl.id };
  for (const t of arms.filter((x) => x !== ctrl.trigger)) {
    let b = await one<{ id: string; config: unknown; publeno_state: string | null }>(
      `SELECT id::text, config, publeno_state FROM arb_rewarded_blocks WHERE site_id = $1 AND lp_path = $2 AND trigger = $3 AND status <> 'archived'`, [site.id, ctrl.lp_path, t]);
    if (!b) {
      const lp = lpOf(ctrl.lp_url, site.hostname);
      const g = await generateBlock(site.id, lp, t, 'Versão de um teste de gatilho no A/B da Publeno: mesma LP, mesmo público do bloco atual.', null);
      b = await one<{ id: string; config: unknown; publeno_state: string | null }>(`
        INSERT INTO arb_rewarded_blocks (site_id, lp_url, lp_path, trigger, config, status, source, skill_version, ai_model, ai_rationale)
        VALUES ($1, $2, $3, $4, $5, 'review', 'ai', $6, $7, $8) RETURNING id::text, config, NULL::text AS publeno_state`,
        [site.id, lp.url, lp.path, t, JSON.stringify(g.config), g.skillVersion, g.model, g.rationale]);
    }
    const c = checkBlock(parseConfig(b!.config));
    if (c.errors.length) throw new Error(`o bloco ${armName(t)} da LP tem erros: ${c.errors.join(' · ')}`);
    // dois blocos ligados na mesma LP misturariam as versões: o que entra como versão é desligado na Publeno
    if (b!.publeno_state === 'on') {
      await pushBlock(b!.id, false);
      await q(`UPDATE arb_rewarded_blocks SET status = 'review', updated_at = now() WHERE id = $1 AND status = 'active'`, [b!.id]);
    }
    armBlocks[t] = b!.id;
  }
  return Object.keys(armBlocks).length >= 2 ? armBlocks : null;
}

/**
 * Job agency.content, por site. Só no modo automático (test.publenoAb = "auto" e publenoSync = "auto").
 */
export async function syncSiteTriggerTests(site: { id: string; hostname: string; niche: string; created_by: string | null }): Promise<string> {
  if ((await abTestsMode()) !== 'auto') return '';
  const notes: string[] = [];
  const d = await testDefaults();
  const eligibleSql = `
    SELECT DISTINCT ON (b.lp_path) b.id::text, b.lp_url, b.lp_path, b.trigger
      FROM arb_rewarded_blocks b
     WHERE b.site_id = $1 AND b.status = 'active' AND b.publeno_state = 'on' AND b.publeno_config_id IS NOT NULL AND b.trigger = ANY($2::text[])
       AND NOT EXISTS (SELECT 1 FROM arb_lp_variants v JOIN arb_lp_tests lt ON lt.id = v.test_id WHERE lt.status = 'testing' AND (v.block_id = b.id OR (lt.site_id = b.site_id AND lt.lp_path = b.lp_path)))
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = b.site_id AND r.lp_path = b.lp_path AND (r.test_id = $3::bigint OR r.status IN ('preparing', 'running')))
     ORDER BY b.lp_path, b.activated_at`;

  // 1 · teste novo do site: LP elegível, nenhum gatilho decidido para o site ou o nicho e nenhum teste anterior
  const arms = d.arms.filter((t) => AB_TRIGGERS.includes(t));
  if (arms.length >= 2) {
    const exists = await one(`
      SELECT 1 FROM arb_rewarded_tests WHERE (site_id = $1 OR (site_id IS NULL AND niche = $2 AND status IN ('planned', 'running')))
      UNION ALL SELECT 1 FROM arb_rewarded_defaults WHERE niche = $2 AND (site_id = $1 OR site_id IS NULL) LIMIT 1`, [site.id, site.niche]);
    if (!exists && (await q(eligibleSql, [site.id, arms, 0])).length) {
      await q(`INSERT INTO arb_rewarded_tests (niche, site_id, name, arms, split_method, status, started_at, min_days, min_sessions_per_arm, min_lift_pct, max_pps_drop_pct, max_days, min_confidence, auto)
               VALUES ($1, $2, $3, $4, 'publeno_ab', 'running', now(), $5, $6, $7, $8, $9, $10, true) ON CONFLICT DO NOTHING`,
        [site.niche, site.id, `Gatilho do rewarded · ${site.hostname} · ${arms.map((a) => armName(a)).join(' × ')}`, arms,
          d.minDays, d.minSessionsPerArm, d.minLiftPct, d.maxPagesPerSessionDropPct, d.maxDays, d.minConfidence]);
      await agentEvent(site.id, 'content', 'action', `Teste de gatilho do rewarded criado e iniciado para ${site.hostname} (${arms.map(armName).join(' × ')}), no A/B da Publeno: cada LP com bloco ligado vira um experimento.`);
      notes.push('teste de gatilho criado');
    }
  }

  // 2 · planejados que usam o A/B da Publeno começam sozinhos (um em andamento por escopo)
  await q(`UPDATE arb_rewarded_tests t SET status = 'running', started_at = now(), updated_at = now()
            WHERE t.status = 'planned' AND t.split_method = 'publeno_ab' AND t.niche = $2 AND (t.site_id = $1 OR t.site_id IS NULL)
              AND NOT EXISTS (SELECT 1 FROM arb_rewarded_tests o WHERE o.status = 'running' AND o.niche = t.niche AND COALESCE(o.site_id, 0) = COALESCE(t.site_id, 0))`, [site.id, site.niche])
    .catch((e) => console.error('[agency.content] início de teste de gatilho', errText(e)));

  // 3 · experimentos novos nas LPs do site (testes em andamento que cobrem o site)
  const tests = await q<TestDb>(`${TEST_SQL} WHERE status = 'running' AND split_method = 'publeno_ab' AND niche = $2 AND (site_id = $1 OR site_id IS NULL)`, [site.id, site.niche]);
  let created = 0;
  for (const t of tests) {
    const tArms = t.arms.filter((a) => AB_TRIGGERS.includes(a));
    if (tArms.length < 2) continue;
    const lps = await q<{ id: string; lp_url: string; lp_path: string; trigger: Trigger }>(eligibleSql, [site.id, tArms, t.id]);
    for (const lp of lps) {
      if (created >= NEW_RUNS_PER_PASS) break;
      try {
        const armBlocks = await prepareLp(site, t, lp);
        if (!armBlocks) continue;
        await q(`INSERT INTO arb_rewarded_test_runs (test_id, site_id, lp_path, lp_url, control_block_id, arm_blocks) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
          [t.id, site.id, lp.lp_path, lp.lp_url, lp.id, JSON.stringify(armBlocks)]);
        created++;
      } catch (e) {
        await agentEvent(site.id, 'content', 'warn', `Teste de gatilho "${t.name}": não consegui preparar as versões da LP ${lp.lp_url} (${errText(e)}). Nova tentativa na próxima execução.`,
          { dedupeKey: `rw-ab-prep:${t.id}:${lp.lp_path}` });
      }
    }
  }

  // 4 · iniciar os preparados, ler os em andamento e encerrar os de testes fechados
  const runs = await q<RunRow>(`${RUN_SQL} WHERE r.site_id = $1 AND r.status IN ('preparing', 'running') ORDER BY r.id`, [site.id]);
  const started: string[] = [];
  for (const run of runs) {
    const test = (await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [run.test_id]))!;
    try {
      if (test.status !== 'running') { await closeRun(run, test); continue; }
      if (run.status === 'preparing') { const id = await startRun(run, test.name); started.push(`${run.lp_path} (#${id})`); continue; }
      if (!run.synced_at || Date.now() - Date.parse(run.synced_at) > SYNC_EVERY_MIN * 60_000) await syncRun(run);
    } catch (e) {
      await runFail(run, e, test.status !== 'running' ? 'encerrar' : run.status === 'preparing' ? 'iniciar' : 'ler os resultados de');
    }
  }
  if (started.length) {
    await agentEvent(site.id, 'content', 'action', `Experimentos de gatilho do rewarded iniciados no A/B da Publeno: ${started.join('; ')}.`);
    notes.push(`${started.length} experimento(s) de gatilho iniciado(s)`);
  }

  // 5 · decidir: travas do Pluto + confiança da Publeno; sem vencedor em max_days, inconclusivo
  for (const t of tests) {
    const results = await aggregate(t.id, t.arms);
    if (!t.arms.every((a) => AB_TRIGGERS.includes(a))) continue;   // versão fora do A/B (elemento próprio): decisão na tela
    await q(`UPDATE arb_rewarded_tests SET results = $2, updated_at = now() WHERE id = $1 AND status = 'running'`, [t.id, JSON.stringify(results)]);
    const ev = evaluateTest({ ...t, results });
    const days = ev.days ?? 0;
    if (ev.ready && ev.suggestedWinner) {
      const w = ev.suggestedWinner;
      await recordDecision(t, w, `[automático] ${armName(w)} venceu: ${ev.gates.map((g) => `${g.label} (${g.detail})`).join(' · ')}.`, null);
      await agentEvent(site.id, 'content', 'action', `Teste de gatilho "${t.name}" decidido: ${armName(w)} (vantagem de ${ev.liftPct?.toFixed(1) ?? '—'}%). O vencedor é aplicado na Publeno em cada LP e vira o gatilho padrão das LPs novas.`);
      await notify(site.id, 'content', 'info', `Gatilho do rewarded decidido (${t.site_id ? site.hostname : `nicho ${t.niche}`})`,
        `O teste "${t.name}" terminou: ${armName(w)} venceu pela receita por mil sessões. As LPs do teste recebem o vencedor na Publeno e as LPs novas passam a usar este gatilho.`,
        { link: '/agencia/testes-rewarded', dedupeKey: `rw-ab-decided:${t.id}`, everyHours: 24 * 365, userId: site.created_by });
      notes.push(`teste de gatilho decidido: ${armName(w)}`);
    } else if (days >= t.max_days) {
      await q(`UPDATE arb_rewarded_tests SET status = 'cancelled', ended_at = now(), decision_note = $2, updated_at = now() WHERE id = $1 AND status = 'running'`,
        [t.id, `[automático] Inconclusivo após ${days} dias: ${ev.gates.filter((g) => !g.ok).map((g) => `${g.label} (${g.detail})`).join(' · ') || 'sem dados'}. Fica o gatilho atual de cada LP.`]);
      await agentEvent(site.id, 'content', 'info', `Teste de gatilho "${t.name}" encerrado sem vencedor depois de ${days} dias: cada LP mantém o gatilho atual.`);
      notes.push('teste de gatilho inconclusivo');
    } else continue;
    // encerra já os experimentos do site; os de outros sites do nicho, na rodada de cada um
    const closed = (await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [t.id]))!;
    for (const run of await q<RunRow>(`${RUN_SQL} WHERE r.test_id = $1 AND r.site_id = $2 AND r.status IN ('preparing', 'running')`, [t.id, site.id])) {
      await closeRun(run, closed).catch((e) => runFail(run, e, 'encerrar'));
    }
  }
  return notes.join('; ');
}

/** Encerra já (best-effort) os experimentos de um teste decidido ou cancelado na tela; o que falhar fica para o job. */
export async function closeTestRuns(testId: string) {
  if ((await abTestsMode()) !== 'auto') return;
  const test = await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [testId]);
  if (!test || test.status === 'running' || test.status === 'planned') return;
  for (const run of await q<RunRow>(`${RUN_SQL} WHERE r.test_id = $1 AND r.status IN ('preparing', 'running')`, [testId])) {
    await closeRun(run, test).catch((e) => runFail(run, e, 'encerrar'));
  }
}

/** Experimentos de um teste (para a tela). */
export async function testRuns(testId: string) {
  return q<{ id: string; siteId: string; hostname: string; lpUrl: string; lpPath: string; experimentId: string | null; status: string; winner: string | null; error: string | null; attempts: number; startedAt: string | null; syncedAt: string | null; results: Record<string, ArmResult> }>(`
    SELECT r.id::text, r.site_id::text AS "siteId", d.hostname, r.lp_url AS "lpUrl", r.lp_path AS "lpPath", r.publeno_experiment_id::text AS "experimentId",
           r.status, r.winner, r.error, r.attempts, r.started_at AS "startedAt", r.synced_at AS "syncedAt", r.results
      FROM arb_rewarded_test_runs r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id
     WHERE r.test_id = $1 ORDER BY r.id`, [testId]);
}
