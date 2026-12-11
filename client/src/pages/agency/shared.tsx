import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { Tag } from '@/components/ui/States';
import { ApiError } from '@/lib/api/client';
import type { ArbCardTheme, ArbChecklistItem, ArbNiche, ArbSiteStatus, ArbTrigger } from '@/types/api';

/** 0.18.26 · Agência Autônoma — rótulos e pequenos componentes compartilhados pelas telas /agencia. */
export const NICHE_LABEL: Record<ArbNiche, string> = { jobs: 'Vagas de emprego', courses: 'Cursos', games: 'Games', other: 'Outro' };
export const LANG_LABEL: Record<string, string> = { en: 'Inglês', es: 'Espanhol', pt: 'Português' };
export const STATUS_LABEL: Record<ArbSiteStatus, string> = { setup: 'Em configuração', active: 'Em operação', paused: 'Pausado' };
export const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function StatusTag({ status }: { status: ArbSiteStatus }) {
  return <Tag tone={status === 'active' ? 'pos' : status === 'paused' ? 'warn' : 'na'}>{STATUS_LABEL[status]}</Tag>;
}

export function ItemIcon({ status }: { status: ArbChecklistItem['status'] }) {
  if (status === 'ok') return <CheckCircleRoundedIcon fontSize="small" color="success" aria-label="ok" />;
  if (status === 'error') return <ErrorRoundedIcon fontSize="small" color="error" aria-label="erro" />;
  return <RadioButtonUncheckedRoundedIcon fontSize="small" sx={{ color: 'text.disabled' }} aria-label="pendente" />;
}

export const progress = (items: ArbChecklistItem[]) => ({ done: items.filter((i) => i.status === 'ok').length, total: items.length, errors: items.filter((i) => i.status === 'error').length });

/* 0.18.36 · gatilhos do rewarded (nomes do painel da Publeno) */
/* 0.18.90 · nomes da tela nova da Publeno: "Card da Publeno" e "Botão do meu site" */
export const TRIGGER_LABEL: Record<ArbTrigger, string> = { quiz: 'Quiz', element_custom: 'Card da Publeno', element_custom_user: 'Botão do meu site' };
export const TRIGGER_SHORT: Record<ArbTrigger, string> = { quiz: 'Quiz', element_custom: 'Card', element_custom_user: 'Botão do site' };
export const TRIGGER_HELP: Record<ArbTrigger, string> = {
  quiz: 'Perguntas leves antes do conteúdo, depois o anúncio. Alcança quase todo visitante.',
  element_custom: 'Card da Publeno (21 modelos) sobre um elemento da página (seletor CSS), com recuo do topo. Aparece para quem chega até ele.',
  element_custom_user: 'O anúncio abre no clique de um botão da LP com a classe swp-run-rewarded. Alcance menor, intenção alta.',
};

/* 0.18.90 · modelos do Card da Publeno, na ordem da tela da Publeno, e os campos próprios de cada um */
export type ThemeField = 'kicker' | 'highlight_word' | 'chat_messages' | 'step_labels' | 'question_options' | 'color_backdrop';
export const CARD_THEMES: { value: ArbCardTheme; label: string; fields: ThemeField[]; risky?: boolean }[] = [
  { value: '', label: 'Card de sempre', fields: [] }, { value: 'stories', label: 'Stories', fields: ['kicker', 'highlight_word'] },
  { value: 'editorial', label: 'Editorial', fields: ['kicker'] }, { value: 'preview', label: 'Prévia do artigo', fields: [] },
  { value: 'lock', label: 'Cadeado', fields: [] }, { value: 'chat', label: 'Conversa', fields: ['chat_messages'] },
  { value: 'ticket', label: 'Passe de leitura', fields: ['kicker', 'color_backdrop'], risky: true }, { value: 'steps', label: 'Passo a passo', fields: ['step_labels'] },
  { value: 'question', label: 'Pergunta rápida', fields: ['kicker', 'question_options'] }, { value: 'gift', label: 'Presente', fields: [], risky: true },
  { value: 'sheet', label: 'Folha de baixo', fields: [] }, { value: 'toc', label: 'Sumário', fields: ['kicker'] },
  { value: 'reveal', label: 'Revelação da imagem', fields: [] }, { value: 'retro', label: 'Retrô', fields: [], risky: true },
  { value: 'flip', label: 'Carta que vira', fields: ['kicker'] }, { value: 'brutal', label: 'Brutalista', fields: [], risky: true },
  { value: 'envelope', label: 'Envelope', fields: ['kicker'] }, { value: 'battery', label: 'Bateria', fields: [], risky: true },
  { value: 'vinyl', label: 'Toca-discos', fields: ['kicker'] }, { value: 'glass', label: 'Vidro fosco', fields: [] }, { value: 'minimal', label: 'Mínimo', fields: [] },
];
export const VIDEO_DURATIONS = ['0', ...Array.from({ length: 24 }, (_, i) => String((i + 1) * 5))];
export const videoLabel = (v: string) => (v === '0' ? 'Sem limite' : `${v} segundos`);
export const TRIGGERS: ArbTrigger[] = ['quiz', 'element_custom', 'element_custom_user'];
