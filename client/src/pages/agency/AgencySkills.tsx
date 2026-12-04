import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Grid, List, ListItemButton, ListItemText, Snackbar, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { useEffect, useState, type KeyboardEvent } from 'react';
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
 * 0.18.62: botão Salvar em cada quadro (diretrizes, base, parâmetros), motivo opcional e rascunho que não se perde ao trocar de aba
 * nem ao salvar outro quadro; aviso ao sair da página com alteração não salva.
 */
type Field = 'base' | 'guidelines' | 'params';
type Draft = Partial<Record<Field, string>>;
const FIELD_LABEL: Record<Field, string> = { guidelines: 'Diretrizes da empresa', base: 'Base padrão', params: 'Parâmetros' };
const pretty = (v: unknown) => JSON.stringify(v ?? {}, null, 2);
const mono = { fontFamily: 'IBM Plex Mono, monospace', fontSize: 12.5, lineHeight: 1.55 } as const;

export default function AgencySkills() {
  const { data, error, refetch } = useAgencySkills();
  const [sp, setSp] = useSearchParams();
  // rascunho por Skill, guardado aqui (fora do editor): trocar de aba ou salvar um quadro não apaga o que foi digitado nos outros
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const pending = Object.values(drafts).some((d) => Object.keys(d).length > 0);
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  const key = data.skills.some((s) => s.key === sp.get('skill')) ? sp.get('skill')! : data.skills[0]?.key;
  const skill = data.skills.find((s) => s.key === key);
  return (
    <>
      <PageHead title="Skills dos agentes" sub="Instruções que cada agente da Agência segue. As diretrizes da empresa prevalecem sobre a base padrão; toda alteração gera uma versão nova." />
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={key} onChange={(_, v) => setSp({ skill: v }, { replace: true })} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile>
          {data.skills.map((s) => <Tab key={s.key} value={s.key} label={drafts[s.key] && Object.keys(drafts[s.key]).length ? `${s.name} •` : s.name} />)}
        </Tabs>
      </Card>
      {skill && <SkillEditor key={`${skill.key}-${skill.current.version}`} skill={skill} draft={drafts[skill.key] ?? {}}
        setDraft={(f, v) => setDrafts((all) => { const d = { ...(all[skill.key] ?? {}) }; if (v === undefined) delete d[f]; else d[f] = v; return { ...all, [skill.key]: d }; })} />}
    </>
  );
}

function SkillEditor({ skill, draft, setDraft }: { skill: ArbSkill; draft: Draft; setDraft: (f: Field, v: string | undefined) => void }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin;
  const cur = skill.current;
  const saved: Record<Field, string> = { base: cur.base, guidelines: cur.guidelines, params: pretty(cur.params) };
  const base = draft.base ?? saved.base, guidelines = draft.guidelines ?? saved.guidelines, params = draft.params ?? saved.params;
  // voltar ao texto salvo limpa o rascunho daquele quadro
  const edit = (f: Field) => (v: string) => setDraft(f, v === saved[f] ? undefined : v);
  const changed = (f: Field) => draft[f] !== undefined && draft[f] !== saved[f];
  const [note, setNote] = useState('');
  const [history, setHistory] = useState(false);
  const [toast, setToast] = useState('');
  const save = useAdminMutation(agencyApi.saveSkill, [qk.agency]);
  const dirtyFields = (['guidelines', 'base', 'params'] as Field[]).filter(changed);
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
  const paramsOk = !!parsed && !paramErrors.length && !checking;

  /** Por que não dá para salvar estes quadros agora (null = pode salvar). */
  const blocker = (fields: Field[]): string | null => {
    if (ro) return 'Só o SuperAdmin altera as Skills.';
    if (!fields.length) return 'Nada alterado.';
    if (fields.includes('base') && !base.trim()) return 'A base padrão não pode ficar vazia.';
    if (fields.includes('params') && !parsed) return 'Corrija o JSON dos parâmetros.';
    if (fields.includes('params') && checking) return 'Conferindo os parâmetros…';
    if (fields.includes('params') && paramErrors.length) return 'Corrija os parâmetros (lista abaixo do campo).';
    return null;
  };
  /** Salva só os quadros pedidos; os outros vão como estão salvos (o rascunho deles continua na tela). */
  const run = (fields: Field[]) => {
    if (blocker(fields) || save.isPending) return;
    const auto = `Editado na tela de Skills: ${fields.map((f) => FIELD_LABEL[f]).join(', ')}`;
    save.mutate({
      key: skill.key,
      base: fields.includes('base') ? base : cur.base,
      guidelines: fields.includes('guidelines') ? guidelines : cur.guidelines,
      params: fields.includes('params') ? parsed ?? {} : (cur.params ?? {}),
      note: note.trim().length >= 3 ? note.trim() : auto,
    }, {
      onSuccess: (r) => { fields.forEach((f) => setDraft(f, undefined)); setToast(`${fields.map((f) => FIELD_LABEL[f]).join(', ')}: salvo como versão ${r.version}. Os agentes já usam a versão nova.`); },
      onError: (e) => setToast(errMsg(e, 'Não foi possível salvar.')),
    });
  };
  const SaveBar = ({ f }: { f: Field }) => {
    const why = blocker([f]);
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 1.25, flexWrap: 'wrap' }} useFlexGap>
        <Button variant="contained" size="small" startIcon={<SaveRoundedIcon />} disabled={!!why || save.isPending} onClick={() => run([f])}>
          {save.isPending ? 'Salvando…' : `Salvar ${FIELD_LABEL[f].toLowerCase()}`}
        </Button>
        {changed(f) && <Button size="small" disabled={save.isPending} onClick={() => setDraft(f, undefined)}>Descartar</Button>}
        {changed(f) && !why && <Typography variant="caption" sx={{ color: 'warning.main' }}>Alteração não salva</Typography>}
        {changed(f) && why && <Typography variant="caption" sx={{ color: 'error.main' }}>{why}</Typography>}
      </Stack>
    );
  };
  const head = (f: Field, sub: string) => (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}><Typography variant="h3">{FIELD_LABEL[f]}</Typography>{changed(f) && <Chip size="small" color="warning" variant="outlined" label="não salvo" />}</Stack>
      <Typography variant="caption" component="div" sx={{ mb: 1.25 }}>{sub}</Typography>
    </>
  );
  const keySave = (f: Field) => (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); run([f]); } };
  const allWhy = blocker(dirtyFields);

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
          {head('guidelines', 'Modelos vencedores, tom, ângulos preferidos ou proibidos, regras por nicho e país. Prevalecem sobre a base.')}
          <TextField multiline minRows={16} fullWidth value={guidelines} disabled={ro} onChange={(e) => edit('guidelines')(e.target.value)} onKeyDown={keySave('guidelines')}
            placeholder="Ex.: Usar como referência as campanhas vencedoras de es.zooee.info…" slotProps={{ htmlInput: { style: mono } }} />
          {!ro && <SaveBar f="guidelines" />}
        </CardContent></Card></Grid>
        <Grid size={{ xs: 12, lg: 6 }}><Card sx={{ height: '100%' }}><CardContent>
          {head('base', 'Boas práticas de arbitragem e políticas das plataformas (Markdown).')}
          <TextField multiline minRows={16} fullWidth value={base} disabled={ro} onChange={(e) => edit('base')(e.target.value)} onKeyDown={keySave('base')} slotProps={{ htmlInput: { style: mono } }} />
          {!ro && <SaveBar f="base" />}
        </CardContent></Card></Grid>
        <Grid size={12}><Card><CardContent>
          <Grid container spacing={1.75}>
            <Grid size={{ xs: 12, md: 5 }}>
              <TextField multiline minRows={4} fullWidth label="Parâmetros (JSON)" value={params} disabled={ro} onChange={(e) => edit('params')(e.target.value)} onKeyDown={keySave('params')}
                error={!parsed || paramErrors.length > 0}
                helperText={!parsed ? 'JSON inválido: use um objeto, ex.: { "minCreativesLeft": 1 }' : paramErrors.length ? `${paramErrors.length} problema(s) nos parâmetros (lista abaixo)` : checking ? 'Conferindo…' : skill.paramsDoc ? 'Parâmetros conferidos.' : 'Esta Skill aceita qualquer objeto JSON.'}
                slotProps={{ htmlInput: { style: mono } }} />
              {parsed && paramErrors.length > 0 && <Alert severity="error" variant="outlined" sx={{ mt: 1.25 }}>
                <Box component="ul" sx={{ m: 0, pl: 2.25 }}>{paramErrors.map((e) => <li key={e}><Typography variant="caption" sx={{ ...mono, fontSize: 12 }}>{e}</Typography></li>)}</Box>
              </Alert>}
              {!ro && <SaveBar f="params" />}
              {skill.paramsDoc && <ParamsDoc docs={skill.paramsDoc} />}
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              <Stack spacing={1.25}>
                <TextField fullWidth label="Motivo da alteração (opcional)" value={note} disabled={ro} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: Incluídos os ângulos vencedores de novembro"
                  helperText="Aparece no histórico. Em branco, o Pluto anota o que foi alterado." />
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                  <Button variant="contained" startIcon={<SaveRoundedIcon />} disabled={ro || !!allWhy || save.isPending} onClick={() => run(dirtyFields)}>
                    {save.isPending ? 'Salvando…' : dirtyFields.length > 1 ? `Salvar tudo (${dirtyFields.length} quadros)` : 'Salvar nova versão'}
                  </Button>
                  <Button disabled={!dirtyFields.length || ro || save.isPending} onClick={() => dirtyFields.forEach((f) => setDraft(f, undefined))}>Descartar alterações</Button>
                  {!ro && dirtyFields.length > 0 && allWhy && <Typography variant="caption" sx={{ color: 'error.main' }}>{allWhy}</Typography>}
                </Stack>
                {!ro && <Typography variant="caption">Cada quadro tem o próprio botão Salvar (ou Ctrl+S dentro dele). Toda gravação cria uma versão nova; o histórico guarda as anteriores.</Typography>}
              </Stack>
            </Grid>
          </Grid>
        </CardContent></Card></Grid>
      </Grid>
      {history && <HistoryDialog skill={skill} onClose={() => setHistory(false)} onRestored={(v) => { setHistory(false); setToast(`Restaurada como versão ${v}.`); }} />}
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast('')} message={toast} />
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
