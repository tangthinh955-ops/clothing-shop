import { Alert, Box, Button, Chip, Divider, Link as MuiLink, Paper, Stack, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../shared/api/client';
import { pageTitle } from '../../shared/shop';
import { PlusIcon, RefreshIcon } from '../../shared/ui/icons';
import { adminPalette } from '../../theme/adminTheme';
import { formatMoney } from '../catalog/catalogFormat';
import { ORDER_STATUS_LABELS } from '../orders/orderStatusLabels';
import { dashboardApi, dashboardKey, type DashboardRange } from './dashboard/api/dashboard.api';
import { RevenueChart } from './dashboard/components/RevenueChart';
import { StatCard } from './dashboard/components/StatCard';
import { formatOrderTime } from './orders/orderLabels';

const RANGE_OPTIONS: readonly { value: DashboardRange; label: string }[] = [
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
  { value: 'all', label: 'Toàn bộ' },
];

export function AdminPage() {
  const [range, setRange] = useState<DashboardRange>('7d');
  const dashboard = useQuery({
    queryKey: [...dashboardKey, range],
    queryFn: () => dashboardApi.overview(range),
    retry: false,
    placeholderData: keepPreviousData,
  });

  const data = dashboard.data;

  return <Stack spacing={3}>
    <title>{pageTitle('Tổng quan | Quản trị')}</title>

    <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 2 }}>
      <Box>
        <Typography component="h1" variant="h3">Tổng quan</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Theo dõi doanh thu, đơn cần xử lý và tình trạng tồn kho của cửa hàng.
        </Typography>
      </Box>
      <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Stack direction="row" role="group" aria-label="Chọn khoảng thời gian" useFlexGap sx={{
          p: 0.5, borderRadius: '10px', bgcolor: 'background.paper', border: `1px solid ${adminPalette.border}`,
          flexWrap: 'wrap', gap: 0.5, maxWidth: '100%',
        }}>
          {RANGE_OPTIONS.map((option) => {
            const selected = range === option.value;
            return <Button
              key={option.value}
              size="small"
              variant={selected ? 'contained' : 'text'}
              color={selected ? 'primary' : 'inherit'}
              aria-pressed={selected}
              onClick={() => setRange(option.value)}
              sx={{ minHeight: 34, px: 1.5, borderRadius: '7px', color: selected ? '#ffffff' : 'text.secondary' }}
            >
              {option.label}
            </Button>;
          })}
        </Stack>
        <Button variant="outlined" size="small" disabled={dashboard.isFetching}
          startIcon={<RefreshIcon sx={{ fontSize: 17 }} />}
          onClick={() => { void dashboard.refetch(); }}>
          Làm mới
        </Button>
      </Stack>
    </Stack>

    {dashboard.isPending && (
      <Paper elevation={0} sx={{ p: 4 }}>
        <Typography role="status" color="text.secondary">Đang tải số liệu tổng quan…</Typography>
      </Paper>
    )}

    {dashboard.isError && (
      <Alert severity="error" action={
        <Button color="inherit" size="small" disabled={dashboard.isFetching} onClick={() => { void dashboard.refetch(); }}>
          Tải lại tổng quan
        </Button>
      }>
        {dashboard.error instanceof ApiError ? dashboard.error.message : 'Chưa tải được dữ liệu tổng quan. Vui lòng thử lại.'}
      </Alert>
    )}

    {data && <>
      {data.attention.pendingCancellationRequestsCount > 0 && (
        <Alert severity="warning" action={
          <Button component={Link} to="/admin/orders?status=PACKING" color="inherit" size="small">
            Xem đơn đang đóng gói
          </Button>
        }>
          Có {data.attention.pendingCancellationRequestsCount} yêu cầu hủy đơn đang chờ phản hồi từ shop.
        </Alert>
      )}

      <Box sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
      }}>
        <StatCard
          label="Doanh thu đã giao"
          value={formatMoney(data.summary.deliveredRevenueVnd)}
          caption={`${data.summary.deliveredOrdersCount} đơn giao thành công`}
          tone="primary"
        />
        <StatCard
          label="Đơn đang xử lý"
          value={formatMoney(data.summary.inProgressValueVnd)}
          caption={`${data.summary.inProgressOrdersCount} đơn chưa hoàn tất`}
          tone="info"
        />
        <StatCard
          label="Cần xử lý ngay"
          value={`${data.attention.pendingOrdersCount + data.attention.pendingCancellationRequestsCount} việc`}
          caption={`${data.attention.pendingOrdersCount} chờ xác nhận · ${data.attention.pendingCancellationRequestsCount} xin hủy`}
          tone={data.attention.pendingOrdersCount + data.attention.pendingCancellationRequestsCount > 0 ? 'warning' : 'primary'}
        />
        <StatCard
          label="Sắp hết hàng"
          value={`${data.attention.lowStockVariantsCount} SKU`}
          caption={data.attention.outOfStockVariantsCount > 0
            ? `Trong đó ${data.attention.outOfStockVariantsCount} SKU đã hết (≤ 3 cái)`
            : 'Biến thể đang bán có tồn ≤ 3'}
          tone={data.attention.outOfStockVariantsCount > 0 ? 'error' : 'warning'}
        />
      </Box>

      <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, alignItems: 'start' }}>
        <Paper component="section" aria-labelledby="dashboard-revenue-title" elevation={0} sx={{ p: { xs: 2.5, sm: 3 }, minWidth: 0 }}>
          <Stack spacing={0.5} sx={{ mb: 2 }}>
            <Typography id="dashboard-revenue-title" component="h2" variant="h6">
              {range === '7d' ? 'Doanh thu 7 ngày gần nhất' : 'Doanh thu 30 ngày gần nhất'}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Doanh thu tính theo đơn đã giao thành công (DELIVERED); không gồm đơn đã hủy ({data.summary.cancelledOrdersCount} đơn hủy trong kỳ).
            </Typography>
          </Stack>
          <RevenueChart days={data.revenueSeries} />
        </Paper>

        <Paper component="section" aria-labelledby="dashboard-summary-title" elevation={0} sx={{ p: { xs: 2.5, sm: 3 }, minWidth: 0 }}>
          <Typography id="dashboard-summary-title" component="h2" variant="h6" sx={{ mb: 2 }}>
            Tình trạng cửa hàng
          </Typography>
          <Stack divider={<Divider />} spacing={1.25} sx={{ mb: 2.5 }}>
            {[
              ['Sản phẩm đang bán', String(data.catalog.publishedProductsCount)],
              ['Sản phẩm nháp', String(data.catalog.draftProductsCount)],
              ['Danh mục đang bật', String(data.catalog.activeCategoriesCount)],
              ['Đơn đang đóng gói', String(data.attention.packingOrdersCount)],
              ['Tổng đơn trong kỳ', String(data.summary.totalOrdersCount)],
            ].map(([name, val]) => (
              <Stack key={name} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2" color="text.secondary">{name}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{val}</Typography>
              </Stack>
            ))}
          </Stack>
          <Stack spacing={1.25}>
            <Button component={Link} to="/admin/products/new" variant="contained" startIcon={<PlusIcon sx={{ fontSize: 18 }} />} fullWidth>
              Thêm sản phẩm mới
            </Button>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button component={Link} to="/admin/orders?status=PENDING" variant="outlined" size="small" fullWidth>
                Đơn chờ xác nhận
              </Button>
              <Button component={Link} to="/admin/inventory" variant="outlined" size="small" fullWidth>
                Kiểm tra tồn kho
              </Button>
            </Stack>
          </Stack>
        </Paper>
      </Box>

      <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, alignItems: 'start' }}>
        <Paper component="section" aria-labelledby="dashboard-recent-orders-title" elevation={0} sx={{ p: { xs: 2.5, sm: 3 }, minWidth: 0 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 1 }}>
            <Typography id="dashboard-recent-orders-title" component="h2" variant="h6">Đơn hàng cần chú ý</Typography>
            <Button component={Link} to="/admin/orders" size="small" variant="text">Xem tất cả</Button>
          </Stack>
          {data.recentOrders.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>Chưa có đơn hàng nào.</Typography>
          ) : (
            <Stack component="ul" divider={<Divider />} spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {data.recentOrders.map((order) => (
                <Stack component="li" key={order.id} direction={{ xs: 'column', sm: 'row' }}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" useFlexGap sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <MuiLink component={Link} to={`/admin/orders/${order.id}`} underline="hover"
                        sx={{ fontWeight: 600, color: adminPalette.primary, overflowWrap: 'anywhere' }}>
                        {order.code}
                      </MuiLink>
                      {order.hasPendingCancellationRequest && (
                        <Chip size="small" label="Khách xin hủy" sx={{ bgcolor: adminPalette.errorSoft, color: adminPalette.error }} />
                      )}
                      <Chip size="small" variant="outlined" label={ORDER_STATUS_LABELS[order.status]} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, overflowWrap: 'anywhere' }}>
                      {order.recipientName} · {order.itemCount} sản phẩm · {formatOrderTime(order.createdAt)}
                    </Typography>
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {formatMoney(order.totalVnd)}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          )}
        </Paper>

        <Paper component="section" aria-labelledby="dashboard-low-stock-title" elevation={0} sx={{ p: { xs: 2.5, sm: 3 }, minWidth: 0 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 1 }}>
            <Typography id="dashboard-low-stock-title" component="h2" variant="h6">Sản phẩm sắp hết hàng</Typography>
            <Button component={Link} to="/admin/inventory" size="small" variant="text">Mở tồn kho</Button>
          </Stack>
          {data.lowStockItems.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
              Tồn kho ổn định — chưa có mẫu đang bán nào dưới 4 sản phẩm.
            </Typography>
          ) : (
            <Stack component="ul" divider={<Divider />} spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {data.lowStockItems.map((item) => (
                <Stack component="li" key={item.variantId} direction={{ xs: 'column', sm: 'row' }}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{item.productName}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                      {item.sku} · {item.size} · {item.color}
                    </Typography>
                  </Box>
                  <Stack direction="row" useFlexGap sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap', flexShrink: 0 }}>
                    <Chip
                      size="small"
                      label={item.available <= 0 ? 'Hết hàng' : `Còn ${item.available}`}
                      sx={{
                        bgcolor: item.available <= 0 ? adminPalette.errorSoft : adminPalette.warningSoft,
                        color: item.available <= 0 ? adminPalette.error : adminPalette.warning,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    />
                    <Button component={Link} to={`/admin/inventory?variantId=${item.variantId}`} size="small" variant="outlined">
                      Nhập kho
                    </Button>
                  </Stack>
                </Stack>
              ))}
            </Stack>
          )}
        </Paper>
      </Box>
    </>}
  </Stack>;
}
