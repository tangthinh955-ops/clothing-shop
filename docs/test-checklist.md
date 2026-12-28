# Bảng tóm tắt tính năng & hướng dẫn chạy thử (ADECY)

Tài liệu gom gọn toàn bộ các phần đã hoàn thành trên nhánh `feat/admin-redesign` (`AD.1` → `M4.6 + M4.7`) để chủ shop mở ra kiểm thử bất cứ lúc nào.

## Chuẩn bị chạy local

```powershell
# 1. Đảm bảo PostgreSQL local đang chạy (Docker container clothing-shop-db-1)
docker compose up -d

# 2. Chạy cả Backend (3000) và Frontend (5173)
./tools/npm.ps1 run dev
```

- **Cửa hàng:** `http://localhost:5173`
- **Quản trị (Admin):** `http://localhost:5173/admin`
- **Đăng nhập:** `http://localhost:5173/login`
- **Hộp thư local (xem email đã gửi khi `MAIL_MODE=preview`):** thư mục `.local/mailbox`

---

## Bảng tổng hợp các bước kiểm thử

| Nhóm / Mã | Chức năng chính | Đường dẫn / Thao tác chạy thử | Kết quả mong đợi |
|---|---|---|---|
| **AD.1 – AD.9**<br>Giao diện Admin mới | Tông dịu, tách riêng khu Admin, giá thống nhất 1 sản phẩm, chọn biến thể Màu × Size (`S/M/L/XL`), nhập tồn kho ban đầu, điều chỉnh tồn kho kiểu Shopify (`[ − ] SL [ + ]` + chip lý do) | 1. Đăng nhập tài khoản Admin tại `/login`.<br>2. Vào `/admin/products/new`: tạo sản phẩm 1 giá chung, thêm 2 màu, tick size `S/M/L/XL`, nhập số lượng tồn ban đầu.<br>3. Vào `/admin/inventory`: bấm chỉnh tồn bằng nút `−`/`+` và chọn chip lý do. | Đăng nhập Admin tự chuyển `/admin`; tạo sản phẩm xong tự giữ tồn ban đầu; điều chỉnh tồn ghi lịch sử `InventoryMovement` và không cho hạ `onHand < reserved`. |
| **AD.10.1 – AD.10.2**<br>Chuẩn hóa Design System | Token màu/bo góc đồng bộ, focus rõ khi nhấn `Tab`, Skeleton loading, Empty/Error state, nút mobile `44px`, hộp thoại `Hủy` trái / nút chính phải, trang 404 trong Admin | 1. Truy cập `/admin/khong-ton-tai`.<br>2. Mở các dialog (Chỉnh tồn, Lịch sử, Danh mục) trên desktop & mobile `390px`. | Hiện trang 404 giữ nguyên sidebar Admin; các nút/bảng không tràn ngang ở `390px`; dialog thống nhất nút `Hủy` bên trái. |
| **AD.11.1 – AD.11.3**<br>UX bán hàng hằng ngày | Tạo sản phẩm xong chuyển thẳng trang sửa, upload nhiều ảnh 1 lúc, nút `Xem trên cửa hàng` & `Copy link chia sẻ`, lọc tồn kho (`Hết hàng`/`Sắp hết`/`Đang giữ`), đếm sản phẩm trong Danh mục, lọc đơn theo ngày & `Khách xin hủy`, in phiếu đóng gói, copy thông tin giao hàng, chọn ngân hàng Việt Nam tự điền BIN | 1. Vào `/admin/products/:id`: upload nhiều ảnh cùng lúc, bấm `Copy link chia sẻ`.<br>2. Vào `/admin/inventory`: lọc `Sắp hết` / `Đang giữ`.<br>3. Vào `/admin/orders`: thử bộ lọc ngày, toggle `Khách xin hủy`.<br>4. Mở chi tiết đơn: bấm `In phiếu đóng gói` và `Copy thông tin giao hàng`.<br>5. Vào `/admin/settings`: chọn ngân hàng trong dropdown. | Tự điền đúng BIN & tên ngân hàng; in phiếu chỉ in nội dung phiếu đóng gói; lọc tồn kho và lọc đơn khớp số liệu thực. |
| **M4.9.1 – M4.9.2**<br>Giao thất bại & Nhận hàng hoàn | Ghi nhận `SHIPPED → DELIVERY_FAILED` (chưa cộng kho); ghi nhận `DELIVERY_FAILED → RETURNED_TO_SHOP` nhập `Thực nhận` & `Bán lại được` từng SKU | 1. Đưa 1 đơn tới trạng thái `Đang giao (SHIPPED)`.<br>2. Bấm **Giao thất bại** + nhập lý do → kiểm tra tồn kho.<br>3. Bấm **Nhận hàng hoàn về shop** → nhập `Thực nhận = 2`, `Bán lại được = 1` + lý do → lưu. | Bước 2 không đổi tồn kho; bước 3 chỉ cộng đúng `1` vào `onHand` (phần bán lại được), không cộng hàng lỗi; ghi lịch sử kho rõ ràng. |
| **M4.8.1**<br>Tạo đơn Instagram | Admin tạo đơn trực tiếp từ Inbox (`/admin/orders/new`), giữ kho nguyên tử, nhận 1 lần link tra cứu gửi khách | 1. Vào `/admin/orders` → bấm **Tạo đơn Instagram**.<br>2. Tìm & chọn SKU, điền thông tin khách + ghi chú nội bộ → tạo đơn.<br>3. Trên trang chi tiết đơn vừa chuyển tới, bấm **Sao chép link gửi khách** và mở link ở tab ẩn danh. | Đơn được tạo với nguồn `INSTAGRAM`, tồn `reserved` tăng đúng số lượng; mở link ở tab ẩn danh xem được đơn ngay; đóng banner sẽ xóa token khỏi `history.state`. |
| **M4.10.1 – M4.10.2**<br>Email khách hàng, cảnh báo lỗi & phí ship động | Gửi 5 email khách theo vòng đời đơn (`tạo`, `xác nhận`, `bàn giao` có mã vận đơn, `đã giao`, `hủy`), cảnh báo email lỗi trên Dashboard, phí ship động trên `/shipping` | 1. Đặt 1 đơn có điền email khách, sau đó xác nhận/bàn giao.<br>2. Mở `.local/mailbox` kiểm tra file email đã gửi.<br>3. Đổi phí ship ở `/admin/settings` rồi mở `/shipping`. | Có đủ file email khách tương ứng từng bước (bước bàn giao có mã vận đơn); `/shipping` hiển thị đúng phí ship vừa cập nhật. |
| **M3.17**<br>Admin 2FA (TOTP) & Khóa tài khoản đa IP | Bật/tắt 2FA TOTP + 8 mã dự phòng 1 lần; đăng nhập Admin 2 bước; nhập sai mật khẩu 5 lần khóa 15 phút bất kể IP | 1. Vào `/admin/settings` → thẻ **Xác thực 2 bước (2FA)** → bấm **Bật xác thực 2 bước (2FA)**.<br>2. Nhập khóa Base32 vào Google Authenticator/Authy, điền mã 6 số để bật → lưu lại 8 mã dự phòng.<br>3. Đăng xuất → đăng nhập lại tại `/login` → nhập mã 6 số hoặc 1 mã dự phòng.<br>4. Thử nhập sai mật khẩu 5 lần (tài khoản test khác) để kiểm tra khóa 15 phút. | Không thể vào `/admin` khi chưa qua bước 2FA; mã TOTP đã dùng không dùng lại được trong cùng khung 30s; mã dự phòng chỉ dùng 1 lần; tắt 2FA yêu cầu cả mật khẩu + mã xác thực. |
| **M4.6 + M4.7**<br>VietQR NAPAS, Sổ thanh toán/COD, Hoàn tiền & Hết hạn | Chọn chuyển khoản VietQR (sinh QR nội bộ trên server), ghi nhận chuyển khoản / đối soát COD, xử lý thu dư / tiền muộn / tiền sau hủy, hoàn tiền thủ công, tự hủy đơn quá hạn | 1. Cấu hình đủ tài khoản ngân hàng tại `/admin/settings`.<br>2. Ở cửa hàng, đặt 1 đơn chọn **Chuyển khoản ngân hàng (VietQR)** → kiểm tra mã QR hiển thị ngay sau đặt.<br>3. Vào `/admin/orders/:id`: ghi nhận chuyển khoản đủ tiền → trạng thái thành **Đã thanh toán đủ** → bấm **Xác nhận đơn**.<br>4. Thử ghi nhận thu dư hoặc hủy đơn đã thu tiền → kiểm tra mục **Nghĩa vụ hoàn tiền**, tạo lệnh hoàn (`PENDING → PROCESSING → SUCCEEDED`).<br>5. Với đơn COD `Đã giao`, bấm **Ghi nhận đối soát COD**. | Mã QR tạo cục bộ (`data:image/svg+xml`), không gửi dữ liệu ra ngoài; đơn chuyển khoản chưa đủ tiền không xác nhận được; thu dư/hủy đơn/tiền sau hủy tự sinh đúng nghĩa vụ hoàn (không hoàn vượt tổng tiền đã thu); đơn quá hạn chưa đủ tiền tự hủy (`PAYMENT_EXPIRED`) và trả kho. |

---

## Lệnh chạy test tự động nhanh

```powershell
# Kiểm tra kiểu & build toàn repo
./tools/npm.ps1 run typecheck
./tools/npm.ps1 run build

# Unit test toàn repo
$env:VITEST_MAX_WORKERS='2'; ./tools/npm.ps1 test

# Integration test PostgreSQL thật (xóa biến VITEST_MAX_WORKERS trước khi chạy)
Remove-Item Env:\VITEST_MAX_WORKERS -ErrorAction SilentlyContinue
./tools/npm.ps1 run test:integration --workspace=@clothing/backend

# E2E các luồng mới (chạy từng file riêng để tránh chạm rate-limit 5/phút/IP)
./tools/npm.ps1 run test:e2e -- e2e/admin-2fa.spec.ts
./tools/npm.ps1 run test:e2e -- e2e/vietqr-payments.spec.ts
./tools/npm.ps1 run test:e2e -- e2e/admin-instagram-order.spec.ts
./tools/npm.ps1 run test:e2e -- e2e/order-delivery-return.spec.ts
```
