import { Alert, Box, Button, Card, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyNewSites } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import type { ArbNewSiteStatus } from '@/types/api';
import { errMsg } from './shared';

/** 0.18.96 · Agência Autônoma → Site do zero (/agencia/site-do-zero): projetos do modelo de site novo, de um nicho só. */
export const NEW_SITE_STATUS: Record<ArbNewSiteStatus, { label: string; tone: 'pos' | 'warn' | 'na' | 'accent' }> = {
  draft: { label: 'Decisões em aberto', tone: 'na' },
  niche_research: { label: 'Escolhendo o nicho', tone: 'accent' },
  niche_report: { label: 'Relatório de nichos pronto', tone: 'warn' },
  niche_chosen: { label: 'Nicho escolhido', tone: 'pos' },
};

export default function AgencyNewSites() {
  const { data, error, refetch } = useAgencyNewSites();
  const { isSuperAdmin } = useAuth();
  const [adding, setAdding] = useState(false);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  const cname = (c: string) => data.options.countries.find((x) => x.code === c)?.name ?? c;
  return (
    <>
      <PageHead title="Site do zero" sub="Projetos de site novo, de um nicho só: o Pluto escolhe o nicho a partir do país, valida com um teste pago e só então monta o site e as campanhas."
        right={isSuperAdmin ? <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setAdding(true)}>Novo projeto</Button> : undefined} />
      {!isSuperAdmin && <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>Só o SuperAdmin cria projetos e responde às decisões. Você pode acompanhar o andamento.</Alert>}
      {data.projects.length === 0 ? (
        <Card sx={{ p: 4, textAlign: 'center' }}>
          <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Nenhum projeto ainda</Typography>
          <Typography variant="body2" color="text.secondary">Crie um projeto e preencha as decisões: países e idiomas, domínios, verbas, limites de blocos e critérios de sucesso.</Typography>
        </Card>
      ) : (
        <TableContainer component={Card}><Table>
          <TableHead><TableRow>{['Projeto', 'Países', 'Domínio do piloto', 'Nicho', 'Situação', 'Criado por'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>{data.projects.map((p) => (
            <TableRow key={p.id} hover>
              <TableCell><Box component={RouterLink} to={`/agencia/site-do-zero/${p.id}`} sx={{ fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}>{p.name}</Box></TableCell>
              <TableCell>{p.countries.map(cname).join(', ') || '—'}{p.languages.length ? ` · ${p.languages.join(', ').toUpperCase()}` : ''}</TableCell>
              <TableCell>{p.pilotDomain ?? '—'}</TableCell>
              <TableCell>{p.chosenNiche ?? (p.status === 'niche_report' ? `${p.candidates} candidatos` : '—')}</TableCell>
              <TableCell><Tag tone={NEW_SITE_STATUS[p.status].tone}>{NEW_SITE_STATUS[p.status].label}</Tag>
                {p.status === 'draft' && p.missing.length > 0 && <Typography variant="caption" color="text.secondary" component="div">Faltam {p.missing.length} itens</Typography>}</TableCell>
              <TableCell>{p.createdByName ?? '—'}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></TableContainer>
      )}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const create = useAdminMutation(agencyApi.createNewSite, [qk.agencyNewSites]);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Novo projeto de site do zero</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>O projeto começa com os valores sugeridos no plano. Na próxima tela você responde às decisões e roda a escolha do nicho.</Typography>
        <TextField label="Nome do projeto" fullWidth autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Piloto EUA" />
        {create.error && <Alert severity="error" sx={{ mt: 2 }}>{errMsg(create.error, 'Não foi possível criar o projeto.')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={!name.trim() || create.isPending}
          onClick={() => create.mutate({ name: name.trim() }, { onSuccess: (p) => navigate(`/agencia/site-do-zero/${p.id}`) })}>Criar</Button>
      </DialogActions>
    </Dialog>
  );
}
