import { useRef, useState } from 'react';
import type { Account } from './api.ts';
import { stateLabel } from './Facade.tsx';
import { loginLabel } from './LoginCell.tsx';
import { ServiceMark } from './ServiceMark.tsx';

interface Props {
  accounts: Account[]; // mọi tài khoản
  screen: { ready: boolean; viewUrl: string | null };
  focusedId: string | null; // browser vừa bấm Xem, lấy từ địa chỉ #man-hinh/<id>
  hidden: boolean; // giữ trang trong DOM khi sang trang khác để màn hình không phải kết nối lại
  disabled: boolean;
  onView: (id: string) => void;
  onClose: (id: string) => void;
}

// Browser đang chờ người làm tay xếp lên đầu.
function needsHand(a: Account): boolean {
  return (
    a.login?.status === 'needs_verification' ||
    (a.login?.status === 'logging_in' && Boolean(a.login.message)) ||
    Boolean(a.manual)
  );
}

// Trong trang thì thu màn hình cho vừa khung, không đổi kích thước màn hình thật của máy chủ.
function embedUrl(viewUrl: string): string {
  return viewUrl.replace('resize=remote', 'resize=scale');
}

export function ScreenPage({ accounts, screen, focusedId, hidden, disabled, onView, onClose }: Props) {
  const [search, setSearch] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const query = search.trim().toLowerCase();
  const running = accounts
    .filter((a) => a.browser === 'open' || a.browser === 'opening')
    .sort((a, b) => Number(needsHand(b)) - Number(needsHand(a)) || a.username.localeCompare(b.username));
  const shown = query ? running.filter((a) => a.username.toLowerCase().includes(query)) : running;
  const focused = accounts.find((a) => a.id === focusedId);

  return (
    <div className="screen-page" hidden={hidden}>
      <aside className="screen-list" aria-label="Browser đang mở">
        <p className="screen-count">
          <strong>{running.length}</strong> browser đang mở
        </p>
        {running.length > 6 && (
          <input
            type="search"
            placeholder="Tìm tài khoản"
            aria-label="Tìm browser đang mở"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {running.length === 0 ? (
          <p className="muted">
            Chưa có browser nào đang mở. Mở ở trang <a href="#browser">Browser</a>.
          </p>
        ) : (
          <ul>
            {shown.map((a) => (
              <li key={a.id} className={a.id === focusedId ? 'on' : undefined}>
                <button
                  type="button"
                  className="screen-pick"
                  aria-current={a.id === focusedId ? 'true' : undefined}
                  disabled={a.browser !== 'open'}
                  onClick={() => onView(a.id)}
                >
                  <span className="who-line">
                    <ServiceMark service={a.service} />
                    <span className="screen-name">{a.username}</span>
                  </span>
                  <small className={needsHand(a) ? 'screen-hand' : undefined}>
                    {a.browser === 'opening'
                      ? stateLabel.opening
                      : a.login?.status === 'logging_in' && a.login.message
                        ? a.login.message
                        : a.manual
                          ? `Cần làm tay: ${a.manual.reason}`
                          : a.login
                            ? loginLabel[a.login.status]
                            : stateLabel.open}
                  </small>
                </button>
                <button
                  type="button"
                  className="link screen-close"
                  aria-label={`Đóng ${a.username}`}
                  disabled={disabled || a.browser !== 'open'}
                  onClick={() => onClose(a.id)}
                >
                  Đóng
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="muted">Không có browser nào khớp.</li>}
          </ul>
        )}
      </aside>

      <section className="screen-view" aria-label="Màn hình browser">
        <div className="screen-bar">
          <span>
            {focused ? (
              <>
                Đang xem <strong>{focused.username}</strong>
                {focused.browser !== 'open' && (
                  <span className="muted">, {stateLabel[focused.browser].toLowerCase()}</span>
                )}
              </>
            ) : (
              <span className="muted">Bấm một browser bên trái để đưa cửa sổ của nó lên trước.</span>
            )}
          </span>
          {screen.viewUrl && screen.ready && (
            <span className="screen-tools">
              <button type="button" className="link" onClick={() => void frame.current?.requestFullscreen()}>
                Toàn màn hình
              </button>
              <a href={screen.viewUrl} target="browser-screen">
                Mở ở tab riêng
              </a>
            </span>
          )}
        </div>
        {!screen.ready ? (
          <p className="screen-empty">
            Chưa có màn hình để hiện browser. Chạy <code>npm run infra</code> trên máy chủ để bật màn hình ảo.
          </p>
        ) : screen.viewUrl ? (
          <iframe
            ref={frame}
            className="screen-frame"
            title="Màn hình browser"
            src={embedUrl(screen.viewUrl)}
            allow="clipboard-read; clipboard-write; fullscreen"
          />
        ) : (
          <p className="screen-empty">
            Browser hiện thẳng trên desktop của máy đang chạy hệ thống. Bấm tên ở danh sách bên trái để đưa cửa sổ đó
            lên trước.
          </p>
        )}
      </section>
    </div>
  );
}
