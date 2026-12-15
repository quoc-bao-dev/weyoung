import { useEffect, useState } from 'react';
import { api, type Account, type Run, type RunStatus, type Script } from './api.ts';
import type { Notice } from './App.tsx';

const RUN_POLL_MS = 1500;

const sample = `// Có sẵn: page, context (Playwright), account { username, password, note },
// log(...), sleep(ms), rand(min, max)
// domcontentloaded: không chờ quảng cáo, ảnh tải hết, nhanh hơn khi qua proxy.
await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
await sleep(rand(1000, 3000));
log('Tiêu đề trang:', await page.title());`;

const statusLabel: Record<RunStatus, string> = {
  waiting: 'Đang chờ',
  running: 'Đang chạy',
  done: 'Xong',
  failed: 'Lỗi',
  stopped: 'Đã dừng',
};

interface Props {
  accounts: Account[];
  selected: ReadonlySet<string>;
  onSelect: (next: ReadonlySet<string>) => void;
  onView: ((id: string) => void) | null;
  maxOpen: number;
  disabled: boolean;
  run: (label: string, action: () => Promise<Notice>) => Promise<boolean>;
}

export function ScriptPage({ accounts, selected, onSelect, onView, maxOpen, disabled, run }: Props) {
  const [list, setList] = useState<Script[]>([]);
  const [editing, setEditing] = useState<{ id?: string; name: string; code: string }>({ name: '', code: sample });
  const [concurrency, setConcurrency] = useState('2');
  const [timeoutMinutes, setTimeoutMinutes] = useState('10');
  const [closeAfter, setCloseAfter] = useState(true);
  const [runId, setRunId] = useState<string | null>(null);
  const [current, setCurrent] = useState<Run | null>(null);

  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<RunStatus | 'all'>('all');
  const withBrowser = accounts.filter((a) => a.browser !== 'none');
  const chosen = withBrowser.filter((a) => selected.has(a.id));
  const query = search.trim().toLowerCase();
  const listed = query ? withBrowser.filter((a) => a.username.toLowerCase().includes(query)) : withBrowser;
  const openIds = new Set(accounts.filter((a) => a.browser === 'open').map((a) => a.id));
  const saved = list.find((s) => s.id === editing.id);
  const changed = !saved || saved.name !== editing.name || saved.code !== editing.code;

  useEffect(() => {
    void api.scripts().then((scripts) => {
      setList(scripts);
      if (scripts[0]) setEditing(scripts[0]);
    });
    void api.latestRun().then(({ id }) => setRunId(id));
  }, []);

  // Theo dõi lượt chạy tới khi xong.
  useEffect(() => {
    if (!runId) return;
    let timer: number;
    let stopped = false;
    const tick = async () => {
      const data = await api.run(runId).catch(() => null);
      if (stopped) return;
      setCurrent(data);
      if (data?.running) timer = window.setTimeout(tick, RUN_POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [runId]);

  const save = () =>
    run('Đang lưu script…', async () => {
      const { id } = await api.saveScript(editing);
      const scripts = await api.scripts();
      setList(scripts);
      setEditing(scripts.find((s) => s.id === id) ?? editing);
      return { kind: 'ok', text: `Đã lưu script ${editing.name.trim()}.` };
    });

  const remove = () => {
    if (!editing.id || !confirm(`Xóa script ${editing.name}?`)) return;
    void run('Đang xóa…', async () => {
      await api.deleteScript(editing.id!);
      const scripts = await api.scripts();
      setList(scripts);
      setEditing(scripts[0] ?? { name: '', code: sample });
      return { kind: 'ok', text: 'Đã xóa script.' };
    });
  };

  const start = () =>
    run('Đang bắt đầu…', async () => {
      const { id } = await api.startRun({
        scriptId: editing.id!,
        accountIds: chosen.map((a) => a.id),
        concurrency: Number(concurrency),
        timeoutMinutes: Number(timeoutMinutes),
        closeAfter,
      });
      setRunId(id);
      return { kind: 'ok', text: `Đang chạy ${editing.name} trên ${chosen.length} tài khoản.` };
    });

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onSelect(next);
  };

  return (
    <div className="script-page">
      <section className="script-editor" aria-label="Soạn script">
        <div className="inline">
          <select
            aria-label="Script đã lưu"
            value={editing.id ?? ''}
            onChange={(e) => {
              const found = list.find((s) => s.id === e.target.value);
              setEditing(found ?? { name: '', code: sample });
            }}
          >
            <option value="">Script mới</option>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Tên script"
            placeholder="Tên script"
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
          <button
            type="button"
            className="button primary"
            disabled={disabled || !changed || !editing.name.trim()}
            onClick={() => void save()}
          >
            Lưu script
          </button>
          {editing.id && (
            <button type="button" className="button danger" disabled={disabled} onClick={remove}>
              Xóa
            </button>
          )}
        </div>
        <textarea
          aria-label="Mã script"
          className="code"
          rows={16}
          spellCheck={false}
          autoCapitalize="off"
          value={editing.code}
          onChange={(e) => setEditing({ ...editing, code: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Tab') return;
            e.preventDefault();
            const el = e.currentTarget;
            const at = el.selectionStart;
            const code = `${editing.code.slice(0, at)}  ${editing.code.slice(el.selectionEnd)}`;
            setEditing({ ...editing, code });
            requestAnimationFrame(() => el.setSelectionRange(at + 2, at + 2));
          }}
        />
        <p className="muted">
          Viết bằng JavaScript với <code>page</code> của Playwright. Script chạy trên máy chủ với quyền của backend: chỉ
          dùng script bạn tự viết hoặc đã đọc kỹ. Gặp captcha thì script dừng, bấm <em>Xem</em> ở kết quả để làm tay.
        </p>
      </section>

      <section className="script-run" aria-labelledby="run-title">
        <h2 id="run-title">Chạy trên tài khoản</h2>
        <div className="inline">
          <button
            type="button"
            className="button"
            onClick={() =>
              onSelect(chosen.length === withBrowser.length ? new Set() : new Set(withBrowser.map((a) => a.id)))
            }
          >
            {chosen.length === withBrowser.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
          </button>
          <span className="muted">
            Đã chọn {chosen.length}/{withBrowser.length} tài khoản có browser
          </span>
        </div>
        {withBrowser.length > 12 && (
          <div className="inline">
            <input
              type="search"
              placeholder="Tìm tài khoản"
              aria-label="Tìm tài khoản để chọn"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {query && listed.length > 0 && (
              <button
                type="button"
                className="link"
                onClick={() => onSelect(new Set([...selected, ...listed.map((a) => a.id)]))}
              >
                Chọn {listed.length} tài khoản khớp
              </button>
            )}
          </div>
        )}
        <ul className="account-chips">
          {listed.map((a) => (
            <li key={a.id}>
              <label className={selected.has(a.id) ? 'on' : undefined}>
                <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                {a.username}
              </label>
            </li>
          ))}
        </ul>
        <div className="inline">
          <label>
            Chạy cùng lúc{' '}
            <input
              type="number"
              min={1}
              max={maxOpen}
              value={concurrency}
              onChange={(e) => setConcurrency(e.target.value)}
              className="narrow"
            />
          </label>
          <label>
            Tối đa{' '}
            <input
              type="number"
              min={1}
              max={240}
              value={timeoutMinutes}
              onChange={(e) => setTimeoutMinutes(e.target.value)}
              className="narrow"
            />{' '}
            phút mỗi tài khoản
          </label>
          <label>
            <input type="checkbox" checked={closeAfter} onChange={(e) => setCloseAfter(e.target.checked)} /> Đóng
            browser khi xong
          </label>
        </div>
        <div className="inline">
          <button
            type="button"
            className="button lit"
            disabled={disabled || !editing.id || changed || chosen.length === 0 || Boolean(current?.running)}
            onClick={() => void start()}
          >
            Chạy {saved ? saved.name : 'script'} trên {chosen.length} tài khoản
          </button>
          {current?.running && (
            <button
              type="button"
              className="button danger"
              onClick={() => void api.stopRun(current.id).then(() => undefined)}
            >
              Dừng
            </button>
          )}
          {editing.id && changed && <span className="muted">Lưu script trước khi chạy.</span>}
        </div>
      </section>

      {current && (
        <section aria-labelledby="result-title">
          <h2 id="result-title">
            {current.scriptName}, {current.running ? 'đang chạy' : 'đã xong'} lúc{' '}
            {new Date(current.finishedAt ?? current.startedAt).toLocaleTimeString('vi-VN', { hour12: false })}
          </h2>
          {current.items.length > 10 && (
            <div className="range result-filter" role="group" aria-label="Lọc kết quả">
              {(['all', ...Object.keys(statusLabel)] as (RunStatus | 'all')[]).map((key) => {
                const n = key === 'all' ? current.items.length : current.items.filter((i) => i.status === key).length;
                if (key !== 'all' && n === 0) return null;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={resultFilter === key}
                    onClick={() => setResultFilter(key)}
                  >
                    {key === 'all' ? 'Tất cả' : statusLabel[key]} {n}
                  </button>
                );
              })}
            </div>
          )}
          <ul className="run-items long-list">
            {current.items
              .filter((item) => resultFilter === 'all' || item.status === resultFilter)
              .map((item) => (
                <li key={item.accountId}>
                  <details>
                    <summary>
                      <span className={`run-status ${item.status}`}>{statusLabel[item.status]}</span>
                      <strong>{item.username}</strong>
                      <span className="muted">{item.error ?? lastScriptLog(item.logs)}</span>
                      {openIds.has(item.accountId) && onView && (
                        <button
                          type="button"
                          className="button lit run-view"
                          onClick={(e) => {
                            e.preventDefault();
                            onView(item.accountId);
                          }}
                        >
                          Xem
                        </button>
                      )}
                    </summary>
                    <pre>{item.logs.join('\n') || 'Chưa có log.'}</pre>
                  </details>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// Dòng log cuối do script ghi, bỏ qua các dòng hệ thống như Bật browser, Đóng browser.
const systemLines = new Set(['Bật browser', 'Chạy script', 'Đóng browser']);
function lastScriptLog(logs: string[]): string {
  const lines = logs.map((line) => line.replace(/^\S+ /, ''));
  return lines.findLast((line) => !systemLines.has(line)) ?? lines.at(-1) ?? '';
}
