import { useCallback, useEffect, useState } from 'react';
import { api, type Campaign, type Schedule } from './api.ts';
import type { Notice } from './App.tsx';
import { SCHEDULE_PICK_KEY } from './CampaignPage.tsx';

const POLL_MS = 10_000;
const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long' });

const proxyModeText = { keep: 'giữ proxy đã gán', fill: 'gán proxy cho tài khoản chưa có', rotating: 'proxy xoay' };
const resultText = { started: 'Đã chạy', missed: 'Lỡ lịch', error: 'Lỗi' } as const;

const pad = (n: number) => String(n).padStart(2, '0');
// Giá trị cho ô datetime-local, theo giờ máy đang xem.
const localInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function inAnHour(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return localInput(d);
}

function until(iso: string, now: number): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (minutes <= 0) return 'tới giờ';
  if (minutes < 60) return `còn ${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `còn ${hours} giờ ${minutes % 60} phút`;
  return `còn ${Math.floor(hours / 24)} ngày ${hours % 24} giờ`;
}

interface Props {
  disabled: boolean;
  run: (label: string, action: () => Promise<Notice>) => Promise<boolean>;
}

export function SchedulePage({ disabled, run }: Props) {
  const [list, setList] = useState<Schedule[] | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  // Vừa bấm "Tạo chiến dịch để đặt lịch" hoặc "Đặt lịch" ở trang Chiến dịch: chọn sẵn chiến dịch đó.
  const [campaignId, setCampaignId] = useState(() => {
    const picked = sessionStorage.getItem(SCHEDULE_PICK_KEY) ?? '';
    sessionStorage.removeItem(SCHEDULE_PICK_KEY);
    return picked;
  });
  const [runAt, setRunAt] = useState(inAnHour);
  const [repeat, setRepeat] = useState<'once' | 'daily'>('once');
  const [name, setName] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    const [schedules, campaignList] = await Promise.all([api.schedules(), api.campaigns()]);
    setList(schedules);
    setCampaigns(campaignList);
    setNow(Date.now());
    return campaignList;
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: number;
    const tick = async () => {
      const campaignList = await load().catch(() => null);
      if (stopped) return;
      if (campaignList) setCampaignId((id) => id || campaignList[0]?.id || '');
      timer = window.setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [load]);

  const source = campaigns.find((c) => c.id === campaignId);
  const when = runAt ? new Date(runAt) : null;
  const valid = Boolean(source && when && !Number.isNaN(when.getTime()));

  const create = () =>
    run('Đang đặt lịch…', async () => {
      await api.createSchedule({ campaignId, runAt: when!.toISOString(), repeat, name: name.trim() });
      await load();
      setName('');
      return {
        kind: 'ok',
        text:
          repeat === 'daily'
            ? `Đã đặt lịch chạy "${source!.name}" lúc ${pad(when!.getHours())}:${pad(when!.getMinutes())} mỗi ngày.`
            : `Đã đặt lịch chạy "${source!.name}" lúc ${timeFormat.format(when!)}.`,
      };
    });

  const toggle = (s: Schedule) =>
    run(s.enabled ? 'Đang tạm tắt…' : 'Đang bật lại…', async () => {
      await api.setScheduleEnabled(s.id, !s.enabled);
      await load();
      return { kind: 'ok', text: s.enabled ? `Đã tạm tắt lịch "${s.name}".` : `Đã bật lại lịch "${s.name}".` };
    });

  const remove = (s: Schedule) => {
    if (!confirm(`Xóa lịch "${s.name}"? Chiến dịch đã chạy theo lịch này vẫn còn.`)) return;
    void run('Đang xóa…', async () => {
      await api.deleteSchedule(s.id);
      await load();
      return { kind: 'ok', text: `Đã xóa lịch "${s.name}".` };
    });
  };

  return (
    <div className="campaign">
      <section className="panel" aria-labelledby="schedule-new">
        <h2 id="schedule-new">Đặt lịch</h2>
        {campaigns.length === 0 ? (
          <p className="muted">
            Chưa có chiến dịch nào. Tạo và chạy một chiến dịch ở trang <a href="#chien-dich">Chiến dịch</a> trước, rồi
            đặt lịch để chạy lại nó.
          </p>
        ) : (
          <form
            className="campaign-form"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="wide">
              Chiến dịch
              <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status === 'draft' ? 'chưa chạy, tạo' : 'chạy'}{' '}
                    {timeFormat.format(new Date(c.startedAt))})
                  </option>
                ))}
              </select>
              {source && (
                <small>
                  Chạy lại script <strong>{source.scriptName}</strong> tới khi đủ <strong>{source.target}</strong> lần
                  thành công, {source.batchSize} browser mỗi lượt, {proxyModeText[source.proxyMode]}. Bộ lọc:{' '}
                  {source.filterText}.
                </small>
              )}
            </label>
            <label>
              Chạy lúc
              <input type="datetime-local" value={runAt} onChange={(e) => setRunAt(e.target.value)} required />
              {when && !Number.isNaN(when.getTime()) && (
                <small>
                  {weekday.format(when)}, {until(when.toISOString(), Date.now())}
                </small>
              )}
            </label>
            <label>
              Lặp lại
              <select value={repeat} onChange={(e) => setRepeat(e.target.value as 'once' | 'daily')}>
                <option value="once">Một lần</option>
                <option value="daily">Hằng ngày, cùng giờ</option>
              </select>
            </label>
            <label>
              Tên lịch
              <input
                type="text"
                maxLength={80}
                placeholder="Để trống: tên chiến dịch"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="campaign-start">
              <button className="button primary" disabled={disabled || !valid}>
                Đặt lịch
              </button>
              <span className="muted">
                Mỗi lần chỉ chạy một chiến dịch. Tới giờ mà chiến dịch khác đang chạy thì chờ nó xong, trễ quá 1 giờ thì
                bỏ lần đó.
              </span>
            </div>
          </form>
        )}
      </section>

      <section className="panel" aria-labelledby="schedule-list">
        <h2 id="schedule-list">Các lịch</h2>
        {!list ? (
          <p className="muted">Đang tải…</p>
        ) : list.length === 0 ? (
          <p className="muted">Chưa có lịch nào.</p>
        ) : (
          <ul className="schedule-list">
            {list.map((s) => {
              const last = s.history[0];
              return (
                <li key={s.id} className={s.enabled ? undefined : 'off'}>
                  <div className="schedule-main">
                    <strong>{s.name}</strong>
                    <span>
                      {s.running ? (
                        <span className="schedule-tag running">Đang chạy</span>
                      ) : s.waitingSince ? (
                        <span className="schedule-tag waiting">Tới giờ, chờ chiến dịch khác chạy xong</span>
                      ) : s.enabled && s.nextAt ? (
                        <>
                          {s.repeat === 'daily' ? 'Hằng ngày, lần tới ' : 'Chạy lúc '}
                          <strong>{timeFormat.format(new Date(s.nextAt))}</strong>{' '}
                          <span className="muted">({until(s.nextAt, now)})</span>
                        </>
                      ) : (
                        <span className="muted">{s.nextAt ? 'Đang tắt' : 'Đã chạy xong'}</span>
                      )}
                    </span>
                    <small className="muted">
                      {s.config.target} lần thành công, {s.config.batchSize} browser mỗi lượt,{' '}
                      {proxyModeText[s.config.proxyMode]}. Theo chiến dịch "{s.config.name}".
                    </small>
                    {last && (
                      <small className={`schedule-last ${last.result}`}>
                        {resultText[last.result]} lúc {timeFormat.format(new Date(last.at))}
                        {last.message ? `: ${last.message}` : ''}
                        {last.result === 'started' && ' — xem ở trang Chiến dịch'}
                      </small>
                    )}
                  </div>
                  <div className="actions">
                    {(s.nextAt || s.enabled) && (
                      <button type="button" className="button" disabled={disabled} onClick={() => void toggle(s)}>
                        {s.enabled ? 'Tạm tắt' : 'Bật lại'}
                      </button>
                    )}
                    <button type="button" className="button" disabled={disabled} onClick={() => remove(s)}>
                      Xóa
                    </button>
                  </div>
                  {s.history.length > 1 && (
                    <details className="schedule-history">
                      <summary>Các lần trước ({s.history.length})</summary>
                      <ol>
                        {s.history.map((h, i) => (
                          <li key={i} className={`schedule-last ${h.result}`}>
                            {timeFormat.format(new Date(h.dueAt))}: {resultText[h.result]}
                            {h.message ? `, ${h.message}` : ''}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
