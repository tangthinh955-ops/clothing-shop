import { Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { adminPalette } from '../../../../theme/adminTheme';
import type { Category } from '../../categories/api/categories.api';
import { ADMIN_PRODUCT_SORTS, type AdminProductSort, type AdminProductStatus } from '../api/products.api';

const MAX_TERM_LENGTH = 80;

const STATUS_OPTIONS: readonly { value: AdminProductStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'DRAFT', label: 'Nháp' },
  { value: 'PUBLISHED', label: 'Đang bán' },
  { value: 'HIDDEN', label: 'Đã ẩn' },
];

const SORT_LABELS: Record<AdminProductSort, string> = {
  newest: 'Mới nhất',
  'price-asc': 'Giá thấp đến cao',
  'price-desc': 'Giá cao đến thấp',
};

interface ProductsFilterBarProps {
  q: string;
  categoryId: string;
  status: AdminProductStatus | '';
  sort: AdminProductSort;
  categories: Category[];
  categoriesFailed: boolean;
  total: number | undefined;
  hasFilters: boolean;
  onSearchSubmit: (term: string) => void;
  onCategoryChange: (categoryId: string) => void;
  onStatusChange: (status: AdminProductStatus | '') => void;
  onSortChange: (sort: AdminProductSort) => void;
  onClearFilters: () => void;
}

export function ProductsFilterBar({
  q,
  categoryId,
  status,
  sort,
  categories,
  categoriesFailed,
  total,
  hasFilters,
  onSearchSubmit,
  onCategoryChange,
  onStatusChange,
  onSortChange,
  onClearFilters,
}: ProductsFilterBarProps) {
  const missingSelectedCategory = categoryId !== '' && !categories.some((category) => category.id === categoryId);

  return <Paper elevation={0} sx={{ p: { xs: 2, sm: 2.5 }, minWidth: 0 }}>
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', md: 'row' }} useFlexGap sx={{ gap: 1.5, alignItems: { md: 'center' } }}>
        <Box
          component="form"
          key={q}
          role="search"
          aria-label="Tìm kiếm sản phẩm"
          sx={{ flex: 1, minWidth: 0, display: 'flex', gap: 1, alignItems: 'center' }}
          onSubmit={(event) => {
            event.preventDefault();
            const term = String(new FormData(event.currentTarget).get('q') ?? '').trim();
            onSearchSubmit(term);
          }}
        >
          <TextField
            type="search"
            name="q"
            size="small"
            label="Tìm theo tên hoặc SKU"
            defaultValue={q}
            slotProps={{ htmlInput: { maxLength: MAX_TERM_LENGTH, enterKeyHint: 'search' } }}
            sx={{ flex: 1, minWidth: 0 }}
          />
          <Button type="submit" variant="outlined" size="small" sx={{ minHeight: 40, flexShrink: 0 }}>
            Tìm
          </Button>
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ gap: 1.5, minWidth: 0 }}>
          <TextField
            select
            size="small"
            label="Danh mục"
            value={categoryId}
            onChange={(event) => onCategoryChange(event.target.value)}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            sx={{ width: { xs: '100%', sm: 220 }, minWidth: 0 }}
          >
            <option value="">Tất cả danh mục</option>
            {missingSelectedCategory && <option value={categoryId}>Danh mục đang chọn</option>}
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.active ? category.name : `${category.name} (Đang tắt)`}
              </option>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            label="Sắp xếp"
            value={sort}
            onChange={(event) => onSortChange(event.target.value as AdminProductSort)}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            sx={{ width: { xs: '100%', sm: 190 }, minWidth: 0 }}
          >
            {ADMIN_PRODUCT_SORTS.map((value) => (
              <option key={value} value={value}>{SORT_LABELS[value]}</option>
            ))}
          </TextField>
        </Stack>
      </Stack>

      <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ gap: 1.5, justifyContent: 'space-between', alignItems: { sm: 'center' }, flexWrap: 'wrap' }}>
        <Stack
          direction="row"
          role="group"
          aria-label="Lọc trạng thái sản phẩm"
          useFlexGap
          sx={{
            p: 0.5,
            gap: 0.5,
            flexWrap: 'wrap',
            maxWidth: '100%',
            borderRadius: '9px',
            bgcolor: adminPalette.canvas,
            border: `1px solid ${adminPalette.border}`,
          }}
        >
          {STATUS_OPTIONS.map((option) => {
            const selected = status === option.value;
            return <Button
              key={option.value || 'all'}
              size="small"
              variant={selected ? 'contained' : 'text'}
              color={selected ? 'primary' : 'inherit'}
              aria-pressed={selected}
              onClick={() => onStatusChange(option.value)}
              sx={{
                minHeight: { xs: 44, sm: 32 },
                px: 1.25,
                fontSize: '0.8125rem',
                borderRadius: '6px',
                color: selected ? 'primary.contrastText' : 'text.secondary',
              }}
            >
              {option.label}
            </Button>;
          })}
        </Stack>

        <Stack direction="row" useFlexGap sx={{ gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          {total !== undefined && (
            <Typography role="status" variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
              {total} sản phẩm
            </Typography>
          )}
          {hasFilters && (
            <Button variant="outlined" size="small" onClick={onClearFilters}>
              Xóa bộ lọc
            </Button>
          )}
        </Stack>
      </Stack>

      {categoriesFailed && (
        <Typography variant="body2" color="text.secondary">
          Không tải được danh mục. Danh sách sản phẩm vẫn dùng được.
        </Typography>
      )}
    </Stack>
  </Paper>;
}
