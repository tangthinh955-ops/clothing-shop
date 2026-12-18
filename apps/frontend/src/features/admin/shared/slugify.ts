// Turns a Vietnamese label (e.g. "Đầm dự tiệc & Áo thun") into a clean URL slug ("dam-du-tiec-ao-thun").
export function slugifyVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
