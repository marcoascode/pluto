/**
 * 0.18.33 · Validação dos Parâmetros (JSON) das Skills dos agentes.
 *
 * Cada Skill com parâmetros conhecidos tem um esquema estrito: chave desconhecida (erro de digitação), tipo errado ou valor
 * fora da lista é recusado ao salvar ou restaurar uma versão, com todos os problemas de uma vez e em português.
 * Todos os parâmetros são opcionais: o que faltar, o agente tira da base/diretrizes da Skill e do cadastro do site.
 * Skills sem esquema aceitam qualquer objeto JSON (até 10 KB).
 *
 * Ao incluir um parâmetro novo num esquema, inclua também a linha dele em PARAM_DOCS (a tela mostra a lista).
 */
import { z } from 'zod';
import { CARD_THEMES, VIDEO_DURATIONS } from './rewardedBlock.js';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use HH:MM, ex.: "00:00"');
/** evento do pixel (LinkClick, AdImpression, Purchase…) ou ID numérico de uma conversão personalizada */
const pixelEvent = z.string().regex(/^([A-Za-z][A-Za-z0-9_]{0,49}|\d{5,25})$/, 'use o nome do evento (ex.: "LinkClick") ou o ID numérico da conversão personalizada');
const int = (min: number, max: number) => z.number().int('use um número inteiro').min(min, `mínimo ${min}`).max(max, `máximo ${max}`);

export const OBJECTIVES = ['OUTCOME_SALES', 'OUTCOME_LEADS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_AWARENESS', 'OUTCOME_APP_PROMOTION'] as const;
export const BID_STRATEGIES = ['LOWEST_COST_WITHOUT_CAP', 'COST_CAP', 'LOWEST_COST_WITH_BID_CAP', 'LOWEST_COST_WITH_MIN_ROAS'] as const;

const mediaBuyer = z.object({
  campaignStartTime: hhmm,
  endDate: z.null({ error: 'as campanhas não têm data de término: use null' }),
  objective: z.enum(OBJECTIVES),
  advantagePlusShopping: z.boolean(),
  budgetLevel: z.enum(['campaign', 'adset']),
  bidStrategy: z.enum(BID_STRATEGIES),
  bidTarget: z.number().positive('use um valor maior que zero'),
  adSetsPerCampaign: int(1, 10),
  adSetNamePattern: z.string().max(40, 'máximo 40 caracteres').refine((s) => s.includes('{n}'), 'precisa ter {n} (número do conjunto), ex.: "CJ{n}"'),
  adsPerAdSet: int(1, 20),
  imageFormats: z.object({ feed: z.enum(['4:5', '1:1']), storiesReels: z.enum(['9:16']) }).partial().strict(),
  geo: z.union([z.literal('site'), z.array(z.string().regex(/^[A-Z]{2}$/, 'país: código de 2 letras maiúsculas, ex.: "US"')).min(1).max(40)],
    { error: 'use "site" (países-alvo do cadastro) ou uma lista de países, ex.: ["US", "CA"]' }),
  ageMin: int(18, 65),
  ageMax: int(18, 65),
  advantageAudience: z.boolean(),
  interests: z.array(z.string().min(1).max(100)).max(50, 'máximo 50 interesses'),
  placements: z.enum(['automatic', 'manual']),
  attribution: z.object({
    clickDays: z.union([z.literal(1), z.literal(7)], { error: 'use 1 ou 7' }),
    viewDays: z.union([z.literal(0), z.literal(1)], { error: 'use 0 (desligado) ou 1' }),
    engagedViewDays: z.union([z.literal(0), z.literal(1)], { error: 'use 0 (desligado) ou 1' }),
  }).partial().strict(),
  optimizationEvent: pixelEvent,
  alternativeEvent: pixelEvent.nullable(),
  /** 0.18.43 · executor do Gestor de mídia */
  requireReview: z.boolean(),
  /** 0.18.55 · estilo das imagens: text = criativo de texto desenhado pelo Pluto (padrão); photo = foto do provedor; mixed = os dois */
  creativeStyle: z.enum(['text', 'photo', 'mixed']),
  /** 0.18.88 · plano de campanhas por LP: uma campanha (padrão) ou o par CBO + ABO com os mesmos criativos */
  campaignPlan: z.enum(['single', 'cbo-abo-pair'], { error: 'use "single" ou "cbo-abo-pair"' }),
  cboBudgetBrl: z.number().positive('use um valor maior que zero').max(100_000, 'máximo 100000'),
  aboAdSetBudgetBrl: z.number().positive('use um valor maior que zero').max(100_000, 'máximo 100000').nullable(),
  conversionRotation: z.array(pixelEvent).min(1, 'informe pelo menos um evento').max(4, 'máximo 4 eventos')
    .refine((a) => new Set(a).size === a.length, 'evento repetido'),
}).partial().strict().superRefine((p, ctx) => {
  const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (p.ageMin != null && p.ageMax != null && p.ageMin > p.ageMax) add('ageMin', `idade mínima (${p.ageMin}) maior que a máxima (${p.ageMax})`);
  if (p.advantagePlusShopping && p.objective && p.objective !== 'OUTCOME_SALES') add('advantagePlusShopping', 'Advantage+ Shopping só existe com o objetivo OUTCOME_SALES');
  if (p.bidStrategy && p.bidStrategy !== 'LOWEST_COST_WITHOUT_CAP' && p.bidTarget == null) add('bidTarget', `${p.bidStrategy} precisa de um valor-alvo em bidTarget (moeda da conta; ROAS mínimo em LOWEST_COST_WITH_MIN_ROAS)`);
  if (p.bidStrategy === 'LOWEST_COST_WITHOUT_CAP' && p.bidTarget != null) add('bidTarget', '"Maior volume" (LOWEST_COST_WITHOUT_CAP) não usa valor-alvo: tire o bidTarget');
  if (p.advantageAudience && p.interests?.length) add('interests', 'com o Público Advantage+ ligado, os interesses viram só sugestão: deixe [] ou desligue advantageAudience');
  if (p.optimizationEvent && p.alternativeEvent && p.optimizationEvent === p.alternativeEvent) add('alternativeEvent', 'é igual ao optimizationEvent');
  if (p.campaignPlan === 'cbo-abo-pair' && p.adsPerAdSet != null && p.adsPerAdSet > 10) add('adsPerAdSet', 'no par CBO + ABO, no máximo 10 criativos por conjunto');
});

const costCutsSchema = z.array(z.object({
  minImpressions: int(1, 1_000_000),
  maxBrl: z.number().positive('use um valor maior que zero').max(100_000, 'máximo 100000'),
  metric: z.enum(['cpc', 'spend']).optional(),
  maxClicks: int(0, 1_000_000).optional(),
}).strict()).max(10, 'máximo 10 regras');

const optimizer = z.object({
  minCreativesLeft: int(1, 10),
  /** 0.18.39 · executor do Otimizador no agendador */
  mode: z.enum(['auto', 'suggest']),
  minHoursBeforeAction: int(6, 168),
  minSpendBrl: z.number().positive('use um valor maior que zero').max(100_000, 'máximo 100000'),
  hoursBetweenActions: int(1, 168),
  /** 0.18.40 · escala: liga quando scaleMinRoiPct e scaleStepBrl estão preenchidos */
  scaleMinRoiPct: z.number().min(0, 'mínimo 0').max(10_000, 'máximo 10000'),
  scaleStepBrl: z.number().positive('use um valor maior que zero').max(100_000, 'máximo 100000'),
  scaleMaxBudgetBrl: z.number().positive('use um valor maior que zero').max(1_000_000, 'máximo 1000000'),
  onScaleDecline: z.enum(['revert', 'pause']),
  scaleCooldownHours: int(1, 720),
  /** 0.18.41 · escala por aumento de orçamento ou por duplicação da campanha */
  scaleMethod: z.enum(['budget', 'duplicate']),
  maxDuplicatesPerCampaign: int(1, 10),
  /** 0.18.56 · corte imediato por custo ([] desliga). 0.18.65: antigo, vale como countryRules.US.costCuts */
  costCuts: costCutsSchema,
  /** 0.18.65 · regras de custo por país (código ISO de 2 letras): as atuais são as dos EUA (US) */
  countryRules: z.record(z.string().regex(/^[A-Z]{2}$/, 'use o código do país com 2 letras maiúsculas (ex.: US, BR)'), z.object({
    costCuts: costCutsSchema.optional(),
    cpcProtect: z.object({
      maxCpcBrl: z.number().positive('use um valor maior que zero').max(1_000, 'máximo 1000'),
      minDays: int(1, 14),
      maxDropOffPct: z.number().min(0, 'mínimo 0').max(100, 'máximo 100'),
    }).strict().nullable().optional(),
    /** 0.18.76 · criativo vencedor → cópia da campanha só com ele (null desliga) */
    winnerScale: z.object({
      minImpressions: int(1, 1_000_000),
      maxCpcBrl: z.number().positive('use um valor maior que zero').max(1_000, 'máximo 1000'),
    }).strict().nullable().optional(),
  }).strict()),
  /** 0.18.76 · orçamento diário da cópia do criativo vencedor (ausente = o da original) */
  winnerBudgetBrl: z.number().positive('use um valor maior que zero').max(1_000_000, 'máximo 1000000'),
  /** 0.18.88 · regra de decisão: impressões e CPC (padrão) ou evolução do ROI dos conjuntos nos últimos 4 dias */
  strategy: z.enum(['cost-cpc', 'roi-trend'], { error: 'use "cost-cpc" ou "roi-trend"' }),
  roiTrend: z.object({
    minDays: int(2, 4),
    scalePct: z.number().min(1, 'mínimo 1').max(100, 'máximo 100'),
    tolerancePts: z.number().min(0, 'mínimo 0').max(100, 'máximo 100'),
    duplicateRoiPct: z.number().min(0, 'mínimo 0').max(10_000, 'máximo 10000').nullable(),
    bestUrlMinImpressions: int(1, 10_000_000),
    bestUrlDays: int(1, 60),
    maxBudgetBrl: z.number().positive('use um valor maior que zero').max(1_000_000, 'máximo 1000000'),
  }).partial().strict(),
}).partial().strict().superRefine((p, ctx) => {
  const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if ((p.scaleMinRoiPct == null) !== (p.scaleStepBrl == null)) add(p.scaleMinRoiPct == null ? 'scaleMinRoiPct' : 'scaleStepBrl', 'a escala precisa dos dois: scaleMinRoiPct (ROI que libera o aumento) e scaleStepBrl (quanto aumentar, em R$)');
  if (p.scaleMaxBudgetBrl != null && p.scaleStepBrl != null && p.scaleMaxBudgetBrl < p.scaleStepBrl) add('scaleMaxBudgetBrl', 'o teto do orçamento é menor que o passo de aumento');
});

/** 0.18.39 · 0.18.63 · Orquestrador no agendador: LP nova por dia útil e teste de uma semana por LP. */
const orchestrator = z.object({
  lpsPerWorkday: int(0, 5),
  testDays: int(3, 30),
  workDays: z.array(int(0, 6)).min(1, 'informe pelo menos um dia').max(7).refine((a) => new Set(a).size === a.length, 'dia repetido'),
  maxNewTestsPerDay: int(0, 50),
  /** até a 0.18.62 (portfólio fixo); aceito para versões salvas antes, mas ignorado */
  targetActiveTests: int(1, 50),
  /** 0.18.88 · produção de LPs: uma por dia de trabalho (padrão) ou em ciclos (lpsPerCycle LPs a cada cycleDays dias) */
  lpMode: z.enum(['daily', 'cycle'], { error: 'use "daily" ou "cycle"' }),
  lpsPerCycle: int(1, 10),
  cycleDays: int(3, 60),
  onCycleEnd: z.enum(['ask', 'keep', 'new'], { error: 'use "ask", "keep" ou "new"' }),
}).partial().strict();

/** 0.18.35 · 0.18.36 · Configurador do rewarded: três gatilhos e travas do teste por nicho (limites do painel da Publeno). */
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'cor: use #RRGGBB, ex.: "#1A73E8"');
const TRIGGER = z.enum(['quiz', 'element_custom', 'element_custom_user']);
const THEME = z.enum(CARD_THEMES, { error: `modelo do card: ${CARD_THEMES.map((t) => `"${t}"`).join(', ')}` });
const themeList = z.array(THEME).max(20).refine((a) => new Set(a).size === a.length, 'modelo repetido');
const themesByNiche = z.object({ jobs: themeList, courses: themeList, games: themeList, other: themeList }).partial().strict();
const VIDEO = z.enum(VIDEO_DURATIONS, { error: 'segundos: "0" (sem limite) ou de 5 em 5 até "120"' });
const rewardedQuiz = z.object({
  defaultTrigger: TRIGGER,
  questions: int(1, 20),
  alternativesPerQuestion: int(2, 8),
  frequency: z.number().refine((n) => [0, 1, 5, 10, 30, 60].includes(n), 'use 0 (a cada atualização), 1, 5, 10, 30 ou 60 minutos'),
  device: z.enum(['all', 'desktop', 'smartphone']),
  waitAdReady: z.boolean(),
  showCloseButton: z.literal(true, { error: 'o X de fechar fica sempre visível: o visitante precisa poder recusar o anúncio' }),
  colors: z.object({
    button: color, buttonText: color, quizBackground: color, quizOverlay: color, quizProgress: color, quizText: color,
    title: color, description: color, adMessage: color, cardBackground: color,
  }).partial().strict(),
  card: z.object({
    selector: z.string().trim().min(1).max(200).refine((v) => !/[<>{}]/.test(v), 'seletor CSS sem HTML, ex.: ".entry-content"'),
    offsetPct: int(0, 100),
    lockScroll: z.boolean(),
    buttonSize: z.enum(['normal', 'large', 'full']),
    buttonShape: z.enum(['rounded', 'square']),
  }).partial().strict(),
  ownElement: z.object({ placement: z.enum(['more_link', 'after_intro', 'end']) }).partial().strict(),
  /** 0.18.77 · blocos enviados à Publeno pela API ("auto") ou copiados à mão no painel ("manual") */
  publenoSync: z.enum(['auto', 'manual'], { error: 'use "auto" ou "manual"' }),
  /** 0.18.63 · gatilhos das variantes do teste de LP de uma semana, na ordem das campanhas */
  variantSequence: z.array(z.enum(['quiz:1', 'quiz:2', 'quiz:3', 'element_custom', 'element_custom_user'], { error: 'use "quiz:1", "quiz:2", "quiz:3", "element_custom" ou "element_custom_user"' }))
    .min(1, 'informe pelo menos uma variante').max(10, 'máximo 10 variantes'),
  test: z.object({
    arms: z.array(TRIGGER).min(2, 'um teste compara pelo menos 2 gatilhos').max(3).refine((a) => new Set(a).size === a.length, 'gatilho repetido'),
    minDays: int(1, 120),
    minSessionsPerArm: int(100, 10_000_000),
    minLiftPct: z.number().min(0, 'mínimo 0').max(500, 'máximo 500'),
    maxPagesPerSessionDropPct: z.number().min(0, 'mínimo 0').max(100, 'máximo 100'),
    /** 0.18.79 · A/B da Publeno pela API */
    maxDays: int(1, 90),
    minConfidence: z.number().min(0.8, 'mínimo 0.8').max(0.99, 'máximo 0.99'),
    publenoAb: z.enum(['auto', 'manual'], { error: 'use "auto" ou "manual"' }),
    /** 0.18.80 · versões por LP no A/B da Publeno (o máximo da Publeno é 8) */
    armsPerLp: int(2, 8),
    /** 0.18.81 · versões do A/B no teste de LP de uma semana (ciclo 1) */
    lpArms: int(2, 8),
    lpAbDays: int(3, 28),
  }).partial().strict(),
  /** 0.18.81 · página só do Elemento próprio no teste de LP */
  lpOwnElementPage: z.boolean(),
  /** 0.18.90 · modelos do Card da Publeno (torneio por site) e tempo máximo do vídeo premiado */
  cardThemes: z.object({
    mode: z.enum(['tournament', 'fixed'], { error: 'use "tournament" ou "fixed"' }),
    theme: THEME,
    candidates: themesByNiche,
    blocked: themesByNiche,
  }).partial().strict(),
  video: z.object({
    maxDuration: VIDEO,
    test: z.array(VIDEO).max(4, 'máximo 4 durações').refine((a) => new Set(a).size === a.length, 'duração repetida'),
  }).partial().strict(),
  /** 0.18.92 · "Agora não" dos modelos do card */
  laterButton: z.object({ show: z.boolean(), test: z.boolean() }).partial().strict(),
}).partial().strict();

/** 0.18.44 · Guardião de risco */
const riskGuardian = z.object({
  maxDailySpendBrlPerSite: z.number().positive('use um valor maior que zero').nullable(),
  onSpendCap: z.enum(['hold', 'pause']),
  ecpmDropPct: int(10, 90),
  ctrSpikeFactor: z.number().min(1.5, 'mínimo 1.5').max(20, 'máximo 20'),
  minImpressions: int(100, 10_000_000),
}).partial().strict();

/** 0.18.45 · cadeia de conteúdo */
const keywordResearch = z.object({ minMonthlySearches: int(10, 1_000_000), seedsPerRequest: int(1, 20),
  /** 0.18.95 · histórico das LPs e público na Meta na nota da pauta */
  useHistory: z.boolean(), facebookAudience: z.boolean(), minFbAudience: int(0, 1_000_000_000) }).partial().strict();
const writer = z.object({ minWords: int(300, 5000), maxWords: int(400, 8000), requireReview: z.boolean(), publishFrom: hhmm, publishTo: hhmm }).partial().strict()
  .superRefine((p, ctx) => {
    if (p.minWords != null && p.maxWords != null && p.minWords > p.maxWords) ctx.addIssue({ code: 'custom', path: ['minWords'], message: 'maior que maxWords' });
    if ((p.publishFrom ?? '08:00') >= (p.publishTo ?? '21:00')) ctx.addIssue({ code: 'custom', path: ['publishTo'], message: 'o fim da janela de publicação precisa ser depois do início' });
  });

const SCHEMAS: Record<string, z.ZodType> = { 'media-buyer': mediaBuyer, optimizer, orchestrator, 'risk-guardian': riskGuardian, 'keyword-research': keywordResearch, writer, 'rewarded-quiz': rewardedQuiz };

export interface ParamDoc { key: string; type: string; description: string }
/** Lista mostrada na tela das Skills (um item por parâmetro aceito). */
export const PARAM_DOCS: Record<string, ParamDoc[]> = {
  'media-buyer': [
    { key: 'campaignStartTime', type: '"HH:MM"', description: 'Horário de início das campanhas (fuso da conta de anúncio).' },
    { key: 'endDate', type: 'null', description: 'Sempre null: as campanhas não têm data de término.' },
    { key: 'objective', type: OBJECTIVES.join(' | '), description: 'Objetivo da campanha.' },
    { key: 'advantagePlusShopping', type: 'true | false', description: 'Campanha Advantage+ Shopping (só com OUTCOME_SALES).' },
    { key: 'budgetLevel', type: '"campaign" | "adset"', description: 'campaign = CBO (orçamento na campanha); adset = ABO.' },
    { key: 'bidStrategy', type: BID_STRATEGIES.join(' | '), description: 'LOWEST_COST_WITHOUT_CAP = "Maior volume", sem custo-alvo.' },
    { key: 'bidTarget', type: 'número', description: 'Valor-alvo das outras estratégias de lance (moeda da conta; ROAS mínimo no MIN_ROAS).' },
    { key: 'adSetsPerCampaign', type: '1 a 10', description: 'Conjuntos por campanha.' },
    { key: 'adSetNamePattern', type: 'texto com {n}', description: 'Nome dos conjuntos, ex.: "CJ{n}" → CJ1, CJ2…' },
    { key: 'adsPerAdSet', type: '1 a 20', description: 'Anúncios por conjunto. O Gestor de mídia gera este número de anúncios (texto + imagem) por teste; padrão 3.' },
    { key: 'imageFormats', type: '{ "feed": "4:5" | "1:1", "storiesReels": "9:16" }', description: 'Proporção das imagens de foto por posicionamento. O criativo de texto é sempre 4:5.' },
    { key: 'geo', type: '"site" ou ["US", …]', description: '"site" usa os países-alvo do cadastro do site.' },
    { key: 'ageMin / ageMax', type: '18 a 65', description: 'Faixa de idade (65 = 65+). Na categoria especial Emprego a Meta trava em 18–65+.' },
    { key: 'advantageAudience', type: 'true | false', description: 'Público Advantage+ (aberto).' },
    { key: 'interests', type: '["…"]', description: 'Interesses (vazio com o Público Advantage+).' },
    { key: 'placements', type: '"automatic" | "manual"', description: 'Posicionamentos Advantage+ (automáticos) ou manuais. No Gestor de mídia, manual = só Facebook (todas as posições do Facebook), celular e computador, como as campanhas da empresa.' },
    { key: 'attribution', type: '{ "clickDays": 1|7, "viewDays": 0|1, "engagedViewDays": 0|1 }', description: 'Janela de atribuição (0 = desligado).' },
    { key: 'optimizationEvent', type: 'evento ou ID', description: 'Evento do pixel (ex.: "LinkClick") ou ID da conversão personalizada usado na otimização. Vazio: o Gestor de mídia usa a conversão personalizada do pixel do site para o domínio (de preferência a de AdImpression).' },
    { key: 'alternativeEvent', type: 'evento, ID ou null', description: 'Evento alternativo para testes (ex.: "AdImpression").' },
    { key: 'requireReview', type: 'true | false', description: 'Padrão true: os anúncios gerados (texto e imagem) esperam a aprovação de um SuperAdmin na Atividade dos agentes antes de ir para a Meta. false: o Gestor de mídia publica sozinho.' },
    { key: 'campaignPlan', type: '"single" | "cbo-abo-pair"', description: 'Campanhas por LP. "single" (padrão): uma campanha com a estrutura dos parâmetros acima. "cbo-abo-pair": duas campanhas por LP com os mesmos criativos, uma CBO (orçamento cboBudgetBrl na campanha) e uma ABO (aboAdSetBudgetBrl em cada conjunto), cada uma com adSetsPerCampaign conjuntos de adsPerAdSet anúncios; em cada conjunto os anúncios são os mesmos criativos, e a copy (título, descrição e CTA) muda de anúncio para anúncio: cada criativo ganha 2 × adSetsPerCampaign copies diferentes (padrão 10), as primeiras na CBO e as seguintes na ABO. A ABO usa os criativos aprovados da CBO (a revisão é feita só na CBO, com as copies das duas) e é publicada logo depois dela. O ciclo de LPs do Orquestrador sempre abre o par, mesmo com "single" (aí com 5 conjuntos × 5 anúncios e R$ 30 na CBO).' },
    { key: 'cboBudgetBrl', type: 'número (R$)', description: 'Par CBO + ABO: orçamento diário da campanha CBO. Padrão 30.' },
    { key: 'aboAdSetBudgetBrl', type: 'R$ ou null', description: 'Par CBO + ABO: orçamento diário de cada conjunto da campanha ABO. null (padrão) = o mínimo que a Meta aceita por conjunto na conta de anúncio.' },
    { key: 'conversionRotation', type: '["AdImpression", "LinkClick"]', description: 'Par CBO + ABO: eventos do pixel que se alternam entre as campanhas do ciclo. Com 2 eventos e 4 LPs, as 4 combinações (CBO+AdImpression, CBO+LinkClick, ABO+AdImpression, ABO+LinkClick) saem 2 vezes cada nas 8 campanhas. Evento sem conversão personalizada do domínio vai como evento personalizado do pixel.' },
    { key: 'creativeStyle', type: '"text" | "photo" | "mixed"', description: 'Padrão "text": criativo de texto (fundo de cor sólida, chamada e botão, 4:5) desenhado pelo Pluto, sem gerador de imagem. "photo": foto do provedor de imagem, sem texto, na proporção de imageFormats.feed. "mixed": o último anúncio de cada teste é foto e os demais são de texto.' },
  ],
  'keyword-research': [
    { key: 'minMonthlySearches', type: 'número', description: 'Buscas mensais mínimas (Keyword Planner) para uma palavra-chave virar pauta. Padrão 500.' },
    { key: 'seedsPerRequest', type: '1 a 20', description: 'Quantos temas-semente a IA propõe ao Keyword Planner a cada pesquisa. Padrão 8.' },
    { key: 'useHistory', type: 'true | false', description: 'Padrão true. O ROI das LPs já testadas no nicho (todos os sites da Agência, ponderado pelo gasto) entra na nota das palavras-chave parecidas e guia os temas-semente da IA. Fator de 0,25 a 2, com peso cheio a partir de R$ 150 de gasto nas LPs parecidas.' },
    { key: 'facebookAudience', type: 'true | false', description: 'Padrão true. O público do interesse da Meta mais parecido com a palavra-chave (busca de interesses da API de anúncios, com o token da Meta do site) entra na nota: fator de 0,5 a 1,25 (cerca de 10 milhões de pessoas = 1); sem interesse parecido, 0,6. É um sinal de quanta gente no Facebook se interessa pelo tema (número mundial), não a segmentação da campanha.' },
    { key: 'minFbAudience', type: 'número', description: 'Público mínimo na Meta para a palavra-chave virar pauta (0 = sem mínimo, padrão). Palavras-chave sem número da Meta (erro ou sem token) não são cortadas.' },
  ],
  writer: [
    { key: 'minWords / maxWords', type: 'número', description: 'Tamanho da LP em palavras. Padrão 900 a 1600.' },
    { key: 'requireReview', type: 'true | false', description: 'Padrão false (0.18.67): a LP aprovada pelo Editor/QA é publicada sozinha no WordPress, dentro da janela de publicação, e as variantes com os blocos rewarded são geradas em seguida. true: a LP espera a aprovação de um SuperAdmin na Atividade dos agentes (a publicação manual não tem janela).' },
    { key: 'publishFrom / publishTo', type: '"HH:MM"', description: 'Janela da publicação automática das LPs, no fuso do Pluto (padrão 08:00 a 21:00): dá tempo de copiar os blocos rewarded criados com a LP para a Publeno no mesmo dia. LP escrita fora da janela espera o próximo início.' },
  ],
  'risk-guardian': [
    { key: 'maxDailySpendBrlPerSite', type: 'R$ ou null', description: 'Teto de gasto diário por site (soma das campanhas Meta do site, hoje, no fuso da conta). Padrão null: desligado.' },
    { key: 'onSpendCap', type: '"hold" | "pause"', description: 'No teto: hold (padrão) trava testes novos e escala até o dia seguinte; pause também pausa as campanhas ativas do site (reativação manual).' },
    { key: 'ecpmDropPct', type: '10 a 90', description: 'Trava o site quando o eCPM de ontem fica esta % (ou mais) abaixo da média dos 7 dias anteriores. Padrão 40.' },
    { key: 'ctrSpikeFactor', type: '1.5 a 20', description: 'Trava o site quando o CTR dos anúncios do site ontem chega a este múltiplo da média (cliques anormais, possível tráfego inválido). Padrão 3.' },
    { key: 'minImpressions', type: 'número', description: 'Impressões mínimas por dia (ontem e na média) para os sinais do GAM valerem. Padrão 5000.' },
  ],
  'rewarded-quiz': [
    { key: 'defaultTrigger', type: '"quiz" | "element_custom" | "element_custom_user"', description: 'Gatilho das LPs novas enquanto não houver vencedor de teste para o site ou o nicho.' },
    { key: 'questions', type: '1 a 20', description: 'Quiz: quantas perguntas (recomendado: 2 a 4).' },
    { key: 'alternativesPerQuestion', type: '2 a 8', description: 'Quiz: alternativas por pergunta.' },
    { key: 'frequency', type: '0 | 1 | 5 | 10 | 30 | 60', description: 'Intervalo mínimo (minutos) para o bloco voltar ao mesmo visitante; 0 = a cada atualização.' },
    { key: 'device', type: '"all" | "desktop" | "smartphone"', description: 'Em quais dispositivos o quiz ou o card aparece.' },
    { key: 'waitAdReady', type: 'true | false', description: 'Quiz: true = só mostra com o anúncio pronto (menos quizzes); false = na hora (recomendado).' },
    { key: 'showCloseButton', type: 'true', description: 'X de fechar no quiz e no card: sempre true (o visitante pode recusar).' },
    { key: 'colors', type: '{ "button", "buttonText", "quizBackground", "quizOverlay", "quizProgress", "quizText", "title", "description", "adMessage", "cardBackground": "#RRGGBB" }', description: 'Cores padrão (em branco = padrão da Publeno).' },
    { key: 'card', type: '{ "selector", "offsetPct": 0-100, "lockScroll", "buttonSize": "normal"|"large"|"full", "buttonShape": "rounded"|"square" }', description: 'Card do Elemento Customizado: seletor CSS do elemento coberto ("body" = página inteira), recuo do topo e trava de rolagem.' },
    { key: 'ownElement', type: '{ "placement": "more_link" | "after_intro" | "end" }', description: 'Elemento próprio: onde o botão swp-run-rewarded vai na LP.' },
    { key: 'publenoSync', type: '"auto" | "manual"', description: 'Envio dos blocos à Publeno. "auto" (padrão): o Pluto liga na Publeno, pela API, os blocos das variantes das LPs em teste assim que ficam prontos, envia o bloco que um SuperAdmin ativa na tela e desliga (status Inativo, sem apagar) os blocos arquivados. "manual": nada é enviado; os blocos são copiados no painel pelo roteiro "Copiar para a Publeno" e confirmados à mão.' },
    { key: 'variantSequence', type: '[…]', description: 'Ignorado desde 0.18.81: o teste de LP usa o A/B da Publeno na própria LP (quiz × card e versões) em vez de uma página por gatilho.' },
    { key: 'cardThemes', type: '{ "mode": "tournament" | "fixed", "theme": modelo, "candidates": { "jobs"|"courses"|"games"|"other": [modelos] }, "blocked": { …: [modelos] } }', description: 'Modelos do Card da Publeno: "" (Card de sempre), stories, editorial, preview (Prévia do artigo), lock (Cadeado), chat (Conversa), ticket (Passe de leitura), steps (Passo a passo), question (Pergunta rápida), gift (Presente), sheet (Folha de baixo), toc (Sumário), reveal (Revelação da imagem), retro, flip (Carta que vira), brutal, envelope, battery (Bateria), vinyl (Toca-discos), glass (Vidro fosco), minimal. "tournament" (padrão): enquanto o site não tem modelo decidido, as versões de card do A/B de cada LP trocam o modelo (os menos testados no site primeiro, com os textos do modelo escritos pela IA no idioma do site); somando todas as LPs do site, o modelo com sessões suficientes (test.minSessionsPerArm) e vantagem mínima (test.minLiftPct) depois de test.minDays dias vira o modelo dos cards novos do site; sem vencedor em 2 × test.maxDays dias fica theme. "fixed": sempre theme, sem torneio. theme padrão "" (Card de sempre). Candidatos padrão: jobs [steps, preview, toc, editorial], courses [toc, steps, preview, editorial], games [stories, flip, retro, reveal], other [toc, preview, editorial, lock]. Bloqueados padrão (parecem prêmio, promessa ou interface falsa): jobs [gift, ticket, retro, brutal, battery], courses e other [gift, ticket], games []. O vencedor de cada site aparece em Testes de gatilho do rewarded, onde um SuperAdmin pode reabrir o torneio.' },
    { key: 'video', type: '{ "maxDuration": "0"-"120", "test": ["30", "15"] }', description: 'Tempo máximo do vídeo premiado (cartão "Anúncio" da Publeno, qualquer gatilho; display segue com os 7 s do Google). maxDuration = o dos blocos novos (padrão "0", sem limite). test = durações que entram como versões no A/B da LP (só o vídeo muda; até 2 por experimento com 6 versões ou mais, ou seja, no ciclo 2 e nos testes de gatilho). Padrão ["30", "15"]; [] desliga.' },
    { key: 'laterButton', type: '{ "show": true, "test": true }', description: 'Botão "Agora não" embaixo do botão dos modelos do Card da Publeno (Janela e rodapé; só vale com modelo). show = ligado nos cards novos (padrão true; com o X sempre visível, desligar não prende o visitante). test = versão "só o X, sem Agora não" no A/B da LP quando o card tem modelo e o experimento tem 4 versões ou mais (padrão true). O Pluto nunca cria versão sem nenhuma saída (sem X e sem Agora não).' },
    { key: 'lpOwnElementPage', type: 'true | false', description: 'Teste de LP: true (padrão) = além da LP com o A/B da Publeno, uma segunda página só com o Elemento próprio (o A/B não troca esse gatilho), com campanha própria; false = só a LP.' },

    { key: 'test', type: '{ "arms": [2-3 gatilhos], "minDays", "minSessionsPerArm", "minLiftPct", "maxPagesPerSessionDropPct", "maxDays": 1-90, "minConfidence": 0.8-0.99, "publenoAb": "auto" | "manual", "lpArms": 2-8, "lpAbDays": 3-28, "armsPerLp": 2-8 }', description: 'A/B do rewarded na Publeno. Teste de LP nova (sempre, com publenoSync "auto"): a LP ganha um experimento com lpArms versões (padrão 4: o bloco atual, o outro formato e uma versão da IA de cada formato); após lpAbDays dias do início do experimento (padrão 10; segue mesmo com a LP já aprovada e encerra antes se ela for descartada) é aplicada a versão com chance de ser a melhor ≥ minConfidence (padrão 0.95), senão fica o bloco atual; LP aprovada (inclusive no modelo antigo, sem ciclo 1) abre, depois do ciclo 1, o ciclo 2 com armsPerLp versões (padrão 8; variam copy, cores, estrutura do quiz, posição do card e ícone), encerrado quando uma versão chega à confiança depois de minDays dias (padrão 7) ou em maxDays (padrão 28). Testes de gatilho por nicho/site: publenoAb "manual" (padrão) = resultados lançados à mão; "auto" = o agente cria um teste por site sem gatilho decidido, roda as LPs no A/B com armsPerLp versões e decide o formato pelas travas (minDays, minSessionsPerArm, minLiftPct, maxPagesPerSessionDropPct) mais a confiança da Publeno.' },


  ],
  optimizer: [
    { key: 'minCreativesLeft', type: '1 a 10', description: 'Quantos criativos sobram ao desativar os de maior custo (padrão 1).' },
    { key: 'mode', type: '"auto" | "suggest"', description: 'auto = pausa anúncios e encerra campanhas na Meta; suggest = só registra a recomendação na Atividade dos agentes (padrão auto).' },
    { key: 'minHoursBeforeAction', type: '6 a 168', description: 'Horas mínimas de dados (desde o início da campanha ou da última ação) antes de decidir (padrão 24).' },
    { key: 'minSpendBrl', type: 'número (R$)', description: 'Gasto mínimo dos anúncios ativos na janela antes de decidir (padrão = orçamento de teste do site).' },
    { key: 'hoursBetweenActions', type: '1 a 168', description: 'Intervalo mínimo entre duas ações na mesma campanha (padrão 12).' },
    { key: 'scaleMinRoiPct', type: 'número (%)', description: 'Escala: ROI a partir do qual o orçamento é aumentado. Precisa ser maior que o ROI mínimo do site. Em branco = escala desligada.' },
    { key: 'scaleStepBrl', type: 'número (R$)', description: 'Escala: quanto somar ao orçamento diário a cada aumento (ex.: 25). A Meta reinicia o aprendizado com aumentos acima de ~20% do orçamento.' },
    { key: 'scaleMaxBudgetBrl', type: 'número (R$)', description: 'Escala: teto do orçamento diário de uma campanha/conjunto (padrão 10 × orçamento de teste do site).' },
    { key: 'onScaleDecline', type: '"revert" | "pause"', description: 'Se, na análise seguinte a um aumento, o ROI ficar abaixo de scaleMinRoiPct: revert = volta ao orçamento anterior; pause = pausa o conjunto (ou a campanha, em CBO) escalado (padrão revert). Na duplicação, as duas opções pausam a cópia (a original segue no orçamento anterior).' },
    { key: 'scaleCooldownHours', type: '1 a 720', description: 'Depois de voltar o orçamento, espera estas horas antes de tentar escalar de novo (padrão 72).' },
    { key: 'scaleMethod', type: '"budget" | "duplicate"', description: 'Como escalar: budget = soma scaleStepBrl ao orçamento da própria campanha; duplicate = copia a campanha vencedora (só os criativos ativos ficam ativos) com orçamento = orçamento atual + scaleStepBrl, e a original segue como está (padrão budget).' },
    { key: 'countryRules', type: '{ "US": { "costCuts": [{ "minImpressions", "maxBrl", "metric": "cpc"|"spend", "maxClicks" }], "cpcProtect": { "maxCpcBrl", "minDays", "maxDropOffPct" }, "winnerScale": { "minImpressions", "maxCpcBrl" } }, "BR": {…} }', description: 'Regras de custo por país da campanha (código ISO de 2 letras; o país vem da segmentação da campanha, ou dos países-alvo do site). A lógica é a mesma em todos os países; só os valores mudam. costCuts = corte por custo, antes da análise de ROI e sem esperar amostra, regra a regra na ordem: pausa na hora o anúncio com pelo menos minImpressions impressões e CPC (gasto na Meta ÷ cliques no link; só com pelo menos 1 clique) acima de maxBrl; com "metric": "spend" compara o gasto total; com "maxClicks" só vale para anúncio com até tantos cliques (0 = nenhum); sem anúncio ativo sobrando, encerra a campanha; [] desliga. cpcProtect = proteção do CPC barato: o anúncio com CPC abaixo de maxCpcBrl fica ativo por pelo menos minDays dias contados do primeiro registro do CPC abaixo do valor, mesmo com o ROI abaixo do mínimo, desde que o drop-off da URL (100% − conclusão do rewarded no Journey 360) não passe de maxDropOffPct; null desliga. winnerScale = criativo vencedor: o anúncio com pelo menos minImpressions impressões acumuladas, CPC abaixo de maxCpcBrl e ROI acima do ROI mínimo do site é escalado numa cópia da campanha só com ele ativo (uma cópia por criativo; cada criativo da campanha que atingir a regra ganha a sua; cópias não geram cópias); null desliga. Padrão US: costCuts [{10 impressões, 0 cliques, gasto > 10}, {20, CPC > 6}, {100, CPC > 4}], cpcProtect { 1.8, 2 dias, 50% } e winnerScale { 100 impressões, CPC < 3 }. País sem regra aqui: sem corte por custo, sem proteção e sem cópia do criativo vencedor (só a análise de ROI), com aviso na Atividade.' },
    { key: 'winnerBudgetBrl', type: 'número (R$)', description: 'Criativo vencedor: orçamento diário da cópia (na campanha, em CBO, ou no conjunto, em ABO). Em branco = o mesmo orçamento diário da original.' },
    { key: 'costCuts', type: '(antigo)', description: 'Formato anterior à 0.18.65: se preenchido, vale como countryRules.US.costCuts. Prefira countryRules.' },
    { key: 'strategy', type: '"cost-cpc" | "roi-trend"', description: 'Regra de decisão. "cost-cpc" (padrão): corte por custo, ROI da janela, proteção do CPC barato e criativo vencedor (os parâmetros acima). "roi-trend": evolução do ROI% de cada conjunto em D-3, D-2, D-1 e hoje (roiTrend); os parâmetros de custo e de escala acima não valem.' },
    { key: 'roiTrend', type: '{ "minDays": 2-4, "scalePct", "tolerancePts", "duplicateRoiPct", "bestUrlMinImpressions", "bestUrlDays", "maxBudgetBrl" }', description: 'Estratégia "roi-trend". Tendência de crescimento = a reta dos dias com gasto (pelo menos minDays, padrão 3) sobe. Crescendo e negativo: mantém. Crescendo e positivo: escala scalePct (padrão 20%) do orçamento (conjunto no ABO, campanha no CBO), no máximo uma vez por dia; nos dias seguintes, ROI de hoje ≥ ROI de ontem − tolerancePts (padrão 0) escala de novo, ROI caiu mantém. Conjunto que vai escalar com mais de 1 criativo ativo (campanha original): o melhor criativo (maior ROI) vai para uma cópia da campanha só com ele e os demais para outra cópia, em vez do aumento. ROI da campanha nos 4 dias acima de duplicateRoiPct (padrão 40; null desliga): cópia da campanha com a URL trocada pela de maior eCPM no GAM nos últimos bestUrlDays dias (padrão 7) entre as com mais de bestUrlMinImpressions impressões (padrão 500). maxBudgetBrl = teto do orçamento diário (padrão 10 × orçamento de teste do site). A original é sempre mantida.' },
    { key: 'maxDuplicatesPerCampaign', type: '1 a 10', description: 'Duplicação: quantas cópias uma campanha original pode gerar (padrão 1). Cópias não geram novas cópias.' },
  ],
  orchestrator: [
    { key: 'lpsPerWorkday', type: '0 a 5', description: 'LPs novas por dia de trabalho (véspera de cada dia de campanha; padrão domingo a quinta): o Orquestrador pede pauta à Pesquisa de palavras-chave até completar (padrão 1; 0 = não pede).' },
    { key: 'testDays', type: '3 a 30', description: 'Janela do teste de cada LP, contada do dia em que a primeira campanha começa (padrão 7). Em cada dia de campanha (workDays) da janela a LP ganha uma campanha nova, numa variante (gatilho rewarded) diferente. No fim, ROI da LP ≥ ROI mínimo do site → aprovada; abaixo → descartada, sem campanhas novas.' },
    { key: 'workDays', type: '[0-6, …]', description: 'Dias em que as campanhas de teste COMEÇAM, às 00:00 (horário de início do site) (0 = domingo … 6 = sábado). O Orquestrador trabalha na véspera: publica a LP do dia e cria as campanhas para começarem no dia seguinte. Padrão [1, 2, 3, 4, 5]: trabalha de domingo a quinta, campanhas de segunda a sexta.' },
    { key: 'maxNewTestsPerDay', type: '0 a 50', description: 'Teto de campanhas de teste novas por dia no site, somando todas as LPs em teste (padrão 10; 0 = não abre campanhas).' },
    { key: 'lpMode', type: '"daily" | "cycle"', description: 'Produção de LPs. "daily" (padrão): lpsPerWorkday LP(s) por dia de trabalho, com o teste de LP de testDays dias. "cycle": lpsPerCycle LPs de uma vez a cada cycleDays dias, cada uma com as campanhas da estratégia ativa do Gestor de mídia, abertas uma vez por ciclo.' },
    { key: 'lpsPerCycle', type: '1 a 10', description: 'Ciclo: LPs por ciclo (padrão 4).' },
    { key: 'cycleDays', type: '3 a 60', description: 'Ciclo: duração em dias, a partir do dia seguinte à abertura (padrão 12).' },
    { key: 'onCycleEnd', type: '"ask" | "keep" | "new"', description: 'Ciclo: o que fazer no fim. "ask" (padrão): um SuperAdmin escolhe na tela das Skills (manter as LPs, escolher LPs existentes ou criar LPs novas) e nada novo abre até lá; "keep": mantém as LPs; "new": cria LPs novas.' },
    { key: 'targetActiveTests', type: '1 a 50', description: 'Obsoleto desde a 0.18.63 (o portfólio fixo deu lugar ao teste de LP de uma semana): aceito, mas ignorado.' },
  ],
};

const where = (path: PropertyKey[]) => path.map(String).join('.');

/** Formata um problema do Zod em português, com o caminho do parâmetro. */
function message(i: z.core.$ZodIssue): string {
  const at = where(i.path);
  const pre = at ? `${at}: ` : '';
  switch (i.code) {
    case 'unrecognized_keys': return `${i.keys.map((k) => (at ? `${at}.${k}` : k)).join(', ')}: parâmetro desconhecido (confira a grafia)`;
    case 'invalid_value': return i.message && !/^Invalid/i.test(i.message) ? `${pre}${i.message}` : `${pre}use um destes valores: ${i.values.map((v) => JSON.stringify(v)).join(', ')}`;
    case 'invalid_type': {
      const custom = i.message && !/^Invalid input/i.test(i.message) ? i.message : null;
      const t: Record<string, string> = { number: 'um número', string: 'um texto entre aspas', boolean: 'true ou false', object: 'um objeto { … }', array: 'uma lista [ … ]', null: 'null' };
      return `${pre}${custom ?? `deve ser ${t[i.expected] ?? i.expected}`}`;
    }
    default: return `${pre}${i.message}`;
  }
}

/** Erros dos parâmetros de uma Skill (lista vazia = ok). */
export function validateSkillParams(skillKey: string, params: unknown): string[] {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return ['os parâmetros precisam ser um objeto JSON { … }'];
  if (JSON.stringify(params).length > 10_000) return ['os parâmetros passam de 10 KB'];
  const schema = SCHEMAS[skillKey];
  if (!schema) return [];
  const r = schema.safeParse(params);
  return r.success ? [] : r.error.issues.map(message);
}
