import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../../shared/api/client';
import type { Category } from '../../categories/api/categories.api';
import type { Product, ProductSize, ProductUpdateInput } from '../api/products.api';
import { ColorGroupsEditor } from './ColorGroupsEditor';
import {
  createColorGroup,
  flattenColorGroups,
  hasSavedVariants,
  mapServerVariantErrors,
  refreshAutoSkus,
  toColorGroups,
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

const conflictMessage = 'Sản phẩm đã thay đổi, hoặc đường dẫn, SKU hoặc tổ hợp size/màu bị trùng. Hãy tải dữ liệu mới, kiểm tra lại rồi thử lại.';

interface Props {
  product: Product;
  categories: Category[];
  onSubmit: (input: ProductUpdateInput) => Promise<void>;
  disabled?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

function editState(info: ProductInfoValues, price: string, groups: ColorGroupDraft[]) {
  return JSON.stringify([
    info,
    price,
    groups.map((group) => ({
      color: group.color,
      sizes: group.sizes.map(({ id, size, sku, active, initialStock }) => ({
        ...(id !== undefined ? { id } : {}),
        ...(id === undefined ? { initialStock } : {}),
        size,
        sku,
        active,
      })),
    })),
  ]);
}

// `product` is the page snapshot: fields are read once on mount, while `version` follows the page (an image save may advance it).
export function ProductEditForm({ product, categories, onSubmit, disabled = false, onDirtyChange }: Props) {
  const [info, setInfo] = useState<ProductInfoValues>({
    name: product.name,
    slug: product.slug,
    description: product.description,
    categoryId: product.categoryId,
  });
  const [price, setPrice] = useState(() => String(product.priceFrom));
  const [groups, setGroups] = useState<ColorGroupDraft[]>(() => toColorGroups(product.variants));
  // What the form opened with; any difference means unsaved edits (the page blocks publishing on it).
  const [initial] = useState(() => editState(info, price, groups));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [infoFields, setInfoFields] = useState<Record<string, string>>({});
  const [priceError, setPriceError] = useState('');
  const [colorErrors, setColorErrors] = useState<Record<string, string>>({});
  const [sizeErrors, setSizeErrors] = useState<Record<string, string>>({});
  const [skuErrors, setSkuErrors] = useState<Record<string, string>>({});
  const [stockErrors, setStockErrors] = useState<Record<string, string>>({});
  const busy = useRef(false);
  const nextGroupSeq = useRef(0);
  const nextSizeSeq = useRef(0);
  const errorSummary = useRef<HTMLDivElement>(null);
  const id = useId();
  const locked = pending || disabled;
  const dirty = editState(info, price, groups) !== initial;
  const hasMixedLegacyPrices = new Set(product.variants.map((variant) => variant.price)).size > 1;

  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const nextGroupKey = () => `new-color-${++nextGroupSeq.current}`;
  const nextSizeKey = () => `new-size-${++nextSizeSeq.current}`;

  function handleInfoChange(nextInfo: ProductInfoValues) {
    setInfo(nextInfo);
    if (nextInfo.slug !== info.slug) {
      setGroups((current) => refreshAutoSkus(current, nextInfo.slug));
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
    const target = groups.length > 1 ? groups.find((group) => group.key === groupKey) : undefined;
    if (!target || hasSavedVariants(target)) return;
    const removedSizeKeys = new Set(target.sizes.map((row) => row.key));
    setGroups((current) => {
      if (current.length <= 1) return current;
      const found = current.find((group) => group.key === groupKey);
      if (!found || hasSavedVariants(found)) return current;
      return current.filter((group) => group.key !== groupKey);
    });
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
    if (busy.current || disabled) return;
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
        expectedVersion: product.version,
        variants: flattenColorGroups(groups, Number(price.trim())),
      });
    } catch (cause: unknown) {
      // A publish-rule 409 names the exact reason; other 409s are a stale version or a duplicate.
      if (cause instanceof ApiError && cause.status === 409) {
        setError(cause.code === 'PUBLISH_RULE' ? cause.message : conflictMessage);
      } else {
        setError(cause instanceof ApiError ? cause.message : 'Chưa cập nhật được sản phẩm. Vui lòng thử lại.');
      }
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
      aria-label={product.status === 'DRAFT' ? 'Sửa sản phẩm nháp' : 'Sửa sản phẩm'}
      aria-busy={locked}
      onSubmit={(event) => { void submit(event); }}
    >
      <Stack spacing={2.5}>
        {error && <Alert severity="error" ref={errorSummary} tabIndex={-1}>{error}</Alert>}
        <Typography component="h2" variant="h5">Thông tin sản phẩm</Typography>
        <ProductInfoFields
          idPrefix={id}
          categories={categories}
          values={info}
          fields={infoFields}
          disabled={locked}
          onChange={handleInfoChange}
        />
        <TextField
          id={`${id}-price`}
          label="Giá bán (VND)"
          type="number"
          value={price}
          disabled={locked}
          onChange={(event) => setPrice(event.target.value)}
          error={Boolean(priceError)}
          helperText={priceError || 'Áp dụng chung cho mọi màu và size của sản phẩm.'}
          slotProps={{ htmlInput: { required: true, min: 1, max: 100000000, step: 1, inputMode: 'numeric' } }}
        />
        {hasMixedLegacyPrices && (
          <Alert severity="info">
            Sản phẩm này đang có biến thể lệch giá từ dữ liệu cũ. Khi bấm Lưu thay đổi, toàn bộ màu và size sẽ được đồng bộ về mức giá chung ở trên.
          </Alert>
        )}
        <ColorGroupsEditor
          idPrefix={id}
          mode="edit"
          groups={groups}
          colorErrors={colorErrors}
          sizeErrors={sizeErrors}
          skuErrors={skuErrors}
          stockErrors={stockErrors}
          disabled={locked}
          onColorChange={handleColorChange}
          onToggleSize={handleToggleSize}
          onSkuChange={handleSkuChange}
          onInitialStockChange={handleInitialStockChange}
          onAddGroup={handleAddGroup}
          onRemoveGroup={handleRemoveGroup}
        />
        <Button type="submit" variant="contained" disabled={locked}>
          {pending ? 'Đang lưu…' : 'Lưu thay đổi'}
        </Button>
      </Stack>
    </Box>
  );
}
