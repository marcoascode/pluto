/**
 * 0.18.35 · Agência Autônoma — quiz do rewarded por landing page (Skill "rewarded-quiz").
 *
 * O rewarded é o primeiro bloco que o visitante vê, antes do conteúdo. No painel da Publeno (domínio → Rewarded) cada
 * bloco tem um gatilho; o da Agência é sempre "quiz": perguntas → tela final → anúncio premiado, preso à LP pela
 * segmentação "Somente" + caminho da página.
 *
 * A configuração é guardada com os MESMOS nomes de campo do painel da Publeno (lidos do código do painel em 12/2026),
 * para que a futura rota de gravação da Publeno receba o JSON quase sem tradução. Enquanto ela não existe, a tela
 * "Copiar para a Publeno" mostra campo a campo o que alguém configura no painel (status "review"), e um SuperAdmin
 * confirma quando o bloco está ativo (status "active").
 *
 * As regras de validação repetem as do editor da Publeno (limites, alternativas vazias, URL inválida, ids repetidos,
 * ciclos e perguntas inalcançáveis): um quiz recusado lá é recusado aqui antes de chegar a um humano.
 */
import { z } from 'zod';

/** Limites do editor de quiz da Publeno. */
export const QUIZ_LIMITS = { maxQuestions: 20, minAlternatives: 1, maxAlternatives: 8, maxQuestionLength: 300, maxAlternativeLength: 150, maxUrlLength: 2000 } as const;
export const FREQUENCIES = ['0', '1', '5', '10', '30', '60'] as const;   // minutos; 0 = a cada carregamento
export const DEVICES = ['all', 'desktop', 'smartphone'] as const;
export const COLOR_KEYS = ['color_button', 'color_text_button', 'color_quiz_background', 'color_quiz_overlay', 'color_quiz_progress', 'color_quiz_text'] as const;

const len = (s: string) => [...s].length;
const hex = z.string().regex(/^(#[0-9a-fA-F]{6})?$/, 'cor: use #RRGGBB ou deixe em branco');
const qid = z.string().regex(/^[a-z][a-z0-9]{1,20}$/, 'id inválido');

export const alternativeSchema = z.object({
  id: qid,
  text: z.string().max(1000),
  /** "" = próxima pergunta (ou o destino padrão, na última); "end" = destino padrão; "url" = vai para `url`; id = outra pergunta */
  goto: z.string().max(30).default(''),
  url: z.string().max(QUIZ_LIMITS.maxUrlLength).default(''),
});
export const questionSchema = z.object({ id: qid, question: z.string().max(2000), alternatives: z.array(alternativeSchema).max(50) });

/** Campos do bloco rewarded/quiz, com os nomes do painel da Publeno. */
export const quizConfigSchema = z.object({
  config_name: z.string().trim().min(1, 'dê um nome ao bloco').max(80),
  questions: z.array(questionSchema).max(100),
  message_loading: z.string().max(200).default(''),
  quiz_wait_ad_ready: z.enum(['0', '1']).default('0'),
  message_congratulation: z.string().max(300).default(''),
  button_text_congratulation: z.string().max(80).default(''),
  message_view_ad: z.string().max(200).default(''),
  quiz_destination_mode: z.enum(['link', 'replace']).default('link'),
  quiz_destination_link: z.string().max(QUIZ_LIMITS.maxUrlLength).default(''),
  quiz_url_search: z.string().max(200).default(''),
  quiz_url_replace: z.string().max(200).default(''),
  device: z.enum(DEVICES).default('all'),
  frequency: z.enum(FREQUENCIES).default('0'),
  status: z.enum(['0', '1']).default('1'),
  color_button: hex.default(''),
  color_text_button: hex.default(''),
  color_quiz_background: hex.default(''),
  color_quiz_overlay: hex.default(''),
  color_quiz_progress: hex.default(''),
  color_quiz_text: hex.default(''),
}).strict();
export type QuizConfig = z.infer<typeof quizConfigSchema>;
export type QuizQuestion = z.infer<typeof questionSchema>;

const validUrl = (u: string) => { try { const x = new URL(u.trim()); return (x.protocol === 'https:' || x.protocol === 'http:') && len(u.trim()) <= QUIZ_LIMITS.maxUrlLength; } catch { return false; } };

type Step = { type: 'question'; index: number } | { type: 'finish' };
const next = (qs: QuizQuestion[], i: number): Step => (i + 1 < qs.length ? { type: 'question', index: i + 1 } : { type: 'finish' });
function route(qs: QuizQuestion[], i: number, a: number): Step {
  const alt = qs[i]?.alternatives[a];
  if (!alt) return next(qs, i);
  if (alt.goto === 'url' || alt.goto === 'end') return { type: 'finish' };
  if (alt.goto) { const j = qs.findIndex((q) => q.id === alt.goto); if (j >= 0) return { type: 'question', index: j }; }
  return next(qs, i);
}
const successors = (qs: QuizQuestion[], i: number) => {
  const q = qs[i];
  const steps = !q || q.alternatives.length === 0 ? [next(qs, i)] : q.alternatives.map((_, a) => route(qs, i, a));
  return [...new Set(steps.flatMap((s) => (s.type === 'question' ? [s.index] : [])))];
};

export interface QuizCheck { errors: string[]; warnings: string[] }

/** Mesmas regras do editor da Publeno, com as mensagens em português. Lista vazia de erros = pode ir para a Publeno. */
export function checkQuiz(c: QuizConfig): QuizCheck {
  const L = QUIZ_LIMITS;
  const errors: string[] = [];
  const warnings: string[] = [];
  const qs = c.questions;
  if (!qs.length) errors.push('O quiz precisa de pelo menos uma pergunta.');
  if (qs.length > L.maxQuestions) errors.push(`O quiz passa do limite de ${L.maxQuestions} perguntas.`);
  const ids = new Set<string>();
  qs.forEach((q, i) => {
    const n = i + 1;
    if (ids.has(q.id)) errors.push(`Pergunta ${n}: id repetido.`);
    ids.add(q.id);
    const t = q.question.trim();
    if (!t) errors.push(`Pergunta ${n}: escreva o texto da pergunta.`);
    else if (len(t) > L.maxQuestionLength) errors.push(`Pergunta ${n}: o texto passa de ${L.maxQuestionLength} caracteres.`);
    if (q.alternatives.length < L.minAlternatives) errors.push(`Pergunta ${n}: inclua ao menos uma alternativa.`);
    if (q.alternatives.length > L.maxAlternatives) errors.push(`Pergunta ${n}: no máximo ${L.maxAlternatives} alternativas.`);
    const aids = new Set<string>();
    q.alternatives.forEach((a, k) => {
      const where = `Pergunta ${n}, alternativa ${k + 1}`;
      if (aids.has(a.id)) errors.push(`${where}: id repetido.`);
      aids.add(a.id);
      if (!a.text.trim()) errors.push(`${where}: escreva o texto da alternativa.`);
      else if (len(a.text.trim()) > L.maxAlternativeLength) errors.push(`${where}: o texto passa de ${L.maxAlternativeLength} caracteres.`);
      if (a.goto === 'url' && !validUrl(a.url)) errors.push(`${where}: link de destino inválido.`);
      if (a.goto && a.goto !== 'url' && a.goto !== 'end' && !qs.some((x) => x.id === a.goto)) errors.push(`${where}: leva a uma pergunta que não existe mais.`);
      if (a.goto && a.goto === q.id) errors.push(`${where}: leva à própria pergunta.`);
    });
  });
  // ciclo: alguma pergunta alcança a si mesma
  const reaches = (from: number, target: number) => {
    const seen = new Set([from]); const queue = [from];
    while (queue.length) { const i = queue.shift()!; if (i === target) return true; for (const j of successors(qs, i)) if (!seen.has(j)) { seen.add(j); queue.push(j); } }
    return false;
  };
  const cyc = qs.findIndex((_, i) => successors(qs, i).some((j) => reaches(j, i)));
  if (cyc >= 0) errors.push(`Pergunta ${cyc + 1}: as respostas formam um ciclo (o visitante nunca chegaria ao anúncio).`);
  // inalcançáveis a partir da primeira
  if (qs.length) {
    const seen = new Set([0]); const queue = [0];
    while (queue.length) { const i = queue.shift()!; for (const j of successors(qs, i)) if (!seen.has(j)) { seen.add(j); queue.push(j); } }
    qs.forEach((_, i) => { if (!seen.has(i)) warnings.push(`Pergunta ${i + 1}: nenhuma resposta leva até ela.`); });
  }
  if (c.quiz_destination_mode === 'link' && c.quiz_destination_link.trim() && !validUrl(c.quiz_destination_link)) errors.push('Link do destino padrão inválido.');
  if (c.quiz_destination_mode === 'replace' && !c.quiz_url_search.trim()) errors.push('Destino "Substituir trecho da URL": informe o trecho a buscar.');
  if (!c.message_congratulation.trim()) warnings.push('Sem mensagem na tela final: a Publeno usa o texto padrão dela.');
  if (!c.button_text_congratulation.trim()) warnings.push('Sem texto no botão da tela final: a Publeno usa o texto padrão dela.');
  if (c.status !== '1') warnings.push('O bloco está como Inativo: o quiz não vai aparecer.');
  return { errors, warnings };
}

/* ---------------- LP ---------------- */
/** Caminho usado na segmentação e para casar com o Journey 360: minúsculo, sem barra final (exceto "/"). */
export const normPath = (p: string) => { const s = (p || '/').trim().toLowerCase().replace(/\/+$/, ''); return s || '/'; };

/** A LP tem de ser do próprio site (https, mesmo domínio ou subdomínio dele). Devolve a URL limpa e o caminho. */
export function lpOf(raw: string, hostname: string): { url: string; path: string; rawPath: string } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new Error('URL da LP inválida.'); }
  if (u.protocol !== 'https:') throw new Error('A LP precisa estar em https.');
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  const site = hostname.toLowerCase().replace(/^www\./, '');
  if (h !== site && !h.endsWith(`.${site}`) && !site.endsWith(`.${h}`)) throw new Error(`A LP precisa ser do site ${hostname}.`);
  u.hash = ''; u.search = '';
  return { url: u.toString(), path: normPath(u.pathname), rawPath: u.pathname || '/' };
}

/* ---------------- ids e rascunho ---------------- */
const ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const newId = (prefix: 'q' | 'a', taken: Set<string>) => {
  for (;;) {
    let s = prefix; for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)];
    if (!taken.has(s)) { taken.add(s); return s; }
  }
};

/** Monta perguntas no formato do editor a partir de textos (fluxo linear: cada resposta segue para a próxima pergunta). */
export function linearQuestions(items: { question: string; alternatives: string[] }[]): QuizQuestion[] {
  const taken = new Set<string>();
  return items.map((it) => ({
    id: newId('q', taken), question: it.question.trim(),
    alternatives: it.alternatives.map((t) => ({ id: newId('a', taken), text: t.trim(), goto: '', url: '' })),
  }));
}

/* ---------------- exportação para a Publeno ---------------- */
/** quiz_manual no formato que o painel da Publeno grava (perguntas com alternativas em texto e as rotas à parte). */
export function toPublenoQuizManual(qs: QuizQuestion[]) {
  return qs.map((q) => ({
    id: q.id, question: q.question.trim(),
    alternatives: q.alternatives.map((a) => a.text.trim()),
    routes: q.alternatives.map((a) => (a.goto === 'url' ? { id: a.id, url: a.url.trim() } : { id: a.id, goto: a.goto })),
  }));
}

/** Corpo do bloco como o painel envia para config-ad-unit-store (sem os ids internos da Publeno, que só ela conhece). */
export function toPublenoPayload(c: QuizConfig, lpRawPath: string) {
  const { questions, ...rest } = c;
  return {
    ...rest,
    trigger: 'quiz',
    quiz_manual: toPublenoQuizManual(questions),
    segmentation_pages: 'only',
    only_pages: [lpRawPath],
  };
}

export interface SheetRow { section: string; field: string; key: string; value: string }
const FREQ_LABEL: Record<string, string> = { '0': 'A cada carregamento', '1': '1 minuto', '5': '5 minutos', '10': '10 minutos', '30': '30 minutos', '60': '1 hora' };
const DEVICE_LABEL: Record<string, string> = { all: 'Todos', desktop: 'Desktop', smartphone: 'Mobile' };

/** Roteiro para quem configura no painel: campo a campo, na ordem e com os rótulos da tela da Publeno. */
export function pasteSheet(c: QuizConfig, lpRawPath: string): SheetRow[] {
  const rows: SheetRow[] = [];
  const add = (section: string, field: string, key: string, value: string) => rows.push({ section, field, key, value });
  add('Bloco', 'Nome da configuração', 'config_name', c.config_name);
  add('Bloco', 'Gatilho', 'trigger', 'Quiz');
  c.questions.forEach((q, i) => {
    add('Perguntas do quiz', `Pergunta ${i + 1}`, 'question', q.question.trim());
    q.alternatives.forEach((a, k) => {
      const dest = a.goto === 'url' ? `→ link ${a.url.trim()}` : a.goto === 'end' ? '→ finalizar (destino padrão)'
        : a.goto ? `→ Pergunta ${c.questions.findIndex((x) => x.id === a.goto) + 1}` : '';
      add('Perguntas do quiz', `Pergunta ${i + 1} · alternativa ${k + 1}`, 'alternative', `${a.text.trim()}${dest ? `   ${dest}` : ''}`);
    });
  });
  add('Perguntas do quiz', 'Mensagem de carregamento', 'message_loading', c.message_loading);
  add('Perguntas do quiz', 'Quando exibir o quiz', 'quiz_wait_ad_ready', c.quiz_wait_ad_ready === '1' ? 'Só com o anúncio pronto' : 'Na hora (recomendado)');
  add('Tela final', 'Mensagem de parabéns', 'message_congratulation', c.message_congratulation);
  add('Tela final', 'Texto do botão de parabéns', 'button_text_congratulation', c.button_text_congratulation);
  add('Tela final', 'Mensagem do anúncio', 'message_view_ad', c.message_view_ad);
  if (c.quiz_destination_mode === 'replace') {
    add('Destino', 'Tipo de destino', 'quiz_destination_mode', 'Substituir trecho da URL atual');
    add('Destino', 'Trecho a buscar na URL', 'quiz_url_search', c.quiz_url_search);
    add('Destino', 'Substituir por', 'quiz_url_replace', c.quiz_url_replace);
  } else {
    add('Destino', 'Tipo de destino', 'quiz_destination_mode', 'Link fixo');
    add('Destino', 'Link de destino', 'quiz_destination_link', c.quiz_destination_link.trim() || '(vazio: o visitante continua na LP)');
  }
  add('Onde e quando exibir', 'Segmentação', 'segmentation_pages', 'Somente');
  add('Onde e quando exibir', 'Páginas', 'only_pages', lpRawPath);
  add('Onde e quando exibir', 'Dispositivo', 'device', DEVICE_LABEL[c.device]);
  add('Onde e quando exibir', 'Status', 'status', c.status === '1' ? 'Ativo' : 'Inativo');
  add('Onde e quando exibir', 'Frequência', 'frequency', FREQ_LABEL[c.frequency]);
  const colorLabel: Record<string, string> = {
    color_button: 'Cor do botão', color_text_button: 'Cor do texto do botão', color_quiz_background: 'Cor de fundo do card do quiz',
    color_quiz_overlay: 'Cor de fundo da tela do quiz', color_quiz_progress: 'Cor da barra de progresso', color_quiz_text: 'Cor do texto da pergunta',
  };
  for (const k of COLOR_KEYS) if (c[k]) add('Aparência', colorLabel[k], k, c[k]);
  add('Captação de e-mail', 'Capturar e-mail no quiz', 'quiz_lead', 'Desligado');
  return rows;
}
