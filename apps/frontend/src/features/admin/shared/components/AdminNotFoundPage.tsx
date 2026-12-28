import { Button, Paper, Typography } from '@mui/material';
import { Link } from 'react-router';
import { pageTitle } from '../../../../shared/shop';

export function AdminNotFoundPage() {
  return <Paper elevation={0} sx={{ p: { xs: 3, sm: 4 }, maxWidth: 560 }}>
    <title>{pageTitle('Không tìm thấy trang | Quản trị')}</title>
    <Typography component="h1" variant="h3" sx={{ mb: 1 }}>
      Không tìm thấy trang quản trị
    </Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
      Đường dẫn bạn vừa mở không tồn tại hoặc đã thay đổi.
    </Typography>
    <Button component={Link} to="/admin" variant="contained">
      Về tổng quan
    </Button>
  </Paper>;
}
