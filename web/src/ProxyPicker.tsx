import { useState } from 'react';
import type { Proxy } from './api.ts';

interface Props {
  proxies: Proxy[];
  disabled: boolean;
  onApply: (proxyIds: string[]) => void;
}

// Đặt nhanh proxy cho các tài khoản đang chọn ở trang Browser.
export function ProxyPicker({ proxies, disabled, onApply }: Props) {
  const [choice, setChoice] = useState('');
  if (proxies.length === 0) return <a href="#proxy">Thêm proxy</a>;
  const valid = ['none', 'spread'].includes(choice) || proxies.some((p) => p.id === choice);
  return (
    <span className="picker">
      <select
        aria-label="Proxy cho các tài khoản đã chọn"
        value={valid ? choice : ''}
        onChange={(e) => setChoice(e.target.value)}
      >
        <option value="" disabled>
          Chọn proxy
        </option>
        <option value="none">Không dùng proxy</option>
        {proxies.length > 1 && <option value="spread">Chia đều {proxies.length} proxy</option>}
        {proxies.map((p) => (
          <option key={p.id} value={p.id}>
            {p.address} {p.username && `(${p.username})`}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="button"
        disabled={disabled || !valid}
        onClick={() => onApply(choice === 'none' ? [] : choice === 'spread' ? proxies.map((p) => p.id) : [choice])}
      >
        Đặt proxy
      </button>
    </span>
  );
}
