import {
  Alert, Box, Button, Pagination, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { adminPalette } from '../../../../theme/adminTheme';
import { productsKey } from '../../products/api/products.api';
import { inventoryApi, inventoryKey, type AdjustmentResult, type InventoryItem, type InventoryList } from '../api/inventory.api';
import { AdjustmentDialog } from '../components/AdjustmentDialog';
import { MovementHistory } from '../components/MovementHistory';

const VARIANT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Apply a saved adjustment to every cached inventory page so the row stays correct without a refetch.
function applyStockUpdate(cache: { setQueriesData: ReturnType<typeof useQueryClient>['setQueriesData'] }, updated: AdjustmentResult) {
  cache.setQueriesData<InventoryList>({ queryKey: inventoryKey }, (list) => list ? {
    ...list,
    items: list.items.map((item) => item.variantId === updated.variantId ? {
      ...item, onHand: updated.onHand, reserved: updated.reserved, available: updated.available, version: updated.version,
    } : item),
  } : list);
}

function availableBadgeColors(available: number) {
  if (available <= 0) return { bg: adminPalette.errorSoft, color: adminPalette.error };
  if (available <= 3) return { bg: adminPalette.warningSoft, color: adminPalette.warning };
  return { bg: adminPalette.successSoft, color: adminPalette.success };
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
  const rawPage = search.get('page') ?? '1';
  const page = Number(rawPage);
  const validPage = /^\d+$/.test(rawPage) && Number.isInteger(page) && page >= 1 && page <= 100000;
  const validSearch = q.length <= 80;
  const validVariant = variantId === '' || VARIANT_ID_PATTERN.test(variantId);
  const inventory = useQuery({
    queryKey: [...inventoryKey, variantId, q, page],
    queryFn: () => inventoryApi.list(q, page, validVariant ? variantId : undefined),
    enabled: validPage && validSearch && validVariant, retry: false,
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
    <title>{pageTitle('Kho | Quản trị')}</title>
    <Box>
      <Typography component="h1" variant="h3">Kho</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
        Xem tồn theo từng SKU. Còn bán = tồn thực có − đang giữ.
      </Typography>
    </Box>

    <Paper elevation={0} sx={{ p: { xs: 2, sm: 2.5 } }}>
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
    </Paper>

    {!validPage || !validSearch || !validVariant ? <Stack spacing={2}>
      <Alert severity="error">{!validPage ? 'Số trang không hợp lệ.' : !validSearch ? 'Từ khóa tối đa 80 ký tự.'
        : 'Lọc biến thể không hợp lệ.'}</Alert>
      {!validPage && <Box><Button variant="outlined" onClick={() => changeSearch(q, 1)}>Về trang đầu</Button></Box>}
      {!validVariant && <Box><Button variant="outlined" onClick={() => setSearch((previous) => {
        const next = new URLSearchParams(previous);
        next.delete('variantId');
        return next;
      })}>Xóa lọc sản phẩm</Button></Box>}
    </Stack> : <Stack spacing={2.5} sx={{ minWidth: 0 }}>
      {inventory.isPending && <Typography role="status" color="text.secondary">Đang tải tồn kho…</Typography>}
      {inventory.isError && <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Alert severity="error" sx={{ width: '100%' }}>
          {inventory.error instanceof ApiError ? inventory.error.message : 'Chưa tải được tồn kho. Vui lòng thử lại.'}
          {inventory.data && ' Số liệu bên dưới là lần tải trước, có thể đã thay đổi.'}
        </Alert>
        <Button variant="outlined" disabled={inventory.isFetching}
          onClick={() => { void inventory.refetch({ cancelRefetch: false }); }}>Tải lại tồn kho</Button>
      </Stack>}
      {inventory.isFetching && !inventory.isPending && <Typography role="status" color="text.secondary">Đang cập nhật tồn kho…</Typography>}
      {inventory.data && <>
        <Typography role="status" variant="body2" color="text.secondary">Tìm thấy {inventory.data.total} SKU.</Typography>
        {inventory.data.items.length === 0 ? <Paper elevation={0} sx={{ p: 4, textAlign: 'center' }}>
          <Typography color="text.secondary">{page > 1 ? 'Trang này không có SKU.'
            : q ? 'Không có SKU khớp từ khóa tìm kiếm.' : 'Chưa có SKU nào. Hãy tạo sản phẩm và biến thể trước.'}</Typography>
          {page > 1 && <Button variant="outlined" sx={{ mt: 2 }} onClick={() => changeSearch(q, 1)}>Về trang đầu</Button>}
        </Paper> : isMobile ? (
          <Stack component="ul" aria-label="Danh sách tồn kho" spacing={2} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {inventory.data.items.map((item) => {
              const badge = availableBadgeColors(item.available);
              return <Paper component="li" key={item.variantId} aria-label={item.sku} elevation={0}
                sx={{ p: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography component="h2" variant="h6" sx={{ mb: 0.5 }}>{item.productName}</Typography>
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
                  borderRadius: 2,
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
                    <Typography component="dd" variant="h6" sx={{
                      m: 0, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere', color: badge.color,
                    }}>
                      {item.available}
                    </Typography>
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
              </Paper>;
            })}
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
                  {inventory.data.items.map((item) => {
                    const badge = availableBadgeColors(item.available);
                    return <TableRow key={item.variantId} aria-label={item.sku} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                      <TableCell sx={{ minWidth: 0 }}>
                        <Typography component="h2" variant="body1" sx={{ fontWeight: 600, fontSize: '0.9375rem', overflowWrap: 'anywhere' }}>
                          {item.productName}
                        </Typography>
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
                        <Box component="span" sx={{
                          display: 'inline-block', px: 1.25, py: 0.25, borderRadius: '6px',
                          fontWeight: 700, fontSize: '0.875rem', fontVariantNumeric: 'tabular-nums',
                          bgcolor: badge.bg, color: badge.color,
                        }}>
                          {item.available}
                        </Box>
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
                    </TableRow>;
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        )}
        {inventory.data.total > 24 && <Pagination count={Math.min(100000, Math.ceil(inventory.data.total / 24))} page={page}
          onChange={(_event, value) => changeSearch(q, value)} size="small" siblingCount={0} aria-label="Phân trang tồn kho"
          getItemAriaLabel={(type, value, selected) => type === 'page' ? `${selected ? 'Đang ở trang' : 'Trang'} ${value}`
            : type === 'next' ? 'Trang sau' : type === 'previous' ? 'Trang trước' : type === 'first' ? 'Trang đầu' : 'Trang cuối'} />}
      </>}
    </Stack>}
    {adjusting && <AdjustmentDialog stock={adjusting} onSave={saveAdjustment} onReload={reloadInventory}
      onClose={() => setAdjusting(null)} />}
    {history && <MovementHistory item={history} onClose={() => setHistory(null)} />}
  </Stack>;
}
