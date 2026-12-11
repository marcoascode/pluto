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
 * A configuração usa os MESMOS nomes de campo do painel da Publeno (lidos do código do painel em 12/2026). 0.18.77: a API da
 * Publeno grava o bloco (upsert_ad_block); toPublenoValues traduz as poucas diferenças de nome e de formato. Campos que só o Pluto usa começam com "pluto_" e não vão para a Publeno.
 * As regras de validação repetem as do painel: um bloco que a Publeno recusaria não sai do rascunho.
 */
import { z } from 'zod';

export const TRIGGERS = ['quiz', 'element_custom', 'element_custom_user'] as const;
export type Trigger = (typeof TRIGGERS)[number];
/** 0.18.90 · nomes da tela nova da Publeno: "Card da Publeno" e "Botão do meu site" (os valores da API não mudaram). */
export const TRIGGER_LABEL: Record<Trigger, string> = { quiz: 'Quiz', element_custom: 'Card da Publeno', element_custom_user: 'Botão do meu site' };

/* ---------------- 0.18.90 · modelos do card (card_theme) e tempo máximo do vídeo ---------------- */
/** Os 21 modelos do Card da Publeno ("" = Card de sempre), na ordem da tela, com os valores da API (list_ad_blocks, 12/2026). */
export const CARD_THEMES = ['', 'stories', 'editorial', 'preview', 'lock', 'chat', 'ticket', 'steps', 'question', 'gift', 'sheet', 'toc',
  'reveal', 'retro', 'flip', 'brutal', 'envelope', 'battery', 'vinyl', 'glass', 'minimal'] as const;
export type CardTheme = (typeof CARD_THEMES)[number];
/** Campos de texto próprios de alguns modelos (vazio = o texto do próprio modelo, que a Publeno escreve em português). */
export type ThemeField = 'kicker' | 'highlight_word' | 'chat_messages' | 'step_labels' | 'question_options' | 'color_backdrop';
export interface ThemeInfo { label: string; fields: ThemeField[]; look: string; risky?: string }
export const CARD_THEME_INFO: Record<CardTheme, ThemeInfo> = {
  '': { label: 'Card de sempre', fields: [], look: 'card branco com ícone, título, descrição e botão' },
  stories: { label: 'Stories', fields: ['kicker', 'highlight_word'], look: 'tela cheia estilo stories, título enorme com uma palavra destacada e barra de etapas' },
  editorial: { label: 'Editorial', fields: ['kicker'], look: 'página de jornal: sobretítulo ("edição de hoje"), título com serifa e linha fina' },
  preview: { label: 'Prévia do artigo', fields: [], look: 'prévia do próprio artigo (título, imagem destacada e primeiras linhas) borrada até o anúncio' },
  lock: { label: 'Cadeado', fields: [], look: 'fundo escuro com cadeado grande iluminado: o conteúdo está trancado' },
  chat: { label: 'Conversa', fields: ['chat_messages'], look: 'conversa de mensageiro: o site manda até 2 mensagens curtas' },
  ticket: { label: 'Passe de leitura', fields: ['kicker', 'color_backdrop'], look: 'ingresso/cartão de embarque com campos (acesso, cadastro, formato) e código de barras', risky: 'mostra "Grátis" e "Não precisa cadastro" e um código de barras: parece promessa' },
  steps: { label: 'Passo a passo', fields: ['step_labels'], look: 'lista de 3 etapas com check (as 2 primeiras concluídas, a 3ª é o anúncio curto)' },
  question: { label: 'Pergunta rápida', fields: ['kicker', 'question_options'], look: 'pergunta opcional com até 3 opções enquanto o anúncio carrega' },
  gift: { label: 'Presente', fields: [], look: 'caixa de presente iluminada', risky: 'sugere prêmio ou dinheiro' },
  sheet: { label: 'Folha de baixo', fields: [], look: 'folha que sobe de baixo cobrindo o fim do artigo' },
  toc: { label: 'Sumário', fields: ['kicker'], look: 'sumário do artigo com os tópicos (H2) trancados' },
  reveal: { label: 'Revelação da imagem', fields: [], look: 'imagem destacada do artigo que se revela depois do anúncio' },
  retro: { label: 'Retrô', fields: [], look: 'tela de videogame antigo, letras verdes e barra de carregamento ("FASE 2 DE 2")', risky: 'barra de progresso e "fase" parecem interface de jogo' },
  flip: { label: 'Carta que vira', fields: ['kicker'], look: 'carta que vira e revela o conteúdo' },
  brutal: { label: 'Brutalista', fields: [], look: 'amarelo forte, letras pretas enormes e faixa de obra', risky: 'faixa de "carregando" chamativa parece aviso de sistema' },
  envelope: { label: 'Envelope', fields: ['kicker'], look: 'envelope aberto com a carta do conteúdo' },
  battery: { label: 'Bateria', fields: [], look: 'bateria carregando até liberar o conteúdo', risky: 'indicador de carga parece interface do aparelho' },
  vinyl: { label: 'Toca-discos', fields: ['kicker'], look: 'disco girando' },
  glass: { label: 'Vidro fosco', fields: [], look: 'vidro fosco sobre o artigo' },
  minimal: { label: 'Mínimo', fields: [], look: 'só texto e botão, sem enfeite' },
};
export const themeLabel = (t: string | undefined) => CARD_THEME_INFO[(t ?? '') as CardTheme]?.label ?? (t || 'Card de sempre');
/** Limites dos campos dos modelos (formato da API: uma linha por item). */
export const THEME_LIMITS = { kicker: 40, highlight_word: 40, chat_messages: { lines: 2, chars: 120 }, step_labels: { lines: 3, chars: 40 }, question_options: { lines: 3, chars: 60 } } as const;
/** Tempo máximo do vídeo premiado (segundos; "0" = sem limite). Anúncio display segue com os 7 s fixos do Google. */
export const VIDEO_DURATIONS = ['0', '5', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '60', '65', '70', '75', '80', '85', '90', '95', '100', '105', '110', '115', '120'] as const;
export type VideoDuration = (typeof VIDEO_DURATIONS)[number];
export const videoLabel = (v: string | undefined) => (!v || v === '0' ? 'Sem limite' : `${v} s`);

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
  /** 0.18.90 · cartão "Anúncio" da Publeno: vale para os três gatilhos */
  video_max_duration: z.enum(VIDEO_DURATIONS).default('0'),
};
/** 0.18.46 · seção "Modal" do painel (quiz e card): links de política e termos e rodapé, no idioma da LP. */
const modal = {
  show_policy_links: flag.default('1'),
  privacy_link_text: z.string().max(80).default(''),
  terms_link_text: z.string().max(80).default(''),
  footer_text: z.string().max(300).default(''),
};
/** Textos padrão dos links de política e termos por idioma. */
export const POLICY_TEXT: Record<string, { privacy: string; terms: string }> = {
  en: { privacy: 'Privacy Policy', terms: 'Terms of Use' },
  es: { privacy: 'Política de Privacidad', terms: 'Términos de uso' },
  pt: { privacy: 'Política de Privacidade', terms: 'Termos de uso' },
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
  ...modal,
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
  /** 0.18.90 · modelo do card e campos próprios de alguns modelos (vazio = texto do modelo) */
  card_theme: z.enum(CARD_THEMES).default(''),
  /** 0.18.92 · "Agora não" embaixo do botão dos modelos (Janela e rodapé; padrão ligado, como na Publeno) */
  show_later_button: flag.default('1'),
  color_accent: hex.default(''),
  color_backdrop: hex.default(''),
  kicker: z.string().max(200).default(''),
  highlight_word: z.string().max(200).default(''),
  chat_messages: z.array(z.string().max(500)).max(10).default([]),
  step_labels: z.array(z.string().max(500)).max(10).default([]),
  question_options: z.array(z.string().max(500)).max(10).default([]),
  ...modal,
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
  if (c.color_quiz_progress || c.color_quiz_text) warnings.push('Cor da barra de progresso e cor do texto da pergunta não existem na API da Publeno: ficam no padrão do script.');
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
  // 0.18.90 · campos do modelo do card (mesmos limites da Publeno)
  const info = CARD_THEME_INFO[c.card_theme];
  const uses = (f: ThemeField) => info.fields.includes(f);
  const one = (k: 'kicker' | 'highlight_word', label: string) => {
    if (len(c[k].trim()) > THEME_LIMITS[k]) errors.push(`${label}: no máximo ${THEME_LIMITS[k]} caracteres.`);
  };
  const lines = (k: 'chat_messages' | 'step_labels' | 'question_options', label: string) => {
    const items = c[k].map((x) => x.trim()).filter(Boolean);
    if (items.length > THEME_LIMITS[k].lines) errors.push(`${label}: no máximo ${THEME_LIMITS[k].lines} itens.`);
    items.forEach((x, i) => { if (len(x) > THEME_LIMITS[k].chars) errors.push(`${label}, item ${i + 1}: no máximo ${THEME_LIMITS[k].chars} caracteres.`); });
    if (uses(k) && !items.length) warnings.push(`${label} em branco: o modelo ${info.label} usa o texto dele, em português.`);
  };
  one('kicker', 'Sobretítulo'); one('highlight_word', 'Palavra destacada');
  lines('chat_messages', 'Mensagens da conversa'); lines('step_labels', 'Etapas'); lines('question_options', 'Opções da pergunta');
  if (uses('kicker') && !c.kicker.trim()) warnings.push(`Sobretítulo em branco: o modelo ${info.label} usa o texto dele, em português.`);
  if (uses('highlight_word') && c.highlight_word.trim() && !c.title.toLowerCase().includes(c.highlight_word.trim().toLowerCase())) warnings.push('A palavra destacada não está no título: o Stories destaca uma palavra do título.');
  // 0.18.92 · sem "Agora não" e sem X, o visitante só sai do card vendo o anúncio
  if (c.card_theme && c.show_later_button === '0' && c.show_modal_close_button === '0')
    warnings.push('Sem o "Agora não" e sem o X: o visitante só sai do card vendo o anúncio. O anúncio premiado precisa ser opcional (risco para a conta no Google Ad Manager).');
  if (info.risky) warnings.push(`Modelo ${info.label}: ${info.risky}. Evite em vagas e benefícios.`);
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
  if (c.trigger !== 'element_custom_user' && c.show_modal_close_button === '0') warnings.push('Sem o botão de fechar: o visitante precisa poder recusar o anúncio premiado.');
  if (c.trigger !== 'element_custom_user') {
    if (c.show_policy_links === '1' && (!c.privacy_link_text.trim() || !c.terms_link_text.trim())) warnings.push('Links de política e termos sem texto: a Publeno usa o texto padrão dela (em português).');
    if (!c.footer_text.trim()) warnings.push('Sem texto do rodapé: copie o do bloco padrão do site na Publeno.');
  }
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

/* ---------------- 0.18.77 · valores para a API da Publeno (MCP upsert_ad_block, formato "rewarded") ---------------- */
/**
 * Campos do bloco no formato da API da Publeno (list_ad_blocks / upsert_ad_block, conferidos em 12/2026):
 *  - o quiz vai em `quiz_manual`: alternativas como lista de textos e `routes` paralela, com o mesmo id da alternativa
 *    ({} = segue, { goto: "end" | id da pergunta }, { url } = vai para o link);
 *  - os textos do modal têm outros nomes na API (privacy_policy_label, terms_of_use_label, policy_footer_text);
 *  - color_quiz_progress e color_quiz_text não existem na API (a Publeno recusa o envio inteiro): não vão;
 *  - os padrões da Publeno estão em português ("Prezado leitor", "Estamos procurando"…) e valem para todo campo não
 *    enviado na criação: por isso TODOS os textos e liga/desliga do gatilho vão sempre, mesmo vazios;
 *  - "Apenas Páginas" leva o caminho como o WordPress publica (com a barra final), não o normalizado.
 */
export type PublenoValues = Record<string, string | string[] | Record<string, unknown>[]>;

export function toPublenoValues(c: BlockConfig, lpRawPath: string, on: boolean): PublenoValues {
  const v: PublenoValues = {
    config_name: c.config_name, trigger: c.trigger, status: on ? '1' : '0', frequency: c.frequency,
    segmentation_pages: 'only', only_pages: [lpRawPath], except_pages: [], contains: [], not_contains: [], exclude_contains: [], page_type: 'all',
  };
  const modal = (m: QuizConfig | CardConfig) => ({
    show_modal_close_button: m.show_modal_close_button, show_policy_links: m.show_policy_links,
    privacy_policy_label: m.privacy_link_text, terms_of_use_label: m.terms_link_text, policy_footer_text: m.footer_text,
  });
  if (c.trigger === 'quiz') {
    Object.assign(v, {
      device: c.device,
      quiz_manual: c.questions.map((q) => ({
        id: q.id, question: q.question.trim(), alternatives: q.alternatives.map((a) => a.text.trim()),
        routes: q.alternatives.map((a) => (a.goto === 'url' ? { id: a.id, url: a.url.trim() } : a.goto ? { id: a.id, goto: a.goto } : { id: a.id })),
      })),
      message_loading: c.message_loading, quiz_wait_ad_ready: c.quiz_wait_ad_ready, message_congratulation: c.message_congratulation,
      button_text_congratulation: c.button_text_congratulation, message_view_ad: c.message_view_ad,
      quiz_destination_mode: c.quiz_destination_mode === 'replace' ? 'replace' : c.quiz_destination_link.trim() ? 'link' : '',
      quiz_destination_link: c.quiz_destination_mode === 'link' ? c.quiz_destination_link.trim() : '',
      quiz_url_search: c.quiz_destination_mode === 'replace' ? c.quiz_url_search : '', quiz_url_replace: c.quiz_destination_mode === 'replace' ? c.quiz_url_replace : '',
      color_button: c.color_button, color_text_button: c.color_text_button, color_quiz_background: c.color_quiz_background, color_quiz_overlay: c.color_quiz_overlay,
      quiz_lead: '0', ...modal(c),
    });
  } else if (c.trigger === 'element_custom') {
    Object.assign(v, {
      device: c.device, element_custom: c.element_custom.trim(), element_custom_offset: String(c.element_custom_offset), element_custom_lock_scroll: c.element_custom_lock_scroll,
      message_loading: c.message_loading, title: c.title, description: c.description, text_button: c.text_button, icon_type: c.icon_type, icon: c.icon,
      message_view_ad: c.message_view_ad, button_size: c.button_size, button_shape: c.button_shape, button_border: c.button_border,
      button_border_color: c.button_border_color, element_custom_background: c.element_custom_background, color_button: c.color_button,
      color_text_button: c.color_text_button, color_title: c.color_title, color_description: c.color_description, color_ad_message: c.color_ad_message,
      ...modal(c),
    });
  } else {
    v.device = 'all';
  }
  v.video_max_duration = c.video_max_duration;   // 0.18.90 · cartão "Anúncio" (qualquer gatilho)
  if (c.trigger === 'element_custom') {
    // 0.18.90 · modelo do card: os campos de texto vão sempre (vazio = o texto do modelo), uma linha por item
    const join = (a: string[]) => a.map((x) => x.trim()).filter(Boolean).join('\n');
    Object.assign(v, {
      card_theme: c.card_theme, show_later_button: c.show_later_button, color_accent: c.color_accent, color_backdrop: c.color_backdrop, kicker: c.kicker.trim(), highlight_word: c.highlight_word.trim(),
      chat_messages: join(c.chat_messages), step_labels: join(c.step_labels), question_options: join(c.question_options),
    });
  }
  // cor em branco no Pluto = padrão da Publeno: não vai (na criação vale o padrão do formato; "" deixaria sem cor)
  for (const k of Object.keys(v)) if ((k.startsWith('color_') || k === 'button_border_color' || k === 'element_custom_background') && v[k] === '') delete v[k];
  return v;
}

/** Campos que, lidos de volta da Publeno, precisam bater com o enviado para o bloco valer (o resto só gera aviso). */
export const PUBLENO_CRITICAL = ['config_name', 'trigger', 'status', 'segmentation_pages', 'only_pages'] as const;

/* ---------------- roteiro para a Publeno (o painel não importa JSON: os campos são copiados um a um) ---------------- */
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** HTML do botão do Elemento próprio (vai na LP; a Publeno abre o anúncio no clique de qualquer elemento com a classe). */
export const ownElementHtml = (c: OwnConfig) =>
  `<a class="swp-run-rewarded" href="${escHtml(c.pluto_href.trim() || '#')}">${escHtml(c.pluto_label.trim())}</a>`;

export interface SheetRow { section: string; field: string; key: string; value: string }
const FREQ_LABEL: Record<string, string> = { '0': 'A cada atualização', '1': '1 minuto', '5': '5 minutos', '10': '10 minutos', '30': '30 minutos', '60': '1 hora' };
const DEVICE_LABEL: Record<string, string> = { all: 'Todos', desktop: 'Desktop', smartphone: 'Mobile' };
const PLACEMENT_LABEL: Record<string, string> = { more_link: 'No link para o "algo a mais" (ex.: ver vagas da área)', after_intro: 'Logo depois da introdução', end: 'No fim do conteúdo' };
const yesNo = (v: string, yes = 'Mostrar', no = 'Esconder') => (v === '1' ? yes : no);

/**
 * Roteiro para quem configura no painel (Domínio → Configurar Rewarded Video): campo a campo, na ordem e com os rótulos
 * da tela da Publeno (conferidos em 0.18.46). Campos que ficam como o painel traz (imagem da tela final, logo, tamanhos
 * de fonte, "Nunca exibir em URLs que contêm") não entram.
 */
export function pasteSheet(c: BlockConfig, lpRawPath: string): SheetRow[] {
  const rows: SheetRow[] = [];
  const add = (section: string, field: string, key: string, value: string) => rows.push({ section, field, key, value });
  const where = 'Onde e quando exibir';
  add('Bloco', 'Nome da Configuração', 'config_name', c.config_name);
  add('Bloco', 'Gatilho', 'trigger', TRIGGER_LABEL[c.trigger].replace(' (card)', ''));
  if (c.trigger === 'quiz') {
    const fx = 'Perguntas do quiz · Abrir fluxograma';
    c.questions.forEach((q, i) => {
      add(fx, `Pergunta ${i + 1}`, 'question', q.question.trim());
      q.alternatives.forEach((a, k) => {
        const dest = a.goto === 'url' ? `→ link ${a.url.trim()}` : a.goto === 'end' ? '→ finalizar (destino padrão)'
          : a.goto ? `→ Pergunta ${c.questions.findIndex((x) => x.id === a.goto) + 1}` : '';
        add(fx, `Pergunta ${i + 1} · resposta ${k + 1}`, 'alternative', `${a.text.trim()}${dest ? `   ${dest}` : ''}`);
      });
    });
    if (c.quiz_destination_mode === 'replace') {
      add(fx, 'Destino padrão', 'quiz_destination_mode', 'Substituir trecho da URL atual');
      add(fx, 'Trecho a buscar na URL', 'quiz_url_search', c.quiz_url_search);
      add(fx, 'Substituir por', 'quiz_url_replace', c.quiz_url_replace);
    } else {
      add(fx, c.quiz_destination_link.trim() ? 'Destino padrão' : 'Destino padrão (vazio: o visitante continua na LP)', 'quiz_destination_link', c.quiz_destination_link.trim());
    }
    add('Perguntas do quiz', 'Mensagem de Carregamento', 'message_loading', c.message_loading);
    add('Perguntas do quiz', 'Quando Exibir o Quiz', 'quiz_wait_ad_ready', c.quiz_wait_ad_ready === '1' ? 'Só com o anúncio pronto' : 'Na hora (recomendado)');
    add('Tela final', 'Mensagem de Parabéns', 'message_congratulation', c.message_congratulation);
    add('Tela final', 'Texto do Botão de Parabéns', 'button_text_congratulation', c.button_text_congratulation);
    add('Tela final', 'Mensagem do Anúncio', 'message_view_ad', c.message_view_ad);
  } else if (c.trigger === 'element_custom') {
    const mc = 'Modelo do card';
    const info = CARD_THEME_INFO[c.card_theme];
    add(mc, 'Modelo', 'card_theme', info.label);
    if (c.card_theme && c.color_accent) add(mc, 'Cor de Destaque', 'color_accent', c.color_accent);
    if (c.card_theme) add('Janela e rodapé', 'Botão "Agora não"', 'show_later_button', c.show_later_button === '1' ? 'Ligado' : 'Desligado');
    if (info.fields.includes('kicker') && c.kicker.trim()) add(mc, 'Sobretítulo', 'kicker', c.kicker.trim());
    if (info.fields.includes('highlight_word') && c.highlight_word.trim()) add(mc, 'Palavra destacada', 'highlight_word', c.highlight_word.trim());
    if (info.fields.includes('chat_messages') && c.chat_messages.length) add(mc, 'Mensagens (uma por linha)', 'chat_messages', c.chat_messages.join('\n'));
    if (info.fields.includes('step_labels') && c.step_labels.length) add(mc, 'Etapas (uma por linha)', 'step_labels', c.step_labels.join('\n'));
    if (info.fields.includes('question_options') && c.question_options.length) add(mc, 'Opções (uma por linha)', 'question_options', c.question_options.join('\n'));
    if (info.fields.includes('color_backdrop') && c.color_backdrop) add(mc, 'Cor do fundo', 'color_backdrop', c.color_backdrop);
    const tr = 'Textos';
    add(tr, 'Texto do Carregamento', 'message_loading', c.message_loading);
    add(tr, 'Título', 'title', c.title);
    add(tr, 'Descrição', 'description', c.description);
    add(tr, 'Texto Botão', 'text_button', c.text_button);
    add(tr, 'Tipo de Ícone', 'icon_type', c.icon_type === 'emoji' ? 'Emoji' : 'Nenhum');
    if (c.icon_type === 'emoji') add(tr, 'Ícone', 'icon', c.icon);
    add(tr, 'Mensagem do Anúncio', 'message_view_ad', c.message_view_ad);
  } else {
    add('Bloco', 'Classe CSS no HTML da LP (o botão da seção “Na LP” já vem com ela)', 'pluto_class', 'swp-run-rewarded');
  }
  add(where, 'Segmentação de páginas', 'segmentation_pages', 'Apenas');
  add(where, 'Apenas Páginas', 'only_pages', lpRawPath);
  if (c.trigger !== 'quiz') add(where, 'Tipo de página', 'page_type', 'Todos');
  if (c.trigger !== 'element_custom_user') add(where, 'Dispositivo', 'device', DEVICE_LABEL[c.device]);
  if (c.trigger === 'element_custom') {
    add(where, 'Elemento Customizado', 'element_custom', c.element_custom);
    add(where, 'Recuo do Topo (%)', 'element_custom_offset', String(c.element_custom_offset));
    add(where, 'Travar Rolagem da Página', 'element_custom_lock_scroll', c.element_custom_lock_scroll === '1' ? 'Travar enquanto o card estiver na tela' : 'Não travar (recomendado)');
  }
  add(where, 'Status', 'status', c.status === '1' ? 'Ativo' : 'Inativo');
  add(where, 'Frequência', 'frequency', FREQ_LABEL[c.frequency]);
  add('Anúncio', 'Tempo máximo do vídeo', 'video_max_duration', videoLabel(c.video_max_duration));
  if (c.trigger === 'quiz') {
    const lbl: Record<string, string> = {
      color_button: 'Cor do Botão', color_text_button: 'Cor do Texto do Botão', color_quiz_background: 'Cor de Fundo do Card do Quiz',
      color_quiz_overlay: 'Cor de Fundo da Tela do Quiz', color_quiz_progress: 'Cor da Barra de Progresso', color_quiz_text: 'Cor do Texto da Pergunta',
    };
    for (const k of Object.keys(lbl) as (keyof typeof lbl & keyof QuizConfig)[]) if (c[k]) add('Aparência', lbl[k], k, String(c[k]));
  }
  if (c.trigger === 'element_custom') {
    for (const [k, l] of [['color_button', 'Cor do Botão'], ['color_text_button', 'Cor do Texto do Botão'], ['element_custom_background', 'Cor de Fundo do Bloco']] as [keyof CardConfig, string][])
      if (c[k]) add('Aparência', l, k, String(c[k]));
    add('Aparência do Botão', 'Tamanho do Botão', 'button_size', { normal: 'Normal', large: 'Grande', full: 'Largura total' }[c.button_size]);
    add('Aparência do Botão', 'Cantos do Botão', 'button_shape', c.button_shape === 'square' ? 'Retos' : 'Arredondados');
    add('Aparência do Botão', 'Contorno do Botão', 'button_border', c.button_border === '1' ? 'Com contorno' : 'Sem contorno');
    if (c.button_border === '1' && c.button_border_color) add('Aparência do Botão', 'Cor do contorno', 'button_border_color', c.button_border_color);
    for (const [k, l] of [['color_title', 'Cor do Título'], ['color_description', 'Cor da Descrição'], ['color_ad_message', 'Cor da Mensagem do Anúncio']] as [keyof CardConfig, string][])
      if (c[k]) add('Cores dos Textos', l, k, String(c[k]));
  }
  if (c.trigger !== 'element_custom_user') {
    add('Modal', 'Botão de fechar', 'show_modal_close_button', yesNo(c.show_modal_close_button, 'Exibir', 'Ocultar'));
    add('Modal', 'Links de política e termos', 'show_policy_links', yesNo(c.show_policy_links, 'Exibir', 'Ocultar'));
    if (c.show_policy_links === '1') {
      add('Modal', 'Texto do link de privacidade', 'privacy_link_text', c.privacy_link_text);
      add('Modal', 'Texto do link de termos', 'terms_link_text', c.terms_link_text);
    }
    add('Modal', 'Texto do rodapé', 'footer_text', c.footer_text);
  }
  if (c.trigger === 'quiz') add('Captação de e-mail', 'Capturar e-mail no quiz', 'quiz_lead', 'Inativo');
  if (c.trigger === 'element_custom_user') {
    add('Na LP (WordPress)', 'Onde colocar o botão', 'pluto_placement', PLACEMENT_LABEL[c.pluto_placement]);
    add('Na LP (WordPress)', 'HTML do botão', 'pluto_html', ownElementHtml(c));
  }
  return rows;
}
