import {
  Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import { Link } from 'react-router';
import { ProductsIcon } from '../../../../shared/ui/icons';
import { adminPalette } from '../../../../theme/adminTheme';
import { formatMoney } from '../../../catalog/catalogFormat';
import type { Product } from '../api/products.api';

const STATUS_META: Record<Product['status'], { label: string; bgcolor: string; color: string; borderColor: string }> = {
  DRAFT: {
    label: 'Nháp',
    bgcolor: adminPalette.warningSoft,
    color: adminPalette.warning,
    borderColor: '#f5d08a',
  },
  PUBLISHED: {
    label: 'Đang bán',
    bgcolor: adminPalette.successSoft,
    color: adminPalette.success,
    borderColor: '#b7e4c7',
  },
  HIDDEN: {
    label: 'Đã ẩn',
    bgcolor: adminPalette.canvas,
    color: adminPalette.inkMuted,
    borderColor: adminPalette.border,
  },
};

function ProductStatusChip({ status }: { status: Product['status'] }) {
  const meta = STATUS_META[status];
  return <Chip
    size="small"
    label={meta.label}
    sx={{
      bgcolor: meta.bgcolor,
      color: meta.color,
      border: `1px solid ${meta.borderColor}`,
      flexShrink: 0,
    }}
  />;
}

function ProductThumbnail({ product }: { product: Product }) {
  const coverUrl = product.images[0]?.url;
  return <Box sx={{
    width: 48,
    height: 64,
    aspectRatio: '3 / 4',
    flexShrink: 0,
    borderRadius: '8px',
    overflow: 'hidden',
    border: `1px solid ${adminPalette.border}`,
    bgcolor: adminPalette.surfaceMuted,
  }}>
    {coverUrl ? (
      <Box
        component="img"
        src={coverUrl}
        alt={`Ảnh bìa ${product.name}`}
        sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
      />
    ) : (
      <Box
        aria-hidden="true"
        sx={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: adminPalette.inkMuted,
        }}
      >
        <ProductsIcon sx={{ fontSize: 22 }} />
      </Box>
    )}
  </Box>;
}

function ProductActionButton({ product, fullWidth = false }: { product: Product; fullWidth?: boolean }) {
  const isDraft = product.status === 'DRAFT';
  return <Button
    component={Link}
    to={`/admin/products/${product.id}`}
    variant="outlined"
    size="small"
    fullWidth={fullWidth}
    aria-label={isDraft ? `Sửa ${product.name}` : `Quản lý ${product.name}`}
    sx={{ whiteSpace: 'nowrap' }}
  >
    {isDraft ? 'Sửa' : 'Quản lý'}
  </Button>;
}

function formatSkuSummary(product: Product) {
  if (product.variants.length === 0) return 'Chưa có SKU';
  if (product.variants.length === 1) return product.variants[0]?.sku ?? '';
  const visible = product.variants.slice(0, 3).map((variant) => variant.sku).join(', ');
  const remaining = product.variants.length - 3;
  return remaining > 0 ? `${visible} (+${remaining} SKU)` : visible;
}

function formatPriceSummary(product: Product) {
  return formatMoney(product.priceFrom);
}

function totalAvailable(product: Product) {
  return product.variants.reduce((sum, variant) => sum + variant.available, 0);
}

function stockColor(available: number) {
  if (available <= 0) return adminPalette.error;
  if (available <= 3) return adminPalette.warning;
  return 'text.primary';
}

function variantSummary(product: Product) {
  const inactiveCount = product.variants.filter((variant) => !variant.active).length;
  const colorCount = new Set(
    product.variants.map((variant) => variant.color.trim().toLowerCase()).filter(Boolean),
  ).size;
  const sizeCount = product.variants.length;
  return {
    totalLabel: colorCount > 1 ? `${colorCount} màu · ${sizeCount} size` : `${sizeCount} size`,
    inactiveNote: inactiveCount > 0 ? `${inactiveCount} đang tắt` : '',
  };
}

export function ProductsList({ items }: { items: Product[] }) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  if (isMobile) {
    return <Stack component="ul" aria-label="Danh sách sản phẩm" spacing={2} sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {items.map((product) => {
        const available = totalAvailable(product);
        const variants = variantSummary(product);
        return <Paper component="li" key={product.id} elevation={0} sx={{ p: 2, overflowWrap: 'anywhere', minWidth: 0 }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
              <ProductThumbnail product={product} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                  <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {product.name}
                  </Typography>
                  <ProductStatusChip status={product.status} />
                </Stack>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', fontFamily: 'monospace', overflowWrap: 'anywhere', mt: 0.25 }}
                >
                  {formatSkuSummary(product)}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, overflowWrap: 'anywhere' }}>
                  {product.category.name}
                </Typography>
              </Box>
            </Stack>

            <Box sx={{
              display: 'grid',
              gap: 1,
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              pt: 1,
              borderTop: `1px solid ${adminPalette.border}`,
            }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Giá</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                  {formatPriceSummary(product)}
                </Typography>
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Tồn khả dụng</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: stockColor(available) }}>
                  {available}
                </Typography>
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Màu / Size</Typography>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  {variants.totalLabel}
                </Typography>
                {variants.inactiveNote && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {variants.inactiveNote}
                  </Typography>
                )}
              </Box>
            </Box>

            <ProductActionButton product={product} fullWidth />
          </Stack>
        </Paper>;
      })}
    </Stack>;
  }

  return <Paper elevation={0} sx={{ overflow: 'hidden' }}>
    <TableContainer>
      <Table aria-label="Bảng sản phẩm">
        <TableHead>
          <TableRow>
            <TableCell>Sản phẩm</TableCell>
            <TableCell>Danh mục</TableCell>
            <TableCell>Giá</TableCell>
            <TableCell>Tồn khả dụng</TableCell>
            <TableCell>Màu / Size</TableCell>
            <TableCell>Trạng thái</TableCell>
            <TableCell align="right">Thao tác</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((product) => {
            const available = totalAvailable(product);
            const variants = variantSummary(product);
            return <TableRow key={product.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
              <TableCell sx={{ minWidth: 240, maxWidth: 360 }}>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
                  <ProductThumbnail product={product} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="h2" variant="body1" sx={{ fontWeight: 600, fontSize: '0.9375rem', overflowWrap: 'anywhere' }}>
                      {product.name}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', fontFamily: 'monospace', overflowWrap: 'anywhere', mt: 0.25 }}
                    >
                      {formatSkuSummary(product)}
                    </Typography>
                  </Box>
                </Stack>
              </TableCell>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>
                <Typography variant="body2">{product.category.name}</Typography>
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {formatPriceSummary(product)}
                </Typography>
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: stockColor(available) }}>
                  {available}
                </Typography>
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                <Typography variant="body2">{variants.totalLabel}</Typography>
                {variants.inactiveNote && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {variants.inactiveNote}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                <ProductStatusChip status={product.status} />
              </TableCell>
              <TableCell align="right">
                <ProductActionButton product={product} />
              </TableCell>
            </TableRow>;
          })}
        </TableBody>
      </Table>
    </TableContainer>
  </Paper>;
}
