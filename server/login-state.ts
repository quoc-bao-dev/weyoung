// Đọc cookie trong thư mục profile để biết đã đăng nhập chưa, không cần mở browser.
// Chỉ đọc tên và hạn của cookie, không giải mã giá trị.
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';
import { sessionCookies, type Service } from './services.ts';

// Chromium tính thời gian bằng micro giây từ năm 1601.
const EPOCH_1601_MS = Date.UTC(1601, 0, 1);
export const chromeTimeToMs = (value: number | bigint) => EPOCH_1601_MS + Number(value) / 1000;

export function hasSession(
  rows: { host_key: string; name: string; expires_utc: number | bigint }[],
  service: Service,
  now = Date.now(),
): boolean {
  const { domain, names } = sessionCookies[service];
  return rows.some(
    (row) =>
      (row.host_key === domain || row.host_key.endsWith(`.${domain}`)) &&
      names.includes(row.name) &&
      (Number(row.expires_utc) === 0 || chromeTimeToMs(row.expires_utc) > now),
  );
}

// undefined: chưa có file cookie, tức browser chưa từng mở.
export async function readSession(dir: string, service: Service): Promise<boolean | undefined> {
  const base = path.join(config.profilesDir, dir, 'Default');
  const file = [path.join(base, 'Network', 'Cookies'), path.join(base, 'Cookies')].find((f) => existsSync(f));
  if (!file) return undefined;
  // Đọc bản sao: browser đang mở thì khóa file gốc.
  const temp = await mkdtemp(path.join(os.tmpdir(), 'bm-cookies-'));
  try {
    const copy = path.join(temp, 'Cookies');
    await copyFile(file, copy);
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      const { domain } = sessionCookies[service];
      const query = db.prepare('SELECT host_key, name, expires_utc FROM cookies WHERE host_key LIKE ?');
      query.setReadBigInts(true); // thời gian của Chromium vượt quá số nguyên an toàn của JavaScript
      const rows = query.all(`%${domain}`) as {
        host_key: string;
        name: string;
        expires_utc: number | bigint;
      }[];
      return hasSession(rows, service);
    } finally {
      db.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
