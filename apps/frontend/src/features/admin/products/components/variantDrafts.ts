import { slugifyVietnamese } from '../../shared/slugify';

export const maxVariants = 100;
const maxSkuLength = 64;

function normalizeSkuSegment(value: string): string {
  return slugifyVietnamese(value).toUpperCase().replace(/[^A-Z0-9_-]+/g, '').replace(/^[-_]+|[-_]+$/g, '');
}

export function suggestVariantSku(slug: string, size: string, color: string): string {
  const slugPart = normalizeSkuSegment(slug);
  if (!slugPart) return '';
  const sizePart = size.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '').replace(/^[-_]+|[-_]+$/g, '');
  const colorPart = normalizeSkuSegment(color);
  const suffix = sizePart ? `-${sizePart}` : '';
  const maxPrefixLength = Math.max(1, maxSkuLength - suffix.length);

  let prefix: string;
  if (!colorPart) {
    prefix = slugPart.slice(0, maxPrefixLength).replace(/[-_]+$/g, '');
  } else if (slugPart.length + 1 + colorPart.length <= maxPrefixLength) {
    prefix = `${slugPart}-${colorPart}`;
  } else {
    const maxColorLength = Math.min(colorPart.length, Math.max(1, Math.min(16, maxPrefixLength - 2)));
    const keptColor = colorPart.slice(0, maxColorLength).replace(/[-_]+$/g, '');
    const maxSlugLength = Math.max(1, maxPrefixLength - (keptColor ? keptColor.length + 1 : 0));
    const keptSlug = slugPart.slice(0, maxSlugLength).replace(/[-_]+$/g, '');
    prefix = keptColor ? `${keptSlug}-${keptColor}` : keptSlug;
  }

  return prefix ? `${prefix}${suffix}` : '';
}
