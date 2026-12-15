# Chạy dự án trên Linux

Cách này chạy backend và browser thẳng trên máy, chỉ MongoDB (và màn hình ảo nếu cần) chạy bằng Docker.
Dùng cho máy Ubuntu/Debian có desktop, hoặc máy chủ Linux truy cập qua SSH.

> Muốn chạy hết bằng Docker thì xem `HUONG-DAN-DOCKER.md`. Máy Windows thì xem `HUONG-DAN-WINDOWS.md`.

**Yêu cầu:** Ubuntu 22.04 trở lên (hoặc Debian 12), máy 64-bit, RAM từ 8 GB. Mỗi browser tốn khoảng 300-500 MB.

| Bước | Làm gì |
|---|---|
| 1 | Cài Node 24, Docker, Google Chrome |
| 2 | Cài Fingerprint-Chromium |
| 3 | Cài thư viện, tạo `.env`, bật MongoDB |
| 4 | Chạy `npm start`, mở http://localhost:4000 |

---

## Bước 1: Cài phần mềm hệ thống (chỉ làm 1 lần)

Kiểm tra máy đã có gì:

```bash
node -v                 # cần v24.5 trở lên
docker compose version
google-chrome --version
```

Thiếu thứ nào thì cài thứ đó.

**Gói cơ bản và font tiếng Việt:**

```bash
sudo apt-get update
sudo apt-get install -y curl ca-certificates gnupg xz-utils python3 fonts-noto-core fonts-noto-color-emoji
```

**Node.js 24:**

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
```

> Đang dùng nvm thì chạy `nvm install 24 && nvm alias default 24` thay cho hai lệnh trên.

**Docker** (chỉ để chạy MongoDB và màn hình ảo):

```bash
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

Sau lệnh `usermod`, đăng xuất rồi đăng nhập lại (hoặc mở lại SSH) để chạy `docker` không cần `sudo`.

> Gói `docker-compose-v2` không có trên Debian 12. Khi đó cài `docker-compose-plugin` theo hướng dẫn của Docker.

**Google Chrome.** Gói này còn cài kèm các thư viện mà Fingerprint-Chromium cần:

```bash
curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
sudo apt-get install -y /tmp/chrome.deb
rm /tmp/chrome.deb
```

## Bước 2: Cài Fingerprint-Chromium

Browser mới tạo mặc định dùng trình duyệt này. Trong thư mục dự án:

```bash
bash scripts/install-fingerprint-chromium.sh
sudo bash scripts/allow-fingerprint-chromium.sh
```

Lệnh thứ hai thêm quy tắc AppArmor. Ubuntu 23.10 trở lên chặn sandbox của Chromium nếu thiếu bước này.

> Không muốn dùng Fingerprint-Chromium thì bỏ qua bước này và đặt `DEFAULT_ENGINE=chrome` trong `.env`.

## Bước 3: Cài dự án

```bash
cd ~/monitor-project
npm install
npm run setup     # tạo .env với khóa ngẫu nhiên. Đã có .env thì giữ nguyên
```

Bật MongoDB. Chọn **một** trong hai lệnh tùy máy có desktop hay không:

```bash
# Máy có desktop: browser hiện thẳng trên màn hình, chỉ cần MongoDB
docker compose up -d --wait mongo

# Máy chủ không có desktop (chạy qua SSH): bật thêm màn hình ảo :99
npm run infra
```

Hai container này tự bật lại khi khởi động máy, không cần chạy lại.

## Bước 4: Chạy dự án

```bash
cd ~/monitor-project
npm start
```

Lệnh này build giao diện rồi chạy backend. Mở **http://localhost:4000**. Tắt bằng `Ctrl + C`.

- **Máy có desktop:** browser profile hiện thành cửa sổ trên màn hình. Nút **Xem màn hình** không cần dùng.
- **Máy chủ không có desktop:** browser vẽ vào màn hình ảo. Bấm **Xem màn hình** trên web, hoặc mở
  http://localhost:6080. Mật khẩu là `VNC_PASSWORD` trong `.env`.

Khi sửa code, chạy chế độ phát triển ở hai terminal:

```bash
npm run dev:server   # backend, tự chạy lại khi sửa server/
npm run dev:web      # giao diện Vite, tự tải lại khi sửa web/
```

### Xem từ máy khác qua SSH

Hệ thống chỉ mở cổng trên chính máy chủ (127.0.0.1). Từ máy của bạn:

```bash
ssh -L 4000:localhost:4000 -L 6080:localhost:6080 user@may-chu
```

rồi mở http://localhost:4000 trên máy của bạn.

### Chạy nền, tự bật khi khởi động máy (tùy chọn)

`npm start` dừng khi đóng terminal hoặc SSH. Muốn chạy nền, tạo dịch vụ systemd cho người dùng:

```bash
npm run build
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/browser-manager.service <<EOF
[Unit]
Description=Browser manager

[Service]
WorkingDirectory=$HOME/monitor-project
ExecStart=$(command -v node) --env-file=.env server/index.ts
KillSignal=SIGINT
TimeoutStopSec=30
Restart=on-failure

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now browser-manager
sudo loginctl enable-linger $USER    # chạy tiếp cả khi đã đăng xuất
```

- Xem log: `journalctl --user -u browser-manager -f`
- Sau khi sửa code hoặc `git pull`: `npm run build && systemctl --user restart browser-manager`
- Máy có desktop thì thêm dòng `Environment=DISPLAY=:0` vào mục `[Service]`, nếu không browser sẽ dùng màn hình ảo.

---

## Cấu hình trong `.env`

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `SECRET_KEY` | tạo ngẫu nhiên | Khóa mã hóa mật khẩu. **Mất là không đọc lại được mật khẩu đã lưu** |
| `PORT` | `4000` | Cổng giao diện web |
| `MONGO_URL` | `mongodb://127.0.0.1:27017/browser_manager` | Địa chỉ MongoDB |
| `MAX_OPEN` | `8` | Số browser mở cùng lúc |
| `LOGIN_CONCURRENCY` | `2` | Số tài khoản đăng nhập cùng lúc |
| `DEFAULT_ENGINE` | Fingerprint-Chromium | Đặt `chrome` để browser mới dùng Google Chrome |
| `CHROME_PATH` | `google-chrome` | Chrome nằm chỗ khác thì sửa ở đây |
| `PROFILES_DIR` | `data/profiles` | Muốn lưu profile ở ổ khác |
| `VNC_PASSWORD`, `SCREEN_PORT` | ngẫu nhiên, `6080` | Màn hình ảo |

Sửa `.env` xong thì tắt rồi chạy lại `npm start`.

## Sao lưu

Muốn chuyển sang máy khác cần **đủ cả 3 thứ**: file `.env`, thư mục `data/profiles`, và MongoDB:

```bash
# Máy cũ:
docker compose exec -T mongo mongodump --archive --gzip > mongo-backup.gz
# Máy mới, sau khi bật MongoDB:
docker compose exec -T mongo mongorestore --archive --gzip --drop < mongo-backup.gz
```

Những file này chứa mật khẩu và cookie. Đừng gửi qua chat hay email.

## Lỗi thường gặp

| Lỗi | Cách xử lý |
|---|---|
| `permission denied ... docker.sock` | Chưa đăng nhập lại sau `usermod -aG docker`. Đăng xuất rồi vào lại |
| Fingerprint-Chromium không mở, log có `No usable sandbox` | Chạy `sudo bash scripts/allow-fingerprint-chromium.sh` |
| Browser không hiện cửa sổ trên máy chủ | Chưa bật màn hình ảo. Chạy `npm run infra`, rồi xem ở http://localhost:6080 |
| `port is already allocated` (27017) | Máy đã có MongoDB khác. Tắt nó, hoặc đổi `MONGO_PORT` và `MONGO_URL` trong `.env` |
| `EADDRINUSE :4000` | Đang có `npm start` khác chạy, hoặc dịch vụ systemd đang chạy. Tắt cái kia, hoặc đổi `PORT` |
| Tab bị sập khi mở nhiều browser | Thiếu RAM. Giảm `MAX_OPEN` |

Các mục khác (proxy, script, đăng nhập, nhật ký...) xem trong `README.md`.
