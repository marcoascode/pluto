import { Alert, Box, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, Grid, List, ListItemButton, ListItemText, Snackbar, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencySkills, useAgencySkillVersions } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ErrorBox, PageHead, PageSkeleton } from '@/components/ui/States';
import type { ArbSkill, ArbSkillVersion } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.26 · Agência Autônoma → Skills dos agentes (/agencia/skills?skill=<key>).
 * Uma aba por agente. Cada Skill = base padrão + diretrizes da empresa (prevalecem sobre a base) + parâmetros (JSON).
 * Salvar cria uma versão nova com o motivo; o histórico permite comparar e restaurar. Só o SuperAdmin altera.
 * 0.18.33: os Parâmetros (JSON) são conferidos no servidor enquanto se digita (esquema por Skill); com erro, não salva.
 */
const mono = { fontFamily: 'IBM Plex Mono, monospace', fontSize: 12.5, lineHeight: 1.55 } as const;

export default function AgencySkills() {
  const { data, error, refetch } = useAgencySkills();
  const [sp, setSp] = useSearchParams();
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  const key = data.skills.some((s) => s.key === sp.get('skill')) ? sp.get('skill')! : data.skills[0]?.key;
  const skill = data.skills.find((s) => s.key === key);
  return (
    <>
      <PageHead title="Skills dos agentes" sub="Instruções que cada agente da Agência segue. As diretrizes da empresa prevalecem sobre a base padrão; toda alteração gera uma versão nova." />
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={key} onChange={(_, v) => setSp({ skill: v }, { replace: true })} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile>
          {data.skills.map((s) => <Tab key={s.key} value={s.key} label={s.name} />)}
        </Tabs>
      </Card>
      {skill && <SkillEditor key={`${skill.key}-${skill.current.version}`} skill={skill} />}
    </>
  );
}

function SkillEditor({ skill }: { skill: ArbSkill }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin;
  const cur = skill.current;
  const [base, setBase] = useState(cur.base);
  const [guidelines, setGuidelines] = useState(cur.guidelines);
  const [params, setParams] = useState(JSON.stringify(cur.params ?? {}, null, 2));
  const [note, setNote] = useState('');
  const [history, setHistory] = useState(false);
  const [toast, setToast] = useState('');
  const save = useAdminMutation(agencyApi.saveSkill, [qk.agency]);
  const dirty = base !== cur.base || guidelines !== cur.guidelines || params !== JSON.stringify(cur.params ?? {}, null, 2);
  let parsed: Record<string, unknown> | null = null;
  try { const p = JSON.parse(params || '{}'); parsed = p && typeof p === 'object' && !Array.isArray(p) ? p : null; } catch { parsed = null; }
  // 0.18.33: confere os parâmetros no servidor (mesmo esquema que recusa ao salvar), 400 ms depois da última tecla
  const [paramErrors, setParamErrors] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const parsedKey = parsed ? JSON.stringify(parsed) : null;
  useEffect(() => {
    if (!parsedKey) { setParamErrors([]); return; }
    let alive = true;
    setChecking(true);
    const t = setTimeout(() => {
      agencyApi.validateSkillParams({ key: skill.key, params: JSON.parse(parsedKey) })
        .then((r) => { if (alive) setParamErrors(r.errors); })
        .catch(() => { if (alive) setParamErrors([]); })   // sem resposta: o servidor confere de novo ao salvar
        .finally(() => { if (alive) setChecking(false); });
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [parsedKey, skill.key]);
  const canSave = isSuperAdmin && dirty && !!parsed && !paramErrors.length && !checking && base.trim().length > 0 && note.trim().length >= 3 && !save.isPending;

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 1.75 }}>
        <Box>
          <Typography variant="h3">{skill.name}</Typography>
          <Typography variant="caption">{skill.description} · versão {cur.version}{cur.createdBy ? ` por ${cur.createdBy}` : ''}, {relTime(cur.createdAt)}{cur.note ? ` · "${cur.note}"` : ''}</Typography>
        </Box>
        <Button startIcon={<HistoryRoundedIcon />} onClick={() => setHistory(true)}>Histórico ({skill.versionCount})</Button>
      </Stack>
      {ro && <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>Só o SuperAdmin altera as Skills.</Alert>}
      <Grid container spacing={1.75}>
        <Grid size={{ xs: 12, lg: 6 }}><Card sx={{ height: '100%' }}><CardContent>
          <Typography variant="h3" sx={{ mb: 0.5 }}>Diretrizes da empresa</Typography>
          <Typography variant="caption" component="div" sx={{ mb: 1.25 }}>Modelos vencedores, tom, ângulos preferidos ou proibidos, regras por nicho e país. Prevalecem sobre a base.</Typography>
          <TextField multiline minRows={16} fullWidth value={guidelines} disabled={ro} onChange={(e) => setGuidelines(e.target.value)}
            placeholder="Ex.: Usar como referência as campanhas vencedoras de es.zooee.info…" slotProps={{ htmlInput: { style: mono } }} />
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><Card sx={{ height: '100%' }}><CardContent>
          <Typography variant="h3" sx={{ mb: 0.5 }}>Base padrão</Typography>
          <Typography variant="caption" component="div" sx={{ mb: 1.25 }}>Boas práticas de arbitragem e políticas das plataformas (Markdown).</Typography>
          <TextField multiline minRows={16} fullWidth value={base} disabled={ro} onChange={(e) => setBase(e.target.value)} slotProps={{ htmlInput: { style: mono } }} />
        </CardContent></Card></Grid>
        <Grid size={12}><Card><CardContent>
          <Grid container spacing={1.75}>
            <Grid size={{ xs: 12, md: 5 }}>
              <TextField multiline minRows={4} fullWidth label="Parâmetros (JSON)" value={params} disabled={ro} onChange={(e) => setParams(e.target.value)}
                error={!parsed || paramErrors.length > 0}
                helperText={!parsed ? 'JSON inválido: use um objeto, ex.: { "minCreativesLeft": 1 }' : paramErrors.length ? `${paramErrors.length} problema(s) nos parâmetros (lista abaixo)` : checking ? 'Conferindo…' : skill.paramsDoc ? 'Parâmetros conferidos.' : 'Esta Skill aceita qualquer objeto JSON.'}
                slotProps={{ htmlInput: { style: mono } }} />
              {parsed && paramErrors.length > 0 && <Alert severity="error" variant="outlined" sx={{ mt: 1.25 }}>
                <Box component="ul" sx={{ m: 0, pl: 2.25 }}>{paramErrors.map((e) => <li key={e}><Typography variant="caption" sx={{ ...mono, fontSize: 12 }}>{e}</Typography></li>)}</Box>
              </Alert>}
              {skill.paramsDoc && <ParamsDoc docs={skill.paramsDoc} />}
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              <Stack spacing={1.25}>
                <TextField fullWidth label="Motivo da alteração" value={note} disabled={ro} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: Incluídos os ângulos vencedores de novembro" />
                <Stack direction="row" spacing={1}>
                  <Button variant="contained" disabled={!canSave}
                    onClick={() => save.mutate({ key: skill.key, base, guidelines, params: parsed ?? {}, note }, { onSuccess: (r) => setToast(`Versão ${r.version} salva.`), onError: (e) => setToast(errMsg(e, 'Não foi possível salvar.')) })}>
                    {save.isPending ? 'Salvando…' : 'Salvar nova versão'}
                  </Button>
                  <Button disabled={!dirty || ro} onClick={() => { setBase(cur.base); setGuidelines(cur.guidelines); setParams(JSON.stringify(cur.params ?? {}, null, 2)); }}>Descartar alterações</Button>
                </Stack>
              </Stack>
            </Grid>
          </Grid>
        </CardContent></Card></Grid>
      </Grid>
      {history && <HistoryDialog skill={skill} onClose={() => setHistory(false)} onRestored={(v) => { setHistory(false); setToast(`Restaurada como versão ${v}.`); }} />}
      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

function HistoryDialog({ skill, onClose, onRestored }: { skill: ArbSkill; onClose: () => void; onRestored: (v: number) => void }) {
  const { isSuperAdmin } = useAuth();
  const { data, error } = useAgencySkillVersions(skill.key);
  const [sel, setSel] = useState<ArbSkillVersion | null>(null);
  const restore = useAdminMutation(agencyApi.restoreSkill, [qk.agency]);
  const shown = sel ?? data?.versions[0] ?? null;
  return (
    <Dialog open onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>Histórico — {skill.name}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{errMsg(error, 'Não foi possível carregar o histórico.')}</Alert>}
        <Grid container spacing={1.75}>
          <Grid size={{ xs: 12, md: 4 }}>
            <List dense disablePadding>{data?.versions.map((v) => (
              <ListItemButton key={v.version} selected={shown?.version === v.version} onClick={() => setSel(v)}>
                <ListItemText primary={`Versão ${v.version}${v.version === skill.current.version ? ' (atual)' : ''}`} secondary={`${v.createdBy ?? 'Sistema'} · ${relTime(v.createdAt)}${v.note ? ` · ${v.note}` : ''}`} />
              </ListItemButton>
            ))}</List>
          </Grid>
          <Grid size={{ xs: 12, md: 8 }}>
            {shown && <Stack spacing={1.5}>
              <Box><Typography variant="caption">Diretrizes da empresa</Typography>
                <Box component="pre" sx={{ ...mono, whiteSpace: 'pre-wrap', m: 0, p: 1.25, bgcolor: 'action.hover', borderRadius: 1.5, maxHeight: 220, overflow: 'auto' }}>{shown.guidelines || '(vazio)'}</Box></Box>
              <Box><Typography variant="caption">Base padrão</Typography>
                <Box component="pre" sx={{ ...mono, whiteSpace: 'pre-wrap', m: 0, p: 1.25, bgcolor: 'action.hover', borderRadius: 1.5, maxHeight: 320, overflow: 'auto' }}>{shown.base}</Box></Box>
              <Box><Typography variant="caption">Parâmetros</Typography>
                <Box component="pre" sx={{ ...mono, m: 0, p: 1.25, bgcolor: 'action.hover', borderRadius: 1.5 }}>{JSON.stringify(shown.params ?? {}, null, 2)}</Box></Box>
            </Stack>}
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        {restore.error && <Typography variant="caption" color="error" sx={{ mr: 'auto' }}>{errMsg(restore.error, 'Não foi possível restaurar.')}</Typography>}
        <Button onClick={onClose}>Fechar</Button>
        {isSuperAdmin && shown && shown.version !== skill.current.version && (
          <Button variant="contained" disabled={restore.isPending} onClick={() => restore.mutate({ key: skill.key, version: shown.version }, { onSuccess: (r) => onRestored(r.version) })}>Restaurar versão {shown.version}</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** 0.18.33: parâmetros aceitos pela Skill (o servidor recusa os outros). */
function ParamsDoc({ docs }: { docs: NonNullable<ArbSkill['paramsDoc']> }) {
  const [open, setOpen] = useState(false);
  return (
    <Box sx={{ mt: 1 }}>
      <Button size="small" onClick={() => setOpen((v) => !v)}>{open ? 'Ocultar' : 'Ver'} parâmetros aceitos ({docs.length})</Button>
      {open && <Box sx={{ mt: 0.75, maxHeight: 320, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        {docs.map((d) => (
          <Box key={d.key} sx={{ px: 1.25, py: 0.75, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
            <Typography variant="caption" component="div" sx={{ ...mono, fontSize: 12, fontWeight: 600 }}>{d.key}<Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}> · {d.type}</Box></Typography>
            <Typography variant="caption" component="div">{d.description} Opcional.</Typography>
          </Box>
        ))}
      </Box>}
    </Box>
  );
}
