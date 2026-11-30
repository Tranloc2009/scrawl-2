# LOCALFIT Scout cho Windows

1. Mở `LOCALFIT-Scout-Setup-x64.exe`, cài đặt và mở ứng dụng **LOCALFIT Scout**.
2. Tạo tài khoản quản trị cục bộ khi mở lần đầu. Trong **Tìm cửa hàng**, chọn **Bật Auto Scout** để tìm shop ở TP.HCM ngay và lên lịch mỗi 6 giờ. Bạn cũng có thể tự đặt lịch hoặc dán website chính thức của một shop.
3. Mở **Kiểm tra dữ liệu** để xem kết quả và duyệt các hồ sơ muốn chuyển. Scout ghi nhận địa chỉ, tọa độ, giá, ảnh và mạng xã hội khi tìm thấy nguồn. Trong thư viện ảnh, chỉ đánh dấu **Được phép** cho ảnh bạn có quyền đăng.
4. Trong menu **Scout → Cài đặt LOCALFIT**, nhập địa chỉ gốc của website và khóa gửi được cấu hình trên máy chủ. Trong tab **Đã xác minh**, chọn **Kiểm tra kết nối**.
5. Chọn **Push to LOCALFIT** trong hồ sơ để gửi chi nhánh đang xem. Tab **Đã xác minh** cho phép chọn tối đa 10 shop để gửi chi nhánh chính. Website lưu hồ sơ trong **Quản trị → Cửa hàng → Bản nháp từ Scout**. Người duyệt dùng khóa duyệt của website và chọn **Duyệt và đăng**.

Đóng cửa sổ sẽ đưa Scout xuống khay hệ thống. Chọn **Thoát Scout** từ khay để dừng ứng dụng và lịch quét. Dữ liệu được giữ trong `%APPDATA%\LOCALFIT Scout\data`. Menu **Mở thư mục dữ liệu** mở đúng thư mục đang sử dụng.

Để chuyển dữ liệu từ Scout cũ, sao lưu cơ sở dữ liệu và thư mục `images` trước. Sau đó thoát Scout Desktop và phục hồi ảnh cùng bản sao lưu SQLite vào thư mục dữ liệu của ứng dụng. Scout Desktop không tự động nhập dữ liệu khi cài.

Auto Scout dùng [dữ liệu OpenStreetMap](https://www.openstreetmap.org/copyright) qua Overpass và thử các trang chính thức đã biết khi nguồn tìm kiếm gián đoạn. Khi không có tọa độ từ nguồn, hồ sơ vẫn chờ bổ sung. Cấu hình `SCOUT_OVERPASS_URL` hỗ trợ máy chủ Overpass riêng. `SCOUT_GEOCODER_URL` hỗ trợ dịch vụ geocode tương thích Nominatim mà bạn được phép sử dụng. Có thể truyền các biến này cho tiến trình ứng dụng.

## Tạo bộ cài x64

Chuẩn bị gói Windows x64 của Electron 45.5.0, Node.js 24.22.3 và công cụ NSIS. Cài phụ thuộc từ `bun.lock` bằng `bun install --frozen-lockfile`. Chạy `desktop/package-windows.ps1` với đường dẫn tới các gói đã giải nén, `makensis.exe`, thư mục đóng gói mới và đường dẫn bộ cài. Quá trình đóng gói chỉ lấy runtime, mã ứng dụng và phụ thuộc cần thiết. Dữ liệu và khóa cá nhân không được đưa vào bộ cài.
