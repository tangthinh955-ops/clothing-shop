import { describe, expect, it } from 'vitest';
import { suggestVariantSku } from './variantDrafts';

describe('suggestVariantSku', () => {
  it('builds uppercase SKU from slug, normalized Vietnamese color, and size', () => {
    expect(suggestVariantSku('ao-so-mi-lua', 'M', 'Đen')).toBe('AO-SO-MI-LUA-DEN-M');
    expect(suggestVariantSku('ao-cotton', 'L', 'Trắng sữa')).toBe('AO-COTTON-TRANG-SUA-L');
  });

  it('omits empty color and returns empty string when slug produces no valid prefix', () => {
    expect(suggestVariantSku('ao-cotton', 'M', '')).toBe('AO-COTTON-M');
    expect(suggestVariantSku('ao-cotton', 'FREESIZE', '   ')).toBe('AO-COTTON-FREESIZE');
    expect(suggestVariantSku('', 'M', 'Đen')).toBe('');
    expect(suggestVariantSku('---', 'M', 'Đen')).toBe('');
  });

  it('truncates slug and color before appending -size so size stays intact within 64 chars', () => {
    const longSlug = 'ao-khoac-gio-hai-lop-chong-nang-chong-tham-nuoc-phien-ban-dac-biet-mua-thu-dong';
    const skuM = suggestVariantSku(longSlug, 'M', 'Xanh rêu');
    const skuFreesize = suggestVariantSku(longSlug, 'FREESIZE', 'Xanh rêu');
    expect(skuM.length).toBeLessThanOrEqual(64);
    expect(skuFreesize.length).toBeLessThanOrEqual(64);
    expect(skuM.endsWith('-M')).toBe(true);
    expect(skuFreesize.endsWith('-FREESIZE')).toBe(true);
    expect(skuM).not.toBe(skuFreesize);
    expect(skuM).toMatch(/^[A-Z0-9][A-Z0-9_-]*$/);
    expect(skuFreesize).toMatch(/^[A-Z0-9][A-Z0-9_-]*$/);
  });

  it('trims trailing hyphens when truncation lands on a separator', () => {
    const slugWithHyphenAtCut = 'a'.repeat(54) + '-b'.repeat(10);
    const sku = suggestVariantSku(slugWithHyphenAtCut, 'FREESIZE', '');
    expect(sku.length).toBeLessThanOrEqual(64);
    expect(sku).toBe(`${'A'.repeat(54)}-FREESIZE`);
  });
});
