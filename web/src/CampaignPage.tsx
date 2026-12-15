import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type Account,
  type ActivityStatus,
  type Campaign,
  type CampaignStatus,
  type Preset,
  type Proxy,
  type Script,
} from './api.ts';
import type { Notice } from './App.tsx';
import { ago, applyFilters, describeFilters, toFilters, type Filters } from './filters.ts';

const POLL_MS = 2000;
const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

// Trang Lịch chạy đọc khóa này để chọn sẵn chiến dịch vừa tạo.
export const SCHEDULE_PICK_KEY = 'schedule-campaign';

function goSchedule(id: string) {
  sessionStorage.setItem(SCHEDULE_PICK_KEY, id);
  location.hash = 'lich';
}

const campaignStatus: Record<CampaignStatus, string> = {
  draft: 'Đã lưu, chưa chạy',
  running: 'Đang chạy',
  reached: 'Đủ số lần thành công',
  exhausted: 'Hết tài khoản phù hợp',
  stopped: 'Đã dừng',
  interrupted: 'Bị ngắt do backend khởi động lại',
  error: 'Lỗi',
};

const itemStatus: Record<ActivityStatus, string> = {
  ok: 'Thành công',
  failed: 'Lỗi',
  needs_verification: 'Cần xác minh',
  stopped: 'Đã dừng',
};

const runStatus = { waiting: 'Chờ', running: 'Đang chạy', done: 'Xong', failed: 'Lỗi', stopped: 'Đã dừng' } as const;

interface Props {
  accounts: Account[]; // mọi tài khoản, không theo bộ lọc của trang Browser
  filters: Filters; // bộ lọc đang dùng ở trang Browser
  presets: Preset[];
  scripts: Script[];
  maxOpen: number;
  proxies: Proxy[];
  disabled: boolean;
  run: (label: string, action: () => Promise<Notice>) => Promise<boolean>;
  onOpen: (id: string) => void;
  onView: ((id: string) => void) | null;
}

export function CampaignPage(props: Props) {
  const { accounts, presets, scripts, maxOpen, disabled, run } = props;
  const [list, setList] = useState<Campaign[]>([]);
  const [shownId, setShownId] = useState<string | null>(null);
  const [shown, setShown] = useState<Campaign | null>(null);

  const [scriptId, setScriptId] = useState('');
  const [filterSource, setFilterSource] = useState('current'); // "current" hoặc id bộ lọc nhanh
  const [target, setTarget] = useState('30');
  const [batch, setBatch] = useState(String(Math.min(30, maxOpen)));
  const [timeout, setTimeoutMinutes] = useState('10');
  const rotatingProxies = props.proxies.filter((p) => p.rotating);
  const [proxyMode, setProxyMode] = useState<'keep' | 'fill' | 'rotating'>(() =>
    rotatingProxies.length ? 'rotating' : 'keep',
  );
  const [proxyIds, setProxyIds] = useState<ReadonlySet<string>>(() => new Set(rotatingProxies.map((p) => p.id)));
  const chosenProxyIds = rotatingProxies.filter((p) => proxyIds.has(p.id)).map((p) => p.id);
  const [skipManual, setSkipManual] = useState(true);
  const [keepManualOpen, setKeepManualOpen] = useState(true);
  const [name, setName] = useState('');

  const loadList = useCallback(async () => {
    const next = await api.campaigns().catch(() => null);
    if (next) setList(next);
    return next;
  }, []);

  // Danh sách chiến dịch: tải lại liên tục, tự mở chiến dịch đang chạy.
  useEffect(() => {
    let stopped = false;
    let timer: number;
    const tick = async () => {
      const next = await loadList();
      if (!stopped && next) setShownId((id) => id ?? next.find((c) => c.running)?.id ?? next[0]?.id ?? null);
      if (!stopped) timer = window.setTimeout(tick, POLL_MS * 2);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadList]);

  // Tải lại chi tiết khi đổi chiến dịch, khi danh sách báo nó vừa đổi, và liên tục khi đang chạy.
  const summary = list.find((c) => c.id === shownId);
  const summaryKey = summary ? `${summary.status}:${summary.successes}:${summary.tried}` : '';
  useEffect(() => {
    if (!shownId) return setShown(null);
    let stopped = false;
    let timer: number;
    const tick = async () => {
      const doc = await api.campaign(shownId).catch(() => null);
      if (stopped) return;
      setShown(doc);
      if (doc?.running) timer = window.setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [shownId, summaryKey]);

  useEffect(() => {
    if (!scriptId && scripts[0]) setScriptId(scripts[0].id);
  }, [scripts, scriptId]);

  const preset = presets.find((p) => p.id === filterSource);
  const filters = preset ? toFilters(preset.filters) : props.filters;
  const scriptName = (key: string) =>
    key === 'any'
      ? 'Mọi script'
      : key === 'login'
        ? 'Đăng nhập'
        : `Script ${scripts.find((s) => s.id === key)?.name ?? 'đã xóa'}`;
  const matching = applyFilters(accounts, filters, Date.now()).filter(
    (a) => a.browser !== 'open' && a.browser !== 'opening' && !(skipManual && a.manual),
  );
  const running = list.find((c) => c.running);
  const targetNumber = Number(target);
  const batchNumber = Number(batch);
  const timeoutNumber = Number(timeout);
  const valid =
    name.trim() !== '' &&
    scriptId &&
    Number.isInteger(targetNumber) &&
    targetNumber >= 1 &&
    Number.isInteger(batchNumber) &&
    batchNumber >= 1 &&
    batchNumber <= maxOpen &&
    Number.isInteger(timeoutNumber) &&
    timeoutNumber >= 1 &&
    (proxyMode !== 'rotating' || chosenProxyIds.length > 0);
  const manual = accounts.filter((a) => a.manual).sort((a, b) => b.manual!.at.localeCompare(a.manual!.at));

  const body = () => ({
    name: name.trim(),
    scriptId,
    filters,
    target: targetNumber,
    batchSize: batchNumber,
    timeoutMinutes: timeoutNumber,
    proxyMode,
    proxyIds: proxyMode === 'rotating' ? chosenProxyIds : [],
    skipManual,
    keepManualOpen,
  });

  // Lưu cấu hình mà chưa chạy, rồi sang trang Lịch chạy để đặt giờ.
  const saveForSchedule = async () => {
    let id = '';
    const ok = await run('Đang tạo chiến dịch…', async () => {
      ({ id } = await api.startCampaign({ ...body(), start: false }));
      return { kind: 'ok', text: 'Đã tạo chiến dịch. Chọn giờ chạy ở đây.' };
    });
    if (ok) goSchedule(id);
  };

  const rerun = (c: Campaign) =>
    run('Đang bắt đầu chiến dịch…', async () => {
      const { id } = await api.rerunCampaign(c.id);
      setShownId(id);
      await loadList();
      return { kind: 'ok', text: `Đã bắt đầu chiến dịch ${c.name}.` };
    });

  const start = () =>
    run('Đang bắt đầu chiến dịch…', async () => {
      const { id } = await api.startCampaign({
        name: name.trim(),
        scriptId,
        filters,
        target: targetNumber,
        batchSize: batchNumber,
        timeoutMinutes: timeoutNumber,
        proxyMode,
        proxyIds: proxyMode === 'rotating' ? chosenProxyIds : [],
        skipManual,
        keepManualOpen,
      });
      setShownId(id);
      await loadList();
      return { kind: 'ok', text: 'Đã bắt đầu chiến dịch.' };
    });

  const clearManual = (ids: string[]) =>
    run('Đang bỏ đánh dấu…', async () => {
      const { cleared } = await api.clearManual(ids);
      return { kind: 'ok', text: `Đã bỏ đánh dấu cần làm tay cho ${cleared} tài khoản.` };
    });

  return (
    <div className="campaign">
      <section className="panel" aria-labelledby="campaign-new">
        <h2 id="campaign-new">Chiến dịch mới</h2>
        {scripts.length === 0 ? (
          <p className="muted">
            Chưa có script nào. <a href="#script">Viết script</a> trước.
          </p>
        ) : (
          <form
            className="campaign-form"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <label>
              Script
              <select value={scriptId} onChange={(e) => setScriptId(e.target.value)}>
                {scripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Số lần thành công cần đạt
              <input type="number" min={1} value={target} onChange={(e) => setTarget(e.target.value)} />
            </label>
            <label>
              Số browser mỗi lượt
              <input type="number" min={1} max={maxOpen} value={batch} onChange={(e) => setBatch(e.target.value)} />
              <small>Tối đa {maxOpen}, đổi bằng MAX_OPEN trong .env</small>
            </label>
            <label>
              Tối đa mỗi tài khoản (phút)
              <input
                type="number"
                min={1}
                max={240}
                value={timeout}
                onChange={(e) => setTimeoutMinutes(e.target.value)}
              />
            </label>
            <label className="wide">
              Bộ lọc chọn tài khoản
              <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)}>
                <option value="current">Bộ lọc đang dùng ở trang Browser</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    Lọc nhanh: {p.name}
                  </option>
                ))}
              </select>
              <small>
                {describeFilters(filters, scriptName)}. Lúc này có <strong>{matching.length}</strong> tài khoản khớp.
              </small>
            </label>
            <label className="wide">
              Tên chiến dịch
              <input
                type="text"
                maxLength={80}
                required
                placeholder="Bắt buộc, ví dụ: Vote weyoung 7409"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <fieldset className="proxy-mode wide">
              <legend>Proxy mỗi lượt</legend>
              <label className="check">
                <input
                  type="radio"
                  name="proxy-mode"
                  checked={proxyMode === 'rotating'}
                  disabled={rotatingProxies.length === 0}
                  onChange={() => setProxyMode('rotating')}
                />
                Proxy xoay: đầu mỗi lượt gọi API lấy IP mới, rồi gán cho mọi browser trong lượt
              </label>
              {proxyMode === 'rotating' && (
                <div className="proxy-keys">
                  {rotatingProxies.map((p) => (
                    <label key={p.id} className="check">
                      <input
                        type="checkbox"
                        checked={proxyIds.has(p.id)}
                        onChange={() => {
                          const next = new Set(proxyIds);
                          if (!next.delete(p.id)) next.add(p.id);
                          setProxyIds(next);
                        }}
                      />
                      Key xoay {p.address ? `(đang ${p.address})` : '(chưa có IP)'}
                    </label>
                  ))}
                  <small>
                    Chọn nhiều key thì browser trong lượt được chia đều. Chưa tới giờ đổi thì dùng lại IP cũ.
                  </small>
                </div>
              )}
              {rotatingProxies.length === 0 && (
                <small>
                  Chưa có key proxy xoay. Thêm ở trang <a href="#proxy">Proxy</a>.
                </small>
              )}
              <label className="check">
                <input
                  type="radio"
                  name="proxy-mode"
                  checked={proxyMode === 'fill'}
                  disabled={props.proxies.length === 0}
                  onChange={() => setProxyMode('fill')}
                />
                Gán proxy cho tài khoản chưa có proxy (chia đều), tài khoản đã có thì giữ nguyên
              </label>
              <label className="check">
                <input
                  type="radio"
                  name="proxy-mode"
                  checked={proxyMode === 'keep'}
                  onChange={() => setProxyMode('keep')}
                />
                Giữ nguyên proxy đã gán
              </label>
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={skipManual} onChange={(e) => setSkipManual(e.target.checked)} />
              Bỏ qua tài khoản đang cần làm tay
            </label>
            <label className="check wide">
              <input type="checkbox" checked={keepManualOpen} onChange={(e) => setKeepManualOpen(e.target.checked)} />
              Để browser của tài khoản cần làm tay mở sẵn, giữ nguyên trang đang làm dở và IP
            </label>
            {keepManualOpen && (
              <small className="wide muted">
                {Number.isInteger(batchNumber) && maxOpen - batchNumber > 0
                  ? `Tối đa ${maxOpen - batchNumber} browser (MAX_OPEN ${maxOpen} trừ ${batchNumber} browser mỗi lượt), quá thì đóng lại.`
                  : `Không còn chỗ: ${batchNumber} browser mỗi lượt đã bằng MAX_OPEN ${maxOpen}. Giảm số browser mỗi lượt để giữ được browser mở.`}{' '}
                {proxyMode === 'rotating' &&
                  'Key proxy xoay đang có browser để mở sẽ không đổi IP ở các lượt sau cho tới khi đóng browser đó.'}
              </small>
            )}
            <div className="campaign-start">
              <button className="button primary" disabled={disabled || !valid || Boolean(running)}>
                Bắt đầu
              </button>
              <button
                type="button"
                className="button"
                disabled={disabled || !valid}
                onClick={() => void saveForSchedule()}
              >
                Tạo chiến dịch để đặt lịch
              </button>
              {running && <span className="muted">Đang có chiến dịch chạy, chờ xong hoặc dừng nó.</span>}
            </div>
          </form>
        )}
      </section>

      {shown && (
        <CampaignDetail
          campaign={shown}
          disabled={disabled}
          canRun={!running}
          openIds={new Set(accounts.filter((a) => a.browser === 'open').map((a) => a.id))}
          onView={props.onView}
          onRerun={() => void rerun(shown)}
          onSchedule={() => goSchedule(shown.id)}
          onStop={() =>
            run('Đang dừng…', async () => {
              await api.stopCampaign(shown.id);
              await loadList();
              return { kind: 'ok', text: 'Đã dừng chiến dịch. Các browser đang chạy được đóng lại.' };
            })
          }
        />
      )}

      <section className="panel" aria-labelledby="campaign-manual">
        <h2 id="campaign-manual">Cần làm tay {manual.length > 0 && <span className="count">{manual.length}</span>}</h2>
        {manual.length === 0 ? (
          <p className="muted">Không có tài khoản nào cần làm tay.</p>
        ) : (
          <>
            <p className="muted">
              Tài khoản chạy không thành công. Mở browser, bấm Xem để làm tay, xong thì bấm Đã xử lý.
            </p>
            <ul className="manual-list long-list">
              {manual.map((a) => (
                <li key={a.id}>
                  <div>
                    <strong>{a.username}</strong>
                    <small>
                      {a.manual!.reason}. {a.manual!.source}, {ago(new Date(a.manual!.at).getTime(), Date.now())}.
                    </small>
                    <ManualIp account={a} proxies={props.proxies} />
                  </div>
                  <div className="actions">
                    {a.browser === 'open' && props.onView && (
                      <button type="button" className="button lit" onClick={() => props.onView!(a.id)}>
                        Xem
                      </button>
                    )}
                    {a.browser === 'closed' && (
                      <button type="button" className="button" disabled={disabled} onClick={() => props.onOpen(a.id)}>
                        Mở
                      </button>
                    )}
                    <button
                      type="button"
                      className="button"
                      disabled={disabled}
                      onClick={() => void clearManual([a.id])}
                    >
                      Đã xử lý
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="link"
              disabled={disabled}
              onClick={() => {
                if (confirm(`Bỏ đánh dấu cần làm tay cho cả ${manual.length} tài khoản?`))
                  void clearManual(manual.map((a) => a.id));
              }}
            >
              Bỏ đánh dấu tất cả
            </button>
          </>
        )}
      </section>

      {list.length > 0 && (
        <section className="panel" aria-labelledby="campaign-history">
          <h2 id="campaign-history">Các chiến dịch</h2>
          <ul className="campaign-list">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="campaign-pick"
                  aria-pressed={c.id === shownId}
                  onClick={() => setShownId(c.id)}
                >
                  <span className="campaign-name">{c.name}</span>
                  {c.scheduleId && <span className="campaign-by-schedule">Theo lịch</span>}
                  <span>
                    {c.successes}/{c.target} thành công, {campaignStatus[c.status].toLowerCase()}
                  </span>
                  <small className="muted">{timeFormat.format(new Date(c.startedAt))}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// IP lúc chạy không thành công, so với IP browser sẽ dùng khi mở lại.
function ManualIp({ account, proxies }: { account: Account; proxies: Proxy[] }) {
  const { ip } = account.manual!;
  const proxy = proxies.find((p) => p.id === account.proxyId);
  const now = proxy?.check?.ok ? proxy.check.ip : null;
  if (account.browser === 'open')
    return <small className="manual-ip ok">Browser đang mở{ip ? `, IP ${ip}` : ''}: làm tiếp được ngay.</small>;
  if (!ip) return null;
  if (now && now !== ip)
    return (
      <small className="manual-ip warn">
        Lúc chạy dùng IP {ip}, giờ proxy đã đổi sang {now}. Mở lại bằng IP khác, Google hay Facebook có thể hỏi xác minh
        lại.
      </small>
    );
  return (
    <small className="manual-ip">
      Lúc chạy dùng IP {ip}
      {now === ip ? ', vẫn đang là IP của proxy' : ''}.
    </small>
  );
}

function CampaignDetail({
  campaign: c,
  disabled,
  canRun,
  openIds,
  onView,
  onRerun,
  onSchedule,
  onStop,
}: {
  campaign: Campaign;
  disabled: boolean;
  canRun: boolean;
  openIds: ReadonlySet<string>;
  onView: ((id: string) => void) | null;
  onRerun: () => void;
  onSchedule: () => void;
  onStop: () => void;
}) {
  const percent = Math.min(100, Math.round((c.successes / c.target) * 100));
  const items = [...(c.items ?? [])].reverse();
  return (
    <section className="panel" aria-labelledby="campaign-detail">
      <div className="campaign-head">
        <div>
          <h2 id="campaign-detail">{c.name}</h2>
          <p className="muted">
            Chạy script {c.scriptName}, {c.batchSize} browser mỗi lượt. Bộ lọc: {c.filterText}.
          </p>
        </div>
        {c.running ? (
          <button type="button" className="button danger" disabled={disabled} onClick={onStop}>
            Dừng chiến dịch
          </button>
        ) : (
          <div className="actions">
            <button type="button" className="button" disabled={disabled} onClick={onSchedule}>
              Đặt lịch
            </button>
            <button
              type="button"
              className="button"
              disabled={disabled || !canRun}
              title={canRun ? undefined : 'Đang có chiến dịch khác chạy'}
              onClick={onRerun}
            >
              {c.status === 'draft' ? 'Chạy ngay' : 'Chạy lại'}
            </button>
          </div>
        )}
      </div>

      <div className="campaign-progress">
        <div
          className="bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={c.target}
          aria-valuenow={c.successes}
          aria-label="Số lần thành công"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <p>
          <strong>
            {c.successes}/{c.target}
          </strong>{' '}
          lần thành công. {c.rounds.length} lượt, đã thử {c.tried} tài khoản, {c.failed} cần làm tay.
        </p>
        <p className={`campaign-status ${c.status}`}>
          {campaignStatus[c.status]}
          {c.message && c.status !== 'running' ? `: ${c.message}` : ''}
        </p>
      </div>

      {c.rounds.length > 0 && (
        <>
          <h3>Các lượt</h3>
          <ol className="round-list">
            {c.rounds.map((r, index) => (
              <li key={index}>
                <strong>Lượt {index + 1}</strong>
                <span>
                  {r.ok}/{r.size} thành công{r.finishedAt ? '' : ', đang chạy'}
                </span>
                {r.proxyNote && <small>Proxy: {r.proxyNote}</small>}
              </li>
            ))}
          </ol>
        </>
      )}

      {c.current && c.current.length > 0 && (
        <>
          <h3>Lượt {c.rounds.length} đang chạy</h3>
          <ul className="current-list">
            {c.current.map((i) => (
              <li key={i.accountId} className={i.status}>
                <strong>{i.username}</strong>
                <span>{runStatus[i.status]}</span>
                <small>{i.lastLog}</small>
                {openIds.has(i.accountId) && onView && (
                  <button type="button" className="link" onClick={() => onView(i.accountId)}>
                    Xem browser
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {items.length > 0 && (
        <>
          <h3>Kết quả</h3>
          <ol className="activity long-list">
            {items.map((i, index) => (
              <li key={`${i.accountId}-${index}`}>
                <div className="activity-line">
                  <time dateTime={i.at}>{timeFormat.format(new Date(i.at))}</time>
                  <span className="activity-what">{i.username}</span>
                  <span className={`activity-status ${i.status}`}>{itemStatus[i.status]}</span>
                  <span className="muted">lượt {i.round}</span>
                  {i.message && <span className="activity-message">{i.message}</span>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
