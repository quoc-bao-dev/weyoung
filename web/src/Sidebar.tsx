import type { AppState } from './api.ts';
import { Facade } from './Facade.tsx';

const pages = {
  browser: 'Browser',
  'man-hinh': 'Màn hình',
  them: 'Thêm tài khoản',
  proxy: 'Proxy',
  script: 'Script',
  'chien-dich': 'Chiến dịch',
  lich: 'Lịch chạy',
  'nhat-ky': 'Nhật ký',
  'giam-sat': 'Giám sát',
} as const;
export type Page = keyof typeof pages;

// Browser đang xem ở trang Màn hình: #man-hinh/<id tài khoản>.
export function viewedFromHash(): string | null {
  const [name, id] = location.hash.slice(1).split('/');
  return name === 'man-hinh' && id ? decodeURIComponent(id) : null;
}

export function pageFromHash(): Page {
  const name = location.hash.slice(1).split('/')[0]!;
  return Object.hasOwn(pages, name) ? (name as Page) : 'browser';
}

const icons: Record<Page, string> = {
  browser: 'M3 4h18v16H3zM3 9h18M6.5 6.5h.01M9.5 6.5h.01',
  'man-hinh': 'M3 4h18v12H3zM8 20h8M12 16v4',
  them: 'M12 5v14M5 12h14',
  proxy: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  script: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  'chien-dich': 'M4 20V4M4 5h13l-2.5 4L17 13H4',
  lich: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M12 13v3l2 1',
  'nhat-ky': 'M6 3h9l4 4v14H6zM9 10h7M9 14h7M9 18h4',
  'giam-sat': 'M3 13h4l3-8 4 14 3-6h4',
};

interface Props {
  page: Page;
  state: AppState;
  openCount: number;
  selected: ReadonlySet<string>;
  onPick: (id: string) => void;
  onView: ((id: string) => void) | null; // null: chưa có màn hình để hiện browser
}

const OPEN_LIST_MAX = 8;

export function Sidebar({ page, state, openCount, selected, onPick, onView }: Props) {
  const { accounts, maxOpen, screen, load } = state;
  const running = accounts.filter((a) => a.browser === 'open' || a.browser === 'opening');
  return (
    <aside className="sidebar">
      <p className="brand">Quản lý browser</p>

      <nav aria-label="Trang">
        {(Object.keys(pages) as Page[]).map((name) => (
          <a key={name} href={`#${name}`} aria-current={page === name ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={icons[name]} />
            </svg>
            {pages[name]}
          </a>
        ))}
      </nav>

      <div className="tower">
        <p>
          <strong>{openCount}</strong> đang mở, tối đa {maxOpen}
        </p>
        {running.length > 0 && (
          <ul className="open-list" aria-label="Browser đang mở, bấm để xem">
            {running.slice(0, OPEN_LIST_MAX).map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={!onView || a.browser !== 'open'}
                  title={onView ? `Xem ${a.username}` : 'Chưa có màn hình để xem'}
                  onClick={() => onView?.(a.id)}
                >
                  <i className={`pane ${a.browser}`} aria-hidden="true" />
                  <span>{a.username}</span>
                </button>
              </li>
            ))}
            {running.length > OPEN_LIST_MAX && (
              <li>
                <a href="#man-hinh">và {running.length - OPEN_LIST_MAX} browser khác</a>
              </li>
            )}
          </ul>
        )}
        <Facade accounts={accounts} selected={selected} onToggle={onPick} />
      </div>

      <div className="sidebar-foot">
        {load && (
          <a className="mini-load" href="#giam-sat" title="Xem chi tiết ở trang Giám sát">
            <MiniLoad label="CPU" value={load.cpu} />
            <MiniLoad label="RAM" value={load.memory} />
          </a>
        )}
        {screen.ready && page !== 'man-hinh' && (
          <a className="button on-night" href="#man-hinh">
            Xem màn hình
          </a>
        )}
      </div>
    </aside>
  );
}

function MiniLoad({ label, value }: { label: string; value: number }) {
  return (
    <span className="mini-row">
      <span>{label}</span>
      <span className="mini-track">
        <span className={value >= 90 ? 'high' : undefined} style={{ width: `${value}%` }} />
      </span>
      <span>{Math.round(value)}%</span>
    </span>
  );
}
