import { Alert, Box, Button, Pagination, Paper, Stack, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { PlusIcon } from '../../../../shared/ui/icons';
import { categoriesApi } from '../../categories/api/categories.api';
import {
  ADMIN_PRODUCT_SORTS, ADMIN_PRODUCT_STATUSES, ADMIN_PRODUCTS_PAGE_SIZE, productsApi, productsKey,
  type AdminProductSort, type AdminProductStatus,
} from '../api/products.api';
import { ProductsFilterBar } from '../components/ProductsFilterBar';
import { ProductsList } from '../components/ProductsList';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TERM_LENGTH = 80;

function readFlashName(state: unknown, key: 'createdName' | 'updatedName') {
  if (!state || typeof state !== 'object' || !(key in state)) return '';
  const value = (state as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

export function ProductsPage() {
  const [search, setSearch] = useSearchParams();
  const locationState: unknown = useLocation().state;
  const createdName = readFlashName(locationState, 'createdName');
  const updatedName = readFlashName(locationState, 'updatedName');

  const rawPage = search.get('page') ?? '1';
  const page = Number(rawPage);
  const validPage = /^\d+$/.test(rawPage) && Number.isInteger(page) && page >= 1 && page <= 100000;
  const q = (search.get('q') ?? '').trim();
  const validSearch = q.length <= MAX_TERM_LENGTH;
  const categoryId = search.get('categoryId') ?? '';
  const validCategory = categoryId === '' || UUID_PATTERN.test(categoryId);
  const rawStatus = search.get('status') ?? '';
  const validStatus = rawStatus === '' || (ADMIN_PRODUCT_STATUSES as readonly string[]).includes(rawStatus);
  const status: AdminProductStatus | '' = validStatus ? (rawStatus as AdminProductStatus | '') : '';
  const rawSort = search.get('sort') ?? 'newest';
  const validSort = (ADMIN_PRODUCT_SORTS as readonly string[]).includes(rawSort);
  const sort: AdminProductSort = validSort ? (rawSort as AdminProductSort) : 'newest';

  const usable = validPage && validSearch && validCategory && validStatus && validSort;
  const onlyPageInvalid = !validPage && validSearch && validCategory && validStatus && validSort;
  const hasFilters = q !== '' || categoryId !== '' || status !== '' || sort !== 'newest';

  const products = useQuery({
    queryKey: [...productsKey, { page, q, categoryId, status, sort }],
    queryFn: () => productsApi.list({
      page,
      ...(q ? { q } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(status ? { status } : {}),
      ...(sort !== 'newest' ? { sort } : {}),
    }),
    enabled: usable,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const categories = useQuery({
    queryKey: ['admin-categories'],
    queryFn: categoriesApi.list,
    enabled: usable,
    retry: false,
  });
  const categoryList = Array.isArray(categories.data) ? categories.data : [];

  function updateFilter(updates: Partial<{ q: string; categoryId: string; status: AdminProductStatus | ''; sort: AdminProductSort }>) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if ('q' in updates) {
        if (updates.q) next.set('q', updates.q); else next.delete('q');
      }
      if ('categoryId' in updates) {
        if (updates.categoryId) next.set('categoryId', updates.categoryId); else next.delete('categoryId');
      }
      if ('status' in updates) {
        if (updates.status) next.set('status', updates.status); else next.delete('status');
      }
      if ('sort' in updates) {
        if (updates.sort && updates.sort !== 'newest') next.set('sort', updates.sort); else next.delete('sort');
      }
      next.set('page', '1');
      return next;
    });
  }

  function changePage(value: number) {
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.set('page', String(value));
      return next;
    });
  }

  function clearFilters() {
    setSearch(new URLSearchParams());
  }

  return <Stack spacing={3}>
    <title>{pageTitle('Sản phẩm | Quản trị')}</title>

    <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 2 }}>
      <Box>
        <Typography component="h1" variant="h3">Sản phẩm</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Quản lý sản phẩm, ảnh bìa, tồn khả dụng và trạng thái hiển thị trên cửa hàng.
        </Typography>
      </Box>
      <Button
        component={Link}
        to="/admin/products/new"
        variant="contained"
        startIcon={<PlusIcon sx={{ fontSize: 18 }} />}
        sx={{ alignSelf: { xs: 'stretch', sm: 'auto' } }}
      >
        Thêm sản phẩm
      </Button>
    </Stack>

    {createdName && <Alert severity="success" sx={{ overflowWrap: 'anywhere' }}>Đã tạo sản phẩm nháp “{createdName}”.</Alert>}
    {updatedName && <Alert severity="success" sx={{ overflowWrap: 'anywhere' }}>Đã cập nhật sản phẩm “{updatedName}”.</Alert>}

    {!usable ? (
      <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Alert severity="error" sx={{ width: '100%' }}>
          {onlyPageInvalid ? 'Số trang không hợp lệ.' : 'Bộ lọc không hợp lệ.'}
        </Alert>
        {onlyPageInvalid ? (
          <Button variant="outlined" onClick={() => changePage(1)}>Về trang đầu</Button>
        ) : (
          <Button variant="outlined" onClick={clearFilters}>Xóa bộ lọc</Button>
        )}
      </Stack>
    ) : (
      <Stack spacing={2.5}>
        <ProductsFilterBar
          q={q}
          categoryId={categoryId}
          status={status}
          sort={sort}
          categories={categoryList}
          categoriesFailed={categories.isError}
          total={products.data?.total}
          hasFilters={hasFilters}
          onSearchSubmit={(term) => updateFilter({ q: term })}
          onCategoryChange={(nextCategory) => updateFilter({ categoryId: nextCategory })}
          onStatusChange={(nextStatus) => updateFilter({ status: nextStatus })}
          onSortChange={(nextSort) => updateFilter({ sort: nextSort })}
          onClearFilters={clearFilters}
        />

        {products.isPending && (
          <Paper elevation={0} sx={{ p: 4 }}>
            <Typography role="status" color="text.secondary">Đang tải sản phẩm…</Typography>
          </Paper>
        )}

        {products.isError && (
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <Alert severity="error" sx={{ width: '100%' }}>
              {products.error instanceof ApiError ? products.error.message : 'Chưa tải được sản phẩm. Vui lòng thử lại.'}
            </Alert>
            <Button variant="outlined" disabled={products.isFetching} onClick={() => { void products.refetch(); }}>
              Tải lại sản phẩm
            </Button>
          </Stack>
        )}

        {products.data && (
          <>
            {products.data.items.length === 0 ? (
              <Paper elevation={0} sx={{ p: 4 }}>
                <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                  <Typography color="text.secondary">
                    {page > 1
                      ? 'Trang này không có sản phẩm.'
                      : hasFilters
                        ? 'Không tìm thấy sản phẩm phù hợp bộ lọc hiện tại.'
                        : 'Chưa có sản phẩm nào. Hãy tạo sản phẩm nháp đầu tiên.'}
                  </Typography>
                  {page > 1 ? (
                    <Button variant="outlined" onClick={() => changePage(1)}>Về trang đầu</Button>
                  ) : hasFilters ? (
                    <Button variant="outlined" onClick={clearFilters}>Xóa bộ lọc</Button>
                  ) : null}
                </Stack>
              </Paper>
            ) : (
              <ProductsList items={products.data.items} />
            )}

            {products.data.total > ADMIN_PRODUCTS_PAGE_SIZE && (
              <Pagination
                count={Math.ceil(products.data.total / ADMIN_PRODUCTS_PAGE_SIZE)}
                page={page}
                disabled={products.isPlaceholderData}
                onChange={(_event, value) => changePage(value)}
                size="small"
                siblingCount={0}
                aria-label="Phân trang sản phẩm"
                sx={{ alignSelf: 'center' }}
                getItemAriaLabel={(type, value, selected) =>
                  type === 'page' ? `${selected ? 'Đang ở trang' : 'Trang'} ${value}`
                  : type === 'next' ? 'Trang sau'
                  : type === 'previous' ? 'Trang trước'
                  : type === 'first' ? 'Trang đầu'
                  : 'Trang cuối'}
              />
            )}
          </>
        )}
      </Stack>
    )}
  </Stack>;
}
