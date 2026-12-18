import {
  Alert, Box, Button, Chip, Divider, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../../../shared/api/client';
import { pageTitle } from '../../../../shared/shop';
import { PlusIcon } from '../../../../shared/ui/icons';
import { adminPalette } from '../../../../theme/adminTheme';
import { categoriesApi, type Category, type CategoryInput, type CategoryUpdateInput } from '../api/categories.api';
import { CategoryCreateDialog } from '../components/CategoryCreateDialog';
import { CategoryEditDialog } from '../components/CategoryEditDialog';

const categoriesKey = ['admin-categories'] as const;
type StatusFilter = 'all' | 'active' | 'inactive';

function StatusChip({ active }: { active: boolean }) {
  return <Chip
    size="small"
    label={active ? 'Đang bật' : 'Đang tắt'}
    sx={{
      bgcolor: active ? adminPalette.successSoft : adminPalette.canvas,
      color: active ? adminPalette.success : adminPalette.inkMuted,
      border: `1px solid ${active ? '#b7e4c7' : adminPalette.border}`,
    }}
  />;
}

export function CategoriesPage() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: categoriesKey, queryFn: categoriesApi.list, retry: false });
  const create = useMutation({ mutationFn: categoriesApi.create, retry: false });
  const update = useMutation({ mutationFn: ({ id, input }: { id: string; input: CategoryUpdateInput }) => categoriesApi.update(id, input), retry: false });

  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  async function addCategory(input: CategoryInput) {
    setNotice('');
    const saved = await create.mutateAsync(input);
    setNotice(`Đã lưu danh mục “${saved.name}”.`);
    setCreating(false);
    await queryClient.invalidateQueries({ queryKey: categoriesKey });
  }

  async function updateCategory(id: string, input: CategoryUpdateInput) {
    setNotice('');
    const saved = await update.mutateAsync({ id, input });
    queryClient.setQueryData<Category[]>(categoriesKey, (rows) => rows?.map((row) => row.id === saved.id ? saved : row));
    setNotice(`Đã cập nhật danh mục “${saved.name}”.`);
    setEditing(null);
    await queryClient.invalidateQueries({ queryKey: categoriesKey });
  }

  async function reloadCategory(id: string) {
    const result = await categories.refetch();
    if (result.error) throw result.error;
    const latest = result.data?.find((row) => row.id === id);
    if (!latest) throw new ApiError('NOT_FOUND', 'Danh mục không còn trong danh sách. Hãy đóng cửa sổ và kiểm tra lại.', 404);
    return latest;
  }

  const allRows = categories.data ?? [];
  const activeCount = allRows.filter((row) => row.active).length;
  const inactiveCount = allRows.length - activeCount;
  const term = search.trim().toLowerCase();
  const filteredRows = allRows.filter((row) => {
    if (statusFilter === 'active' && !row.active) return false;
    if (statusFilter === 'inactive' && row.active) return false;
    if (term && !row.name.toLowerCase().includes(term) && !row.slug.toLowerCase().includes(term)) return false;
    return true;
  });
  const hasFilters = term !== '' || statusFilter !== 'all';

  return <Stack spacing={3}>
    <title>{pageTitle('Danh mục | Quản trị')}</title>

    <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 2 }}>
      <Box>
        <Typography component="h1" variant="h3">Danh mục sản phẩm</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Nhóm sản phẩm theo loại để khách dễ tìm và lọc trên cửa hàng.
        </Typography>
      </Box>
      <Button variant="contained" startIcon={<PlusIcon sx={{ fontSize: 18 }} />}
        onClick={() => { setNotice(''); setCreating(true); }} sx={{ alignSelf: { xs: 'stretch', sm: 'auto' } }}>
        Thêm danh mục
      </Button>
    </Stack>

    {notice && <Alert severity="success" sx={{ overflowWrap: 'anywhere' }}>{notice}</Alert>}

    <Paper component="section" aria-labelledby="category-list-title" elevation={0} sx={{ overflow: 'hidden' }}>
      <Box sx={{ p: { xs: 2, sm: 2.5 }, borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction={{ xs: 'column', md: 'row' }} useFlexGap sx={{ gap: 2, justifyContent: 'space-between', alignItems: { md: 'center' } }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography id="category-list-title" component="h2" variant="h6">
              Danh sách danh mục ({allRows.length})
            </Typography>
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap sx={{ gap: 1.5, alignItems: { sm: 'center' }, flexWrap: 'wrap' }}>
            <TextField
              type="search"
              size="small"
              placeholder="Tìm theo tên hoặc đường dẫn…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              slotProps={{ htmlInput: { 'aria-label': 'Tìm danh mục' } }}
              sx={{ width: { xs: '100%', sm: 240 } }}
            />
            <Stack direction="row" role="group" aria-label="Lọc trạng thái danh mục" useFlexGap sx={{
              p: 0.5, borderRadius: '9px', bgcolor: adminPalette.canvas, border: `1px solid ${adminPalette.border}`,
              flexWrap: 'wrap', gap: 0.5, maxWidth: '100%',
            }}>
              {([
                ['all', `Tất cả (${allRows.length})`],
                ['active', `Đang bật (${activeCount})`],
                ['inactive', `Đang tắt (${inactiveCount})`],
              ] as const).map(([key, label]) => {
                const selected = statusFilter === key;
                return <Button
                  key={key}
                  size="small"
                  variant={selected ? 'contained' : 'text'}
                  color={selected ? 'primary' : 'inherit'}
                  aria-pressed={selected}
                  onClick={() => setStatusFilter(key)}
                  sx={{ minHeight: 32, px: 1.25, fontSize: '0.8125rem', borderRadius: '6px', color: selected ? '#ffffff' : 'text.secondary' }}
                >
                  {label}
                </Button>;
              })}
            </Stack>
          </Stack>
        </Stack>
      </Box>

      {categories.isPending && (
        <Box sx={{ p: 4 }}>
          <Typography role="status" color="text.secondary">Đang tải danh mục…</Typography>
        </Box>
      )}

      {categories.isError && (
        <Stack spacing={2} sx={{ p: 3, alignItems: 'flex-start' }}>
          <Alert severity="error" sx={{ width: '100%' }}>
            {categories.error instanceof ApiError ? categories.error.message : 'Chưa tải được danh mục. Vui lòng thử lại.'}
          </Alert>
          <Button variant="outlined" disabled={categories.isFetching} onClick={() => { void categories.refetch(); }}>
            Tải lại danh mục
          </Button>
        </Stack>
      )}

      {categories.data && allRows.length === 0 && (
        <Stack spacing={2} sx={{ p: 5, textAlign: 'center', alignItems: 'center' }}>
          <Typography color="text.secondary">Chưa có danh mục nào. Hãy thêm danh mục đầu tiên.</Typography>
          <Button variant="outlined" startIcon={<PlusIcon sx={{ fontSize: 18 }} />} onClick={() => { setNotice(''); setCreating(true); }}>
            Tạo danh mục đầu tiên
          </Button>
        </Stack>
      )}

      {categories.data && allRows.length > 0 && filteredRows.length === 0 && (
        <Stack spacing={1.5} sx={{ p: 4, textAlign: 'center', alignItems: 'center' }}>
          <Typography color="text.secondary">Không tìm thấy danh mục phù hợp với bộ lọc hiện tại.</Typography>
          {hasFilters && <Button variant="outlined" size="small" onClick={() => { setSearch(''); setStatusFilter('all'); }}>Xóa bộ lọc</Button>}
        </Stack>
      )}

      {filteredRows.length > 0 && (isMobile ? (
        <Stack component="ul" divider={<Divider />} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {filteredRows.map((category) => (
            <Box component="li" key={category.id} sx={{ p: 2, overflowWrap: 'anywhere' }}>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>{category.name}</Typography>
                  <Typography variant="body2" sx={{
                    color: 'text.secondary', fontFamily: 'monospace', fontSize: '0.8125rem', mt: 0.25,
                  }}>
                    /{category.slug}
                  </Typography>
                </Box>
                <StatusChip active={category.active} />
              </Stack>
              <Box sx={{ mt: 1.5 }}>
                <Button variant="outlined" size="small" aria-label={`Sửa ${category.name}`}
                  onClick={() => { setNotice(''); setEditing(category); }}>
                  Sửa
                </Button>
              </Box>
            </Box>
          ))}
        </Stack>
      ) : (
        <TableContainer>
          <Table aria-label="Bảng danh mục sản phẩm">
            <TableHead>
              <TableRow>
                <TableCell>Tên danh mục</TableCell>
                <TableCell>Đường dẫn</TableCell>
                <TableCell>Trạng thái</TableCell>
                <TableCell align="right">Thao tác</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredRows.map((category) => (
                <TableRow key={category.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>
                    <Typography component="h3" variant="body1" sx={{ fontWeight: 600, fontSize: '0.9375rem' }}>
                      {category.name}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>
                    <Box component="code" sx={{
                      px: 1, py: 0.35, borderRadius: '6px', bgcolor: adminPalette.canvas,
                      color: adminPalette.inkMuted, fontSize: '0.8125rem',
                    }}>
                      {category.slug}
                    </Box>
                  </TableCell>
                  <TableCell>
                    <StatusChip active={category.active} />
                  </TableCell>
                  <TableCell align="right">
                    <Button variant="outlined" size="small" aria-label={`Sửa ${category.name}`}
                      onClick={() => { setNotice(''); setEditing(category); }}>
                      Sửa
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ))}
    </Paper>

    {creating && <CategoryCreateDialog onCreate={addCategory} onClose={() => setCreating(false)} />}
    {editing && <CategoryEditDialog category={editing} onSave={(input) => updateCategory(editing.id, input)}
      onReload={() => reloadCategory(editing.id)} onClose={() => setEditing(null)} />}
  </Stack>;
}
