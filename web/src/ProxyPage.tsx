import { useState } from 'react';
import { api, type Account, type Proxy } from './api.ts';
import type { Notice } from './App.tsx';

interface Props {
  proxies: Proxy[];
  accounts: Account[];
  selectedAccounts: ReadonlySet<string>;
  disabled: boolean;
  run: (label: string, action: () => Promise<Notice>) => Promise<boolean>;
  onAssign: (accountIds: string[], proxyIds: string[]) => void;
}

type Target = 'selected' | 'without' | 'all';

export function ProxyPage({ proxies, accounts, selectedAccounts, disabled, run, onAssign }: Props) {
  const [text, setText] = useState('');
  const [keys, setKeys] = useState('');
  const [protocol, setProtocol] = useState('http');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState<Target>(() => (selectedAccounts.size ? 'selected' : 'without'));

  const lineCount = text.split('\n').filter((line) => line.trim()).length;
  const pickedIds = proxies.filter((p) => picked.has(p.id)).map((p) => p.id);
  const withBrowser = accounts.filter((a) => a.browser !== 'none');
  const targets: Record<Target, string[]> = {
    selected: withBrowser.filter((a) => selectedAccounts.has(a.id)).map((a) => a.id),
    without: withBrowser.filter((a) => !a.proxyId).map((a) => a.id),
    all: withBrowser.map((a) => a.id),
  };
  const targetIds = targets[target];
  const usage = new Map<string, number>();
  for (const { proxyId } of accounts) if (proxyId) usage.set(proxyId, (usage.get(proxyId) ?? 0) + 1);

  const save = () =>
    run('Đang lưu…', async () => {
      const { added, updated, invalidLines } = await api.saveProxies(text, protocol);
      setText('');
      const parts = [`Đã thêm ${added} proxy.`];
      if (updated) parts.push(`Cập nhật ${updated} proxy đã có.`);
      if (invalidLines.length) parts.push(`Bỏ qua dòng ${invalidLines.join(', ')} vì sai dạng.`);
      return { kind: invalidLines.length ? 'error' : 'ok', text: parts.join(' ') };
    });

  const keyCount = keys.split('\n').filter((line) => line.trim()).length;
  const pickedRotating = proxies.filter((p) => picked.has(p.id) && p.rotating).map((p) => p.id);

  const saveKeys = () =>
    run('Đang lấy proxy từ key…', async () => {
      const { added, updated, invalidLines, failed } = await api.saveRotateKeys(keys, protocol);
      setKeys('');
      const parts = [`Đã thêm ${added} key.`];
      if (updated) parts.push(`${updated} key đã có.`);
      if (failed) parts.push(`${failed} key chưa lấy được proxy, xem cột Tình trạng.`);
      if (invalidLines.length) parts.push(`Bỏ qua dòng ${invalidLines.join(', ')} vì sai dạng.`);
      return { kind: invalidLines.length || failed ? 'error' : 'ok', text: parts.join(' ') };
    });

  const rotateNow = () =>
    run('Đang đổi IP…', async () => {
      await api.rotate(pickedRotating);
      return {
        kind: 'ok',
        text: 'Đã gọi đổi IP. Proxy đang có browser dùng hoặc chưa tới giờ đổi thì giữ IP cũ.',
      };
    });

  const check = () =>
    run('Đang kiểm tra proxy…', async () => {
      const { total, ok } = await api.checkProxies(pickedIds.length ? pickedIds : proxies.map((p) => p.id));
      return { kind: ok === total ? 'ok' : 'error', text: `${ok}/${total} proxy hoạt động.` };
    });

  const remove = () => {
    if (!confirm(`Xóa ${pickedIds.length} proxy?`)) return;
    void run('Đang xóa…', async () => {
      const { deleted } = await api.deleteProxies(pickedIds);
      setPicked(new Set());
      return { kind: 'ok', text: `Đã xóa ${deleted} proxy.` };
    });
  };

  return (
    <div className="proxy-page">
      <form
        className="import"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="proxy-list">Danh sách proxy</label>
        <p id="proxy-help">
          Mỗi dòng một proxy: <code>host:port</code>, <code>host:port:user:pass</code> hoặc{' '}
          <code>user:pass@host:port</code>.
        </p>
        <textarea
          id="proxy-list"
          aria-describedby="proxy-help"
          rows={6}
          spellCheck={false}
          autoCapitalize="off"
          placeholder={'203.0.113.10:8080:user:matkhau\nsocks5://user:matkhau@proxy.example.com:1080'}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="inline">
          <button className="button primary" disabled={disabled || lineCount === 0}>
            Lưu {lineCount > 0 && `${lineCount} `}proxy
          </button>
          <label>
            Loại, nếu dòng không ghi rõ{' '}
            <select value={protocol} onChange={(event) => setProtocol(event.target.value)}>
              <option value="http">HTTP</option>
              <option value="https">HTTPS</option>
              <option value="socks5">SOCKS5</option>
            </select>
          </label>
        </div>
      </form>

      <form
        className="import"
        onSubmit={(event) => {
          event.preventDefault();
          void saveKeys();
        }}
      >
        <label htmlFor="rotate-keys">Key proxy xoay</label>
        <p id="rotate-help">
          Mỗi dòng một key, hoặc cả link API đổi proxy. Trước mỗi lần mở browser hay chạy script, hệ thống gọi API lấy
          IP mới. Chưa tới giờ đổi, hoặc còn browser đang dùng IP đó, thì dùng tiếp IP cũ.
        </p>
        <textarea
          id="rotate-keys"
          aria-describedby="rotate-help"
          rows={3}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          placeholder="http://api.proxyfb.com/api/changeProxy.php?key=..."
          value={keys}
          onChange={(event) => setKeys(event.target.value)}
        />
        <div className="inline">
          <button className="button primary" disabled={disabled || keyCount === 0}>
            Lưu {keyCount > 0 && `${keyCount} `}key
          </button>
        </div>
      </form>

      {proxies.length > 0 && (
        <>
          <section className="assign" aria-labelledby="assign-title">
            <h2 id="assign-title">Đặt proxy cho browser</h2>
            <div className="inline">
              <select
                aria-label="Đặt cho browser nào"
                value={target}
                onChange={(e) => setTarget(e.target.value as Target)}
              >
                <option value="selected">Browser đang chọn ({targets.selected.length})</option>
                <option value="without">Browser chưa có proxy ({targets.without.length})</option>
                <option value="all">Tất cả browser ({targets.all.length})</option>
              </select>
              <button
                type="button"
                className="button lit"
                disabled={disabled || !targetIds.length || !pickedIds.length}
                onClick={() => onAssign(targetIds, pickedIds)}
              >
                {pickedIds.length > 1 ? `Chia đều ${pickedIds.length} proxy` : 'Đặt proxy'}
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled || !targetIds.length || target === 'without'}
                onClick={() => onAssign(targetIds, [])}
              >
                Gỡ proxy
              </button>
            </div>
            <p className="muted">
              {target === 'selected' && targets.selected.length === 0 ? (
                <>
                  Chưa chọn browser nào. Chọn ở trang <a href="#browser">Browser</a> hoặc bấm các ô cửa sổ bên cạnh.
                </>
              ) : pickedIds.length === 0 ? (
                'Tick các proxy muốn dùng trong bảng dưới.'
              ) : (
                `${pickedIds.length} proxy cho ${targetIds.length} browser.`
              )}
            </p>
          </section>

          <section aria-label="Danh sách proxy đã lưu">
            <div className="inline">
              <button type="button" className="button" disabled={disabled} onClick={() => void check()}>
                Kiểm tra {pickedIds.length || 'tất cả'} proxy
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled || !pickedRotating.length}
                onClick={() => void rotateNow()}
              >
                Đổi IP {pickedRotating.length > 0 && `${pickedRotating.length} proxy xoay`}
              </button>
              <button type="button" className="button danger" disabled={disabled || !pickedIds.length} onClick={remove}>
                Xóa {pickedIds.length > 0 && `${pickedIds.length} `}proxy
              </button>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả proxy"
                        checked={pickedIds.length === proxies.length}
                        onChange={() =>
                          setPicked(pickedIds.length === proxies.length ? new Set() : new Set(proxies.map((p) => p.id)))
                        }
                      />
                    </th>
                    <th>Proxy</th>
                    <th>Loại</th>
                    <th>Tình trạng</th>
                    <th>Đang gán</th>
                  </tr>
                </thead>
                <tbody>
                  {proxies.map((p) => (
                    <tr key={p.id} className={picked.has(p.id) ? 'selected' : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${p.address}`}
                          checked={picked.has(p.id)}
                          onChange={() => {
                            const next = new Set(picked);
                            if (!next.delete(p.id)) next.add(p.id);
                            setPicked(next);
                          }}
                        />
                      </td>
                      <td className="who">
                        {p.address || <span className="muted">Chưa có IP</span>}
                        {p.username && <small>{p.username}</small>}
                        {p.rotating && <small>{rotateLine(p.rotating)}</small>}
                      </td>
                      <td>{p.protocol.toUpperCase()}</td>
                      <td className="proxy-cell">
                        {!p.check && <span className="muted">Chưa kiểm tra</span>}
                        {p.check?.ok && (
                          <>
                            Hoạt động
                            <small>
                              IP {p.check.ip}
                              {p.check.country && ` (${p.check.country})`}, {p.check.ms.toLocaleString('vi-VN')} ms
                            </small>
                          </>
                        )}
                        {p.check && !p.check.ok && (
                          <>
                            <span className="bad">Lỗi</span>
                            <small>{p.check.error}</small>
                          </>
                        )}
                      </td>
                      <td>{usage.get(p.id) ?? 0} browser</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function rotateLine(rotating: NonNullable<Proxy['rotating']>): string {
  if (rotating.error) return `Xoay theo key. Lần đổi gần nhất lỗi: ${rotating.error}`;
  const next = rotating.nextChangeAt ? new Date(rotating.nextChangeAt) : null;
  if (next && next > new Date()) {
    return `Xoay theo key, đổi được lúc ${next.toLocaleTimeString('vi-VN', { hour12: false })}`;
  }
  return 'Xoay theo key, lần mở tới sẽ đổi IP';
}
