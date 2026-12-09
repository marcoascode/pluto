/**
 * 0.18.36 · Agência Autônoma — teste de gatilho do rewarded por nicho (quiz × card × elemento próprio).
 *
 * Métrica de decisão: RECEITA POR MIL SESSÕES de cada versão (rewarded + display + Publeno Ads), não a taxa de conclusão:
 * cada gatilho mostra o anúncio a um público diferente (todos na entrada, quem rola até o card, quem clica no botão) e muda
 * quantas páginas a visita vê depois. Controle: páginas por sessão não podem cair mais que o limite em relação à melhor versão.
 *
 * Travas (todas precisam passar para sugerir um vencedor): dias mínimos desde o início, sessões mínimas em CADA versão e
 * vantagem mínima da líder sobre a segunda. Com só os totais por versão não dá para calcular a confiança estatística:
 * quando o teste roda no A/B da Publeno, a confiança dela vale como trava adicional (anotada na decisão).
 *
 * 0.18.79 · No A/B da Publeno (split_method "publeno_ab", parâmetro test.publenoAb = "auto"; padrão "manual" desde 0.18.80), os resultados chegam
 * sozinhos (rewardedAbTests.ts) e a confiança vira a trava "confidence": probabilidade de a líder ser a melhor, média
 * das LPs ponderada pelas sessões, de no mínimo min_confidence.
 */
import { one, q, tx } from '../db.js';
import { rewardedSkill } from './rewardedBlockAi.js';
import { TRIGGERS, type Trigger } from './rewardedBlock.js';

export interface ArmResult { sessions: number; revenueUsd: number; pageViews: number; rewards: number | null; source?: string | null; updatedAt?: string; /** 0.18.79 · A/B da Publeno */ probBest?: number | null }
export interface ArmEval {
  trigger: Trigger; sessions: number; revenueUsd: number; pageViews: number; rewards: number | null; probBest: number | null;
  rpmSessions: number | null; pagesPerSession: number | null; rewardRate: number | null;
}
export interface TestEval {
  arms: ArmEval[]; leader: Trigger | null; liftPct: number | null; days: number | null;
  gates: { key: 'days' | 'sessions' | 'lift' | 'pages' | 'confidence'; label: string; ok: boolean; detail: string }[];
  ready: boolean; suggestedWinner: Trigger | null;
}
export interface TestRow {
  arms: Trigger[]; results: Record<string, ArmResult>; started_at: string | null; ended_at: string | null;
  min_days: number; min_sessions_per_arm: number; min_lift_pct: number | string; max_pps_drop_pct: number | string;
  split_method?: string; min_confidence?: number | string | null;
}

const fmt = (n: number, d = 1) => n.toFixed(d).replace('.', ',');

export function evaluateTest(t: TestRow): TestEval {
  const arms: ArmEval[] = t.arms.map((trigger) => {
    const r = t.results?.[trigger];
    const sessions = Number(r?.sessions ?? 0); const revenueUsd = Number(r?.revenueUsd ?? 0); const pageViews = Number(r?.pageViews ?? 0);
    const rewards = r?.rewards == null ? null : Number(r.rewards);
    return {
      trigger, sessions, revenueUsd, pageViews, rewards, probBest: r?.probBest == null ? null : Number(r.probBest),
      rpmSessions: sessions > 0 ? (revenueUsd / sessions) * 1000 : null,
      pagesPerSession: sessions > 0 ? pageViews / sessions : null,
      rewardRate: sessions > 0 && rewards != null ? (rewards / sessions) * 100 : null,
    };
  });
  const ranked = arms.filter((a) => a.rpmSessions != null).sort((a, b) => b.rpmSessions! - a.rpmSessions!);
  const leader = ranked[0] ?? null;
  const second = ranked[1] ?? null;
  const liftPct = leader && second && second.rpmSessions! > 0 ? ((leader.rpmSessions! - second.rpmSessions!) / second.rpmSessions!) * 100 : null;
  const end = t.ended_at ? Date.parse(t.ended_at) : Date.now();
  const days = t.started_at ? Math.floor((end - Date.parse(t.started_at)) / 86_400_000) : null;
  const minLift = Number(t.min_lift_pct); const maxDrop = Number(t.max_pps_drop_pct);
  const bestPps = Math.max(0, ...arms.map((a) => a.pagesPerSession ?? 0));
  const ppsDrop = leader?.pagesPerSession != null && bestPps > 0 ? ((bestPps - leader.pagesPerSession) / bestPps) * 100 : null;
  const minSessions = Math.min(...arms.map((a) => a.sessions));
  const gates: TestEval['gates'] = [
    { key: 'days', label: `Mínimo de ${t.min_days} dias`, ok: days != null && days >= t.min_days, detail: days == null ? 'teste não iniciado' : `${days} dia${days === 1 ? '' : 's'}` },
    { key: 'sessions', label: `${t.min_sessions_per_arm.toLocaleString('pt-BR')} sessões em cada versão`, ok: arms.length > 0 && minSessions >= t.min_sessions_per_arm, detail: `menor versão: ${minSessions.toLocaleString('pt-BR')}` },
    { key: 'lift', label: `Líder ${fmt(minLift, 0)}% acima da segunda`, ok: liftPct != null && liftPct >= minLift, detail: liftPct == null ? 'sem dados' : `${fmt(liftPct)}%` },
    { key: 'pages', label: `Páginas por sessão no máximo ${fmt(maxDrop, 0)}% abaixo da melhor`, ok: ppsDrop != null && ppsDrop <= maxDrop, detail: ppsDrop == null ? 'sem dados' : ppsDrop <= 0 ? 'líder tem a melhor navegação' : `${fmt(ppsDrop)}% abaixo` },
  ];
  if (t.split_method === 'publeno_ab' && t.min_confidence != null) {
    const minConf = Number(t.min_confidence);
    const pb = leader?.probBest ?? null;
    gates.push({ key: 'confidence', label: `Confiança do A/B da Publeno de ${fmt(minConf * 100, 0)}% na líder`, ok: pb != null && pb >= minConf,
      detail: pb == null ? 'sem dados da Publeno' : `${fmt(pb * 100)}%` });
  }
  const ready = gates.every((g) => g.ok);
  return { arms, leader: leader?.trigger ?? null, liftPct, days, gates, ready, suggestedWinner: ready ? leader!.trigger : null };
}

/** Gatilho padrão das LPs novas de um site: vencedor do site → vencedor do nicho → parâmetro da Skill → quiz. */
export async function defaultTrigger(siteId: string, niche: string): Promise<{ trigger: Trigger; source: 'site' | 'niche' | 'skill'; testId: string | null }> {
  const d = await one<{ trigger: Trigger; site_id: string | null; test_id: string | null }>(
    `SELECT trigger, site_id::text, test_id::text FROM arb_rewarded_defaults WHERE niche = $1 AND (site_id = $2 OR site_id IS NULL) ORDER BY site_id NULLS LAST LIMIT 1`, [niche, siteId]);
  if (d) return { trigger: d.trigger, source: d.site_id ? 'site' : 'niche', testId: d.test_id };
  const p = (await rewardedSkill()).params;
  return { trigger: p.defaultTrigger && TRIGGERS.includes(p.defaultTrigger) ? p.defaultTrigger : 'quiz', source: 'skill', testId: null };
}

/** Travas e versões padrão de um teste novo (parâmetro "test" da Skill). */
export async function testDefaults() {
  const t = (await rewardedSkill()).params.test ?? {};
  return {
    arms: (t.arms?.length ? t.arms : [...TRIGGERS]) as Trigger[],
    minDays: t.minDays ?? 7, minSessionsPerArm: t.minSessionsPerArm ?? 3000, minLiftPct: t.minLiftPct ?? 10, maxPagesPerSessionDropPct: t.maxPagesPerSessionDropPct ?? 15,
    // 0.18.80: o A/B automático só liga com publenoAb "auto" explícito (ausente = manual)
    maxDays: t.maxDays ?? 28, minConfidence: t.minConfidence ?? 0.95, publenoAb: (t.publenoAb === 'auto' ? 'auto' : 'manual') as 'auto' | 'manual',
    armsPerLp: t.armsPerLp ?? 8, lpArms: t.lpArms ?? 4, lpAbDays: t.lpAbDays ?? 10,
  };
}

/** 0.18.79 · Gatilhos que o A/B da Publeno sabe trocar numa versão (o "Elemento próprio" depende do HTML da LP: fica fora). */
export const AB_TRIGGERS: readonly Trigger[] = ['quiz', 'element_custom'];

/** Registra o vencedor: teste decidido e gatilho padrão do escopo (decidedBy nulo = decisão automática do agente). */
export async function recordDecision(t: { id: string; niche: string; site_id: string | null }, winner: Trigger, note: string, decidedBy: string | null) {
  await tx(async (c) => {
    await q(`UPDATE arb_rewarded_tests SET status = 'decided', winner = $2, decision_note = $3, decided_by = $4, ended_at = now(), updated_at = now() WHERE id = $1`,
      [t.id, winner, note, decidedBy], c);
    await q(`DELETE FROM arb_rewarded_defaults WHERE niche = $1 AND COALESCE(site_id, 0) = COALESCE($2::bigint, 0)`, [t.niche, t.site_id], c);
    await q(`INSERT INTO arb_rewarded_defaults (niche, site_id, trigger, test_id, decided_by) VALUES ($1, $2, $3, $4, $5)`, [t.niche, t.site_id, winner, t.id, decidedBy], c);
  });
}
