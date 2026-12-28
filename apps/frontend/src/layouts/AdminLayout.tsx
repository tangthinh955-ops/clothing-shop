import { Alert, Box, Button, Divider, Drawer, IconButton, Link, Stack, ThemeProvider, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink, Outlet, useLocation, useNavigate } from 'react-router';
import { authApi, type User } from '../features/auth/api/auth.api';
import { ApiError } from '../shared/api/client';
import { SHOP_NAME } from '../shared/shop';
import {
  CategoriesIcon, CloseIcon, DashboardIcon, InventoryIcon, LogoutIcon, MenuIcon, OrdersIcon, ProductsIcon, SettingsIcon, StorefrontIcon,
} from '../shared/ui/icons';
import { adminPalette, adminTheme } from '../theme/adminTheme';
import { ADMIN_NAV_ITEMS, isAdminNavActive, resolveAdminSectionTitle, type AdminNavIcon } from './admin/adminNav';

const SIDEBAR_WIDTH = 252;

function NavGlyph({ icon }: { icon: AdminNavIcon }) {
  const sx = { fontSize: 20, flexShrink: 0 };
  if (icon === 'dashboard') return <DashboardIcon sx={sx} />;
  if (icon === 'orders') return <OrdersIcon sx={sx} />;
  if (icon === 'products') return <ProductsIcon sx={sx} />;
  if (icon === 'categories') return <CategoriesIcon sx={sx} />;
  if (icon === 'inventory') return <InventoryIcon sx={sx} />;
  return <SettingsIcon sx={sx} />;
}

function SidebarNav({ pathname, onNavigate, navLabel }: {
  pathname: string;
  onNavigate?: () => void;
  navLabel: string;
}) {
  return <Stack component="nav" aria-label={navLabel} spacing={0.5} sx={{ px: 1.5, py: 2, flex: 1 }}>
    {ADMIN_NAV_ITEMS.map((item) => {
      const active = isAdminNavActive(item, pathname);
      return <Link
        key={item.to}
        component={RouterLink}
        to={item.to}
        onClick={onNavigate}
        underline="none"
        aria-current={active ? 'page' : undefined}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: 1.75,
          minHeight: 44,
          borderRadius: '9px',
          fontSize: '0.9375rem',
          fontWeight: active ? 600 : 500,
          color: active ? adminPalette.primary : adminPalette.inkMuted,
          bgcolor: active ? adminPalette.primarySoft : 'transparent',
          position: 'relative',
          transition: 'background-color 150ms ease, color 150ms ease',
          '&::before': active ? {
            content: '""',
            position: 'absolute',
            left: 0,
            top: 8,
            bottom: 8,
            width: 3,
            borderRadius: '2px',
            bgcolor: adminPalette.primary,
          } : undefined,
          '&:hover': {
            bgcolor: active ? adminPalette.primarySoft : adminPalette.canvas,
            color: active ? adminPalette.primary : adminPalette.ink,
          },
        }}
      >
        <NavGlyph icon={item.key} />
        <Box component="span">{item.label}</Box>
      </Link>;
    })}
  </Stack>;
}

function SidebarBrand({ trailing }: { trailing?: ReactNode }) {
  return <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2.25, minHeight: 64 }}>
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
      <Link component={RouterLink} to="/admin" underline="none"
        sx={{ fontSize: 18, fontWeight: 700, letterSpacing: '.08em', color: adminPalette.ink, whiteSpace: 'nowrap' }}>
        {SHOP_NAME.toUpperCase()}
      </Link>
      <Box component="span" sx={{
        px: 1, py: 0.25, borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600,
        bgcolor: adminPalette.primarySoft, color: adminPalette.primary,
      }}>
        Admin
      </Box>
    </Stack>
    {trailing}
  </Stack>;
}

function SidebarFooter({ user, signingOut, onLogout, onNavigate }: {
  user: User;
  signingOut: boolean;
  onLogout: () => void;
  onNavigate?: () => void;
}) {
  return <Box sx={{ px: 2, py: 2, borderTop: 1, borderColor: 'divider' }}>
    <Box sx={{ mb: 1.5, minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.primary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {user.name}
      </Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {user.email}
      </Typography>
    </Box>
    <Stack spacing={1}>
      <Button component={RouterLink} to="/" onClick={onNavigate} variant="outlined" size="small" fullWidth
        startIcon={<StorefrontIcon sx={{ fontSize: 18 }} />} sx={{ justifyContent: 'flex-start' }}>
        Xem cửa hàng
      </Button>
      <Button type="button" variant="text" color="inherit" size="small" fullWidth disabled={signingOut}
        startIcon={<LogoutIcon sx={{ fontSize: 18 }} />} onClick={onLogout}
        sx={{ justifyContent: 'flex-start', color: 'text.secondary' }}>
        {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
      </Button>
    </Stack>
  </Box>;
}

export function AdminLayout({ user }: { user: User }) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const sectionTitle = resolveAdminSectionTitle(location.pathname);

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      await authApi.logout();
      queryClient.clear();
      void navigate('/login', { replace: true });
    } catch (cause: unknown) {
      setLogoutError(cause instanceof ApiError ? cause.message : 'Chưa đăng xuất được. Vui lòng thử lại.');
    } finally {
      setSigningOut(false);
    }
  }

  return <ThemeProvider theme={adminTheme}>
    <Box sx={{
      display: 'flex',
      minHeight: '100vh',
      bgcolor: 'background.default',
      color: 'text.primary',
      '& a:focus-visible, & button:focus-visible, & [role="button"]:focus-visible': {
        outline: `2px solid ${adminPalette.primary}`,
        outlineOffset: '2px',
      },
    }}>
      <a className="skip-link" href="#main-content">Đến nội dung chính</a>

      <Box component="aside" sx={{
        display: { xs: 'none', md: 'flex' },
        flexDirection: 'column',
        width: SIDEBAR_WIDTH,
        flexShrink: 0,
        position: 'sticky',
        top: 0,
        height: '100vh',
        bgcolor: 'background.paper',
        borderRight: 1,
        borderColor: 'divider',
      }}>
        <SidebarBrand />
        <Divider />
        <SidebarNav pathname={location.pathname} navLabel="Điều hướng quản trị" />
        <SidebarFooter user={user} signingOut={signingOut} onLogout={() => { void handleLogout(); }} />
      </Box>

      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Menu quản trị',
            sx: { width: 'min(280px, 85vw)', bgcolor: 'background.paper', display: 'flex', flexDirection: 'column' },
          },
        }}
      >
        <SidebarBrand trailing={
          <IconButton aria-label="Đóng menu quản trị" edge="end" color="inherit" onClick={() => setMobileOpen(false)}>
            <CloseIcon />
          </IconButton>
        } />
        <Divider />
        <SidebarNav pathname={location.pathname} navLabel="Menu quản trị" onNavigate={() => setMobileOpen(false)} />
        <SidebarFooter user={user} signingOut={signingOut} onLogout={() => { void handleLogout(); }} onNavigate={() => setMobileOpen(false)} />
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Box component="header" sx={{
          position: 'sticky',
          top: 0,
          zIndex: 'appBar',
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
          px: { xs: 2, sm: 3, md: 4 },
        }}>
          <Stack direction="row" sx={{ alignItems: 'center', minHeight: 64, gap: 1.5 }}>
            <IconButton aria-label="Mở menu quản trị" edge="start" color="inherit"
              onClick={() => setMobileOpen(true)} sx={{ display: { md: 'none' } }}>
              <MenuIcon />
            </IconButton>
            <Typography sx={{ fontWeight: 600, fontSize: '1rem', color: 'text.primary', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sectionTitle}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ ml: 'auto', alignItems: 'center', flexShrink: 0 }}>
              <Button component={RouterLink} to="/account" variant="text" size="small" color="inherit"
                sx={{ display: { xs: 'none', sm: 'inline-flex' }, color: 'text.secondary' }}>
                {user.name}
              </Button>
              <Button type="button" variant="outlined" size="small" color="inherit" disabled={signingOut}
                onClick={() => { void handleLogout(); }} sx={{ display: { xs: 'inline-flex', md: 'none' } }}>
                {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
              </Button>
            </Stack>
          </Stack>
        </Box>

        <Box component="main" id="main-content" sx={{
          flex: 1,
          minWidth: 0,
          px: { xs: 2, sm: 3, md: 4 },
          py: { xs: 3, md: 4 },
        }}>
          <Box sx={{ maxWidth: 1200, mx: 'auto', width: '100%', minWidth: 0 }}>
            {logoutError && <Alert severity="error" sx={{ mb: 2.5 }}>{logoutError}</Alert>}
            <Outlet />
          </Box>
        </Box>
      </Box>
    </Box>
  </ThemeProvider>;
}
