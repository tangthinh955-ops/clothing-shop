import { Alert, Button, Stack } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { categoriesApi } from '../../categories/api/categories.api';
import { inventoryKey } from '../../inventory/api/inventory.api';
import { productsApi, productsKey, type ProductInput } from '../api/products.api';
import { ProductCreateForm } from '../components/ProductCreateForm';
import { pageTitle } from '../../../../shared/shop';
import { AdminErrorState } from '../../shared/components/AdminErrorState';
import { AdminLoadingState } from '../../shared/components/AdminLoadingState';
import { AdminPageHeader } from '../../shared/components/AdminPageHeader';

export function ProductCreatePage() {
  const categories = useQuery({ queryKey: ['admin-categories'], queryFn: categoriesApi.list, retry: false });
  const create = useMutation({ mutationFn: productsApi.create, retry: false });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function addProduct(input: ProductInput) {
    const saved = await create.mutateAsync(input);
    await queryClient.invalidateQueries({ queryKey: productsKey });
    void queryClient.invalidateQueries({ queryKey: inventoryKey });
    void navigate(`/admin/products/${saved.id}`, { replace: true, state: { createdName: saved.name } });
  }

  return <Stack spacing={3} sx={{ minWidth: 0 }}>
    <title>{pageTitle('Thêm sản phẩm | Quản trị')}</title>
    <AdminPageHeader
      backTo="/admin/products"
      backLabel="Về danh sách sản phẩm"
      title="Thêm sản phẩm nháp"
    />
    {categories.isPending && <AdminLoadingState label="Đang tải danh mục…" variant="detail" />}
    {categories.isError && (
      <AdminErrorState
        message={categories.error instanceof ApiError ? categories.error.message : 'Chưa tải được danh mục. Vui lòng thử lại.'}
        retryLabel="Tải lại danh mục"
        onRetry={() => { void categories.refetch(); }}
        retrying={categories.isFetching}
      />
    )}
    {categories.data && (categories.data.length === 0 ? <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
      <Alert severity="info" sx={{ width: '100%' }}>Cần có danh mục trước khi tạo sản phẩm.</Alert>
      <Button component={Link} to="/admin/categories" variant="outlined">Quản lý danh mục</Button>
    </Stack>
      : <ProductCreateForm categories={categories.data} onSubmit={addProduct} />)}
  </Stack>;
}
