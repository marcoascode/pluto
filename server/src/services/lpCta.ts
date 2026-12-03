/**
 * 0.18.52 · Botão do "algo a mais" das LPs (modelo e cor por site, em Sites da Agência → Botão do algo a mais).
 *
 * O Pluto (e não o Redator) põe o botão no fim da LP, e opcionalmente também no meio. As cores vão em estilo inline com
 * propriedades simples, que o WordPress mantém mesmo quando filtra o HTML, então o botão aparece mesmo sem o CSS extra.
 * A animação (borda pulsante ou brilho) vai num <style> de uma linha no começo da LP; o WordPress o mantém quando o usuário
 * do Pluto no site pode publicar HTML sem filtro (Editor ou Administrador num site único). Sem ele, o botão fica parado.
 * Quem prefere menos movimento no sistema (prefers-reduced-motion) vê o botão sem animação.
 */

export type CtaModel = 'pulse' | 'shine' | 'solid' | 'outline' | 'link';
export interface CtaStyle { model: CtaModel; color: string; fullWidth: boolean; middle: boolean }

export const CTA_MODELS: CtaModel[] = ['pulse', 'shine', 'solid', 'outline', 'link'];
export const CTA_DEFAULT: CtaStyle = { model: 'pulse', color: '#16a34a', fullWidth: true, middle: false };
const HEX = /^#[0-9a-f]{6}$/i;

/** Lê o que está salvo no site; valores inválidos voltam ao padrão. */
export function normCta(x: unknown): CtaStyle {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<CtaStyle>;
  return {
    model: CTA_MODELS.includes(o.model as CtaModel) ? (o.model as CtaModel) : CTA_DEFAULT.model,
    color: typeof o.color === 'string' && HEX.test(o.color) ? o.color.toLowerCase() : CTA_DEFAULT.color,
    fullWidth: typeof o.fullWidth === 'boolean' ? o.fullWidth : CTA_DEFAULT.fullWidth,
    middle: typeof o.middle === 'boolean' ? o.middle : CTA_DEFAULT.middle,
  };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Texto escuro em cores claras (ex.: amarelo), branco nas demais. */
export function textOn(hex: string): string {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#ffffff';
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** CSS de uma linha só com a animação do modelo escolhido (vazio para modelos sem animação). */
export function ctaCss(s: CtaStyle): string {
  const [r, g, b] = rgb(s.color);
  const base = '.pluto-cta{transition:transform .15s ease,filter .15s ease}.pluto-cta:hover{transform:translateY(-2px);filter:brightness(1.08)}';
  const still = '@media (prefers-reduced-motion:reduce){.pluto-cta{animation:none!important}.pluto-cta::after{display:none!important}}';
  if (s.model === 'pulse') {
    return `${base}.pluto-cta--pulse{animation:pluto-pulse 1.8s ease-out infinite}`
      + `@keyframes pluto-pulse{0%{box-shadow:0 0 0 0 rgba(${r},${g},${b},.65)}70%{box-shadow:0 0 0 16px rgba(${r},${g},${b},0)}100%{box-shadow:0 0 0 0 rgba(${r},${g},${b},0)}}${still}`;
  }
  if (s.model === 'shine') {
    return `${base}.pluto-cta--shine{position:relative;overflow:hidden}`
      + '.pluto-cta--shine::after{content:"";position:absolute;top:0;left:-80%;width:50%;height:100%;background:linear-gradient(120deg,rgba(255,255,255,0),rgba(255,255,255,.5),rgba(255,255,255,0));transform:skewX(-20deg);animation:pluto-shine 2.8s ease-in-out infinite}'
      + `@keyframes pluto-shine{0%{left:-80%}60%,100%{left:130%}}${still}`;
  }
  if (s.model === 'solid' || s.model === 'outline') return base + still;
  return '';
}

/** O botão (ou o link simples, no modelo "link"). */
export function ctaButton(s: CtaStyle, url: string, label: string): string {
  const text = esc(label.trim() || 'See more');
  if (s.model === 'link') return `<p><strong><a href="${esc(url)}">${text}</a></strong></p>`;
  const outline = s.model === 'outline';
  const style = [
    `display:${s.fullWidth ? 'block' : 'inline-block'}`, 'padding:16px 28px', 'border-radius:10px', `border:2px solid ${s.color}`,
    `background-color:${outline ? '#ffffff' : s.color}`, `color:${outline ? s.color : textOn(s.color)}`,
    'font-size:18px', 'font-weight:700', 'line-height:1.3', 'text-align:center', 'text-decoration:none',
  ].join(';');
  return `<p class="pluto-cta-wrap" style="text-align:center;margin:28px 0"><a class="pluto-cta pluto-cta--${s.model}" href="${esc(url)}" style="${style}">${text} &rarr;</a></p>`;
}

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Põe o botão na LP: tira os parágrafos que são só o link do "algo a mais" (o botão substitui), insere o botão no fim e,
 * se pedido, antes do H2 do meio. O link citado dentro de uma frase continua.
 */
export function applyCta(html: string, s: CtaStyle, url: string, label: string): string {
  const u = reEsc(url).replace(/&/g, '(?:&|&amp;)');
  const lone = new RegExp(`<p[^>]*>\\s*(?:<(?:strong|b|em)>\\s*)*<a\\b[^>]*href=["']${u}["'][^>]*>[\\s\\S]*?<\\/a>\\s*(?:<\\/(?:strong|b|em)>\\s*)*<\\/p>`, 'gi');
  let out = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<p class="pluto-cta-wrap"[\s\S]*?<\/p>/gi, '').replace(lone, '').trim();
  const btn = ctaButton(s, url, label);
  if (s.middle && s.model !== 'link') {
    const h2 = [...out.matchAll(/<h2\b/gi)].map((m) => m.index!);
    if (h2.length >= 3) { const at = h2[Math.floor(h2.length / 2)]; out = `${out.slice(0, at)}${btn}\n${out.slice(at)}`; }
  }
  const css = ctaCss(s);
  return `${css ? `<style>${css}</style>\n` : ''}${out}\n${btn}`;
}
