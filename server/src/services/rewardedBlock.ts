/**
 * 0.18.35 · 0.18.36 · Agência Autônoma — bloco rewarded por landing page (Skill "rewarded-quiz", Configurador do rewarded).
 *
 * O rewarded é o primeiro bloco que o visitante vê. Cada LP tem um bloco por gatilho em uso (vários = versões de um teste):
 *   quiz                 perguntas → tela final → anúncio premiado, antes do conteúdo;
 *   element_custom       "Elemento Customizado": card da Publeno sobre um elemento da página (seletor CSS), com recuo do topo
 *                        e trava de rolagem opcional;
 *   element_custom_user  "Elemento próprio": o anúncio abre no clique de um elemento da LP com a classe swp-run-rewarded
 *                        (o botão é inserido na LP, no WordPress).
 *
 * A configuração usa os MESMOS nomes de campo do painel da Publeno (lidos do código do painel em 12/2026), para a futura rota
 * de gravação receber o JSON quase sem tradução. Campos que só o Pluto usa começam com "pluto_" e não vão para a Publeno.
 * As regras de validação repetem as do painel: um bloco que a Publeno recusaria não sai do rascunho.
 */
import { z } from 'zod';

export const TRIGGERS = ['quiz', 'element_custom', 'element_custom_user'] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const TRIGGER_LABEL: Record<Trigger, string> = { quiz: 'Quiz', element_custom: 'Elemento Customizado (card)', element_custom_user: 'Elemento próprio' };

/** Limites do editor de quiz da Publeno. */
export const QUIZ_LIMITS = { maxQuestions: 20, minAlternatives: 1, maxAlternatives: 8, maxQuestionLength: 300, maxAlternativeLength: 150, maxUrlLength: 2000 } as const;
export const FREQUENCIES = ['0', '1', '5', '10', '30', '60'] as const;   // minutos; 0 = a cada carregamento
export const DEVICES = ['all', 'desktop', 'smartphone'] as const;
export const OWN_PLACEMENTS = ['more_link', 'after_intro', 'end'] as const;

const len = (s: string) => [...s].length;
const hex = z.string().regex(/^(#[0-9a-fA-F]{6})?$/, 'cor: use #RRGGBB ou deixe em branco');
const qid = z.string().regex(/^[a-z][a-z0-9]{1,20}$/, 'id inválido');
const flag = z.enum(['0', '1']);

export const alternativeSchema = z.object({
  id: qid,
  text: z.string().max(1000),
  /** "" = próxima pergunta (ou o destino padrão, na última); "end" = destino padrão; "url" = vai para `url`; id = outra pergunta */
  goto: z.string().max(30).default(''),
  url: z.string().max(QUIZ_LIMITS.maxUrlLength).default(''),
});
export const questionSchema = z.object({ id: qid, question: z.string().max(2000), alternatives: z.array(alternativeSchema).max(50) });

const common = {
  config_name: z.string().trim().min(1, 'dê um nome ao bloco').max(80),
  status: flag.default('1'),
  frequency: z.enum(FREQUENCIES).default('0'),
};

export const quizConfigSchema = z.object({
  trigger: z.literal('quiz'),
  ...common,
  device: z.enum(DEVICES).default('all'),
  questions: z.array(questionSchema).max(100),
  message_loading: z.string().max(200).default(''),
  quiz_wait_ad_ready: flag.default('0'),
  message_congratulation: z.string().max(300).default(''),
  button_text_congratulation: z.string().max(80).default(''),
  message_view_ad: z.string().max(200).default(''),
  quiz_destination_mode: z.enum(['link', 'replace']).default('link'),
  quiz_destination_link: z.string().max(QUIZ_LIMITS.maxUrlLength).default(''),
  quiz_url_search: z.string().max(200).default(''),
  quiz_url_replace: z.string().max(200).default(''),
  show_modal_close_button: flag.default('1'),
  color_button: hex.default(''),
  color_text_button: hex.default(''),
  color_quiz_background: hex.default(''),
  color_quiz_overlay: hex.default(''),
  color_quiz_progress: hex.default(''),
  color_quiz_text: hex.default(''),
}).strict();

export const cardConfigSchema = z.object({
  trigger: z.literal('element_custom'),
  ...common,
  device: z.enum(DEVICES).default('all'),
  element_custom: z.string().max(200).default('body'),           // seletor CSS do elemento coberto pelo card
  element_custom_offset: z.number().int().min(0).max(100).default(0),   // recuo do topo do elemento (%)
  element_custom_lock_scroll: flag.default('0'),
  message_loading: z.string().max(200).default(''),
  title: z.string().max(200).default(''),
  description: z.string().max(600).default(''),
  text_button: z.string().max(80).default(''),
  icon_type: z.enum(['', 'emoji']).default(''),
  icon: z.string().max(16).default(''),
  message_view_ad: z.string().max(200).default(''),
  show_modal_close_button: flag.default('1'),
  button_size: z.enum(['normal', 'large', 'full']).default('normal'),
  button_shape: z.enum(['rounded', 'square']).default('rounded'),
  button_border: flag.default('0'),
  button_border_color: hex.default(''),
  element_custom_background: hex.default(''),
  color_button: hex.default(''),
  color_text_button: hex.default(''),
  color_title: hex.default(''),
  color_description: hex.default(''),
  color_ad_message: hex.default(''),
}).strict();

export const ownConfigSchema = z.object({
  trigger: z.literal('element_custom_user'),
  ...common,
  /** Só do Pluto: o botão que vai na LP (o Publicador WordPress, ou uma pessoa, insere com a classe swp-run-rewarded). */
  pluto_label: z.string().max(80).default(''),
  pluto_placement: z.enum(OWN_PLACEMENTS).default('more_link'),
  pluto_href: z.string().max(QUIZ_LIMITS.maxUrlLength).default(''),
}).strict();

export const blockConfigSchema = z.discriminatedUnion('trigger', [quizConfigSchema, cardConfigSchema, ownConfigSchema]);
export type BlockConfig = z.infer<typeof blockConfigSchema>;
export type QuizConfig = z.infer<typeof quizConfigSchema>;
export type CardConfig = z.infer<typeof cardConfigSchema>;
export type OwnConfig = z.infer<typeof ownConfigSchema>;
export type QuizQuestion = z.infer<typeof questionSchema>;

/** Configurações gravadas antes da 0.18.36 não têm "trigger": eram todas quiz. */
export const parseConfig = (raw: unknown): BlockConfig => {
  const r = raw && typeof raw === 'object' && !('trigger' in raw) ? { ...(raw as object), trigger: 'quiz' } : raw;
  return blockConfigSchema.parse(r);
};

const validUrl = (u: string) => { try { const x = new URL(u.trim()); return (x.protocol === 'https:' || x.protocol === 'http:') && len(u.trim()) <= QUIZ_LIMITS.maxUrlLength; } catch { return false; } };

/* ---------------- conferência ---------------- */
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

export interface BlockCheck { errors: string[]; warnings: string[] }

function checkQuiz(c: QuizConfig, errors: string[], warnings: string[]) {
  const L = QUIZ_LIMITS;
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
  const reaches = (from: number, target: number) => {
    const seen = new Set([from]); const queue = [from];
    while (queue.length) { const i = queue.shift()!; if (i === target) return true; for (const j of successors(qs, i)) if (!seen.has(j)) { seen.add(j); queue.push(j); } }
    return false;
  };
  const cyc = qs.findIndex((_, i) => successors(qs, i).some((j) => reaches(j, i)));
  if (cyc >= 0) errors.push(`Pergunta ${cyc + 1}: as respostas formam um ciclo (o visitante nunca chegaria ao anúncio).`);
  if (qs.length) {
    const seen = new Set([0]); const queue = [0];
    while (queue.length) { const i = queue.shift()!; for (const j of successors(qs, i)) if (!seen.has(j)) { seen.add(j); queue.push(j); } }
    qs.forEach((_, i) => { if (!seen.has(i)) warnings.push(`Pergunta ${i + 1}: nenhuma resposta leva até ela.`); });
  }
  if (c.quiz_destination_mode === 'link' && c.quiz_destination_link.trim() && !validUrl(c.quiz_destination_link)) errors.push('Link do destino padrão inválido.');
  if (c.quiz_destination_mode === 'replace' && !c.quiz_url_search.trim()) errors.push('Destino "Substituir trecho da URL": informe o trecho a buscar.');
  if (!c.message_congratulation.trim()) warnings.push('Sem mensagem na tela final: a Publeno usa o texto padrão dela.');
  if (!c.button_text_congratulation.trim()) warnings.push('Sem texto no botão da tela final: a Publeno usa o texto padrão dela.');
}

function checkCard(c: CardConfig, errors: string[], warnings: string[]) {
  const sel = c.element_custom.trim();
  if (!sel) errors.push('Informe o seletor CSS do elemento (ex.: body, .entry-content, #conteudo).');
  else if (/[<>{}]/.test(sel)) errors.push('Seletor CSS inválido: use só o seletor, sem HTML (ex.: .entry-content).');
  if (!c.title.trim()) errors.push('Escreva o título do card.');
  if (!c.text_button.trim()) errors.push('Escreva o texto do botão do card.');
  if (c.icon_type === 'emoji' && !c.icon.trim()) errors.push('Tipo de ícone "Emoji": informe o emoji.');
  if (c.button_border === '1' && !c.button_border_color) warnings.push('Contorno do botão ligado sem cor: a Publeno usa a cor padrão.');
  if (c.element_custom_lock_scroll === '1') warnings.push('Travar a rolagem prende o visitante até ele responder ao card: só use se o teste mostrar ganho.');
  if (sel === 'body' && c.element_custom_offset > 0) warnings.push('Com o seletor "body", o recuo do topo é medido na página inteira.');
}

function checkOwn(c: OwnConfig, errors: string[], warnings: string[]) {
  if (!c.pluto_label.trim()) errors.push('Escreva o texto do botão que vai na LP.');
  if (c.pluto_href.trim() && !validUrl(c.pluto_href)) errors.push('Link do botão inválido.');
  warnings.push('O anúncio só abre se o botão estiver na LP com a classe swp-run-rewarded: confira a página publicada antes de confirmar.');
}

export function checkBlock(c: BlockConfig): BlockCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (c.trigger === 'quiz') checkQuiz(c, errors, warnings);
  else if (c.trigger === 'element_custom') checkCard(c, errors, warnings);
  else checkOwn(c, errors, warnings);
  if (c.trigger !== 'element_custom_user' && c.show_modal_close_button === '0') warnings.push('Sem o X de fechar: o visitante precisa poder recusar o anúncio premiado.');
  if (c.status !== '1') warnings.push('O bloco está como Inativo: não vai aparecer.');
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
export const slugOf = (rawPath: string) => rawPath.replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 50) || 'home';
const SUFFIX: Record<Trigger, string> = { quiz: 'quiz', element_custom: 'card', element_custom_user: 'proprio' };
export const blockName = (rawPath: string, t: Trigger) => `pluto-${slugOf(rawPath)}-${SUFFIX[t]}`;

/* ---------------- ids e rascunhos ---------------- */
const ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const newId = (prefix: 'q' | 'a', taken: Set<string>) => {
  for (;;) {
    let s = prefix; for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)];
    if (!taken.has(s)) { taken.add(s); return s; }
  }
};

/** Perguntas no formato do editor a partir de textos (fluxo linear: cada resposta segue para a próxima pergunta). */
export function linearQuestions(items: { question: string; alternatives: string[] }[]): QuizQuestion[] {
  const taken = new Set<string>();
  return items.map((it) => ({
    id: newId('q', taken), question: it.question.trim(),
    alternatives: it.alternatives.map((t) => ({ id: newId('a', taken), text: t.trim(), goto: '', url: '' })),
  }));
}

/** Rascunho em branco de cada gatilho. */
export function blankConfig(t: Trigger, rawPath: string): BlockConfig {
  const config_name = blockName(rawPath, t);
  if (t === 'quiz') {
    const taken = new Set<string>();
    return blockConfigSchema.parse({ trigger: t, config_name, questions: [{ id: newId('q', taken), question: '', alternatives: [{ id: newId('a', taken), text: '', goto: '', url: '' }, { id: newId('a', taken), text: '', goto: '', url: '' }] }] });
  }
  return blockConfigSchema.parse({ trigger: t, config_name });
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

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** HTML do botão do Elemento próprio (vai na LP; a Publeno abre o anúncio no clique de qualquer elemento com a classe). */
export const ownElementHtml = (c: OwnConfig) =>
  `<a class="swp-run-rewarded" href="${escHtml(c.pluto_href.trim() || '#')}">${escHtml(c.pluto_label.trim())}</a>`;

/** Corpo do bloco como o painel envia para config-ad-unit-store (sem os ids internos da Publeno e sem os campos pluto_*). */
export function toPublenoPayload(c: BlockConfig, lpRawPath: string) {
  const seg = { segmentation_pages: 'only', only_pages: [lpRawPath] };
  if (c.trigger === 'quiz') { const { questions, ...rest } = c; return { ...rest, quiz_manual: toPublenoQuizManual(questions), ...seg }; }
  if (c.trigger === 'element_custom') return { ...c, ...seg };
  const { pluto_label: _l, pluto_placement: _p, pluto_href: _h, ...rest } = c;
  return { ...rest, ...seg };
}

export interface SheetRow { section: string; field: string; key: string; value: string }
const FREQ_LABEL: Record<string, string> = { '0': 'A cada atualização', '1': '1 minuto', '5': '5 minutos', '10': '10 minutos', '30': '30 minutos', '60': '1 hora' };
const DEVICE_LABEL: Record<string, string> = { all: 'Todos', desktop: 'Desktop', smartphone: 'Mobile' };
const PLACEMENT_LABEL: Record<string, string> = { more_link: 'No link para o "algo a mais" (ex.: ver vagas da área)', after_intro: 'Logo depois da introdução', end: 'No fim do conteúdo' };
const yesNo = (v: string, yes = 'Mostrar', no = 'Esconder') => (v === '1' ? yes : no);

/** Roteiro para quem configura no painel: campo a campo, na ordem e com os rótulos da tela da Publeno. */
export function pasteSheet(c: BlockConfig, lpRawPath: string): SheetRow[] {
  const rows: SheetRow[] = [];
  const add = (section: string, field: string, key: string, value: string) => rows.push({ section, field, key, value });
  add('Bloco', 'Nome da configuração', 'config_name', c.config_name);
  add('Bloco', 'Gatilho', 'trigger', TRIGGER_LABEL[c.trigger].replace(' (card)', ''));
  if (c.trigger === 'quiz') {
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
  } else if (c.trigger === 'element_custom') {
    add('Configurações de transição', 'Texto do carregamento', 'message_loading', c.message_loading);
    add('Configurações de transição', 'Título', 'title', c.title);
    add('Configurações de transição', 'Descrição', 'description', c.description);
    add('Configurações de transição', 'Texto do botão', 'text_button', c.text_button);
    add('Configurações de transição', 'Tipo de ícone', 'icon_type', c.icon_type === 'emoji' ? 'Emoji' : 'Nenhum');
    if (c.icon_type === 'emoji') add('Configurações de transição', 'Ícone', 'icon', c.icon);
    add('Configurações de transição', 'Mensagem do anúncio', 'message_view_ad', c.message_view_ad);
  }
  add('Onde e quando exibir', 'Segmentação', 'segmentation_pages', 'Somente');
  add('Onde e quando exibir', 'Páginas', 'only_pages', lpRawPath);
  if (c.trigger !== 'element_custom_user') add('Onde e quando exibir', 'Dispositivo', 'device', DEVICE_LABEL[c.device]);
  if (c.trigger === 'element_custom') {
    add('Onde e quando exibir', 'Elemento Customizado (seletor CSS)', 'element_custom', c.element_custom);
    add('Onde e quando exibir', 'Recuo do topo (%)', 'element_custom_offset', String(c.element_custom_offset));
    add('Onde e quando exibir', 'Travar rolagem da página', 'element_custom_lock_scroll', c.element_custom_lock_scroll === '1' ? 'Travar enquanto o card estiver na tela' : 'Não travar (recomendado)');
  }
  add('Onde e quando exibir', 'Status', 'status', c.status === '1' ? 'Ativo' : 'Inativo');
  add('Onde e quando exibir', 'Frequência', 'frequency', FREQ_LABEL[c.frequency]);
  if (c.trigger === 'quiz') {
    const lbl: Record<string, string> = {
      color_button: 'Cor do botão', color_text_button: 'Cor do texto do botão', color_quiz_background: 'Cor de fundo do card do quiz',
      color_quiz_overlay: 'Cor de fundo da tela do quiz', color_quiz_progress: 'Cor da barra de progresso', color_quiz_text: 'Cor do texto da pergunta',
    };
    for (const k of Object.keys(lbl) as (keyof typeof lbl & keyof QuizConfig)[]) if (c[k]) add('Aparência', lbl[k], k, String(c[k]));
    add('Captação de e-mail', 'Capturar e-mail no quiz', 'quiz_lead', 'Desligado');
  }
  if (c.trigger === 'element_custom') {
    const lbl: Record<string, string> = {
      color_button: 'Cor do botão', color_text_button: 'Cor do texto do botão', element_custom_background: 'Cor de fundo do bloco',
      color_title: 'Cor do título', color_description: 'Cor da descrição', color_ad_message: 'Cor da mensagem do anúncio', button_border_color: 'Cor do contorno',
    };
    add('Aparência do botão', 'Tamanho do botão', 'button_size', { normal: 'Normal', large: 'Grande', full: 'Largura total' }[c.button_size]);
    add('Aparência do botão', 'Cantos do botão', 'button_shape', c.button_shape === 'square' ? 'Retos' : 'Arredondados');
    add('Aparência do botão', 'Contorno do botão', 'button_border', c.button_border === '1' ? 'Com contorno' : 'Sem contorno');
    for (const k of Object.keys(lbl) as (keyof typeof lbl & keyof CardConfig)[]) if (c[k]) add('Aparência', lbl[k], k, String(c[k]));
  }
  if (c.trigger !== 'element_custom_user') add('Modal', 'X de fechar', 'show_modal_close_button', yesNo(c.show_modal_close_button));
  if (c.trigger === 'element_custom_user') {
    add('Na LP (WordPress)', 'Onde colocar o botão', 'pluto_placement', PLACEMENT_LABEL[c.pluto_placement]);
    add('Na LP (WordPress)', 'HTML do botão', 'pluto_html', ownElementHtml(c));
  }
  return rows;
}
