/**
 * 0.18.63 · Layout das LPs da Agência (página do WordPress, não post).
 *
 * O Redator devolve a LP em partes (introdução, lista de vantagens, seções, passos, FAQ e fechamento) e o Pluto monta o
 * HTML com um layout moderno: vantagens em cartões, passos numerados e FAQ em sanfona (<details>/<summary>, que abre e
 * fecha sem JavaScript). O visual vem de estilo inline com propriedades simples, que o WordPress mantém mesmo quando
 * filtra o HTML; o <style> do começo só refina (hover, seta da sanfona) e some sem prejuízo quando o usuário do Pluto
 * no site não pode publicar HTML sem filtro.
 */
import { textOn } from './lpCta.js';

export interface LpContent {
  intro: string;
  highlightsTitle: string;
  highlights: { icon: string; title: string; text: string }[];
  sections: { heading: string; html: string }[];
  stepsTitle: string;
  steps: { title: string; text: string }[];
  faqTitle: string;
  faq: { question: string; answer: string }[];
  closing: string;
  /** 0.18.78 · imagem no corpo da LP, só quando enriquece o conteúdo (prompt vazio = sem imagem). A LP é página: sem imagem destacada. */
  image?: { prompt: string; alt: string };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (s: unknown) => esc(String(s ?? '').replace(/<[^>]+>/g, '').trim());
/** Um emoji ou símbolo curto; qualquer outra coisa vira o padrão. */
const icon = (s: unknown) => { const t = String(s ?? '').replace(/[<>&"]/g, '').trim(); return t && [...t].length <= 4 ? t : '✔'; };
const mix = (hex: string, a: number) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return `rgba(${r},${g},${b},${a})`; };

/**
 * 0.18.78 · Imagem do conteúdo (já na Mídia do WordPress) logo depois da introdução; sem introdução, no começo da LP
 * (depois do <style>). Largura total, cantos arredondados, com as dimensões para não deslocar o layout.
 */
export function insertLpImage(html: string, img: { src: string; alt: string; width?: number; height?: number }): string {
  const dims = img.width && img.height ? ` width="${img.width}" height="${img.height}"` : '';
  const fig = `<figure class="pluto-lp-figure" style="margin:0 0 24px"><img src="${esc(img.src)}" alt="${esc(img.alt)}"${dims} style="display:block;width:100%;height:auto;border-radius:12px" /></figure>`;
  const intro = /<div class="pluto-lp-intro"[\s\S]*?<\/div>/i.exec(html);
  if (intro) { const at = intro.index + intro[0].length; return `${html.slice(0, at)}\n${fig}${html.slice(at)}`; }
  const style = /^\s*<style>[\s\S]*?<\/style>\s*/i.exec(html);
  const at = style ? style[0].length : 0;
  return `${html.slice(0, at)}${fig}\n${html.slice(at)}`;
}

/** CSS de refinamento (opcional: o layout funciona só com o estilo inline). */
export function lpCss(): string {
  return '.pluto-lp details>summary{list-style:none}.pluto-lp details>summary::-webkit-details-marker{display:none}'
    + '.pluto-lp details>summary::after{content:"+";float:right;font-weight:700;transition:transform .2s}'
    + '.pluto-lp details[open]>summary::after{transform:rotate(45deg)}'
    + '.pluto-lp-card{transition:transform .15s ease,box-shadow .15s ease}.pluto-lp-card:hover{transform:translateY(-2px);box-shadow:0 6px 18px rgba(0,0,0,.08)}'
    + '@media (prefers-reduced-motion:reduce){.pluto-lp-card,.pluto-lp details>summary::after{transition:none}}';
}

/**
 * HTML da LP a partir das partes. `sanitize` limpa o HTML que vem da IA (intro, seções, fechamento).
 * accent = cor do botão do "algo a mais" do site, para a página ter uma cor só.
 */
export function renderLp(c: LpContent, accent: string, sanitize: (h: string) => string): string {
  const soft = mix(accent, 0.08), line = mix(accent, 0.25);
  const out: string[] = [];
  const h2 = (t: string) => `<h2 style="margin:36px 0 14px">${plain(t)}</h2>`;
  if (c.intro?.trim()) {
    out.push(`<div class="pluto-lp-intro" style="font-size:1.1em;line-height:1.6;border-left:4px solid ${accent};background:${soft};padding:16px 20px;border-radius:0 12px 12px 0;margin:0 0 24px">${sanitize(c.intro)}</div>`);
  }
  const hl = (c.highlights ?? []).filter((x) => x?.title?.trim()).slice(0, 6);
  if (hl.length) {
    out.push(h2(c.highlightsTitle || 'Highlights'));
    out.push(`<ul class="pluto-lp-benefits" style="list-style:none;margin:0 0 8px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px">${hl.map((x) =>
      `<li class="pluto-lp-card" style="margin:0;padding:16px 18px;border:1px solid ${line};border-radius:12px;background:#ffffff">`
      + `<div style="font-size:26px;line-height:1;margin-bottom:8px">${icon(x.icon)}</div>`
      + `<strong style="display:block;margin-bottom:4px">${plain(x.title)}</strong><span style="font-size:.95em">${plain(x.text)}</span></li>`).join('')}</ul>`);
  }
  for (const s of (c.sections ?? []).filter((x) => x?.heading?.trim() && x?.html?.trim())) out.push(h2(s.heading), sanitize(s.html));
  const steps = (c.steps ?? []).filter((x) => x?.title?.trim()).slice(0, 6);
  if (steps.length) {
    out.push(h2(c.stepsTitle || 'Step by step'));
    out.push(`<ol class="pluto-lp-steps" style="list-style:none;margin:0;padding:0">${steps.map((x, i) =>
      `<li style="display:flex;gap:14px;align-items:flex-start;margin:0 0 14px">`
      + `<span style="flex:0 0 34px;height:34px;border-radius:50%;background:${accent};color:${textOn(accent)};font-weight:700;display:flex;align-items:center;justify-content:center">${i + 1}</span>`
      + `<div><strong style="display:block">${plain(x.title)}</strong><span>${plain(x.text)}</span></div></li>`).join('')}</ol>`);
  }
  const faq = (c.faq ?? []).filter((x) => x?.question?.trim() && x?.answer?.trim()).slice(0, 8);
  if (faq.length) {
    out.push(h2(c.faqTitle || 'FAQ'));
    out.push(`<div class="pluto-lp-faq">${faq.map((x, i) =>
      `<details${i === 0 ? ' open' : ''} style="border:1px solid ${line};border-radius:10px;margin:0 0 10px;background:#ffffff">`
      + `<summary style="cursor:pointer;font-weight:600;padding:14px 18px">${plain(x.question)}</summary>`
      + `<div style="padding:0 18px 14px">${plain(x.answer)}</div></details>`).join('')}</div>`);
  }
  if (c.closing?.trim()) out.push(`<div class="pluto-lp-closing" style="margin-top:28px">${sanitize(c.closing)}</div>`);
  return `<div class="pluto-lp">\n${out.join('\n')}\n</div>`;
}

/** Texto corrido da LP (para contar palavras e mandar ao Editor). */
export const lpWords = (h: string) => h.replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
