import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import type { Category } from '../../categories/api/categories.api';
import { slugifyVietnamese } from '../../shared/slugify';
import type { ProductInput, ProductSize } from '../api/products.api';
import { ColorGroupsEditor } from './ColorGroupsEditor';
import {
  createColorGroup,
  flattenColorGroups,
  mapServerVariantErrors,
  refreshAutoSkus,
  toggleSizeInGroup,
  totalVariantCount,
  updateGroupColor,
  updateSizeInitialStock,
  updateSizeSku,
  validateProductPriceAndGroups,
  type ColorGroupDraft,
} from './colorGroups';
import { ProductInfoFields, type ProductInfoValues } from './ProductInfoFields';
import { maxVariants } from './variantDrafts';

interface Props {
  categories: Category[];
  onSubmit: (input: ProductInput) => Promise<void>;
}

export function ProductCreateForm({ categories, onSubmit }: Props) {
  const initialInfo: ProductInfoValues = { name: '', slug: '', description: '', categoryId: categories[0]?.id ?? '' };
  const [info, setInfo] = useState<ProductInfoValues>(initialInfo);
  const [price, setPrice] = useState('');
  const [groups, setGroups] = useState<ColorGroupDraft[]>(() => [
    createColorGroup('color-1', '', '', ['M'], () => 'size-1'),
  ]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [infoFields, setInfoFields] = useState<Record<string, string>>({});
  const [priceError, setPriceError] = useState('');
  const [colorErrors, setColorErrors] = useState<Record<string, string>>({});
  const [sizeErrors, setSizeErrors] = useState<Record<string, string>>({});
  const [skuErrors, setSkuErrors] = useState<Record<string, string>>({});
  const [stockErrors, setStockErrors] = useState<Record<string, string>>({});
  const slugTouched = useRef(false);
  const nextGroupSeq = useRef(1);
  const nextSizeSeq = useRef(1);
  const busy = useRef(false);
  const errorSummary = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  const nextSizeKey = () => `size-${++nextSizeSeq.current}`;
  const nextGroupKey = () => `color-${++nextGroupSeq.current}`;

  function handleInfoChange(nextInfo: ProductInfoValues) {
    let resolved = nextInfo;
    if (nextInfo.slug !== info.slug) {
      slugTouched.current = true;
    } else if (nextInfo.name !== info.name && !slugTouched.current) {
      resolved = { ...nextInfo, slug: slugifyVietnamese(nextInfo.name) };
    }
    setInfo(resolved);
    if (resolved.slug !== info.slug) {
      setGroups((current) => refreshAutoSkus(current, resolved.slug));
    }
  }

  function handleColorChange(groupKey: string, color: string) {
    setGroups((current) => current.map((group) => (
      group.key === groupKey ? updateGroupColor(group, color, info.slug) : group
    )));
  }

  function handleToggleSize(groupKey: string, size: ProductSize) {
    setGroups((current) => current.map((group) => (
      group.key === groupKey ? toggleSizeInGroup(group, size, info.slug, nextSizeKey) : group
    )));
  }

  function handleSkuChange(groupKey: string, size: ProductSize, sku: string) {
    setGroups((current) => current.map((group) => (
      group.key === groupKey ? updateSizeSku(group, size, sku) : group
    )));
  }

  function handleInitialStockChange(groupKey: string, size: ProductSize, value: string) {
    setGroups((current) => current.map((group) => (
      group.key === groupKey ? updateSizeInitialStock(group, size, value) : group
    )));
  }

  function handleAddGroup() {
    setGroups((current) => {
      const total = totalVariantCount(current);
      if (total >= maxVariants) return current;
      const previous = current[current.length - 1];
      const activeSizes = previous ? previous.sizes.filter((row) => row.active).map((row) => row.size) : [];
      const defaultSizes: readonly ProductSize[] = activeSizes.length > 0 ? activeSizes : ['M'];
      const allowedSizes = defaultSizes.slice(0, maxVariants - total);
      return [...current, createColorGroup(nextGroupKey(), info.slug, '', allowedSizes, nextSizeKey)];
    });
  }

  function handleRemoveGroup(groupKey: string) {
    const removed = groups.length > 1 ? groups.find((group) => group.key === groupKey) : undefined;
    if (!removed) return;
    const removedSizeKeys = new Set(removed.sizes.map((row) => row.key));
    setGroups((current) => (current.length <= 1 ? current : current.filter((group) => group.key !== groupKey)));
    setColorErrors((prev) => {
      const next = { ...prev };
      delete next[groupKey];
      return next;
    });
    setSizeErrors((prev) => {
      const next = { ...prev };
      delete next[groupKey];
      return next;
    });
    if (removedSizeKeys.size > 0) {
      setSkuErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !removedSizeKeys.has(key))));
      setStockErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !removedSizeKeys.has(key))));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setError('');
    setInfoFields({});
    const validation = validateProductPriceAndGroups(price, groups);
    setPriceError(validation.priceError);
    setColorErrors(validation.colorErrors);
    setSizeErrors(validation.sizeErrors);
    setSkuErrors(validation.skuErrors);
    setStockErrors(validation.stockErrors);
    if (validation.summaryError) {
      setError(validation.summaryError);
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      await onSubmit({
        name: info.name,
        slug: info.slug,
        description: info.description,
        categoryId: info.categoryId,
        variants: flattenColorGroups(groups, Number(price.trim())),
      });
    } catch (cause: unknown) {
      setError(cause instanceof ApiError ? cause.message : 'Chưa tạo được sản phẩm. Vui lòng thử lại.');
      if (cause instanceof ApiError) {
        const mapped = mapServerVariantErrors(cause.fieldErrors, groups);
        setInfoFields(mapped.infoFields);
        setPriceError(mapped.priceError);
        setColorErrors(mapped.colorErrors);
        setSizeErrors(mapped.sizeErrors);
        setSkuErrors(mapped.skuErrors);
        setStockErrors(mapped.stockErrors);
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Box
      component="form"
      aria-label="Tạo sản phẩm nháp"
      aria-busy={pending}
      onSubmit={(event) => { void submit(event); }}
    >
      {error && (
        <Alert severity="error" ref={errorSummary} tabIndex={-1} sx={{ mb: 2.5 }}>
          {error}
        </Alert>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 5fr) minmax(0, 7fr)' }, alignItems: 'start', gap: 2.5 }}>
        <Paper elevation={0} sx={{ p: { xs: 2.5, sm: 3.5 }, minWidth: 0 }}>
          <Stack spacing={2.5}>
            <Typography component="h2" variant="h5">Thông tin sản phẩm</Typography>
            <ProductInfoFields
              idPrefix={id}
              categories={categories}
              values={info}
              fields={infoFields}
              disabled={pending}
              onChange={handleInfoChange}
            />
            <TextField
              id={`${id}-price`}
              label="Giá bán (VND)"
              type="number"
              value={price}
              disabled={pending}
              onChange={(event) => setPrice(event.target.value)}
              error={Boolean(priceError)}
              helperText={priceError || 'Áp dụng chung cho mọi màu và size của sản phẩm.'}
              slotProps={{ htmlInput: { required: true, min: 1, max: 100000000, step: 1, inputMode: 'numeric' } }}
            />
            <Typography variant="body2" color="text.secondary">
              Sản phẩm được lưu nháp; tồn kho từng size lấy theo số lượng ban đầu đã nhập (mặc định 0). Khách chưa xem được sản phẩm này.
            </Typography>
            <Button type="submit" variant="contained" disabled={pending}>
              {pending ? 'Đang lưu…' : 'Lưu sản phẩm'}
            </Button>
          </Stack>
        </Paper>
        <Paper elevation={0} sx={{ p: { xs: 2.5, sm: 3.5 }, minWidth: 0 }}>
          <ColorGroupsEditor
            idPrefix={id}
            mode="create"
            groups={groups}
            colorErrors={colorErrors}
            sizeErrors={sizeErrors}
            skuErrors={skuErrors}
            stockErrors={stockErrors}
            disabled={pending}
            onColorChange={handleColorChange}
            onToggleSize={handleToggleSize}
            onSkuChange={handleSkuChange}
            onInitialStockChange={handleInitialStockChange}
            onAddGroup={handleAddGroup}
            onRemoveGroup={handleRemoveGroup}
          />
        </Paper>
      </Box>
    </Box>
  );
}
