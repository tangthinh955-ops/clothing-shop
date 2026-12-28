import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import type { AdjustmentInput, AdjustmentResult, InventoryItem } from '../api/inventory.api';

interface Props {
  stock: InventoryItem;
  onSave: (input: AdjustmentInput, idempotencyKey: string) => Promise<AdjustmentResult>;
  onReload: () => void;
  onClose: () => void;
}

// A lost response may still have been committed server-side, so locked states below only allow
// replaying the exact same key/body/version or closing and refetching stock — never editing content.
const MAX_STOCK = 1_000_000;
const QUICK_STEPS = [-10, -5, 5, 10] as const;
const QUICK_REASONS = [
  'Nhập hàng mới', 'Kiểm kho thực tế', 'Hàng lỗi / hỏng', 'Bán trực tiếp / Instagram', 'Nhận lại hàng đổi/trả',
] as const;
const STEP_BUTTON_SX = { minWidth: 44, height: 44, px: 0, fontSize: '1.125rem', flexShrink: 0 } as const;
const BANNER_TONES = {
  neutral: { bgcolor: adminPalette.surfaceMuted, borderColor: adminPalette.border, color: adminPalette.inkMuted },
  increase: { bgcolor: adminPalette.successSoft, borderColor: adminPalette.success, color: adminPalette.success },
  decrease: { bgcolor: adminPalette.warningSoft, borderColor: adminPalette.warning, color: adminPalette.warning },
  error: { bgcolor: adminPalette.errorSoft, borderColor: adminPalette.error, color: adminPalette.error },
} as const;

type FieldErrors = { delta?: string; reason?: string };

type Outcome =
  | { kind: 'editing' }
  | { kind: 'saved'; result: AdjustmentResult }
  | { kind: 'unconfirmed'; message: string }
  | { kind: 'conflict'; message: string };

type DeltaResolution = { delta: number; error: null } | { delta: null; error: string };

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value <= MAX_STOCK ? value : null;
}

function resolveTargetDelta(raw: string, currentOnHand: number): DeltaResolution {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return { delta: null, error: 'Nhập số nguyên không âm, ví dụ 0 hoặc 20.' };
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value > MAX_STOCK) return { delta: null, error: 'Tồn thực có tối đa 1.000.000.' };
  const delta = value - currentOnHand;
  if (delta === 0) return { delta: null, error: 'Tồn mới phải khác tồn thực có hiện tại.' };
  return { delta, error: null };
}

function buildDiffBanner(target: number, snapshot: InventoryItem) {
  const delta = target - snapshot.onHand;
  const nextAvailable = target - snapshot.reserved;
  if (delta === 0) return { text: `Chưa thay đổi so với tồn hiện tại (${snapshot.onHand}).`, ...BANNER_TONES.neutral };
  const changeLabel = delta > 0 ? `Tăng +${delta}` : `Giảm ${Math.abs(delta)}`;
  if (target < snapshot.reserved) {
    return {
      text: `${changeLabel} · Tồn thực có: ${snapshot.onHand} → ${target} · Lưu ý: nhỏ hơn lượng đang giữ (${snapshot.reserved}), máy chủ sẽ từ chối.`,
      ...BANNER_TONES.error,
    };
  }
  if (delta > 0) {
    return { text: `${changeLabel} · Tồn thực có: ${snapshot.onHand} → ${target} · Còn bán: ${nextAvailable}`, ...BANNER_TONES.increase };
  }
  return { text: `${changeLabel} · Tồn thực có: ${snapshot.onHand} → ${target} · Còn bán: ${nextAvailable}`, ...BANNER_TONES.decrease };
}

export function AdjustmentDialog({ stock, onSave, onReload, onClose }: Props) {
  const [key] = useState(() => crypto.randomUUID());
  // Row snapshot frozen like the product editor: a background refetch must not rebase expectedVersion.
  const [snapshot] = useState(stock);
  const [targetInput, setTargetInput] = useState(() => String(stock.onHand));
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'editing' });
  const busy = useRef(false);
  const sentInput = useRef<AdjustmentInput | null>(null);
  const postSubmitActionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pending && outcome.kind !== 'editing') {
      postSubmitActionRef.current?.focus();
    }
  }, [outcome.kind, pending]);

  function setBusy(value: boolean) {
    busy.current = value;
    setPending(value);
  }

  function updateTarget(value: string) {
    setTargetInput(value);
    setFieldErrors((prev) => (prev.delta ? (prev.reason ? { reason: prev.reason } : {}) : prev));
  }

  function updateReason(value: string) {
    setReason(value);
    setFieldErrors((prev) => (prev.reason ? (prev.delta ? { delta: prev.delta } : {}) : prev));
  }

  function close() {
    if (busy.current) return;
    // Escape/backdrop after an unconfirmed or conflicting save must not leave stale stock behind.
    if (outcome.kind === 'unconfirmed' || outcome.kind === 'conflict') onReload();
    else onClose();
  }

  function send(input: AdjustmentInput) {
    if (busy.current) return;
    setBusy(true);
    onSave(input, key)
      .then((result) => {
        setOutcome({ kind: 'saved', result });
        setBusy(false);
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 409) setOutcome({ kind: 'conflict', message: cause.message });
        else setOutcome({
          kind: 'unconfirmed',
          message: cause instanceof ApiError ? cause.message : 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.',
        });
        setBusy(false);
      });
  }

  function applyStep(step: number) {
    setTargetInput((prev) => {
      const base = parseNonNegativeInt(prev) ?? snapshot.onHand;
      const next = step < 0 ? Math.max(snapshot.reserved, base + step) : Math.min(MAX_STOCK, base + step);
      return String(next);
    });
    setFieldErrors((prev) => (prev.delta ? (prev.reason ? { reason: prev.reason } : {}) : prev));
  }

  function validate(): { input: AdjustmentInput | null; errors: FieldErrors } {
    const trimmedReason = reason.trim();
    const errors: FieldErrors = {};
    const deltaResult = resolveTargetDelta(targetInput, snapshot.onHand);
    if (deltaResult.error) errors.delta = deltaResult.error;
    if (trimmedReason.length < 3) errors.reason = 'Lý do cần ít nhất 3 ký tự.';
    else if (trimmedReason.length > 300) errors.reason = 'Lý do tối đa 300 ký tự.';
    if (deltaResult.delta === null || errors.reason) return { input: null, errors };
    return {
      input: { variantId: snapshot.variantId, delta: deltaResult.delta, reason: trimmedReason, expectedVersion: snapshot.version },
      errors: {},
    };
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || outcome.kind !== 'editing') return;
    const { input, errors } = validate();
    setFieldErrors(errors);
    if (!input) return;
    sentInput.current = input;
    send(input);
  }

  function resend() {
    if (busy.current || !sentInput.current) return;
    setFieldErrors({});
    send(sentInput.current);
  }

  const locked = pending || outcome.kind !== 'editing';
  const unconfirmed = outcome.kind === 'unconfirmed';
  const parsedTarget = parseNonNegativeInt(targetInput);
  const atMin = parsedTarget !== null && parsedTarget <= snapshot.reserved;
  const atMax = parsedTarget !== null && parsedTarget >= MAX_STOCK;
  const diffBanner = outcome.kind === 'editing' && parsedTarget !== null ? buildDiffBanner(parsedTarget, snapshot) : null;
  const stockHelperText = snapshot.reserved > 0
    ? `Tối thiểu bằng lượng đang giữ (${snapshot.reserved}).`
    : 'Nhập số tồn thực tế mới (0–1.000.000).';

  return <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="adjust-inventory-title">
    <DialogTitle id="adjust-inventory-title" sx={{ overflowWrap: 'anywhere' }}>Điều chỉnh {snapshot.sku}</DialogTitle>
    <Box component="form" noValidate onSubmit={submit}>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Box sx={{ bgcolor: adminPalette.surfaceMuted, border: `1px solid ${adminPalette.border}`, borderRadius: '10px', p: 1.75 }}>
            <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{snapshot.productName}</Typography>
            <Typography variant="body2" color="text.secondary">{snapshot.size} · {snapshot.color}</Typography>
            <Box component="dl" sx={{
              display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1,
              mt: 1.25, mb: 0, pt: 1.25, borderTop: `1px solid ${adminPalette.border}`,
            }}>
              {[
                { label: 'Tồn thực có', value: snapshot.onHand },
                { label: 'Đang giữ', value: snapshot.reserved },
                { label: 'Còn bán', value: snapshot.available },
              ].map((metric) => <Box key={metric.label} sx={{ minWidth: 0 }}>
                <Typography component="dt" variant="caption" color="text.secondary" sx={{ display: 'block' }}>{metric.label}</Typography>
                <Typography component="dd" variant="subtitle1" sx={{ m: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {metric.value}
                </Typography>
              </Box>)}
            </Box>
          </Box>

          <Stack spacing={1.25}>
            <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1 }}>
              <Button type="button" variant="outlined" aria-label="Giảm 1" disabled={locked || atMin}
                onClick={() => applyStep(-1)} sx={STEP_BUTTON_SX}>
                −
              </Button>
              <TextField label="Tồn thực có mới" name="targetStock" value={targetInput} disabled={locked} autoComplete="off"
                fullWidth size="small" error={Boolean(fieldErrors.delta)} helperText={fieldErrors.delta ?? stockHelperText}
                onChange={(event) => updateTarget(event.target.value)}
                slotProps={{ htmlInput: {
                  inputMode: 'numeric', maxLength: 9,
                  style: { textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' },
                } }} />
              <Button type="button" variant="outlined" aria-label="Tăng 1" disabled={locked || atMax}
                onClick={() => applyStep(1)} sx={STEP_BUTTON_SX}>
                +
              </Button>
            </Stack>
            <Stack direction="row" role="group" aria-label="Điều chỉnh nhanh" useFlexGap sx={{ gap: 0.75, flexWrap: 'wrap' }}>
              {QUICK_STEPS.map((step) => <Button key={step} type="button" size="small" variant="outlined"
                disabled={locked || (step < 0 ? atMin : atMax)} onClick={() => applyStep(step)}
                sx={{ minWidth: 48, fontVariantNumeric: 'tabular-nums' }}>
                {step > 0 ? `+${step}` : String(step)}
              </Button>)}
              <Button type="button" size="small" variant="outlined" disabled={locked || snapshot.reserved > 0 || parsedTarget === 0}
                onClick={() => updateTarget('0')}>
                Về 0
              </Button>
            </Stack>
          </Stack>

          {diffBanner && <Box role="status" sx={{
            px: 1.5, py: 1.25, borderRadius: adminRadius.sm,
            border: `1px solid ${diffBanner.borderColor}`, bgcolor: diffBanner.bgcolor, color: diffBanner.color,
          }}>
            <Typography variant="body2" sx={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{diffBanner.text}</Typography>
          </Box>}

          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>Chọn nhanh lý do</Typography>
            <Stack direction="row" role="group" aria-label="Chọn nhanh lý do" useFlexGap sx={{ gap: 0.75, flexWrap: 'wrap' }}>
              {QUICK_REASONS.map((preset) => {
                const selected = reason.trim() === preset;
                return <Button key={preset} type="button" size="small" variant="outlined" aria-pressed={selected} disabled={locked}
                  onClick={() => updateReason(preset)}
                  sx={{
                    minHeight: { xs: 44, sm: 32 }, px: 1.25, py: 0.25, fontSize: '0.8125rem', fontWeight: selected ? 600 : 500,
                    bgcolor: selected ? adminPalette.primarySoft : adminPalette.surface,
                    borderColor: selected ? adminPalette.primary : adminPalette.borderStrong,
                    color: selected ? adminPalette.primary : adminPalette.ink,
                    '&:hover': { bgcolor: selected ? adminPalette.primarySoft : adminPalette.surfaceMuted, borderColor: adminPalette.primary },
                    '&.Mui-disabled': { opacity: 0.6 },
                  }}>
                  {preset}
                </Button>;
              })}
            </Stack>
          </Box>

          <TextField label="Lý do điều chỉnh" name="reason" value={reason} multiline minRows={2} disabled={locked}
            onChange={(event) => updateReason(event.target.value)}
            error={Boolean(fieldErrors.reason)} helperText={fieldErrors.reason ?? '3–300 ký tự.'}
            slotProps={{ htmlInput: { maxLength: 300 } }} />

          {outcome.kind === 'conflict' && <Alert severity="error">{outcome.message}</Alert>}
          {unconfirmed && <Alert severity="error">
            {outcome.message} Không rõ máy chủ đã ghi điều chỉnh chưa — không sửa nội dung, hãy gửi lại đúng phần cũ hoặc tải lại tồn.
          </Alert>}
          {outcome.kind === 'saved' && <Stack spacing={1}>
            <Alert severity="success">Đã lưu điều chỉnh tồn kho.</Alert>
            <Typography role="status">Khả dụng: {outcome.result.available}</Typography>
          </Stack>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, pt: 1, gap: 1, flexWrap: 'wrap' }}>
        {outcome.kind === 'saved' && <Button ref={postSubmitActionRef} variant="contained" onClick={onClose}>Đóng</Button>}
        {outcome.kind === 'editing' && <>
          <Button type="button" variant="text" disabled={pending} onClick={close}>Hủy</Button>
          <Button type="submit" variant="contained" disabled={pending}>Lưu điều chỉnh</Button>
        </>}
        {(unconfirmed || outcome.kind === 'conflict') && <>
          <Button ref={outcome.kind === 'conflict' ? postSubmitActionRef : undefined} variant="outlined" disabled={pending} onClick={onReload}>Đóng và tải lại tồn</Button>
          {unconfirmed && <Button ref={postSubmitActionRef} variant="contained" disabled={pending} onClick={resend}>Gửi lại</Button>}
        </>}
      </DialogActions>
    </Box>
  </Dialog>;
}
