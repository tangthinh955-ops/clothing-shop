import { productSizes, type ProductSize, type ProductVariant, type VariantUpdateInput } from '../api/products.api';
import { suggestVariantSku } from './variantDrafts';

export {
  mapServerVariantErrors,
  validateProductPriceAndGroups,
  type ColorGroupsValidation,
  type MappedServerVariantErrors,
} from './colorGroupsValidation';

export interface SizeVariantDraft {
  key: string;
  id?: string;
  size: ProductSize;
  sku: string;
  skuTouched: boolean;
  active: boolean;
  initialStock: string;
  available?: number;
  onHand?: number;
  reserved?: number;
}

export interface ColorGroupDraft {
  key: string;
  color: string;
  sizes: SizeVariantDraft[];
}

export const standardSizes: readonly ProductSize[] = ['S', 'M', 'L', 'XL'];

const sizeOrder = new Map<ProductSize, number>(productSizes.map((size, index) => [size, index]));

// Standard shop sizes are S, M, L, XL; if an older saved product already carries a legacy size (e.g. FREESIZE),
// keep that existing button visible so the admin can still view or turn it off without offering it on new items.
export function visibleSizesForGroup(group: ColorGroupDraft): ProductSize[] {
  const standardSet = new Set<ProductSize>(standardSizes);
  const legacySizes = group.sizes
    .filter((row) => !standardSet.has(row.size))
    .map((row) => row.size);
  if (legacySizes.length === 0) return [...standardSizes];
  return [...new Set([...standardSizes, ...legacySizes])].sort(
    (a, b) => (sizeOrder.get(a) ?? productSizes.length) - (sizeOrder.get(b) ?? productSizes.length),
  );
}

function sortSizes(sizes: readonly SizeVariantDraft[]): SizeVariantDraft[] {
  return [...sizes].sort((a, b) => (sizeOrder.get(a.size) ?? productSizes.length) - (sizeOrder.get(b.size) ?? productSizes.length));
}

export function totalVariantCount(groups: readonly ColorGroupDraft[]): number {
  return groups.reduce((sum, group) => sum + group.sizes.length, 0);
}

export function hasSavedVariants(group: ColorGroupDraft): boolean {
  return group.sizes.some((row) => row.id !== undefined);
}

export function toColorGroups(variants: readonly ProductVariant[]): ColorGroupDraft[] {
  const byColor = new Map<string, ColorGroupDraft>();
  const ordered: ColorGroupDraft[] = [];

  for (const variant of variants) {
    const normalizedColor = variant.color.trim().toLowerCase();
    let group = byColor.get(normalizedColor);
    if (!group) {
      group = { key: `color-${ordered.length + 1}`, color: variant.color, sizes: [] };
      byColor.set(normalizedColor, group);
      ordered.push(group);
    }
    group.sizes.push({
      key: variant.id,
      id: variant.id,
      size: variant.size,
      sku: variant.sku,
      skuTouched: true,
      active: variant.active,
      initialStock: '',
      available: variant.available,
      ...(variant.inventory ? { onHand: variant.inventory.onHand, reserved: variant.inventory.reserved } : {}),
    });
  }

  return ordered.map((group) => ({ ...group, sizes: sortSizes(group.sizes) }));
}

export function createColorGroup(
  key: string,
  slug: string,
  color: string,
  sizes: readonly ProductSize[],
  nextKey: () => string,
): ColorGroupDraft {
  const uniqueSizes = Array.from(new Set(sizes));
  const drafts: SizeVariantDraft[] = uniqueSizes.map((size) => ({
    key: nextKey(),
    size,
    sku: suggestVariantSku(slug, size, color),
    skuTouched: false,
    active: true,
    initialStock: '0',
  }));
  return { key, color, sizes: sortSizes(drafts) };
}

export function toggleSizeInGroup(
  group: ColorGroupDraft,
  size: ProductSize,
  slug: string,
  nextKey: () => string,
): ColorGroupDraft {
  const existing = group.sizes.find((row) => row.size === size);
  if (existing) {
    if (existing.id !== undefined) {
      return {
        ...group,
        sizes: group.sizes.map((row) => (row.size === size ? { ...row, active: !row.active } : row)),
      };
    }
    return {
      ...group,
      sizes: group.sizes.filter((row) => row.size !== size),
    };
  }
  const added: SizeVariantDraft = {
    key: nextKey(),
    size,
    sku: suggestVariantSku(slug, size, group.color),
    skuTouched: false,
    active: true,
    initialStock: '0',
  };
  return { ...group, sizes: sortSizes([...group.sizes, added]) };
}

export function updateGroupColor(group: ColorGroupDraft, color: string, slug: string): ColorGroupDraft {
  return {
    ...group,
    color,
    sizes: group.sizes.map((row) => (
      row.skuTouched ? row : { ...row, sku: suggestVariantSku(slug, row.size, color) }
    )),
  };
}

export function refreshAutoSkus(groups: readonly ColorGroupDraft[], slug: string): ColorGroupDraft[] {
  return groups.map((group) => ({
    ...group,
    sizes: group.sizes.map((row) => (
      row.skuTouched ? row : { ...row, sku: suggestVariantSku(slug, row.size, group.color) }
    )),
  }));
}

export function updateSizeSku(group: ColorGroupDraft, size: ProductSize, sku: string): ColorGroupDraft {
  return {
    ...group,
    sizes: group.sizes.map((row) => (row.size === size ? { ...row, sku, skuTouched: true } : row)),
  };
}

export function updateSizeInitialStock(group: ColorGroupDraft, size: ProductSize, initialStock: string): ColorGroupDraft {
  return {
    ...group,
    sizes: group.sizes.map((row) => (row.size === size ? { ...row, initialStock } : row)),
  };
}

export function flattenColorGroups(groups: readonly ColorGroupDraft[], price: number): VariantUpdateInput[] {
  const flat: VariantUpdateInput[] = [];
  for (const group of groups) {
    const color = group.color.trim();
    for (const row of group.sizes) {
      const trimmedStock = row.initialStock.trim();
      const parsedStock = trimmedStock === '' ? 0 : Number(trimmedStock);
      flat.push({
        ...(row.id !== undefined ? { id: row.id } : {}),
        sku: row.sku.trim(),
        size: row.size,
        color,
        price,
        active: row.active,
        ...(row.id === undefined && Number.isInteger(parsedStock) && parsedStock > 0 ? { initialStock: parsedStock } : {}),
      });
    }
  }
  return flat;
}
