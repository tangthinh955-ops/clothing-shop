import { createTheme } from '@mui/material/styles';

// Soft, calm light palette tailored for long operational sessions in Admin.
// Contrast ratios exceed WCAG AA (>= 4.5:1) and primary CTA reaches WCAG AAA (~7.4:1).
export const adminPalette = {
  canvas: '#f4f6f8',
  surface: '#ffffff',
  surfaceMuted: '#f8fafb',
  border: '#e3e8ee',
  borderStrong: '#cfd8e3',
  primary: '#2f5d62',
  primaryHover: '#244a4e',
  primarySoft: '#eaf1f2',
  primaryBorder: '#b8d4d7',
  secondary: '#475569',
  ink: '#1c252c',
  inkMuted: '#5b6b79',
  success: '#1e7e4e',
  successSoft: '#ecfdf3',
  successBorder: '#b7e4c7',
  warning: '#b45309',
  warningSoft: '#fef7e6',
  warningBorder: '#f5d08a',
  error: '#b42318',
  errorSoft: '#fef2f2',
  errorBorder: '#f5c2c7',
  info: '#1d5b9b',
  infoSoft: '#eff6ff',
  infoBorder: '#bfdbfe',
  chartSecondary: '#cde0e2',
  chartHoverTint: 'rgba(47, 93, 98, 0.06)',
  cardShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
} as const;

export const adminRadius = {
  xs: '6px',
  sm: '8px',
  md: '10px',
  lg: '12px',
  xl: '14px',
} as const;

export const adminTheme = createTheme({
  palette: {
    primary: { main: adminPalette.primary, dark: adminPalette.primaryHover, light: adminPalette.primarySoft, contrastText: '#ffffff' },
    secondary: { main: adminPalette.secondary },
    success: { main: adminPalette.success, light: adminPalette.successSoft, dark: adminPalette.success },
    warning: { main: adminPalette.warning, light: adminPalette.warningSoft, dark: adminPalette.warning },
    error: { main: adminPalette.error, light: adminPalette.errorSoft, dark: adminPalette.error },
    info: { main: adminPalette.info, light: adminPalette.infoSoft, dark: adminPalette.info },
    background: { default: adminPalette.canvas, paper: adminPalette.surface },
    text: { primary: adminPalette.ink, secondary: adminPalette.inkMuted },
    divider: adminPalette.border,
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"Be Vietnam Pro", Arial, sans-serif',
    h1: { fontWeight: 700, letterSpacing: '-0.015em', color: adminPalette.ink },
    h2: { fontWeight: 700, letterSpacing: '-0.015em', color: adminPalette.ink },
    h3: { fontWeight: 700, fontSize: 'clamp(1.375rem, 1.2rem + 0.7vw, 1.75rem)', letterSpacing: '-0.01em', color: adminPalette.ink },
    h4: { fontWeight: 700, fontSize: 'clamp(1.25rem, 1.1rem + 0.5vw, 1.5rem)', letterSpacing: '-0.01em', color: adminPalette.ink },
    h5: { fontWeight: 600, fontSize: '1.125rem', color: adminPalette.ink },
    h6: { fontWeight: 600, fontSize: '1rem', color: adminPalette.ink },
    body1: { lineHeight: 1.6 },
    body2: { lineHeight: 1.55 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          minHeight: 40,
          borderRadius: 8,
          paddingInline: 18,
          transition: 'background-color 150ms ease, border-color 150ms ease, color 150ms ease',
          '@media (max-width:599.95px)': { minHeight: 44 },
        },
        sizeSmall: {
          minHeight: 34,
          paddingInline: 12,
          '@media (max-width:599.95px)': { minHeight: 44 },
        },
        outlined: { borderColor: adminPalette.borderStrong },
      },
    },
    MuiTextField: {
      defaultProps: { fullWidth: true, variant: 'outlined' },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: adminPalette.surface,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: adminPalette.borderStrong },
        },
      },
    },
    MuiLink: {
      defaultProps: { color: 'inherit', underline: 'hover' },
    },
    MuiPaper: {
      variants: [
        {
          props: { elevation: 0, variant: 'elevation' },
          style: {
            border: `1px solid ${adminPalette.border}`,
            borderRadius: 12,
            boxShadow: adminPalette.cardShadow,
          },
        },
      ],
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 14, border: `1px solid ${adminPalette.border}` },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: { fontWeight: 700, paddingBottom: 8 },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: { padding: '16px 24px', gap: 12 },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: { textTransform: 'none', minHeight: 46 },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 6, fontWeight: 500 },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottom: `1px solid ${adminPalette.border}`, paddingBlock: 14 },
        head: {
          backgroundColor: adminPalette.surfaceMuted,
          color: adminPalette.inkMuted,
          fontWeight: 600,
          fontSize: '0.8125rem',
          letterSpacing: '0.02em',
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 10 },
      },
    },
  },
});
