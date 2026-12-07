import { Box, Chip, Grid, IconButton, Link, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TableSortLabel, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import PublicRoundedIcon from '@mui/icons-material/PublicRounded';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useCampaignChildren } from '@/hooks/queries';
import { usePicked } from '@/components/ui/MetricPicker';
import { MetricValue, RoiChip } from '@/components/ui/Values';
import { METRIC_DEFS, metricValue, type MetricKey, type PICKERS } from '@/lib/metrics';
import type { AdMarker, CampaignRow, ChildRow, Metrics, RoiDays } from '@/types/api';
import { CountryDrawer } from './CountryDrawer';
import { CampaignDomainSelect } from './CampaignDomainSelect';
import { domainLabel, money, pct0 } from '@/lib/format';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { gadsApi, metaAdsApi, type MetaLevel } from '@/lib/api/endpoints';
import { useMfaStepUp } from '@/components/security/MfaStepUp';
import type { Currency, GadsEditResponse } from '@/types/api';
import { CampaignStatusMenu, GADS_HEADERS, GadsCell, type GadsSave, type StatusSave } from './GadsCells';
import { MetaStatusMenu, metaState, type MetaAction } from './MetaStatusMenu';

/** 0.18.59 · Meta: pausar/ativar/excluir campanha, conjunto ou anúncio (menu à esquerda do nome). */
export type MetaRunRow = (level: MetaLevel, c: CampaignRow, row: { id: string; name: string }, action: MetaAction, confirmName?: string) => Promise<void>;
const META_LABEL: Record<MetaLevel, [string, string]> = { campaign: ['Campanha', 'a'], adset: ['Conjunto', 'o'], ad: ['Anúncio', 'o'] };

/** 0.18.70 · Marcadores do Otimizador: Mantido (proteção do CPC barato) e Escala (orçamento aumentado ou cópia). */
const MARK_COLOR = { keep: 'info', scale: 'success' } as const;
function MarkerChip({ kind, label, detail }: { kind: AdMarker['kind']; label: string; detail: string }) {
  return <Tooltip title={detail}><Chip size="small" variant="outlined" color={MARK_COLOR[kind]} label={label} sx={{ height: 20, fontSize: 11, '& .MuiChip-label': { px: 0.75 } }} /></Tooltip>;
}
function Markers({ list }: { list?: AdMarker[] }) {
  if (!list?.length) return null;
  return <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', mt: 0.5 }}>{list.map((m, i) => <MarkerChip key={i} {...m} />)}</Stack>;
}
function CampaignMarkers({ c }: { c: CampaignRow }) {
  const o = c.optimizer;
  if (!o || (!o.keep && !o.scale)) return null;
  const ads = (n: number) => `${n} anúncio${n > 1 ? 's' : ''} ativo${n > 1 ? 's' : ''}`;
  return <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', mt: 0.5 }}>
    {o.scale > 0 && <MarkerChip kind="scale" label={`Escala · ${o.scale}`} detail={`${ads(o.scale)} em regra de escala do Otimizador (orçamento aumentado ou cópia de escala). Abra a campanha para ver em cada anúncio.`} />}
    {o.keep > 0 && <MarkerChip kind="keep" label={`Mantido · ${o.keep}`} detail={`${ads(o.keep)} mantido(s) pela proteção do CPC barato, mesmo com o ROI abaixo do mínimo. Abra a campanha para ver em cada anúncio.`} />}
  </Stack>;
}

/** 0.18.20: o que a tela mostra depois de salvar (valor relido no Google Ads). */
function savedMessage(c: CampaignRow, field: 'target' | 'budget', r: GadsEditResponse) {
  if (r.status === 'validated') return 'Modo de teste: o Google Ads validou a alteração, mas nada mudou na conta.';
  const g = r.gads ?? c.gads; const cur = (['USD', 'BRL', 'EUR'].includes(g?.currency ?? '') ? g!.currency : 'USD') as Currency;
  const roas = field === 'target' && g?.target.kind === 'roas';
  const label = field === 'budget' ? 'Orçamento' : roas ? 'ROAS desejado' : 'CPA desejado';
  const val = r.value === null ? null : roas ? pct0(r.value * 100) : money(r.value, cur);
  if (r.readError) return `${label} enviado ao Google Ads, mas não deu para reler agora. Confira no próximo sync.`;
  const groups = field === 'target' && r.groups ? ` (campanha e ${r.groups} grupo${r.groups > 1 ? 's' : ''})` : '';
  return `${r.status === 'partial' && r.note ? r.note + ' ' : ''}${label} salvo no Google Ads${groups}. Valor que ficou lá: ${val ?? '—'}.`;
}

interface Props { screen: keyof typeof PICKERS; campaigns: CampaignRow[]; totals: Metrics; totalsRoiDays: RoiDays; showDomain?: boolean; showPlatform?: boolean }
type Sort = { k: MetricKey | 'name'; d: 'asc' | 'desc' };

function Toggle({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return <IconButton size="small" onClick={onClick} aria-label={label} aria-expanded={open} sx={{ width: 22, height: 22, borderRadius: 1.25, border: 0, bgcolor: open ? 'rgba(91,155,255,.14)' : 'rgba(255,255,255,.06)', color: open ? 'primary.light' : 'text.secondary' }}>
    <ChevronRightRoundedIcon sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none', transition: '.15s' }} /></IconButton>;
}

/** Campanha → Grupo/Conjunto → Criativo (inline) + 🌐 países em gaveta. Desktop = tabela, celular = cartões. */
export function CampaignTable({ screen, campaigns, totals, totalsRoiDays, showDomain = true, showPlatform = false }: Props) {
  const ms = usePicked(screen);
  const theme = useTheme(); const p = theme.pluto;
  const mobile = useMediaQuery(theme.breakpoints.down('md'));
  const [sort, setSort] = useState<Sort>({ k: 'spend', d: 'desc' });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [countries, setCountries] = useState<CampaignRow | null>(null);
  const [saved, setSaved] = useState('');
  // 0.18.20: edição na linha (Google Ads) — quem tem a permissão; Gestor/Gerente confirmam o código se passou de 15 min
  const { canEditGoogleAds, canEditMetaAds } = useAuth();
  const qc = useQueryClient();
  const { guard, dialog: mfaDialog } = useMfaStepUp();
  const gadsOn = campaigns.some((c) => c.platform === 'google' && c.gads !== undefined);
  const saveGads: GadsSave = async (c, field, value) => {
    const r = await guard(() => (field === 'budget' ? gadsApi.setBudget(c.id, value) : gadsApi.setTarget(c.id, value)));
    setSaved(savedMessage(c, field, r));
    await Promise.all([qc.invalidateQueries({ queryKey: ['campaigns'] }), qc.invalidateQueries({ queryKey: ['children'] })]);
  };
  // 0.18.24: pausar / ativar / excluir (menu à esquerda do nome)
  const runStatus: StatusSave = async (c, action, confirmName) => {
    const r = await guard(() => (action === 'REMOVE' ? gadsApi.removeCampaign(c.id, confirmName ?? '') : gadsApi.setStatus(c.id, action)));
    const verb = action === 'REMOVE' ? 'excluída' : action === 'PAUSED' ? 'pausada' : 'ativada';
    setSaved(r.status === 'validated' ? 'Modo de teste: o Google Ads validou, mas nada mudou na conta.' : `Campanha ${verb} no Google Ads${r.readError ? ' (confira no próximo sync)' : ''}: ${c.name}`);
    await qc.invalidateQueries({ queryKey: ['campaigns'] });
  };
  // 0.18.59: o mesmo na Meta, para campanha, conjunto e anúncio (0.18.61: todo usuário com o módulo Meta Ads)
  const runMeta: MetaRunRow = async (level, c, row, action, confirmName) => {
    const r = await guard(() => (action === 'DELETE' ? metaAdsApi.remove(level, c.id, row.id, confirmName ?? '') : metaAdsApi.setStatus(level, c.id, row.id, action)));
    const [label, g] = META_LABEL[level];
    const verb = action === 'DELETE' ? 'excluíd' : action === 'PAUSED' ? 'pausad' : 'ativad';
    setSaved(`${label} ${verb}${g} na Meta${r.readError ? ' (confira no próximo sync)' : ''}: ${row.name}`);
    await Promise.all([qc.invalidateQueries({ queryKey: ['campaigns'] }), qc.invalidateQueries({ queryKey: ['children'] })]);
  };
  const metaOn = canEditMetaAds ? runMeta : undefined;
  const statusMenu = (c: CampaignRow) => (gadsOn && canEditGoogleAds && c.platform === 'google' ? <CampaignStatusMenu c={c} onRun={runStatus} />
    : metaOn && c.platform === 'meta' ? <MetaStatusMenu level="campaign" name={c.name} sub={c.accountName} status={c.status === 'ENABLED' ? 'ACTIVE' : c.status} onRun={(a, n) => metaOn('campaign', c, c, a, n)} /> : null);
  const gadsCells = (c: CampaignRow) => gadsOn ? GADS_HEADERS.map(([f]) => <TableCell key={f} align="right" sx={{ whiteSpace: 'nowrap' }}><GadsCell c={c} field={f} canEdit={canEditGoogleAds} onSave={saveGads} /></TableCell>) : null;
  const extra = gadsOn ? GADS_HEADERS.length : 0;
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = useMemo(() => campaigns.slice().sort((a, b) => {
    const dir = sort.d === 'asc' ? 1 : -1;
    if (sort.k === 'name') return a.name.localeCompare(b.name) * dir;
    // null (ex.: ROI % sem gasto) vai sempre para o fim; -Infinity − -Infinity = NaN quebrava a ordenação
    const va = metricValue(a.metrics, a.roiDays, sort.k), vb = metricValue(b.metrics, b.roiDays, sort.k);
    if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
    return (va - vb) * dir;
  }), [campaigns, sort]);
  const head = (k: MetricKey | 'name', label: string, num = true) => (
    <TableCell key={k} align={num ? 'right' : 'left'} sortDirection={sort.k === k ? sort.d : false} sx={k === 'name' ? { position: 'sticky', left: 0, zIndex: 3 } : undefined}>
      <TableSortLabel active={sort.k === k} direction={sort.k === k ? sort.d : 'desc'} onClick={() => setSort({ k, d: sort.k === k && sort.d === 'desc' ? 'asc' : 'desc' })}>{label}</TableSortLabel>
    </TableCell>
  );
  const sub = (c: CampaignRow) => {
    const parts: ReactNode[] = [];
    // campanha sem domínio (custo em "Sem domínio"): no lugar do domínio, o seletor para definir (só Admin vê essas campanhas)
    if (c.noDomain) parts.push(<CampaignDomainSelect key="d" id={c.id} platform={c.platform} name={c.name} width={200} dense onSaved={setSaved} />);
    else if (showDomain) parts.push(<Link key="d" component={RouterLink} to={`/dominios/${encodeURIComponent(c.domain)}`} color="inherit" underline="hover">{domainLabel(c.domain)}</Link>);
    parts.push(c.accountName);
    if (showPlatform) parts.push(c.platform === 'google' ? 'Google Ads' : 'Meta Ads');
    if (c.status === 'PAUSED') parts.push('Pausada');
    if (c.status === 'REMOVED') parts.push('Excluída');
    return <Typography variant="caption" component="div" sx={c.noDomain ? { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, mt: 0.5 } : undefined}>{parts.map((x, i) => <Fragment key={i}>{i > 0 && ' · '}{x}</Fragment>)}</Typography>;
  };
  const globe = (c: CampaignRow) => <Tooltip title="Países da campanha"><IconButton size="small" onClick={() => setCountries(c)} aria-label="Países da campanha"><PublicRoundedIcon fontSize="small" /></IconButton></Tooltip>;
  const neg = (m: Metrics) => m.profit < 0 && m.spend > 0;
  const stickyCell = (bg: string, extra = {}) => ({ position: 'sticky', left: 0, zIndex: 1, bgcolor: bg, borderRight: `1px solid ${p.line}`, whiteSpace: 'normal', minWidth: { xs: 240, md: 380 }, maxWidth: 520, ...extra });

  if (mobile) {
    const mm = ms.filter((k) => k !== 'roi').slice(0, 6);
    const grid = (m: Metrics, r: RoiDays) => <Grid container spacing={1} sx={{ mt: 1.25 }}>{mm.map((k) => <Grid key={k} size={4}><Typography variant="caption" sx={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.05em' }}>{METRIC_DEFS[k].label}</Typography><Typography component="div" sx={{ fontWeight: 600, fontSize: 13.5 }}><MetricValue k={k} v={metricValue(m, r, k)} /></Typography></Grid>)}</Grid>;
    return (
      <Box>
        <Box sx={{ p: 1.75, bgcolor: p.panel2, borderBottom: 1, borderColor: 'divider' }}><Stack direction="row" sx={{ justifyContent: 'space-between' }} ><b>Total · {rows.length} campanhas</b><RoiChip v={totals.roi} /></Stack>{grid(totals, totalsRoiDays)}</Box>
        {rows.map((c) => (
          <Fragment key={c.id}>
            <Box sx={{ p: 1.75, borderBottom: 1, borderColor: 'divider', boxShadow: neg(c.metrics) ? `inset 3px 0 0 ${p.neg}` : 'none' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }} >{statusMenu(c)}<Toggle open={open.has(c.id)} onClick={() => toggle(c.id)} label="Abrir" /><Box sx={{ flex: 1, minWidth: 0 }}><Typography sx={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{c.name}</Typography>{sub(c)}<CampaignMarkers c={c} /></Box><RoiChip v={c.metrics.roi} />{globe(c)}</Stack>
              {grid(c.metrics, c.roiDays)}
              {gadsOn && c.gads && (
                <Grid container spacing={1} sx={{ mt: 1 }}>{GADS_HEADERS.map(([f, label]) => <Grid key={f} size={4}><Typography variant="caption" sx={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</Typography><Typography component="div" sx={{ fontWeight: 600, fontSize: 13.5 }}><GadsCell c={c} field={f} canEdit={canEditGoogleAds} onSave={saveGads} /></Typography></Grid>)}</Grid>
              )}
            </Box>
            {open.has(c.id) && <Children c={c} ms={ms} grid={grid} meta={metaOn} />}
          </Fragment>
        ))}
        {!rows.length && <Typography variant="caption" sx={{ p: 4, display: 'block', textAlign: 'center' }}>Nenhuma campanha para os filtros atuais.</Typography>}
        {countries && <CountryDrawer c={countries} onClose={() => setCountries(null)} />}
        {mfaDialog}
        <Snackbar open={!!saved} autoHideDuration={6000} onClose={() => setSaved('')} message={saved} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
      </Box>
    );
  }
  return (
    <>
      <TableContainer>
        <Table size="medium">
          <TableHead><TableRow>{head('name', 'Campanha', false)}{gadsOn && GADS_HEADERS.map(([f, label]) => <TableCell key={f} align="right" sx={{ whiteSpace: 'nowrap' }}>{label}</TableCell>)}{ms.map((k) => head(k, METRIC_DEFS[k].label))}</TableRow></TableHead>
          <TableBody>
            <TableRow sx={{ '& td': { bgcolor: p.panel2, fontWeight: 600 } }}><TableCell sx={stickyCell(p.panel2)}>Total · {rows.length} campanhas</TableCell>{gadsOn && GADS_HEADERS.map(([f]) => <TableCell key={f} />)}{ms.map((k) => <TableCell key={k} align="right"><MetricValue k={k} v={metricValue(totals, totalsRoiDays, k)} /></TableCell>)}</TableRow>
            {rows.map((c) => (
              <Fragment key={c.id}>
                <TableRow>
                  <TableCell sx={stickyCell(p.panel, neg(c.metrics) ? { boxShadow: `inset 3px 0 0 ${p.neg}` } : {})}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }} >{statusMenu(c)}<Toggle open={open.has(c.id)} onClick={() => toggle(c.id)} label={c.platform === 'google' ? 'Ver grupos' : 'Ver conjuntos'} /><Box sx={{ flex: 1, minWidth: 0 }}>{c.name}{sub(c)}<CampaignMarkers c={c} /></Box>{globe(c)}</Stack>
                  </TableCell>
                  {gadsCells(c)}
                  {ms.map((k) => <TableCell key={k} align="right"><MetricValue k={k} v={metricValue(c.metrics, c.roiDays, k)} /></TableCell>)}
                </TableRow>
                {open.has(c.id) && <Children c={c} ms={ms} gads={gadsOn ? { canEdit: canEditGoogleAds, onSave: saveGads } : undefined} meta={metaOn} />}
              </Fragment>
            ))}
            {!rows.length && <TableRow><TableCell colSpan={ms.length + 1 + extra} align="center" sx={{ py: 4, color: 'text.disabled' }}>Nenhuma campanha para os filtros atuais.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>
      {countries && <CountryDrawer c={countries} onClose={() => setCountries(null)} />}
      {mfaDialog}
      <Snackbar open={!!saved} autoHideDuration={6000} onClose={() => setSaved('')} message={saved} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </>
  );
}

/** Busca grupos/conjuntos e criativos só quando a campanha é aberta. */
function Children({ c, ms, grid, gads, meta }: { c: CampaignRow; ms: MetricKey[]; grid?: (m: Metrics, r: RoiDays) => ReactNode; gads?: { canEdit: boolean; onSave: GadsSave }; meta?: MetaRunRow }) {
  const { pluto: p } = useTheme();
  const { data, isLoading } = useCampaignChildren(c.platform, c.id, true);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [l1, l2] = c.platform === 'google' ? ['Ad Group', 'Creative'] : ['Ad Set', 'Ad'];
  if (isLoading || !data) return grid ? <Typography variant="caption" sx={{ p: 1.5, pl: 4, display: 'block', bgcolor: p.rowL1 }}>Carregando…</Typography>
    : <TableRow><TableCell colSpan={ms.length + 1 + (gads ? GADS_HEADERS.length : 0)} sx={{ bgcolor: p.rowL1, pl: 4, color: 'text.disabled' }}>Carregando…</TableCell></TableRow>;
  // 0.18.20: na linha do grupo, a meta do grupo (editar manda o valor para a campanha e todos os grupos, igual)
  const groupCells = (r: ChildRow) => gads ? GADS_HEADERS.map(([f]) => <TableCell key={f} align="right" sx={{ whiteSpace: 'nowrap' }}>
    {f === 'target' ? <GadsCell c={c} field="target" canEdit={gads.canEdit} onSave={gads.onSave} groupValue={c.gads?.target.kind === 'roas' ? r.gadsTarget?.roas ?? null : r.gadsTarget?.cpa ?? null} /> : null}</TableCell>) : null;
  const blankCells = () => gads ? GADS_HEADERS.map(([f]) => <TableCell key={f} />) : null;
  const cells = (r: ChildRow) => ms.map((k) => <TableCell key={k} align="right"><MetricValue k={k} v={metricValue(r.metrics, r.roiDays, k)} /></TableCell>);
  // 0.18.59 · Meta: menu pausar/ativar/excluir e situação do conjunto/anúncio
  const isMeta = c.platform === 'meta';
  const menu = (level: MetaLevel, r: ChildRow) => meta && isMeta ? <MetaStatusMenu level={level} name={r.name} sub={c.name} status={r.status} onRun={(a, n) => meta(level, c, r, a, n)} size={24} /> : null;
  const stLabel = (r: ChildRow) => {
    if (!isMeta) return null;
    const st = metaState(r.status);
    return st === 'paused' ? ' · Pausado' : st === 'removed' ? ' · Excluído' : st === 'inherited' ? (r.status === 'ADSET_PAUSED' ? ' · Conjunto pausado' : ' · Campanha pausada') : null;
  };
  const name = (bg: string, pl: number) => ({ position: 'sticky' as const, left: 0, zIndex: 1, bgcolor: bg, borderRight: `1px solid ${p.line}`, whiteSpace: 'normal', pl });
  return (
    <>
      {data.groups.map((g) => (
        <Fragment key={g.id}>
          {grid ? (
            <Box sx={{ p: 1.5, pl: 3, bgcolor: p.rowL1, borderBottom: 1, borderColor: 'divider' }}><Stack direction="row" spacing={1} sx={{ alignItems: 'center' }} >{menu('adset', g)}<Toggle open={open.has(g.id)} onClick={() => toggle(g.id)} label="Ver criativos" /><Typography sx={{ flex: 1 }}>{g.name}{stLabel(g) && <Typography component="span" variant="caption">{stLabel(g)}</Typography>}</Typography><RoiChip v={g.metrics.roi} /></Stack>{grid(g.metrics, g.roiDays)}</Box>
          ) : (
            <TableRow sx={{ '& td': { bgcolor: p.rowL1 } }}><TableCell sx={name(p.rowL1, 3.5)}><Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }} >{menu('adset', g)}<Toggle open={open.has(g.id)} onClick={() => toggle(g.id)} label="Ver criativos" /><Box>{g.name}<Typography variant="caption" component="div" sx={{ fontFamily: p.mono, fontSize: 11 }}>{l1} {g.id}{stLabel(g)}</Typography></Box></Stack></TableCell>{groupCells(g)}{cells(g)}</TableRow>
          )}
          {open.has(g.id) && g.ads.map((a) => grid
            ? <Box key={a.id} sx={{ p: 1.5, pl: 5, bgcolor: p.rowL2, borderBottom: 1, borderColor: 'divider' }}><Stack direction="row" spacing={1} sx={{ alignItems: 'center' }} >{menu('ad', a)}<Box sx={{ flex: 1 }}><Typography>{a.name}{stLabel(a) && <Typography component="span" variant="caption">{stLabel(a)}</Typography>}</Typography><Markers list={a.markers} /></Box><RoiChip v={a.metrics.roi} /></Stack>{grid(a.metrics, a.roiDays)}</Box>
            : <TableRow key={a.id} sx={{ '& td': { bgcolor: p.rowL2, fontSize: 12.5 } }}><TableCell sx={name(p.rowL2, meta && isMeta ? 4 : 7)}><Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }} >{menu('ad', a)}<Box>{a.name}<Typography variant="caption" component="div" sx={{ fontFamily: p.mono, fontSize: 11 }}>{l2} {a.id}{stLabel(a)}</Typography><Markers list={a.markers} /></Box></Stack></TableCell>{blankCells()}{cells(a)}</TableRow>)}
        </Fragment>
      ))}
    </>
  );
}
