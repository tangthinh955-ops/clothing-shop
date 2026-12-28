import { Box, Paper, Stack, Typography } from '@mui/material';
import { Link } from 'react-router';
import { adminPalette } from '../../../../theme/adminTheme';

type Tone = 'primary' | 'info' | 'warning' | 'error';

const toneMap: Record<Tone, { dot: string; bg: string }> = {
  primary: { dot: adminPalette.primary, bg: adminPalette.primarySoft },
  info: { dot: adminPalette.info, bg: adminPalette.infoSoft },
  warning: { dot: adminPalette.warning, bg: adminPalette.warningSoft },
  error: { dot: adminPalette.error, bg: adminPalette.errorSoft },
};

interface Props {
  label: string;
  value: string;
  caption: string;
  tone?: Tone;
  to?: string;
}

export function StatCard({ label, value, caption, tone = 'primary', to }: Props) {
  const colors = toneMap[tone];
  const baseSx = { p: 2.5, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 } as const;
  const content = <>
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: colors.dot, boxShadow: `0 0 0 4px ${colors.bg}`, flexShrink: 0 }} />
      <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>{label}</Typography>
    </Stack>
    <Typography sx={{
      fontSize: { xs: '1.375rem', sm: '1.5rem' },
      fontWeight: 700,
      lineHeight: 1.25,
      color: 'text.primary',
      fontVariantNumeric: 'tabular-nums',
      overflowWrap: 'anywhere',
    }}>
      {value}
    </Typography>
    <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.8125rem' }}>{caption}</Typography>
  </>;

  if (to) {
    return <Paper
      component={Link}
      to={to}
      elevation={0}
      sx={{
        ...baseSx,
        textDecoration: 'none',
        color: 'inherit',
        cursor: 'pointer',
        border: `1px solid ${adminPalette.border}`,
        transition: 'border-color 150ms ease, box-shadow 150ms ease',
        '&:hover': { borderColor: adminPalette.primary },
        '&:focus-visible': { outline: `2px solid ${adminPalette.primary}`, outlineOffset: '2px' },
      }}
    >
      {content}
    </Paper>;
  }

  return <Paper elevation={0} sx={baseSx}>
    {content}
  </Paper>;
}
