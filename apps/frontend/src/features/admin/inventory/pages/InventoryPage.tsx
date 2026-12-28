import {
  Alert, Box, Button, Link, Pagination, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { adminPalette, adminRadius } from '../../../../theme/adminTheme';
import { AdminEmptyState } from '../../shared/components/AdminEmptyState';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';
import { StockBadge } from '../../shared/components/StatusBadge';
import { productsKey } from '../../products/api/products.api';
import { inventoryApi, inventoryKey, type AdjustmentResult, type InventoryItem, type InventoryList, type InventoryStockState } from '../api/inventory.api';
import { AdjustmentDialog } from '../components/AdjustmentDialog';
import { MovementHistory } from '../components/MovementHistory';

const VARIANT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STOCK_STATES = new Set<InventoryStockState>(['out', 'low', 'reserved']);
const STOCK_STATE_OPTIONS: ReadonlyArray<{ value: '' | InventoryStockState; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'out', label: 'Hết hàng' },
  { value: 'low', label: 'Sắp hết' },
  { value: 'reserved', label: 'Đang giữ' },
];

// Apply a saved adjustment to every cached inventory page so the row stays correct without a refetch.
function applyStockUpdate(cache: { setQueriesData: ReturnType<typeof useQueryClient>['setQueriesData'] }, updated: AdjustmentResult) {
  cache.setQueriesData<InventoryList>({ queryKey: inventoryKey }, (list) => list ? {
    ...list,
    items: list.items.map((item) => item.variantId === updated.variantId ? {
      ...item, onHand: updated.onHand, reserved: updated.reserved, available: updated.available, version: updated.version,
    } : item),
  } : list);
}

function ProductTitle({ item, variant }: { item: InventoryItem; variant: 'mobile' | 'desktop' }) {
  const titleNode = item.productId ? (
    <Link component={RouterLink} to={`/admin/products/${encodeURIComponent(item.productId)}`} color="inherit" underline="hover">
      {item.productName}
    </Link>
  ) : item.productName;

  return (
    <Box>
      {variant === 'mobile' ? (
        <Typography component="h2" variant="h6" sx={{ mb: 0.5 }}>{titleNode}</Typography>
      ) : (
        <Typography component="h2" variant="body1" sx={{ fontWeight: 600, fontSize: '0.9375rem', overflowWrap: 'anywhere' }}>
          {titleNode}
        </Typography>
      )}
      {item.variantActive === false && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          (Biến thể đang tắt)
        </Typography>
      )}
    </Box>
  );
}

export function InventoryPage() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const cache = useQueryClient();
  const [search, setSearch] = useSearchParams();
  const [adjusting, setAdjusting] = useState<InventoryItem | null>(null);
  const [history, setHistory] = useState<InventoryItem | null>(null);
  const variantId = search.get('variantId') ?? '';
  const q = (search.get('q') ?? '').trim();
  const rawStockState = search.get('stockState') ?? '';
  const validStockState = rawStockState === '' || VALID_STOCK_STATES.has(rawStockState as InventoryStockState);
  const stockState = validStockState && rawStockState !== '' ? (rawStockState as InventoryStockState) : undefined;
  const rawPage = search.get('page') ?? '1';
  const page = Number(rawPage);
  const validPage = /^\d+$/.test(rawPage) && Number.isInteger(page) && page >= 1 && page <= 100000;
  const validSearch = q.length <= 80;
  const validVariant = variantId === '' || VARIANT_ID_PATTERN.test(variantId);
  const inventory = useQuery({
    queryKey: [...inventoryKey, variantId, q, stockState ?? '', page],
    queryFn: () => inventoryApi.list(q, page, validVariant ? variantId : undefined, stockState),
    enabled: validPage && validSearch && validVariant && validStockState, retry: false,
  });

  function changeSearch(term: string, nextPage: number) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (term) next.set('q', term);
      else next.delete('q');
      next.set('page', String(nextPage));
      return next;
    });
  }

  function changeStockState(nextState: '' | InventoryStockState) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (nextState) next.set('stockState', nextState);
      else next.delete('stockState');
      next.set('page', '1');
      return next;
    });
  }

  function clearVariantFilter() {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('variantId');
      next.set('page', '1');
      return next;
    });
  }

  function saveAdjustment(input: Parameters<typeof inventoryApi.adjust>[0], key: string) {
    return inventoryApi.adjust(input, key).then((updated) => {
      applyStockUpdate(cache, updated);
      void cache.invalidateQueries({ queryKey: productsKey });
      return updated;
    });
  }

  function reloadInventory() {
    void cache.invalidateQueries({ queryKey: inventoryKey });
    setAdjusting(null);
  }

  return <Stack spacing={3} sx={{ minWidth: 0 }}>
    <title>{pageTitle('Tồn kho | Quản trị')}</title>
    <AdminPageHeader
      title="Tồn kho"
      subtitle="Xem tồn theo từng SKU. Còn bán = tồn thực có − đang giữ."
    />

    <Paper elevation={0} sx={{ p: { xs: 2, sm: 2.5 } }}>
      <Stack spacing={2}>
        <Box component="form" key={q} role="search" aria-label="Tìm kiếm tồn kho" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const term = data.get('q');
          if (typeof term === 'string') changeSearch(term.trim(), 1);
        }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ gap: 1.5, alignItems: { sm: 'flex-start' } }}>
            <TextField name="q" label="Tìm theo SKU hoặc tên sản phẩm" defaultValue={q} fullWidth size="small"
              slotProps={{ htmlInput: { maxLength: 80 } }} helperText="Tối đa 80 ký tự. Nhấn Enter hoặc Tìm kiếm để áp dụng." />
            <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', flexShrink: 0 }}>
              <Button type="submit" variant="contained">Tìm kiếm</Button>
              {q && <Button type="button" variant="outlined" onClick={() => changeSearch('', 1)}>Xóa tìm kiếm</Button>}
            </Stack>
          </Stack>
        </Box>

        <Stack direction="row" role="group" aria-label="Lọc trạng thái tồn kho" useFlexGap sx={{
          p: 0.5, borderRadius: '9px', bgcolor: adminPalette.canvas, border: `1px solid ${adminPalette.border}`,
          flexWrap: 'wrap', gap: 0.5, alignSelf: 'flex-start', maxWidth: '100%',
        }}>
          {STOCK_STATE_OPTIONS.map((option) => {
            const selected = (stockState ?? '') === option.value;
            return (
              <Button
                key={option.value || 'all'}
                type="button"
                size="small"
                variant={selected ? 'contained' : 'text'}
                color={selected ? 'primary' : 'inherit'}
                aria-pressed={selected}
                onClick={() => changeStockState(option.value)}
                sx={{
                  minHeight: { xs: 44, sm: 32 },
                  px: 1.25,
                  fontSize: '0.8125rem',
                  borderRadius: '6px',
                  color: selected ? 'primary.contrastText' : 'text.secondary',
                }}
              >
                {option.label}
              </Button>
            );
          })}
        </Stack>
      </Stack>
    </Paper>

    {validVariant && variantId !== '' && (
      <Alert
        severity="info"
        sx={{ alignItems: 'center' }}
        action={
          <Button color="inherit" size="small" variant="outlined" onClick={clearVariantFilter} sx={{ whiteSpace: 'nowrap' }}>
            Xem tất cả tồn kho
          </Button>
        }
      >
        Đang lọc theo 1 biến thể cụ thể.
      </Alert>
    )}

    {!validPage || !validSearch || !validVariant || !validStockState ? <Stack spacing={2}>
      <Alert severity="error">{!validPage ? 'Số trang không hợp lệ.' : !validSearch ? 'Từ khóa tối đa 80 ký tự.'
        : !validVariant ? 'Lọc biến thể không hợp lệ.' : 'Trạng thái lọc tồn kho không hợp lệ.'}</Alert>
      {!validPage && <Box><Button variant="outlined" onClick={() => changeSearch(q, 1)}>Về trang đầu</Button></Box>}
      {!validVariant && <Box><Button variant="outlined" onClick={() => setSearch((previous) => {
        const next = new URLSearchParams(previous);
        next.delete('variantId');
        return next;
      })}>Xóa lọc sản phẩm</Button></Box>}
      {!validStockState && <Box><Button variant="outlined" onClick={() => changeStockState('')}>Xem tất cả tồn kho</Button></Box>}
    </Stack> : <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      {inventory.isPending && <AdminLoadingState label="Đang tải tồn kho…" variant="table" />}
      {inventory.isError && <AdminErrorState
        message={`${inventory.error instanceof ApiError ? inventory.error.message : 'Chưa tải được tồn kho. Vui lòng thử lại.'}${inventory.data ? ' Số liệu bên dưới là lần tải trước, có thể đã thay đổi.' : ''}`}
        retryLabel="Tải lại tồn kho"
        retrying={inventory.isFetching}
        onRetry={() => { void inventory.refetch({ cancelRefetch: false }); }}
      />}
      {inventory.isFetching && !inventory.isPending && <Typography role="status" color="text.secondary">Đang cập nhật tồn kho…</Typography>}
      {inventory.data && <>
        <Typography role="status" variant="body2" color="text.secondary">Tìm thấy {inventory.data.total} SKU.</Typography>
        {inventory.data.items.length === 0 ? <AdminEmptyState
          message={page > 1 ? 'Trang này không có SKU.'
            : q ? 'Không có SKU khớp từ khóa tìm kiếm.'
            : stockState ? 'Không có SKU phù hợp với bộ lọc trạng thái.'
            : 'Chưa có SKU nào. Hãy tạo sản phẩm và biến thể trước.'}
          action={page > 1
            ? <Button variant="outlined" onClick={() => changeSearch(q, 1)}>Về trang đầu</Button>
            : stockState
              ? <Button variant="outlined" onClick={() => changeStockState('')}>Xem tất cả tồn kho</Button>
              : undefined}
        /> : isMobile ? (
          <Stack component="ul" aria-label="Danh sách tồn kho" spacing={2} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {inventory.data.items.map((item) => (
              <Paper component="li" key={item.variantId} aria-label={item.sku} elevation={0}
                sx={{ p: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
                <ProductTitle item={item} variant="mobile" />
                <Typography sx={{ fontFamily: 'monospace', fontSize: '0.875rem', fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {item.sku}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{item.size} · {item.color}</Typography>
                <Box component="dl" sx={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 1.5,
                  mt: 2,
                  mb: 0,
                  p: 1.5,
                  borderRadius: adminRadius.sm,
                  bgcolor: adminPalette.surfaceMuted,
                  border: `1px solid ${adminPalette.border}`,
                }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="dt" variant="caption" color="text.secondary" sx={{ display: 'block' }}>Tồn thực có</Typography>
                    <Typography component="dd" variant="h6" sx={{ m: 0, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                      {item.onHand}
                    </Typography>
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="dt" variant="caption" color="text.secondary" sx={{ display: 'block' }}>Đang giữ</Typography>
                    <Typography component="dd" variant="h6" sx={{ m: 0, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                      {item.reserved}
                    </Typography>
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="dt" variant="caption" color="text.secondary" sx={{ display: 'block' }}>Còn bán</Typography>
                    <Box component="dd" sx={{ m: 0, mt: 0.25 }}>
                      <StockBadge available={item.available} />
                    </Box>
                  </Box>
                </Box>
                <Stack direction="row" useFlexGap sx={{ gap: 1, mt: 2, flexWrap: 'wrap' }}>
                  <Button size="small" variant="outlined" aria-label={`Điều chỉnh ${item.sku}`} onClick={() => setAdjusting(item)}>
                    Điều chỉnh
                  </Button>
                  <Button size="small" variant="outlined" aria-label={`Lịch sử ${item.sku}`} onClick={() => setHistory(item)}>
                    Lịch sử
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Stack>
        ) : (
          <Paper elevation={0} sx={{ overflow: 'hidden' }}>
            <TableContainer>
              <Table aria-label="Bảng tồn kho">
                <TableHead>
                  <TableRow>
                    <TableCell>Sản phẩm / SKU</TableCell>
                    <TableCell>Tồn thực có</TableCell>
                    <TableCell>Đang giữ</TableCell>
                    <TableCell>Còn bán</TableCell>
                    <TableCell align="right">Thao tác</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {inventory.data.items.map((item) => (
                    <TableRow key={item.variantId} aria-label={item.sku} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                      <TableCell sx={{ minWidth: 0 }}>
                        <ProductTitle item={item} variant="desktop" />
                        <Typography variant="body2" sx={{
                          fontFamily: 'monospace', fontSize: '0.8125rem', fontWeight: 600, color: 'text.primary',
                          overflowWrap: 'anywhere', mt: 0.25,
                        }}>
                          {item.sku}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                          {item.size} · {item.color}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography component="span" variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                          {item.onHand}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography component="span" variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {item.reserved}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <StockBadge available={item.available} />
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                          <Button size="small" variant="outlined" aria-label={`Điều chỉnh ${item.sku}`} onClick={() => setAdjusting(item)}>
                            Điều chỉnh
                          </Button>
                          <Button size="small" variant="outlined" aria-label={`Lịch sử ${item.sku}`} onClick={() => setHistory(item)}>
                            Lịch sử
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        )}
        {inventory.data.total > 24 && <Pagination count={Math.min(100000, Math.ceil(inventory.data.total / 24))} page={page}
          onChange={(_event, value) => changeSearch(q, value)} size="small" siblingCount={0} aria-label="Phân trang tồn kho"
          sx={{ alignSelf: 'center' }}
          getItemAriaLabel={(type, value, selected) => type === 'page' ? `${selected ? 'Đang ở trang' : 'Trang'} ${value}`
            : type === 'next' ? 'Trang sau' : type === 'previous' ? 'Trang trước' : type === 'first' ? 'Trang đầu' : 'Trang cuối'} />}
      </>}
    </Stack>}
    {adjusting && <AdjustmentDialog stock={adjusting} onSave={saveAdjustment} onReload={reloadInventory}
      onClose={() => setAdjusting(null)} />}
    {history && <MovementHistory item={history} onClose={() => setHistory(null)} />}
  </Stack>;
}
