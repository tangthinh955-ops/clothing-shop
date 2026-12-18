import type { FieldError } from '../../../../shared/api/client';
import type { ColorGroupDraft, SizeVariantDraft } from './colorGroups';
import { maxVariants } from './variantDrafts';

export interface ColorGroupsValidation {
  priceError: string;
  groupErrors: Record<string, string>;
  colorErrors: Record<string, string>;
  sizeErrors: Record<string, string>;
  skuErrors: Record<string, string>;
  stockErrors: Record<string, string>;
  summaryError: string;
}

export interface MappedServerVariantErrors {
  infoFields: Record<string, string>;
  priceError: string;
  groupErrors: Record<string, string>;
  colorErrors: Record<string, string>;
  sizeErrors: Record<string, string>;
  skuErrors: Record<string, string>;
  stockErrors: Record<string, string>;
}

export function validateProductPriceAndGroups(
  priceInput: string,
  groups: readonly ColorGroupDraft[],
): ColorGroupsValidation {
  let priceError = '';
  const groupErrors: Record<string, string> = {};
  const colorErrors: Record<string, string> = {};
  const sizeErrors: Record<string, string> = {};
  const skuErrors: Record<string, string> = {};
  const stockErrors: Record<string, string> = {};

  const trimmedPrice = priceInput.trim();
  const parsedPrice = Number(trimmedPrice);
  if (trimmedPrice === '' || !/^\d+$/.test(trimmedPrice) || !Number.isInteger(parsedPrice) || parsedPrice < 1 || parsedPrice > 100000000) {
    priceError = 'Giá phải là số nguyên từ 1 đến 100.000.000 VND.';
  }

  const seenColors = new Set<string>();
  const seenSkus = new Set<string>();
  let totalVariants = 0;

  for (const group of groups) {
    const trimmedColor = group.color.trim();
    const normalizedColor = trimmedColor.toLowerCase();
    if (!normalizedColor) {
      colorErrors[group.key] = 'Nhập tên màu cho nhóm này.';
    } else if (trimmedColor.length > 40) {
      colorErrors[group.key] = 'Tên màu tối đa 40 ký tự.';
    } else if (seenColors.has(normalizedColor)) {
      colorErrors[group.key] = 'Màu này đang bị trùng với nhóm màu khác trong sản phẩm.';
    } else {
      seenColors.add(normalizedColor);
    }

    if (group.sizes.length === 0) {
      sizeErrors[group.key] = 'Chọn ít nhất 1 size cho màu này.';
    }

    const firstGroupError = colorErrors[group.key] ?? sizeErrors[group.key];
    if (firstGroupError) groupErrors[group.key] = firstGroupError;

    for (const row of group.sizes) {
      totalVariants += 1;
      const normalizedSku = row.sku.trim().toUpperCase();
      if (!normalizedSku) {
        skuErrors[row.key] = 'Nhập SKU cho biến thể này.';
      } else if (normalizedSku.length > 64) {
        skuErrors[row.key] = 'SKU tối đa 64 ký tự.';
      } else if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(normalizedSku)) {
        skuErrors[row.key] = 'SKU chỉ gồm chữ không dấu, số, dấu gạch ngang (-) hoặc gạch dưới (_), bắt đầu bằng chữ hoặc số.';
      } else if (seenSkus.has(normalizedSku)) {
        skuErrors[row.key] = 'SKU bị trùng với biến thể khác trong sản phẩm.';
      } else {
        seenSkus.add(normalizedSku);
      }

      if (row.id === undefined) {
        const trimmedStock = row.initialStock.trim();
        if (trimmedStock !== '') {
          const parsedStock = Number(trimmedStock);
          if (!/^\d+$/.test(trimmedStock) || !Number.isInteger(parsedStock) || parsedStock < 0 || parsedStock > 1000000) {
            stockErrors[row.key] = 'Số lượng phải là số nguyên từ 0 đến 1.000.000.';
          }
        }
      }
    }
  }

  let summaryError = '';
  if (groups.length === 0) {
    summaryError = 'Cần có ít nhất 1 nhóm màu cho sản phẩm.';
  } else if (totalVariants > maxVariants) {
    summaryError = `Sản phẩm tối đa ${maxVariants} biến thể (hiện có ${totalVariants}).`;
  } else if (
    priceError
    || Object.keys(groupErrors).length > 0
    || Object.keys(skuErrors).length > 0
    || Object.keys(stockErrors).length > 0
  ) {
    summaryError = 'Kiểm tra lại giá bán, màu sắc, kích cỡ, số lượng hoặc mã SKU được đánh dấu.';
  }

  return { priceError, groupErrors, colorErrors, sizeErrors, skuErrors, stockErrors, summaryError };
}

export function mapServerVariantErrors(
  fieldErrors: readonly FieldError[],
  groups: readonly ColorGroupDraft[],
): MappedServerVariantErrors {
  const infoFields: Record<string, string> = {};
  let priceError = '';
  const groupErrors: Record<string, string> = {};
  const colorErrors: Record<string, string> = {};
  const sizeErrors: Record<string, string> = {};
  const skuErrors: Record<string, string> = {};
  const stockErrors: Record<string, string> = {};

  const flatRows: { group: ColorGroupDraft; sizeRow: SizeVariantDraft }[] = [];
  for (const group of groups) {
    for (const sizeRow of group.sizes) {
      flatRows.push({ group, sizeRow });
    }
  }

  for (const { field, message } of fieldErrors) {
    const match = /^variants\.(\d+)\.(sku|color|size|price|initialStock)$/.exec(field);
    if (!match) {
      infoFields[field] = message;
      continue;
    }
    const index = Number(match[1]);
    const prop = match[2];
    if (prop === 'price') {
      if (!priceError) priceError = message;
      continue;
    }
    const target = flatRows[index];
    if (!target) continue;
    if (prop === 'sku') {
      skuErrors[target.sizeRow.key] = message;
    } else if (prop === 'color') {
      colorErrors[target.group.key] = message;
      groupErrors[target.group.key] = message;
    } else if (prop === 'size') {
      sizeErrors[target.group.key] = message;
      if (!groupErrors[target.group.key]) groupErrors[target.group.key] = message;
    } else if (prop === 'initialStock') {
      stockErrors[target.sizeRow.key] = message;
    }
  }

  return { infoFields, priceError, groupErrors, colorErrors, sizeErrors, skuErrors, stockErrors };
}
