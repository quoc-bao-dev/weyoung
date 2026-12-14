import { useEffect, useState } from 'react';
import { api, type Activity, type ActivityStatus } from './api.ts';

const REFRESH_MS = 5000;
const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });

const statusLabel: Record<ActivityStatus, string> = {
  ok: 'Xong',
  failed: 'Lỗi',
  stopped: 'Đã dừng',
  needs_verification: 'Cần xác minh',
};

function title(item: Activity): string {
  switch (item.kind) {
    case 'open':
      return 'Mở browser';
    case 'close':
      return 'Đóng browser';
    case 'login':
      return 'Đăng nhập';
    case 'script':
      return `Script ${item.name ?? ''}`.trim();
  }
}

function duration(item: Activity): string | null {
  if (!item.startedAt) return null;
  const seconds = Math.round((new Date(item.at).getTime() - new Date(item.startedAt).getTime()) / 1000);
  return seconds < 60 ? `${seconds} giây` : `${Math.floor(seconds / 60)} phút ${seconds % 60} giây`;
}

// Nhật ký làm việc của một browser, mới nhất trước. Tự tải lại khi đang mở.
export function ActivityLog({ accountId }: { accountId: string }) {
  const [items, setItems] = useState<Activity[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stopped = false;
    let timer: number;
    const load = async () => {
      try {
        const list = await api.activities(accountId);
        if (!stopped) {
          setItems(list);
          setError('');
        }
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped) timer = window.setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [accountId]);

  if (error) return <p className="notice error">{error}</p>;
  if (!items) return <p className="muted">Đang tải nhật ký…</p>;
  if (items.length === 0)
    return (
      <p className="muted">Chưa có hoạt động nào. Nhật ký bắt đầu ghi từ lần mở, đăng nhập hay chạy script tới.</p>
    );

  return (
    <ol className="activity">
      {items.map((item) => {
        const head = (
          <>
            <time dateTime={item.at}>{timeFormat.format(new Date(item.at))}</time>
            <span className="activity-what">{title(item)}</span>
            <span className={`activity-status ${item.status}`}>{statusLabel[item.status]}</span>
            {duration(item) && <span className="muted">{duration(item)}</span>}
            {item.message && <span className="activity-message">{item.message}</span>}
          </>
        );
        return (
          <li key={item.id}>
            {item.logs?.length ? (
              <details>
                <summary>{head}</summary>
                <pre>{item.logs.join('\n')}</pre>
              </details>
            ) : (
              <div className="activity-line">{head}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
