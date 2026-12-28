import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Paper, Stack, TextField, Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { adminSecurityApi, adminTotpKey, type AdminTotpSetup } from '../api/admin-security.api';

function formatEnabledAt(iso: string | null): string {
  if (!iso) return 'Không rõ thời điểm';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('vi-VN');
}

export function AdminTotpCard() {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({ queryKey: adminTotpKey, queryFn: adminSecurityApi.status, retry: false });

  const [setupData, setSetupData] = useState<AdminTotpSetup | null>(null);
  const [setupPending, setSetupPending] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [copiedTarget, setCopiedTarget] = useState<'secret' | 'uri' | 'backup' | null>(null);

  const [enableCode, setEnableCode] = useState('');
  const [enablePending, setEnablePending] = useState(false);
  const [enableError, setEnableError] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disablePending, setDisablePending] = useState(false);
  const [disableError, setDisableError] = useState('');

  const [successNotice, setSuccessNotice] = useState('');
  const actionBusy = useRef(false);

  async function copyText(text: string, target: 'secret' | 'uri' | 'backup') {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedTarget(target);
    } catch {
      setCopiedTarget(null);
    }
  }

  async function startSetup() {
    if (actionBusy.current) return;
    actionBusy.current = true;
    setSetupPending(true);
    setSetupError('');
    setSuccessNotice('');
    setCopiedTarget(null);
    try {
      const data = await adminSecurityApi.setup();
      setSetupData(data);
      setEnableCode('');
      setEnableError('');
    } catch (cause: unknown) {
      setSetupError(cause instanceof ApiError ? cause.message : 'Chưa khởi tạo được khóa xác thực 2 bước.');
    } finally {
      actionBusy.current = false;
      setSetupPending(false);
    }
  }

  function cancelSetup() {
    setSetupData(null);
    setEnableCode('');
    setEnableError('');
    setCopiedTarget(null);
  }

  async function submitEnable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionBusy.current) return;
    const trimmed = enableCode.trim();
    if (!trimmed) {
      setEnableError('Vui lòng nhập mã xác thực 6 số.');
      return;
    }
    actionBusy.current = true;
    setEnablePending(true);
    setEnableError('');
    try {
      const result = await adminSecurityApi.enable(trimmed);
      setBackupCodes(result.backupCodes);
      setSetupData(null);
      setEnableCode('');
      setCopiedTarget(null);
      await queryClient.invalidateQueries({ queryKey: adminTotpKey });
    } catch (cause: unknown) {
      setEnableError(cause instanceof ApiError ? cause.message : 'Chưa bật được xác thực 2 bước.');
    } finally {
      actionBusy.current = false;
      setEnablePending(false);
    }
  }

  function dismissBackupCodes() {
    setBackupCodes(null);
    setCopiedTarget(null);
    setSuccessNotice('Đã bật xác thực 2 bước cho tài khoản quản trị.');
  }

  function openDisableDialog() {
    setDisableOpen(true);
    setDisablePassword('');
    setDisableCode('');
    setDisableError('');
  }

  function closeDisableDialog() {
    if (disablePending) return;
    setDisableOpen(false);
    setDisablePassword('');
    setDisableCode('');
    setDisableError('');
  }

  async function submitDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionBusy.current) return;
    const trimmedCode = disableCode.trim();
    if (!disablePassword) {
      setDisableError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (!trimmedCode) {
      setDisableError('Vui lòng nhập mã xác thực 6 số hoặc mã dự phòng.');
      return;
    }
    actionBusy.current = true;
    setDisablePending(true);
    setDisableError('');
    try {
      await adminSecurityApi.disable(disablePassword, trimmedCode);
      setDisableOpen(false);
      setDisablePassword('');
      setDisableCode('');
      setSuccessNotice('Đã tắt xác thực 2 bước cho tài khoản quản trị.');
      await queryClient.invalidateQueries({ queryKey: adminTotpKey });
    } catch (cause: unknown) {
      setDisableError(cause instanceof ApiError ? cause.message : 'Chưa tắt được xác thực 2 bước.');
    } finally {
      actionBusy.current = false;
      setDisablePending(false);
    }
  }

  if (statusQuery.isPending) {
    return <AdminLoadingState label="Đang tải trạng thái bảo mật 2FA…" variant="cards" rows={1} />;
  }

  if (statusQuery.isError) {
    return (
      <AdminErrorState
        message={statusQuery.error instanceof ApiError
          ? statusQuery.error.message
          : 'Chưa tải được trạng thái xác thực 2 bước.'}
        retryLabel="Tải lại trạng thái 2FA"
        onRetry={() => { void statusQuery.refetch(); }}
        retrying={statusQuery.isFetching}
      />
    );
  }

  const status = statusQuery.data;

  return (
    <Paper
      variant="outlined"
      elevation={0}
      sx={{
        p: { xs: 2.5, sm: 3 },
        minWidth: 0,
        borderColor: adminPalette.border,
        borderRadius: adminRadius.md,
        bgcolor: adminPalette.surface,
      }}
    >
      <Stack spacing={2.5}>
        <Stack direction="row" useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
          <Box>
            <Typography component="h2" variant="h5">Xác thực 2 bước (2FA)</Typography>
            <Typography variant="body2" color="text.secondary">
              Bảo vệ tài khoản quản trị bằng mã TOTP mỗi khi đăng nhập.
            </Typography>
          </Box>
          <StatusBadge
            label={status.enabled ? 'Đang bật' : 'Chưa bật'}
            tone={status.enabled ? 'success' : 'neutral'}
          />
        </Stack>

        {successNotice && (
          <Alert severity="success" onClose={() => setSuccessNotice('')}>{successNotice}</Alert>
        )}
        {setupError && <Alert severity="error">{setupError}</Alert>}

        {backupCodes ? (
          <Stack spacing={2}>
            <Alert severity="warning">
              Lưu lại các mã dự phòng này ngay bây giờ. Mỗi mã chỉ dùng được một lần và sẽ không hiển thị lại sau khi bạn đóng.
            </Alert>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' },
                gap: 1.25,
                p: 2,
                borderRadius: adminRadius.sm,
                border: `1px solid ${adminPalette.border}`,
                bgcolor: adminPalette.surfaceMuted,
              }}
            >
              {backupCodes.map((code) => (
                <Typography
                  key={code}
                  component="code"
                  sx={{ fontFamily: 'monospace', fontWeight: 600, fontVariantNumeric: 'tabular-nums', textAlign: 'center' }}
                >
                  {code}
                </Typography>
              ))}
            </Box>
            <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                onClick={() => { void copyText(backupCodes.join('\n'), 'backup'); }}
              >
                {copiedTarget === 'backup' ? 'Đã sao chép mã dự phòng' : 'Sao chép tất cả mã dự phòng'}
              </Button>
              <Button variant="contained" onClick={dismissBackupCodes}>
                Tôi đã lưu mã dự phòng
              </Button>
            </Stack>
          </Stack>
        ) : setupData ? (
          <Stack spacing={2} component="form" onSubmit={(event) => { void submitEnable(event); }} aria-busy={enablePending}>
            <Typography variant="body2" color="text.secondary">
              Mở Google Authenticator hoặc Authy, chọn nhập khóa thủ công và dán khóa bên dưới, sau đó nhập mã 6 số để xác nhận.
            </Typography>
            <Box
              sx={{
                p: 2,
                borderRadius: adminRadius.sm,
                border: `1px solid ${adminPalette.border}`,
                bgcolor: adminPalette.surfaceMuted,
              }}
            >
              <Stack spacing={1.5}>
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Khóa thiết lập thủ công (Base32)
                  </Typography>
                  <Stack direction="row" useFlexGap sx={{ mt: 0.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                    <Typography component="code" sx={{ fontFamily: 'monospace', fontWeight: 600, wordBreak: 'break-all' }}>
                      {setupData.secret}
                    </Typography>
                    <Button size="small" variant="outlined" onClick={() => { void copyText(setupData.secret, 'secret'); }}>
                      {copiedTarget === 'secret' ? 'Đã sao chép' : 'Sao chép khóa'}
                    </Button>
                  </Stack>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Liên kết cấu hình (otpauth)
                  </Typography>
                  <Stack direction="row" useFlexGap sx={{ mt: 0.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                    <Typography component="code" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', color: adminPalette.inkMuted }}>
                      {setupData.otpauthUri}
                    </Typography>
                    <Button size="small" variant="outlined" onClick={() => { void copyText(setupData.otpauthUri, 'uri'); }}>
                      {copiedTarget === 'uri' ? 'Đã sao chép' : 'Sao chép liên kết'}
                    </Button>
                  </Stack>
                </Box>
              </Stack>
            </Box>

            {enableError && <Alert severity="error">{enableError}</Alert>}

            <TextField
              id="admin-totp-enable-code"
              name="code"
              label="Mã xác thực 6 số"
              value={enableCode}
              onChange={(event) => setEnableCode(event.target.value)}
              autoComplete="one-time-code"
              placeholder="123456"
              disabled={enablePending}
              slotProps={{ htmlInput: { inputMode: 'numeric' as const, maxLength: 12 } }}
            />

            <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
              <Button type="submit" variant="contained" disabled={enablePending}>
                {enablePending ? 'Đang xác nhận…' : 'Xác nhận bật 2FA'}
              </Button>
              <Button type="button" variant="outlined" disabled={enablePending} onClick={cancelSetup}>
                Hủy
              </Button>
            </Stack>
          </Stack>
        ) : status.enabled ? (
          <Stack spacing={2}>
            <Stack spacing={0.5}>
              <Typography variant="body2" color="text.secondary">
                Đã bật lúc: {formatEnabledAt(status.enabledAt)}
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                Còn {status.backupCodesRemaining} mã dự phòng
              </Typography>
            </Stack>
            <Box>
              <Button variant="outlined" color="error" onClick={openDisableDialog}>
                Tắt xác thực 2 bước
              </Button>
            </Box>
          </Stack>
        ) : (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Khi bật xác thực 2 bước, bạn sẽ cần nhập mã 6 số từ ứng dụng xác thực ngoài mật khẩu khi đăng nhập trang quản trị.
            </Typography>
            <Box>
              <Button variant="contained" disabled={setupPending} onClick={() => { void startSetup(); }}>
                {setupPending ? 'Đang tạo khóa…' : 'Bật xác thực 2 bước (2FA)'}
              </Button>
            </Box>
          </Stack>
        )}
      </Stack>

      <Dialog
        open={disableOpen}
        onClose={closeDisableDialog}
        fullWidth
        maxWidth="xs"
        aria-labelledby="disable-totp-title"
      >
        <Box component="form" onSubmit={(event) => { void submitDisable(event); }} aria-busy={disablePending}>
          <DialogTitle id="disable-totp-title">Tắt xác thực 2 bước</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <DialogContentText>
                Nhập mật khẩu hiện tại và một mã xác thực 6 số (hoặc mã dự phòng) để tắt bảo vệ 2FA.
              </DialogContentText>
              {disableError && <Alert severity="error">{disableError}</Alert>}
              <TextField
                id="admin-totp-disable-password"
                name="password"
                label="Mật khẩu hiện tại"
                type="password"
                autoComplete="current-password"
                value={disablePassword}
                onChange={(event) => setDisablePassword(event.target.value)}
                disabled={disablePending}
              />
              <TextField
                id="admin-totp-disable-code"
                name="code"
                label="Mã xác thực 6 số hoặc mã dự phòng"
                autoComplete="one-time-code"
                placeholder="123456 hoặc XXXX-XXXX"
                value={disableCode}
                onChange={(event) => setDisableCode(event.target.value)}
                disabled={disablePending}
                slotProps={{ htmlInput: { inputMode: 'text' as const, maxLength: 32 } }}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={closeDisableDialog} disabled={disablePending}>Hủy</Button>
            <Button type="submit" variant="contained" color="error" disabled={disablePending}>
              {disablePending ? 'Đang tắt…' : 'Xác nhận tắt 2FA'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Paper>
  );
}
