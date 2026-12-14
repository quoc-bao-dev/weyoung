# Chạy dự án trên máy Windows

> Cách dễ hơn: chạy bằng Docker Desktop, không phải cài Ubuntu, xem `HUONG-DAN-DOCKER.md`.
> Cách dưới đây (WSL) hợp khi muốn cửa sổ browser hiện thẳng trên màn hình Windows.

Dự án này chỉ chạy được trên Linux. Trên Windows ta chạy nó trong **WSL2**, tức Ubuntu chạy bên trong Windows.
Bạn vẫn mở web bằng trình duyệt Windows như bình thường. Các browser profile cũng hiện thẳng trên màn hình Windows.

Tổng cộng có 4 bước. Lần đầu mất khoảng 15-30 phút, chủ yếu là thời gian tải.

| Bước | Làm ở đâu | Làm gì |
|---|---|---|
| 1 | PowerShell (Windows) | Cài WSL + Ubuntu |
| 2 | Ubuntu | Chép dự án vào Ubuntu |
| 3 | Ubuntu | Chạy `bash setup-windows.sh` |
| 4 | Ubuntu | Chạy `npm start`, mở http://localhost:4000 |

**Yêu cầu máy:** Windows 11, hoặc Windows 10 bản 22H2 trở lên. Máy 64-bit (Intel/AMD), RAM từ 8 GB, ổ trống từ 10 GB.

---

## Bước 1: Cài WSL và Ubuntu (chỉ làm 1 lần)

1. Bấm Start, gõ `PowerShell`, chuột phải chọn **Run as administrator**.
2. Dán lệnh sau rồi Enter:

   ```powershell
   wsl --install -d Ubuntu-24.04
   ```

3. **Khởi động lại máy** khi được yêu cầu.
4. Sau khi khởi động lại, cửa sổ Ubuntu tự mở (nếu không, bấm Start và gõ `Ubuntu`). Nó sẽ hỏi:
   - `username`: đặt tên, viết thường, không dấu, ví dụ `tcv`.
   - `password`: đặt mật khẩu. **Lúc gõ không hiện ký tự, đó là bình thường.** Hãy nhớ mật khẩu này,
     script sẽ hỏi lại nó (đây là mật khẩu `sudo`, dùng để cài phần mềm).

> Máy đã có WSL thì kiểm tra bằng lệnh `wsl -l -v` trong PowerShell. Cột VERSION phải là **2**.
> Nếu là 1 thì chạy `wsl --set-version Ubuntu-24.04 2`.

## Bước 2: Chép dự án vào Ubuntu

**Không chạy dự án trên ổ C:/D:** (đường dẫn `/mnt/c/...`). Ở đó rất chậm và browser profile dễ hỏng.
Script cũng sẽ dừng lại nếu thấy dự án nằm ở đó.

**Cách A: chép từ thư mục Windows.** Giả sử bạn để dự án ở `C:\Users\Ten\Desktop\monitor-project`.
Trong cửa sổ Ubuntu, chạy:

```bash
cp -r /mnt/c/Users/Ten/Desktop/monitor-project ~/monitor-project
cd ~/monitor-project
rm -rf node_modules web/dist     # bỏ thư viện cũ, script sẽ cài lại cho đúng máy này
```

**Cách B: dùng git.**

```bash
git clone <link-repo> ~/monitor-project
cd ~/monitor-project
```

> Muốn xem file trong Ubuntu từ Windows Explorer: gõ `\\wsl$\Ubuntu-24.04\home\` vào thanh địa chỉ.

## Bước 3: Chạy script cài đặt

Trong cửa sổ Ubuntu, ở thư mục dự án:

```bash
bash setup-windows.sh
```

Script tự kiểm tra từng thứ. **Thứ nào đã có thì bỏ qua, thiếu thì cài:**

| Kiểm tra / cài | Để làm gì |
|---|---|
| Đang chạy trong WSL, không chạy bằng root, dự án không nằm trên ổ Windows | Tránh lỗi quyền và chạy chậm |
| Quyền `sudo` (hỏi mật khẩu **một lần**) | Cài phần mềm hệ thống |
| systemd trong WSL | Để Docker tự bật mỗi khi mở Ubuntu |
| Node.js 24 | Chạy backend |
| Docker + Docker Compose | Chạy MongoDB |
| Google Chrome | Trình duyệt, kèm các thư viện mà Fingerprint-Chromium cần |
| Fingerprint-Chromium | Trình duyệt chống nhận diện, mặc định cho browser mới |
| Quy tắc AppArmor | Ubuntu mới chặn sandbox của Chromium, cần mở ra |
| File `.env` | Tạo khóa mã hóa mật khẩu. **Đã có thì giữ nguyên** |
| `npm ci` | Thư viện của dự án |
| MongoDB | Bật bằng Docker ở 127.0.0.1:27017 |
| Build giao diện | Tạo `web/dist` |

### Khi script dừng giữa chừng

Script **chạy lại bao nhiêu lần cũng được**. Đọc dòng thông báo đỏ, làm theo, rồi chạy lại `bash setup-windows.sh`.

Lần chạy đầu gần như chắc chắn dừng một lần ở bước **systemd**. Khi đó:

1. Mở **PowerShell** (không cần quyền admin), chạy `wsl --shutdown`.
2. Mở lại Ubuntu, chạy:

   ```bash
   cd ~/monitor-project && bash setup-windows.sh
   ```

Nếu script báo *"Đã thêm vào nhóm docker"*, hãy đóng rồi mở lại cửa sổ Ubuntu một lần.

### Về quyền

- **Không** chạy `sudo bash setup-windows.sh`, script sẽ từ chối. Cứ chạy bằng tài khoản thường, chỗ nào cần quyền
  thì script tự gọi `sudo` và hỏi mật khẩu đúng một lần.
- Những việc dùng `sudo`: cài gói bằng `apt`, bật Docker, thêm bạn vào nhóm `docker`, ghi `/etc/wsl.conf`
  và quy tắc AppArmor. Ngoài ra không động vào gì khác của hệ thống.
- Windows chỉ cần quyền **Administrator** ở bước 1 (cài WSL).

## Bước 4: Chạy dự án

Mỗi lần muốn dùng, mở Ubuntu rồi chạy:

```bash
cd ~/monitor-project
npm start
```

Mở **http://localhost:4000** bằng Chrome/Edge trên Windows. Muốn tắt, bấm `Ctrl + C` trong cửa sổ Ubuntu.

- Phải để cửa sổ Ubuntu đó mở trong lúc dùng.
- Browser profile mở ra sẽ hiện thành **cửa sổ riêng trên màn hình Windows** (nhờ WSLg), có biểu tượng chim cánh cụt
  ở taskbar. Nút **Xem màn hình** trên web không cần dùng.
- Cài xong rồi chạy luôn: `bash setup-windows.sh --start`.

---

## Cho phép WSL dùng nhiều RAM hơn

Mặc định WSL chỉ được dùng một nửa RAM của máy. Mỗi browser tốn 300-500 MB. Nếu muốn mở nhiều:

1. Trên Windows, tạo file `C:\Users\<tên bạn>\.wslconfig` với nội dung:

   ```ini
   [wsl2]
   memory=12GB
   processors=6
   ```

2. Chạy `wsl --shutdown` trong PowerShell, rồi mở lại Ubuntu.
3. Tăng `MAX_OPEN` trong file `.env` cho phù hợp (mặc định 8).

## Chuyển dữ liệu từ máy cũ sang (nếu cần)

Nếu chỉ cài mới thì bỏ qua mục này. Muốn mang tài khoản và phiên đăng nhập sang máy mới, cần **đủ cả 3 thứ**:

1. **File `.env`**: chép đè trước khi chạy script. Thiếu `SECRET_KEY` cũ thì không giải mã được mật khẩu đã lưu.
2. **Thư mục `data/profiles`**: cookie và phiên đăng nhập.
3. **MongoDB**:

   ```bash
   # Máy cũ, trong thư mục dự án:
   docker compose exec -T mongo mongodump --archive --gzip > mongo-backup.gz
   # Máy mới, sau khi chạy setup-windows.sh xong:
   docker compose exec -T mongo mongorestore --archive --gzip --drop < mongo-backup.gz
   ```

Những file này chứa mật khẩu và cookie. Chép bằng USB hoặc mạng nội bộ, đừng gửi qua chat hay email.

## Lỗi thường gặp

| Lỗi | Cách xử lý |
|---|---|
| `$'\r': command not found` hoặc `bad interpreter` | File bị đổi sang kiểu xuống dòng của Windows. Chạy `sed -i 's/\r$//' setup-windows.sh scripts/*.sh` rồi chạy lại |
| `wsl --install` báo lỗi ảo hóa | Bật **Virtualization** (Intel VT-x / AMD-V) trong BIOS |
| Quên mật khẩu Ubuntu | PowerShell: `wsl -u root passwd <username>` |
| Browser không hiện cửa sổ | Chạy `wsl --update` trong PowerShell rồi `wsl --shutdown`. Windows 10 cũ không có WSLg: script sẽ bật màn hình ảo, xem tại http://localhost:6080 |
| `port is already allocated` (27017) | Máy đã có MongoDB khác. Tắt nó, hoặc đổi cổng trong `docker-compose.yml` và `MONGO_URL` trong `.env` |
| Mở http://localhost:4000 không được | Kiểm tra cửa sổ Ubuntu còn chạy `npm start` không. Vẫn lỗi thì `wsl --shutdown` rồi chạy lại |
| Đã cài Docker Desktop | Không sao. Bật *Settings → Resources → WSL integration → Ubuntu-24.04*, script sẽ dùng luôn Docker Desktop |

Các mục khác (proxy, script, chiến dịch, lịch chạy...) xem trong `README.md`.
