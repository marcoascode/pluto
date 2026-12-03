import { useAgencyNotifications } from '@/hooks/queries';
import { Avatar, Badge, Box, Collapse, IconButton, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { usePrefs } from '@/context/PrefsContext';
import { initials } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { Logo } from '@/components/ui/Logo';
import { NAV_ADMIN, NAV_MAIN, isActive, type NavItem } from './nav';

const subHead = { px: 1.25, mt: 1, mb: 0.25, fontSize: 10, letterSpacing: '.06em', textTransform: 'uppercase', opacity: 0.75 } as const;

const Head = ({ children, mini }: { children: string; mini: boolean }) => (mini ? null : <ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: '28px', mt: 1.5, fontSize: 10.5, letterSpacing: '.09em', textTransform: 'uppercase', fontWeight: 600, color: 'text.disabled', px: 1.25 }}>{children}</ListSubheader>);

export function Sidebar({ mini, onNavigate }: { mini: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const { user, isAdmin, canFinance, can, canMetaCampaigns, canCashflow, canAgency } = useAuth();
  const { prefs, update } = usePrefs();
  // 0.18.44 · avisos não lidos da Agência (atualiza a cada minuto)
  const { data: notes } = useAgencyNotifications(true, !!canAgency);
  const badgeOf = (it: NavItem) => (it.badge === 'agencyNotifications' ? notes?.unread ?? 0 : 0);
  const badgeColor = notes?.unreadCritical ? 'error' : 'warning';
  const [adminOpen, setAdminOpen] = useState(true);
  const open = adminOpen || ['/admin', '/finance', '/fluxo-caixa', '/faturas'].some((p) => pathname.startsWith(p));
  const gestor = user?.role === 'gestor';
  const admGroups = NAV_ADMIN.map((g) => ({ ...g, items: g.finance ? g.items.filter((it) => isAdmin || canFinance || (gestor && it.manager)) : g.cashflow ? (canCashflow ? g.items : []) : isAdmin ? g.items : [] })).filter((g) => g.items.length);
  const visible = (it: NavItem) => (!it.cap || can(it.cap)) && (!it.metaCampaigns || canMetaCampaigns) && (!it.cashflow || canCashflow) && (!it.agency || canAgency) && (!it.gerente || user?.role === 'gerente');
  const mainGroups = NAV_MAIN.map((g) => ({ ...g, items: g.items.filter(visible), subs: (g.subs ?? []).map((sg) => ({ ...sg, items: sg.items.filter(visible) })).filter((sg) => sg.items.length) }))
    .filter((g) => g.items.length || g.subs.length);
  const item = (it: NavItem) => (
    <Tooltip key={it.to} title={mini ? it.label : ''} placement="right">
      <ListItemButton component={NavLink} to={it.to} selected={isActive(pathname, it.to)} onClick={onNavigate} sx={{ mb: 0.25, justifyContent: mini ? 'center' : 'flex-start' }}>
        <ListItemIcon>{badgeOf(it) ? <Badge badgeContent={badgeOf(it)} color={badgeColor} max={99}>{it.icon}</Badge> : it.icon}</ListItemIcon>{!mini && <ListItemText primary={it.label} slotProps={{ primary: { sx: { fontSize: 13.5 } } }} />}
      </ListItemButton>
    </Tooltip>
  );
  return (
    <Stack sx={{ height: '100%' }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', justifyContent: mini ? 'center' : 'flex-start', px: mini ? 0 : 2.25, pt: 2.25, pb: 1.75 }}>
        {/* menu recolhido: a versão fica no tooltip do logo */}
        <Tooltip title={mini ? `Pluto Mídia v${__APP_VERSION__}` : ''} placement="right"><Box sx={{ display: 'flex' }}><Logo /></Box></Tooltip>
        {!mini && <Box><Typography sx={{ fontFamily: 'Sora', fontWeight: 700, fontSize: 16.5, lineHeight: 1.2 }}>Pluto Mídia</Typography><Typography variant="caption" sx={{ fontSize: 10.5 }}>Media Intelligence<Box component="span" aria-label={`Versão do painel: ${__APP_VERSION__}`}> · v{__APP_VERSION__}</Box></Typography></Box>}
      </Stack>
      <List sx={{ flex: 1, overflowY: 'auto', px: 1.25, pt: 0 }}>
        {mainGroups.map((g, i) => (
          <Box key={i}>
            {g.title && <Head mini={mini}>{g.title}</Head>}
            {g.items.map(item)}
            {g.subs.map((sg) => <Box key={sg.title}>{!mini && <Typography variant="caption" component="div" sx={subHead}>{sg.title}</Typography>}{sg.items.map(item)}</Box>)}
          </Box>
        ))}
        {/* 0.18.12: Finanças fica dentro de Administração (sócios e gestores veem só o que podem abrir) */}
        {admGroups.length > 0 && (
          <>
            <ListItemButton onClick={() => setAdminOpen(!open)} sx={{ mt: 1.5, justifyContent: mini ? 'center' : 'space-between' }} aria-expanded={open}>
              {!mini && <Typography sx={{ fontSize: 10.5, letterSpacing: '.09em', textTransform: 'uppercase', fontWeight: 600, color: 'text.disabled' }}>Administração</Typography>}
              <ExpandMoreRoundedIcon fontSize="small" sx={{ transform: open ? 'none' : 'rotate(-90deg)', transition: '.15s', color: 'text.disabled' }} />
            </ListItemButton>
            <Collapse in={open}>{admGroups.map((g) => <Box key={g.title}>{!mini && <Typography variant="caption" component="div" sx={subHead}>{g.title}</Typography>}{g.items.map(item)}</Box>)}</Collapse>
          </>
        )}
      </List>
      {user && (
        <Stack direction={mini ? 'column' : 'row'} spacing={1.25} sx={{ alignItems: 'center', borderTop: 1, borderColor: 'divider', p: 1.5 }}>
          <Avatar sx={{ width: 30, height: 30, fontSize: 12, fontWeight: 600, background: 'linear-gradient(135deg,#2f6fe0,#1b3f86)', color: '#fff' }}>{initials(user.name)}</Avatar>
          {!mini && <Box sx={{ flex: 1, minWidth: 0 }}><Typography noWrap sx={{ fontSize: 12.5 }}>{user.name}</Typography><Typography variant="caption" noWrap component="div">{ROLE_LABEL[user.role] ?? user.role}</Typography></Box>}
          {onNavigate === undefined && <IconButton size="small" onClick={() => update({ sideMini: !prefs.sideMini })} aria-label={mini ? 'Expandir menu' : 'Recolher menu'}>{mini ? <ChevronRightRoundedIcon fontSize="small" /> : <ChevronLeftRoundedIcon fontSize="small" />}</IconButton>}
        </Stack>
      )}
    </Stack>
  );
}
