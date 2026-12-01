import { Alert, Autocomplete, Box, Button, Card, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyOptions, useAgencySites } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { ErrorBox, PageHead, PageSkeleton } from '@/components/ui/States';
import { errMsg, NICHE_LABEL, progress, StatusTag } from './shared';

/**
 * 0.18.26 · Agência Autônoma → Sites da Agência (/agencia/sites).
 * Cada site operado pela Agência tem um cadastro completo e um checklist da Fase 0 (o que a empresa providencia).
 */
export default function AgencySites() {
  const { data, error, refetch } = useAgencySites();
  const { isSuperAdmin } = useAuth();
  const [adding, setAdding] = useState(false);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  return (
    <>
      <PageHead title="Sites da Agência" sub="Cadastro e checklist de cada site operado pela Agência Autônoma de Arbitragem (Meta Ads → WordPress → GAM)."
        right={isSuperAdmin ? <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setAdding(true)}>Adicionar site</Button> : undefined} />
      {!isSuperAdmin && <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>Só o SuperAdmin cadastra sites e credenciais. Você pode acompanhar o andamento.</Alert>}
      {data.sites.length === 0 ? (
        <Card sx={{ p: 4, textAlign: 'center' }}>
          <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Nenhum site na Agência ainda</Typography>
          <Typography variant="body2" color="text.secondary">Comece pelo site piloto do nicho vagas de emprego. O checklist mostra o que falta para ele entrar em operação.</Typography>
        </Card>
      ) : (
        <TableContainer component={Card}><Table>
          <TableHead><TableRow>{['Site', 'Nicho', 'Idiomas / países', 'Rede GAM', 'Checklist', 'Início', 'Situação'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>{data.sites.map((s) => {
            const p = progress(s.checklist);
            return (
              <TableRow key={s.id} hover>
                <TableCell><Box component={RouterLink} to={`/agencia/sites/${s.id}`} sx={{ fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}>{s.hostname}</Box></TableCell>
                <TableCell>{NICHE_LABEL[s.niche]}</TableCell>
                <TableCell>{s.languages.join(', ').toUpperCase()} · {s.targetGeos.join(', ')}</TableCell>
                <TableCell>{s.gamAccountName ?? '—'}</TableCell>
                <TableCell sx={{ minWidth: 170 }}>
                  <Typography variant="caption" component="div">{p.done} de {p.total} itens{p.errors ? ` · ${p.errors} com erro` : ''}</Typography>
                  <LinearProgress variant="determinate" value={(p.done / p.total) * 100} color={p.errors ? 'error' : p.done === p.total ? 'success' : 'primary'} sx={{ mt: 0.5, borderRadius: 1 }} />
                </TableCell>
                <TableCell>{s.operationStartDate ? s.operationStartDate.split('-').reverse().join('/') : '—'}</TableCell>
                <TableCell><StatusTag status={s.status} /></TableCell>
              </TableRow>
            );
          })}</TableBody>
        </Table></TableContainer>
      )}
      {adding && <AddSiteDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function AddSiteDialog({ onClose }: { onClose: () => void }) {
  const { data } = useAgencyOptions();
  const navigate = useNavigate();
  const [domainId, setDomainId] = useState<string | null>(null);
  const create = useAdminMutation(agencyApi.createSite, [qk.agency]);
  const options = (data?.domains ?? []).filter((d) => !d.inAgency);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Adicionar site à Agência</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Escolha um domínio já cadastrado no Pluto. O restante do cadastro (WordPress, Meta, Google Ads, IA e operação) é preenchido na próxima tela.</Typography>
        <Autocomplete options={options} loading={!data} getOptionLabel={(o) => o.hostname} value={options.find((o) => o.id === domainId) ?? null}
          onChange={(_, v) => setDomainId(v?.id ?? null)} renderInput={(p) => <TextField {...p} label="Site" autoFocus />} />
        {create.error && <Alert severity="error" sx={{ mt: 2 }}>{errMsg(create.error, 'Não foi possível adicionar o site.')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={!domainId || create.isPending}
          onClick={() => create.mutate({ domainId: domainId! }, { onSuccess: (s) => navigate(`/agencia/sites/${s.id}`) })}>Adicionar</Button>
      </DialogActions>
    </Dialog>
  );
}
