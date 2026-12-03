import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { Tag } from '@/components/ui/States';
import { ApiError } from '@/lib/api/client';
import type { ArbChecklistItem, ArbNiche, ArbSiteStatus, ArbTrigger } from '@/types/api';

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
export const TRIGGER_LABEL: Record<ArbTrigger, string> = { quiz: 'Quiz', element_custom: 'Card (Elemento Customizado)', element_custom_user: 'Elemento próprio' };
export const TRIGGER_SHORT: Record<ArbTrigger, string> = { quiz: 'Quiz', element_custom: 'Card', element_custom_user: 'Elemento próprio' };
export const TRIGGER_HELP: Record<ArbTrigger, string> = {
  quiz: 'Perguntas leves antes do conteúdo, depois o anúncio. Alcança quase todo visitante.',
  element_custom: 'Card da Publeno sobre um elemento da página (seletor CSS), com recuo do topo. Aparece para quem chega até ele.',
  element_custom_user: 'O anúncio abre no clique de um botão da LP com a classe swp-run-rewarded. Alcance menor, intenção alta.',
};
export const TRIGGERS: ArbTrigger[] = ['quiz', 'element_custom', 'element_custom_user'];
