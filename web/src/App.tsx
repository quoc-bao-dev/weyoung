import { useCallback, useEffect, useState } from 'react';
import { AccountTable } from './AccountTable.tsx';
import { api, type AppState, type OpenResult, type Preset, type Script, type Service } from './api.ts';
import { FilterBar } from './FilterBar.tsx';
import { applyFilters, defaultFilters, type Filters } from './filters.ts';
import { ImportForm } from './ImportForm.tsx';
import { Monitor } from './Monitor.tsx';
import { ProxyPage } from './ProxyPage.tsx';
import { EnginePicker } from './EnginePicker.tsx';
import { ProxyPicker } from './ProxyPicker.tsx';
import { ScriptPage } from './ScriptPage.tsx';
import { CampaignPage } from './CampaignPage.tsx';
import { LogPage } from './LogPage.tsx';
import { SchedulePage } from './SchedulePage.tsx';
import { ScreenPage } from './ScreenPage.tsx';
import { pageFromHash, Sidebar, viewedFromHash, type Page } from './Sidebar.tsx';

const POLL_MS = 2000;

export interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

function describeOpen({ opened, failed, overLimit }: OpenResult, maxOpen: number): Notice {
  const parts: string[] = [];
  if (opened.length) parts.push(`Đã mở ${opened.length} browser: ${opened.join(', ')}.`);
  if (overLimit) parts.push(`${overLimit} browser chưa mở vì đã chạm giới hạn ${maxOpen} cùng lúc.`);
  for (const { username, reason } of failed) parts.push(`${username}: ${reason}.`);
  if (parts.length === 0) parts.push('Các browser đã chọn đều đang mở sẵn.');
  return { kind: failed.length || overLimit ? 'error' : 'ok', text: parts.join(' ') };
}

function loadFilters(): Filters {
  try {
    return { ...defaultFilters, ...JSON.parse(localStorage.getItem('filters') ?? '{}') };
  } catch {
    return defaultFilters;
  }
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [randomCount, setRandomCount] = useState('3');
  const [startUrl, setStartUrl] = useState(() => localStorage.getItem('startUrl') ?? '');

  const [page, setPage] = useState<Page>(pageFromHash);
  const [viewedId, setViewedId] = useState<string | null>(viewedFromHash);
  // Trang Màn hình giữ nguyên sau lần mở đầu để không phải kết nối lại mỗi lần quay về.
  const [screenMounted, setScreenMounted] = useState(page === 'man-hinh');
  useEffect(() => {
    if (page === 'man-hinh') setScreenMounted(true);
  }, [page]);
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const [scripts, setScripts] = useState<Script[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const loadPresets = useCallback(() => api.presets().then(setPresets, () => undefined), []);

  useEffect(() => localStorage.setItem('filters', JSON.stringify(filters)), [filters]);

  // Danh sách script cho bộ lọc: tải lại mỗi khi quay về trang Browser.
  useEffect(() => {
    if (page !== 'browser' && page !== 'chien-dich') return;
    api.scripts().then(setScripts, () => undefined);
    void loadPresets();
  }, [page, loadPresets]);

  useEffect(() => {
    const onHashChange = () => {
      setPage(pageFromHash());
      setViewedId(viewedFromHash());
    };
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setLoadError('');
    } catch (error) {
      setLoadError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    let timer: number;
    let stopped = false;
    const tick = async () => {
      await refresh();
      if (!stopped) timer = window.setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  useEffect(() => localStorage.setItem('startUrl', startUrl), [startUrl]);

  // Trả về true khi thao tác thành công.
  async function run(label: string, action: () => Promise<Notice>): Promise<boolean> {
    setBusy(label);
    setNotice(null);
    try {
      setNotice(await action());
      return true;
    } catch (error) {
      setNotice({ kind: 'error', text: (error as Error).message });
      return false;
    } finally {
      await refresh();
      setBusy('');
    }
  }

  if (!state) return <p className="loading">{loadError || 'Đang tải danh sách tài khoản…'}</p>;

  const { proxies, maxOpen, screen } = state;
  const allAccounts = state.accounts;
  const now = Date.now();
  // Bảng, chọn tất cả và các nút hàng loạt chỉ tính tài khoản đang lọc.
  const accounts = applyFilters(allAccounts, filters, now);
  const chosen = accounts.filter((a) => selected.has(a.id));
  const chosenIds = chosen.map((a) => a.id);
  const open = allAccounts.filter((a) => a.browser === 'open' || a.browser === 'opening');
  const closed = allAccounts.filter((a) => a.browser === 'closed');
  const missing = (chosen.length ? chosen : accounts).filter((a) => a.browser === 'none');
  const openableIds = chosen.filter((a) => a.browser === 'closed').map((a) => a.id);
  const closableIds = chosen.filter((a) => a.browser === 'open').map((a) => a.id);
  const count = Number(randomCount);

  const toggle = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const openAccounts = (ids: string[]) =>
    run('Đang mở…', async () => describeOpen(await api.open(ids, startUrl), maxOpen));

  const closeAccounts = (ids?: string[]) =>
    run('Đang đóng…', async () => {
      const result = await api.close(ids);
      return result.stuck.length
        ? { kind: 'error', text: `Chưa đóng được: ${result.stuck.join(', ')}. Hãy đóng cửa sổ bằng tay.` }
        : { kind: 'ok', text: `Đã đóng ${result.closed} browser.` };
    });

  const deleteAccounts = () => {
    const question = `Xóa ${chosen.length} tài khoản cùng browser của chúng? Phiên đăng nhập trong các browser này sẽ mất.`;
    if (!confirm(question)) return;
    void run('Đang xóa…', async () => {
      const { deleted } = await api.deleteAccounts(chosenIds);
      setSelected(new Set());
      return { kind: 'ok', text: `Đã xóa ${deleted} tài khoản.` };
    });
  };

  const copyPassword = (id: string, username: string) =>
    run('Đang chép…', async () => {
      const { password } = await api.password(id);
      await navigator.clipboard.writeText(password);
      return { kind: 'ok', text: `Đã chép mật khẩu của ${username}.` };
    });

  const loginIds = chosen.filter((a) => a.service && a.browser !== 'open' && a.browser !== 'opening').map((a) => a.id);

  const login = (ids: string[]) =>
    run('Đang bắt đầu đăng nhập…', async () => {
      const { started, busy: open, skipped } = await api.login(ids);
      const parts = [`Đang đăng nhập ${started} tài khoản, theo dõi ở cột Đăng nhập hoặc trang Script.`];
      if (open) parts.push(`${open} tài khoản bỏ qua vì browser đang mở.`);
      if (skipped) parts.push(`${skipped} tài khoản chưa phân loại Google hay Facebook.`);
      return { kind: 'ok', text: parts.join(' ') };
    });

  const checkLogin = (ids: string[]) =>
    run('Đang kiểm tra đăng nhập…', async () => {
      const { checked, loggedIn, withoutBrowser } = await api.checkLogin(ids);
      const parts = [`${loggedIn}/${checked} tài khoản có phiên đăng nhập.`];
      if (withoutBrowser) parts.push(`${withoutBrowser} tài khoản chưa có browser.`);
      return { kind: 'ok', text: parts.join(' ') };
    });

  const setService = (service: Service) =>
    run('Đang đổi loại…', async () => {
      const { changed } = await api.setService(chosenIds, service);
      return { kind: 'ok', text: `Đã đặt ${changed} tài khoản là ${service === 'google' ? 'Google' : 'Facebook'}.` };
    });

  const assignProxies = (accountIds: string[], proxyIds: string[]) =>
    run('Đang đặt proxy…', async () => {
      const { assigned, withoutBrowser } = await api.assignProxies(accountIds, proxyIds);
      const parts = [
        proxyIds.length ? `Đã đặt proxy cho ${assigned} browser.` : `Đã gỡ proxy của ${assigned} browser.`,
      ];
      if (accounts.some((a) => accountIds.includes(a.id) && a.browser === 'open'))
        parts.push('Browser đang mở cần đóng rồi mở lại để đổi.');
      if (withoutBrowser) parts.push(`Bỏ qua ${withoutBrowser} tài khoản chưa có browser.`);
      return { kind: 'ok', text: parts.join(' ') };
    });

  // Sang trang Màn hình rồi đưa cửa sổ browser này lên trước.
  // Browser hiện trên desktop thật (không có màn hình ảo) thì trang Màn hình chỉ có danh sách, cửa sổ vẫn được đưa lên.
  const viewBrowser = (id: string) => {
    setNotice(null);
    location.hash = `man-hinh/${encodeURIComponent(id)}`;
    api.focus(id).then(
      ({ raised }) => {
        if (!raised) setNotice({ kind: 'error', text: 'Không tìm thấy cửa sổ của browser này trên màn hình ảo.' });
      },
      (error: Error) => setNotice({ kind: 'error', text: error.message }),
    );
  };
  const onView = screen.ready ? viewBrowser : null;

  const noticeLine = (
    <p className={`notice ${notice?.kind ?? ''}`} role="status">
      {busy || notice?.text}
    </p>
  );

  return (
    <div className="shell">
      <Sidebar
        page={page}
        state={state}
        openCount={open.length}
        selected={selected}
        onPick={(id) => {
          toggle(id);
          location.hash = 'browser';
        }}
        onView={onView}
      />
      <div className="content">
        {loadError && <p className="banner error">{loadError}</p>}
        {!screen.ready && (
          <p className="banner error">
            Chưa có màn hình để hiện browser. Chạy <code>npm run infra</code> trên máy chủ để bật màn hình ảo.
          </p>
        )}

        <main className={page === 'man-hinh' ? 'wide' : undefined}>
          {screenMounted && (
            <>
              {page === 'man-hinh' && (
                <>
                  <h1 className="visually-hidden">Màn hình</h1>
                  {notice?.kind === 'error' && noticeLine}
                </>
              )}
              <ScreenPage
                accounts={allAccounts}
                screen={screen}
                focusedId={viewedId}
                hidden={page !== 'man-hinh'}
                disabled={Boolean(busy)}
                onView={viewBrowser}
                onClose={(id) => void closeAccounts([id])}
              />
            </>
          )}

          {page === 'them' && (
            <>
              <h1>Thêm tài khoản</h1>
              {noticeLine}
              <ImportForm
                disabled={Boolean(busy)}
                onSave={async (text, service) => {
                  const saved = await run('Đang lưu…', async () => {
                    const { added, updated, invalidLines } = await api.saveAccounts(text, service);
                    const parts = [`Đã thêm ${added} tài khoản.`];
                    if (updated) parts.push(`Cập nhật ${updated} tài khoản đã có.`);
                    if (invalidLines.length)
                      parts.push(`Bỏ qua dòng ${invalidLines.join(', ')} vì thiếu tên tài khoản.`);
                    return { kind: invalidLines.length ? 'error' : 'ok', text: parts.join(' ') };
                  });
                  if (saved) location.hash = 'browser';
                  return saved;
                }}
              />
            </>
          )}

          {page === 'proxy' && (
            <>
              <h1>Proxy</h1>
              {noticeLine}
              <ProxyPage
                proxies={proxies}
                accounts={accounts}
                selectedAccounts={selected}
                disabled={Boolean(busy)}
                run={run}
                onAssign={assignProxies}
              />
            </>
          )}

          {page === 'script' && (
            <>
              <h1>Script</h1>
              {noticeLine}
              <ScriptPage
                accounts={accounts}
                selected={selected}
                onSelect={setSelected}
                onView={onView}
                maxOpen={maxOpen}
                disabled={Boolean(busy)}
                run={run}
              />
            </>
          )}

          {page === 'chien-dich' && (
            <>
              <h1>Chiến dịch</h1>
              {noticeLine}
              <CampaignPage
                accounts={allAccounts}
                filters={filters}
                presets={presets}
                scripts={scripts}
                maxOpen={maxOpen}
                proxies={proxies}
                disabled={Boolean(busy)}
                run={run}
                onOpen={(id) => openAccounts([id])}
                onView={onView}
              />
            </>
          )}

          {page === 'lich' && (
            <>
              <h1>Lịch chạy</h1>
              {noticeLine}
              <SchedulePage disabled={Boolean(busy)} run={run} />
            </>
          )}

          {page === 'nhat-ky' && (
            <>
              <h1>Nhật ký</h1>
              <LogPage />
            </>
          )}

          {page === 'giam-sat' && (
            <>
              <h1>Giám sát</h1>
              {noticeLine}
              <Monitor
                disabled={Boolean(busy)}
                maxOpen={maxOpen}
                onClose={(id) => closeAccounts([id])}
                onView={onView}
              />
            </>
          )}

          {page === 'browser' && (
            <section className="board" aria-labelledby="board-title">
              <h1 id="board-title">Browser</h1>
              <div className="controls">
                <button
                  type="button"
                  className="button"
                  disabled={Boolean(busy) || missing.length === 0}
                  onClick={() =>
                    run('Đang tạo…', async () => {
                      const { created } = await api.createBrowsers(missing.map((a) => a.id));
                      return { kind: 'ok', text: `Đã tạo ${created} browser.` };
                    })
                  }
                >
                  Tạo browser{missing.length > 0 && ` (${missing.length})`}
                </button>

                <form
                  className="random"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run('Đang mở…', async () => describeOpen(await api.openRandom(count, startUrl), maxOpen));
                  }}
                >
                  <button
                    className="button lit"
                    disabled={Boolean(busy) || closed.length === 0 || !Number.isInteger(count) || count < 1}
                  >
                    Mở ngẫu nhiên
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={maxOpen}
                    value={randomCount}
                    onChange={(event) => setRandomCount(event.target.value)}
                    aria-label="Số browser mở ngẫu nhiên"
                  />
                  <span>browser</span>
                </form>

                <label className="start-url">
                  Trang mở lên
                  <input
                    type="text"
                    inputMode="url"
                    placeholder="Để trống: tab mới"
                    value={startUrl}
                    onChange={(event) => setStartUrl(event.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className="button"
                  disabled={Boolean(busy) || open.length === 0}
                  onClick={() => closeAccounts()}
                >
                  Đóng tất cả
                </button>
              </div>

              {noticeLine}

              {chosen.length > 0 && (
                <div className="selection">
                  <strong>Đã chọn {chosen.length}</strong>
                  {chosen.length < accounts.length && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => setSelected(new Set(accounts.map((a) => a.id)))}
                    >
                      Chọn cả {accounts.length} tài khoản đang lọc
                    </button>
                  )}
                  <button
                    type="button"
                    className="button primary"
                    disabled={Boolean(busy) || loginIds.length === 0}
                    onClick={() => void login(loginIds)}
                  >
                    Đăng nhập {loginIds.length} tài khoản
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={Boolean(busy) || !chosen.some((a) => a.service)}
                    onClick={() => void checkLogin(chosenIds)}
                  >
                    Kiểm tra đăng nhập
                  </button>
                  <button
                    type="button"
                    className="button lit"
                    disabled={Boolean(busy) || openableIds.length === 0}
                    onClick={() => openAccounts(openableIds)}
                  >
                    Mở {openableIds.length} browser
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={Boolean(busy) || closableIds.length === 0}
                    onClick={() => closeAccounts(closableIds)}
                  >
                    Đóng {closableIds.length} browser
                  </button>
                  <EnginePicker
                    disabled={Boolean(busy)}
                    onApply={(engine, platform) =>
                      run('Đang đổi trình duyệt…', async () => {
                        const { changed, skipped, fresh } = await api.setEngine(chosenIds, engine, platform);
                        const parts = [`Đã đổi ${changed} browser.`];
                        if (skipped) parts.push(`${skipped} browser đã dùng sẵn loại này.`);
                        if (fresh)
                          parts.push(`${fresh} browser cần đăng nhập lại. Dữ liệu trình duyệt cũ vẫn giữ để đổi về.`);
                        return { kind: 'ok', text: parts.join(' ') };
                      })
                    }
                  />
                  <ProxyPicker
                    proxies={proxies}
                    disabled={Boolean(busy)}
                    onApply={(proxyIds) => assignProxies(chosenIds, proxyIds)}
                  />
                  <select
                    aria-label="Đặt loại tài khoản"
                    value=""
                    disabled={Boolean(busy)}
                    onChange={(e) => void setService(e.target.value as Service)}
                  >
                    <option value="" disabled>
                      Đặt loại
                    </option>
                    <option value="google">Là Google</option>
                    <option value="facebook">Là Facebook</option>
                  </select>
                  <button type="button" className="button danger" disabled={Boolean(busy)} onClick={deleteAccounts}>
                    Xóa tài khoản
                  </button>
                  <button type="button" className="link" onClick={() => setSelected(new Set())}>
                    Bỏ chọn
                  </button>
                </div>
              )}

              <FilterBar
                filters={filters}
                onChange={setFilters}
                accounts={allAccounts}
                scripts={scripts}
                shown={accounts.length}
                disabled={Boolean(busy)}
                onSelectFirst={(n) => setSelected(new Set(accounts.slice(0, n).map((a) => a.id)))}
                presets={presets}
                onSavePreset={(name) =>
                  run('Đang lưu bộ lọc…', async () => {
                    const { replaced } = await api.savePreset(name, filters);
                    await loadPresets();
                    return {
                      kind: 'ok',
                      text: replaced ? `Đã cập nhật bộ lọc nhanh "${name}".` : `Đã lưu bộ lọc nhanh "${name}".`,
                    };
                  })
                }
                onDeletePreset={(preset) => {
                  if (!confirm(`Xóa bộ lọc nhanh "${preset.name}"?`)) return;
                  void run('Đang xóa bộ lọc…', async () => {
                    await api.deletePreset(preset.id);
                    await loadPresets();
                    return { kind: 'ok', text: `Đã xóa bộ lọc nhanh "${preset.name}".` };
                  });
                }}
              />
              {allAccounts.some((a) => a.service) && (
                <p className="check-all">
                  <button
                    type="button"
                    className="link"
                    disabled={Boolean(busy)}
                    onClick={() => void checkLogin(accounts.filter((a) => a.service).map((a) => a.id))}
                  >
                    Kiểm tra đăng nhập{' '}
                    {accounts.length === allAccounts.length ? 'cả danh sách' : 'các tài khoản đang hiện'}
                  </button>
                </p>
              )}

              <AccountTable
                accounts={accounts}
                proxies={proxies}
                selected={selected}
                disabled={Boolean(busy)}
                onToggle={toggle}
                onSelectMany={(ids, on) =>
                  setSelected((previous) => {
                    const next = new Set(previous);
                    for (const id of ids) {
                      if (on) next.add(id);
                      else next.delete(id);
                    }
                    return next;
                  })
                }
                resetKey={JSON.stringify(filters)}
                onOpen={(id) => openAccounts([id])}
                onClose={(id) => closeAccounts([id])}
                onCopyPassword={copyPassword}
                onLogin={(id) => void login([id])}
                onView={onView}
                script={filters.script}
                scriptLabel={
                  filters.script === 'login'
                    ? 'Đăng nhập'
                    : (scripts.find((x) => x.id === filters.script)?.name ??
                      allAccounts.flatMap((a) => a.runs).find((r) => r.key === filters.script)?.name ??
                      'Script đã xóa')
                }
                now={now}
              />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
