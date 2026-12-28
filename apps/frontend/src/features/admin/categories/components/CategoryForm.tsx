import { Alert, Box, Button, Checkbox, DialogActions, FormControlLabel, Stack, TextField } from '@mui/material';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { slugifyVietnamese } from '../../shared/slugify';
import type { CategoryInput } from '../api/categories.api';

interface Props {
  onSubmit: (input: CategoryInput) => Promise<void>;
  mode?: 'create' | 'edit';
  initialValues?: CategoryInput;
  productCount?: number;
  disabled?: boolean;
  onCancel?: () => void;
  onPendingChange?: (pending: boolean) => void;
}

export function CategoryForm({ onSubmit, mode = 'create', initialValues, productCount = 0, disabled = false, onCancel, onPendingChange }: Props) {
  const [name, setName] = useState(initialValues?.name ?? '');
  const [slug, setSlug] = useState(initialValues?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(mode === 'edit' || Boolean(initialValues?.slug));
  const [active, setActive] = useState(initialValues?.active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const busy = useRef(false);
  const errorSummary = useRef<HTMLDivElement>(null);
  const formId = useId();
  const locked = pending || disabled;
  const label = mode === 'edit' ? 'Sửa danh mục' : 'Thêm danh mục';

  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  function handleNameChange(nextName: string) {
    setName(nextName);
    if (mode === 'create' && !slugTouched) {
      setSlug(slugifyVietnamese(nextName));
    }
  }

  function handleSlugChange(nextSlug: string) {
    setSlugTouched(true);
    setSlug(nextSlug);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Prevent a second submit even before React paints the disabled button.
    if (busy.current || disabled) return;
    busy.current = true;
    onPendingChange?.(true);
    setPending(true);
    setError('');
    setFields({});
    try {
      await onSubmit({ name, slug, active });
      if (mode === 'create') {
        setName('');
        setSlug('');
        setSlugTouched(false);
        setActive(true);
      }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        setError(cause.code === 'CONFLICT'
          ? mode === 'edit' ? 'Danh mục đã thay đổi hoặc đường dẫn bị trùng. Hãy tải dữ liệu mới và kiểm tra lại.'
            : 'Đường dẫn danh mục đã được sử dụng.'
          : cause.message);
        setFields(Object.fromEntries(cause.fieldErrors.map((field) => [field.field, field.message])));
      } else {
        setError('Chưa lưu được danh mục. Vui lòng thử lại.');
      }
    } finally {
      busy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return <Box component="form" noValidate aria-label={label} aria-busy={locked}
    onSubmit={(event) => { void submit(event); }}>
    <Stack spacing={2.5}>
      {error && <Alert severity="error" ref={errorSummary} tabIndex={-1}>{error}</Alert>}
      <TextField
        id={`${formId}-name`}
        name="name"
        label="Tên danh mục"
        placeholder="Ví dụ: Áo thun, Quần tây…"
        value={name}
        disabled={locked}
        onChange={(event) => handleNameChange(event.target.value)}
        error={Boolean(fields['name'])}
        helperText={fields['name'] ?? 'Tên hiển thị trên thanh menu và bộ lọc của cửa hàng.'}
        slotProps={{ htmlInput: { required: true, minLength: 2, maxLength: 80 } }}
      />
      <TextField
        id={`${formId}-slug`}
        name="slug"
        label="Đường dẫn danh mục"
        placeholder="ao-thun"
        value={slug}
        disabled={locked}
        onChange={(event) => handleSlugChange(event.target.value)}
        error={Boolean(fields['slug'])}
        helperText={fields['slug'] ?? (mode === 'create'
          ? 'Tự tạo từ tên danh mục, bạn có thể sửa lại. Chỉ gồm chữ thường không dấu, số và dấu gạch ngang.'
          : 'Chỉ gồm chữ thường không dấu, số và dấu gạch ngang (ví dụ: ao-thun).')}
        slotProps={{ htmlInput: { required: true, maxLength: 120, pattern: '[a-z0-9]+(-[a-z0-9]+)*' } }}
      />
      <FormControlLabel
        label={mode === 'edit' ? 'Bật danh mục' : 'Bật danh mục khi tạo'}
        control={<Checkbox name="active" checked={active} disabled={locked} onChange={(event) => setActive(event.target.checked)} />}
      />
      {mode === 'edit' && !active && productCount > 0 && (
        <Alert severity="warning">
          Tắt danh mục này sẽ ẩn toàn bộ {productCount} sản phẩm thuộc danh mục khỏi cửa hàng.
        </Alert>
      )}
      <DialogActions sx={{ px: 0, pb: 0, pt: 1, gap: 1, flexWrap: 'wrap' }}>
        {onCancel && <Button type="button" variant="text" onClick={onCancel} disabled={locked}>Hủy</Button>}
        <Button type="submit" variant="contained" disabled={locked} sx={{ minWidth: 140 }}>
          {pending ? 'Đang lưu…' : mode === 'edit' ? 'Lưu thay đổi' : 'Lưu danh mục'}
        </Button>
      </DialogActions>
    </Stack>
  </Box>;
}
