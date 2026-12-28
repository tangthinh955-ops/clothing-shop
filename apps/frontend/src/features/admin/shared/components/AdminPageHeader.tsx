import { Box, Button, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface Props {
  title: string;
  subtitle?: string;
  backTo?: string;
  backLabel?: string;
  actions?: ReactNode;
}

export function AdminPageHeader({ title, subtitle, backTo, backLabel, actions }: Props) {
  return <Stack spacing={0.5}>
    {backTo && backLabel && (
      <Button
        component={Link}
        to={backTo}
        variant="text"
        size="small"
        sx={{ alignSelf: 'flex-start', px: 0, mb: 0.5 }}
      >
        {backLabel}
      </Button>
    )}
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      useFlexGap
      sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'flex-start' }, gap: 2 }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography component="h1" variant="h3" sx={{ overflowWrap: 'anywhere' }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && <Box sx={{ flexShrink: 0 }}>{actions}</Box>}
    </Stack>
  </Stack>;
}
