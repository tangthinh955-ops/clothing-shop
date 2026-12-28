import { Alert, Box, Button, Divider, Paper, Stack, TextField, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { formatMoney } from '../../../catalog/catalogFormat';
import { productsApi, productsKey } from '../../products/api/products.api';

export interface SelectedOrderItem {
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  unitPriceVnd: number;
  available: number;
  quantity: number;
}

interface Props {
  items: SelectedOrderItem[];
  disabled: boolean;
  error?: string;
  onAdd: (item: Omit<SelectedOrderItem, 'quantity'>) => void;
  onChangeQuantity: (variantId: string, quantity: number) => void;
  onRemove: (variantId: string) => void;
}

export function InstagramOrderItemsPicker({
  items,
  disabled,
  error,
  onAdd,
  onChangeQuantity,
  onRemove,
}: Props) {
  const [searchInput, setSearchInput] = useState('');
  const trimmedQuery = searchInput.trim();

  const products = useQuery({
    queryKey: [...productsKey, 'instagram-picker', trimmedQuery],
    queryFn: () => productsApi.list({
      page: 1,
      status: 'PUBLISHED',
      ...(trimmedQuery ? { q: trimmedQuery } : {}),
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const selectedMap = new Map(items.map((item) => [item.variantId, item]));
  const availableVariants = (products.data?.items ?? []).flatMap((product) =>
    product.variants
      .filter((variant) => variant.active && variant.available > 0)
      .map((variant) => ({ product, variant })),
  );

  return (
    <Paper component="section" aria-labelledby="instagram-items-title" elevation={0} sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
      <Stack spacing={2}>
        <Typography id="instagram-items-title" component="h2" variant="h6">
          Chọn sản phẩm
        </Typography>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            type="search"
            size="small"
            fullWidth
            label="Tìm sản phẩm theo tên hoặc SKU"
            value={searchInput}
            disabled={disabled}
            onChange={(event) => setSearchInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void products.refetch();
              }
            }}
          />
          <Button
            type="button"
            variant="outlined"
            size="small"
            disabled={disabled || products.isFetching}
            onClick={() => { void products.refetch(); }}
            sx={{ minHeight: 40, flexShrink: 0 }}
          >
            Tìm
          </Button>
        </Stack>

        {products.isPending && (
          <Typography variant="body2" color="text.secondary">
            Đang tải sản phẩm…
          </Typography>
        )}

        {products.isError && (
          <Alert severity="error">
            {products.error instanceof ApiError
              ? products.error.message
              : 'Chưa tải được danh sách sản phẩm.'}
          </Alert>
        )}

        {products.data && availableVariants.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            Không có biến thể còn hàng phù hợp.
          </Typography>
        )}

        {availableVariants.length > 0 && (
          <Stack
            component="ul"
            spacing={1}
            aria-label="Danh sách biến thể còn hàng"
            sx={{ m: 0, p: 0, listStyle: 'none', maxHeight: 280, overflowY: 'auto' }}
          >
            {availableVariants.map(({ product, variant }) => {
              const selectedQty = selectedMap.get(variant.id)?.quantity ?? 0;
              const maxQty = Math.min(variant.available, 99);
              const maxed = selectedQty >= maxQty;
              const atLineLimit = selectedQty === 0 && items.length >= 50;
              return (
                <Stack
                  component="li"
                  key={variant.id}
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{
                    p: 1.25,
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    justifyContent: 'space-between',
                    alignItems: { xs: 'stretch', sm: 'center' },
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                      {product.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                      {variant.sku} · {variant.size} · {variant.color} · {formatMoney(variant.price)} · Còn bán: {variant.available}
                    </Typography>
                  </Box>
                  <Button
                    type="button"
                    size="small"
                    variant="outlined"
                    disabled={disabled || maxed || atLineLimit}
                    aria-label={`Thêm ${variant.sku}`}
                    onClick={() => onAdd({
                      variantId: variant.id,
                      productName: product.name,
                      sku: variant.sku,
                      size: variant.size,
                      color: variant.color,
                      unitPriceVnd: variant.price,
                      available: variant.available,
                    })}
                    sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'center' } }}
                  >
                    {maxed ? 'Đã tối đa' : '+ Thêm'}
                  </Button>
                </Stack>
              );
            })}
          </Stack>
        )}

        <Divider />

        <Stack spacing={1.25}>
          <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>
            Đã chọn ({items.length})
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {items.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Chưa chọn sản phẩm nào.
            </Typography>
          ) : (
            <Stack component="ul" spacing={1.25} aria-label="Sản phẩm đã chọn" sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {items.map((item) => (
                <Stack
                  component="li"
                  key={item.variantId}
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.25}
                  sx={{
                    p: 1.25,
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    justifyContent: 'space-between',
                    alignItems: { xs: 'stretch', sm: 'center' },
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                      {item.productName}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                      {item.sku} · {item.size} · {item.color} · {formatMoney(item.unitPriceVnd)} (tối đa {Math.min(item.available, 99)})
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      aria-label={`Giảm số lượng ${item.sku}`}
                      disabled={disabled || item.quantity <= 1}
                      onClick={() => onChangeQuantity(item.variantId, item.quantity - 1)}
                      sx={{ minWidth: 36 }}
                    >
                      -
                    </Button>
                    <TextField
                      size="small"
                      value={String(item.quantity)}
                      disabled={disabled}
                      onChange={(event) => {
                        const parsed = Number.parseInt(event.target.value.replace(/\D/g, ''), 10);
                        if (!Number.isNaN(parsed)) {
                          onChangeQuantity(item.variantId, Math.max(1, Math.min(Math.min(item.available, 99), parsed)));
                        }
                      }}
                      slotProps={{
                        htmlInput: {
                          'aria-label': `Số lượng ${item.sku}`,
                          inputMode: 'numeric',
                          style: { textAlign: 'center', width: 42 },
                        },
                      }}
                    />
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      aria-label={`Tăng số lượng ${item.sku}`}
                      disabled={disabled || item.quantity >= Math.min(item.available, 99)}
                      onClick={() => onChangeQuantity(item.variantId, item.quantity + 1)}
                      sx={{ minWidth: 36 }}
                    >
                      +
                    </Button>
                    <Button
                      type="button"
                      size="small"
                      color="error"
                      disabled={disabled}
                      aria-label={`Xóa ${item.sku}`}
                      onClick={() => onRemove(item.variantId)}
                    >
                      Xóa
                    </Button>
                  </Stack>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
