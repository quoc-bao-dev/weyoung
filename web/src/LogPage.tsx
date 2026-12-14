import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, type ActivityStatus, type LogEntry, type LogPage as Page, type LogQuery } from './api.ts';

const PAGE_SIZE = 100;
const REFRESH_MS = 10_000;
const STORAGE_KEY = 'log-filters';
const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });

const kindLabel: Record<LogEntry['kind'], string> = {
  script: 'Chạy script',
  login: 'Đăng nhập',
  open: 'Mở browser',
  close: 'Đóng browser',
};

const statusLabel: Record<ActivityStatus, string> = {
  ok: 'Thành công',
  failed: 'Thất bại',
  stopped: 'Đã dừng',
  needs_verification: 'Cần xác minh',
};

const platformLabel: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

interface Filters {
  fromDay: string; // YYYY-MM-DD theo giờ máy đang xem
  toDay: string;
  kind: string;
  status: string;
  script: string;
  engine: string;
  q: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const daysAgo = (n: number) => dayOf(new Date(Date.now() - n * 86_400_000));

const ranges: { label: string; from: () => string; to: () => string }[] = [
  { label: 'Hôm nay', from: () => daysAgo(0), to: () => daysAgo(0) },
  { label: 'Hôm qua', from: () => daysAgo(1), to: () => daysAgo(1) },
  { label: '7 ngày', from: () => daysAgo(6), to: () => daysAgo(0) },
  { label: '30 ngày', from: () => daysAgo(29), to: () => daysAgo(0) },
  { label: 'Tất cả', from: () => '', to: () => '' },
];

const blank: Filters = { fromDay: daysAgo(6), toDay: daysAgo(0), kind: '', status: '', script: '', engine: '', q: '' };

function loadFilters(): Filters {
  try {
    return { ...blank, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    return blank;
  }
}

// Ngày theo giờ máy đang xem: "đến ngày 14" là trước 0 giờ ngày 15.
function toQuery(f: Filters): LogQuery {
  const start = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y!, m! - 1, d!);
  };
  const next = (day: string) => {
    const date = start(day);
    date.setDate(date.getDate() + 1);
    return date;
  };
  return {
    from: f.fromDay ? start(f.fromDay).toISOString() : '',
    to: f.toDay ? next(f.toDay).toISOString() : '',
    kind: f.kind,
    status: f.status,
    script: f.script,
    engine: f.engine,
    q: f.q.trim(),
  };
}

function duration(ms: number | null): string {
  if (ms === null) return '';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} giây`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} phút ${seconds % 60} giây` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

function browserText(item: LogEntry): string {
  if (!item.engine) return 'Không rõ';
  const name = item.engine === 'fingerprint' ? 'Fingerprint' : 'Chrome';
  return item.platform ? `${name}, ${platformLabel[item.platform] ?? item.platform}` : name;
}

export function LogPage() {
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const [search, setSearch] = useState(filters.q);
  const [skip, setSkip] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [scripts, setScripts] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState<Record<string, LogEntry | 'loading' | string>>({});

  const query = useMemo(() => toQuery(filters), [filters]);

  const update = (patch: Partial<Filters>) => {
    setFilters((f) => {
      const next = { ...f, ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
    setSkip(0);
  };

  useEffect(() => {
    void api.logScripts().then(setScripts, () => undefined);
  }, []);

  // Gõ xong mới tìm.
  useEffect(() => {
    if (search === filters.q) return;
    const timer = window.setTimeout(() => update({ q: search }), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Tải trang hiện tại, tự tải lại khi đang xem trang đầu.
  useEffect(() => {
    let stopped = false;
    let timer: number;
    const load = async () => {
      try {
        const page = await api.logs(query, skip, PAGE_SIZE);
        if (stopped) return;
        setData(page);
        setError('');
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped && skip === 0) timer = window.setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [query, skip]);

  const toggle = async (id: string) => {
    if (open[id]) {
      setOpen(({ [id]: _, ...rest }) => rest);
      return;
    }
    setOpen((o) => ({ ...o, [id]: 'loading' }));
    try {
      const full = await api.log(id);
      setOpen((o) => (o[id] ? { ...o, [id]: full } : o));
    } catch (e) {
      setOpen((o) => (o[id] ? { ...o, [id]: (e as Error).message } : o));
    }
  };

  const activeRange = ranges.find((r) => r.from() === filters.fromDay && r.to() === filters.toDay)?.label;
  const total = data?.total ?? 0;

  return (
    <section className="log-page">
      <div className="filter-bar">
        <div className="range log-range" role="group" aria-label="Khoảng ngày">
          {ranges.map((r) => (
            <button
              key={r.label}
              type="button"
              aria-pressed={activeRange === r.label}
              onClick={() => update({ fromDay: r.from(), toDay: r.to() })}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="filter-fields">
          <label>
            Từ ngày
            <input
              type="date"
              value={filters.fromDay}
              max={filters.toDay || undefined}
              onChange={(e) => update({ fromDay: e.target.value })}
            />
          </label>
          <label>
            Đến ngày
            <input
              type="date"
              value={filters.toDay}
              min={filters.fromDay || undefined}
              onChange={(e) => update({ toDay: e.target.value })}
            />
          </label>
          <label>
            Việc
            <select value={filters.kind} onChange={(e) => update({ kind: e.target.value })}>
              <option value="">Mọi việc</option>
              {Object.entries(kindLabel).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Script
            <select value={filters.script} onChange={(e) => update({ script: e.target.value })}>
              <option value="">Mọi script</option>
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trạng thái
            <select value={filters.status} onChange={(e) => update({ status: e.target.value })}>
              <option value="">Mọi trạng thái</option>
              {Object.entries(statusLabel).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trình duyệt
            <select value={filters.engine} onChange={(e) => update({ engine: e.target.value })}>
              <option value="">Mọi trình duyệt</option>
              <option value="fingerprint">Fingerprint-Chromium</option>
              <option value="chrome">Google Chrome</option>
            </select>
          </label>
          <label className="filter-search">
            Tìm tài khoản hoặc thông báo
            <input type="search" value={search} placeholder="email, lỗi…" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
        <div className="filter-summary">
          <span>
            <strong>{total}</strong> dòng
          </span>
          {data &&
            (Object.keys(statusLabel) as ActivityStatus[])
              .filter((s) => data.byStatus[s])
              .map((s) => (
                <span key={s} className={`activity-status ${s}`}>
                  {statusLabel[s]}: {data.byStatus[s]}
                </span>
              ))}
          <a className="button log-export" href={api.logExportUrl(query)} download aria-disabled={total === 0}>
            Xuất JSON{total > 0 && ` (${total})`}
          </a>
        </div>
      </div>

      {error && <p className="notice error">{error}</p>}
      {!data ? (
        <p className="empty">Đang tải nhật ký…</p>
      ) : data.items.length === 0 ? (
        <p className="empty">Không có dòng nào khớp bộ lọc.</p>
      ) : (
        <div className="table-scroll">
          <table className="log-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Tài khoản</th>
                <th>Browser</th>
                <th>Việc</th>
                <th>Trạng thái</th>
                <th>Chạy trong</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const detail = open[item.id];
                return (
                  <Fragment key={item.id}>
                    <tr>
                      <td className="when">
                        {timeFormat.format(new Date(item.at))}
                        {item.startedAt && (
                          <small className="muted">bắt đầu {timeFormat.format(new Date(item.startedAt))}</small>
                        )}
                      </td>
                      <td className="who">
                        {item.username ?? <span className="muted">Đã xóa</span>}
                        {item.service && <small>{item.service === 'google' ? 'Google' : 'Facebook'}</small>}
                      </td>
                      <td>
                        {browserText(item)}
                        {(item.proxy || item.ip) && (
                          <small className="muted log-proxy">
                            {item.proxy ?? ''}
                            {item.ip && item.ip !== item.proxy?.split(':')[0] && ` · IP ${item.ip}`}
                          </small>
                        )}
                      </td>
                      <td>
                        {item.kind === 'script' ? (item.name ?? 'Script') : kindLabel[item.kind]}
                        {item.message && <small className="muted log-message">{item.message}</small>}
                      </td>
                      <td>
                        <span className={`activity-status ${item.status}`}>{statusLabel[item.status]}</span>
                      </td>
                      <td className="when">{duration(item.durationMs)}</td>
                      <td className="actions">
                        {Boolean(item.logLines) && (
                          <button
                            type="button"
                            className="link"
                            aria-expanded={Boolean(detail)}
                            onClick={() => void toggle(item.id)}
                          >
                            {detail ? 'Ẩn log' : `Xem log (${item.logLines})`}
                          </button>
                        )}
                      </td>
                    </tr>
                    {detail && (
                      <tr className="log-detail">
                        <td colSpan={7}>
                          {detail === 'loading' ? (
                            <p className="muted">Đang tải…</p>
                          ) : typeof detail === 'string' ? (
                            <p className="notice error">{detail}</p>
                          ) : (
                            <pre>{detail.logs?.join('\n')}</pre>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="log-pager">
          <button
            type="button"
            className="button"
            disabled={skip === 0}
            onClick={() => setSkip(Math.max(skip - PAGE_SIZE, 0))}
          >
            Trang trước
          </button>
          <span>
            {skip + 1}–{Math.min(skip + PAGE_SIZE, total)} trên {total}
          </span>
          <button
            type="button"
            className="button"
            disabled={skip + PAGE_SIZE >= total}
            onClick={() => setSkip(skip + PAGE_SIZE)}
          >
            Trang sau
          </button>
        </div>
      )}
    </section>
  );
}
