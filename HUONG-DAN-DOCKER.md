# Chạy dự án bằng Docker (Windows, macOS Intel, Linux)

Cách dễ nhất để chạy trên máy mới: không cần cài Node, Chrome hay Ubuntu. Chỉ cần **Docker** và một lệnh.

Mọi thứ nằm trong 2 container:

| Container | Có gì |
|---|---|
| `mongo` | MongoDB lưu tài khoản, nhật ký, chiến dịch |
| `app` | Backend + giao diện web + Fingerprint-Chromium + Google Chrome + màn hình ảo |

Browser chạy bên trong container. Xem và thao tác với chúng qua **http://localhost:6080** (nút **Xem màn hình** trên web).

---

## 1. Cài Docker Desktop (chỉ làm 1 lần)

1. Tải tại https://www.docker.com/products/docker-desktop/ và cài, giữ mặc định (**Use WSL 2**).
2. Khởi động lại máy nếu được hỏi.
3. Mở **Docker Desktop**, chờ góc dưới bên trái báo **Engine running** (màu xanh).

> Docker Desktop cần bật ảo hóa (**Virtualization**) trong BIOS. Nếu báo lỗi WSL, mở PowerShell bằng quyền
> Administrator, chạy `wsl --install`, rồi khởi động lại máy.

Kiểm tra trong PowerShell:

```powershell
docker version
docker compose version
```

## 2. Tải dự án

```powershell
git clone git@github.com:quoc-bao-dev/weyoung.git
cd weyoung
```

> Chưa cấu hình SSH thì dùng `git clone https://github.com/quoc-bao-dev/weyoung.git`. Không có git thì tải ZIP
> trên GitHub (**Code → Download ZIP**) rồi giải nén.

## 3. Chạy

Trong thư mục dự án:

```powershell
docker compose up -d
```

- **Lần đầu mất 5–15 phút** để build image (tải Chrome, Fingerprint-Chromium, khoảng 3 GB).
- Những lần sau chỉ mất vài giây.
- Docker Desktop tự bật lại hệ thống mỗi khi mở máy, nếu trong Docker Desktop bật *Start Docker Desktop when you sign in*.

Mở bằng Chrome hoặc Edge trên máy:

- **http://localhost:4000**: giao diện quản lý.
- **http://localhost:6080**: màn hình nơi các browser hiện lên. Mật khẩu tự điền khi bấm **Xem màn hình** trên web.

## Các lệnh hay dùng

Chạy trong thư mục dự án:

| Việc | Lệnh |
|---|---|
| Bật | `docker compose up -d` |
| Tắt (đóng browser an toàn, giữ cookie) | `docker compose stop` |
| Xem trạng thái | `docker compose ps` |
| Xem log | `docker compose logs -f app` |
| Cập nhật code mới | `git pull` rồi `docker compose up -d --build` |
| Khởi động lại | `docker compose restart app` |

> **Không dùng `docker compose down -v`**. Chữ `-v` xóa luôn toàn bộ tài khoản, cookie và khóa mã hóa.
> `docker compose down` (không có `-v`) thì vẫn giữ dữ liệu.

## Dữ liệu nằm ở đâu

Dữ liệu nằm trong 2 volume của Docker, còn nguyên khi tắt, khởi động lại hay build lại image:

| Volume | Chứa |
|---|---|
| `browser-manager_mongo-data` | MongoDB |
| `browser-manager_app-data` | Profile browser (`profiles/`) và file `.env` có `SECRET_KEY` |

Lần chạy đầu, container tự tạo `.env` với khóa ngẫu nhiên. **Mất file này là không đọc lại được mật khẩu đã lưu.**

### Sao lưu

```powershell
mkdir backup
docker compose exec mongo mongodump --quiet --archive=/tmp/mongo.gz --gzip
docker compose cp mongo:/tmp/mongo.gz backup/mongo.gz
docker compose cp app:/app/data/.env backup/.env
docker compose stop app
docker compose cp app:/app/data/profiles backup/profiles
docker compose start app
```

Thư mục `backup` chứa mật khẩu và cookie. Cất ở chỗ an toàn, đừng gửi qua chat hay email.

### Chuyển dữ liệu sang máy mới, hoặc từ bản chạy bằng `npm start` sang Docker

Từ bản `npm start` (Linux/WSL), tạo thư mục `backup` trong thư mục dự án cũ:

```bash
mkdir -p backup && cp .env backup/.env && cp -r data/profiles backup/profiles
docker compose exec -T mongo mongodump --quiet --archive=/tmp/mongo.gz --gzip
docker compose cp mongo:/tmp/mongo.gz backup/mongo.gz
```

Chép thư mục `backup` vào thư mục dự án, rồi chạy:

```powershell
docker compose up -d
docker compose stop app
docker compose cp backup/.env app:/app/data/.env
docker compose cp backup/profiles app:/app/data/
docker compose run --rm --no-deps -u root --entrypoint chown app -R node:node /app/data
docker compose cp backup/mongo.gz mongo:/tmp/mongo.gz
docker compose exec mongo mongorestore --quiet --archive=/tmp/mongo.gz --gzip --drop
docker compose start app
```

## Tùy chỉnh

- **Đổi cổng** khi 4000, 6080 hay 27017 đã bị phần mềm khác dùng. Tạo file `.env` cạnh `docker-compose.yml`:

  ```ini
  APP_PORT=4001
  SCREEN_PORT=6081
  MONGO_PORT=27018
  ```

  Sau đó chạy `docker compose up -d`.
- **Số browser mở cùng lúc, proxy xoay, thời gian chờ captcha...** Sửa trong `.env` bên trong container:

  ```powershell
  docker compose cp app:/app/data/.env app.env
  # Sửa app.env bằng Notepad, ví dụ MAX_OPEN=15
  docker compose cp app.env app:/app/data/.env
  docker compose restart app
  ```

  Không sửa `SECRET_KEY`. Xem các biến khác trong `README.md`.
- **RAM:** mỗi browser cần 300–500 MB. Docker Desktop trên Windows dùng RAM của WSL, mặc định là một nửa RAM máy.
  Muốn tăng thì làm theo mục *Cho phép WSL dùng nhiều RAM hơn* trong `HUONG-DAN-WINDOWS.md`.

## Về bảo mật

- Cổng 4000, 6080, 27017 chỉ mở trên chính máy đó (`127.0.0.1`), máy khác trong mạng không vào được.
  Giao diện không có đăng nhập, **đừng mở các cổng này ra ngoài**.
- Container `app` chạy bằng user thường (`node`), không có quyền root.
- `docker-compose.yml` có dòng `seccomp=unconfined`. Sandbox của Chromium cần tạo *user namespace*, và bộ lọc mặc định
  của Docker chặn việc này. Dòng này chỉ tắt bộ lọc đó. AppArmor của Docker và sandbox riêng của Chromium vẫn bật,
  hệ thống không dùng `--no-sandbox`.

## Lỗi thường gặp

| Lỗi | Cách xử lý |
|---|---|
| `Cannot connect to the Docker daemon` / `open //./pipe/docker_engine` | Docker Desktop chưa chạy. Mở nó lên, chờ **Engine running** |
| `port is already allocated` | Cổng đã bị phần mềm khác dùng. Đổi cổng như mục **Tùy chỉnh** |
| Build lỗi khi tải Chrome hoặc Fingerprint-Chromium | Mạng chập chờn, hoặc GitHub giới hạn lượt tải. Chờ vài phút rồi chạy lại `docker compose up -d --build` |
| `exec /app/docker/entrypoint.sh: no such file` hoặc `$'\r'` trong log | Git trên Windows đã đổi kiểu xuống dòng. Chạy `git config --global core.autocrlf input`, xóa thư mục, clone lại |
| Mở browser báo *chặn sandbox* | Thiếu dòng `seccomp=unconfined` trong `docker-compose.yml`. Lấy lại file gốc từ git |
| Tab browser hay bị sập | Máy thiếu RAM. Giảm `MAX_OPEN` hoặc tăng RAM cho WSL |
| http://localhost:4000 không vào được | Xem `docker compose ps`: `app` phải là *healthy*. Xem lỗi bằng `docker compose logs app` |
