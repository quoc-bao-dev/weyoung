import { useState } from 'react';

const choices = {
  'fingerprint:windows': 'Fingerprint, Windows',
  'fingerprint:macos': 'Fingerprint, macOS',
  'fingerprint:linux': 'Fingerprint, Linux',
  chrome: 'Google Chrome',
} as const;

interface Props {
  disabled: boolean;
  onApply: (engine: string, platform?: string) => void;
}

// Đổi trình duyệt cho các tài khoản đang chọn ở trang Browser.
export function EnginePicker({ disabled, onApply }: Props) {
  const [choice, setChoice] = useState('');
  return (
    <span className="picker">
      <select
        aria-label="Trình duyệt cho các tài khoản đã chọn"
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
      >
        <option value="" disabled>
          Chọn trình duyệt
        </option>
        {Object.entries(choices).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="button"
        disabled={disabled || !choice}
        onClick={() => {
          const [engine, platform] = choice.split(':');
          onApply(engine!, platform);
        }}
      >
        Đổi trình duyệt
      </button>
    </span>
  );
}
