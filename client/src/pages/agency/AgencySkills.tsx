import { Alert, Box, Button, Card, CardContent, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, Grid, InputLabel, List, ListItemButton, ListItemText, MenuItem, Radio, RadioGroup, Select, Snackbar, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyLpCycles, useAgencySkills, useAgencySkillVersions } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import type { ArbActivateOptions, ArbCycle, ArbCycleLp, ArbCycleSite, ArbSkill, ArbSkillStrategy, ArbSkillVersion } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.26 · Agência Autônoma → Skills dos agentes (/agencia/skills?skill=<key>&s=<estratégia>).
 * Uma aba por agente. Cada Skill = base padrão + diretrizes da empresa (prevalecem sobre a base) + parâmetros (JSON).
 * Salvar cria uma versão nova com o motivo; o histórico permite comparar e restaurar. Só o SuperAdmin altera.
 * 0.18.33: os Parâmetros (JSON) são conferidos no servidor enquanto se digita (esquema por Skill); com erro, não salva.
 * 0.18.62: botão Salvar em cada quadro (diretrizes, base, parâmetros), motivo opcional e rascunho que não se perde ao trocar de aba
 * nem ao salvar outro quadro; aviso ao sair da página com alteração não salva.
 * 0.18.88: cada agente tem várias Skills (estratégias), cada uma com o próprio histórico. A lista suspensa escolhe qual
 * editar; "Usar esta Skill" troca a que o agente usa (com as opções da troca: ciclo de LPs no Orquestrador, campanhas
 * atuais no Gestor de mídia); "Criar Skill" abre os campos em branco. No Orquestrador em ciclos, o quadro dos ciclos
 * mostra o ciclo de cada site e, no fim, a escolha do próximo.
 */
type Field = 'base' | 'guidelines' | 'params';
type Draft = Partial<Record<Field, string>>;
const FIELD_LABEL: Record<Field, string> = { guidelines: 'Diretrizes da empresa', base: 'Base padrão', params: 'Parâmetros' };
const pretty = (v: unknown) => JSON.stringify(v ?? {}, null, 2);
const mono = { fontFamily: 'IBM Plex Mono, monospace', fontSize: 12.5, lineHeight: 1.55 } as const;
const NEW = 'new';
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export default function AgencySkills() {
  const { data, error, refetch } = useAgencySkills();
  const [sp, setSp] = useSearchParams();
  // rascunho por estratégia (`skill:estratégia`), guardado aqui (fora do editor): trocar de aba ou salvar um quadro não apaga o que foi digitado nos outros
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [toast, setToast] = useState('');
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
  const sParam = sp.get('s');
  const creating = sParam === NEW;
  const strategy = skill && !creating ? skill.strategies.find((x) => x.id === sParam) ?? skill.strategies.find((x) => x.id === skill.activeStrategyId) ?? skill.strategies[0] : undefined;
  const dirty = (k: string) => Object.entries(drafts).some(([dk, d]) => dk.startsWith(`${k}:`) && Object.keys(d).length > 0);
  const select = (k: string, s?: string) => setSp(s ? { skill: k, s } : { skill: k }, { replace: true });
  return (
    <>
      <PageHead title="Skills dos agentes" sub="Instruções que cada agente da Agência segue. Cada agente pode ter várias Skills (estratégias) salvas e usa uma por vez. As diretrizes da empresa prevalecem sobre a base padrão; toda alteração gera uma versão nova." />
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={key} onChange={(_, v) => select(v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile>
          {data.skills.map((s) => <Tab key={s.key} value={s.key} label={dirty(s.key) ? `${s.name} •` : s.name} />)}
        </Tabs>
      </Card>
      {skill && <StrategyBar skill={skill} strategy={strategy} creating={creating} onSelect={(s) => select(skill.key, s)} onMsg={setToast} />}
      {skill && skill.key === 'orchestrator' && <CyclesCard skill={skill} onMsg={setToast} />}
      {skill && creating && <NewSkillEditor key={`${skill.key}-new`} skill={skill} onCreated={(id, name) => { select(skill.key, id); setToast(`Skill "${name}" criada. Ela só passa a valer quando você clicar em "Usar esta Skill".`); }} />}
      {skill && strategy && <SkillEditor key={`${skill.key}-${strategy.id}-${strategy.current.version}`} skill={skill} strategy={strategy} draft={drafts[`${skill.key}:${strategy.id}`] ?? {}}
        setDraft={(f, v) => setDrafts((all) => { const dk = `${skill.key}:${strategy.id}`; const d = { ...(all[dk] ?? {}) }; if (v === undefined) delete d[f]; else d[f] = v; return { ...all, [dk]: d }; })} />}
      <Snackbar open={!!toast} autoHideDuration={7000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

/* ───────────── 0.18.88 · lista suspensa das Skills do agente, "Usar esta Skill" e "Criar Skill" ───────────── */

function StrategyBar({ skill, strategy, creating, onSelect, onMsg }: { skill: ArbSkill; strategy: ArbSkillStrategy | undefined; creating: boolean; onSelect: (sid?: string) => void; onMsg: (m: string) => void }) {
  const { isSuperAdmin } = useAuth();
  const [activate, setActivate] = useState(false);
  const [rename, setRename] = useState(false);
  const del = useAdminMutation(agencyApi.deleteStrategy, [qk.agency]);
  const active = skill.strategies.find((x) => x.id === skill.activeStrategyId);
  const isActive = !!strategy && strategy.id === skill.activeStrategyId;
  return (
    <Card sx={{ mb: 1.75 }}><CardContent>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { md: 'center' } }}>
        <FormControl size="small" sx={{ minWidth: { xs: '100%', md: 360 } }}>
          <InputLabel id="skill-strategy">Skill do agente</InputLabel>
          <Select labelId="skill-strategy" label="Skill do agente" value={creating ? NEW : strategy?.id ?? ''} onChange={(e) => onSelect(String(e.target.value))}>
            {skill.strategies.map((x) => (
              <MenuItem key={x.id} value={x.id}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', width: '100%' }}>
                  <Box component="span" sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name}</Box>
                  {x.id === skill.activeStrategyId && <Chip size="small" color="success" label="em uso" />}
                </Stack>
              </MenuItem>
            ))}
            {creating && <MenuItem value={NEW}>Nova Skill (em branco)</MenuItem>}
          </Select>
        </FormControl>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          {strategy && (isActive ? <Tag tone="pos">Em uso pelo agente</Tag>
            : isSuperAdmin && <Button variant="contained" size="small" startIcon={<PlayArrowRoundedIcon />} onClick={() => setActivate(true)}>Usar esta Skill</Button>)}
          {isSuperAdmin && !creating && <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => onSelect(NEW)}>Criar Skill</Button>}
          {isSuperAdmin && strategy && <Button size="small" startIcon={<EditRoundedIcon />} onClick={() => setRename(true)}>Renomear</Button>}
          {isSuperAdmin && strategy && !isActive && !strategy.seedKey && (
            <Button size="small" color="error" startIcon={<DeleteOutlineRoundedIcon />} disabled={del.isPending}
              onClick={() => { if (window.confirm(`Apagar a Skill "${strategy.name}" e todo o histórico dela?`)) del.mutate({ key: skill.key, sid: strategy.id }, { onSuccess: () => { onSelect(); onMsg(`Skill "${strategy.name}" apagada.`); }, onError: (e) => onMsg(errMsg(e, 'Não foi possível apagar.')) }); }}>
              Apagar
            </Button>
          )}
          {creating && <Button size="small" onClick={() => onSelect()}>Cancelar criação</Button>}
        </Stack>
      </Stack>
      <Typography variant="caption" component="div" sx={{ mt: 1 }}>
        {strategy?.description ? `${strategy.description} · ` : ''}
        Em uso: <b>{active?.name ?? '—'}</b>{skill.activatedAt ? ` desde ${relTime(skill.activatedAt)}${skill.activatedBy ? ` (${skill.activatedBy})` : ''}` : ''}.
        {' '}As outras Skills ficam salvas, cada uma com o próprio histórico, e podem ser usadas a qualquer momento.
      </Typography>
      {activate && strategy && <ActivateDialog skill={skill} strategy={strategy} current={active} onClose={() => setActivate(false)} onDone={(m) => { setActivate(false); onMsg(m); }} />}
      {rename && strategy && <RenameDialog skill={skill} strategy={strategy} onClose={() => setRename(false)} onDone={(m) => { setRename(false); onMsg(m); }} />}
    </CardContent></Card>
  );
}

function RenameDialog({ skill, strategy, onClose, onDone }: { skill: ArbSkill; strategy: ArbSkillStrategy; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState(strategy.name);
  const [description, setDescription] = useState(strategy.description);
  const save = useAdminMutation(agencyApi.updateStrategy, [qk.agency]);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Renomear Skill</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <TextField label="Nome" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <TextField label="Descrição" value={description} onChange={(e) => setDescription(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 300 } }} />
          {save.error && <Alert severity="error">{errMsg(save.error, 'Não foi possível salvar.')}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={name.trim().length < 2 || save.isPending} onClick={() => save.mutate({ key: skill.key, sid: strategy.id, name: name.trim(), description: description.trim() }, { onSuccess: () => onDone('Skill renomeada.') })}>Salvar</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Seletor de LPs existentes de um site (no máximo `max`). */
function LpPicker({ lps, max, value, onChange }: { lps: ArbCycleLp[]; max: number; value: string[]; onChange: (v: string[]) => void }) {
  if (!lps.length) return <Typography variant="caption" color="text.secondary">Nenhuma LP publicada neste site.</Typography>;
  return (
    <Box sx={{ maxHeight: 220, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
      {lps.map((l) => {
        const on = value.includes(l.id);
        return (
          <Box key={l.id} sx={{ px: 1, py: 0.25, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
            <FormControlLabel sx={{ m: 0, width: '100%' }} control={<Checkbox size="small" checked={on} disabled={!on && value.length >= max}
              onChange={() => onChange(on ? value.filter((x) => x !== l.id) : [...value, l.id])} />}
              label={<Box>
                <Typography variant="body2">{l.title}</Typography>
                <Typography variant="caption" color="text.secondary">{l.url} · teste {LP_STATUS[l.status] ?? l.status}{l.blockActive ? '' : ' · bloco rewarded ainda não ativo (a campanha espera o bloco)'}</Typography>
              </Box>} />
          </Box>
        );
      })}
    </Box>
  );
}
const LP_STATUS: Record<string, string> = { testing: 'em andamento', approved: 'aprovada', discarded: 'descartada', expired: 'expirado' };

/** "Usar esta Skill": troca a Skill do agente, com as opções que a troca pede. */
function ActivateDialog({ skill, strategy, current, onClose, onDone }: { skill: ArbSkill; strategy: ArbSkillStrategy; current: ArbSkillStrategy | undefined; onClose: () => void; onDone: (m: string) => void }) {
  const tp = strategy.current.params ?? {}, cp = current?.current.params ?? {};
  const toCycle = skill.key === 'orchestrator' && tp.lpMode === 'cycle' && cp.lpMode !== 'cycle';
  const fromCycle = skill.key === 'orchestrator' && tp.lpMode !== 'cycle' && cp.lpMode === 'cycle';
  const isMb = skill.key === 'media-buyer';
  const lpsPerCycle = Number(tp.lpsPerCycle ?? 4), cycleDays = Number(tp.cycleDays ?? 12);
  const [start, setStart] = useState<'now' | 'later'>('now');
  const [campaigns, setCampaigns] = useState<'keep' | 'pause' | ''>('');
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [openCamps, setOpenCamps] = useState<Record<string, boolean>>({});
  const cycles = useAgencyLpCycles(toCycle);
  const act = useAdminMutation(agencyApi.activateStrategy, [qk.agency]);
  const sites: ArbCycleSite[] = cycles.data?.sites.filter((s) => !s.current) ?? [];
  const missing = toCycle && start === 'later' ? sites.filter((s) => !(picks[s.siteId]?.length)) : [];
  const blocked = (isMb && !campaigns) || (toCycle && start === 'later' && (cycles.isLoading || missing.length > 0));
  const submit = () => {
    const o: ArbActivateOptions = {};
    if (toCycle) o.lpCycle = { start, ...(start === 'later' ? { sites: sites.map((s) => ({ siteId: s.siteId, lpTestIds: picks[s.siteId] ?? [], openCampaigns: openCamps[s.siteId] ?? true })) } : {}) };
    if (isMb && campaigns) o.campaigns = campaigns;
    act.mutate({ key: skill.key, sid: strategy.id, ...o }, { onSuccess: (r) => onDone(`${skill.name} agora usa "${strategy.name}".${r.notes.length ? ` ${r.notes.join('; ')}.` : ''}`) });
  };
  return (
    <Dialog open onClose={act.isPending ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Usar a Skill "{strategy.name}" no {skill.name}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.75}>
          <Typography variant="body2">Hoje o agente usa <b>{current?.name ?? '—'}</b>. A partir da troca, ele segue a base, as diretrizes e os parâmetros da versão {strategy.current.version} de "{strategy.name}". A Skill anterior continua salva.</Typography>
          {toCycle && <>
            <Typography variant="h3">Como o ciclo de LPs começa</Typography>
            <RadioGroup value={start} onChange={(e) => setStart(e.target.value as 'now' | 'later')}>
              <FormControlLabel value="now" control={<Radio />} label={<Box><Typography variant="body2">Iniciar o ciclo de geração agora</Typography><Typography variant="caption" color="text.secondary">Cada site em operação pede {lpsPerCycle} LPs novas de uma vez, com os blocos rewarded; o ciclo vai de amanhã até daqui a {cycleDays} dias.</Typography></Box>} />
              <FormControlLabel value="later" control={<Radio />} label={<Box><Typography variant="body2">Iniciar a geração daqui a {cycleDays} dias</Typography><Typography variant="caption" color="text.secondary">O primeiro ciclo usa LPs existentes escolhidas abaixo (até {lpsPerCycle} por site); as LPs novas são geradas no ciclo seguinte.</Typography></Box>} />
            </RadioGroup>
            {start === 'later' && (cycles.isLoading ? <Typography variant="caption">Carregando as LPs…</Typography>
              : !sites.length ? <Alert severity="info" variant="outlined">Nenhum site em operação sem ciclo aberto.</Alert>
              : sites.map((s) => (
                <Box key={s.siteId}>
                  <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{s.hostname} · {(picks[s.siteId] ?? []).length}/{lpsPerCycle} LP(s)</Typography>
                  <LpPicker lps={s.lps} max={lpsPerCycle} value={picks[s.siteId] ?? []} onChange={(v) => setPicks((p) => ({ ...p, [s.siteId]: v }))} />
                  <FormControlLabel control={<Checkbox size="small" checked={openCamps[s.siteId] ?? true} onChange={(e) => setOpenCamps((o) => ({ ...o, [s.siteId]: e.target.checked }))} />}
                    label={<Typography variant="caption">Criar as campanhas destas LPs no início do ciclo (pela Skill em uso no Gestor de mídia)</Typography>} />
                </Box>
              )))}
            {cycles.data && cycles.data.sites.some((s) => s.current) && <Typography variant="caption">Sites com ciclo já aberto ficam como estão.</Typography>}
          </>}
          {fromCycle && <Alert severity="warning" variant="outlined">Os ciclos de LP abertos serão cancelados (nenhuma LP ou campanha nova sai deles). As campanhas já criadas seguem com o Otimizador.</Alert>}
          {isMb && <>
            <Typography variant="h3">Campanhas atuais</Typography>
            <RadioGroup value={campaigns} onChange={(e) => setCampaigns(e.target.value as 'keep' | 'pause')}>
              <FormControlLabel value="keep" control={<Radio />} label={<Typography variant="body2">Manter as campanhas atuais ativas (o Otimizador segue cuidando delas)</Typography>} />
              <FormControlLabel value="pause" control={<Radio />} label={<Typography variant="body2">Pausar todas as campanhas ativas dos sites da Agência em operação (nada é apagado)</Typography>} />
            </RadioGroup>
          </>}
          {act.error && <Alert severity="error">{errMsg(act.error, 'Não foi possível trocar a Skill.')}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        {missing.length > 0 && <Typography variant="caption" color="error" sx={{ mr: 'auto' }}>Escolha as LPs de {missing.map((s) => s.hostname).join(', ')}.</Typography>}
        <Button onClick={onClose} disabled={act.isPending}>Cancelar</Button>
        <Button variant="contained" disabled={blocked || act.isPending} onClick={submit}>{act.isPending ? 'Trocando…' : 'Usar esta Skill'}</Button>
      </DialogActions>
    </Dialog>
  );
}

/* ───────────── 0.18.88 · ciclos de LP do Orquestrador ───────────── */

const CYCLE_STATUS: Record<ArbCycle['status'], [string, 'pos' | 'warn' | 'neg' | 'na' | 'accent']> = {
  generating: ['Gerando LPs', 'accent'], running: ['Em andamento', 'pos'], awaiting_decision: ['Aguardando a escolha do próximo ciclo', 'warn'], closed: ['Encerrado', 'na'], cancelled: ['Cancelado', 'na'],
};
const CYCLE_SOURCE: Record<ArbCycle['source'], string> = { new: 'LPs novas', keep: 'LPs mantidas do ciclo anterior', existing: 'LPs existentes escolhidas' };

function CyclesCard({ skill, onMsg }: { skill: ArbSkill; onMsg: (m: string) => void }) {
  const active = skill.strategies.find((x) => x.id === skill.activeStrategyId);
  const on = active?.current.params?.lpMode === 'cycle';
  const { data, error } = useAgencyLpCycles(on);
  const [pick, setPick] = useState<{ site: ArbCycleSite; cycle: ArbCycle } | null>(null);
  if (!on) return null;
  const lpsPerCycle = Number(active?.current.params?.lpsPerCycle ?? 4);
  return (
    <Card sx={{ mb: 1.75 }}><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>Ciclos de LPs</Typography>
      <Typography variant="caption" component="div" sx={{ mb: 1.25 }}>Skill em uso: "{active?.name}". No fim de cada ciclo, escolha o próximo: manter as LPs, escolher LPs existentes ou criar LPs novas.</Typography>
      {error && <Alert severity="error">{errMsg(error, 'Não foi possível carregar os ciclos.')}</Alert>}
      {data && !data.sites.length && <Typography variant="caption">Nenhum site em operação.</Typography>}
      <Stack spacing={1.25}>
        {data?.sites.map((s) => <CycleRow key={s.siteId} site={s} lpsPerCycle={lpsPerCycle} onPick={(cycle) => setPick({ site: s, cycle })} onMsg={onMsg} />)}
      </Stack>
      {pick && <PickLpsDialog site={pick.site} cycle={pick.cycle} max={lpsPerCycle} onClose={() => setPick(null)} onDone={(m) => { setPick(null); onMsg(m); }} />}
    </CardContent></Card>
  );
}

function CycleRow({ site, lpsPerCycle, onPick, onMsg }: { site: ArbCycleSite; lpsPerCycle: number; onPick: (c: ArbCycle) => void; onMsg: (m: string) => void }) {
  const { isSuperAdmin } = useAuth();
  const decide = useAdminMutation(agencyApi.decideCycle, [qk.agency]);
  const c = site.current;
  const title = (id: string) => site.lps.find((l) => l.id === id)?.title ?? `LP #${id}`;
  const go = (choice: 'keep' | 'new') => c && decide.mutate({ id: c.id, choice }, { onSuccess: (r) => onMsg(`${site.hostname}: ciclo ${r.seq} aberto, de ${dmy(r.startsOn)} a ${dmy(r.endsOn)}.`), onError: (e) => onMsg(errMsg(e, 'Não foi possível abrir o próximo ciclo.')) });
  return (
    <Box sx={{ border: 1, borderColor: c?.status === 'awaiting_decision' ? 'warning.main' : 'divider', borderRadius: 1.5, p: 1.25 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{site.hostname}</Typography>
        {c ? <>
          <Tag tone={CYCLE_STATUS[c.status][1]}>{`Ciclo ${c.seq} · ${CYCLE_STATUS[c.status][0]}`}</Tag>
          <Typography variant="caption">{dmy(c.startsOn)} a {dmy(c.endsOn)} ({c.cycleDays} dias) · {CYCLE_SOURCE[c.source]} · {c.lpTestIds.length}/{c.lpsTarget} LP(s){c.openCampaigns ? '' : ' · sem campanhas novas'}</Typography>
        </> : <Typography variant="caption">Sem ciclo aberto (o Orquestrador abre o próximo na rodada seguinte).{site.last ? ` Último: ciclo ${site.last.seq}, ${CYCLE_STATUS[site.last.status][0].toLowerCase()}.` : ''}</Typography>}
      </Stack>
      {c && c.lpTestIds.length > 0 && <Typography variant="caption" component="div" sx={{ mt: 0.5 }}>{c.lpTestIds.map((id, i) => `${i + 1}. ${title(id)}`).join(' · ')}</Typography>}
      {c?.status === 'awaiting_decision' && isSuperAdmin && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="contained" disabled={decide.isPending || !c.lpTestIds.length} onClick={() => go('keep')}>Manter as {c.lpTestIds.length} LP(s)</Button>
          <Button size="small" variant="outlined" disabled={decide.isPending} onClick={() => onPick(c)}>Escolher LPs existentes</Button>
          <Button size="small" variant="outlined" disabled={decide.isPending} onClick={() => go('new')}>Criar {lpsPerCycle} LPs novas</Button>
        </Stack>
      )}
    </Box>
  );
}

function PickLpsDialog({ site, cycle, max, onClose, onDone }: { site: ArbCycleSite; cycle: ArbCycle; max: number; onClose: () => void; onDone: (m: string) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const decide = useAdminMutation(agencyApi.decideCycle, [qk.agency]);
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{site.hostname}: LPs do ciclo {cycle.seq + 1}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ mb: 1.25 }}>Escolha até {max} LP(s) existentes. Cada uma recebe as campanhas da Skill em uso no Gestor de mídia no início do ciclo.</Typography>
        <LpPicker lps={site.lps} max={max} value={ids} onChange={setIds} />
        {decide.error && <Alert severity="error" sx={{ mt: 1.25 }}>{errMsg(decide.error, 'Não foi possível abrir o ciclo.')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="contained" disabled={!ids.length || decide.isPending} onClick={() => decide.mutate({ id: cycle.id, choice: 'existing', lpTestIds: ids }, { onSuccess: (r) => onDone(`${site.hostname}: ciclo ${r.seq} aberto com ${ids.length} LP(s), de ${dmy(r.startsOn)} a ${dmy(r.endsOn)}.`) })}>
          Abrir o ciclo com {ids.length} LP(s)
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ───────────── 0.18.88 · "Criar Skill": campos em branco ───────────── */

function NewSkillEditor({ skill, onCreated }: { skill: ArbSkill; onCreated: (id: string, name: string) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [guidelines, setGuidelines] = useState('');
  const [base, setBase] = useState('');
  const [params, setParams] = useState('{}');
  const [errors, setErrors] = useState<string[]>([]);
  const create = useAdminMutation(agencyApi.createStrategy, [qk.agency]);
  let parsed: Record<string, unknown> | null = null;
  try { const p = JSON.parse(params || '{}'); parsed = p && typeof p === 'object' && !Array.isArray(p) ? p : null; } catch { parsed = null; }
  const parsedKey = parsed ? JSON.stringify(parsed) : null;
  useEffect(() => {
    if (!parsedKey) { setErrors([]); return; }
    let alive = true;
    const t = setTimeout(() => { agencyApi.validateSkillParams({ key: skill.key, params: JSON.parse(parsedKey) }).then((r) => { if (alive) setErrors(r.errors); }).catch(() => {}); }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [parsedKey, skill.key]);
  const why = name.trim().length < 2 ? 'Dê um nome à Skill.' : !base.trim() ? 'Preencha a base padrão.' : !parsed ? 'Corrija o JSON dos parâmetros.' : errors.length ? 'Corrija os parâmetros.' : null;
  return (
    <Grid container spacing={1.75}>
      <Grid size={12}><Card><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Nova Skill para {skill.name}</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1.25 }}>Campos em branco. A Skill nova fica salva na lista e só passa a valer quando você clicar em "Usar esta Skill".</Typography>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="Nome" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} placeholder="Ex.: 2 LPs por semana" /></Grid>
          <Grid size={{ xs: 12, md: 8 }}><TextField fullWidth label="Descrição (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} /></Grid>
        </Grid>
      </CardContent></Card></Grid>
      <Grid size={{ xs: 12, lg: 6 }}><Card sx={{ height: '100%' }}><CardContent>
        <Typography variant="h3" sx={{ mb: 1.25 }}>Diretrizes da empresa</Typography>
        <TextField multiline minRows={14} fullWidth value={guidelines} onChange={(e) => setGuidelines(e.target.value)} slotProps={{ htmlInput: { style: mono } }} placeholder="Modelos vencedores, tom, regras por nicho e país. Prevalecem sobre a base." />
      </CardContent></Card></Grid>
      <Grid size={{ xs: 12, lg: 6 }}><Card sx={{ height: '100%' }}><CardContent>
        <Typography variant="h3" sx={{ mb: 1.25 }}>Base padrão</Typography>
        <TextField multiline minRows={14} fullWidth value={base} onChange={(e) => setBase(e.target.value)} slotProps={{ htmlInput: { style: mono } }} placeholder="Boas práticas e regras que o agente segue (Markdown)." />
      </CardContent></Card></Grid>
      <Grid size={12}><Card><CardContent>
        <Grid container spacing={1.75}>
          <Grid size={{ xs: 12, md: 5 }}>
            <TextField multiline minRows={4} fullWidth label="Parâmetros (JSON)" value={params} onChange={(e) => setParams(e.target.value)} error={!parsed || errors.length > 0}
              helperText={!parsed ? 'JSON inválido: use um objeto, ex.: { "lpsPerWorkday": 1 }' : errors.length ? `${errors.length} problema(s) nos parâmetros` : 'Vazio = padrões do agente.'} slotProps={{ htmlInput: { style: mono } }} />
            {parsed && errors.length > 0 && <Alert severity="error" variant="outlined" sx={{ mt: 1.25 }}><Box component="ul" sx={{ m: 0, pl: 2.25 }}>{errors.map((e) => <li key={e}><Typography variant="caption" sx={{ ...mono, fontSize: 12 }}>{e}</Typography></li>)}</Box></Alert>}
            {skill.paramsDoc && <ParamsDoc docs={skill.paramsDoc} />}
          </Grid>
          <Grid size={{ xs: 12, md: 7 }}>
            <Stack spacing={1.25}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Button variant="contained" startIcon={<SaveRoundedIcon />} disabled={!!why || create.isPending}
                  onClick={() => create.mutate({ key: skill.key, name: name.trim(), description: description.trim(), base, guidelines, params: parsed ?? {} }, { onSuccess: (r) => onCreated(r.id, name.trim()) })}>
                  {create.isPending ? 'Salvando…' : 'Salvar Skill'}
                </Button>
                {why && <Typography variant="caption" color="error">{why}</Typography>}
              </Stack>
              {create.error && <Alert severity="error">{errMsg(create.error, 'Não foi possível criar a Skill.')}</Alert>}
            </Stack>
          </Grid>
        </Grid>
      </CardContent></Card></Grid>
    </Grid>
  );
}

function SkillEditor({ skill, strategy, draft, setDraft }: { skill: ArbSkill; strategy: ArbSkillStrategy; draft: Draft; setDraft: (f: Field, v: string | undefined) => void }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin;
  const cur = strategy.current;
  const inUse = strategy.id === skill.activeStrategyId;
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
      key: skill.key, sid: strategy.id,
      base: fields.includes('base') ? base : cur.base,
      guidelines: fields.includes('guidelines') ? guidelines : cur.guidelines,
      params: fields.includes('params') ? parsed ?? {} : (cur.params ?? {}),
      note: note.trim().length >= 3 ? note.trim() : auto,
    }, {
      onSuccess: (r) => { fields.forEach((f) => setDraft(f, undefined)); setToast(`${fields.map((f) => FIELD_LABEL[f]).join(', ')}: salvo como versão ${r.version}. ${inUse ? 'O agente já usa a versão nova.' : 'Esta Skill não está em uso: o agente só a segue depois de "Usar esta Skill".'}`); },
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
          <Typography variant="h3">{skill.name} · {strategy.name}{inUse ? '' : ' (não está em uso)'}</Typography>
          <Typography variant="caption">{skill.description} · versão {cur.version}{cur.createdBy ? ` por ${cur.createdBy}` : ''}, {relTime(cur.createdAt)}{cur.note ? ` · "${cur.note}"` : ''}</Typography>
        </Box>
        <Button startIcon={<HistoryRoundedIcon />} onClick={() => setHistory(true)}>Histórico ({strategy.versionCount})</Button>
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
      {history && <HistoryDialog skill={skill} strategy={strategy} onClose={() => setHistory(false)} onRestored={(v) => { setHistory(false); setToast(`Restaurada como versão ${v}.`); }} />}
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

function HistoryDialog({ skill, strategy, onClose, onRestored }: { skill: ArbSkill; strategy: ArbSkillStrategy; onClose: () => void; onRestored: (v: number) => void }) {
  const { isSuperAdmin } = useAuth();
  const { data, error } = useAgencySkillVersions(skill.key, strategy.id);
  const [sel, setSel] = useState<ArbSkillVersion | null>(null);
  const restore = useAdminMutation(agencyApi.restoreSkill, [qk.agency]);
  const shown = sel ?? data?.versions[0] ?? null;
  return (
    <Dialog open onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>Histórico — {skill.name} · {strategy.name}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{errMsg(error, 'Não foi possível carregar o histórico.')}</Alert>}
        <Grid container spacing={1.75}>
          <Grid size={{ xs: 12, md: 4 }}>
            <List dense disablePadding>{data?.versions.map((v) => (
              <ListItemButton key={v.version} selected={shown?.version === v.version} onClick={() => setSel(v)}>
                <ListItemText primary={`Versão ${v.version}${v.version === strategy.current.version ? ' (atual)' : ''}`} secondary={`${v.createdBy ?? 'Sistema'} · ${relTime(v.createdAt)}${v.note ? ` · ${v.note}` : ''}`} />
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
        {isSuperAdmin && shown && shown.version !== strategy.current.version && (
          <Button variant="contained" disabled={restore.isPending} onClick={() => restore.mutate({ key: skill.key, sid: strategy.id, version: shown.version }, { onSuccess: (r) => onRestored(r.version) })}>Restaurar versão {shown.version}</Button>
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
