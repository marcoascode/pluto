/**
 * 0.18.63 · Agência Autônoma — teste de LP de uma semana.
 *
 * Cada LP publicada abre um teste (arb_lp_tests) com uma variante por gatilho rewarded (arb_lp_variants). A variante é
 * uma página do WordPress com o mesmo conteúdo da LP e um caminho próprio (a 1ª é a própria LP; as demais
 * "/v{n}-{slug}/"), então cada uma tem o seu bloco na Publeno ("Apenas Páginas" = caminho da variante) e o Journey 360
 * mede o drop-off de cada gatilho separadamente. O prefixo (e não um sufixo) evita que um caminho contenha o outro.
 *
 * Em cada dia de trabalho da janela (véspera de um dia de campanha; padrão domingo a quinta, com as campanhas começando de
 * segunda a sexta às 00:00) o Orquestrador abre uma campanha nova para a próxima variante pronta (bloco ativo). No fim
 * da janela a LP é julgada pelo ROI de todas as campanhas do teste (inclusive as cópias de escala do Otimizador):
 * ROI ≥ ROI mínimo do site → aprovada; abaixo → descartada (não recebe mais campanhas); sem gasto → expirada.
 */
import { one, q } from '../db.js';
import { addDays, today } from '../lib/dates.js';
import { agentEvent, brl, ddmm, notify, pct, syncedMetaAccount, type AgentSite } from './agencyAgents.js';
import { aggregate } from './metrics.js';
import { TRIGGER_LABEL, type Trigger } from './rewardedBlock.js';
import { rewardedSkill } from './rewardedBlockAi.js';

/** Gatilho de uma variante: quiz com 1 a 3 perguntas, card (Elemento Customizado) ou botão (Elemento próprio). */
export const VARIANT_KEYS = ['quiz:1', 'quiz:2', 'quiz:3', 'element_custom', 'element_custom_user'] as const;
export type VariantKey = (typeof VARIANT_KEYS)[number];
/**
 * Ordem padrão: os formatos se alternam a cada campanha (quiz → próprio → quiz → card → quiz) e o quiz cresce de 1 para
 * 3 perguntas. Cinco variantes = os cinco dias de campanha (segunda a sexta) de uma janela de 7 dias.
 */
export const DEFAULT_SEQUENCE: VariantKey[] = ['quiz:1', 'element_custom_user', 'quiz:2', 'element_custom', 'quiz:3'];

export const parseVariant = (k: VariantKey): { trigger: Trigger; questions: number | null } =>
  k.startsWith('quiz:') ? { trigger: 'quiz', questions: Number(k.slice(5)) } : { trigger: k as Trigger, questions: null };

export const variantLabel = (trigger: Trigger, questions: number | null) =>
  trigger === 'quiz' ? `Quiz de ${questions ?? '?'} pergunta${questions === 1 ? '' : 's'}` : TRIGGER_LABEL[trigger].replace(' (card)', '');

/** Slug da variante no WordPress (a 1ª é a própria LP). */
export const variantSlug = (slug: string, seq: number) => (seq === 1 ? slug : `v${seq}-${slug}`.slice(0, 90));

/** Dia da semana (0 = domingo) de uma data ISO. */
export const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

export async function variantSequence(): Promise<VariantKey[]> {
  const p = (await rewardedSkill()).params as { variantSequence?: VariantKey[] };
  const seq = (p.variantSequence ?? []).filter((k) => (VARIANT_KEYS as readonly string[]).includes(k));
  return seq.length ? seq : DEFAULT_SEQUENCE;
}

/** Abre o teste da LP recém-publicada, com as variantes da sequência da Skill. A variante 1 é a própria página. */
export async function createLpTest(site: AgentSite, lp: { taskId: string; draftId: string; keyword: string; title: string; url: string; path: string; wpPageId: number }, testDays: number): Promise<{ testId: string; variants: number }> {
  const seq = await variantSequence();
  const t = (await one<{ id: string }>(`
    INSERT INTO arb_lp_tests (site_id, task_id, lp_draft_id, keyword, title, lp_url, lp_path, wp_page_id, test_days)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::text`,
    [site.id, lp.taskId, lp.draftId, lp.keyword, lp.title, lp.url, lp.path, lp.wpPageId, testDays]))!;
  for (const [i, k] of seq.entries()) {
    const v = parseVariant(k);
    await q(`INSERT INTO arb_lp_variants (test_id, site_id, seq, trigger, quiz_questions, lp_url, lp_path, wp_page_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [t.id, site.id, i + 1, v.trigger, v.questions, i === 0 ? lp.url : null, i === 0 ? lp.path : null, i === 0 ? lp.wpPageId : null]);
  }
  return { testId: t.id, variants: seq.length };
}

/** IDs (internos) das campanhas Meta do teste: as abertas pelas variantes e as cópias de escala delas. */
async function testCampaignIds(testId: string): Promise<string[]> {
  const rows = await q<{ id: string }>(`
    WITH orig AS (
      SELECT t.result->>'metaCampaignId' AS ext FROM arb_lp_variants v JOIN arb_tasks t ON t.id = v.task_id
       WHERE v.test_id = $1 AND t.result ? 'metaCampaignId'),
    copies AS (
      SELECT x.budget_object_id AS ext FROM arb_optimizer_actions x
       WHERE x.action IN ('scale_duplicate', 'scale_winner') AND x.status = 'ok' AND x.meta_campaign_id IN (SELECT ext FROM orig))
    SELECT c.id::text FROM campaigns c WHERE c.platform = 'meta' AND c.external_id IN (SELECT ext FROM orig UNION SELECT ext FROM copies)`, [testId]);
  return rows.map((r) => r.id);
}

export interface LpTestNumbers { spendBrl: number; revenueBrl: number; profitBrl: number; roiPct: number | null; campaigns: number; from: string; to: string }

/** ROI da LP no teste (mesmo cálculo das telas do Pluto), do início da janela até `to`. */
export async function lpTestNumbers(siteDomainId: string, testId: string, from: string, to: string): Promise<LpTestNumbers> {
  const ids = await testCampaignIds(testId);
  if (!ids.length || to < from) return { spendBrl: 0, revenueBrl: 0, profitBrl: 0, roiPct: null, campaigns: ids.length, from, to };
  const m = (await aggregate({ from, to, domainIds: [siteDomainId], filter: null, where: 'm.campaign_id = ANY($5::bigint[])', params: [ids] })).get('');
  return { spendBrl: m?.spend ?? 0, revenueBrl: m?.revenueBrl ?? 0, profitBrl: m?.profit ?? 0, roiPct: m?.roi ?? null, campaigns: ids.length, from, to };
}

/**
 * Julga os testes cuja janela terminou. Precisa da conta de anúncio sincronizada nas últimas 6 h (não decide com dados
 * velhos). Devolve quantos foram decididos.
 */
export async function decideLpTests(site: AgentSite): Promise<number> {
  const day = today();
  const due = await q<{ id: string; title: string; lp_url: string; started_on: string; ends_on: string }>(`
    SELECT id::text, title, lp_url, started_on::text, ends_on::text FROM arb_lp_tests
     WHERE site_id = $1 AND status = 'testing' AND ends_on IS NOT NULL AND ends_on < $2::date ORDER BY id`, [site.id, day]);
  if (!due.length) return 0;
  const acc = await syncedMetaAccount(site.meta_ad_account_id);
  if (!acc?.lastSyncAt || Date.now() - new Date(acc.lastSyncAt).getTime() > 6 * 3_600_000) {
    await agentEvent(site.id, 'orchestrator', 'warn', `${due.length} teste(s) de LP terminaram, mas a conta de anúncio não sincroniza há mais de 6 h: a decisão espera dados novos.`, { dedupeKey: 'lp-test-stale', everyHours: 6 });
    return 0;
  }
  let n = 0;
  for (const t of due) {
    const nums = await lpTestNumbers(site.domain_id, t.id, t.started_on, addDays(day, -1));
    const status = nums.spendBrl <= 0 ? 'expired' : nums.roiPct != null && nums.roiPct >= site.min_roi_pct ? 'approved' : 'discarded';
    const upd = await one<{ id: string }>(`UPDATE arb_lp_tests SET status = $2, result = $3, decided_at = now(), updated_at = now() WHERE id = $1 AND status = 'testing' RETURNING id::text`,
      [t.id, status, JSON.stringify({ ...nums, minRoiPct: site.min_roi_pct })]);
    if (!upd) continue;
    n++;
    await q(`UPDATE arb_lp_variants SET status = 'skipped', updated_at = now() WHERE test_id = $1 AND status IN ('pending', 'created', 'failed')`, [t.id]);
    const nums$ = `ROI ${pct(nums.roiPct)} (mínimo ${pct(site.min_roi_pct)}), gasto ${brl(nums.spendBrl)}, receita ${brl(nums.revenueBrl)}, ${nums.campaigns} campanha(s), de ${ddmm(nums.from)} a ${ddmm(nums.to)}`;
    const msg = status === 'approved'
      ? `LP aprovada no teste de uma semana: "${t.title}" (${t.lp_url}). ${nums$}. As campanhas que sobraram seguem com o Otimizador; nenhuma campanha de teste nova é aberta para ela.`
      : status === 'discarded'
        ? `LP descartada no teste de uma semana: "${t.title}" (${t.lp_url}). ${nums$}. Nenhuma campanha nova será criada para ela.`
        : `Teste da LP "${t.title}" (${t.lp_url}) terminou sem gasto na Meta (as campanhas não chegaram a rodar): marcado como expirado. Reinicie o teste na Atividade dos agentes se quiser testá-la de novo.`;
    await agentEvent(site.id, 'orchestrator', status === 'approved' ? 'action' : 'warn', msg, { data: { lpTestId: t.id, ...nums } });
    await notify(site.id, 'orchestrator', status === 'approved' ? 'info' : 'warn',
      status === 'approved' ? `LP aprovada: ${site.hostname}` : status === 'discarded' ? `LP descartada: ${site.hostname}` : `Teste de LP expirado: ${site.hostname}`, msg,
      { link: `/agencia/sites/${site.id}?aba=lps` }).catch(() => {});
  }
  return n;
}
