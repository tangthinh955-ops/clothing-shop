import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { adminPalette } from '../../../../theme/adminTheme';
import { ProductStatusChip } from '../../shared/components/StatusBadge';
import type { Product } from '../api/products.api';

export type StatusAction = 'publish' | 'hide';

const successMessages = { publish: 'Đã xuất bản sản phẩm.', hide: 'Đã ẩn sản phẩm.' } as const;

interface Props {
  product: Product;
  // undefined while the category list is unknown (loading or failed); publishing waits until it is known.
  categoryActive: boolean | undefined;
  unsaved: boolean;
  disabled: boolean;
  onChange: (action: StatusAction) => Promise<void>;
}

export function ProductStatusPanel({ product, categoryActive, unsaved, disabled, onChange }: Props) {
  const [pending, setPending] = useState<StatusAction | null>(null);
  const [message, setMessage] = useState<{ severity: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const busy = useRef(false);
  const published = product.status === 'PUBLISHED';

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);
  // Mirrors the backend publish rule on saved data; the server stays the authority and rechecks it.
  const conditions = [
    { label: 'Danh mục đang bật', met: categoryActive === true, note: categoryActive === undefined ? 'Chưa kiểm tra được danh mục' : '' },
    { label: 'Có ít nhất 1 ảnh đã lưu', met: product.images.length > 0, note: '' },
    { label: 'Có ít nhất 1 biến thể đang bật', met: product.variants.some((variant) => variant.active), note: '' },
  ];
  const ready = conditions.every((condition) => condition.met);
  const locked = disabled || pending !== null;
  const encodedSlug = encodeURIComponent(product.slug);
  const storefrontUrl = `/products/${encodedSlug}`;

  async function copyShareLink() {
    const shareUrl = `${window.location.origin}/api/v1/share/products/${encodedSlug}`;
    try {
      if (!navigator.clipboard?.writeText) {
        setMessage({ severity: 'info', text: `Trình duyệt không hỗ trợ sao chép tự động. Link chia sẻ: ${shareUrl}` });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setMessage({ severity: 'info', text: `Không sao chép được tự động. Link chia sẻ: ${shareUrl}` });
    }
  }

  async function run(action: StatusAction) {
    if (busy.current || disabled) return;
    busy.current = true;
    setPending(action);
    setMessage(null);
    try {
      await onChange(action);
      setMessage({ severity: 'success', text: successMessages[action] });
    } catch (cause: unknown) {
      setMessage({ severity: 'error', text: cause instanceof ApiError ? cause.message : 'Chưa đổi được trạng thái. Vui lòng thử lại.' });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  return <Stack spacing={2} aria-busy={locked}>
    <Stack direction="row" useFlexGap sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <Typography component="h2" variant="h5">Trạng thái</Typography>
      <ProductStatusChip status={product.status} />
    </Stack>
    {message && <Alert severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Alert>}
    {published ? <>
      <Typography variant="body2" color="text.secondary">Khách đang xem được sản phẩm này. Ẩn sản phẩm để gỡ khỏi cửa hàng mà không xóa dữ liệu.</Typography>
      <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button variant="outlined" size="small" disabled={locked} onClick={() => { void run('hide'); }}>
          {pending === 'hide' ? 'Đang ẩn…' : 'Ẩn sản phẩm'}
        </Button>
        <Button component="a" href={storefrontUrl} target="_blank" rel="noopener noreferrer" variant="outlined" size="small">
          Xem trên cửa hàng
        </Button>
        <Button type="button" variant="outlined" size="small" onClick={() => { void copyShareLink(); }}>
          {copied ? 'Đã sao chép link' : 'Copy link chia sẻ'}
        </Button>
      </Stack>
    </> : <>
      <Typography variant="body2" color="text.secondary">Điều kiện xuất bản (theo dữ liệu đã lưu):</Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {conditions.map((condition) => <Box component="li" key={condition.label} sx={{ mb: 0.5 }}>
          <Typography component="span" sx={{ fontWeight: 600, color: condition.met ? adminPalette.success : adminPalette.error }}>
            {condition.met ? 'Đạt' : 'Chưa đạt'}
          </Typography>
          <Typography component="span">{' — '}</Typography>
          <Typography component="span">{condition.label}</Typography>
          {condition.note && <Typography variant="body2" color="text.secondary">{condition.note}</Typography>}
        </Box>)}
      </Box>
      {unsaved && <Alert severity="warning" role="status">Lưu hoặc hủy các thay đổi đang nhập trước khi xuất bản.</Alert>}
      <Button variant="contained" sx={{ alignSelf: 'flex-start' }} disabled={locked || !ready || unsaved} onClick={() => { void run('publish'); }}>
        {pending === 'publish' ? 'Đang xuất bản…' : 'Xuất bản'}
      </Button>
    </>}
  </Stack>;
}
