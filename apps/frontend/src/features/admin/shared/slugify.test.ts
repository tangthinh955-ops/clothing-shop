import { describe, expect, it } from 'vitest';
import { slugifyVietnamese } from './slugify';

describe('slugifyVietnamese', () => {
  it('converts Vietnamese names with diacritics and đ/Đ into URL-safe slugs', () => {
    expect(slugifyVietnamese('Áo thun cổ tròn')).toBe('ao-thun-co-tron');
    expect(slugifyVietnamese('Đầm dự tiệc & Đồ ngủ')).toBe('dam-du-tiec-do-ngu');
    expect(slugifyVietnamese('  Quần   Jean   Ống Rộng 2026!  ')).toBe('quan-jean-ong-rong-2026');
  });

  it('returns an empty string when no alphanumeric characters remain', () => {
    expect(slugifyVietnamese('   ---   ')).toBe('');
  });
});
