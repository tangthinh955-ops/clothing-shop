import { Alert, Box, Button, Divider, Link, Paper, Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { formatMoney } from '../../../catalog/catalogFormat';
import type { OrderStatus } from '../../../orders/api/orders.api';
import { ORDER_STATUS_LABELS } from '../../../orders/orderStatusLabels';
import { adminOrderDetailKey, adminOrdersApi, type AdminOrderDetail } from '../api/admin-orders.api';
import { inventoryKey } from '../../inventory/api/inventory.api';
import { productsKey } from '../../products/api/products.api';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';
import { OrderActions } from '../components/OrderActions';
import { OrderNotes } from '../components/OrderNotes';
import { OrderPaymentsPanel } from '../components/OrderPaymentsPanel';
import { OrderStatusChip } from '../components/OrderStatusChip';
import { formatOrderTime, METHOD_LABELS, SOURCE_LABELS } from '../orderLabels';

const ACTIONABLE_STATUSES: readonly OrderStatus[] = ['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERY_FAILED'];

type CopyKey = 'code' | 'shipping' | 'lookup';

function useClipboardFeedback() {
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copyText(key: CopyKey, text: string) {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard may be unavailable or denied; fail quietly without blocking order work.
    }
  }

  return { copiedKey, copyText };
}

function Section({
  id,
  title,
  hideOnPrint = false,
  children,
}: {
  id: string;
  title: string;
  hideOnPrint?: boolean;
  children: ReactNode;
}) {
  return <Paper
    component="section"
    aria-labelledby={id}
    elevation={0}
    sx={{
      p: { xs: 2, sm: 3 },
      minWidth: 0,
      overflowWrap: 'anywhere',
      ...(hideOnPrint ? { '@media print': { display: 'none' } } : {}),
    }}
  >
    <Typography id={id} component="h2" variant="h6" sx={{ mb: 1.5 }}>{title}</Typography>
    {children}
  </Paper>;
}

function MoneyRow({ label, amount, strong = false }: { label: string; amount: number; strong?: boolean }) {
  return <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
    <Typography sx={{ fontWeight: strong ? 700 : 400 }}>{label}</Typography>
    <Typography sx={{ fontWeight: strong ? 700 : 400, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
      {formatMoney(amount)}
    </Typography>
  </Stack>;
}

function OrderView({
  order,
  copiedKey,
  onCopy,
  onChanged,
}: {
  order: AdminOrderDetail;
  copiedKey: CopyKey | null;
  onCopy: (key: CopyKey, text: string) => Promise<void>;
  onChanged: () => unknown;
}) {
  const { recipient, address } = order;
  const fullAddress = [address.addressLine, address.ward, address.district, address.province].filter(Boolean).join(', ');
  const shippingBlock = `${recipient.name}\n${recipient.phone}\n${fullAddress}\nMã đơn: ${order.code}`;
  const waiting = order.cancellationRequests.find((request) => request.status === 'PENDING');
  const closed = order.cancellationRequests.filter((request) => request.status !== 'PENDING');
  const showActions = ACTIONABLE_STATUSES.includes(order.status);

  return <Stack spacing={2.5} sx={{ minWidth: 0 }}>
    <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 }, minWidth: 0, overflowWrap: 'anywhere' }}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1 }}>
        <OrderStatusChip status={order.status} />
        <Typography color="text.secondary">
          {METHOD_LABELS[order.method]} · {SOURCE_LABELS[order.source]} · {formatOrderTime(order.createdAt)}
        </Typography>
      </Stack>
      {order.trackingNumber && <Typography sx={{ mt: 0.75, overflowWrap: 'anywhere' }}>Mã vận đơn: {order.trackingNumber}</Typography>}
      {order.deliveredAt && <Typography sx={{ mt: 0.5 }}>Đã giao lúc: {formatOrderTime(order.deliveredAt)}</Typography>}
      {order.cancelReason && <Typography sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>Lý do hủy: {order.cancelReason}</Typography>}
    </Paper>

    {waiting && <Alert
      severity="warning"
      role="status"
      aria-label="Khách xin hủy đơn"
      sx={{ overflowWrap: 'anywhere', '@media print': { display: 'none' } }}
    >
      <Typography sx={{ fontWeight: 600 }}>Khách xin hủy đơn lúc {formatOrderTime(waiting.createdAt)}</Typography>
      <Typography sx={{ whiteSpace: 'pre-line' }}>Lý do: {waiting.reason}</Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>
        Đồng ý: bấm “Hủy đơn”. Không đồng ý: bấm “Từ chối yêu cầu hủy” rồi nhập lý do, khách sẽ thấy; hàng vẫn gửi đi thì bấm “Bàn giao”.
      </Typography>
    </Alert>}

    <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, alignItems: 'start' }}>
      <Stack spacing={2.5} sx={{ minWidth: 0 }}>
        <Section id="order-items-title" title="Sản phẩm">
          <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {order.items.map((item) => (
              <Stack component="li" key={item.variantId} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
                <Stack direction="row" spacing={1.5} sx={{ minWidth: 0, alignItems: 'flex-start' }}>
                  {item.thumbnailUrl && (
                    <Box
                      component="img"
                      src={item.thumbnailUrl}
                      alt={item.productName}
                      sx={{
                        width: 44,
                        height: 56,
                        borderRadius: adminRadius.xs,
                        objectFit: 'cover',
                        border: `1px solid ${adminPalette.border}`,
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{item.productName}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                      {item.sku} · {item.size} · {item.color}
                    </Typography>
                    <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatMoney(item.unitPriceVnd)} × {item.quantity}
                    </Typography>
                  </Box>
                </Stack>
                <Typography sx={{ flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {formatMoney(item.lineTotalVnd)}
                </Typography>
              </Stack>
            ))}
          </Stack>
          <Divider sx={{ my: 1.5 }} />
          <Stack spacing={0.5}>
            <MoneyRow label="Tạm tính" amount={order.subtotalVnd} />
            <MoneyRow label="Phí giao" amount={order.shippingFeeVnd} />
            <MoneyRow label="Tổng cộng" amount={order.totalVnd} strong />
          </Stack>
        </Section>

        {showActions && (
          <Section id="order-actions-title" title="Xử lý đơn hàng" hideOnPrint>
            {/* Remounts per version, so a finished action never carries its key or outcome into the next one. */}
            <OrderActions key={order.version} order={order} onChanged={onChanged} />
          </Section>
        )}

        <OrderPaymentsPanel
          orderId={order.id}
          orderMethod={order.method}
          orderStatus={order.status}
          orderTotalVnd={order.totalVnd}
          onChanged={onChanged}
        />
      </Stack>

      <Stack spacing={2.5} sx={{ minWidth: 0 }}>
        <Section id="order-recipient-title" title="Người nhận">
          <Typography sx={{ fontWeight: 600 }}>{recipient.name}</Typography>
          <Link href={`tel:${recipient.phone}`} underline="always">{recipient.phone}</Link>
          {recipient.email && <Typography sx={{ overflowWrap: 'anywhere' }}>{recipient.email}</Typography>}
          <Typography sx={{ overflowWrap: 'anywhere' }}>{fullAddress}</Typography>
          {order.customerNote && <Box sx={{ mt: 1.5 }}>
            <Typography variant="body2" color="text.secondary">Ghi chú của khách</Typography>
            <Typography sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{order.customerNote}</Typography>
          </Box>}
          <Button
            type="button"
            variant="outlined"
            size="small"
            onClick={() => { void onCopy('shipping', shippingBlock); }}
            sx={{ mt: 1.5, '@media print': { display: 'none' } }}
          >
            {copiedKey === 'shipping' ? 'Đã sao chép' : 'Sao chép thông tin giao hàng'}
          </Button>
        </Section>

        <Section id="order-history-title" title="Lịch sử trạng thái" hideOnPrint>
          <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {order.history.map((entry) => (
              <Box component="li" key={entry.id}>
                <Typography sx={{ fontWeight: 500 }}>
                  {entry.fromStatus ? `${ORDER_STATUS_LABELS[entry.fromStatus]} → ` : ''}{ORDER_STATUS_LABELS[entry.toStatus]}
                </Typography>
                <Typography variant="body2" color="text.secondary">{entry.actorName} · {formatOrderTime(entry.createdAt)}</Typography>
                {entry.reason && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{entry.reason}</Typography>}
              </Box>
            ))}
          </Stack>
        </Section>

        {closed.length > 0 && (
          <Section id="order-cancel-requests-title" title="Yêu cầu hủy của khách" hideOnPrint>
            <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {closed.map((request) => (
                <Box component="li" key={request.id}>
                  <Typography sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{request.reason}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {request.status === 'APPROVED' ? 'Đã đồng ý' : 'Không đồng ý'} · Khách gửi {formatOrderTime(request.createdAt)}
                  </Typography>
                  {/* A refusal keeps its reason, time and decider on the request row (M4.5.8); older rows have none. */}
                  {request.status === 'REJECTED' && (request.decisionReason || request.decidedAt) && (
                    <Box sx={{ mt: 0.5 }}>
                      {request.decisionReason && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>Lý do từ chối: {request.decisionReason}</Typography>}
                      <Typography variant="body2" color="text.secondary">
                        {[request.decidedAt ? `Đã phản hồi ${formatOrderTime(request.decidedAt)}` : '', request.decidedByName ?? '']
                          .filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                  )}
                </Box>
              ))}
            </Stack>
          </Section>
        )}

        <Section id="order-notes-title" title="Ghi chú nội bộ" hideOnPrint>
          <OrderNotes orderId={order.id} notes={order.notes} onSaved={onChanged} />
        </Section>
      </Stack>
    </Box>
  </Stack>;
}

export function AdminOrderDetailPage() {
  const { orderId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const state: unknown = location.state;
  // The list hands over its filters so the way back lands on the same view.
  const listSearch = state && typeof state === 'object' && 'listSearch' in state && typeof state.listSearch === 'string' ? state.listSearch : '';
  const createdCode = state && typeof state === 'object' && 'createdCode' in state && typeof state.createdCode === 'string' ? state.createdCode : '';
  const lookupToken = state && typeof state === 'object' && 'lookupToken' in state && typeof state.lookupToken === 'string' ? state.lookupToken : '';
  const [dismissedCreatedKey, setDismissedCreatedKey] = useState<string | null>(null);
  const showCreatedBanner = Boolean(createdCode) && dismissedCreatedKey !== location.key;
  const lookupLink = createdCode && lookupToken
    ? `${window.location.origin}/orders/${encodeURIComponent(createdCode)}#t=${encodeURIComponent(lookupToken)}`
    : '';
  const { copiedKey, copyText } = useClipboardFeedback();
  const queryClient = useQueryClient();
  const order = useQuery({
    queryKey: adminOrderDetailKey(orderId),
    queryFn: () => adminOrdersApi.detail(orderId),
    retry: false,
  });

  function handleOrderChanged() {
    void queryClient.invalidateQueries({ queryKey: inventoryKey });
    void queryClient.invalidateQueries({ queryKey: productsKey });
    return order.refetch();
  }
  // A malformed id in the URL answers 400 and means the same thing to the admin as an unknown order.
  const notFound = order.error instanceof ApiError && (order.error.status === 404 || order.error.status === 400);

  return <Stack spacing={2} sx={{ minWidth: 0 }}>
    <title>{pageTitle(order.data ? `Đơn ${order.data.code} | Quản trị` : 'Chi tiết đơn | Quản trị')}</title>
    <Box sx={{ '@media print': { '& a[href^="/admin/orders"]': { display: 'none' } } }}>
      <AdminPageHeader
        backTo={`/admin/orders${listSearch}`}
        backLabel="Về danh sách đơn"
        title={order.data ? order.data.code : 'Chi tiết đơn hàng'}
        actions={order.data ? (
          <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', '@media print': { display: 'none' } }}>
            <Button
              type="button"
              variant="outlined"
              size="small"
              onClick={() => { void copyText('code', order.data.code); }}
            >
              {copiedKey === 'code' ? 'Đã sao chép' : 'Sao chép mã đơn'}
            </Button>
            <Button
              type="button"
              variant="outlined"
              size="small"
              onClick={() => window.print()}
            >
              In phiếu đóng gói
            </Button>
          </Stack>
        ) : undefined}
      />
    </Box>
    {showCreatedBanner && (
      <Alert
        severity="success"
        onClose={() => {
          setDismissedCreatedKey(location.key);
          void navigate(`${location.pathname}${location.search}`, {
            replace: true,
            state: listSearch ? { listSearch } : null,
          });
        }}
        sx={{ '@media print': { display: 'none' } }}
        action={lookupLink ? (
          <Button
            type="button"
            color="inherit"
            size="small"
            onClick={() => { void copyText('lookup', lookupLink); }}
          >
            {copiedKey === 'lookup' ? 'Đã sao chép' : 'Sao chép link gửi khách'}
          </Button>
        ) : undefined}
      >
        Đã tạo đơn Instagram {createdCode}.
      </Alert>
    )}
    {order.isPending && <AdminLoadingState label="Đang tải đơn hàng…" variant="detail" />}
    {order.isError && <AdminErrorState
      message={notFound ? 'Không tìm thấy đơn hàng.' : order.error instanceof ApiError ? order.error.message : 'Chưa tải được đơn hàng. Vui lòng thử lại.'}
      retryLabel="Tải lại đơn hàng"
      {...(!notFound ? { onRetry: () => { void order.refetch(); } } : {})}
      retrying={order.isFetching}
    />}
    {order.data && <OrderView order={order.data} copiedKey={copiedKey} onCopy={copyText} onChanged={handleOrderChanged} />}
  </Stack>;
}
