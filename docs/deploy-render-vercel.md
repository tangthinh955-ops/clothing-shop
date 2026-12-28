# Hướng dẫn Deploy miễn phí ADECY (Vercel + Render + Neon + Cloudinary + UptimeRobot)

Kiến trúc miễn phí cho giai đoạn đầu (không cần thuê VPS):
- **Frontend (React/Vite):** Vercel Free — proxy `/api/:path*` về Render qua `apps/frontend/vercel.json` để giữ nguyên **same-origin cookie `__Host-shop.sid` + `SameSite=lax` + CSRF**.
- **Backend (NestJS):** Render Free Web Service (region Singapore), cấu hình sẵn trong `render.yaml`.
- **Database (PostgreSQL):** Neon Free (không bị xóa sau 30 ngày như Render Free Postgres).
- **Ảnh sản phẩm:** Cloudinary Free (25GB/tháng), ảnh không bị mất khi Render Free restart/redeploy.
- **Giữ Render không bị ngủ:** UptimeRobot Free ping `/api/v1/health/live` mỗi 5 phút.

---

## Bước 1 — Tạo Database trên Neon (PostgreSQL Free)

1. Đăng ký/đăng nhập tại [neon.tech](https://neon.tech) → **Create Project** (chọn region **AWS Asia Pacific (Singapore)** cho gần Việt Nam).
2. Vào tab **Connection Details**:
   - Bỏ chọn **Connection pooling** để lấy chuỗi **Direct Connection** (không có `-pooler` trong hostname) có dạng:
     ```
     postgresql://<user>:<password>@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
     ```
   - *Lý do dùng Direct Connection:* dự án chạy `prisma migrate deploy` và `pg_advisory_xact_lock` khi tạo đơn; backend chỉ mở tối đa 8 kết nối nên nằm gọn trong gói Free của Neon.

---

## Bước 2 — Lấy thông tin Cloudinary (Lưu ảnh sản phẩm Free)

1. Đăng ký/đăng nhập tại [cloudinary.com](https://cloudinary.com).
2. Vào **Dashboard** (hoặc **Settings → API Keys**) và lưu lại 3 giá trị:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
3. Backend vẫn nén & kiểm duyệt WebP bằng `sharp` trước khi đẩy lên Cloudinary, và vẫn giữ nguyên kiểm tra quyền ảnh chưa đăng (`DRAFT`/`HIDDEN`).

---

## Bước 3 — Deploy Backend trên Render

1. Đẩy nhánh code mới nhất lên GitHub.
2. Đăng nhập [render.com](https://render.com) → **New + → Blueprint** (hoặc **Web Service** trỏ vào repo).
   - Nếu chọn **Blueprint**, Render sẽ tự đọc file [`render.yaml`](../render.yaml) ở root (tự cài `npm ci`, sinh Prisma Client, build backend, chạy `prisma migrate deploy` ở `preDeployCommand` và kiểm tra `/api/v1/health/live`).
3. Điền các biến môi trường bí mật trên Render Dashboard (xem mẫu đầy đủ tại [`deploy/render.env.example`](../deploy/render.env.example)):
   - `DATABASE_URL`: chuỗi **Direct Connection** của Neon ở Bước 1.
   - `APP_ORIGIN`: URL Vercel của bạn (ví dụ `https://adecy-shop.vercel.app`, cập nhật lại ngay sau Bước 4 nếu chưa có).
   - `TRUST_PROXY`: `2` *(bắt buộc khi đi qua Vercel Rewrite → Render)*.
   - `UPLOAD_STORAGE`: `cloudinary`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER=adecy-products`
   - `MAIL_MODE`: `resend`
   - `RESEND_API_KEY`: API key từ [resend.com](https://resend.com)
   - `MAIL_FROM`: email gửi (tạm dùng `onboarding@resend.dev` để test tới chính email đăng ký Resend; đổi sang domain đã xác minh khi gửi khách thật).
   - `SESSION_SECRET`: để Render tự tạo hoặc nhập chuỗi ngẫu nhiên ≥ 32 ký tự.
4. Sau khi deploy xong, ghi lại URL Render (ví dụ `https://adecy-api.onrender.com`) và kiểm tra:
   - `https://adecy-api.onrender.com/api/v1/health/live` → trả `{"status":"ok"}`
   - `https://adecy-api.onrender.com/api/v1/health/ready` → trả `{"status":"ok"}` (xác nhận kết nối Neon thành công).

---

## Bước 4 — Deploy Frontend trên Vercel

1. Mở [`apps/frontend/vercel.json`](../apps/frontend/vercel.json) và sửa `https://adecy-api.onrender.com` thành **đúng URL Render của bạn ở Bước 3** (nếu tên service khác `adecy-api`), rồi commit/push lên GitHub.
2. Đăng nhập [vercel.com](https://vercel.com) → **Add New → Project** → chọn repo GitHub.
3. Cấu hình dự án trên Vercel:
   - **Root Directory:** `apps/frontend`
   - **Framework Preset:** `Vite`
   - **Install Command:** `cd ../.. && npm ci`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Bấm **Deploy**. Khi có URL thật (ví dụ `https://adecy-shop.vercel.app`), quay lại **Render → Environment** cập nhật đúng `APP_ORIGIN=https://adecy-shop.vercel.app` (không có dấu `/` ở cuối) rồi để Render tự restart.

---

## Bước 5 — Tạo tài khoản Admin đầu tiên

Do gói Render Free không mở SSH Shell trực tiếp, bạn có thể chạy lệnh tạo Admin 1 lần từ máy local trỏ tạm `DATABASE_URL` vào Neon (hoặc dùng Render Shell nếu nâng lên gói Starter):

```powershell
# Chạy từ thư mục root trên máy local (dán chuỗi Direct Connection của Neon vào $env:DATABASE_URL)
$env:DATABASE_URL="postgresql://..."
$env:ADMIN_EMAIL="admin@ten-cua-ban.com"
$env:ADMIN_PASSWORD="mat-khau-manh-12-ky-tu-tro-len"
./tools/npm.ps1 run admin:create
Remove-Item Env:\DATABASE_URL, Env:\ADMIN_EMAIL, Env:\ADMIN_PASSWORD
```

Sau khi tạo xong, đăng nhập tại `https://<vercel-app>.vercel.app/login` → vào `/admin/settings` để bật **Xác thực 2 bước (2FA)** và cấu hình tài khoản ngân hàng VietQR.

---

## Bước 6 — Cài UptimeRobot giữ Render Free không bị ngủ

1. Đăng ký tài khoản miễn phí tại [uptimerobot.com](https://uptimerobot.com).
2. Chọn **Add New Monitor**:
   - **Monitor Type:** `HTTP(s)`
   - **Friendly Name:** `ADECY API Keep-Alive`
   - **URL (or IP):** `https://<ten-service-cua-ban>.onrender.com/api/v1/health/live`
   - **Monitoring Interval:** `5 minutes` (hoặc `10 minutes`)
   - **Alert Contacts:** bật email của bạn để nhận cảnh báo ngay nếu API gặp sự cố.
3. Bấm **Create Monitor**.

> **Lưu ý quan trọng khi dùng Free:**
> - **Luôn ping `/api/v1/health/live`**, tuyệt đối **không** dùng `/api/v1/health/ready` cho UptimeRobot để tránh gọi vào Neon liên tục không cần thiết.
> - Tài khoản Render Free chỉ cấp **750 giờ/tháng** (1 tháng 31 ngày = 744 giờ), nên chỉ chạy **1 Web Service Free** trên tài khoản đó nếu muốn giữ thức 24/7.
> - Backend hiện có 2 tác vụ nền chạy định kỳ mỗi 60 giây (retry email lỗi và hủy đơn chuyển khoản quá hạn) truy vấn DB; nếu sau vài ngày bạn thấy bảng điều khiển Neon báo compute hours tăng nhanh (gói Free ~191,9 giờ/tháng), hãy báo để chuyển chu kỳ nền sang chế độ tiết kiệm Neon hoặc dùng cron ngoài.
