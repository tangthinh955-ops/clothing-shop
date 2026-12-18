import { Dialog, DialogContent, DialogContentText, DialogTitle, Stack } from '@mui/material';
import { useRef, useState } from 'react';
import type { CategoryInput } from '../api/categories.api';
import { CategoryForm } from './CategoryForm';

interface Props {
  onCreate: (input: CategoryInput) => Promise<void>;
  onClose: () => void;
}

export function CategoryCreateDialog({ onCreate, onClose }: Props) {
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  function setBusy(value: boolean) {
    busy.current = value;
    setPending(value);
  }

  function close() {
    if (!busy.current) onClose();
  }

  return <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="create-category-title" aria-describedby="create-category-description">
    <DialogTitle id="create-category-title" sx={{ fontWeight: 700, pb: 1 }}>Thêm danh mục mới</DialogTitle>
    <DialogContent>
      <Stack spacing={2.5} sx={{ pt: 0.5 }}>
        <DialogContentText id="create-category-description" sx={{ color: 'text.secondary' }}>
          Nhập tên nhóm sản phẩm để khách dễ tìm kiếm và lọc trên cửa hàng. Đường dẫn sẽ tự tạo theo tên.
        </DialogContentText>
        <CategoryForm mode="create" disabled={pending} onSubmit={onCreate} onCancel={close} onPendingChange={setBusy} />
      </Stack>
    </DialogContent>
  </Dialog>;
}
