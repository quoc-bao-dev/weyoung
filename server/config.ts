import os from 'node:os';
import path from 'node:path';

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} phải là số nguyên dương, đang là "${raw}"`);
  return value;
}

const root = path.resolve(import.meta.dirname, '..');

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: int('PORT', 4000),
  // Tên máy được phép gọi API ngoài localhost, cách nhau bằng dấu phẩy.
  allowedHosts: ['localhost', '127.0.0.1', ...(process.env.ALLOWED_HOSTS ?? '').split(',').filter(Boolean)],
  mongoUrl: process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/browser_manager',
  secretKey: process.env.SECRET_KEY ?? '',
  profilesDir: path.resolve(root, process.env.PROFILES_DIR || 'data/profiles'),
  webDir: path.join(root, 'web/dist'),
  chromePath: process.env.CHROME_PATH || 'google-chrome',
  fingerprintChromiumPath:
    process.env.FINGERPRINT_CHROMIUM_PATH ||
    path.join(os.homedir(), '.local/share/fingerprint-chromium/current/chrome'),
  // Trình duyệt cho browser mới tạo: fingerprint hoặc chrome.
  defaultEngine: process.env.DEFAULT_ENGINE === 'chrome' ? ('chrome' as const) : ('fingerprint' as const),
  // Trang trả về đúng địa chỉ IP dạng chữ, dùng khi bấm Kiểm tra proxy.
  // Tra múi giờ của IP proxy. Tắt bằng GEO_LOOKUP_URL=off.
  geoLookupUrl: process.env.GEO_LOOKUP_URL || 'https://ipwho.is/',
  // Dán key trần thì ghép vào link này.
  rotateApiUrl: process.env.ROTATE_API_URL || 'http://api.proxyfb.com/api/changeProxy.php?key=',
  ipCheckUrl: process.env.IP_CHECK_URL || 'https://api.ipify.org',
  // Số tài khoản đăng nhập cùng lúc khi bấm Đăng nhập hàng loạt.
  loginConcurrency: Math.max(1, Number(process.env.LOGIN_CONCURRENCY) || 2),
  maxOpen: int('MAX_OPEN', 8),
  // Đăng nhập gặp captcha: để browser mở, chờ người giải trên Xem màn hình bấy nhiêu phút rồi chạy tiếp.
  captchaWaitMinutes: int('CAPTCHA_WAIT_MINUTES', 5),
  screenPort: int('SCREEN_PORT', 6080),
  vncPassword: process.env.VNC_PASSWORD ?? '',
};
