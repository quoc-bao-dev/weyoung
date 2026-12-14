import type { Account } from './api.ts';

export const stateLabel = {
  none: 'Chưa có browser',
  closed: 'Đã đóng',
  opening: 'Đang bật…',
  open: 'Đang mở',
} as const;

interface Props {
  accounts: Account[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

// Mỗi tài khoản là một ô cửa sổ, sáng đèn khi browser đang mở. Bấm vào để chọn.
export function Facade({ accounts, selected, onToggle }: Props) {
  if (accounts.length === 0) return null;
  return (
    <div className="facade" role="group" aria-label="Chọn nhanh theo browser">
      {accounts.map((account) => (
        <button
          key={account.id}
          type="button"
          className={`pane ${account.browser}`}
          aria-pressed={selected.has(account.id)}
          aria-label={`${account.username}, ${stateLabel[account.browser]}`}
          title={`${account.username}: ${stateLabel[account.browser]}`}
          onClick={() => onToggle(account.id)}
        />
      ))}
    </div>
  );
}
