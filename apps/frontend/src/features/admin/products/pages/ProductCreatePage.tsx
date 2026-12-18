import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { ApiError } from '../../../../shared/api/client';
import { categoriesApi } from '../../categories/api/categories.api';
import { inventoryKey } from '../../inventory/api/inventory.api';
import { productsApi, productsKey, type ProductInput } from '../api/products.api';
import { ProductCreateForm } from '../components/ProductCreateForm';
import { pageTitle } from '../../../../shared/shop';

export function ProductCreatePage() {
  const categories = useQuery({ queryKey: ['admin-categories'], queryFn: categoriesApi.list, retry: false });
  const create = useMutation({ mutationFn: productsApi.create, retry: false });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function addProduct(input: ProductInput) {
    const saved = await create.mutateAsync(input);
    await queryClient.invalidateQueries({ queryKey: productsKey });
    void queryClient.invalidateQueries({ queryKey: inventoryKey });
    void navigate('/admin/products', { replace: true, state: { createdName: saved.name } });
  }

  return <Box sx={{ minWidth: 0 }}>
    <title>{pageTitle('Thêm sản phẩm | Quản trị')}</title>
    <Button component={Link} to="/admin/products" sx={{ mb: 2 }}>Về danh sách sản phẩm</Button>
    <Typography component="h1" variant="h3" sx={{ mb: 3 }}>Thêm sản phẩm nháp</Typography>
    {categories.isPending && <Typography role="status">Đang tải danh mục…</Typography>}
    {categories.isError && <Stack spacing={2} sx={{ mb: 3, alignItems: 'flex-start' }}>
      <Alert severity="error" sx={{ width: '100%' }}>
        {categories.error instanceof ApiError ? categories.error.message : 'Chưa tải được danh mục. Vui lòng thử lại.'}
      </Alert>
      <Button variant="outlined" disabled={categories.isFetching} onClick={() => { void categories.refetch(); }}>Tải lại danh mục</Button>
    </Stack>}
    {categories.data && (categories.data.length === 0 ? <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
      <Alert severity="info" sx={{ width: '100%' }}>Cần có danh mục trước khi tạo sản phẩm.</Alert>
      <Button component={Link} to="/admin/categories" variant="outlined">Quản lý danh mục</Button>
    </Stack>
      : <ProductCreateForm categories={categories.data} onSubmit={addProduct} />)}
  </Box>;
}
