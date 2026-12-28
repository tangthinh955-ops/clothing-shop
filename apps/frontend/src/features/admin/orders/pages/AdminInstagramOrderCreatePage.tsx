import { Alert, Box, Button, Divider, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { formatMoney } from '../../../catalog/catalogFormat';
import { inventoryKey } from '../../inventory/api/inventory.api';
import { productsKey } from '../../products/api/products.api';
import { settingsApi, settingsKey } from '../../settings/api/settings.api';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';
import { adminOrdersApi, adminOrdersKey, type AdminInstagramOrderInput } from '../api/admin-orders.api';
import { InstagramOrderItemsPicker, type SelectedOrderItem } from '../components/InstagramOrderItemsPicker';

const EMAIL_PATTERN = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const PHONE_PATTERN = /^(\+?84|0)[\d\s.\-()]{8,14}$/;
const CONNECTION_ERROR = 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.';

interface FormDraft {
  method: 'COD' | 'BANK_TRANSFER';
  name: string;
  phone: string;
  email: string;
  province: string;
  district: string;
  ward: string;
  addressLine: string;
  note: string;
  internalNote: string;
}

const INITIAL_DRAFT: FormDraft = {
  method: 'COD', name: '', phone: '', email: '', province: '', district: '', ward: '', addressLine: '', note: '', internalNote: '',
};

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'unconfirmed'; message: string; payload: AdminInstagramOrderInput }
  | { kind: 'error'; message: string };

function validateOrderForm(items: SelectedOrderItem[], draft: FormDraft) {
  const fieldErrors: Record<string, string> = {};
  if (draft.name.trim().length < 2) fieldErrors.name = 'Nhập họ tên người nhận (ít nhất 2 ký tự).';
  if (!PHONE_PATTERN.test(draft.phone.trim())) fieldErrors.phone = 'Số điện thoại Việt Nam chưa hợp lệ.';
  const email = draft.email.trim();
  if (email && (email.length > 254 || !EMAIL_PATTERN.test(email))) fieldErrors.email = 'Email chưa hợp lệ.';
  if (draft.province.trim().length < 2) fieldErrors.province = 'Nhập tỉnh / thành phố (ít nhất 2 ký tự).';
  if (draft.ward.trim().length < 2) fieldErrors.ward = 'Nhập phường / xã (ít nhất 2 ký tự).';
  if (draft.addressLine.trim().length < 2) fieldErrors.addressLine = 'Nhập địa chỉ chi tiết (ít nhất 2 ký tự).';
  if (draft.note.trim().length > 500) fieldErrors.note = 'Ghi chú khách hàng tối đa 500 ký tự.';
  if (draft.internalNote.trim().length > 1000) fieldErrors.internalNote = 'Ghi chú nội bộ tối đa 1.000 ký tự.';
  const itemsError = items.length === 0 ? 'Chọn ít nhất một sản phẩm còn hàng.' : '';
  return { fieldErrors, itemsError, valid: Object.keys(fieldErrors).length === 0 && !itemsError };
}

function buildPayload(items: SelectedOrderItem[], draft: FormDraft, bankTransferAvailable: boolean): AdminInstagramOrderInput {
  const email = draft.email.trim();
  const district = draft.district.trim();
  const note = draft.note.trim();
  const internalNote = draft.internalNote.trim();
  return {
    method: bankTransferAvailable ? draft.method : 'COD',
    items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
    contact: { name: draft.name.trim(), phone: draft.phone.trim(), ...(email ? { email } : {}) },
    address: {
      province: draft.province.trim(),
      ...(district ? { district } : {}),
      ward: draft.ward.trim(),
      addressLine: draft.addressLine.trim(),
    },
    ...(note ? { note } : {}),
    ...(internalNote ? { internalNote } : {}),
  };
}

export function AdminInstagramOrderCreatePage() {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<SelectedOrderItem[]>([]);
  const [draft, setDraft] = useState<FormDraft>(INITIAL_DRAFT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [itemsError, setItemsError] = useState('');
  const [pending, setPending] = useState(false);
  const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });
  const busy = useRef(false);
  const idempotencyKey = useRef(crypto.randomUUID());

  const settings = useQuery({ queryKey: settingsKey, queryFn: settingsApi.adminView, retry: false });
  const bankTransferAvailable = Boolean(
    settings.data?.bankName
    && settings.data?.bankBin
    && settings.data?.bankAccountNumber
    && settings.data?.bankAccountName,
  );
  const subtotalVnd = items.reduce((sum, item) => sum + item.unitPriceVnd * item.quantity, 0);
  const shippingFeeVnd = settings.data?.shippingFeeVnd;
  const totalVnd = subtotalVnd + (shippingFeeVnd ?? 0);
  const formLocked = pending || submitState.kind === 'unconfirmed';

  function markEdited() {
    if (submitState.kind === 'error') {
      idempotencyKey.current = crypto.randomUUID();
      setSubmitState({ kind: 'idle' });
    }
  }

  function updateField<K extends keyof FormDraft>(field: K, value: FormDraft[K]) {
    markEdited();
    setDraft((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function fieldProps(field: keyof FormDraft, label: string, options: { required?: boolean; fullWidth?: boolean; multiline?: boolean; type?: string } = {}) {
    return {
      id: `${id}-${field}`,
      label,
      value: draft[field],
      disabled: formLocked,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateField(field, event.target.value),
      error: Boolean(fieldErrors[field]),
      helperText: fieldErrors[field],
      ...(options.required ? { required: true } : {}),
      ...(options.fullWidth ? { fullWidth: true } : {}),
      ...(options.multiline ? { multiline: true, minRows: 2 } : {}),
      ...(options.type ? { type: options.type } : {}),
    };
  }

  function handleAddItem(candidate: Omit<SelectedOrderItem, 'quantity'>) {
    markEdited();
    setItemsError('');
    setItems((current) => {
      const existing = current.find((item) => item.variantId === candidate.variantId);
      if (existing) {
        return current.map((item) =>
          item.variantId === candidate.variantId
            ? { ...item, quantity: Math.min(Math.min(item.available, 99), item.quantity + 1) }
            : item,
        );
      }
      if (current.length >= 50) return current;
      return [...current, { ...candidate, quantity: 1 }];
    });
  }

  function handleQuantityChange(variantId: string, quantity: number) {
    markEdited();
    setItems((current) =>
      current.map((item) => (
        item.variantId === variantId
          ? { ...item, quantity: Math.max(1, Math.min(Math.min(item.available, 99), quantity)) }
          : item
      )),
    );
  }

  function handleRemoveItem(variantId: string) {
    markEdited();
    setItems((current) => current.filter((item) => item.variantId !== variantId));
  }

  async function executeSubmit(payload: AdminInstagramOrderInput) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const created = await adminOrdersApi.createInstagramOrder(payload, idempotencyKey.current);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminOrdersKey }),
        queryClient.invalidateQueries({ queryKey: inventoryKey }),
        queryClient.invalidateQueries({ queryKey: productsKey }),
      ]);
      void navigate(`/admin/orders/${created.id}`, {
        replace: true,
        state: { createdCode: created.code, lookupToken: created.lookupToken },
      });
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500 && cause.status !== 408) {
        const mapped: Record<string, string> = {};
        let itemErr = '';
        for (const entry of cause.fieldErrors) {
          if (entry.field === 'items' || entry.field.startsWith('items.')) {
            if (!itemErr) itemErr = cause.message;
            continue;
          }
          const shortKey = entry.field.split('.').pop() ?? entry.field;
          if (!mapped[shortKey]) mapped[shortKey] = entry.message;
        }
        if (Object.keys(mapped).length > 0) setFieldErrors((prev) => ({ ...prev, ...mapped }));
        if (itemErr) setItemsError(itemErr);
        setSubmitState({ kind: 'error', message: cause.message });
      } else {
        setSubmitState({ kind: 'unconfirmed', message: cause instanceof ApiError ? cause.message : CONNECTION_ERROR, payload });
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formLocked) return;
    const validation = validateOrderForm(items, draft);
    setFieldErrors(validation.fieldErrors);
    setItemsError(validation.itemsError);
    if (!validation.valid) return;
    void executeSubmit(buildPayload(items, draft, bankTransferAvailable));
  }

  function handleResetAttempt() {
    if (pending) return;
    idempotencyKey.current = crypto.randomUUID();
    setSubmitState({ kind: 'idle' });
  }

  return (
    <Stack spacing={3} sx={{ minWidth: 0 }}>
      <title>{pageTitle('Tạo đơn Instagram | Quản trị')}</title>
      <AdminPageHeader backTo="/admin/orders" backLabel="Về danh sách đơn" title="Tạo đơn Instagram" />

      <Box component="form" noValidate aria-busy={pending} onSubmit={handleSubmit}>
        {submitState.kind !== 'idle' && <Alert severity="error" sx={{ mb: 2.5 }}>{submitState.message}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, alignItems: 'start', gap: 2.5 }}>
          <Stack spacing={2.5} sx={{ minWidth: 0 }}>
            <InstagramOrderItemsPicker
              items={items}
              disabled={formLocked}
              error={itemsError}
              onAdd={handleAddItem}
              onChangeQuantity={handleQuantityChange}
              onRemove={handleRemoveItem}
            />

            <Paper component="section" aria-labelledby="instagram-customer-title" elevation={0} sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
              <Stack spacing={2}>
                <Typography id="instagram-customer-title" component="h2" variant="h6">
                  Thông tin khách hàng & giao hàng
                </Typography>
                <TextField {...fieldProps('name', 'Họ tên người nhận', { required: true })} />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField {...fieldProps('phone', 'Số điện thoại', { required: true, fullWidth: true })} />
                  <TextField {...fieldProps('email', 'Email (tùy chọn)', { fullWidth: true, type: 'email' })} />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField {...fieldProps('province', 'Tỉnh / Thành phố', { required: true, fullWidth: true })} />
                  <TextField {...fieldProps('district', 'Quận / Huyện (tùy chọn)', { fullWidth: true })} />
                </Stack>
                <TextField {...fieldProps('ward', 'Phường / Xã', { required: true })} />
                <TextField {...fieldProps('addressLine', 'Địa chỉ chi tiết', { required: true })} />
                <TextField {...fieldProps('note', 'Ghi chú khách hàng (tùy chọn)', { multiline: true })} />
                <TextField {...fieldProps('internalNote', 'Ghi chú nội bộ (tùy chọn, ví dụ nick Instagram)', { multiline: true })} />
              </Stack>
            </Paper>
          </Stack>

          <Paper component="section" aria-labelledby="instagram-summary-title" elevation={0} sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
            <Stack spacing={2}>
              <Typography id="instagram-summary-title" component="h2" variant="h6">Tóm tắt đơn hàng</Typography>
              <FormControl component="fieldset" disabled={formLocked}>
                <FormLabel component="legend">Phương thức thanh toán</FormLabel>
                <RadioGroup
                  name="instagram-payment-method"
                  value={bankTransferAvailable ? draft.method : 'COD'}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === 'COD' || value === 'BANK_TRANSFER') updateField('method', value);
                  }}
                >
                  <FormControlLabel value="COD" control={<Radio />} label="Thanh toán khi nhận hàng (COD)" />
                  {bankTransferAvailable && (
                    <FormControlLabel value="BANK_TRANSFER" control={<Radio />} label="Chuyển khoản ngân hàng (VietQR)" />
                  )}
                </RadioGroup>
              </FormControl>
              <Stack spacing={1}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                  <Typography>Tạm tính</Typography>
                  <Typography sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(subtotalVnd)}</Typography>
                </Stack>
                <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                  <Typography>Phí giao dự kiến</Typography>
                  <Typography sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {shippingFeeVnd !== undefined ? formatMoney(shippingFeeVnd) : 'Theo cấu hình'}
                  </Typography>
                </Stack>
                <Divider />
                <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                  <Typography sx={{ fontWeight: 700 }}>Tổng dự kiến</Typography>
                  <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatMoney(totalVnd)}</Typography>
                </Stack>
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Giá và phí giao do máy chủ tính chốt khi tạo đơn. Kho sẽ được giữ ngay sau khi lưu.
              </Typography>
              {submitState.kind === 'unconfirmed' ? (
                <Stack spacing={1}>
                  <Button type="button" variant="contained" fullWidth disabled={pending} onClick={() => { void executeSubmit(submitState.payload); }}>
                    {pending ? 'Đang gửi lại…' : 'Gửi lại'}
                  </Button>
                  <Button type="button" variant="outlined" fullWidth disabled={pending} onClick={handleResetAttempt}>
                    Tạo đơn mới
                  </Button>
                </Stack>
              ) : (
                <Button type="submit" variant="contained" fullWidth disabled={pending}>
                  {pending ? 'Đang tạo đơn…' : 'Tạo đơn Instagram'}
                </Button>
              )}
            </Stack>
          </Paper>
        </Box>
      </Box>
    </Stack>
  );
}
