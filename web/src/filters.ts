// Bộ lọc danh sách tài khoản. Tách riêng khỏi giao diện để dễ đọc và dễ thử.
import type { Account, ActivityStatus, Service } from './api.ts';

export interface Filters {
  service: 'all' | Service | 'none';
  search: string;
  login: 'all' | 'logged_in' | 'not' | 'needs_verification' | 'failed';
  browser: 'all' | 'open' | 'closed' | 'none';
  manual: 'all' | 'yes' | 'no'; // đánh dấu cần làm tay
  script: string; // "any": mọi script, "login": đăng nhập, còn lại là id script
  done: 'any' | 'older' | 'within' | 'never' | 'ready';
  hours: number;
  last: 'any' | 'ok' | 'failed';
  sort: 'default' | 'fewest' | 'fewestOk' | 'most' | 'oldest' | 'newest';
}

// Giá trị hợp lệ của từng trường, để đọc bộ lọc nhanh đã lưu (có thể từ bản cũ hơn).
const choices: { [K in keyof Filters]?: readonly Filters[K][] } = {
  service: ['all', 'google', 'facebook', 'none'],
  login: ['all', 'logged_in', 'not', 'needs_verification', 'failed'],
  browser: ['all', 'open', 'closed', 'none'],
  manual: ['all', 'yes', 'no'],
  done: ['any', 'older', 'within', 'never', 'ready'],
  last: ['any', 'ok', 'failed'],
  sort: ['default', 'fewest', 'fewestOk', 'most', 'oldest', 'newest'],
};

export const defaultFilters: Filters = {
  service: 'all',
  search: '',
  login: 'all',
  browser: 'all',
  manual: 'all',
  script: 'any',
  done: 'any',
  hours: 4,
  last: 'any',
  sort: 'default',
};

export interface Stat {
  count: number;
  ok: number;
  lastAt: number | null;
  lastOkAt: number | null;
  lastStatus: ActivityStatus | null;
}

const time = (value: string | null) => (value ? new Date(value).getTime() : null);
const latest = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

// Gộp lượt chạy của tài khoản theo script đang chọn. "any" gộp mọi script, không tính đăng nhập.
export function statOf(account: Account, script: string): Stat {
  const rows = account.runs.filter((r) => (script === 'any' ? r.kind === 'script' : r.key === script));
  let stat: Stat = { count: 0, ok: 0, lastAt: null, lastOkAt: null, lastStatus: null };
  for (const row of rows) {
    const lastAt = time(row.lastAt);
    stat = {
      count: stat.count + row.count,
      ok: stat.ok + row.ok,
      lastOkAt: latest(stat.lastOkAt, time(row.lastOkAt)),
      lastAt: latest(stat.lastAt, lastAt),
      lastStatus: stat.lastAt === null || (lastAt ?? 0) > stat.lastAt ? row.lastStatus : stat.lastStatus,
    };
  }
  return stat;
}

export function matchesService(account: Account, service: Filters['service']): boolean {
  return service === 'all' || (service === 'none' ? !account.service : account.service === service);
}

function matchesLogin(account: Account, login: Filters['login']): boolean {
  const status = account.login?.status;
  if (login === 'all') return true;
  if (login === 'not') return status !== 'logged_in';
  return status === login;
}

function matchesBrowser(account: Account, browser: Filters['browser']): boolean {
  if (browser === 'all') return true;
  if (browser === 'open') return account.browser === 'open' || account.browser === 'opening';
  return account.browser === browser;
}

function matchesDone(stat: Stat, done: Filters['done'], hours: number, now: number): boolean {
  const ago = stat.lastOkAt === null ? null : now - stat.lastOkAt;
  const limit = hours * 3_600_000;
  switch (done) {
    case 'any':
      return true;
    case 'never':
      return ago === null;
    case 'older':
      return ago !== null && ago >= limit;
    case 'within':
      return ago !== null && ago < limit;
    case 'ready':
      return ago === null || ago >= limit;
  }
}

export function applyFilters(accounts: Account[], f: Filters, now: number): Account[] {
  const search = f.search.trim().toLowerCase();
  const withStat = accounts
    .map((account) => ({ account, stat: statOf(account, f.script) }))
    .filter(
      ({ account, stat }) =>
        matchesService(account, f.service) &&
        (!search || account.username.toLowerCase().includes(search) || account.note.toLowerCase().includes(search)) &&
        matchesLogin(account, f.login) &&
        matchesBrowser(account, f.browser) &&
        (f.manual === 'all' || (f.manual === 'yes') === Boolean(account.manual)) &&
        matchesDone(stat, f.done, f.hours, now) &&
        (f.last === 'any' ||
          (f.last === 'ok' ? stat.lastStatus === 'ok' : stat.lastStatus !== null && stat.lastStatus !== 'ok')),
    );
  // Hòa nhau thì tài khoản lâu chưa chạy lên trước.
  const byLast = (a: Stat, b: Stat) => (a.lastAt ?? 0) - (b.lastAt ?? 0);
  const order: Record<Filters['sort'], ((a: Stat, b: Stat) => number) | null> = {
    default: null,
    fewest: (a, b) => a.count - b.count || byLast(a, b),
    fewestOk: (a, b) => a.ok - b.ok || byLast(a, b),
    most: (a, b) => b.count - a.count || byLast(a, b),
    oldest: byLast,
    newest: (a, b) => byLast(b, a),
  };
  const compare = order[f.sort];
  if (compare) withStat.sort((a, b) => compare(a.stat, b.stat));
  return withStat.map((x) => x.account);
}

// Số bộ lọc đang bật, không tính loại tài khoản (đã có nút riêng) và cách sắp xếp.
export function activeFilterCount(f: Filters): number {
  return [
    f.search.trim() !== '',
    f.login !== 'all',
    f.browser !== 'all',
    f.manual !== 'all',
    f.done !== 'any',
    f.last !== 'any',
  ].filter(Boolean).length;
}

const relative = new Intl.RelativeTimeFormat('vi', { numeric: 'auto' });

export function ago(timeMs: number, now: number): string {
  const minutes = Math.round((now - timeMs) / 60_000);
  if (minutes < 1) return 'vừa xong';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return relative.format(-hours, 'hour');
  return relative.format(-Math.floor(hours / 24), 'day');
}

// Đọc bộ lọc đã lưu: trường lạ hay giá trị không hợp lệ thì dùng mặc định.
export function toFilters(raw: Record<string, unknown>): Filters {
  const out: Filters = { ...defaultFilters };
  for (const key of Object.keys(defaultFilters) as (keyof Filters)[]) {
    const value = raw[key];
    const allowed = choices[key] as readonly unknown[] | undefined;
    if (allowed ? allowed.includes(value) : typeof value === typeof defaultFilters[key])
      (out as unknown as Record<string, unknown>)[key] = value;
  }
  if (out.hours < 0 || !Number.isFinite(out.hours)) out.hours = defaultFilters.hours;
  return out;
}

export function sameFilters(a: Filters, b: Filters): boolean {
  return (Object.keys(defaultFilters) as (keyof Filters)[]).every((key) => a[key] === b[key]);
}

const doneText: Record<Filters['done'], (h: number) => string> = {
  any: () => '',
  older: (h) => `xong từ ${h} giờ trước`,
  ready: (h) => `xong từ ${h} giờ trước hoặc chưa xong`,
  within: (h) => `xong trong ${h} giờ qua`,
  never: () => 'chưa xong lần nào',
};
const sortText: Record<Filters['sort'], string> = {
  default: '',
  fewest: 'chạy ít lần nhất trước',
  fewestOk: 'xong ít lần nhất trước',
  most: 'chạy nhiều lần nhất trước',
  oldest: 'lâu chưa chạy nhất trước',
  newest: 'mới chạy gần đây trước',
};
const loginText: Record<Filters['login'], string> = {
  all: '',
  logged_in: 'đã đăng nhập',
  not: 'chưa đăng nhập',
  needs_verification: 'cần xác minh',
  failed: 'đăng nhập lỗi',
};
const browserText: Record<Filters['browser'], string> = {
  all: '',
  open: 'browser đang mở',
  closed: 'browser đang đóng',
  none: 'chưa tạo browser',
};

// Mô tả ngắn một bộ lọc, ví dụ "Facebook, script Nuôi: xong từ 4 giờ trước, chạy ít lần nhất trước".
export function describeFilters(f: Filters, scriptName: (key: string) => string): string {
  const scoped = [
    doneText[f.done](f.hours),
    f.last === 'ok' ? 'lần gần nhất xong' : f.last === 'failed' ? 'lần gần nhất không xong' : '',
    sortText[f.sort],
  ].filter(Boolean);
  const parts = [
    f.service === 'all' ? '' : f.service === 'none' ? 'chưa phân loại' : f.service === 'google' ? 'Google' : 'Facebook',
    f.search.trim() ? `tìm "${f.search.trim()}"` : '',
    loginText[f.login],
    browserText[f.browser],
    f.manual === 'yes' ? 'cần làm tay' : f.manual === 'no' ? 'không cần làm tay' : '',
    scoped.length ? `${scriptName(f.script)}: ${scoped.join(', ')}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join('; ') : 'Không lọc gì';
}
