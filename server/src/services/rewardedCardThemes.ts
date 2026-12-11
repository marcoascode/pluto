/**
 * 0.18.90 · Agência Autônoma — modelos do Card da Publeno (card_theme) e tempo máximo do vídeo premiado.
 *
 * A Publeno lançou 20 modelos de card além do "Card de sempre". O Pluto escolhe por nicho uma lista curta de candidatos
 * (cardThemes.candidates; sem os bloqueados em cardThemes.blocked, que parecem prêmio, promessa ou interface falsa) e
 * roda um TORNEIO por site dentro do A/B da Publeno que já existe nas LPs (rewardedAbTests.ts): as versões de card de
 * cada experimento trocam o modelo (com os textos do modelo escritos pela IA no idioma do site), os modelos menos
 * testados no site entram primeiro, e as sessões e a receita de todas as LPs do site são somadas por modelo. O
 * vencedor (travas do teste de gatilho: dias, sessões por modelo e vantagem mínima) vira o modelo dos cards novos do
 * site (arb_card_theme_decisions) e os experimentos seguintes voltam a variar só a copy, dentro dele.
 * cardThemes.mode "fixed" desliga o torneio e usa sempre cardThemes.theme.
 * Vídeo: video.maxDuration é o tempo máximo dos blocos novos; video.test são as durações que entram como versões
 * (só o vídeo muda) nos experimentos com 6 versões ou mais.
 */
import { one } from '../db.js';
import { CARD_THEME_INFO, CARD_THEMES, type CardTheme, type VideoDuration } from './rewardedBlock.js';

export type ThemeNiche = 'jobs' | 'courses' | 'games' | 'other';
export interface CardThemeParams {
  mode?: 'tournament' | 'fixed';
  /** modelo base (cards novos sem vencedor; no modo "fixed", sempre). Padrão "" = Card de sempre */
  theme?: CardTheme;
  candidates?: Partial<Record<ThemeNiche, CardTheme[]>>;
  blocked?: Partial<Record<ThemeNiche, CardTheme[]>>;
}
export interface VideoParams { maxDuration?: VideoDuration; test?: VideoDuration[] }

/** Candidatos por nicho: os que usam o próprio conteúdo como isca (vagas e cursos) ou o apelo visual (games). */
export const DEFAULT_THEME_CANDIDATES: Record<ThemeNiche, CardTheme[]> = {
  jobs: ['steps', 'preview', 'toc', 'editorial'],
  courses: ['toc', 'steps', 'preview', 'editorial'],
  games: ['stories', 'flip', 'retro', 'reveal'],
  other: ['toc', 'preview', 'editorial', 'lock'],
};
/** Bloqueados por nicho: sugerem prêmio/dinheiro ou imitam interface (o Meta revisa a experiência da LP). */
export const DEFAULT_THEME_BLOCKED: Record<ThemeNiche, CardTheme[]> = {
  jobs: ['gift', 'ticket', 'retro', 'brutal', 'battery'],
  courses: ['gift', 'ticket'],
  games: [],
  other: ['gift', 'ticket'],
};
export const DEFAULT_VIDEO_TEST: VideoDuration[] = ['30', '15'];

const nicheOf = (n: string): ThemeNiche => (['jobs', 'courses', 'games'].includes(n) ? n as ThemeNiche : 'other');

export interface ThemeSettings { mode: 'tournament' | 'fixed'; base: CardTheme; candidates: CardTheme[]; blocked: CardTheme[]; videoBase: VideoDuration; videoTest: VideoDuration[] }

/** Configuração efetiva do nicho (parâmetros da Skill por cima dos padrões); candidatos sem os bloqueados. */
export function themeSettings(p: { cardThemes?: CardThemeParams; video?: VideoParams }, niche: string): ThemeSettings {
  const n = nicheOf(niche);
  const c = p.cardThemes ?? {};
  const blocked = c.blocked?.[n] ?? DEFAULT_THEME_BLOCKED[n];
  const valid = (t: unknown): t is CardTheme => (CARD_THEMES as readonly string[]).includes(t as string);
  const base = valid(c.theme) && !blocked.includes(c.theme) ? c.theme : '';
  const candidates = [...new Set((c.candidates?.[n] ?? DEFAULT_THEME_CANDIDATES[n]).filter(valid))].filter((t) => !blocked.includes(t) && t !== base);
  const videoBase = p.video?.maxDuration ?? '0';
  const videoTest = [...new Set(p.video?.test ?? DEFAULT_VIDEO_TEST)].filter((v) => v !== videoBase);
  return { mode: c.mode === 'fixed' ? 'fixed' : 'tournament', base, candidates, blocked, videoBase, videoTest };
}

export interface ThemeDecision { status: 'decided' | 'inconclusive'; card_theme: CardTheme; note: string; decided_at: string }
export const siteThemeDecision = (siteId: string) =>
  one<ThemeDecision>(`SELECT status, card_theme, note, decided_at FROM arb_card_theme_decisions WHERE site_id = $1`, [siteId]);

/** Modelo dos cards novos do site: o fixo da Skill, o vencedor do torneio, ou o modelo base enquanto o torneio corre. */
export async function themeForNewCard(siteId: string, niche: string, p: { cardThemes?: CardThemeParams; video?: VideoParams }): Promise<CardTheme> {
  const s = themeSettings(p, niche);
  if (s.mode === 'fixed') return s.base;
  const d = await siteThemeDecision(siteId);
  return d?.status === 'decided' && !s.blocked.includes(d.card_theme) && d.card_theme in CARD_THEME_INFO ? d.card_theme : s.base;
}
