// Tạo file .env với khóa ngẫu nhiên. Không ghi đè file đã có: mất SECRET_KEY là mất mật khẩu đã lưu.
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const envFile = path.resolve(import.meta.dirname, '../.env');

if (existsSync(envFile)) {
  console.log('.env đã có, giữ nguyên.');
} else {
  writeFileSync(
    envFile,
    `# Khóa mã hóa mật khẩu tài khoản trong MongoDB. Mất khóa này thì không đọc lại được mật khẩu đã lưu.
SECRET_KEY=${randomBytes(32).toString('hex')}

# Mật khẩu vào màn hình ảo (VNC chỉ dùng 8 ký tự đầu).
VNC_PASSWORD=${randomBytes(4).toString('hex')}
SCREEN_PORT=6080
SCREEN_USER=${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}

PORT=4000
MONGO_URL=mongodb://127.0.0.1:27017/browser_manager

# Số browser được mở cùng lúc. Mỗi Chrome tốn khoảng 300-500 MB RAM.
MAX_OPEN=8

# Bỏ dấu # nếu Chrome nằm chỗ khác hoặc muốn lưu profile ở ổ khác.
# IP_CHECK_URL=https://api.ipify.org
# CHROME_PATH=/usr/bin/google-chrome
# PROFILES_DIR=/duong/dan/profiles
`,
    { mode: 0o600 },
  );
  console.log('Đã tạo .env');
}
