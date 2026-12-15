import type { Account, Proxy } from './api.ts';
import { stateLabel } from './Facade.tsx';
import { Fragment, useState } from 'react';
import { FingerprintPanel, LoginCell, osName } from './LoginCell.tsx';
import { ServiceMark } from './ServiceMark.tsx';
import { ActivityLog } from './ActivityLog.tsx';
import { ago, statOf, type Stat } from './filters.ts';
import { Pager, usePage, usePageSize } from './Pager.tsx';

interface Props {
  accounts: Account[];
  proxies: Proxy[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (id: string) => void;
  onSelectMany: (ids: string[], on: boolean) => void; // ô chọn ở tiêu đề: cả trang đang xem
  resetKey: string; // đổi thì về trang đầu
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  onCopyPassword: (id: string, username: string) => void;
  onLogin: (id: string) => void;
  onView: ((id: string) => void) | null; // null: chưa có màn hình để hiện browser
  script: string; // script đang chọn ở bộ lọc, để cột Lượt chạy tính theo đó
  scriptLabel: string;
  now: number;
}

function StatLines({ stat, now }: { stat: Stat; now: number }) {
  return (
    <>
      <small>{stat.lastOkAt === null ? 'Chưa xong lần nào' : `Xong ${ago(stat.lastOkAt, now)}`}</small>
      {stat.lastStatus !== 'ok' && stat.lastStatus !== null && (
        <small className="runs-failed">Lần gần nhất không xong</small>
      )}
    </>
  );
}

// Lượt chạy tính riêng cho từng script. Chọn "Mọi script" thì liệt kê từng script một.
function RunCell({ account, script, now }: { account: Account; script: string; now: number }) {
  if (script === 'any') {
    const rows = account.runs.filter((r) => r.kind === 'script').sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    if (rows.length === 0) return <span className="muted">Chưa chạy script nào</span>;
    return (
      <ul className="runs-list">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="runs-count">
              <span className="runs-name">{row.name}</span> {row.count} lần, {row.ok} xong
            </span>
            <StatLines stat={statOf(account, row.key)} now={now} />
          </li>
        ))}
      </ul>
    );
  }
  const stat = statOf(account, script);
  if (stat.count === 0) return <span className="muted">Chưa chạy</span>;
  return (
    <>
      <span className="runs-count">
        {stat.count} lần, {stat.ok} xong
      </span>
      <StatLines stat={stat} now={now} />
    </>
  );
}

export function AccountTable(props: Props) {
  const { accounts, selected, disabled } = props;
  const [size, setSize] = usePageSize('accounts');
  const [page, setPage, last] = usePage(accounts.length, size, props.resetKey);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [logs, setLogs] = useState<ReadonlySet<string>>(new Set());
  const flip = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  if (accounts.length === 0) {
    return (
      <p className="empty">
        Chưa có tài khoản nào. <a href="#them">Thêm tài khoản</a> để bắt đầu.
      </p>
    );
  }
  const addressOf = new Map(props.proxies.map((p) => [p.id, p.address]));
  const rows = accounts.slice(page * size, (page + 1) * size);
  const allOnPage = rows.every((a) => selected.has(a.id));
  const pager = (
    <Pager
      total={accounts.length}
      page={page}
      last={last}
      size={size}
      label="tài khoản"
      onPage={setPage}
      onSize={setSize}
    />
  );
  return (
    <>
      {pager}
      <div className="table-scroll fixed-head">
        <table>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label={rows.length < accounts.length ? 'Chọn cả trang này' : 'Chọn tất cả'}
                  checked={allOnPage}
                  onChange={() =>
                    props.onSelectMany(
                      rows.map((a) => a.id),
                      !allOnPage,
                    )
                  }
                />
              </th>
              <th>Tài khoản</th>
              <th>Đăng nhập</th>
              <th>Browser</th>
              <th>Proxy</th>
              <th>
                Lượt chạy
                {props.script !== 'any' && <small className="th-note">{props.scriptLabel}</small>}
              </th>
              <th>
                <span className="visually-hidden">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((account) => (
              <Fragment key={account.id}>
                <tr className={selected.has(account.id) ? 'selected' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${account.username}`}
                      checked={selected.has(account.id)}
                      onChange={() => props.onToggle(account.id)}
                    />
                  </td>
                  <td className="who">
                    <span className="who-line">
                      <ServiceMark service={account.service} />
                      {account.username}
                    </span>
                    {account.note && <small>{account.note}</small>}
                    {account.manual && (
                      <small className="manual-badge" title={`${account.manual.reason}. ${account.manual.source}`}>
                        Cần làm tay
                      </small>
                    )}
                  </td>
                  <td className="login-cell">
                    <LoginCell account={account} onView={props.onView} />
                  </td>
                  <td>
                    {account.browser === 'open' && props.onView ? (
                      <button
                        type="button"
                        className="status status-view"
                        title={`Xem browser ${account.username}`}
                        onClick={() => props.onView!(account.id)}
                      >
                        <i className={`pane ${account.browser}`} aria-hidden="true" />
                        {stateLabel[account.browser]}
                      </button>
                    ) : (
                      <span className="status">
                        <i className={`pane ${account.browser}`} aria-hidden="true" />
                        {stateLabel[account.browser]}
                      </span>
                    )}
                    {account.lastOpenedAt && (
                      <small className="opened">Mở {ago(new Date(account.lastOpenedAt).getTime(), props.now)}</small>
                    )}
                    {account.engine === 'chrome' && <small className="engine">Google Chrome</small>}
                    {account.fingerprint && (
                      <button
                        type="button"
                        className="engine fp-toggle"
                        aria-expanded={expanded.has(account.id)}
                        aria-controls={`fp-${account.id}`}
                        onClick={() => setExpanded(flip(expanded, account.id))}
                      >
                        Fingerprint, {osName[account.fingerprint.os]}
                      </button>
                    )}
                  </td>
                  <td className="proxy-cell">
                    {account.proxyId ? addressOf.get(account.proxyId) : <span className="muted">Không dùng</span>}
                    {account.proxyPending && <small>Đóng rồi mở lại để đổi</small>}
                  </td>
                  <td className="runs">
                    <RunCell account={account} script={props.script} now={props.now} />
                    <button
                      type="button"
                      className="fp-toggle"
                      aria-expanded={logs.has(account.id)}
                      aria-controls={`log-${account.id}`}
                      onClick={() => setLogs(flip(logs, account.id))}
                    >
                      Nhật ký
                    </button>
                  </td>
                  <td className="actions">
                    {account.service && account.browser !== 'open' && account.browser !== 'opening' && (
                      <button
                        type="button"
                        className="button"
                        disabled={disabled || account.login?.status === 'logging_in'}
                        onClick={() => props.onLogin(account.id)}
                      >
                        Đăng nhập
                      </button>
                    )}
                    {account.browser === 'closed' && (
                      <button
                        type="button"
                        className="button"
                        disabled={disabled}
                        onClick={() => props.onOpen(account.id)}
                      >
                        Mở
                      </button>
                    )}
                    {account.browser === 'open' && props.onView && (
                      <button type="button" className="button lit" onClick={() => props.onView!(account.id)}>
                        Xem
                      </button>
                    )}
                    {account.browser === 'open' && (
                      <button
                        type="button"
                        className="button"
                        disabled={disabled}
                        onClick={() => props.onClose(account.id)}
                      >
                        Đóng
                      </button>
                    )}
                    {account.hasPassword && (
                      <button
                        type="button"
                        className="link copy"
                        disabled={disabled}
                        onClick={() => props.onCopyPassword(account.id, account.username)}
                      >
                        Chép mật khẩu
                      </button>
                    )}
                  </td>
                </tr>
                {expanded.has(account.id) && (
                  <tr className="fp-row" id={`fp-${account.id}`}>
                    <td />
                    <td colSpan={6}>
                      <FingerprintPanel account={account} />
                    </td>
                  </tr>
                )}
                {logs.has(account.id) && (
                  <tr className="fp-row" id={`log-${account.id}`}>
                    <td />
                    <td colSpan={6}>
                      <ActivityLog accountId={account.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {pager}
    </>
  );
}
