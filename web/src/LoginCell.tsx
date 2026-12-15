import type { Account, LoginStatus } from './api.ts';

export const loginLabel: Record<LoginStatus, string> = {
  logged_in: 'Đã đăng nhập',
  logged_out: 'Chưa đăng nhập',
  needs_verification: 'Cần xác minh',
  failed: 'Đăng nhập lỗi',
  logging_in: 'Đang đăng nhập…',
};

const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export function LoginCell({ account, onView }: { account: Account; onView?: ((id: string) => void) | null }) {
  if (!account.service) return <span className="muted">Chưa phân loại</span>;
  if (!account.login) return <span className="muted">Chưa kiểm tra</span>;
  const { status, message, at } = account.login;
  // Đang chờ người giải captcha, xác minh: bấm để xem ngay browser đó.
  const waiting = status === 'needs_verification' || (status === 'logging_in' && Boolean(message));
  const canView = waiting && account.browser === 'open' && onView;
  return (
    <span className={`login ${status}`}>
      <span className="login-status">{loginLabel[status]}</span>
      <small title={message}>
        {status === 'needs_verification' && !canView ? 'Mở browser rồi bấm Xem để làm tay. ' : ''}
        {message && message !== loginLabel[status] ? `${message}, ` : ''}
        {timeFormat.format(new Date(at))}
      </small>
      {canView && (
        <button type="button" className="link view-now" onClick={() => onView(account.id)}>
          Xem để làm tay
        </button>
      )}
    </span>
  );
}

const osLabel = { windows: 'Windows', macos: 'macOS', linux: 'Linux' } as const;

// Fingerprint của browser: cấu hình đã đặt, và giá trị trang web thấy ở lần đăng nhập gần nhất.
export function FingerprintPanel({ account }: { account: Account }) {
  const fp = account.fingerprint;
  if (!fp) return null;
  const seen = fp.observed;
  const rows: [string, string | number | null | undefined][] = [
    ['Hệ điều hành', osLabel[fp.os]],
    ['Mã fingerprint', fp.seed],
    ['Múi giờ', fp.timezone ?? 'Theo máy chủ'],
    ...(seen
      ? ([
          ['CPU', seen.cores ? `${seen.cores} nhân` : null],
          ['RAM', seen.memory ? `${seen.memory} GB` : null],
          ['Màn hình', seen.screen],
          ['Ngôn ngữ', seen.languages],
          ['Card đồ họa', seen.webgl ?? 'Không có WebGL'],
          ['User-Agent', seen.userAgent],
        ] as [string, string | number | null | undefined][])
      : []),
  ];
  return (
    <div className="fingerprint">
      <dl>
        {rows
          .filter(([, value]) => value !== null && value !== undefined && value !== '')
          .map(([key, value]) => (
            <div key={key} className={key === 'User-Agent' ? 'wide' : undefined}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <p className="muted">
        {seen
          ? `Trang web thấy các giá trị này lúc ${timeFormat.format(new Date(seen.at))}, ở lần đăng nhập gần nhất.`
          : 'CPU, RAM, màn hình và User-Agent hiện sau lần đăng nhập đầu tiên.'}
      </p>
    </div>
  );
}

export const osName = osLabel;
