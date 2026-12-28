import { Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';
import { settingsApi, settingsKey, type AdminSettings, type SettingsUpdateInput } from '../api/settings.api';
import { AdminTotpCard } from '../components/AdminTotpCard';
import { SettingsForm } from '../components/SettingsForm';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: settingsKey, queryFn: settingsApi.adminView, retry: false });
  const data = settings.data;
  // The form owns its frozen snapshot and draft; bumping this key is the only way a reload replaces
  // the content, and it happens only after the confirmed refetch has delivered the newer row.
  const [formEpoch, setFormEpoch] = useState(0);
  const operationRef = useRef<'save' | 'reload' | null>(null);
  const [operation, setOperation] = useState<'save' | 'reload' | null>(null);

  function begin(next: 'save' | 'reload') {
    if (operationRef.current) return false;
    operationRef.current = next;
    setOperation(next);
    return true;
  }

  function finish() {
    operationRef.current = null;
    setOperation(null);
  }

  async function save(input: SettingsUpdateInput, idempotencyKey: string): Promise<AdminSettings> {
    if (!begin('save')) throw new ApiError('OPERATION_PENDING', 'Vui lòng chờ thao tác hiện tại hoàn tất.', 409);
    try {
      await queryClient.cancelQueries({ queryKey: settingsKey, exact: true });
      const saved = await settingsApi.update(input, idempotencyKey);
      queryClient.setQueryData(settingsKey, saved);
      return saved;
    } finally { finish(); }
  }

  async function reloadConfiguration() {
    if (!begin('reload')) return;
    try {
      const result = await settings.refetch();
      // refetch resolves even on error; preserve the draft, lock and old command until a fresh read succeeds.
      if (result.isSuccess) setFormEpoch((value) => value + 1);
    } finally { finish(); }
  }

  return <Stack spacing={3} sx={{ minWidth: 0 }}>
    <title>{pageTitle('Cài đặt | Quản trị')}</title>
    <AdminPageHeader
      title="Cài đặt cửa hàng"
      subtitle="Thiết lập phí giao hàng, hạn thanh toán và tài khoản nhận chuyển khoản VietQR."
    />
    {settings.isPending && <AdminLoadingState label="Đang tải cài đặt…" variant="cards" rows={2} />}
    {settings.isError && <AdminErrorState
      message={settings.error instanceof ApiError ? settings.error.message : 'Chưa tải được cài đặt. Vui lòng thử lại.'}
      retryLabel="Tải lại cài đặt"
      {...(!data ? { onRetry: () => { void reloadConfiguration(); } } : {})}
      retrying={operation !== null || settings.isFetching}
    />}
    {settings.isFetching && data && <Typography role="status" color="text.secondary">Đang tải cấu hình mới…</Typography>}
    {data && <SettingsForm key={formEpoch} snapshot={data} disabled={operation !== null} onSave={save}
      onDiscardReload={() => { void reloadConfiguration(); }} />}
    <AdminTotpCard />
  </Stack>;
}
