import { Alert, Button } from '@mui/material';
import { RefreshIcon } from '../../../../shared/ui/icons';

interface Props {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

export function AdminErrorState({ message, retryLabel = 'Tải lại', onRetry, retrying = false }: Props) {
  return (
    <Alert
      severity="error"
      sx={{
        alignItems: { xs: 'flex-start', sm: 'center' },
        flexWrap: { xs: 'wrap', sm: 'nowrap' },
        '& .MuiAlert-action': {
          ml: { xs: 0, sm: 'auto' },
          pl: { xs: 0, sm: 2 },
          pt: { xs: 1, sm: 0 },
        },
      }}
      action={
        onRetry ? (
          <Button
            color="inherit"
            size="small"
            variant="outlined"
            startIcon={<RefreshIcon fontSize="small" />}
            disabled={retrying}
            onClick={onRetry}
            sx={{ whiteSpace: 'nowrap' }}
          >
            {retryLabel}
          </Button>
        ) : undefined
      }
    >
      {message}
    </Alert>
  );
}
