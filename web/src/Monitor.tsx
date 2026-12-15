import { useEffect, useState } from 'react';
import { api, type Metrics } from './api.ts';
import { TimeChart } from './TimeChart.tsx';

const POLL_MS = 5000;
const GB = 1024 ** 3;
const MB = 1024 ** 2;
const ranges = [5, 15, 60];

const number = (value: number, digits = 1) => value.toLocaleString('vi-VN', { maximumFractionDigits: digits });
const gigabytes = (bytes: number) => `${number(bytes / GB)} GB`;
const size = (bytes: number) => (bytes >= GB ? gigabytes(bytes) : `${number(bytes / MB, 0)} MB`);
const percent = (value: number) => `${number(value, value < 10 ? 1 : 0)}%`;
const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });

function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'dưới 1 phút';
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ ${minutes % 60} phút`;
  return `${Math.floor(hours / 24)} ngày ${hours % 24} giờ`;
}

// Các mốc tròn trên trục RAM, khoảng 3-4 mốc.
function memoryTicks(totalGb: number): number[] {
  const step = [1, 2, 4, 8, 16, 32, 64, 128].find((s) => totalGb / s <= 4) ?? 256;
  return Array.from({ length: Math.floor(totalGb / step) + 1 }, (_, i) => i * step);
}

interface Props {
  disabled: boolean;
  maxOpen: number;
  onClose: (accountId: string) => Promise<boolean>;
  onView: ((accountId: string) => void) | null;
}

export function Monitor({ disabled, maxOpen, onClose, onView }: Props) {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState('');
  const [range, setRange] = useState(5);

  async function load() {
    try {
      setMetrics(await api.metrics());
      setError('');
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  if (!metrics) return <p className={error ? 'notice error' : 'empty'}>{error || 'Đang đo…'}</p>;

  const { history, memory, disk, room } = metrics;
  const to = history.at(-1)?.time ?? Date.now();
  const from = to - range * 60_000;
  const visible = history.filter((s) => s.time >= from);
  const byMinute = [...new Map(visible.map((s) => [Math.floor(s.time / 60_000), s])).values()].reverse();
  const browsers = [...metrics.browsers].sort((a, b) => b.memory - a.memory);
  const heaviest = browsers[0]?.memory ?? 1;
  const browserTotal = browsers.reduce((sum, b) => sum + b.memory, 0);
  const diskUsed = disk.total - disk.available;
  const diskPercent = (100 * diskUsed) / disk.total;

  return (
    <div className="monitor">
      {error && <p className="notice error">Số liệu dừng cập nhật. {error}</p>}

      <section className="room" aria-label="Sức chứa">
        <p className="room-count">{room.count}</p>
        <div>
          <h2>{room.count > 0 ? 'browser có thể mở thêm' : 'Không nên mở thêm browser'}</h2>
          <p>
            {room.limitedBy === 'memory'
              ? `Ước tính theo ${gigabytes(memory.available)} RAM còn trống, chừa lại 1 GB cho hệ thống.`
              : `Theo giới hạn ${maxOpen} browser cùng lúc. RAM còn trống ${gigabytes(memory.available)}.`}
          </p>
        </div>
        <dl>
          <div>
            <dt>Ổ đĩa còn trống</dt>
            <dd>{gigabytes(disk.available)}</dd>
            <dd className="meter" role="img" aria-label={`Ổ đĩa đã dùng ${percent(diskPercent)}`}>
              <span className={diskPercent >= 90 ? 'high' : undefined} style={{ width: `${diskPercent}%` }} />
            </dd>
          </div>
          <div>
            <dt>Máy đã chạy</dt>
            <dd>{duration(metrics.uptimeSeconds)}</dd>
          </div>
        </dl>
      </section>

      <div className="range" role="group" aria-label="Khoảng thời gian">
        {ranges.map((minutes) => (
          <button key={minutes} type="button" aria-pressed={range === minutes} onClick={() => setRange(minutes)}>
            {minutes} phút
          </button>
        ))}
      </div>

      <div className="charts">
        <TimeChart
          title={`CPU, ${metrics.cores} nhân`}
          points={visible.map((s) => ({ time: s.time, value: s.cpu }))}
          {...{ from, to }}
          max={100}
          ticks={[0, 25, 50, 75, 100]}
          format={percent}
          formatTick={(v) => `${v}%`}
        />
        <TimeChart
          title={`RAM đang dùng, tổng ${gigabytes(memory.total)}`}
          points={visible.map((s) => ({ time: s.time, value: s.memUsed / GB }))}
          {...{ from, to }}
          max={memory.total / GB}
          ticks={memoryTicks(memory.total / GB)}
          format={(v) => `${number(v)} GB`}
          formatTick={(v) => `${v} GB`}
        />
      </div>
      <details>
        <summary>Xem số liệu dạng bảng</summary>
        <table className="numbers">
          <thead>
            <tr>
              <th>Lúc</th>
              <th>CPU</th>
              <th>RAM đang dùng</th>
            </tr>
          </thead>
          <tbody>
            {byMinute.map((s) => (
              <tr key={s.time}>
                <td>{clock.format(s.time)}</td>
                <td>{percent(s.cpu)}</td>
                <td>{gigabytes(s.memUsed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <section aria-labelledby="usage-title">
        <h2 id="usage-title">Browser đang chạy</h2>
        {browsers.length === 0 ? (
          <p className="empty">
            Chưa có browser nào đang mở. Mở ở trang <a href="#browser">Browser</a>.
          </p>
        ) : (
          <>
            <p className="muted">
              {browsers.length} browser dùng tổng cộng {size(browserTotal)} RAM.
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tài khoản</th>
                    <th>RAM</th>
                    <th>CPU</th>
                    <th>Tiến trình</th>
                    <th>Đã mở</th>
                    <th>
                      <span className="visually-hidden">Thao tác</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {browsers.map((b) => (
                    <tr key={b.accountId ?? b.username}>
                      <td className="who">
                        {b.accountId && onView ? (
                          <button
                            type="button"
                            className="link"
                            title="Xem browser"
                            onClick={() => onView(b.accountId!)}
                          >
                            {b.username}
                          </button>
                        ) : (
                          b.username
                        )}
                      </td>
                      <td className="usage">
                        <span className="bar" style={{ width: `${(60 * b.memory) / heaviest}%` }} />
                        {size(b.memory)}
                      </td>
                      <td className="when">{b.cpu === null ? 'Đang đo' : percent(b.cpu)}</td>
                      <td className="when">{b.processes}</td>
                      <td className="when">{duration((Date.now() - b.startedAt) / 1000)}</td>
                      <td className="actions">
                        {b.accountId && onView && (
                          <button type="button" className="button lit" onClick={() => onView(b.accountId!)}>
                            Xem
                          </button>
                        )}
                        {b.accountId && (
                          <button
                            type="button"
                            className="button"
                            aria-label={`Đóng ${b.username}`}
                            disabled={disabled}
                            onClick={() => void onClose(b.accountId!).then(load)}
                          >
                            Đóng
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
