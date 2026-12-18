import { SvgIcon, type SvgIconProps } from '@mui/material';

// The app uses a compact set of thin-stroke SVG icons instead of pulling in @mui/icons-material.
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function MenuIcon(props: SvgIconProps) {
  return <SvgIcon {...props}><path {...stroke} d="M4 7h16M4 12h16M4 17h16" /></SvgIcon>;
}

export function SearchIcon(props: SvgIconProps) {
  return <SvgIcon {...props}><circle {...stroke} cx="11" cy="11" r="6.5" /><path {...stroke} d="m16 16 4.5 4.5" /></SvgIcon>;
}

export function ExpandIcon(props: SvgIconProps) {
  return <SvgIcon {...props}><path {...stroke} d="m6 9 6 6 6-6" /></SvgIcon>;
}

export function CloseIcon(props: SvgIconProps) {
  return <SvgIcon {...props}><path {...stroke} d="M6 6l12 12M18 6 6 18" /></SvgIcon>;
}

export function CartIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M3.5 4.5h1.8a.8.8 0 0 1 .8.7l.5 2.3m0 0 1.4 7.2a1.4 1.4 0 0 0 1.4 1.1h5.9a1.4 1.4 0 0 0 1.4-1.1l1.2-6.1a.7.7 0 0 0-.7-.9H6.6m3.4 11.2a1.2 1.2 0 1 1-2.4 0m2.4 0a1.2 1.2 0 1 0-2.4 0m7.4 0a1.2 1.2 0 1 1-2.4 0m2.4 0a1.2 1.2 0 1 0-2.4 0" />
  </SvgIcon>;
}

export function DashboardIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <rect {...stroke} x="3.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect {...stroke} x="13.5" y="3.5" width="7" height="4.5" rx="1.2" />
    <rect {...stroke} x="13.5" y="11" width="7" height="9.5" rx="1.2" />
    <rect {...stroke} x="3.5" y="13.5" width="7" height="7" rx="1.2" />
  </SvgIcon>;
}

export function OrdersIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v15.5l-2.5-1.7-2.5 1.7-2.5-1.7-2.5 1.7-2.5-1.7L4.5 20.5V5A1.5 1.5 0 0 1 6 3.5Z" />
    <path {...stroke} d="M8.5 8.5h7M8.5 12.5h5" />
  </SvgIcon>;
}

export function ProductsIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M12 3.5 20 7.7v8.6L12 20.5 4 16.3V7.7L12 3.5Z" />
    <path {...stroke} d="M12 12v8.5M12 12 4 7.7M12 12l8-4.3" />
  </SvgIcon>;
}

export function CategoriesIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.2l1.8 2h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z" />
  </SvgIcon>;
}

export function InventoryIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M3.5 9.5 12 4l8.5 5.5V19.5h-17V9.5Z" />
    <path {...stroke} d="M8 19.5v-6h8v6M8 16.5h8" />
  </SvgIcon>;
}

export function SettingsIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M4 7h4m4 0h8M4 12h10m4 0h2M4 17h6m4 0h6" />
    <circle {...stroke} cx="10" cy="7" r="2" />
    <circle {...stroke} cx="16" cy="12" r="2" />
    <circle {...stroke} cx="12" cy="17" r="2" />
  </SvgIcon>;
}

export function LogoutIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M10 4.5H5.5A1.5 1.5 0 0 0 4 6v12a1.5 1.5 0 0 0 1.5 1.5H10" />
    <path {...stroke} d="M14.5 16l4-4-4-4M18.5 12H9.5" />
  </SvgIcon>;
}

export function StorefrontIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M4.5 9.5 6 4.5h12l1.5 5M5.5 9.5V19.5h13V9.5" />
    <path {...stroke} d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
  </SvgIcon>;
}

export function PlusIcon(props: SvgIconProps) {
  return <SvgIcon {...props}><path {...stroke} d="M12 5v14M5 12h14" /></SvgIcon>;
}

export function RefreshIcon(props: SvgIconProps) {
  return <SvgIcon {...props}>
    <path {...stroke} d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" />
    <path {...stroke} d="M19.5 4.5V9H15" />
  </SvgIcon>;
}
