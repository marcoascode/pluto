import { Alert, Box, Button, Card, CardContent, Chip, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAdminMutation, useAgencyNotifications } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { relTime } from '@/lib/format';
import { ErrorBox, PageHead, PageSkeleton } from '@/components/ui/States';
import type { ArbNotification } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.44 · Agência Autônoma → Central de avisos (/agencia/avisos).
 * O que pede atenção: anúncios aguardando revisão, reprovações, conta restrita, teto de gasto, sinais do GAM, campanhas
 * criadas ou encerradas pelos agentes. O contador do menu mostra os não lidos (vermelho quando há aviso crítico).
 */
const SEV: Record<ArbNotification['severity'], { label: string; color: 'default' | 'warning' | 'error' }> = {
  info: { label: 'info', color: 'default' }, warn: { label: 'atenção', color: 'warning' }, critical: { label: 'crítico', color: 'error' },
};
const SOURCE: Record<string, string> = { 'risk-guardian': 'Guardião de risco', 'media-buyer': 'Gestor de mídia', optimizer: 'Otimizador', orchestrator: 'Orquestrador', content: 'Cadeia de conteúdo' };

export default function AgencyNotifications() {
  const [unreadOnly, setUnreadOnly] = useState(true);
  const { data, error, refetch, isLoading } = useAgencyNotifications(unreadOnly);
  const [msg, setMsg] = useState('');
  const read = useAdminMutation(agencyApi.readNotifications, [['agency', 'notifications']]);
  const mark = (b: { ids: string[] } | { all: true }) => read.mutate(b, { onError: (e) => setMsg(errMsg(e, 'Não foi possível marcar como lido.')) });

  return (
    <>
      <PageHead title="Central de avisos" sub="O que os agentes da Agência precisam que uma pessoa veja ou decida."
        right={<>
          <FormControlLabel control={<Switch checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />} label="Só não lidos" />
          <Button variant="outlined" disabled={!data?.unread || read.isPending} onClick={() => mark({ all: true })}>Marcar todos como lidos</Button>
        </>} />
      {msg && <Alert severity="error" onClose={() => setMsg('')} sx={{ mb: 2 }}>{msg}</Alert>}
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : isLoading || !data ? <PageSkeleton /> : (
        <Card><CardContent>
          {!data.items.length ? <Typography variant="body2">{unreadOnly ? 'Nenhum aviso não lido.' : 'Nenhum aviso ainda.'}</Typography> : (
            <Stack spacing={1.25}>{data.items.map((n) => (
              <Box key={n.id} sx={{ borderLeft: 3, borderColor: n.severity === 'critical' ? 'error.main' : n.severity === 'warn' ? 'warning.main' : 'divider', pl: 1.5, opacity: n.readAt ? 0.65 : 1 }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Chip size="small" variant="outlined" label={SEV[n.severity].label} color={SEV[n.severity].color} />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{n.title}</Typography>
                </Stack>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere', mt: 0.25 }}>{n.message}</Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="caption" color="text.secondary">
                    {relTime(n.createdAt)} · {SOURCE[n.source] ?? n.source}{n.hostname ? ` · ${n.hostname}` : ''}{n.readAt ? ` · lido${n.readByName ? ` por ${n.readByName}` : ''}` : ''}
                  </Typography>
                  {n.link && <Button size="small" component={RouterLink} to={n.link}>Abrir</Button>}
                  {!n.readAt && <Button size="small" color="inherit" disabled={read.isPending} onClick={() => mark({ ids: [n.id] })}>Marcar como lido</Button>}
                </Stack>
              </Box>
            ))}</Stack>
          )}
        </CardContent></Card>
      )}
    </>
  );
}
