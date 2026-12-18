import { describe, expect, it } from 'vitest';
import type { ProductVariant } from '../api/products.api';
import {
  createColorGroup, flattenColorGroups, hasSavedVariants, mapServerVariantErrors, refreshAutoSkus, standardSizes, toColorGroups,
  toggleSizeInGroup, updateGroupColor, updateSizeInitialStock, updateSizeSku, validateProductPriceAndGroups, visibleSizesForGroup,
} from './colorGroups';

let seq = 0;
const nextKey = () => `k-${++seq}`;

describe('colorGroups model (AD.8)', () => {
  it('groups saved variants by color (case-insensitive) and sorts sizes in clothing order', () => {
    const saved: ProductVariant[] = [
      { id: 'v-l', sku: 'TEE-DEN-L', size: 'L', color: 'Đen', price: 250000, active: true, available: 3 },
      { id: 'v-s', sku: 'TEE-DEN-S', size: 'S', color: 'đen', price: 260000, active: false, available: 0 },
      { id: 'v-m', sku: 'TEE-TRANG-M', size: 'M', color: 'Trắng', price: 250000, active: true, available: 5 },
    ];
    const groups = toColorGroups(saved);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.color).toBe('Đen');
    expect(groups[0]?.sizes.map((s) => [s.size, s.id, s.active, s.skuTouched])).toEqual([
      ['S', 'v-s', false, true],
      ['L', 'v-l', true, true],
    ]);
    expect(groups[1]?.color).toBe('Trắng');
    expect(groups[1]?.sizes.map((s) => s.size)).toEqual(['M']);
    expect(hasSavedVariants(groups[0]!)).toBe(true);
  });

  it('toggles unsaved sizes in/out cleanly while keeping saved sizes as active=false instead of deleting them', () => {
    const saved: ProductVariant[] = [
      { id: 'v-m', sku: 'TEE-DEN-M', size: 'M', color: 'đen', price: 250000, active: true, available: 2 },
    ];
    let group = toColorGroups(saved)[0]!;

    // Add an unsaved size L
    group = toggleSizeInGroup(group, 'L', 'ao-thun', nextKey);
    expect(group.sizes.map((s) => [s.size, s.id, s.active])).toEqual([
      ['M', 'v-m', true],
      ['L', undefined, true],
    ]);
    expect(group.sizes[1]?.sku).toBe('AO-THUN-DEN-L');

    // Toggle saved size M off -> keeps id and flips active=false
    group = toggleSizeInGroup(group, 'M', 'ao-thun', nextKey);
    expect(group.sizes.map((s) => [s.size, s.id, s.active])).toEqual([
      ['M', 'v-m', false],
      ['L', undefined, true],
    ]);

    // Toggle saved size M back on -> active=true
    group = toggleSizeInGroup(group, 'M', 'ao-thun', nextKey);
    expect(group.sizes[0]?.active).toBe(true);

    // Toggle unsaved size L off -> removed completely
    group = toggleSizeInGroup(group, 'L', 'ao-thun', nextKey);
    expect(group.sizes.map((s) => s.size)).toEqual(['M']);
  });

  it('auto-updates untouched SKUs when slug or color changes and preserves manual SKUs', () => {
    let group = createColorGroup('c-1', 'ao-so-mi', 'Trắng', ['S', 'M'], nextKey);
    expect(group.sizes.map((s) => s.sku)).toEqual(['AO-SO-MI-TRANG-S', 'AO-SO-MI-TRANG-M']);

    group = updateSizeSku(group, 'S', 'CUSTOM-S-01');
    group = updateGroupColor(group, 'Be', 'ao-so-mi');
    expect(group.sizes.map((s) => s.sku)).toEqual(['CUSTOM-S-01', 'AO-SO-MI-BE-M']);

    const [refreshed] = refreshAutoSkus([group], 'so-mi-linen');
    expect(refreshed?.sizes.map((s) => s.sku)).toEqual(['CUSTOM-S-01', 'SO-MI-LINEN-BE-M']);
  });

  it('flattens all color groups with a single unified price across all variants', () => {
    const black = createColorGroup('c-1', 'ao-thun', 'Đen', ['S', 'M'], nextKey);
    const white = createColorGroup('c-2', 'ao-thun', 'Trắng', ['M'], nextKey);
    const flat = flattenColorGroups([black, white], 320000);
    expect(flat).toEqual([
      { sku: 'AO-THUN-DEN-S', size: 'S', color: 'Đen', price: 320000, active: true },
      { sku: 'AO-THUN-DEN-M', size: 'M', color: 'Đen', price: 320000, active: true },
      { sku: 'AO-THUN-TRANG-M', size: 'M', color: 'Trắng', price: 320000, active: true },
    ]);
  });

  it('validates unified price, empty/duplicate colors, empty sizes and duplicate SKUs, and maps server field errors', () => {
    const g1 = createColorGroup('c-1', 'ao', 'Đen', ['M'], nextKey);
    const g2 = updateSizeSku(createColorGroup('c-2', 'ao', ' đen ', ['L'], nextKey), 'L', g1.sizes[0]!.sku);
    const g3 = createColorGroup('c-3', 'ao', 'Trắng', [], nextKey);

    const validation = validateProductPriceAndGroups('0', [g1, g2, g3]);
    expect(validation.priceError).toContain('Giá phải là số nguyên');
    expect(validation.groupErrors['c-2']).toContain('trùng');
    expect(validation.groupErrors['c-3']).toContain('ít nhất 1 size');
    expect(validation.skuErrors[g2.sizes[0]!.key]).toContain('SKU bị trùng');
    expect(validation.summaryError).not.toBe('');

    const mapped = mapServerVariantErrors(
      [{ field: 'variants.1.sku', message: 'SKU không hợp lệ.' }],
      [g1, g2],
    );
    expect(mapped.skuErrors[g2.sizes[0]!.key]).toBe('SKU không hợp lệ.');
  });

  it('shows only S, M, L, XL by default and still keeps legacy saved sizes visible when editing old products', () => {
    const fresh = createColorGroup('c-1', 'ao', 'Đen', ['M'], nextKey);
    expect(standardSizes).toEqual(['S', 'M', 'L', 'XL']);
    expect(visibleSizesForGroup(fresh)).toEqual(['S', 'M', 'L', 'XL']);

    const legacy = toColorGroups([
      { id: 'v-fs', sku: 'OLD-FS', size: 'FREESIZE', color: 'đen', price: 200000, active: true, available: 1 },
    ])[0]!;
    expect(visibleSizesForGroup(legacy)).toEqual(['S', 'M', 'L', 'XL', 'FREESIZE']);
  });

  it('rejects malformed or overlong SKUs client-side so collapsed SKU panels auto-open with an exact error', () => {
    const badChars = updateSizeSku(createColorGroup('c-1', 'ao', 'Đen', ['M'], nextKey), 'M', '-AO ĐEN');
    const tooLong = updateSizeSku(createColorGroup('c-2', 'ao', 'Trắng', ['M'], nextKey), 'M', 'A'.repeat(65));
    const result = validateProductPriceAndGroups('250000', [badChars, tooLong]);
    expect(result.skuErrors[badChars.sizes[0]!.key]).toContain('chữ không dấu');
    expect(result.skuErrors[tooLong.sizes[0]!.key]).toContain('64 ký tự');
  });

  it('defaults initialStock to "0" for new sizes, updates per size, and preserves saved stock metrics from toColorGroups', () => {
    let created = createColorGroup('c-1', 'ao-thun', 'Đen', ['M'], nextKey);
    expect(created.sizes[0]?.initialStock).toBe('0');

    created = toggleSizeInGroup(created, 'L', 'ao-thun', nextKey);
    expect(created.sizes.map((s) => [s.size, s.initialStock])).toEqual([
      ['M', '0'],
      ['L', '0'],
    ]);

    created = updateSizeInitialStock(created, 'L', '15');
    expect(created.sizes.map((s) => [s.size, s.initialStock])).toEqual([
      ['M', '0'],
      ['L', '15'],
    ]);

    const saved = toColorGroups([
      {
        id: 'v-1',
        sku: 'TEE-DEN-M',
        size: 'M',
        color: 'Đen',
        price: 250000,
        active: true,
        available: 7,
        inventory: { onHand: 10, reserved: 3, version: 2 },
      },
      {
        id: 'v-2',
        sku: 'TEE-DEN-L',
        size: 'L',
        color: 'Đen',
        price: 250000,
        active: true,
        available: 4,
      },
    ])[0]!;

    expect(saved.sizes[0]).toMatchObject({
      id: 'v-1',
      initialStock: '',
      available: 7,
      onHand: 10,
      reserved: 3,
    });
    expect(saved.sizes[1]).toMatchObject({
      id: 'v-2',
      initialStock: '',
      available: 4,
    });
    expect(saved.sizes[1]).not.toHaveProperty('onHand');
    expect(saved.sizes[1]).not.toHaveProperty('reserved');
  });

  it('validates initialStock on new sizes (accepting empty/0..1000000, rejecting negative/decimal/over-limit/text) and maps server errors', () => {
    const emptyAndMax = updateSizeInitialStock(
      updateSizeInitialStock(createColorGroup('c-1', 'ao', 'Đen', ['S', 'M', 'L'], nextKey), 'S', '   '),
      'M',
      '1000000',
    );
    const ok = validateProductPriceAndGroups('250000', [emptyAndMax]);
    expect(ok.stockErrors).toEqual({});
    expect(ok.summaryError).toBe('');

    const bad = createColorGroup('c-2', 'ao', 'Trắng', ['S', 'M', 'L', 'XL'], nextKey);
    const badUpdated = updateSizeInitialStock(
      updateSizeInitialStock(
        updateSizeInitialStock(
          updateSizeInitialStock(bad, 'S', '-1'),
          'M',
          '2.5',
        ),
        'L',
        '1000001',
      ),
      'XL',
      'abc',
    );
    const invalid = validateProductPriceAndGroups('250000', [badUpdated]);
    for (const row of badUpdated.sizes) {
      expect(invalid.stockErrors[row.key]).toBe('Số lượng phải là số nguyên từ 0 đến 1.000.000.');
    }
    expect(invalid.summaryError).toBe('Kiểm tra lại giá bán, màu sắc, kích cỡ, số lượng hoặc mã SKU được đánh dấu.');

    const mapped = mapServerVariantErrors(
      [{ field: 'variants.2.initialStock', message: 'Tồn ban đầu không hợp lệ.' }],
      [badUpdated],
    );
    expect(mapped.stockErrors[badUpdated.sizes[2]!.key]).toBe('Tồn ban đầu không hợp lệ.');
  });

  it('omits initialStock in flattenColorGroups for 0/empty new sizes and saved sizes, and includes it only when new and > 0', () => {
    const saved = toColorGroups([
      { id: 'v-s', sku: 'TEE-DEN-S', size: 'S', color: 'Đen', price: 250000, active: true, available: 5 },
    ])[0]!;
    let mixed = toggleSizeInGroup(saved, 'M', 'tee', nextKey);
    mixed = toggleSizeInGroup(mixed, 'L', 'tee', nextKey);
    mixed = toggleSizeInGroup(mixed, 'XL', 'tee', nextKey);
    // Tamper initialStock on saved row to prove flatten never attaches initialStock on saved sizes.
    mixed = updateSizeInitialStock(mixed, 'S', '99');
    mixed = updateSizeInitialStock(mixed, 'M', '');
    mixed = updateSizeInitialStock(mixed, 'L', '0');
    mixed = updateSizeInitialStock(mixed, 'XL', ' 12 ');

    const flat = flattenColorGroups([mixed], 250000);
    expect(flat).toEqual([
      { id: 'v-s', sku: 'TEE-DEN-S', size: 'S', color: 'Đen', price: 250000, active: true },
      { sku: 'TEE-DEN-M', size: 'M', color: 'Đen', price: 250000, active: true },
      { sku: 'TEE-DEN-L', size: 'L', color: 'Đen', price: 250000, active: true },
      { sku: 'TEE-DEN-XL', size: 'XL', color: 'Đen', price: 250000, active: true, initialStock: 12 },
    ]);
    expect(flat[0]).not.toHaveProperty('initialStock');
    expect(flat[1]).not.toHaveProperty('initialStock');
    expect(flat[2]).not.toHaveProperty('initialStock');
  });
});
