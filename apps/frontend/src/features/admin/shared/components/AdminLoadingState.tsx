import { Box, Paper, Skeleton, Stack, Typography } from '@mui/material';
import { adminRadius } from '../../../../theme/adminTheme';

interface Props {
  label: string;
  variant?: 'table' | 'cards' | 'detail';
  rows?: number;
}

export function AdminLoadingState({ label, variant = 'table', rows = 4 }: Props) {
  return (
    <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography role="status" variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {label}
      </Typography>

      {variant === 'table' && (
        <Stack spacing={1.25}>
          {Array.from({ length: rows }, (_, index) => (
            <Skeleton
              key={index}
              variant="rounded"
              animation="wave"
              height={36}
              sx={{ borderRadius: adminRadius.xs }}
            />
          ))}
        </Stack>
      )}

      {variant === 'cards' && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: 2,
          }}
        >
          {Array.from({ length: rows }, (_, index) => (
            <Skeleton
              key={index}
              variant="rounded"
              animation="wave"
              height={96}
              sx={{ borderRadius: adminRadius.sm }}
            />
          ))}
        </Box>
      )}

      {variant === 'detail' && (
        <Stack spacing={2.5}>
          <Skeleton
            variant="rounded"
            animation="wave"
            height={32}
            width="45%"
            sx={{ borderRadius: adminRadius.xs }}
          />
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' },
              gap: 2,
            }}
          >
            <Skeleton
              variant="rounded"
              animation="wave"
              height={160}
              sx={{ borderRadius: adminRadius.sm }}
            />
            <Skeleton
              variant="rounded"
              animation="wave"
              height={160}
              sx={{ borderRadius: adminRadius.sm }}
            />
          </Box>
        </Stack>
      )}
    </Paper>
  );
}
