import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography,
} from '@mui/material';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { adminOrdersApi, type AdminOrderDetail, type AdminOrderItem, type ReturnReceiptItemInput } from '../api/admin-orders.api';

interface OrderReturnReceiptDialogProps {
  order: AdminOrderDetail;
  onChanged: () => unknown;
}

interface LineDraft {
  received: string;
  restockable: string;
}

interface LineError {
  received?: string;
  restockable?: string;
}

type Outcome =
  | { kind: 'idle' }
  | { kind: 'unconfirmed'; message: string }
  | { kind: 'conflict'; message: string };

interface FrozenSnapshot {
  version: number;
  items: AdminOrderItem[];
}

const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 500;
const CONNECTION_MESSAGE = 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.';

function groupOrderItems(items: AdminOrderItem[]): AdminOrderItem[] {
  const byVariant = new Map<string, AdminOrderItem>();
  for (const item of items) {
    const existing = byVariant.get(item.variantId);
    if (!existing) byVariant.set(item.variantId, { ...item });
    else existing.quantity += item.quantity;
  }
  return Array.from(byVariant.values());
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function buildInitialLines(items: AdminOrderItem[]): Record<string, LineDraft> {
  const drafts: Record<string, LineDraft> = {};
  for (const item of items) {
    const qty = String(item.quantity);
    drafts[item.variantId] = { received: qty, restockable: qty };
  }
  return drafts;
}

export function OrderReturnReceiptDialog({ order, onChanged }: OrderReturnReceiptDialogProps) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [snapshot, setSnapshot] = useState<FrozenSnapshot>(() => ({
    version: order.version,
    items: groupOrderItems(order.items),
  }));
  const [lines, setLines] = useState<Record<string, LineDraft>>(() => buildInitialLines(snapshot.items));
  const [reason, setReason] = useState('');
  const [lineErrors, setLineErrors] = useState<Record<string, LineError>>({});
  const [reasonError, setReasonError] = useState('');
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' });

  const busy = useRef(false);
  const sentPayload = useRef<{ reason: string; items: ReturnReceiptItemInput[] } | null>(null);
  const postSubmitActionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pending && outcome.kind !== 'idle') {
      postSubmitActionRef.current?.focus();
    }
  }, [outcome.kind, pending]);

  function openDialog() {
    const grouped = groupOrderItems(order.items);
    setSnapshot({ version: order.version, items: grouped });
    setLines(buildInitialLines(grouped));
    setIdempotencyKey(crypto.randomUUID());
    setReason('');
    setLineErrors({});
    setReasonError('');
    setOutcome({ kind: 'idle' });
    sentPayload.current = null;
    setOpen(true);
  }

  function closeAndReload() {
    if (busy.current) return;
    setOpen(false);
    void onChanged();
  }

  function closeDialog() {
    if (busy.current) return;
    if (outcome.kind === 'unconfirmed' || outcome.kind === 'conflict') {
      closeAndReload();
      return;
    }
    setOpen(false);
  }

  function updateReceived(item: AdminOrderItem, value: string) {
    setLines((prev) => {
      const current = prev[item.variantId] ?? { received: '', restockable: '' };
      const parsedReceived = parseNonNegativeInt(value);
      const parsedRestockable = parseNonNegativeInt(current.restockable);
      let nextRestockable = current.restockable;
      if (parsedReceived !== null && parsedReceived <= item.quantity && parsedRestockable !== null && parsedRestockable > parsedReceived) {
        nextRestockable = String(parsedReceived);
      }
      return { ...prev, [item.variantId]: { received: value, restockable: nextRestockable } };
    });
    setLineErrors((prev) => {
      if (!prev[item.variantId]) return prev;
      const next = { ...prev };
      delete next[item.variantId];
      return next;
    });
  }

  function updateRestockable(variantId: string, value: string) {
    setLines((prev) => {
      const current = prev[variantId] ?? { received: '', restockable: '' };
      return { ...prev, [variantId]: { ...current, restockable: value } };
    });
    setLineErrors((prev) => {
      const current = prev[variantId];
      if (!current?.restockable) return prev;
      return { ...prev, [variantId]: current.received ? { received: current.received } : {} };
    });
  }

  function send(payload: { reason: string; items: ReturnReceiptItemInput[] }) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    sentPayload.current = payload;
    adminOrdersApi
      .receiveReturn(order.id, snapshot.version, payload.reason, payload.items, idempotencyKey)
      .then(() => {
        busy.current = false;
        setPending(false);
        setOpen(false);
        void onChanged();
      })
      .catch((cause: unknown) => {
        busy.current = false;
        setPending(false);
        if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) {
          setOutcome({ kind: 'conflict', message: cause.message });
        } else {
          setOutcome({
            kind: 'unconfirmed',
            message: cause instanceof ApiError ? cause.message : CONNECTION_MESSAGE,
          });
        }
      });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || outcome.kind !== 'idle') return;

    const nextLineErrors: Record<string, LineError> = {};
    const parsedItems: ReturnReceiptItemInput[] = [];

    for (const item of snapshot.items) {
      const draft = lines[item.variantId] ?? { received: '', restockable: '' };
      const received = parseNonNegativeInt(draft.received);
      const restockable = parseNonNegativeInt(draft.restockable);
      const err: LineError = {};

      if (received === null || received > item.quantity) {
        err.received = `Nhập số nguyên từ 0 đến ${item.quantity}.`;
      }
      const maxRestockable = received !== null && received <= item.quantity ? received : item.quantity;
      if (restockable === null || restockable > maxRestockable) {
        err.restockable = `Nhập số nguyên từ 0 đến ${maxRestockable}.`;
      }

      if (err.received || err.restockable) {
        nextLineErrors[item.variantId] = err;
      } else if (received !== null && restockable !== null) {
        parsedItems.push({
          variantId: item.variantId,
          receivedQuantity: received,
          restockableQuantity: restockable,
        });
      }
    }

    const trimmedReason = reason.trim();
    const nextReasonError = trimmedReason.length < MIN_REASON_LENGTH || trimmedReason.length > MAX_REASON_LENGTH
      ? `Nhập lý do từ ${MIN_REASON_LENGTH} đến ${MAX_REASON_LENGTH} ký tự.`
      : '';

    setLineErrors(nextLineErrors);
    setReasonError(nextReasonError);

    if (Object.keys(nextLineErrors).length > 0 || nextReasonError) return;
    send({ reason: trimmedReason, items: parsedItems });
  }

  const locked = pending || outcome.kind !== 'idle';
  const totalOrdered = snapshot.items.reduce((sum, item) => sum + item.quantity, 0);
  const totalReceived = snapshot.items.reduce((sum, item) => {
    const val = parseNonNegativeInt(lines[item.variantId]?.received ?? '');
    return sum + (val !== null ? Math.min(val, item.quantity) : 0);
  }, 0);
  const totalRestockable = snapshot.items.reduce((sum, item) => {
    const rec = parseNonNegativeInt(lines[item.variantId]?.received ?? '');
    const res = parseNonNegativeInt(lines[item.variantId]?.restockable ?? '');
    const maxRes = rec !== null ? Math.min(rec, item.quantity) : item.quantity;
    return sum + (res !== null ? Math.min(res, maxRes) : 0);
  }, 0);

  return <>
    <Button variant="contained" onClick={openDialog}>Nhận hàng hoàn về shop</Button>
    <Dialog open={open} onClose={closeDialog} aria-labelledby={titleId} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id={titleId} sx={{ overflowWrap: 'anywhere' }}>
          Nhận hàng hoàn đơn {order.code}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {snapshot.items.map((item) => {
              const draft = lines[item.variantId] ?? { received: '', restockable: '' };
              const err = lineErrors[item.variantId];
              return (
                <Box
                  key={item.variantId}
                  sx={{ p: 1.5, borderRadius: adminRadius.sm, border: `1px solid ${adminPalette.border}` }}
                >
                  <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{item.productName}</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.25, overflowWrap: 'anywhere' }}>
                    {item.sku} · {item.size} · {item.color} · Đã giao: {item.quantity}
                  </Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <TextField
                      label={`Thực nhận (${item.sku})`}
                      size="small"
                      fullWidth
                      disabled={locked}
                      value={draft.received}
                      onChange={(event) => updateReceived(item, event.target.value)}
                      error={Boolean(err?.received)}
                      helperText={err?.received}
                      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    />
                    <TextField
                      label={`Bán lại được (${item.sku})`}
                      size="small"
                      fullWidth
                      disabled={locked}
                      value={draft.restockable}
                      onChange={(event) => updateRestockable(item.variantId, event.target.value)}
                      error={Boolean(err?.restockable)}
                      helperText={err?.restockable}
                      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    />
                  </Stack>
                </Box>
              );
            })}

            <Box
              role="status"
              sx={{
                p: 1.5,
                borderRadius: adminRadius.sm,
                bgcolor: adminPalette.surfaceMuted,
                border: `1px solid ${adminPalette.border}`,
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Tổng thực nhận: {totalReceived}/{totalOrdered} · Sẽ cộng lại vào tồn kho: {totalRestockable} sản phẩm
              </Typography>
              {totalRestockable < totalOrdered && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  Phần thiếu hoặc hư hỏng ({totalOrdered - totalRestockable}) sẽ không được cộng vào tồn kho.
                </Typography>
              )}
            </Box>

            <TextField
              label="Lý do / ghi chú kiểm hàng"
              required
              fullWidth
              multiline
              minRows={2}
              disabled={locked}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (reasonError) setReasonError('');
              }}
              error={reasonError !== ''}
              helperText={reasonError}
              slotProps={{ htmlInput: { maxLength: MAX_REASON_LENGTH } }}
            />

            {outcome.kind !== 'idle' && <Alert severity="error">{outcome.message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          {outcome.kind === 'idle' && <>
            <Button onClick={closeDialog} disabled={pending}>Hủy</Button>
            <Button type="submit" variant="contained" disabled={pending}>Xác nhận nhận hoàn</Button>
          </>}
          {outcome.kind === 'unconfirmed' && <>
            <Button onClick={closeAndReload} disabled={pending}>Đóng và tải lại</Button>
            <Button
              ref={postSubmitActionRef}
              variant="contained"
              disabled={pending}
              onClick={() => { if (sentPayload.current) send(sentPayload.current); }}
            >
              Gửi lại
            </Button>
          </>}
          {outcome.kind === 'conflict' && (
            <Button ref={postSubmitActionRef} variant="contained" onClick={closeAndReload}>
              Đóng và tải lại
            </Button>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  </>;
}
