import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { formatMoney } from '../../../catalog/catalogFormat';
import type { OrderStatus } from '../../../orders/api/orders.api';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { StatusBadge, type StatusTone } from '../../shared/components/StatusBadge';
import { adminOrderDetailKey } from '../api/admin-orders.api';
import {
  adminOrderPaymentsKey,
  adminPaymentsApi,
  type AdminOrderPaymentsLedger,
  type AdminRefundObligationRow,
  type PaymentExceptionKind,
  type PaymentSummary,
  type RefundObligationReason,
  type RefundObligationStatus,
  type RefundStatus,
} from '../api/admin-payments.api';
import { formatOrderTime, METHOD_LABELS } from '../orderLabels';

interface Props {
  orderId: string;
  orderMethod: 'COD' | 'BANK_TRANSFER';
  orderStatus: OrderStatus;
  orderTotalVnd: number;
  onChanged?: () => unknown;
}

const PAYMENT_STATUS_META: Record<PaymentSummary['paymentStatus'], { label: string; tone: StatusTone }> = {
  UNPAID: { label: 'Chưa thanh toán', tone: 'neutral' },
  PARTIALLY_PAID: { label: 'Đã thanh toán một phần', tone: 'warning' },
  PAID: { label: 'Đã thanh toán đủ', tone: 'success' },
};

const EXCEPTION_LABELS: Record<Exclude<PaymentExceptionKind, 'NONE'>, string> = {
  OVERPAYMENT: 'Thu dư',
  LATE_PAYMENT: 'Chuyển khoản quá hạn',
  PAYMENT_AFTER_CANCELLATION: 'Tiền về sau khi hủy',
};

const OBLIGATION_REASON_LABELS: Record<RefundObligationReason, string> = {
  ORDER_CANCELLED: 'Hủy đơn',
  OVERPAYMENT: 'Thu dư',
  LATE_PAYMENT: 'Chuyển khoản quá hạn',
  PAYMENT_AFTER_CANCELLATION: 'Tiền về sau khi hủy',
  RETURN_RECEIPT: 'Nhận hàng hoàn',
};

const OBLIGATION_STATUS_META: Record<RefundObligationStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: 'Chờ hoàn', tone: 'warning' },
  PARTIALLY_REFUNDED: { label: 'Hoàn một phần', tone: 'info' },
  FULFILLED: { label: 'Đã hoàn đủ', tone: 'success' },
  VOIDED: { label: 'Đã hủy nghĩa vụ', tone: 'neutral' },
};

const REFUND_STATUS_META: Record<RefundStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: 'Chờ xử lý', tone: 'neutral' },
  PROCESSING: { label: 'Đang xử lý', tone: 'info' },
  SUCCEEDED: { label: 'Đã hoàn tiền', tone: 'success' },
  FAILED: { label: 'Thất bại', tone: 'error' },
};

function isValidLedger(value: unknown): value is AdminOrderPaymentsLedger {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Partial<AdminOrderPaymentsLedger>;
  return Boolean(
    row.summary
    && typeof row.summary.paymentStatus === 'string'
    && Array.isArray(row.payments)
    && Array.isArray(row.obligations),
  );
}

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function SummaryMetric({ label, value }: { label: string; value: number }) {
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: adminRadius.sm,
        bgcolor: adminPalette.surfaceMuted,
        border: `1px solid ${adminPalette.border}`,
      }}
    >
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', mt: 0.25 }}>
        {formatMoney(value)}
      </Typography>
    </Box>
  );
}

export function OrderPaymentsPanel({ orderId, orderMethod, orderStatus, orderTotalVnd, onChanged }: Props) {
  const queryClient = useQueryClient();
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordAmount, setRecordAmount] = useState('');
  const [recordReference, setRecordReference] = useState('');
  const [recordNote, setRecordNote] = useState('');
  const [recordError, setRecordError] = useState('');

  const [refundTarget, setRefundTarget] = useState<AdminRefundObligationRow | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReference, setRefundReference] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundError, setRefundError] = useState('');

  const [voidTarget, setVoidTarget] = useState<AdminRefundObligationRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');

  const [actionError, setActionError] = useState('');

  const ledgerQuery = useQuery({
    queryKey: adminOrderPaymentsKey(orderId),
    queryFn: () => adminPaymentsApi.getLedger(orderId),
    retry: false,
  });

  async function syncAfterMutation(updated: AdminOrderPaymentsLedger) {
    queryClient.setQueryData(adminOrderPaymentsKey(orderId), updated);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: adminOrderPaymentsKey(orderId) }),
      queryClient.invalidateQueries({ queryKey: adminOrderDetailKey(orderId) }),
    ]);
    await onChanged?.();
  }

  const recordMutation = useMutation({
    mutationFn: (body: { amountVnd: number; reference: string; note?: string }) =>
      adminPaymentsApi.recordPayment(orderId, body),
    onSuccess: async (updated) => {
      setRecordOpen(false);
      setRecordError('');
      await syncAfterMutation(updated);
    },
    onError: (err) => {
      setRecordError(errorMessageOf(err, 'Không ghi nhận được thanh toán. Vui lòng thử lại.'));
    },
  });

  const createRefundMutation = useMutation({
    mutationFn: (body: { obligationId: string; amountVnd: number; reference?: string; note?: string }) =>
      adminPaymentsApi.createRefund(body),
    onSuccess: async (updated) => {
      setRefundTarget(null);
      setRefundError('');
      await syncAfterMutation(updated);
    },
    onError: (err) => {
      setRefundError(errorMessageOf(err, 'Không tạo được lệnh hoàn tiền. Vui lòng thử lại.'));
    },
  });

  const updateRefundStatusMutation = useMutation({
    mutationFn: ({ refundId, status }: { refundId: string; status: 'PROCESSING' | 'SUCCEEDED' | 'FAILED' }) =>
      adminPaymentsApi.updateRefundStatus(refundId, { status }),
    onSuccess: async (updated) => {
      setActionError('');
      await syncAfterMutation(updated);
    },
    onError: (err) => {
      setActionError(errorMessageOf(err, 'Không cập nhật được trạng thái hoàn tiền. Vui lòng thử lại.'));
    },
  });

  const voidObligationMutation = useMutation({
    mutationFn: ({ obligationId, reason }: { obligationId: string; reason: string }) =>
      adminPaymentsApi.voidObligation(obligationId, { reason }),
    onSuccess: async (updated) => {
      setVoidTarget(null);
      setVoidError('');
      await syncAfterMutation(updated);
    },
    onError: (err) => {
      setVoidError(errorMessageOf(err, 'Không hủy được nghĩa vụ hoàn tiền. Vui lòng thử lại.'));
    },
  });

  const canRecordPayment = orderMethod === 'BANK_TRANSFER'
    || (orderMethod === 'COD' && (orderStatus === 'SHIPPED' || orderStatus === 'DELIVERED'));
  const recordButtonLabel = orderMethod === 'BANK_TRANSFER' ? 'Ghi nhận chuyển khoản' : 'Ghi nhận đối soát COD';

  function openRecordDialog(summary: PaymentSummary) {
    setRecordAmount(String(summary.remainingVnd > 0 ? summary.remainingVnd : orderTotalVnd));
    setRecordReference('');
    setRecordNote('');
    setRecordError('');
    setRecordOpen(true);
  }

  function handleRecordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recordMutation.isPending) return;
    const amountVnd = Number(recordAmount);
    const reference = recordReference.trim();
    const note = recordNote.trim();
    if (!Number.isInteger(amountVnd) || amountVnd < 1) {
      setRecordError('Nhập số tiền hợp lệ (lớn hơn 0).');
      return;
    }
    if (!reference) {
      setRecordError('Nhập mã giao dịch hoặc mã đối soát.');
      return;
    }
    setRecordError('');
    recordMutation.mutate({
      amountVnd,
      reference,
      ...(note ? { note } : {}),
    });
  }

  function openRefundDialog(obligation: AdminRefundObligationRow) {
    const refunded = obligation.refunds
      .filter((r) => r.status === 'SUCCEEDED' || r.status === 'PROCESSING' || r.status === 'PENDING')
      .reduce((sum, r) => sum + r.amountVnd, 0);
    const remaining = Math.max(1, obligation.amountVnd - refunded);
    setRefundTarget(obligation);
    setRefundAmount(String(remaining));
    setRefundReference('');
    setRefundNote('');
    setRefundError('');
  }

  function handleRefundSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!refundTarget || createRefundMutation.isPending) return;
    const amountVnd = Number(refundAmount);
    const reference = refundReference.trim();
    const note = refundNote.trim();
    if (!Number.isInteger(amountVnd) || amountVnd < 1) {
      setRefundError('Nhập số tiền hoàn hợp lệ (lớn hơn 0).');
      return;
    }
    setRefundError('');
    createRefundMutation.mutate({
      obligationId: refundTarget.id,
      amountVnd,
      ...(reference ? { reference } : {}),
      ...(note ? { note } : {}),
    });
  }

  function openVoidDialog(obligation: AdminRefundObligationRow) {
    setVoidTarget(obligation);
    setVoidReason('');
    setVoidError('');
  }

  function handleVoidSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!voidTarget || voidObligationMutation.isPending) return;
    const reason = voidReason.trim();
    if (!reason) {
      setVoidError('Nhập lý do hủy nghĩa vụ hoàn tiền.');
      return;
    }
    setVoidError('');
    voidObligationMutation.mutate({ obligationId: voidTarget.id, reason });
  }

  return (
    <Paper
      component="section"
      aria-labelledby="order-payments-title"
      variant="outlined"
      sx={{
        p: { xs: 2, sm: 3 },
        borderRadius: adminRadius.lg,
        borderColor: adminPalette.border,
        minWidth: 0,
        overflowWrap: 'anywhere',
        '@media print': { display: 'none' },
      }}
    >
      <Stack spacing={2}>
        <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
          <Typography id="order-payments-title" component="h2" variant="h6">
            Thanh toán &amp; Hoàn tiền
          </Typography>
          {isValidLedger(ledgerQuery.data) && (
            <StatusBadge
              label={PAYMENT_STATUS_META[ledgerQuery.data.summary.paymentStatus].label}
              tone={PAYMENT_STATUS_META[ledgerQuery.data.summary.paymentStatus].tone}
            />
          )}
        </Stack>

        {ledgerQuery.isPending && <AdminLoadingState label="Đang tải sổ thanh toán…" variant="detail" />}

        {ledgerQuery.isError && (
          <AdminErrorState
            message={errorMessageOf(ledgerQuery.error, 'Chưa tải được thông tin thanh toán. Vui lòng thử lại.')}
            retryLabel="Tải lại thanh toán"
            onRetry={() => { void ledgerQuery.refetch(); }}
            retrying={ledgerQuery.isFetching}
          />
        )}

        {ledgerQuery.isSuccess && !isValidLedger(ledgerQuery.data) && (
          <AdminErrorState
            message="Dữ liệu thanh toán chưa đúng định dạng."
            retryLabel="Tải lại thanh toán"
            onRetry={() => { void ledgerQuery.refetch(); }}
            retrying={ledgerQuery.isFetching}
          />
        )}

        {isValidLedger(ledgerQuery.data) && (() => {
          const { summary, payments, obligations } = ledgerQuery.data;
          const exceptionPayments = payments.filter((p) => p.exceptionKind !== 'NONE');
          const hasExceptionAlert = summary.hasExceptions || exceptionPayments.length > 0;

          return (
            <Stack spacing={2}>
              {hasExceptionAlert && (
                <Alert severity="warning" role="alert">
                  Đơn có giao dịch ngoại lệ cần kiểm tra:{' '}
                  {exceptionPayments.length > 0
                    ? exceptionPayments.map((p) => EXCEPTION_LABELS[p.exceptionKind as Exclude<PaymentExceptionKind, 'NONE'>]).join(', ')
                    : 'có chênh lệch thanh toán'}
                  .
                </Alert>
              )}

              {actionError && <Alert severity="error" role="alert">{actionError}</Alert>}

              <Box
                sx={{
                  display: 'grid',
                  gap: 1.5,
                  gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' },
                }}
              >
                <SummaryMetric label="Đã phân bổ" value={summary.allocatedVnd} />
                <SummaryMetric label="Còn phải thu" value={summary.remainingVnd} />
                <SummaryMetric label="Cần hoàn" value={summary.openRefundObligationVnd} />
                <SummaryMetric label="Đã hoàn" value={summary.refundedVnd} />
              </Box>

              {canRecordPayment && (
                <Box>
                  <Button
                    type="button"
                    variant="contained"
                    size="small"
                    sx={{ minHeight: { xs: 44, sm: 36 } }}
                    onClick={() => openRecordDialog(summary)}
                  >
                    {recordButtonLabel}
                  </Button>
                </Box>
              )}

              <Divider />

              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                  Giao dịch đã ghi nhận ({payments.length})
                </Typography>
                {payments.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">Chưa có giao dịch thanh toán nào.</Typography>
                ) : (
                  <Stack component="ul" spacing={1.25} sx={{ m: 0, p: 0, listStyle: 'none' }}>
                    {payments.map((payment) => (
                      <Box
                        component="li"
                        key={payment.id}
                        sx={{
                          p: 1.5,
                          borderRadius: adminRadius.sm,
                          border: `1px solid ${adminPalette.border}`,
                        }}
                      >
                        <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMoney(payment.amountVnd)}
                            </Typography>
                            <StatusBadge label={METHOD_LABELS[payment.method]} tone="info" />
                            {payment.exceptionKind !== 'NONE' && (
                              <StatusBadge
                                label={EXCEPTION_LABELS[payment.exceptionKind]}
                                tone="warning"
                              />
                            )}
                          </Stack>
                          <Typography variant="body2" color="text.secondary">
                            {formatOrderTime(payment.receivedAt)}
                          </Typography>
                        </Stack>
                        <Typography variant="body2" sx={{ mt: 0.5 }}>
                          Mã tham chiếu: <strong>{payment.reference}</strong> · Xác nhận bởi {payment.confirmedByName}
                        </Typography>
                        {payment.note && (
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                            Ghi chú: {payment.note}
                          </Typography>
                        )}
                      </Box>
                    ))}
                  </Stack>
                )}
              </Box>

              {obligations.length > 0 && (
                <>
                  <Divider />
                  <Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                      Nghĩa vụ hoàn tiền ({obligations.length})
                    </Typography>
                    <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
                      {obligations.map((obligation) => {
                        const canAct = obligation.status === 'OPEN' || obligation.status === 'PARTIALLY_REFUNDED';
                        return (
                          <Box
                            component="li"
                            key={obligation.id}
                            sx={{
                              p: 1.5,
                              borderRadius: adminRadius.sm,
                              border: `1px solid ${adminPalette.border}`,
                              bgcolor: adminPalette.surfaceMuted,
                            }}
                          >
                            <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                <Typography sx={{ fontWeight: 700 }}>
                                  {OBLIGATION_REASON_LABELS[obligation.reason]} · {formatMoney(obligation.amountVnd)}
                                </Typography>
                                <StatusBadge
                                  label={OBLIGATION_STATUS_META[obligation.status].label}
                                  tone={OBLIGATION_STATUS_META[obligation.status].tone}
                                />
                              </Stack>
                              <Typography variant="body2" color="text.secondary">
                                {formatOrderTime(obligation.createdAt)}
                              </Typography>
                            </Stack>

                            {obligation.note && (
                              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                Ghi chú: {obligation.note}
                              </Typography>
                            )}
                            {obligation.voidedReason && (
                              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                Lý do hủy nghĩa vụ: {obligation.voidedReason}
                              </Typography>
                            )}

                            {canAct && (
                              <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.25, flexWrap: 'wrap' }}>
                                <Button
                                  type="button"
                                  variant="contained"
                                  size="small"
                                  sx={{ minHeight: { xs: 44, sm: 34 } }}
                                  onClick={() => openRefundDialog(obligation)}
                                >
                                  Tạo lệnh hoàn
                                </Button>
                                <Button
                                  type="button"
                                  variant="outlined"
                                  color="inherit"
                                  size="small"
                                  sx={{ minHeight: { xs: 44, sm: 34 } }}
                                  onClick={() => openVoidDialog(obligation)}
                                >
                                  Hủy nghĩa vụ
                                </Button>
                              </Stack>
                            )}

                            {obligation.refunds.length > 0 && (
                              <Stack spacing={1} sx={{ mt: 1.5, pl: 1.5, borderLeft: `2px solid ${adminPalette.borderStrong}` }}>
                                {obligation.refunds.map((refund) => (
                                  <Box key={refund.id}>
                                    <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                                      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                          {formatMoney(refund.amountVnd)}
                                        </Typography>
                                        <StatusBadge
                                          label={REFUND_STATUS_META[refund.status].label}
                                          tone={REFUND_STATUS_META[refund.status].tone}
                                        />
                                      </Stack>
                                      <Typography variant="body2" color="text.secondary">
                                        {refund.recordedByName} · {formatOrderTime(refund.createdAt)}
                                      </Typography>
                                    </Stack>
                                    {refund.reference && (
                                      <Typography variant="body2" color="text.secondary">
                                        Mã giao dịch: {refund.reference}
                                      </Typography>
                                    )}
                                    {refund.note && (
                                      <Typography variant="body2" color="text.secondary">
                                        Ghi chú: {refund.note}
                                      </Typography>
                                    )}
                                    {refund.status === 'PENDING' && (
                                      <Box sx={{ mt: 0.75 }}>
                                        <Button
                                          type="button"
                                          variant="outlined"
                                          size="small"
                                          disabled={updateRefundStatusMutation.isPending}
                                          sx={{ minHeight: { xs: 44, sm: 32 } }}
                                          onClick={() => updateRefundStatusMutation.mutate({ refundId: refund.id, status: 'PROCESSING' })}
                                        >
                                          Bắt đầu xử lý
                                        </Button>
                                      </Box>
                                    )}
                                    {refund.status === 'PROCESSING' && (
                                      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>
                                        <Button
                                          type="button"
                                          variant="contained"
                                          color="success"
                                          size="small"
                                          disabled={updateRefundStatusMutation.isPending}
                                          sx={{ minHeight: { xs: 44, sm: 32 } }}
                                          onClick={() => updateRefundStatusMutation.mutate({ refundId: refund.id, status: 'SUCCEEDED' })}
                                        >
                                          Đã hoàn tiền
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="outlined"
                                          color="error"
                                          size="small"
                                          disabled={updateRefundStatusMutation.isPending}
                                          sx={{ minHeight: { xs: 44, sm: 32 } }}
                                          onClick={() => updateRefundStatusMutation.mutate({ refundId: refund.id, status: 'FAILED' })}
                                        >
                                          Thất bại
                                        </Button>
                                      </Stack>
                                    )}
                                  </Box>
                                ))}
                              </Stack>
                            )}
                          </Box>
                        );
                      })}
                    </Stack>
                  </Box>
                </>
              )}
            </Stack>
          );
        })()}
      </Stack>

      <Dialog open={recordOpen} onClose={() => { if (!recordMutation.isPending) setRecordOpen(false); }} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleRecordSubmit} noValidate>
          <DialogTitle>{recordButtonLabel}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              {recordError && <Alert severity="error" role="alert">{recordError}</Alert>}
              <TextField
                label="Số tiền (VND)"
                type="number"
                required
                value={recordAmount}
                disabled={recordMutation.isPending}
                onChange={(e) => setRecordAmount(e.target.value)}
              />
              <TextField
                label="Mã giao dịch / đối soát"
                required
                value={recordReference}
                disabled={recordMutation.isPending}
                onChange={(e) => setRecordReference(e.target.value)}
              />
              <TextField
                label="Ghi chú (tùy chọn)"
                multiline
                minRows={2}
                value={recordNote}
                disabled={recordMutation.isPending}
                onChange={(e) => setRecordNote(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button type="button" variant="outlined" color="inherit" disabled={recordMutation.isPending} onClick={() => setRecordOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="contained" disabled={recordMutation.isPending}>
              {recordMutation.isPending ? 'Đang lưu…' : 'Xác nhận ghi nhận'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(refundTarget)} onClose={() => { if (!createRefundMutation.isPending) setRefundTarget(null); }} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleRefundSubmit} noValidate>
          <DialogTitle>Tạo lệnh hoàn tiền</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              {refundError && <Alert severity="error" role="alert">{refundError}</Alert>}
              <TextField
                label="Số tiền hoàn (VND)"
                type="number"
                required
                value={refundAmount}
                disabled={createRefundMutation.isPending}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
              <TextField
                label="Mã giao dịch hoàn (tùy chọn)"
                value={refundReference}
                disabled={createRefundMutation.isPending}
                onChange={(e) => setRefundReference(e.target.value)}
              />
              <TextField
                label="Ghi chú (tùy chọn)"
                multiline
                minRows={2}
                value={refundNote}
                disabled={createRefundMutation.isPending}
                onChange={(e) => setRefundNote(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button type="button" variant="outlined" color="inherit" disabled={createRefundMutation.isPending} onClick={() => setRefundTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" variant="contained" disabled={createRefundMutation.isPending}>
              {createRefundMutation.isPending ? 'Đang tạo…' : 'Tạo lệnh hoàn'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(voidTarget)} onClose={() => { if (!voidObligationMutation.isPending) setVoidTarget(null); }} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleVoidSubmit} noValidate>
          <DialogTitle>Hủy nghĩa vụ hoàn tiền</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              {voidError && <Alert severity="error" role="alert">{voidError}</Alert>}
              <TextField
                label="Lý do hủy nghĩa vụ"
                required
                multiline
                minRows={2}
                value={voidReason}
                disabled={voidObligationMutation.isPending}
                onChange={(e) => setVoidReason(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button type="button" variant="outlined" color="inherit" disabled={voidObligationMutation.isPending} onClick={() => setVoidTarget(null)}>
              Đóng
            </Button>
            <Button type="submit" variant="contained" color="error" disabled={voidObligationMutation.isPending}>
              {voidObligationMutation.isPending ? 'Đang hủy…' : 'Xác nhận hủy nghĩa vụ'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Paper>
  );
}
