import { Box, Paper, Typography } from '@mui/material';
import type { ReactNode } from 'react';

interface Props {
  message: string;
  action?: ReactNode;
}

export function AdminEmptyState({ message, action }: Props) {
  return (
    <Paper elevation={0} sx={{ p: { xs: 3, sm: 4 }, textAlign: 'center' }}>
      <Typography color="text.secondary">{message}</Typography>
      {action && <Box sx={{ mt: 2 }}>{action}</Box>}
    </Paper>
  );
}
