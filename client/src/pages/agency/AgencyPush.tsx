import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, CardHeader, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Grid, IconButton, MenuItem, Snackbar, Stack, Switch, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyPush } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, PageSkeleton } from '@/components/ui/States';
import type { ArbOptinConfig, ArbOptinReach, ArbPushAsset, ArbPushKind, ArbPushStatus, ArbWelcomeConfig, ArbWelcomeStep } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.86 · Agência → site → aba "Web push": Fluxo de boas-vindas e Opt-in personalizado do web push da Publeno.
 * A API da Publeno não cria esses dois recursos, então o fluxo é o manual do rewarded: rascunho (em branco ou pela IA) →
 * roteiro "Copiar para a Publeno" na ordem dos campos do painel (Publeno → Web push) → o SuperAdmin confirma "Publicado".
 * Pushes avulsos continuam em Integrações → Publeno → Web push (esses vão pela API).
 */
const KIND: Record<ArbPushKind, { title: string; sub: string }> = {
  welcome: { title: 'Fluxos de Boas-vindas', sub: 'Sequência de pushes depois da inscrição, com esperas entre as mensagens. Os links levam as UTMs do push: a receita entra como Retenção · Push.' },
  optin: { title: 'Opt-in personalizado', sub: 'O convite mostrado antes da permissão do navegador. Várias variantes do mesmo domínio entram no teste da Publeno pelo "Peso no teste".' },
};
const STATUS: Record<ArbPushStatus, { label: string; color: 'default' | 'success' | 'warning' }> = {
  draft: { label: 'Rascunho', color: 'warning' }, published: { label: 'Publicado na Publeno', color: 'success' }, archived: { label: 'Arquivado', color: 'default' },
};
const REACH: ArbOptinReach[] = ['Em todas as páginas', 'Somente nestas', 'Em tudo menos nestas'];
const UNITS = [['min', 1], ['h', 60], ['d', 1440]] as const;
const fmtDelay = (m: number) => (m % 1440 === 0 ? `${m / 1440} d` : m % 60 === 0 ? `${m / 60} h` : `${m} min`);

export function AgencyPushTab({ siteId, hostname }: { siteId: string; hostname: string }) {
  const { isSuperAdmin } = useAuth();
  const { data, error, refetch } = useAgencyPush(siteId);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  const current = data.assets.find((a) => a.id === open) ?? null;
  return (
    <Stack spacing={1.75}>
      <Alert severity="info" variant="outlined">
        A API da Publeno só envia pushes avulsos (Integrações → Publeno → Web push). O <b>Fluxo de boas-vindas</b> e o <b>Opt-in personalizado</b> são configurados
        à mão no painel da Publeno → <b>Web push</b>: gere o rascunho aqui, copie campo a campo pela aba <b>Copiar para a Publeno</b> e marque <b>Publicado</b>.
      </Alert>
      <ExclusionsCard key={data.linkExclusions.join(',')} siteId={siteId} value={data.linkExclusions} canEdit={isSuperAdmin} onMsg={setMsg} />
      {(['welcome', 'optin'] as const).map((k) => (
        <KindCard key={k} kind={k} siteId={siteId} assets={data.assets.filter((a) => a.kind === k)} canEdit={isSuperAdmin} onOpen={setOpen} onMsg={setMsg} />
      ))}
      {current && <AssetDialog key={current.id + current.updatedAt} asset={current} siteId={siteId} hostname={hostname} canEdit={isSuperAdmin} onClose={() => setOpen(null)} onMsg={setMsg} />}
      <Snackbar open={!!msg} autoHideDuration={4000} onClose={() => setMsg('')} message={msg} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </Stack>
  );
}

/** 0.18.87 · categorias (slug do WordPress, com as subcategorias) e trechos de caminho que os links do push não usam. */
function ExclusionsCard({ siteId, value, canEdit, onMsg }: { siteId: string; value: string[]; canEdit: boolean; onMsg: (m: string) => void }) {
  const [v, setV] = useState(value.join(', '));
  const save = useAdminMutation((list: string[]) => agencyApi.savePushSettings({ siteId, linkExclusions: list }), [qk.agencyPush(siteId)]);
  const list = v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const dirty = list.join(',') !== value.join(',');
  return (
    <Card>
      <CardHeader title="Links que o push não usa" subheader="Slugs de categorias do WordPress (valem também para as subcategorias) ou trechos do caminho. Ex.: united-states para não mandar push para vagas que expiram. Vale para a IA e para os avisos." />
      <CardContent sx={{ pt: 0 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField fullWidth size="small" label="Categorias / caminhos (separe por vírgula)" placeholder="united-states" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value)} />
          {canEdit && <Button variant="contained" disabled={!dirty || save.isPending}
            onClick={() => save.mutate(list, { onSuccess: () => onMsg('Lista salva.'), onError: (e) => onMsg(errMsg(e, 'Não foi possível salvar.')) })}>Salvar</Button>}
        </Stack>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.75 }}>
          Com o WordPress do site cadastrado (Configuração do site), a IA só recebe páginas e posts publicados fora dessas categorias. Sem ele, só links com o trecho no caminho são bloqueados.
        </Typography>
      </CardContent>
    </Card>
  );
}

function KindCard({ kind, siteId, assets, canEdit, onOpen, onMsg }: { kind: ArbPushKind; siteId: string; assets: ArbPushAsset[]; canEdit: boolean; onOpen: (id: string) => void; onMsg: (m: string) => void }) {
  const [gen, setGen] = useState(false);
  const create = useAdminMutation(() => agencyApi.createPushAsset({ siteId, kind }), [qk.agencyPush(siteId)]);
  return (
    <Card>
      <CardHeader title={KIND[kind].title} subheader={KIND[kind].sub}
        action={canEdit && <Stack direction="row" spacing={1}>
          <Button size="small" startIcon={<AddRoundedIcon />} disabled={create.isPending}
            onClick={() => create.mutate(undefined, { onSuccess: (a) => onOpen(a.id), onError: (e) => onMsg(errMsg(e, 'Não foi possível criar.')) })}>Em branco</Button>
          <Button size="small" variant="contained" startIcon={<AutoAwesomeRoundedIcon />} onClick={() => setGen(true)}>Gerar com IA</Button>
        </Stack>} />
      <CardContent sx={{ pt: 0 }}>
        {!assets.length && <Typography variant="body2" color="text.secondary">Nada criado ainda.</Typography>}
        <Stack spacing={1}>
          {assets.map((a) => (
            <Box key={a.id} onClick={() => onOpen(a.id)} sx={{ p: 1.25, borderRadius: 1.5, border: 1, borderColor: 'divider', cursor: 'pointer', opacity: a.status === 'archived' ? 0.6 : 1, '&:hover': { bgcolor: 'action.hover' } }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle2" sx={{ flex: 1, minWidth: 160 }}>{a.name}</Typography>
                {a.source === 'ai' && <Chip size="small" variant="outlined" label="IA" />}
                {a.warnings.length > 0 && a.status !== 'archived' && <Chip size="small" color="warning" variant="outlined" label={`${a.warnings.length} aviso(s)`} />}
                <Chip size="small" color={STATUS[a.status].color} label={STATUS[a.status].label} />
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {summary(a)} · {a.status === 'published' && a.publishedAt ? `publicado ${relTime(a.publishedAt)}${a.publishedBy ? ` por ${a.publishedBy}` : ''}` : `alterado ${relTime(a.updatedAt)}`}
              </Typography>
            </Box>
          ))}
        </Stack>
      </CardContent>
      {gen && <GenerateDialog kind={kind} siteId={siteId} onClose={() => setGen(false)} onDone={(a) => { setGen(false); onOpen(a.id); onMsg('Rascunho gerado.'); }} onMsg={onMsg} />}
    </Card>
  );
}

function summary(a: ArbPushAsset) {
  if (a.kind === 'welcome') {
    const s = (a.config as ArbWelcomeConfig).steps;
    const total = s.reduce((t, x) => t + (x.type === 'delay' ? x.minutes : 0), 0);
    return `${s.filter((x) => x.type === 'message').length} mensagem(ns) em ${fmtDelay(total || 1)}`;
  }
  const o = a.config as ArbOptinConfig;
  return `“${o.title || 'sem título'}” · ${o.position} · ${o.delay_seconds}s`;
}

function GenerateDialog({ kind, siteId, onClose, onDone, onMsg }: { kind: ArbPushKind; siteId: string; onClose: () => void; onDone: (a: ArbPushAsset) => void; onMsg: (m: string) => void }) {
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [n, setN] = useState(6);
  const gen = useAdminMutation((b: { url?: string; notes?: string; messages?: number }) => agencyApi.generatePushAsset({ siteId, kind, ...b }), [qk.agencyPush(siteId)]);
  const run = () => gen.mutate({ url: url.trim() || undefined, notes: notes.trim() || undefined, ...(kind === 'welcome' ? { messages: n } : {}) },
    { onSuccess: onDone, onError: (e) => onMsg(errMsg(e, 'Não foi possível gerar.')) });
  return (
    <Dialog open onClose={gen.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Gerar {KIND[kind].title.toLowerCase()} com a IA</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          <TextField size="small" label="Página de referência (opcional)" placeholder="https://… (vazio = página inicial)" value={url} onChange={(e) => setUrl(e.target.value)}
            helperText={kind === 'welcome' ? 'A IA lê a página e escolhe os links das mensagens entre ela e os links internos dela.' : 'A IA lê a página para falar do conteúdo do site.'} />
          {kind === 'welcome' && <TextField size="small" type="number" label="Mensagens" value={n} onChange={(e) => setN(Math.min(10, Math.max(2, Number(e.target.value) || 2)))} slotProps={{ htmlInput: { min: 2, max: 10 } }} />}
          <TextField size="small" multiline minRows={2} label="Instruções para a IA (opcional)" helperText="A IA segue estas instruções. Para bloquear categorias de vez, use “Links que o push não usa”." value={notes} onChange={(e) => setNotes(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          <Typography variant="caption" color="text.secondary">Usa a chave do Claude do site; o custo entra em Despesas de API (agente “Redator de push”).</Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={gen.isPending}>Cancelar</Button>
        <Button variant="contained" onClick={run} disabled={gen.isPending} startIcon={gen.isPending ? <CircularProgress size={16} /> : <AutoAwesomeRoundedIcon />}>{gen.isPending ? 'Gerando…' : 'Gerar'}</Button>
      </DialogActions>
    </Dialog>
  );
}

function AssetDialog({ asset, siteId, hostname, canEdit, onClose, onMsg }: { asset: ArbPushAsset; siteId: string; hostname: string; canEdit: boolean; onClose: () => void; onMsg: (m: string) => void }) {
  const [tab, setTab] = useState<'edit' | 'sheet'>(asset.status === 'draft' && canEdit ? 'edit' : 'sheet');
  const [name, setName] = useState(asset.name);
  const [cfg, setCfg] = useState(asset.config);
  const [ask, setAsk] = useState<null | 'delete' | 'published'>(null);
  const inv = [qk.agencyPush(siteId)];
  const save = useAdminMutation(() => agencyApi.savePushAsset({ id: asset.id, name, config: cfg }), inv);
  const status = useAdminMutation((s: ArbPushStatus) => agencyApi.setPushAssetStatus({ id: asset.id, status: s }), inv);
  const del = useAdminMutation(() => agencyApi.deletePushAsset(asset.id), inv);
  const dirty = name !== asset.name || JSON.stringify(cfg) !== JSON.stringify(asset.config);
  const ro = !canEdit;
  const doSave = () => save.mutate(undefined, { onSuccess: () => onMsg(asset.status === 'published' ? 'Salvo. Voltou para rascunho: publique de novo na Publeno.' : 'Salvo.'), onError: (e) => onMsg(errMsg(e, 'Não foi possível salvar.')) });
  const setStatus = (s: ArbPushStatus) => status.mutate(s, { onSuccess: () => { setAsk(null); onMsg(s === 'published' ? 'Marcado como publicado na Publeno.' : s === 'archived' ? 'Arquivado.' : 'De volta a rascunho.'); }, onError: (e) => onMsg(errMsg(e, 'Não foi possível mudar a situação.')) });
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => onMsg('Copiado.')).catch(() => onMsg('Não foi possível copiar.')); };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle sx={{ pb: 0.5 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <span style={{ flex: 1 }}>{KIND[asset.kind].title} · {asset.name}</span>
          <Chip size="small" color={STATUS[asset.status].color} label={STATUS[asset.status].label} />
        </Stack>
      </DialogTitle>
      <DialogContent>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 1.5, '& .MuiTab-root': { textTransform: 'none' } }}>
          <Tab value="edit" label={canEdit ? 'Editar' : 'Configuração'} />
          <Tab value="sheet" label="Copiar para a Publeno" />
        </Tabs>
        {asset.aiRationale && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}><b>Por que assim (IA):</b> {asset.aiRationale}</Alert>}
        {dirty && <Alert severity="info" sx={{ mb: 1.5 }}>Alterações não salvas: o roteiro e os avisos valem para a versão salva.</Alert>}
        {asset.warnings.length > 0 && <Alert severity="warning" sx={{ mb: 1.5 }}>{asset.warnings.map((w) => <div key={w}>{w}</div>)}</Alert>}
        {tab === 'edit' && (
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 8 }}>
              <TextField fullWidth size="small" label={asset.kind === 'welcome' ? 'Nome do fluxo' : 'Nome da variante'} value={name} onChange={(e) => setName(e.target.value)} disabled={ro} sx={{ mb: 1.5 }} />
              {asset.kind === 'welcome'
                ? <WelcomeEditor c={cfg as ArbWelcomeConfig} set={setCfg} ro={ro} hostname={hostname} />
                : <OptinEditor c={cfg as ArbOptinConfig} set={setCfg} ro={ro} />}
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <Box sx={{ position: { md: 'sticky' }, top: 0 }}>
                <Typography variant="overline">Preview</Typography>
                {asset.kind === 'welcome' ? <WelcomePreview c={cfg as ArbWelcomeConfig} /> : <OptinPreview c={cfg as ArbOptinConfig} />}
              </Box>
            </Grid>
          </Grid>
        )}
        {tab === 'sheet' && (
          <>
            <Typography variant="body2" sx={{ mb: 1.25 }}>
              No painel da Publeno → <b>Web push</b> → <b>{KIND[asset.kind].title}</b>, crie {asset.kind === 'welcome' ? 'um fluxo novo e adicione as etapas na ordem abaixo (“Adicionar mensagem push” / “Adicionar espera”)' : 'uma variante nova'} e preencha campo a campo. Depois de salvar lá, volte aqui e marque <b>Publicado na Publeno</b>.
            </Typography>
            <CopySheet rows={asset.sheet} copy={copy} />
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {canEdit && <>
          {asset.status !== 'published' && <Button color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={() => setAsk('delete')}>Apagar</Button>}
          {asset.status !== 'archived' && <Button onClick={() => setStatus('archived')} disabled={status.isPending}>Arquivar</Button>}
          {asset.status !== 'draft' && <Button onClick={() => setStatus('draft')} disabled={status.isPending}>Voltar a rascunho</Button>}
          <Box sx={{ flex: 1 }} />
          {dirty && <Button variant="outlined" onClick={doSave} disabled={save.isPending}>Salvar</Button>}
          {asset.status !== 'published' && <Button variant="contained" color="success" disabled={dirty || status.isPending} onClick={() => setAsk('published')}
            title={dirty ? 'Salve antes' : ''}>Publicado na Publeno</Button>}
        </>}
        <Button onClick={onClose}>Fechar</Button>
      </DialogActions>
      <ConfirmDialog open={ask === 'published'} title="Já está publicado na Publeno?" confirmLabel="Sim, publicado" danger={false} busy={status.isPending}
        onClose={() => setAsk(null)} onConfirm={() => setStatus('published')}>
        Confirme que “{asset.name}” foi salvo no painel da Publeno → Web push pelo roteiro “Copiar para a Publeno”{asset.kind === 'welcome' ? ', com todas as etapas na ordem e Ativo' : ', com status Ativo'}.
        {asset.warnings.length > 0 && <Box sx={{ mt: 1, color: 'warning.main' }}>Há {asset.warnings.length} aviso(s) neste rascunho.</Box>}
      </ConfirmDialog>
      <ConfirmDialog open={ask === 'delete'} title="Apagar?" busy={del.isPending} onClose={() => setAsk(null)}
        onConfirm={() => del.mutate(undefined, { onSuccess: () => { onClose(); onMsg('Apagado.'); }, onError: (e) => onMsg(errMsg(e, 'Não foi possível apagar.')) })}>
        “{asset.name}” sai do Pluto. Nada muda no painel da Publeno.
      </ConfirmDialog>
    </Dialog>
  );
}

/* ---------- editores ---------- */
function WelcomeEditor({ c, set, ro, hostname }: { c: ArbWelcomeConfig; set: (v: ArbWelcomeConfig) => void; ro: boolean; hostname: string }) {
  const steps = c.steps;
  const put = (i: number, s: ArbWelcomeStep) => set({ ...c, steps: steps.map((x, j) => (j === i ? s : x)) });
  const move = (i: number, d: -1 | 1) => { const n = [...steps]; [n[i], n[i + d]] = [n[i + d], n[i]]; set({ ...c, steps: n }); };
  const remove = (i: number) => set({ ...c, steps: steps.filter((_, j) => j !== i) });
  const add = (s: ArbWelcomeStep) => set({ ...c, steps: [...steps, s] });
  let msgN = 0, waitN = 0;
  return (
    <Stack spacing={1.25}>
      <Grid container spacing={1.25}>
        <Grid size={{ xs: 6, sm: 3 }}><TextField fullWidth size="small" label="Segmentação" value={c.segmentation} onChange={(e) => set({ ...c, segmentation: e.target.value })} disabled={ro} /></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><TextField fullWidth size="small" label="País" value={c.country} onChange={(e) => set({ ...c, country: e.target.value })} disabled={ro} /></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><TextField fullWidth size="small" label="Gatilho" value={c.trigger} onChange={(e) => set({ ...c, trigger: e.target.value })} disabled={ro} /></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><FormControlLabel control={<Switch checked={c.active} onChange={(e) => set({ ...c, active: e.target.checked })} disabled={ro} />} label="Ativo" /></Grid>
      </Grid>
      {steps.map((s, i) => {
        const tools = !ro && (
          <Stack direction="row">
            <IconButton size="small" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpwardRoundedIcon fontSize="small" /></IconButton>
            <IconButton size="small" aria-label="Descer" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDownwardRoundedIcon fontSize="small" /></IconButton>
            <IconButton size="small" aria-label="Remover etapa" onClick={() => remove(i)}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
          </Stack>
        );
        if (s.type === 'delay') {
          waitN++;
          const unit = [...UNITS].reverse().find(([, f]) => s.minutes % f === 0) ?? UNITS[0];
          return (
            <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center', pl: 4, borderLeft: 3, borderColor: 'warning.main', py: 0.5 }}>
              <ScheduleRoundedIcon color="warning" fontSize="small" />
              <Typography variant="body2" sx={{ minWidth: 70 }}>Delay #{waitN}</Typography>
              <TextField size="small" type="number" value={s.minutes / unit[1]} disabled={ro} sx={{ width: 90 }}
                onChange={(e) => put(i, { type: 'delay', minutes: Math.max(1, Math.round((Number(e.target.value) || 1) * unit[1])) })} />
              <TextField size="small" select value={unit[0]} disabled={ro} sx={{ width: 80 }}
                onChange={(e) => { const f = UNITS.find(([u]) => u === e.target.value)![1]; put(i, { type: 'delay', minutes: Math.max(1, Math.round((s.minutes / unit[1]) * f)) }); }}>
                {UNITS.map(([u]) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
              </TextField>
              <Box sx={{ flex: 1 }} />{tools}
            </Stack>
          );
        }
        msgN++;
        return (
          <Card key={i} variant="outlined" sx={{ borderLeft: 3, borderLeftColor: 'success.main' }}>
            <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
                <NotificationsActiveOutlinedIcon color="success" fontSize="small" />
                <Typography variant="subtitle2" sx={{ flex: 1 }}>{msgN}ª mensagem</Typography>{tools}
              </Stack>
              <Grid container spacing={1.25}>
                <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size="small" label="Título" value={s.title} disabled={ro} onChange={(e) => put(i, { ...s, title: e.target.value })}
                  helperText={`${s.title.length} · até ~45 aparecem inteiros`} slotProps={{ htmlInput: { maxLength: 80 } }} /></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size="small" label="Botão (opcional)" value={s.button} disabled={ro} onChange={(e) => put(i, { ...s, button: e.target.value })} slotProps={{ htmlInput: { maxLength: 30 } }} /></Grid>
                <Grid size={12}><TextField fullWidth size="small" label="Descrição" value={s.body} disabled={ro} onChange={(e) => put(i, { ...s, body: e.target.value })} slotProps={{ htmlInput: { maxLength: 160 } }} /></Grid>
                <Grid size={12}><TextField fullWidth size="small" label={`Link (https://${hostname.replace(/^www\./, '')}/…) · as UTMs do push entram no roteiro`} value={s.link} disabled={ro} onChange={(e) => put(i, { ...s, link: e.target.value })} /></Grid>
              </Grid>
            </CardContent>
          </Card>
        );
      })}
      {!ro && <Stack direction="row" spacing={1}>
        <Button size="small" startIcon={<NotificationsActiveOutlinedIcon />} onClick={() => add({ type: 'message', title: '', body: '', link: '', button: '' })}>Adicionar mensagem push</Button>
        <Button size="small" startIcon={<ScheduleRoundedIcon />} onClick={() => add({ type: 'delay', minutes: 60 })}>Adicionar espera</Button>
      </Stack>}
    </Stack>
  );
}

function OptinEditor({ c, set, ro }: { c: ArbOptinConfig; set: (v: ArbOptinConfig) => void; ro: boolean }) {
  const tf = (k: keyof ArbOptinConfig, label: string, extra: object = {}) => (
    <TextField fullWidth size="small" label={label} value={String(c[k] ?? '')} disabled={ro} {...extra}
      onChange={(e) => set({ ...c, [k]: typeof c[k] === 'number' ? Math.round(Number(e.target.value) || 0) : e.target.value })} />
  );
  const sw = (k: keyof ArbOptinConfig, label: string) => <FormControlLabel control={<Switch checked={!!c[k]} disabled={ro} onChange={(e) => set({ ...c, [k]: e.target.checked })} />} label={label} />;
  const color = (k: keyof ArbOptinConfig, label: string) => (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Box component="input" type="color" value={String(c[k])} disabled={ro} onChange={(e: React.ChangeEvent<HTMLInputElement>) => set({ ...c, [k]: e.target.value.toUpperCase() })}
        sx={{ width: 40, height: 36, p: 0, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'transparent' }} />
      {tf(k, label)}
    </Stack>
  );
  const H = ({ t }: { t: string }) => <Grid size={12}><Typography variant="overline" color="text.secondary">{t}</Typography></Grid>;
  return (
    <Grid container spacing={1.25}>
      <H t="Onde aparece" />
      <Grid size={{ xs: 12, sm: 6 }}>{tf('position', 'Posição', { helperText: 'Como no painel (ex.: Topo da página)' })}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField fullWidth size="small" select label="Alcance" value={c.reach} disabled={ro} onChange={(e) => set({ ...c, reach: e.target.value as ArbOptinReach })}>
          {REACH.map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
        </TextField>
      </Grid>
      {c.reach !== 'Em todas as páginas' && <Grid size={12}>
        <TextField fullWidth size="small" multiline minRows={2} label="URLs (uma por linha)" value={c.urls.join('\n')} disabled={ro}
          onChange={(e) => set({ ...c, urls: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })} />
      </Grid>}
      <H t="Conteúdo" />
      <Grid size={12}>{tf('title', 'Título', { slotProps: { htmlInput: { maxLength: 80 } } })}</Grid>
      <Grid size={12}>{tf('message', 'Mensagem', { multiline: true, minRows: 2, slotProps: { htmlInput: { maxLength: 200 } } })}</Grid>
      <Grid size={{ xs: 6 }}>{tf('accept_text', 'Texto do botão de aceitar')}</Grid>
      <Grid size={{ xs: 6 }}>{tf('decline_text', 'Texto do botão de recusar')}</Grid>
      <H t="Aparência" />
      <Grid size={{ xs: 12, sm: 6 }}>{color('color_background', 'Fundo')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{color('color_text', 'Texto')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{color('color_button', 'Botão')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{color('color_button_text', 'Texto do botão')}</Grid>
      <H t="Comportamento e teste" />
      <Grid size={{ xs: 6, sm: 3 }}>{tf('delay_seconds', 'Atraso (s)', { type: 'number' })}</Grid>
      <Grid size={{ xs: 6, sm: 3 }}>{tf('reask_days', 'Voltar a perguntar (dias)', { type: 'number' })}</Grid>
      <Grid size={{ xs: 6, sm: 3 }}>{tf('weight', 'Peso no teste', { type: 'number' })}</Grid>
      <Grid size={{ xs: 6, sm: 3 }}>{tf('sampling', 'Amostragem (%)', { type: 'number' })}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{sw('above_all', 'Ficar acima de todos os elementos')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{sw('active', 'Ativo')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{sw('arrow_after_allow', 'Seta depois do clique em permitir')}</Grid>
      <Grid size={{ xs: 12, sm: 6 }}>{sw('iphone_home_screen', 'Ensinar Tela de Início no iPhone')}</Grid>
    </Grid>
  );
}

/* ---------- previews ---------- */
function Notif({ title, body }: { title: string; body: string }) {
  return (
    <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: 'background.paper', boxShadow: 3, display: 'flex', gap: 1.25 }}>
      <Box sx={{ width: 36, height: 36, borderRadius: 1.5, flexShrink: 0, background: 'linear-gradient(135deg,#1e7f6b,#5b4fd6)' }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary">CHROME · agora</Typography>
        <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || 'Título'}</Typography>
        <Typography variant="caption" component="div">{body || 'Descrição'}</Typography>
      </Box>
    </Box>
  );
}
function WelcomePreview({ c }: { c: ArbWelcomeConfig }) {
  let t = 0;
  return (
    <Stack spacing={1}>
      {c.steps.map((s, i) => {
        if (s.type === 'delay') { t += s.minutes; return null; }
        return <Box key={i}><Typography variant="caption" color="text.secondary">{t ? `+${fmtDelay(t)} da inscrição` : 'na inscrição'}</Typography><Notif title={s.title} body={s.body} /></Box>;
      })}
    </Stack>
  );
}
function OptinPreview({ c }: { c: ArbOptinConfig }) {
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
      <Box sx={{ height: 18, bgcolor: 'action.hover' }} />
      <Box sx={{ p: 1.5, bgcolor: c.color_background, color: c.color_text, boxShadow: 2 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{c.title || 'Título'}</Typography>
        <Typography sx={{ fontSize: 12.5, mb: 1 }}>{c.message || 'Mensagem'}</Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Typography sx={{ fontSize: 12.5, px: 1, py: 0.5 }}>{c.decline_text || 'Recusar'}</Typography>
          <Box sx={{ fontSize: 12.5, px: 1.5, py: 0.5, borderRadius: 1, bgcolor: c.color_button, color: c.color_button_text, fontWeight: 600 }}>{c.accept_text || 'Aceitar'}</Box>
        </Stack>
      </Box>
      <Box sx={{ height: 80 }} />
    </Box>
  );
}

/* ---------- roteiro ---------- */
function CopySheet({ rows, copy }: { rows: ArbPushAsset['sheet']; copy: (v: string) => void }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  const sections: { name: string; items: { r: ArbPushAsset['sheet'][number]; i: number }[] }[] = [];
  rows.forEach((r, i) => {
    const last = sections[sections.length - 1];
    if (last && last.name === r.section) last.items.push({ r, i }); else sections.push({ name: r.section, items: [{ r, i }] });
  });
  return (
    <Stack spacing={1.25}>
      {sections.map((sec) => (
        <Card key={sec.name + sec.items[0].i} variant="outlined">
          <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>{sec.name}</Typography>
            <Stack spacing={0.75}>
              {sec.items.map(({ r, i }) => (
                <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'flex-start', opacity: done.has(i) ? 0.55 : 1 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary" component="div">{r.field}</Typography>
                    {r.select
                      ? <Typography variant="body2">Escolha: <b>{r.value}</b></Typography>
                      : <Box sx={{ px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.hover', wordBreak: 'break-word', whiteSpace: 'pre-wrap', fontSize: 14 }}>
                          {r.value || <Typography variant="caption" color="text.secondary">(deixe vazio)</Typography>}
                        </Box>}
                  </Box>
                  {!r.select && r.value && (
                    <Tooltip title={done.has(i) ? 'Copiado' : 'Copiar'}>
                      <IconButton size="small" aria-label={`Copiar ${r.field}`} onClick={() => { copy(r.value); setDone((d) => new Set(d).add(i)); }}>
                        {done.has(i) ? <CheckRoundedIcon fontSize="small" color="success" /> : <ContentCopyRoundedIcon fontSize="small" />}
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}
