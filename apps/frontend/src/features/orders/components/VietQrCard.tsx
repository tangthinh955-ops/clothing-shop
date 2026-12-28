import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { formatMoney } from '../../catalog/catalogFormat';
import type { VietQrView } from '../api/orders.api';

const DEADLINE_FORMAT = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

type CopyField = 'account' | 'content' | null;

export function VietQrCard({ vietQr }: { vietQr: VietQrView }) {
  const [copiedField, setCopiedField] = useState<CopyField>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  async function handleCopy(field: 'account' | 'content', text: string) {
    try {
      if (!navigator.clipboard?.writeText) {
        setCopyFailed(true);
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopyFailed(false);
      setCopiedField(field);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <Paper square elevation={0} sx={{ p: { xs: 2.5, sm: 4 }, border: 1, borderColor: 'divider' }}>
      <Stack spacing={2}>
        <Typography component="h2" variant="h6" sx={{ fontWeight: 700 }}>
          Chuyển khoản ngân hàng (VietQR)
        </Typography>
        <Alert severity="info">
          Quét mã bằng ứng dụng ngân hàng hoặc nhập thủ công thông tin bên dưới. Đơn sẽ được shop xác nhận sau khi đối soát tiền về.
        </Alert>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} sx={{ alignItems: { xs: 'center', sm: 'flex-start' } }}>
          <Box
            component="img"
            src={vietQr.svgDataUrl}
            alt="Mã VietQR chuyển khoản"
            sx={{
              width: { xs: 220, sm: 200 },
              height: { xs: 220, sm: 200 },
              objectFit: 'contain',
              border: 1,
              borderColor: 'divider',
              bgcolor: 'background.paper',
              p: 1,
              flexShrink: 0,
            }}
          />

          <Stack spacing={1.25} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            <Box>
              <Typography variant="body2" color="text.secondary">Ngân hàng</Typography>
              <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{vietQr.bankName}</Typography>
            </Box>

            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" color="text.secondary">Số tài khoản</Typography>
                <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                  {vietQr.bankAccountNumber}
                </Typography>
              </Box>
              <Button
                type="button"
                variant="outlined"
                size="small"
                sx={{ minHeight: { xs: 44, sm: 36 } }}
                onClick={() => { void handleCopy('account', vietQr.bankAccountNumber); }}
              >
                {copiedField === 'account' ? 'Đã sao chép STK' : 'Sao chép STK'}
              </Button>
            </Stack>

            <Box>
              <Typography variant="body2" color="text.secondary">Chủ tài khoản</Typography>
              <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{vietQr.bankAccountName}</Typography>
            </Box>

            <Box>
              <Typography variant="body2" color="text.secondary">Số tiền cần chuyển</Typography>
              <Typography variant="h6" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(vietQr.amountVnd)}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" color="text.secondary">Nội dung chuyển khoản</Typography>
                <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{vietQr.content}</Typography>
              </Box>
              <Button
                type="button"
                variant="outlined"
                size="small"
                sx={{ minHeight: { xs: 44, sm: 36 } }}
                onClick={() => { void handleCopy('content', vietQr.content); }}
              >
                {copiedField === 'content' ? 'Đã sao chép nội dung' : 'Sao chép nội dung'}
              </Button>
            </Stack>

            <Typography variant="body2" color="text.secondary">
              Hạn chuyển khoản: <strong>{DEADLINE_FORMAT.format(new Date(vietQr.deadlineAt))}</strong>
            </Typography>
          </Stack>
        </Stack>

        {copyFailed && (
          <Typography variant="body2" color="text.secondary" role="status">
            Không sao chép được tự động. Vui lòng chọn và sao chép thông tin chuyển khoản thủ công.
          </Typography>
        )}
      </Stack>
    </Paper>
  );
}
