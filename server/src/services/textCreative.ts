/**
 * 0.18.55 · Criativo de texto do Gestor de mídia (padrão): fundo de cor sólida, chamada em letras grandes e um botão
 * com o CTA, em 4:5 (1080×1350), como os criativos de vagas que convertem. O texto é desenhado pelo Pluto (satori para o
 * layout e a quebra de linha, resvg para o PNG), não pelo gerador de imagem: sai exatamente como foi escrito e revisado,
 * com acentos, sem custo de IA de imagem. Tudo em memória: o PNG vai direto para a biblioteca da conta de anúncio.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';

export const PALETTES = {
  green: { bg: '#0b8a5f', text: '#ffffff', button: '#05432e', buttonText: '#ffffff' },
  mint: { bg: '#8fe3bd', text: '#0b3b2a', button: '#0b3b2a', buttonText: '#8fe3bd' },
  teal: { bg: '#0f5c6e', text: '#ffffff', button: '#c6ecf5', buttonText: '#0f5c6e' },
  navy: { bg: '#0f2f63', text: '#ffffff', button: '#4fb3ea', buttonText: '#ffffff' },
  blue: { bg: '#1f7fc0', text: '#ffffff', button: '#0c3e6b', buttonText: '#ffffff' },
  red: { bg: '#d4181f', text: '#ffffff', button: '#6e0a1e', buttonText: '#ffffff' },
  maroon: { bg: '#6d0617', text: '#ffffff', button: '#e45b5b', buttonText: '#ffffff' },
  purple: { bg: '#4a1c6b', text: '#ffffff', button: '#cdb4f2', buttonText: '#3a1257' },
  yellow: { bg: '#f2c12e', text: '#111111', button: '#111111', buttonText: '#ffffff' },
  orange: { bg: '#f7901e', text: '#111111', button: '#c2500a', buttonText: '#ffffff' },
  pink: { bg: '#f5c1c6', text: '#111111', button: '#8f0e14', buttonText: '#ffffff' },
  gray: { bg: '#e4e6ea', text: '#123f8f', button: '#123f8f', buttonText: '#ffffff' },
  charcoal: { bg: '#4b4f54', text: '#ffffff', button: '#18c964', buttonText: '#ffffff' },
} as const;
export type PaletteKey = keyof typeof PALETTES;
export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];
export const LAYOUTS = ['center', 'left', 'low'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const FONTS = ['montserrat', 'poppins', 'roboto'] as const;
export type FontKey = (typeof FONTS)[number];

export interface TextCreative { headline: string; button: string; palette: PaletteKey; layout: Layout; font: FontKey }

const W = 1080, H = 1350;
const require = createRequire(import.meta.url);
const FONT_FILES: Record<FontKey, { heavy: string; bold: string; name: string }> = {
  montserrat: { name: 'Montserrat', heavy: '@expo-google-fonts/montserrat/800ExtraBold/Montserrat_800ExtraBold.ttf', bold: '@expo-google-fonts/montserrat/700Bold/Montserrat_700Bold.ttf' },
  poppins: { name: 'Poppins', heavy: '@expo-google-fonts/poppins/700Bold/Poppins_700Bold.ttf', bold: '@expo-google-fonts/poppins/600SemiBold/Poppins_600SemiBold.ttf' },
  roboto: { name: 'Roboto', heavy: '@expo-google-fonts/roboto/700Bold/Roboto_700Bold.ttf', bold: '@expo-google-fonts/roboto/700Bold/Roboto_700Bold.ttf' },
};
let fontCache: { name: string; data: Buffer; weight: 700 | 800; style: 'normal' }[] | null = null;
/** As fontes vêm dos pacotes npm (lidas uma vez e mantidas em memória). */
function fonts() {
  if (!fontCache) {
    fontCache = Object.values(FONT_FILES).flatMap((f) => [
      { name: f.name, data: readFileSync(require.resolve(f.heavy)), weight: 800 as const, style: 'normal' as const },
      { name: f.name, data: readFileSync(require.resolve(f.bold)), weight: 700 as const, style: 'normal' as const },
    ]);
  }
  return fontCache;
}

/** Normaliza o que a IA mandou: chave desconhecida volta ao padrão, textos curtos e sem quebras. */
export function normCreative(x: Partial<Record<keyof TextCreative, unknown>>, i = 0): TextCreative {
  const str = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    headline: str(x.headline, 90) || 'See the full guide',
    button: str(x.button, 24).toUpperCase() || 'LEARN MORE',
    palette: PALETTE_KEYS.includes(x.palette as PaletteKey) ? (x.palette as PaletteKey) : PALETTE_KEYS[i % PALETTE_KEYS.length],
    layout: LAYOUTS.includes(x.layout as Layout) ? (x.layout as Layout) : LAYOUTS[i % LAYOUTS.length],
    font: FONTS.includes(x.font as FontKey) ? (x.font as FontKey) : FONTS[i % FONTS.length],
  };
}

/** Tamanho da chamada pelo comprimento (e pela palavra mais longa, que não pode estourar a largura). */
function headlineSize(text: string, layout: Layout): number {
  const len = text.length;
  const longest = Math.max(...text.split(' ').map((w) => w.length));
  let size = len <= 22 ? 150 : len <= 36 ? 134 : len <= 52 ? 118 : len <= 70 ? 102 : 88;
  if (layout === 'low') size = Math.round(size * 0.9);
  const usable = layout === 'left' ? W - 200 : W - 180;
  return Math.max(60, Math.min(size, Math.floor(usable / (longest * 0.6))));
}

type Node = { type: string; props: { style?: Record<string, unknown>; children?: Node | Node[] | string } };
const el = (type: string, style: Record<string, unknown>, children?: Node | Node[] | string): Node => ({ type, props: { style, children } });

function tree(c: TextCreative): Node {
  const p = PALETTES[c.palette];
  const family = FONT_FILES[c.font].name;
  const size = headlineSize(c.headline, c.layout);
  const left = c.layout === 'left';
  // cada frase começa numa linha nova, como nos criativos de vagas ("Trabajos de Limpieza." / "No se exige inglés.")
  const sentences = c.headline.split(/(?<=[.!?])\s+/).filter(Boolean);
  const headline = el('div', {
    display: 'flex', flexDirection: 'column', alignItems: left ? 'flex-start' : 'center', fontFamily: family, fontWeight: 800, fontSize: size,
    lineHeight: 1.12, color: p.text, textAlign: left ? 'left' : 'center', letterSpacing: -1, maxWidth: left ? W - 200 : W - 180,
  }, sentences.map((t) => el('div', { display: 'flex', justifyContent: left ? 'flex-start' : 'center' }, t)));
  const button = el('div', {
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: family, fontWeight: 700,
    fontSize: c.button.length > 16 ? 50 : 58, color: p.buttonText, backgroundColor: p.button, borderRadius: 22,
    padding: '44px 64px', letterSpacing: 1, ...(left ? { alignSelf: 'stretch' } : { minWidth: 620 }),
  }, c.button);
  if (c.layout === 'low') {
    // chamada no meio, botão mais abaixo (como os criativos centralizados com botão no rodapé)
    return el('div', { display: 'flex', flexDirection: 'column', width: W, height: H, backgroundColor: p.bg, alignItems: 'center', padding: '0 90px' }, [
      el('div', { display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 140 }, headline),
      el('div', { display: 'flex', paddingBottom: 150 }, button),
    ]);
  }
  return el('div', {
    display: 'flex', flexDirection: 'column', width: W, height: H, backgroundColor: p.bg, justifyContent: 'center',
    alignItems: left ? 'flex-start' : 'center', padding: left ? '0 100px' : '0 90px', gap: 130,
  }, [headline, button]);
}

/** Desenha o criativo e devolve o PNG em memória (1080×1350). */
export async function renderTextCreative(c: TextCreative): Promise<Buffer> {
  const svg = await satori(tree(c) as unknown as Parameters<typeof satori>[0], { width: W, height: H, fonts: fonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: false } }).render().asPng());
}
