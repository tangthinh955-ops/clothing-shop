export type AdminNavIcon = 'dashboard' | 'orders' | 'products' | 'categories' | 'inventory' | 'settings';

export interface AdminNavItem {
  key: AdminNavIcon;
  label: string;
  to: string;
  exact?: boolean;
}

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { key: 'dashboard', label: 'Tổng quan', to: '/admin', exact: true },
  { key: 'orders', label: 'Đơn hàng', to: '/admin/orders' },
  { key: 'products', label: 'Sản phẩm', to: '/admin/products' },
  { key: 'categories', label: 'Danh mục', to: '/admin/categories' },
  { key: 'inventory', label: 'Tồn kho', to: '/admin/inventory' },
  { key: 'settings', label: 'Cài đặt', to: '/admin/settings' },
];

export function isAdminNavActive(item: AdminNavItem, pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (item.exact) return normalized === item.to;
  return normalized === item.to || normalized.startsWith(`${item.to}/`);
}

export function resolveAdminSectionTitle(pathname: string): string {
  const matched = ADMIN_NAV_ITEMS.find((item) => isAdminNavActive(item, pathname));
  return matched?.label ?? 'Quản trị';
}
