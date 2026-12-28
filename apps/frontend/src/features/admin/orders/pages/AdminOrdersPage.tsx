import {
  Alert, Box, Button, Pagination, Paper, Stack, Tab, Tabs, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { PlusIcon } from '../../../../shared/ui/icons';
import type { OrderStatus } from '../../../orders/api/orders.api';
import { ADMIN_ORDERS_PAGE_SIZE, adminOrdersApi, adminOrdersKey } from '../api/admin-orders.api';
import { AdminEmptyState } from '../../shared/components/AdminEmptyState';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';
import { OrdersListContent } from '../components/OrdersListContent';

const MAX_TERM_LENGTH = 80;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const STATUS_TABS: readonly { value: '' | OrderStatus; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'PENDING', label: 'Chờ xác nhận' },
  { value: 'CONFIRMED', label: 'Đã xác nhận' },
  { value: 'PACKING', label: 'Đang đóng gói' },
  { value: 'SHIPPED', label: 'Đã bàn giao' },
  { value: 'DELIVERED', label: 'Đã giao' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'DELIVERY_FAILED', label: 'Giao thất bại' },
  { value: 'RETURNED_TO_SHOP', label: 'Trả về shop' },
];

const VALID_STATUSES = new Set<string>(STATUS_TABS.map((tab) => tab.value).filter(Boolean));

export function AdminOrdersPage() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [search, setSearch] = useSearchParams();
  const listSearch = useLocation().search;
  const status = search.get('status') ?? '';
  const q = (search.get('q') ?? '').trim();
  const from = (search.get('from') ?? '').trim();
  const to = (search.get('to') ?? '').trim();
  const rawCancel = search.get('hasCancelRequest');
  const hasCancelRequest = rawCancel === 'true';
  const rawPage = search.get('page') ?? '1';
  const page = Number(rawPage);
  const fromValid = from === '' || DATE_RE.test(from);
  const toValid = to === '' || DATE_RE.test(to);
  const cancelValid = rawCancel === null || rawCancel === 'true' || rawCancel === 'false' || rawCancel === '';
  const usable = /^\d+$/.test(rawPage) && page >= 1 && page <= 100000 && q.length <= MAX_TERM_LENGTH
    && (status === '' || VALID_STATUSES.has(status)) && fromValid && toValid && cancelValid;
  const dateRangeValid = from === '' || to === '' || from <= to;
  const hasFilters = status !== '' || q !== '' || from !== '' || to !== '' || hasCancelRequest;

  const orders = useQuery({
    queryKey: [...adminOrdersKey, status, q, from, to, hasCancelRequest, page],
    queryFn: () => adminOrdersApi.list({
      status,
      q,
      page,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(hasCancelRequest ? { hasCancelRequest: true } : {}),
    }),
    enabled: usable && dateRangeValid,
    retry: false,
    // Keep the current rows while another page or filter loads instead of collapsing the list.
    placeholderData: keepPreviousData,
  });

  // Any new filter starts again from the first page; changing page keeps the filters.
  function changeFilter(name: 'status' | 'q' | 'from' | 'to', value: string) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(name, value); else next.delete(name);
      next.set('page', '1');
      return next;
    });
  }

  function toggleCancelRequest() {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (previous.get('hasCancelRequest') === 'true') next.delete('hasCancelRequest');
      else next.set('hasCancelRequest', 'true');
      next.set('page', '1');
      return next;
    });
  }

  function changePage(value: number) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.set('page', String(value));
      return next;
    });
  }

  function clearFilters() {
    setSearch(new URLSearchParams());
  }

  const statusCounts = orders.data?.statusCounts;

  return <Stack spacing={3} sx={{ minWidth: 0 }}>
    <title>{pageTitle('Đơn hàng | Quản trị')}</title>

    <AdminPageHeader
      title="Đơn hàng"
      subtitle="Theo dõi trạng thái xử lý, tìm theo mã đơn/SĐT và kiểm tra yêu cầu hủy từ khách hàng."
      actions={
        <Button
          component={Link}
          to="/admin/orders/new"
          variant="contained"
          startIcon={<PlusIcon fontSize="small" />}
        >
          Tạo đơn Instagram
        </Button>
      }
    />

    {!usable ? <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
      <Alert severity="error" sx={{ width: '100%' }}>Bộ lọc không hợp lệ.</Alert>
      <Button variant="outlined" onClick={clearFilters}>Xóa bộ lọc</Button>
    </Stack> : <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      <Paper elevation={0} sx={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
        <Tabs
          value={status}
          onChange={(_event, value: string) => changeFilter('status', value)}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Lọc trạng thái đơn hàng"
          sx={{
            minWidth: 0,
            maxWidth: '100%',
            borderBottom: 1,
            borderColor: 'divider',
            px: { xs: 0.5, sm: 1.5 },
          }}
        >
          {STATUS_TABS.map((tab) => {
            const count = statusCounts ? (tab.value === '' ? statusCounts.all : statusCounts[tab.value]) : undefined;
            const label = count !== undefined ? `${tab.label} (${count})` : tab.label;
            return (
              <Tab
                key={tab.value || 'ALL'}
                value={tab.value}
                label={label}
                sx={{ minHeight: 46, textTransform: 'none', fontWeight: status === tab.value ? 600 : 500 }}
              />
            );
          })}
        </Tabs>

        <Stack spacing={1.5} sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            useFlexGap
            sx={{ gap: 1.5, alignItems: { sm: 'center' }, flexWrap: 'wrap' }}
          >
            <Box
              component="form"
              key={q}
              role="search"
              aria-label="Tìm đơn hàng"
              sx={{ flex: 1, minWidth: { xs: '100%', sm: 260 }, display: 'flex', gap: 1 }}
              onSubmit={(event) => {
                event.preventDefault();
                changeFilter('q', String(new FormData(event.currentTarget).get('q') ?? '').trim());
              }}
            >
              <TextField
                name="q"
                type="search"
                size="small"
                label="Tìm theo mã đơn, SĐT hoặc tên"
                defaultValue={q}
                slotProps={{ htmlInput: { maxLength: MAX_TERM_LENGTH, enterKeyHint: 'search' } }}
                sx={{ minWidth: 0 }}
              />
              <Button type="submit" variant="outlined" size="small" sx={{ minHeight: 40, flexShrink: 0 }}>
                Tìm
              </Button>
            </Box>

            <TextField
              type="date"
              size="small"
              label="Từ ngày"
              value={from}
              onChange={(event) => changeFilter('from', event.target.value)}
              error={!dateRangeValid}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: to || undefined } }}
              sx={{ width: { xs: '100%', sm: 160 }, flexShrink: 0 }}
            />
            <TextField
              type="date"
              size="small"
              label="Đến ngày"
              value={to}
              onChange={(event) => changeFilter('to', event.target.value)}
              error={!dateRangeValid}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: from || undefined } }}
              sx={{ width: { xs: '100%', sm: 160 }, flexShrink: 0 }}
            />

            <Button
              type="button"
              variant={hasCancelRequest ? 'contained' : 'outlined'}
              color={hasCancelRequest ? 'warning' : 'inherit'}
              size="small"
              aria-pressed={hasCancelRequest}
              onClick={toggleCancelRequest}
              sx={{ minHeight: 40, flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              {statusCounts !== undefined ? `Khách xin hủy (${statusCounts.pendingCancelRequests})` : 'Khách xin hủy'}
            </Button>

            {hasFilters && (
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={clearFilters}
                sx={{ minHeight: 40, alignSelf: { xs: 'flex-start', sm: 'auto' }, flexShrink: 0 }}
              >
                Xóa bộ lọc
              </Button>
            )}
          </Stack>
          {!dateRangeValid && (
            <Alert severity="error">Từ ngày phải nhỏ hơn hoặc bằng Đến ngày.</Alert>
          )}
        </Stack>
      </Paper>

      {dateRangeValid && orders.isPending && (
        <AdminLoadingState label="Đang tải đơn hàng…" variant={isMobile ? 'cards' : 'table'} />
      )}

      {dateRangeValid && orders.isError && (
        <AdminErrorState
          message={orders.error instanceof ApiError ? orders.error.message : 'Chưa tải được đơn hàng. Vui lòng thử lại.'}
          retryLabel="Tải lại đơn hàng"
          onRetry={() => { void orders.refetch(); }}
          retrying={orders.isFetching}
        />
      )}

      {dateRangeValid && orders.data && <>
        <Typography role="status" sx={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
          {orders.data.total} đơn hàng
        </Typography>
        {orders.data.items.length === 0 ? (
          <AdminEmptyState
            message={hasFilters ? 'Không có đơn phù hợp bộ lọc.' : page > 1 ? 'Trang này không có đơn.' : 'Chưa có đơn hàng nào.'}
            action={page > 1 ? <Button variant="outlined" size="small" onClick={() => changePage(1)}>Về trang đầu</Button> : undefined}
          />
        ) : (
          <OrdersListContent items={orders.data.items} listSearch={listSearch} isMobile={isMobile} />
        )}

        {orders.data.total > ADMIN_ORDERS_PAGE_SIZE && (
          <Pagination
            count={Math.ceil(orders.data.total / ADMIN_ORDERS_PAGE_SIZE)}
            page={page}
            disabled={orders.isPlaceholderData}
            onChange={(_event, value) => changePage(value)}
            size="small"
            siblingCount={0}
            aria-label="Phân trang đơn hàng"
            sx={{ alignSelf: 'center' }}
            getItemAriaLabel={(type, value, selected) => type === 'page' ? `${selected ? 'Đang ở trang' : 'Trang'} ${value}`
              : type === 'next' ? 'Trang sau' : type === 'previous' ? 'Trang trước' : type === 'first' ? 'Trang đầu' : 'Trang cuối'}
          />
        )}
      </>}
    </Stack>}
  </Stack>;
}
