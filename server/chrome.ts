// Bật, tắt và theo dõi Chrome. Mỗi profile là một --user-data-dir riêng nên cookie, đăng nhập tách hẳn nhau.
//
// Trạng thái "đang mở" đọc từ SingletonLock do chính Chrome tạo (symlink tới "tênmáy-pid"), không lưu trong DB.
// Nhờ vậy người dùng tự đóng cửa sổ hay backend khởi động lại thì trạng thái vẫn đúng.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from './config.ts';
import { explainLaunchFailure } from './engines.ts';

export type BrowserState = 'closed' | 'opening' | 'open';

const OPEN_TIMEOUT_MS = 20_000;
const CLOSE_TIMEOUT_MS = 10_000;
const opening = new Set<string>();

function profilePath(dir: string): string {
  if (!/^[0-9a-f]{24}$/.test(dir)) throw new Error(`Tên thư mục profile không hợp lệ: ${dir}`);
  return path.join(config.profilesDir, dir);
}

export function runningPid(dir: string): number | null {
  const fullPath = profilePath(dir);
  try {
    const owner = readlinkSync(path.join(fullPath, 'SingletonLock'));
    const pid = Number(owner.slice(owner.lastIndexOf('-') + 1));
    // Chrome crash để lại lock cũ, và pid đó có thể đã thuộc về chương trình khác.
    const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return args.includes(`--user-data-dir=${fullPath}`) ? pid : null;
  } catch {
    return null;
  }
}

export function browserState(dir: string): BrowserState {
  if (opening.has(dir)) return 'opening';
  return runningPid(dir) ? 'open' : 'closed';
}

export function countOpen(): number {
  return readdirSync(config.profilesDir)
    .filter((name) => /^[0-9a-f]{24}$/.test(name))
    .filter((name) => browserState(name) !== 'closed').length;
}

export function createProfileDir(dir: string): void {
  mkdirSync(profilePath(dir), { recursive: true, mode: 0o700 });
}

export async function removeProfileDir(dir: string): Promise<void> {
  await rm(profilePath(dir), { recursive: true, force: true, maxRetries: 3 });
}

interface OpenOptions {
  bin: string;
  args: string[]; // tham số riêng của từng loại trình duyệt
  label: string;
  url?: string;
  proxyPort?: number; // cổng trung chuyển trên 127.0.0.1
  env: Record<string, string>;
}

// Bật "Tiếp tục từ chỗ đã dừng": đóng rồi mở lại vẫn còn các tab đang làm dở và cookie phiên
// (cookie không có hạn, Google dùng trong lúc đăng nhập và xác minh). Mặc định Chrome xóa chúng khi thoát,
// nên tài khoản cần làm tay mở lại chỉ còn tab trắng và phải làm lại từ đầu.
// Chỉ sửa khi browser đang đóng, Chrome đọc tệp này lúc bật.
export function keepSessionOnExit(fullPath: string): void {
  const file = path.join(fullPath, 'Default', 'Preferences');
  let prefs: { session?: { restore_on_startup?: number } } = {};
  try {
    prefs = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    // Chưa có tệp (profile mới) thì tạo; tệp hỏng thì để Chrome tự xử lý.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return;
  }
  if (prefs.session?.restore_on_startup === 1) return;
  prefs.session = { ...prefs.session, restore_on_startup: 1 };
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(prefs), { mode: 0o600 });
}

export async function openBrowser(dir: string, options: OpenOptions) {
  opening.add(dir);
  try {
    createProfileDir(dir);
    const fullPath = profilePath(dir);
    keepSessionOnExit(fullPath);
    const logFile = path.join(fullPath, 'launch.log');
    const log = openSync(logFile, 'w', 0o600);
    const child = spawn(
      options.bin,
      [
        ...options.args,
        `--user-data-dir=${fullPath}`,
        `--window-name=${options.label}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-mode',
        // Khóa cookie cố định: đổi giữa desktop và màn hình ảo vẫn giữ đăng nhập.
        '--password-store=basic',
        ...(options.proxyPort
          ? [
              `--proxy-server=http://127.0.0.1:${options.proxyPort}`,
              // Cuộc gọi WebRTC mặc định đi thẳng qua UDP, không qua proxy.
              '--webrtc-ip-handling-policy=disable_non_proxied_udp',
            ]
          : []),
        ...(options.url ? [options.url] : []),
      ],
      // detached: tắt backend thì browser vẫn chạy tiếp.
      {
        detached: true,
        stdio: ['ignore', log, log],
        env: { ...process.env, ...options.env },
      },
    );
    closeSync(log);

    let failure: string | undefined;
    child.once('error', (error) => (failure = `Không chạy được ${options.bin}: ${error.message}`));
    child.once(
      'exit',
      (code) =>
        (failure ??= explainLaunchFailure(logFile) ?? `Trình duyệt tắt ngay khi bật (mã ${code}), xem ${logFile}`),
    );
    child.unref();

    const deadline = Date.now() + OPEN_TIMEOUT_MS;
    while (!failure && !runningPid(dir)) {
      if (Date.now() > deadline) {
        child.kill('SIGTERM');
        throw new Error(`Trình duyệt không lên sau ${OPEN_TIMEOUT_MS / 1000} giây, xem ${logFile}`);
      }
      await sleep(100);
    }
    // Có lock rồi vẫn có thể chết ngay sau đó, ví dụ không vẽ được lên màn hình.
    await sleep(500);
    if (failure) throw new Error(failure);
  } finally {
    opening.delete(dir);
  }
}

// Phải là SIGINT: Chrome ghi cookie xuống đĩa rồi mới thoát. Với SIGTERM, Chrome 156 thoát ngay
// và mất cookie của khoảng 30 giây cuối, tức là vừa đăng nhập xong mà đóng thì mất phiên.
export async function closeBrowser(dir: string): Promise<boolean> {
  const pid = runningPid(dir);
  if (!pid) return true;
  process.kill(pid, 'SIGINT');
  const deadline = Date.now() + CLOSE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!runningPid(dir)) return true;
    await sleep(100);
  }
  return false;
}
