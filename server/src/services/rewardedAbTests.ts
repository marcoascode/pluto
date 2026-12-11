/**
 * 0.18.79 · 0.18.80 · Agência Autônoma — testes de gatilho do rewarded rodando no A/B da Publeno (API), decididos pelo Pluto.
 *
 * Liga só com o parâmetro test.publenoAb = "auto" da Skill do Configurador do rewarded (padrão "manual" desde 0.18.80:
 * resultados lançados à mão, como antes) e com publenoSync = "auto". No automático, o job agency.content, por site:
 *  1. CRIA um teste de gatilho do site (quiz × card) quando o site tem LP com bloco ligado na Publeno, nenhum gatilho
 *     decidido (do site ou do nicho) e nenhum teste anterior; teste planejado que usa o A/B da Publeno começa sozinho;
 *  2. PREPARA cada LP do escopo com até test.armsPerLp versões (padrão 8, o máximo da Publeno): o bloco ligado na LP é o
 *     controle; entram o outro formato (o bloco do outro gatilho da LP, ou um gerado pela IA) e versões geradas pela IA
 *     que variam copy, cores, estrutura do quiz, posição do card e ícone, divididas entre os dois formatos. Cria o
 *     experimento "rewarded_copy" (decisão manual: quem decide é o Pluto) e o inicia;
 *  3. LÊ os resultados (get_ab_test, no máximo 1 vez por hora por LP): sessões, receita total, pageviews e rewards de
 *     cada versão, somados dia a dia, e a probabilidade de cada versão ser a melhor;
 *  4. DECIDE o FORMATO pelas travas do teste (somando as versões de cada formato em todas as LPs) mais a confiança da
 *     Publeno; o formato vencedor vira o gatilho padrão das LPs novas. Sem vencedor até max_days: inconclusivo;
 *  5. APLICA em cada LP a melhor versão do formato vencedor (maior chance de ser a melhor). Inconclusivo: a LP só troca
 *     de versão se a Publeno tiver nela um vencedor com a confiança mínima; senão fica o controle. No Pluto, a versão
 *     aplicada vira o bloco da LP (o do mesmo formato é atualizado; troca de formato arquiva o controle).
 * Enquanto a LP está em experimento, os blocos dela ficam travados (sem edição nem envio à Publeno): mudar o controle
 * no meio invalidaria a comparação, e um envio comum desfaria o vencedor aplicado.
 * O "Elemento próprio" fica fora: a Publeno não troca esse gatilho numa versão (o botão depende do HTML da LP).
 *
 * 0.18.81 · Teste de LP de uma semana (lpTests.ts) no A/B da Publeno, independente de publenoAb (só exige publenoSync
 * "auto"): a LP nova ganha o experimento assim que o bloco dela liga na Publeno (ciclo 1: test.lpArms versões, padrão 4 —
 * o bloco atual, o outro formato e uma versão da IA de cada formato). No fim da janela, a versão com chance de ser a
 * melhor ≥ minConfidence é aplicada (senão fica o controle); LP aprovada abre o ciclo 2 com test.armsPerLp versões
 * (padrão 8), que termina quando uma versão chega à confiança depois de minDays dias, ou em maxDays (fica o controle).
 * Estes experimentos não mexem no gatilho padrão do site (isso é dos testes de gatilho).
 */
import { one, q, tx } from '../db.js';
import { HttpError } from '../lib/http.js';
import { agentEvent, notify } from './agencyAgents.js';
import { pushBlock, publenoSyncMode, relinkBlock } from './publenoRewarded.js';
import { CARD_THEME_INFO, checkBlock, lpOf, parseConfig, themeLabel, toPublenoValues, TRIGGER_LABEL, videoLabel, type BlockConfig, type CardConfig, type CardTheme, type ThemeField, type Trigger } from './rewardedBlock.js';
import { generateBlock, generateThemeArms, generateVariants, rewardedSkill } from './rewardedBlockAi.js';
import { siteThemeDecision, themeSettings } from './rewardedCardThemes.js';
import { LEGACY_VARIANT_SQL } from './lpTests.js';
import { AB_TRIGGERS, evaluateTest, recordDecision, testDefaults, type ArmResult, type TestRow } from './rewardedTests.js';
import { publenoDomainId, publenoTool, publenoWriteTool } from './sync/publenoMcp.js';

export const MAX_RUN_ATTEMPTS = 5;
const NEW_RUNS_PER_PASS = 2;
const SYNC_EVERY_MIN = 60;
const AB_TYPE = 'rewarded_copy';
const AB_METRIC = 'total_revenue_per_mille_sessions';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const rawPath = (url: string) => { try { return new URL(url).pathname || '/'; } catch { return '/'; } };
const fmtName = (t: Trigger) => (t === 'quiz' ? 'Quiz' : t === 'element_custom' ? 'Card' : TRIGGER_LABEL[t]);

/** Modo dos testes de gatilho (test.publenoAb; ausente = manual). Depende também do envio dos blocos pela API. */
export async function abTestsMode(): Promise<'auto' | 'manual'> {
  if ((await publenoSyncMode()) !== 'auto') return 'manual';
  return (await testDefaults()).publenoAb;
}

/* ---------------- versões: campos que o tipo rewarded_copy aceita (list_ab_test_types, conferido em 12/2026) ---------------- */
const AB_FIELDS: { name: string; when?: 'quiz' | '!quiz' | 'element_custom'; theme?: ThemeField | 'any' }[] = [
  { name: 'trigger' }, { name: 'message_loading' }, { name: 'message_view_ad' }, { name: 'color_button' }, { name: 'color_text_button' }, { name: 'show_modal_close_button' },
  { name: 'quiz_manual', when: 'quiz' }, { name: 'quiz_destination_mode', when: 'quiz' }, { name: 'quiz_destination_link', when: 'quiz' },
  { name: 'quiz_url_search', when: 'quiz' }, { name: 'quiz_url_replace', when: 'quiz' }, { name: 'message_congratulation', when: 'quiz' },
  { name: 'button_text_congratulation', when: 'quiz' },
  { name: 'title', when: '!quiz' }, { name: 'description', when: '!quiz' }, { name: 'text_button', when: '!quiz' }, { name: 'icon', when: '!quiz' },
  { name: 'color_title', when: '!quiz' }, { name: 'color_description', when: '!quiz' },
  { name: 'element_custom', when: 'element_custom' }, { name: 'element_custom_offset', when: 'element_custom' },
  { name: 'element_custom_lock_scroll', when: 'element_custom' }, { name: 'element_custom_background', when: 'element_custom' },
  // 0.18.90 · modelo do card (os campos de cada modelo só valem nele) e tempo máximo do vídeo (qualquer formato)
  { name: 'video_max_duration' }, { name: 'card_theme', when: 'element_custom' }, { name: 'color_accent', when: 'element_custom', theme: 'any' },
  { name: 'kicker', when: 'element_custom', theme: 'kicker' }, { name: 'highlight_word', when: 'element_custom', theme: 'highlight_word' },
  { name: 'chat_messages', when: 'element_custom', theme: 'chat_messages' }, { name: 'step_labels', when: 'element_custom', theme: 'step_labels' },
  { name: 'question_options', when: 'element_custom', theme: 'question_options' }, { name: 'color_backdrop', when: 'element_custom', theme: 'color_backdrop' },
  // 0.18.92 · "Agora não" (só nos modelos)
  { name: 'show_later_button', when: 'element_custom', theme: 'any' },
];

/** Campos do A/B de uma configuração, como texto (o quiz vai como JSON). */
export function abValues(config: unknown, lpUrl: string): Record<string, string> {
  const cfg = parseConfig(config);
  const v = toPublenoValues(cfg, rawPath(lpUrl), true);
  const out: Record<string, string> = {};
  for (const f of AB_FIELDS) {
    if (f.when === 'quiz' && cfg.trigger !== 'quiz') continue;
    if (f.when === '!quiz' && cfg.trigger === 'quiz') continue;
    if (f.when === 'element_custom' && cfg.trigger !== 'element_custom') continue;
    if (f.theme && cfg.trigger === 'element_custom' && (f.theme === 'any' ? !cfg.card_theme : !CARD_THEME_INFO[cfg.card_theme].fields.includes(f.theme))) continue;
    const x = v[f.name];
    if (x === undefined) continue;
    out[f.name] = typeof x === 'string' ? x : JSON.stringify(x);
  }
  return out;
}
/** Alterações (overrides) de uma versão em relação ao controle (a Publeno recusa versão sem mudança ou repetida). */
function overridesOf(arm: BlockConfig, control: BlockConfig, lpUrl: string): Record<string, string> {
  const a = abValues(arm, lpUrl), c = abValues(control, lpUrl);
  return Object.fromEntries(Object.entries(a).filter(([k, v]) => c[k] !== v));
}

/* ---------------- Publeno ---------------- */
interface AbArm { id_experiment_arm: number; code: string; name: string; is_control: boolean; prob_best: number | null }
interface AbTest {
  id_experiment: number; name: string; status: 'draft' | 'running' | 'paused' | 'finished'; result: string | null; id_experiment_arm_winner: number | null;
  arms: AbArm[]; recommendation?: { outcome?: string; id_experiment_arm?: number } | null;
  daily?: { id_experiment_arm: number; metrics?: Record<string, unknown> }[];
}
const getAb = (id: number) => publenoTool<AbTest>('get_ab_test', { id_experiment: id, daily_days: 120 });

/* ---------------- execuções (uma por teste × LP) ---------------- */
export interface RunArm { name: string; trigger: Trigger; dims: string[]; hypothesis: string; config: BlockConfig }
interface RunRow {
  id: string; test_id: string | null; lp_test_id: string | null; cycle: number; /** 0.18.91 · ciclo de LPs que abriu o experimento */ lp_cycle_id: string | null; site_id: string; lp_path: string; lp_url: string; control_block_id: string; arms: RunArm[];
  publeno_experiment_id: string | null; arm_ids: Record<string, number>; status: 'preparing' | 'running' | 'applied' | 'stopped' | 'failed';
  results: Record<string, ArmResult>; attempts: number; synced_at: string | null; started_at: string | null;
  hostname: string; publeno_domain_id: string | null; created_by: string | null;
}
const RUN_SQL = `
  SELECT r.id::text, r.test_id::text, r.lp_test_id::text, r.cycle, r.lp_cycle_id::text, r.site_id::text, r.lp_path, r.lp_url, r.control_block_id::text, r.arms, r.publeno_experiment_id::text,
         r.arm_ids, r.status, r.results, r.attempts, r.synced_at, r.started_at, d.hostname, d.publeno_domain_id::text, s.created_by::text
    FROM arb_rewarded_test_runs r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id`;

interface TestDb extends TestRow {
  id: string; niche: string; site_id: string | null; name: string; status: string; winner: Trigger | null; max_days: number; auto: boolean; decision_note: string | null;
}
const TEST_SQL = `SELECT id::text, niche, site_id::text, name, arms, split_method, status, winner, min_days, min_sessions_per_arm, min_lift_pct::float,
  max_pps_drop_pct::float, min_confidence::float, max_days, auto, decision_note, results, started_at, ended_at FROM arb_rewarded_tests`;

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

/** Liga cada versão do Pluto ao id da versão na Publeno (pelo nome; na falta, pela ordem em que foram enviadas). */
function mapArms(ab: AbTest, names: string[]): Record<string, number> {
  const sorted = [...ab.arms].sort((a, b) => a.code.localeCompare(b.code));
  const out: Record<string, number> = {};
  names.forEach((n, i) => { const a = ab.arms.find((x) => x.name === n) ?? sorted[i]; if (a) out[String(i)] = a.id_experiment_arm; });
  return out;
}

/** Cria (ou reaproveita, pelo nome) o rascunho do experimento e o inicia. */
async function startRun(run: RunRow, testName: string) {
  const pid = await publenoDomainId({ hostname: run.hostname, publeno_domain_id: run.publeno_domain_id });
  if (pid == null) throw new Error(`o domínio ${run.hostname} não aparece na conta da Publeno`);
  const control = await one<{ id: string; config: unknown; publeno_config_id: string | null; publeno_state: string | null; status: string }>(
    `SELECT id::text, config, publeno_config_id::text, publeno_state, status FROM arb_rewarded_blocks WHERE id = $1`, [run.control_block_id]);
  if (!control || control.status !== 'active' || control.publeno_state !== 'on' || !control.publeno_config_id) throw new Error('o bloco de controle não está mais ligado na Publeno');
  let expId = run.publeno_experiment_id ? Number(run.publeno_experiment_id) : null;
  const name = (run.test_id ? `Pluto #${run.test_id} · ${run.lp_path}` : `Pluto LP #${run.lp_test_id} · ciclo ${run.cycle} · ${run.lp_path}`).slice(0, 255);

  if (expId == null) {
    // o controle na Publeno precisa estar igual ao do Pluto (o experimento compara contra o que está lá)
    await pushBlock(control.id, true);
    const ctrlCfg = parseConfig(control.config);
    const list = async () => (await publenoTool<{ tests?: { id_experiment: number; name: string }[] }>('list_ab_tests', { id_domain: pid, status: 'draft', type: AB_TYPE, limit: 200 }))?.tests ?? [];
    expId = (await list()).find((t) => t.name === name)?.id_experiment ?? null;
    const arms = run.arms.map((a, i) => (i === 0 ? { name: a.name } : { name: a.name, overrides: overridesOf(a.config, ctrlCfg, run.lp_url) }));
    const hyp = run.arms.slice(1).map((a) => `${a.name}: ${a.hypothesis}`).join(' | ');
    const res = await publenoWriteTool<{ id_experiment?: number; experiment?: { id_experiment?: number } }>('create_ab_test', {
      type: AB_TYPE, id_domain: pid, subject_id: Number(control.publeno_config_id), name, primary_metric: AB_METRIC, decision_mode: 'manual',
      arms, max_days: 90, confidence: (await testDefaults()).minConfidence, hypothesis: `Teste do Pluto "${testName}". ${hyp}`.slice(0, 2000),
      ...(expId != null ? { id_experiment: expId } : {}),
    });
    expId = res?.id_experiment ?? res?.experiment?.id_experiment ?? expId ?? (await list()).find((t) => t.name === name)?.id_experiment ?? null;
    if (expId == null) throw new Error('a Publeno não devolveu o id do experimento criado');
    const ab = await getAb(expId);
    await q(`UPDATE arb_rewarded_test_runs SET publeno_experiment_id = $2, arm_ids = $3, updated_at = now() WHERE id = $1`,
      [run.id, expId, JSON.stringify(mapArms(ab, run.arms.map((a) => a.name)))]);
  }
  await publenoWriteTool('set_ab_test_status', { id_experiment: expId, action: 'start' });
  await q(`UPDATE arb_rewarded_test_runs SET status = 'running', started_at = now(), error = NULL, attempts = 0, updated_at = now() WHERE id = $1`, [run.id]);
  return expId;
}

/** Soma a série diária da Publeno por versão (chave = posição da versão no Pluto). */
function resultsOf(ab: AbTest, armIds: Record<string, number>): Record<string, ArmResult> {
  const out: Record<string, ArmResult> = {};
  const now = new Date().toISOString();
  for (const [i, aid] of Object.entries(armIds)) {
    const days = (ab.daily ?? []).filter((d) => d.id_experiment_arm === aid);
    const sum = (k: string) => days.reduce((s, d) => s + (Number(d.metrics?.[k]) || 0), 0);
    out[i] = {
      sessions: Math.round(sum('sessions')), revenueUsd: Number(sum('total_usd').toFixed(4)), pageViews: Math.round(sum('pageviews')),
      rewards: days.some((d) => d.metrics?.reward_rate != null) ? Math.round(sum('reward_rate')) : null,
      probBest: ab.arms.find((a) => a.id_experiment_arm === aid)?.prob_best ?? null, source: `A/B Publeno #${ab.id_experiment}`, updatedAt: now,
    };
  }
  return out;
}
const armIndexOf = (run: RunRow, armId: number | null | undefined) => {
  const hit = Object.entries(run.arm_ids).find(([, id]) => id === armId);
  return hit ? Number(hit[0]) : null;
};

/**
 * Fim do experimento no Pluto. A versão aplicada vira o bloco da LP: mesmo formato do controle → a configuração do
 * controle é atualizada; outro formato → o bloco desse formato na LP (existente ou novo) assume o bloco da Publeno e o
 * controle é arquivado sem desligar (a configuração lá agora é a da versão). Controle ou nenhuma → nada muda.
 */
async function settleBlocks(run: RunRow, armIndex: number | null) {
  const arm = armIndex != null && armIndex > 0 ? run.arms[armIndex] : null;
  if (!arm) return;
  const control = await one<{ trigger: Trigger; publeno_config_id: string | null }>(`SELECT trigger, publeno_config_id::text FROM arb_rewarded_blocks WHERE id = $1`, [run.control_block_id]);
  if (!control?.publeno_config_id) return;
  let target = run.control_block_id;
  await tx(async (c) => {
    if (arm.trigger === control.trigger) {
      await q(`UPDATE arb_rewarded_blocks SET config = $2, publeno_sync_hash = NULL, updated_at = now() WHERE id = $1`, [run.control_block_id, JSON.stringify(arm.config)], c);
      return;
    }
    await q(`UPDATE arb_rewarded_blocks SET status = 'archived', publeno_config_id = NULL, publeno_state = NULL, updated_at = now() WHERE id = $1`, [run.control_block_id], c);
    const other = await one<{ id: string }>(`SELECT id::text FROM arb_rewarded_blocks WHERE site_id = $1 AND lp_path = $2 AND trigger = $3 AND status <> 'archived'`,
      [run.site_id, run.lp_path, arm.trigger], c);
    if (other) {
      await q(`UPDATE arb_rewarded_blocks SET config = $2, source = 'ai', ai_rationale = $3 WHERE id = $1`, [other.id, JSON.stringify(arm.config), `Vencedora do A/B: ${arm.name}. ${arm.hypothesis}`], c);
      target = other.id;
    } else {
      const r = await one<{ id: string }>(`INSERT INTO arb_rewarded_blocks (site_id, lp_url, lp_path, trigger, config, status, source, ai_rationale)
        VALUES ($1, $2, $3, $4, $5, 'review', 'ai', $6) RETURNING id::text`, [run.site_id, run.lp_url, run.lp_path, arm.trigger, JSON.stringify(arm.config), `Vencedora do A/B: ${arm.name}. ${arm.hypothesis}`], c);
      target = r!.id;
    }
    await q(`UPDATE arb_rewarded_blocks SET status = 'active', activated_at = now(), activated_by = NULL, publeno_config_id = $2, publeno_state = 'on',
               publeno_sync_hash = NULL, publeno_synced_at = now(), publeno_sync_error = NULL, publeno_sync_attempts = 0, updated_at = now() WHERE id = $1`,
      [target, control.publeno_config_id], c);
  });
  // alinha na Publeno o que o A/B não troca (nome da configuração, dispositivo, textos do modal…): best-effort
  await pushBlock(target, true).catch((e) => agentEvent(run.site_id, 'content', 'warn', `Versão vencedora aplicada na LP ${run.lp_url}, mas o ajuste final do bloco na Publeno falhou: ${errText(e)}.`));
}

/** Versão a aplicar numa LP: a melhor do formato vencedor; sem formato vencedor, só a vencedora confiante da Publeno. */
function pickArm(run: RunRow, ab: AbTest | null, winner: Trigger | null, minConfidence: number): number | null {
  const results = ab ? resultsOf(ab, run.arm_ids) : run.results;
  if (winner) {
    const cands = run.arms.map((a, i) => ({ i, a, pb: results[String(i)]?.probBest ?? null })).filter((x) => x.a.trigger === winner && run.arm_ids[String(x.i)] != null);
    if (!cands.length) return null;
    const withData = cands.filter((x) => x.pb != null);
    if (!withData.length) return cands.some((x) => x.i === 0) ? 0 : null;
    return withData.sort((a, b) => b.pb! - a.pb!)[0].i;
  }
  // sem formato vencedor: só a versão com chance de ser a melhor ≥ minConfidence
  const best = Object.entries(results).filter(([, x]) => x.probBest != null).sort((a, b) => b[1].probBest! - a[1].probBest!)[0];
  return best && best[1].probBest! >= minConfidence ? Number(best[0]) : null;
}

/** Como escolher a versão no fim: formato vencedor, só vencedora confiante, ou nenhuma (fica o controle). */
type ClosePick = { winner: Trigger | null; confidentOnly: boolean; minConfidence: number };
function pickFor(test: TestDb): ClosePick {
  const conf = Number(test.min_confidence ?? 0.95);
  if (test.status === 'decided') return { winner: test.winner, confidentOnly: false, minConfidence: conf };
  // cancelado pelo prazo (automático): a vencedora confiante da LP; cancelado na tela: nada muda
  return { winner: null, confidentOnly: test.status === 'cancelled' && !!test.decision_note?.startsWith('[automático]'), minConfidence: conf };
}

/** Encerra o experimento (aplica uma versão ou para, mantendo o controle). */
async function closeRun(run: RunRow, how: ClosePick) {
  if (!run.publeno_experiment_id) {
    await q(`UPDATE arb_rewarded_test_runs SET status = 'stopped', ended_at = now(), updated_at = now() WHERE id = $1`, [run.id]);
    return;
  }
  const expId = Number(run.publeno_experiment_id);
  const ab = await getAb(expId);
  let applied: number | null = null;
  if (ab.status === 'finished') {
    // já encerrado (no painel ou numa tentativa anterior cuja resposta se perdeu): vale o que a Publeno aplicou
    applied = armIndexOf(run, ab.id_experiment_arm_winner);
  } else if (ab.status !== 'draft') {
    const pick = how.winner ? pickArm(run, ab, how.winner, how.minConfidence) : how.confidentOnly ? pickArm(run, ab, null, how.minConfidence) : null;
    if (pick != null && pick > 0) {
      await publenoWriteTool('apply_ab_test_winner', { id_experiment: expId, id_experiment_arm: run.arm_ids[String(pick)] });
      applied = pick;
    } else {
      await publenoWriteTool('set_ab_test_status', { id_experiment: expId, action: 'stop' });
    }
  }
  await q(`UPDATE arb_rewarded_test_runs SET status = $2, winner_arm = $3, winner = $4, results = $5, ended_at = now(), error = NULL, updated_at = now() WHERE id = $1`,
    [run.id, applied != null && applied > 0 ? 'applied' : 'stopped', applied, applied != null ? run.arms[applied]?.trigger ?? null : null,
      JSON.stringify(ab.status === 'draft' ? run.results : resultsOf(ab, run.arm_ids))]);
  await settleBlocks(run, applied);
}

/** Lê os números do experimento; encerrado no painel da Publeno → acompanha (e assume a versão aplicada lá). */
async function syncRun(run: RunRow) {
  const ab = await getAb(Number(run.publeno_experiment_id));
  const results = resultsOf(ab, run.arm_ids);
  if (ab.status === 'finished') {
    const applied = armIndexOf(run, ab.id_experiment_arm_winner);
    await q(`UPDATE arb_rewarded_test_runs SET status = $2, winner_arm = $3, winner = $4, results = $5, synced_at = now(), ended_at = now(), updated_at = now() WHERE id = $1`,
      [run.id, applied != null && applied > 0 ? 'applied' : 'stopped', applied, applied != null ? run.arms[applied]?.trigger ?? null : null, JSON.stringify(results)]);
    await settleBlocks(run, applied);
    await agentEvent(run.site_id, 'content', 'warn', `O experimento da LP ${run.lp_url} foi encerrado no painel da Publeno (${ab.result ?? 'sem resultado'}${applied ? `, versão aplicada: ${run.arms[applied]?.name}` : ''}). Os números até aqui seguem no teste.`);
    return;
  }
  await q(`UPDATE arb_rewarded_test_runs SET results = $2, synced_at = now(), error = NULL, attempts = 0, updated_at = now() WHERE id = $1`, [run.id, JSON.stringify(results)]);
}

/**
 * Soma por FORMATO (gatilho) todas as versões de todas as LPs do teste. A chance de um formato ter a melhor versão numa
 * LP é a soma das chances das versões dele; entre LPs, média ponderada pelas sessões (só experimentos no ar).
 */
async function aggregate(testId: string, triggers: Trigger[]) {
  const runs = await q<{ status: string; arms: RunArm[]; results: Record<string, ArmResult> }>(`SELECT status, arms, results FROM arb_rewarded_test_runs WHERE test_id = $1 AND status <> 'failed'`, [testId]);
  const now = new Date().toISOString();
  const out: Record<string, ArmResult> = {};
  for (const t of triggers) {
    let sessions = 0, revenue = 0, pv = 0, rewards: number | null = null, pbW = 0, pbS = 0, lps = 0;
    for (const r of runs) {
      const idx = (r.arms ?? []).map((a, i) => (a.trigger === t ? String(i) : null)).filter((x): x is string => x != null && !!r.results?.[x]);
      if (!idx.length) continue;
      lps++;
      let s = 0, pb: number | null = null;
      for (const i of idx) {
        const x = r.results[i];
        s += x.sessions; revenue += x.revenueUsd; pv += x.pageViews;
        if (x.rewards != null) rewards = (rewards ?? 0) + x.rewards;
        if (x.probBest != null) pb = (pb ?? 0) + x.probBest;
      }
      sessions += s;
      if (r.status === 'running' && pb != null && s > 0) { pbW += Math.min(1, pb) * s; pbS += s; }
    }
    out[t] = { sessions, revenueUsd: Number(revenue.toFixed(4)), pageViews: pv, rewards, probBest: pbS > 0 ? Number((pbW / pbS).toFixed(4)) : null,
      source: `A/B Publeno (${lps} LP)`, updatedAt: now };
  }
  return out;
}

/**
 * Versões de uma LP: controle, o outro formato (bloco existente da LP ou gerado pela IA) e versões da IA (copy, cores,
 * estrutura, posição, ícone) divididas entre os formatos, até armsPerLp. O bloco do outro formato, se estiver ligado na
 * Publeno, é desligado (dois blocos na mesma página misturariam as versões).
 */
async function prepareLp(site: { id: string; hostname: string; niche: string }, triggers: Trigger[], ctrl: { id: string; lp_url: string; lp_path: string; trigger: Trigger; config: unknown }, armsPerLp: number,
  lpTestId: string | null = null): Promise<RunArm[]> {
  const lp = lpOf(ctrl.lp_url, site.hostname);
  const ctrlCfg = parseConfig(ctrl.config);
  const arms: RunArm[] = [{ name: `Atual · ${fmtName(ctrl.trigger)}`, trigger: ctrl.trigger, dims: [], hypothesis: 'Controle: o bloco ligado hoje.', config: ctrlCfg }];
  const others = triggers.filter((t) => AB_TRIGGERS.includes(t) && t !== ctrl.trigger);
  const bases: { trigger: Trigger; config: BlockConfig }[] = [{ trigger: ctrl.trigger, config: ctrlCfg }];
  // 0.18.82 · teste de LP do modelo antigo (5 páginas): os blocos das páginas antigas (quiz de 2 e 3 perguntas, card)
  // entram como versões, sem gastar IA; o card antigo também serve de base do outro formato
  if (lpTestId) {
    const old = await q<{ seq: number; trigger: Trigger; quiz_questions: number | null; config: unknown }>(`
      SELECT v.seq, v.trigger, v.quiz_questions, b.config FROM arb_lp_variants v JOIN arb_rewarded_blocks b ON b.id = v.block_id
       WHERE v.test_id = $1 AND ${LEGACY_VARIANT_SQL} AND v.trigger = ANY($2::text[]) ORDER BY v.seq`, [lpTestId, [...AB_TRIGGERS]]);
    for (const o of old) {
      if (arms.length >= armsPerLp) break;
      const cfg = parseConfig(o.config);
      if (cfg.trigger !== o.trigger || checkBlock(cfg).errors.length) continue;
      const same = o.trigger === ctrl.trigger;
      const label = o.trigger === 'quiz' ? (o.quiz_questions ? `Quiz de ${o.quiz_questions}p` : 'Quiz') : fmtName(o.trigger);
      arms.push({ name: `${label} · página ${o.seq} antiga`, trigger: o.trigger, dims: same ? ['estrutura', 'copy'] : ['formato'],
        hypothesis: `Bloco da página ${o.seq} do teste no modelo antigo, agora testado na LP original.`, config: cfg });
      if (!same && !bases.some((b) => b.trigger === o.trigger)) bases.push({ trigger: o.trigger, config: cfg });
    }
  }
  for (const t of others) {
    if (arms.length >= armsPerLp) break;
    if (bases.some((b) => b.trigger === t)) continue;
    const b = await one<{ id: string; config: unknown; publeno_state: string | null }>(
      `SELECT id::text, config, publeno_state FROM arb_rewarded_blocks WHERE site_id = $1 AND lp_path = $2 AND trigger = $3 AND status <> 'archived'`, [site.id, ctrl.lp_path, t]);
    let cfg = b ? parseConfig(b.config) : null;
    if (!cfg || checkBlock(cfg).errors.length) cfg = (await generateBlock(site.id, lp, t, 'Versão de outro formato num teste A/B da Publeno: mesma LP, mesmo público do bloco atual.', null)).config;
    if (b?.publeno_state === 'on') {
      await pushBlock(b.id, false);
      await q(`UPDATE arb_rewarded_blocks SET status = 'review', updated_at = now() WHERE id = $1 AND status = 'active'`, [b.id]);
    }
    arms.push({ name: `${fmtName(t)} · formato`, trigger: t, dims: ['formato'], hypothesis: `O ${fmtName(t).toLowerCase()} pode render mais por sessão que o ${fmtName(ctrl.trigger).toLowerCase()}.`, config: cfg });
    bases.push({ trigger: t, config: cfg });
  }
  // 0.18.90 · tempo máximo do vídeo: com 6 versões ou mais, até 2 versões do controle em que só o vídeo muda (sem IA)
  const sp = (await rewardedSkill()).params;
  const ts = themeSettings(sp, site.niche);
  if (armsPerLp >= 6) {
    for (const d of ts.videoTest.filter((x) => x !== ctrlCfg.video_max_duration).slice(0, 2)) {
      if (arms.length >= armsPerLp - 1) break;
      arms.push({ name: `${fmtName(ctrl.trigger)} · vídeo ${videoLabel(d)}`, trigger: ctrl.trigger, dims: ['video'],
        hypothesis: d === '0' ? 'Sem limite de duração entram vídeos mais longos e mais caros.' : `Vídeo de até ${d} s: mais gente assiste até o fim e libera o conteúdo.`,
        config: { ...ctrlCfg, video_max_duration: d } as BlockConfig });
    }
  }
  // 0.18.92 · saída do card: com 4 versões ou mais, uma versão do card (com modelo) trocando o "Agora não" pelo X. Nunca sem
  // nenhuma saída: a versão sem "Agora não" sempre liga o X
  const card = bases.find((b) => b.config.trigger === 'element_custom' && (b.config as CardConfig).card_theme)?.config as CardConfig | undefined;
  if (card && sp.laterButton?.test !== false && armsPerLp >= 4 && arms.length < armsPerLp - 1) {
    const noLater = card.show_later_button === '1';
    arms.push(noLater
      ? { name: 'Card · só o X (sem Agora não)', trigger: 'element_custom', dims: ['saida'], config: { ...card, show_later_button: '0', show_modal_close_button: '1' },
          hypothesis: 'Sem o "Agora não" embaixo do botão (fica só o X no canto), menos gente fecha o card sem ver o anúncio.' }
      : { name: 'Card · com Agora não', trigger: 'element_custom', dims: ['saida'], config: { ...card, show_later_button: '1' },
          hypothesis: 'Com o "Agora não", o card parece menos agressivo e mais gente clica no botão.' });
  }
  // 0.18.90 · torneio de modelos do card do site (sem vencedor e modo "tournament"): as vagas do card trocam o modelo
  const tournament = ts.mode === 'tournament' && !(await siteThemeDecision(site.id)) && ts.candidates.length > 0;
  // vagas restantes divididas entre os formatos (o do controle primeiro)
  const free = armsPerLp - arms.length;
  const share = bases.map((_, i) => Math.floor(free / bases.length) + (i < free % bases.length ? 1 : 0));
  for (const [i, base] of bases.entries()) {
    if (share[i] <= 0) continue;
    let left = share[i];
    if (tournament && base.config.trigger === 'element_custom') {
      const themes = (await themeQueue(site.id, ts.candidates)).filter((t) => t !== (base.config as { card_theme: CardTheme }).card_theme).slice(0, left);
      const vs = await generateThemeArms(site.id, lp, base.config, themes, null);
      for (const v of vs) arms.push({ name: `${fmtName(base.trigger)} · ${v.name}`.slice(0, 120), trigger: base.trigger, dims: v.dims, hypothesis: v.hypothesis, config: v.config });
      left -= vs.length;
    }
    if (left <= 0) continue;
    const vs = await generateVariants(site.id, lp, base.config, left, null);
    for (const v of vs) arms.push({ name: `${fmtName(base.trigger)} · ${v.name}`.slice(0, 120), trigger: base.trigger, dims: v.dims, hypothesis: v.hypothesis, config: v.config });
  }
  // nomes únicos (a Publeno liga as versões pelo nome) e nenhuma versão igual ao controle ou a outra
  const seen = new Set<string>();
  const names = new Set<string>();
  const out: RunArm[] = [];
  for (const a of arms) {
    const key = out.length ? JSON.stringify(overridesOf(a.config, ctrlCfg, ctrl.lp_url)) : '{}';
    if (out.length && (key === '{}' || seen.has(key))) continue;
    seen.add(key);
    let n = a.name, k = 2;
    while (names.has(n)) n = `${a.name} ${k++}`;
    names.add(n);
    out.push({ ...a, name: n });
    if (out.length >= armsPerLp) break;
  }
  if (out.length < 2) throw new Error('não sobrou nenhuma versão diferente do controle');
  return out;
}

/* ---------------- 0.18.90 · torneio de modelos do card por site ---------------- */
/** Candidatos na ordem do torneio: os menos testados no site primeiro (número de versões nos experimentos), depois a lista. */
async function themeQueue(siteId: string, candidates: CardTheme[]): Promise<CardTheme[]> {
  const rows = await q<{ theme: string; n: number }>(`
    SELECT COALESCE(a->'config'->>'card_theme', '') AS theme, count(*)::int AS n
      FROM arb_rewarded_test_runs r, jsonb_array_elements(r.arms) a
     WHERE r.site_id = $1 AND r.status <> 'failed' AND a->>'trigger' = 'element_custom' GROUP BY 1`, [siteId]);
  const used = new Map(rows.map((r) => [r.theme, r.n]));
  return [...candidates].sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0) || candidates.indexOf(a) - candidates.indexOf(b));
}

export interface ThemeStanding { theme: CardTheme; label: string; sessions: number; revenueUsd: number; pageViews: number; rpmSessions: number | null; lps: number }
/** Números de cada modelo do card no site: soma das versões de card de todos os experimentos (fora os que falharam). */
export async function themeStandings(siteId: string): Promise<{ standings: ThemeStanding[]; since: string | null }> {
  const runs = await q<{ arms: RunArm[]; results: Record<string, ArmResult>; started_at: string | null }>(
    `SELECT arms, results, started_at FROM arb_rewarded_test_runs WHERE site_id = $1 AND status <> 'failed'`, [siteId]);
  const by = new Map<CardTheme, ThemeStanding>();
  let since: string | null = null;
  for (const r of runs) {
    const seen = new Set<CardTheme>();
    (r.arms ?? []).forEach((a, i) => {
      if (a.trigger !== 'element_custom') return;
      const t = ((a.config as { card_theme?: CardTheme }).card_theme ?? '') as CardTheme;
      const x = r.results?.[String(i)];
      const cur = by.get(t) ?? { theme: t, label: themeLabel(t), sessions: 0, revenueUsd: 0, pageViews: 0, rpmSessions: null, lps: 0 };
      if (x) { cur.sessions += x.sessions; cur.revenueUsd += x.revenueUsd; cur.pageViews += x.pageViews; }
      if (!seen.has(t)) { cur.lps++; seen.add(t); }
      by.set(t, cur);
    });
    if (seen.size > 1 && r.started_at && (!since || r.started_at < since)) since = r.started_at;
  }
  const standings = [...by.values()].map((x) => ({ ...x, revenueUsd: Number(x.revenueUsd.toFixed(4)), rpmSessions: x.sessions > 0 ? (x.revenueUsd / x.sessions) * 1000 : null }))
    .sort((a, b) => (b.rpmSessions ?? -1) - (a.rpmSessions ?? -1));
  return { standings, since };
}

/**
 * Decide o modelo do card do site com as travas do teste de gatilho (test.minDays, minSessionsPerArm, minLiftPct):
 * todos os modelos testados com sessões suficientes e o líder com a vantagem mínima sobre o segundo → vencedor. Sem
 * vencedor em 2 × test.maxDays: inconclusivo (fica o modelo base). Devolve uma nota para o resumo do job.
 */
async function decideCardTheme(site: Site): Promise<string> {
  const p = (await rewardedSkill()).params;
  const ts = themeSettings(p, site.niche);
  if (ts.mode !== 'tournament' || await siteThemeDecision(site.id)) return '';
  const { standings, since } = await themeStandings(site.id);
  if (!since || standings.length < 2) return '';
  const d = await testDefaults();
  const days = Math.floor((Date.now() - Date.parse(since)) / 86_400_000);
  const allSampled = standings.every((x) => x.sessions >= d.minSessionsPerArm);
  const [lead, second] = standings;
  const lift = lead.rpmSessions != null && second?.rpmSessions ? ((lead.rpmSessions - second.rpmSessions) / second.rpmSessions) * 100 : null;
  const table = standings.map((x) => `${x.label}: ${x.sessions} sessões, US$ ${x.rpmSessions?.toFixed(2) ?? '—'}/mil`).join('; ');
  let status: 'decided' | 'inconclusive', theme: CardTheme, note: string;
  if (days >= d.minDays && allSampled && lift != null && lift >= d.minLiftPct && !ts.blocked.includes(lead.theme)) {
    status = 'decided'; theme = lead.theme;
    note = `[automático] ${lead.label} venceu com ${lift.toFixed(1)}% a mais de receita por mil sessões que ${second.label}, depois de ${days} dias. ${table}.`;
  } else if (days >= 2 * d.maxDays) {
    status = 'inconclusive'; theme = ts.base;
    note = `[automático] Sem modelo vencedor em ${days} dias (${!allSampled ? `algum modelo abaixo de ${d.minSessionsPerArm} sessões` : `vantagem de ${lift?.toFixed(1) ?? '—'}%, mínimo ${d.minLiftPct}%`}): fica ${themeLabel(ts.base)}. ${table}.`;
  } else return '';
  const ins = await one(`INSERT INTO arb_card_theme_decisions (site_id, status, card_theme, results, note) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (site_id) DO NOTHING RETURNING site_id`,
    [site.id, status, theme, JSON.stringify(standings), note.slice(0, 2000)]);
  if (!ins) return '';
  await agentEvent(site.id, 'content', 'action', `Torneio de modelos do Card da Publeno em ${site.hostname}: ${note.replace('[automático] ', '')} Os cards novos do site usam ${themeLabel(theme)}; os experimentos seguintes variam a copy dentro dele.`);
  await notify(site.id, 'content', 'info', `Modelo do card ${status === 'decided' ? 'decidido' : 'sem vencedor'} (${site.hostname})`,
    `${status === 'decided' ? `${themeLabel(theme)} venceu o torneio de modelos do Card da Publeno` : 'O torneio de modelos do Card da Publeno terminou sem vencedor'}. Veja em Testes de gatilho do rewarded.`,
    { link: '/agencia/testes-rewarded', dedupeKey: `card-theme:${site.id}`, everyHours: 24 * 365, userId: site.created_by });
  return status === 'decided' ? `modelo do card decidido: ${themeLabel(theme)}` : 'torneio de modelos do card sem vencedor';
}

const ELIGIBLE_SQL = `
    SELECT DISTINCT ON (b.lp_path) b.id::text, b.lp_url, b.lp_path, b.trigger, b.config
      FROM arb_rewarded_blocks b
     WHERE b.site_id = $1 AND b.status = 'active' AND b.publeno_state = 'on' AND b.publeno_config_id IS NOT NULL AND b.trigger = ANY($2::text[])
       AND NOT EXISTS (SELECT 1 FROM arb_lp_variants v JOIN arb_lp_tests lt ON lt.id = v.test_id WHERE lt.status = 'testing' AND (v.block_id = b.id OR (lt.site_id = b.site_id AND lt.lp_path = b.lp_path)))
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = b.site_id AND r.lp_path = b.lp_path AND (r.test_id = $3::bigint OR r.status IN ('preparing', 'running')))
     ORDER BY b.lp_path, b.activated_at`;
type Site = { id: string; hostname: string; niche: string; created_by: string | null };
type Ctrl = { id: string; lp_url: string; lp_path: string; trigger: Trigger; config: unknown };

/** Testes de gatilho automáticos (test.publenoAb = "auto"): criar, iniciar planejados e abrir os experimentos das LPs. */
async function triggerTestsSetup(site: Site, budget: { left: number }, notes: string[]) {
  const d = await testDefaults();
  const armsPerLp = Math.min(8, Math.max(2, d.armsPerLp));
  // 1 · teste novo do site: LP elegível, nenhum gatilho decidido para o site ou o nicho e nenhum teste anterior
  const arms = d.arms.filter((t) => AB_TRIGGERS.includes(t));
  if (arms.length >= 2) {
    const exists = await one(`
      SELECT 1 FROM arb_rewarded_tests WHERE (site_id = $1 OR (site_id IS NULL AND niche = $2 AND status IN ('planned', 'running')))
      UNION ALL SELECT 1 FROM arb_rewarded_defaults WHERE niche = $2 AND (site_id = $1 OR site_id IS NULL) LIMIT 1`, [site.id, site.niche]);
    if (!exists && (await q(ELIGIBLE_SQL, [site.id, arms, 0])).length) {
      await q(`INSERT INTO arb_rewarded_tests (niche, site_id, name, arms, split_method, status, started_at, min_days, min_sessions_per_arm, min_lift_pct, max_pps_drop_pct, max_days, min_confidence, auto)
               VALUES ($1, $2, $3, $4, 'publeno_ab', 'running', now(), $5, $6, $7, $8, $9, $10, true) ON CONFLICT DO NOTHING`,
        [site.niche, site.id, `Gatilho do rewarded · ${site.hostname} · ${arms.map(fmtName).join(' × ')}`, arms,
          d.minDays, d.minSessionsPerArm, d.minLiftPct, d.maxPagesPerSessionDropPct, d.maxDays, d.minConfidence]);
      await agentEvent(site.id, 'content', 'action', `Teste de gatilho do rewarded criado e iniciado para ${site.hostname} (${arms.map(fmtName).join(' × ')}), no A/B da Publeno: cada LP com bloco ligado vira um experimento com até ${armsPerLp} versões.`);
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
  for (const t of tests) {
    const tArms = t.arms.filter((a) => AB_TRIGGERS.includes(a));
    if (tArms.length < 2) continue;
    for (const lp of await q<Ctrl>(ELIGIBLE_SQL, [site.id, tArms, t.id])) {
      if (budget.left <= 0) return;
      try {
        const runArms = await prepareLp(site, t.arms, lp, armsPerLp);
        await q(`INSERT INTO arb_rewarded_test_runs (test_id, site_id, lp_path, lp_url, control_block_id, arms) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
          [t.id, site.id, lp.lp_path, lp.lp_url, lp.id, JSON.stringify(runArms)]);
        budget.left--;
      } catch (e) {
        await agentEvent(site.id, 'content', 'warn', `Teste de gatilho "${t.name}": não consegui preparar as versões da LP ${lp.lp_url} (${errText(e)}). Nova tentativa na próxima execução.`,
          { dedupeKey: `rw-ab-prep:${t.id}:${lp.lp_path}` });
      }
    }
  }
}

/**
 * 0.18.91 · A/B de cada LP do ciclo de LPs aberto (lpCycles.ts): LP nova, mantida do ciclo anterior ou existente escolhida,
 * mesmo com o teste de uma semana já encerrado. Uma vez por ciclo de LPs: conta qualquer experimento da página aberto
 * desde a abertura do ciclo (inclusive o ciclo 1 de uma LP nova e os que falharam, para não repetir a preparação sem fim).
 * LP sem experimento de ciclo 1 ganha o de lpArms versões (com os blocos das páginas antigas); as demais, armsPerLp.
 * As campanhas do ciclo esperam este experimento sair do preparo (openCycleCampaigns).
 */
async function cycleLpsSetup(site: Site, budget: { left: number }) {
  // 0.18.92 · qualquer bloco ligado conta (o Botão do meu site também): abControlFor troca para quiz ou card
  const cands = await q<CycleLp>(`
    SELECT DISTINCT ON (t.id) t.id::text AS lp_test_id, t.title, t.lp_path, t.lp_url, c.id::text AS cycle_id, c.seq AS cycle_seq
      FROM arb_lp_cycles c JOIN arb_lp_tests t ON t.id = ANY(c.lp_test_ids)
     WHERE c.site_id = $1 AND c.status IN ('generating', 'running') AND t.status <> 'cancelled'
       -- 0.18.94 · bloco ativo no Pluto basta: sem vínculo com a Publeno, abControlFor refaz o vínculo pelo nome
       AND EXISTS (SELECT 1 FROM arb_rewarded_blocks b WHERE b.site_id = t.site_id AND b.lp_path = t.lp_path AND b.status = 'active')
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = c.site_id AND r.lp_path = t.lp_path
                        AND (r.lp_cycle_id = c.id OR r.created_at >= c.created_at OR r.status IN ('preparing', 'running')))
     ORDER BY t.id LIMIT 8`, [site.id]);
  for (const c of cands) {
    if (budget.left <= 0) return;
    try {
      const r = await prepareCycleLp(site, c);
      if (!r) continue;
      budget.left--;
      await agentEvent(site.id, 'content', 'action', `Ciclo de LPs ${c.cycle_seq}, LP "${c.title}": A/B do rewarded preparado com ${r.arms.length} versões (${r.arms.map((a) => a.name).join('; ')}). Ele entra no ar na Publeno em seguida, e as campanhas da LP abrem depois disso.`);
    } catch (e) {
      await agentEvent(site.id, 'content', 'warn', `Ciclo de LPs ${c.cycle_seq}, LP "${c.title}": não consegui preparar o A/B do rewarded (${errText(e)}). Nova tentativa na próxima execução (ou use "Gerar teste A/B na Publeno" na aba LPs e rewarded); as campanhas da LP esperam até 24 h do bloco ligado.`,
        { dedupeKey: `rw-ab-cycle:${c.cycle_id}:${c.lp_test_id}`, everyHours: 6 });
    }
  }
}

type CycleLp = { lp_test_id: string; title: string; lp_path: string; lp_url: string; cycle_id: string | null; cycle_seq: number | null };

/** Prepara (sem iniciar) o experimento de uma LP; null quando outro experimento da página entrou antes. */
async function prepareCycleLp(site: Site, c: CycleLp): Promise<{ id: string; arms: RunArm[] } | null> {
  const d = await testDefaults();
  const hasC1 = !!(await one(`SELECT 1 FROM arb_rewarded_test_runs WHERE lp_test_id = $1 AND cycle = 1`, [c.lp_test_id]));
  // fora de um ciclo de LPs, LP que já saiu do teste de uma semana vai no ciclo 2 (o ciclo 1 termina com essa semana)
  const testing = !!(await one(`SELECT 1 FROM arb_lp_tests WHERE id = $1 AND status = 'testing'`, [c.lp_test_id]));
  const cycle = hasC1 || (!c.cycle_id && !testing) ? 2 : 1;
  const ctrl = await abControlFor(site, c);
  const runArms = await prepareLp(site, [...AB_TRIGGERS], ctrl, Math.min(8, Math.max(2, cycle === 1 ? d.lpArms : d.armsPerLp)), cycle === 1 ? c.lp_test_id : null);
  const ins = await one<{ id: string }>(`INSERT INTO arb_rewarded_test_runs (lp_test_id, cycle, lp_cycle_id, site_id, lp_path, lp_url, control_block_id, arms) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT DO NOTHING RETURNING id::text`, [c.lp_test_id, cycle, c.cycle_id, site.id, ctrl.lp_path, ctrl.lp_url, ctrl.id, JSON.stringify(runArms)]);
  return ins ? { id: ins.id, arms: runArms } : null;
}

/**
 * 0.18.92 · Bloco de controle do A/B de uma LP. O A/B da Publeno só testa Quiz e Card da Publeno, com o bloco testado
 * ligado. LP com o Botão do meu site ligado (as do modelo antigo): o quiz ou o card da LP (o que existir válido, senão um
 * novo da IA, no gatilho padrão da Skill) passa a ser o bloco ligado da página, e o Botão do meu site é desligado na
 * Publeno, para a página não ter dois rewarded. Sem bloco ligado na LP, erro com o motivo.
 */
async function abControlFor(site: Site, lp: { lp_path: string; lp_url: string; title: string }): Promise<Ctrl> {
  const SEL = `SELECT id::text, lp_url, lp_path, trigger, config FROM arb_rewarded_blocks`;
  // 0.18.94 · bloco ativo no Pluto sem vínculo (ou com o estado desatualizado): procura na Publeno pelo nome e refaz o vínculo
  const loose = await q<{ id: string; trigger: Trigger; publeno_config_id: string | null; publeno_state: string | null }>(`
    SELECT id::text, trigger, publeno_config_id::text, publeno_state FROM arb_rewarded_blocks
     WHERE site_id = $1 AND lp_path = $2 AND status = 'active' AND (publeno_config_id IS NULL OR publeno_state IS DISTINCT FROM 'on')`, [site.id, lp.lp_path]);
  const why: string[] = [];
  for (const b of loose) {
    try {
      const r = await relinkBlock(b.id);
      if (r.idConfig == null) why.push(`${fmtName(b.trigger)}: ${r.reason}`);
      else if (!r.on) why.push(`${fmtName(b.trigger)}: o bloco ${r.idConfig} está desligado na Publeno`);
      else await agentEvent(site.id, 'content', 'info', `LP "${lp.title}": o bloco ${fmtName(b.trigger).toLowerCase()} estava ativo no Pluto sem vínculo com a Publeno; vínculo refeito com o bloco ${r.idConfig} (ligado lá).`);
    } catch (e) { why.push(`${fmtName(b.trigger)}: ${errText(e)}`); }
  }
  const on = await q<Ctrl>(`${SEL} WHERE site_id = $1 AND lp_path = $2 AND status = 'active' AND publeno_state = 'on' AND publeno_config_id IS NOT NULL
    ORDER BY activated_at DESC NULLS LAST`, [site.id, lp.lp_path]);
  const ab = on.find((b) => AB_TRIGGERS.includes(b.trigger));
  if (ab) return ab;
  const own = on.find((b) => b.trigger === 'element_custom_user');
  if (!own) throw new Error(`a LP não tem bloco rewarded ativo e ligado na Publeno${why.length ? ` (${why.join('; ')})` : loose.length ? '' : ' (nenhum bloco desta página está ativo no Pluto)'}`);
  const sp = (await rewardedSkill()).params;
  const pref: Trigger = sp.defaultTrigger && AB_TRIGGERS.includes(sp.defaultTrigger) ? sp.defaultTrigger : 'quiz';
  const others = await q<Ctrl>(`${SEL} WHERE site_id = $1 AND lp_path = $2 AND status <> 'archived' AND trigger = ANY($3::text[])
    ORDER BY (trigger = $4) DESC, updated_at DESC`, [site.id, lp.lp_path, [...AB_TRIGGERS], pref]);
  let pick = others.find((b) => !checkBlock(parseConfig(b.config)).errors.length);
  if (!pick) {
    const g = await generateBlock(site.id, lpOf(lp.lp_url, site.hostname), pref, 'Bloco da LP para o A/B da Publeno: a LP usava o Botão do meu site, que o A/B não testa.', null);
    const why = `A LP usava o Botão do meu site, que o A/B da Publeno não testa: este bloco vira o controle do A/B. ${g.rationale}`;
    const same = others.find((b) => b.trigger === pref);
    const r = same
      ? await one<{ id: string }>(`UPDATE arb_rewarded_blocks SET config = $2, source = 'ai', ai_rationale = $3, publeno_sync_hash = NULL, updated_at = now() WHERE id = $1 RETURNING id::text`, [same.id, JSON.stringify(g.config), why])
      : await one<{ id: string }>(`INSERT INTO arb_rewarded_blocks (site_id, lp_url, lp_path, trigger, config, status, source, ai_rationale)
          VALUES ($1, $2, $3, $4, $5, 'review', 'ai', $6) RETURNING id::text`, [site.id, own.lp_url, lp.lp_path, pref, JSON.stringify(g.config), why]);
    pick = { id: r!.id, lp_url: own.lp_url, lp_path: lp.lp_path, trigger: pref, config: g.config };
  }
  // liga o novo controle; só depois desliga o Botão do meu site (se isso falhar, desfaz para não ficar com dois)
  await pushBlock(pick.id, true);
  await q(`UPDATE arb_rewarded_blocks SET status = 'active', activated_at = now(), activated_by = NULL, updated_at = now() WHERE id = $1`, [pick.id]);
  try {
    await pushBlock(own.id, false);
  } catch (e) {
    await pushBlock(pick.id, false).catch(() => {});
    await q(`UPDATE arb_rewarded_blocks SET status = 'review', updated_at = now() WHERE id = $1`, [pick.id]);
    throw new Error(`não consegui desligar o Botão do meu site na Publeno para ligar o ${fmtName(pick.trigger).toLowerCase()}: ${errText(e)}`);
  }
  await q(`UPDATE arb_rewarded_blocks SET status = 'review', updated_at = now() WHERE id = $1 AND status = 'active'`, [own.id]);
  await agentEvent(site.id, 'content', 'action', `LP "${lp.title}": o Botão do meu site foi desligado na Publeno e o ${fmtName(pick.trigger).toLowerCase()} da LP foi ligado no lugar, porque o A/B da Publeno só testa Quiz e Card da Publeno. O botão que está no texto da LP deixa de abrir o anúncio.`);
  return (await one<Ctrl>(`${SEL} WHERE id = $1`, [pick.id]))!;
}

/**
 * 0.18.92 · "Gerar teste A/B na Publeno" (aba LPs e rewarded): prepara e inicia já o experimento de uma LP, quando o agente
 * não o criou. Vale para LP de ciclo de LPs aberto (fica ligado ao ciclo) ou fora dele (termina como o ciclo 2: vencedora
 * confiante após minDays, ou maxDays).
 */
const abNowBusy = new Set<string>();
export async function createLpAbNow(lpTestId: string): Promise<{ experimentId: number | null; arms: string[]; warning: string | null }> {
  // 0.18.93 · um por LP por vez (clique duplo, ou o clique repetido depois de a tela desistir de esperar)
  if (abNowBusy.has(lpTestId)) throw new HttpError(409, 'ab_busy', 'O A/B desta LP já está sendo gerado: aguarde alguns minutos e atualize a página.');
  abNowBusy.add(lpTestId);
  try { return await createLpAbNowInner(lpTestId); } finally { abNowBusy.delete(lpTestId); }
}
async function createLpAbNowInner(lpTestId: string): Promise<{ experimentId: number | null; arms: string[]; warning: string | null }> {
  if ((await publenoSyncMode()) !== 'auto') throw new HttpError(409, 'publeno_sync_manual', 'O envio dos blocos à Publeno está em "manual" (parâmetro publenoSync da Skill do rewarded): o A/B só é criado com o envio automático.');
  const t = await one<{ id: string; title: string; lp_path: string; lp_url: string; status: string; site_id: string }>(
    `SELECT id::text, title, lp_path, lp_url, status, site_id::text FROM arb_lp_tests WHERE id = $1`, [lpTestId]);
  if (!t) throw new HttpError(404, 'not_found', 'Teste de LP não encontrado.');
  if (t.status === 'cancelled') throw new HttpError(409, 'lp_test_cancelled', 'O teste desta LP foi cancelado.');
  const live = await one<{ status: string; exp: string | null }>(`SELECT status, publeno_experiment_id::text AS exp FROM arb_rewarded_test_runs
    WHERE site_id = $1 AND lp_path = $2 AND status IN ('preparing', 'running') LIMIT 1`, [t.site_id, t.lp_path]);
  if (live) throw new HttpError(409, 'ab_live', live.exp ? `A LP já tem um A/B no ar na Publeno (experimento #${live.exp}).` : 'A LP já tem um A/B em preparo: ele entra no ar na próxima execução do Gerador de conteúdo.');
  const site = await one<Site>(`SELECT s.id::text, d.hostname, s.niche, s.created_by::text FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.id = $1`, [t.site_id]);
  if (!site) throw new HttpError(404, 'not_found', 'Site da Agência não encontrado.');
  const cyc = await one<{ id: string; seq: number }>(`SELECT id::text, seq FROM arb_lp_cycles WHERE site_id = $1 AND status IN ('generating', 'running') AND $2::bigint = ANY(lp_test_ids)`, [site.id, t.id]);
  let prepared: { id: string; arms: RunArm[] } | null;
  try {
    prepared = await prepareCycleLp(site, { lp_test_id: t.id, title: t.title, lp_path: t.lp_path, lp_url: t.lp_url, cycle_id: cyc?.id ?? null, cycle_seq: cyc?.seq ?? null });
  } catch (e) {
    // 0.18.93 · o motivo fica também na Atividade (a tela pode ter desistido de esperar)
    await agentEvent(site.id, 'content', 'warn', `${cyc ? `Ciclo de LPs ${cyc.seq}, ` : ''}LP "${t.title}": "Gerar teste A/B na Publeno" falhou: ${errText(e)}.`).catch(() => {});
    if (e instanceof HttpError) throw e;
    throw new HttpError(409, 'ab_prepare_failed', `Não consegui preparar o A/B: ${errText(e)}.`);
  }
  if (!prepared) throw new HttpError(409, 'ab_live', 'Outro A/B desta LP entrou em preparo agora: ele vai ao ar na próxima execução do Gerador de conteúdo.');
  const arms = prepared.arms.map((a) => a.name);
  await agentEvent(site.id, 'content', 'action', `${cyc ? `Ciclo de LPs ${cyc.seq}, ` : ''}LP "${t.title}": A/B do rewarded gerado à mão com ${arms.length} versões (${arms.join('; ')}).`);
  const run = (await one<RunRow>(`${RUN_SQL} WHERE r.id = $1`, [prepared.id]))!;
  try {
    const id = await startRun(run, `LP ${run.lp_path} · ciclo ${run.cycle}`);
    await agentEvent(site.id, 'content', 'action', `Experimento do rewarded iniciado no A/B da Publeno: ${run.lp_path} (#${id}, ${arms.length} versões).`);
    return { experimentId: id, arms, warning: null };
  } catch (e) {
    await runFail(run, e, 'iniciar');
    return { experimentId: null, arms, warning: `As versões foram preparadas, mas a Publeno recusou o início (${errText(e)}). O Gerador de conteúdo tenta de novo na próxima execução.` };
  }
}

/**
 * 0.18.81 · Experimentos das LPs novas: ciclo 1 (lpArms versões) quando o bloco da LP liga na Publeno durante o teste de
 * uma semana; ciclo 2 (armsPerLp versões) quando a LP é aprovada e o ciclo 1 terminou.
 */
async function lpTestsSetup(site: Site, budget: { left: number }) {
  const d = await testDefaults();
  const lpArms = Math.min(8, Math.max(2, d.lpArms));
  const armsPerLp = Math.min(8, Math.max(2, d.armsPerLp));
  const live = `NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.site_id = b.site_id AND r.lp_path = b.lp_path AND r.status IN ('preparing', 'running'))`;
  const cands = await q<Ctrl & { lp_test_id: string; cycle: number; title: string }>(`
    SELECT b.id::text, b.lp_url, b.lp_path, b.trigger, b.config, t.id::text AS lp_test_id, 1 AS cycle, t.title
      FROM arb_lp_tests t JOIN arb_lp_variants v ON v.test_id = t.id AND v.seq = 1 JOIN arb_rewarded_blocks b ON b.id = v.block_id
     WHERE t.site_id = $1 AND t.status = 'testing' AND b.status = 'active' AND b.publeno_state = 'on' AND b.publeno_config_id IS NOT NULL AND b.trigger = ANY($2::text[])
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.lp_test_id = t.id AND r.cycle = 1) AND ${live}
    UNION ALL
    SELECT b.id::text, b.lp_url, b.lp_path, b.trigger, b.config, t.id::text, 2, t.title
      FROM arb_lp_tests t JOIN arb_rewarded_blocks b ON b.site_id = t.site_id AND b.lp_path = t.lp_path
     WHERE t.site_id = $1 AND t.status = 'approved' AND b.status = 'active' AND b.publeno_state = 'on' AND b.publeno_config_id IS NOT NULL AND b.trigger = ANY($2::text[])
       -- 0.18.83 · LP aprovada no modelo antigo (sem ciclo 1) também abre o ciclo 2
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.lp_test_id = t.id AND r.cycle = 1 AND r.status IN ('preparing', 'running'))
       AND NOT EXISTS (SELECT 1 FROM arb_rewarded_test_runs r WHERE r.lp_test_id = t.id AND r.cycle = 2) AND ${live}
     ORDER BY 7, 6 LIMIT 5`, [site.id, [...AB_TRIGGERS]]);
  for (const c of cands) {
    if (budget.left <= 0) return;
    try {
      const runArms = await prepareLp(site, [...AB_TRIGGERS], c, c.cycle === 1 ? lpArms : armsPerLp, c.cycle === 1 ? c.lp_test_id : null);
      await q(`INSERT INTO arb_rewarded_test_runs (lp_test_id, cycle, site_id, lp_path, lp_url, control_block_id, arms) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
        [c.lp_test_id, c.cycle, site.id, c.lp_path, c.lp_url, c.id, JSON.stringify(runArms)]);
      budget.left--;
    } catch (e) {
      await agentEvent(site.id, 'content', 'warn', `A/B do rewarded da LP "${c.title}" (ciclo ${c.cycle}): não consegui preparar as versões (${errText(e)}). Nova tentativa na próxima execução${c.cycle === 1 ? '; a campanha da LP espera até o A/B sair do preparo ou a preparação desistir' : ''}.`,
        { dedupeKey: `rw-ab-lp:${c.lp_test_id}:${c.cycle}` });
    }
  }
}

/** Fim do experimento de uma LP nova: ciclo 1 com o fim do teste de uma semana; ciclo 2 com vencedora confiante após minDays, ou em maxDays. */
async function lpRunDue(run: RunRow, d: Awaited<ReturnType<typeof testDefaults>>): Promise<boolean> {
  const days = run.started_at ? Math.floor((Date.now() - Date.parse(run.started_at)) / 86_400_000) : 0;
  // 0.18.91 · experimento do ciclo de LPs: termina com o ciclo (fechado ou passado o último dia), ou antes, com
  // vencedora confiante depois de minDays dias
  if (run.lp_cycle_id) {
    const c = await one<{ open: boolean }>(`SELECT (status IN ('generating', 'running') AND ends_on >= current_date) AS open FROM arb_lp_cycles WHERE id = $1`, [run.lp_cycle_id]);
    if (!c?.open) return true;
    if (!run.started_at) return false;
    const best = Math.max(0, ...Object.values(run.results ?? {}).map((x) => x.probBest ?? 0));
    return days >= d.minDays && best >= d.minConfidence;
  }
  if (run.cycle === 1) {
    // 0.18.83 · ciclo 1 dura lpAbDays (padrão 10) do início do experimento, mesmo com a LP já aprovada; LP descartada,
    // expirada ou cancelada encerra antes; experimento que não saiu do preparo desiste quando o teste da LP acaba
    const t = await one<{ status: string }>(`SELECT status FROM arb_lp_tests WHERE id = $1`, [run.lp_test_id]);
    if (!t || ['discarded', 'expired', 'cancelled'].includes(t.status)) return true;
    if (!run.started_at) return t.status !== 'testing';
    return days >= d.lpAbDays;
  }
  if (!run.started_at) return false;
  if (days >= d.maxDays) return true;
  const best = Math.max(0, ...Object.values(run.results ?? {}).map((x) => x.probBest ?? 0));
  return days >= d.minDays && best >= d.minConfidence;
}

/**
 * Job agency.content, por site (só com publenoSync = "auto"): experimentos das LPs novas (sempre) e testes de gatilho
 * (só com test.publenoAb = "auto"); depois inicia, lê e encerra os experimentos do site.
 */
export async function syncSiteAbRuns(site: Site): Promise<string> {
  if ((await publenoSyncMode()) !== 'auto') return '';
  const notes: string[] = [];
  const d = await testDefaults();
  const budget = { left: NEW_RUNS_PER_PASS };
  await cycleLpsSetup(site, budget).catch((e) => console.error('[agency.content] A/B do ciclo de LPs', errText(e)));
  await lpTestsSetup(site, budget).catch((e) => console.error('[agency.content] A/B das LPs', errText(e)));
  if (d.publenoAb === 'auto') await triggerTestsSetup(site, budget, notes).catch((e) => console.error('[agency.content] testes de gatilho', errText(e)));

  // iniciar os preparados, ler os em andamento e encerrar os que terminaram
  const runs = await q<RunRow>(`${RUN_SQL} WHERE r.site_id = $1 AND r.status IN ('preparing', 'running') ORDER BY r.id`, [site.id]);
  const started: string[] = [];
  const closedLp: string[] = [];
  for (const run of runs) {
    const test = run.test_id ? (await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [run.test_id]))! : null;
    let what = run.status === 'preparing' ? 'iniciar' : 'ler os resultados de';
    try {
      if (test && test.status !== 'running') { what = 'encerrar'; await closeRun(run, pickFor(test)); continue; }
      if (!test && run.status === 'running') {
        if (!run.synced_at || Date.now() - Date.parse(run.synced_at) > SYNC_EVERY_MIN * 60_000) {
          await syncRun(run);
          run.results = (await one<{ results: Record<string, ArmResult> }>(`SELECT results FROM arb_rewarded_test_runs WHERE id = $1`, [run.id]))?.results ?? run.results;
        }
        if (await lpRunDue(run, d)) {
          what = 'encerrar';
          const fresh = (await one<RunRow>(`${RUN_SQL} WHERE r.id = $1 AND r.status = 'running'`, [run.id]));
          if (fresh) { await closeRun(fresh, { winner: null, confidentOnly: true, minConfidence: d.minConfidence }); closedLp.push(`${run.lp_path} (ciclo ${run.cycle})`); }
        }
        continue;
      }
      if (!test && run.status === 'preparing' && (run.cycle === 1 || run.lp_cycle_id) && await lpRunDue(run, d)) {   // a semana (ou o ciclo de LPs) acabou antes de o A/B sair
        await q(`UPDATE arb_rewarded_test_runs SET status = 'stopped', ended_at = now(), updated_at = now() WHERE id = $1`, [run.id]);
        continue;
      }
      if (run.status === 'preparing') {
        const id = await startRun(run, test?.name ?? `LP ${run.lp_path} · ciclo ${run.cycle}`);
        started.push(`${run.lp_path} (#${id}, ${run.arms.length} versões${test ? '' : `, ciclo ${run.cycle} da LP`})`);
        continue;
      }
      if (!run.synced_at || Date.now() - Date.parse(run.synced_at) > SYNC_EVERY_MIN * 60_000) await syncRun(run);
    } catch (e) {
      await runFail(run, e, what);
    }
  }
  if (started.length) {
    await agentEvent(site.id, 'content', 'action', `Experimentos do rewarded iniciados no A/B da Publeno: ${started.join('; ')}.`);
    notes.push(`${started.length} experimento(s) do rewarded iniciado(s)`);
  }
  if (closedLp.length) {
    await agentEvent(site.id, 'content', 'action', `A/B do rewarded encerrado nas LPs ${closedLp.join(', ')}: aplicada a versão com chance de ser a melhor de pelo menos ${Math.round(d.minConfidence * 100)}%, quando houve (senão fica o bloco atual). LP aprovada abre o ciclo 2, com até ${d.armsPerLp} versões.`);
    notes.push(`${closedLp.length} A/B de LP encerrado(s)`);
  }

  // 0.18.90 · modelo do card do site (torneio)
  const themeNote = await decideCardTheme(site).catch((e) => { console.error('[agency.content] modelo do card', errText(e)); return ''; });
  if (themeNote) notes.push(themeNote);

  // decidir o formato dos testes de gatilho: travas do Pluto + confiança da Publeno; sem vencedor em max_days, inconclusivo
  const tests = d.publenoAb === 'auto'
    ? await q<TestDb>(`${TEST_SQL} WHERE status = 'running' AND split_method = 'publeno_ab' AND niche = $2 AND (site_id = $1 OR site_id IS NULL)`, [site.id, site.niche]) : [];
  for (const t of tests) {
    if (!t.arms.every((a) => AB_TRIGGERS.includes(a))) continue;   // versão fora do A/B (elemento próprio): decisão na tela
    const results = await aggregate(t.id, t.arms);
    await q(`UPDATE arb_rewarded_tests SET results = $2, updated_at = now() WHERE id = $1 AND status = 'running'`, [t.id, JSON.stringify(results)]);
    const ev = evaluateTest({ ...t, results });
    const days = ev.days ?? 0;
    if (ev.ready && ev.suggestedWinner) {
      const w = ev.suggestedWinner;
      await recordDecision(t, w, `[automático] ${fmtName(w)} venceu: ${ev.gates.map((g) => `${g.label} (${g.detail})`).join(' · ')}.`, null);
      await agentEvent(site.id, 'content', 'action', `Teste de gatilho "${t.name}" decidido: ${fmtName(w)} (vantagem de ${ev.liftPct?.toFixed(1) ?? '—'}%). Cada LP recebe na Publeno a melhor versão do ${fmtName(w).toLowerCase()}, e ele vira o gatilho padrão das LPs novas.`);
      await notify(site.id, 'content', 'info', `Gatilho do rewarded decidido (${t.site_id ? site.hostname : `nicho ${t.niche}`})`,
        `O teste "${t.name}" terminou: ${fmtName(w)} venceu pela receita por mil sessões. Cada LP do teste recebe a melhor versão do ${fmtName(w).toLowerCase()} na Publeno, e as LPs novas passam a usar este gatilho.`,
        { link: '/agencia/testes-rewarded', dedupeKey: `rw-ab-decided:${t.id}`, everyHours: 24 * 365, userId: site.created_by });
      notes.push(`teste de gatilho decidido: ${fmtName(w)}`);
    } else if (days >= t.max_days) {
      await q(`UPDATE arb_rewarded_tests SET status = 'cancelled', ended_at = now(), decision_note = $2, updated_at = now() WHERE id = $1 AND status = 'running'`,
        [t.id, `[automático] Inconclusivo após ${days} dias: ${ev.gates.filter((g) => !g.ok).map((g) => `${g.label} (${g.detail})`).join(' · ') || 'sem dados'}. Cada LP só troca de versão se a Publeno tiver nela um vencedor confiante.`]);
      await agentEvent(site.id, 'content', 'info', `Teste de gatilho "${t.name}" encerrado sem formato vencedor depois de ${days} dias: cada LP só troca de versão onde a Publeno tem vencedor confiante.`);
      notes.push('teste de gatilho inconclusivo');
    } else continue;
    // encerra já os experimentos do site; os de outros sites do nicho, na rodada de cada um
    const closed = (await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [t.id]))!;
    for (const run of await q<RunRow>(`${RUN_SQL} WHERE r.test_id = $1 AND r.site_id = $2 AND r.status IN ('preparing', 'running')`, [t.id, site.id])) {
      await closeRun(run, pickFor(closed)).catch((e) => runFail(run, e, 'encerrar'));
    }
  }
  return notes.join('; ');
}

/** Encerra já (best-effort) os experimentos de um teste decidido ou cancelado na tela; o que falhar fica para o job. */
export async function closeTestRuns(testId: string) {
  if ((await publenoSyncMode()) !== 'auto') return;
  const test = await one<TestDb>(`${TEST_SQL} WHERE id = $1`, [testId]);
  if (!test || test.status === 'running' || test.status === 'planned') return;
  for (const run of await q<RunRow>(`${RUN_SQL} WHERE r.test_id = $1 AND r.status IN ('preparing', 'running')`, [testId])) {
    await closeRun(run, pickFor(test)).catch((e) => runFail(run, e, 'encerrar'));
  }
}

/** 0.18.81 · Experimentos de um teste de LP (para a tela). */
export async function lpTestRuns(lpTestId: string) {
  const rows = await q<{ id: string; cycle: number; experimentId: string | null; status: string; winnerArm: number | null; error: string | null; startedAt: string | null; syncedAt: string | null;
    results: Record<string, ArmResult>; arms: RunArm[] }>(`
    SELECT r.id::text, r.cycle, r.publeno_experiment_id::text AS "experimentId", r.status, r.winner_arm AS "winnerArm", r.error, r.started_at AS "startedAt",
           r.synced_at AS "syncedAt", r.results, r.arms FROM arb_rewarded_test_runs r WHERE r.lp_test_id = $1 ORDER BY r.cycle, r.id`, [lpTestId]);
  return rows.map(({ arms, ...r }) => ({ ...r, arms: (arms ?? []).map((a) => ({ name: a.name, trigger: a.trigger, dims: a.dims, hypothesis: a.hypothesis })) }));
}

/** Experimentos de um teste (para a tela): versões sem a configuração completa. */
export async function testRuns(testId: string) {
  const rows = await q<{ id: string; siteId: string; hostname: string; lpUrl: string; lpPath: string; experimentId: string | null; status: string; winner: string | null; winnerArm: number | null;
    error: string | null; attempts: number; startedAt: string | null; syncedAt: string | null; results: Record<string, ArmResult>; arms: RunArm[] }>(`
    SELECT r.id::text, r.site_id::text AS "siteId", d.hostname, r.lp_url AS "lpUrl", r.lp_path AS "lpPath", r.publeno_experiment_id::text AS "experimentId",
           r.status, r.winner, r.winner_arm AS "winnerArm", r.error, r.attempts, r.started_at AS "startedAt", r.synced_at AS "syncedAt", r.results, r.arms
      FROM arb_rewarded_test_runs r JOIN arb_sites s ON s.id = r.site_id JOIN domains d ON d.id = s.domain_id
     WHERE r.test_id = $1 ORDER BY r.id`, [testId]);
  return rows.map(({ arms, ...r }) => ({ ...r, arms: (arms ?? []).map((a) => ({ name: a.name, trigger: a.trigger, dims: a.dims, hypothesis: a.hypothesis })) }));
}
