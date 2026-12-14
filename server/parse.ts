import { ObjectId } from 'mongodb';
import { HttpError } from './http-error.ts';

export interface AccountLine {
  username: string;
  password?: string;
  note?: string;
}

// Mỗi dòng: tài khoản | mật khẩu | ghi chú. Dán từ Excel (ngăn bằng tab) cũng được.
export function parseAccounts(text: string): {
  accounts: AccountLine[];
  invalidLines: number[];
} {
  const byUsername = new Map<string, AccountLine>();
  const invalidLines: number[] = [];

  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const [username = '', password = '', ...rest] = line.split(line.includes('\t') ? '\t' : '|').map((s) => s.trim());
    if (!username || username.length > 200) {
      invalidLines.push(index + 1);
      return;
    }
    const note = rest.join(' ').trim();
    byUsername.set(username, {
      username,
      ...(password && { password }),
      ...(note && { note }),
    });
  });

  return { accounts: [...byUsername.values()], invalidLines };
}

export function parseStartUrl(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new HttpError(400, 'Địa chỉ trang không hợp lệ');
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = URL.parse(withScheme);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new HttpError(400, `Địa chỉ trang không hợp lệ: ${trimmed}`);
  }
  return url.href;
}

export function parseIds(value: unknown, kind = 'tài khoản'): ObjectId[] {
  if (!Array.isArray(value) || value.length === 0) throw new HttpError(400, `Chưa chọn ${kind} nào`);
  return value.map((id) => {
    if (typeof id !== 'string' || !/^[0-9a-f]{24}$/i.test(id)) throw new HttpError(400, `Mã ${kind} không hợp lệ`);
    return new ObjectId(id);
  });
}
