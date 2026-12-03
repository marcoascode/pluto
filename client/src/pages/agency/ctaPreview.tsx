/**
 * 0.18.52 · Prévia do botão do "algo a mais" no cadastro do site.
 * Espelha server/src/services/lpCta.ts (ctaCss/ctaButton): mudou lá, mude aqui.
 */
import { Box } from '@mui/material';
import type { ArbCtaModel, ArbCtaStyle } from '@/types/api';

export const CTA_MODEL_LABEL: Record<ArbCtaModel, string> = {
  pulse: 'Borda pulsante', shine: 'Brilho passando', solid: 'Sólido (sem animação)', outline: 'Contorno', link: 'Link simples (como antes)',
};
export const CTA_COLORS: { hex: string; label: string }[] = [
  { hex: '#16a34a', label: 'Verde' }, { hex: '#2f6e62', label: 'Verde-petróleo' }, { hex: '#ea580c', label: 'Laranja' }, { hex: '#dc2626', label: 'Vermelho' },
  { hex: '#2563eb', label: 'Azul' }, { hex: '#7c3aed', label: 'Roxo' }, { hex: '#facc15', label: 'Amarelo' }, { hex: '#111827', label: 'Preto' },
];
export const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function textOn(hex: string): string {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#ffffff';
}

function css(s: ArbCtaStyle): string {
  const [r, g, b] = rgb(s.color);
  const base = '.pluto-cta{transition:transform .15s ease,filter .15s ease}.pluto-cta:hover{transform:translateY(-2px);filter:brightness(1.08)}';
  const still = '@media (prefers-reduced-motion:reduce){.pluto-cta{animation:none!important}.pluto-cta::after{display:none!important}}';
  if (s.model === 'pulse') return `${base}.pluto-cta--pulse{animation:pluto-pulse 1.8s ease-out infinite}@keyframes pluto-pulse{0%{box-shadow:0 0 0 0 rgba(${r},${g},${b},.65)}70%{box-shadow:0 0 0 16px rgba(${r},${g},${b},0)}100%{box-shadow:0 0 0 0 rgba(${r},${g},${b},0)}}${still}`;
  if (s.model === 'shine') return `${base}.pluto-cta--shine{position:relative;overflow:hidden}.pluto-cta--shine::after{content:"";position:absolute;top:0;left:-80%;width:50%;height:100%;background:linear-gradient(120deg,rgba(255,255,255,0),rgba(255,255,255,.5),rgba(255,255,255,0));transform:skewX(-20deg);animation:pluto-shine 2.8s ease-in-out infinite}@keyframes pluto-shine{0%{left:-80%}60%,100%{left:130%}}${still}`;
  return s.model === 'link' ? '' : base + still;
}

/** Fundo branco, como o texto da LP no site, para a prévia mostrar o botão como o visitante vê. */
export function CtaPreview({ style, label }: { style: ArbCtaStyle; label: string }) {
  const s = { ...style, color: isHex(style.color) ? style.color : '#16a34a' };
  const outline = s.model === 'outline';
  return (
    <Box sx={{ bgcolor: '#ffffff', color: '#334155', borderRadius: 2, p: { xs: 2, sm: 3 }, border: '1px solid', borderColor: 'divider' }}>
      <style>{css(s)}</style>
      <Box component="p" sx={{ m: 0, mb: 1, fontFamily: 'Georgia, serif', fontSize: 16, lineHeight: 1.6 }}>…and that is how to get started. When you are ready, compare the openings in this area.</Box>
      {s.model === 'link'
        ? <Box component="p" sx={{ m: 0, fontFamily: 'Georgia, serif', fontSize: 16 }}><strong><a href="#" onClick={(e) => e.preventDefault()} style={{ color: '#2563eb' }}>{label}</a></strong></Box>
        : <p style={{ textAlign: 'center', margin: '28px 0 8px' }}>
          <a href="#" onClick={(e) => e.preventDefault()} className={`pluto-cta pluto-cta--${s.model}`} style={{
            display: s.fullWidth ? 'block' : 'inline-block', padding: '16px 28px', borderRadius: 10, border: `2px solid ${s.color}`,
            backgroundColor: outline ? '#ffffff' : s.color, color: outline ? s.color : textOn(s.color),
            fontSize: 18, fontWeight: 700, lineHeight: 1.3, textAlign: 'center', textDecoration: 'none', fontFamily: '-apple-system, Segoe UI, Roboto, sans-serif',
          }}>{label} &rarr;</a>
        </p>}
    </Box>
  );
}
