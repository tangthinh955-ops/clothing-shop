import {
  Box, Button, Chip, Link as MuiLink, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { Link } from 'react-router';
import { adminPalette } from '../../../../theme/adminTheme';
import { formatMoney } from '../../../catalog/catalogFormat';
import type { AdminOrderRow } from '../api/admin-orders.api';
import { formatOrderTime, METHOD_LABELS, SOURCE_LABELS } from '../orderLabels';
import { OrderStatusChip } from './OrderStatusChip';

interface OrdersListContentProps {
  items: AdminOrderRow[];
  listSearch: string;
  isMobile: boolean;
}

function CancelRequestBadge() {
  return <Chip
    size="small"
    label="Khách xin hủy"
    sx={{
      bgcolor: adminPalette.errorSoft,
      color: adminPalette.error,
      border: '1px solid #f5c2c7',
      fontWeight: 600,
    }}
  />;
}

export function OrdersListContent({ items, listSearch, isMobile }: OrdersListContentProps) {
  if (isMobile) {
    return <Stack component="ul" aria-label="Danh sách đơn hàng" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {items.map((order) => (
        <Paper
          component="li"
          key={order.id}
          aria-label={order.code}
          elevation={0}
          sx={{ p: 2, overflowWrap: 'anywhere', minWidth: 0 }}
        >
          <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1, mb: 1 }}>
            <Typography component="h2" sx={{ fontWeight: 700 }}>
              <MuiLink component={Link} to={`/admin/orders/${order.id}`} state={{ listSearch }} underline="hover" sx={{ color: adminPalette.primary }}>
                {order.code}
              </MuiLink>
            </Typography>
            <Stack direction="row" useFlexGap sx={{ gap: 0.75, flexWrap: 'wrap' }}>
              {order.hasPendingCancellationRequest && <CancelRequestBadge />}
              <OrderStatusChip status={order.status} />
            </Stack>
          </Stack>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {order.recipientName} · {order.phone}
          </Typography>
          <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1.5, mt: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {formatMoney(order.totalVnd)}
            </Typography>
            <Button component={Link} to={`/admin/orders/${order.id}`} state={{ listSearch }} size="small" variant="outlined">
              Chi tiết
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {METHOD_LABELS[order.method]} · {SOURCE_LABELS[order.source]} · {order.itemCount} sản phẩm · {formatOrderTime(order.createdAt)}
          </Typography>
        </Paper>
      ))}
    </Stack>;
  }

  return <Paper elevation={0} sx={{ overflow: 'hidden', minWidth: 0 }}>
    <TableContainer>
      <Table aria-label="Bảng đơn hàng">
        <TableHead>
          <TableRow>
            <TableCell>Mã đơn</TableCell>
            <TableCell>Khách hàng</TableCell>
            <TableCell>Kênh / Thanh toán</TableCell>
            <TableCell>Số lượng</TableCell>
            <TableCell>Tổng tiền</TableCell>
            <TableCell>Trạng thái</TableCell>
            <TableCell>Thời gian</TableCell>
            <TableCell align="right">Thao tác</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((order) => (
            <TableRow key={order.id} hover aria-label={order.code} sx={{ '&:last-child td': { borderBottom: 0 } }}>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>
                <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                  <MuiLink
                    component={Link}
                    to={`/admin/orders/${order.id}`}
                    state={{ listSearch }}
                    underline="hover"
                    sx={{ fontWeight: 700, color: adminPalette.primary }}
                  >
                    {order.code}
                  </MuiLink>
                  {order.hasPendingCancellationRequest && <CancelRequestBadge />}
                </Stack>
              </TableCell>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{order.recipientName}</Typography>
                  <Typography variant="caption" color="text.secondary">{order.phone}</Typography>
                </Box>
              </TableCell>
              <TableCell>
                <Typography variant="body2">{METHOD_LABELS[order.method]} · {SOURCE_LABELS[order.source]}</Typography>
              </TableCell>
              <TableCell>
                <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{order.itemCount} sản phẩm</Typography>
              </TableCell>
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                  {formatMoney(order.totalVnd)}
                </Typography>
              </TableCell>
              <TableCell>
                <OrderStatusChip status={order.status} />
              </TableCell>
              <TableCell>
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                  {formatOrderTime(order.createdAt)}
                </Typography>
              </TableCell>
              <TableCell align="right">
                <Button component={Link} to={`/admin/orders/${order.id}`} state={{ listSearch }} size="small" variant="outlined">
                  Chi tiết
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  </Paper>;
}
