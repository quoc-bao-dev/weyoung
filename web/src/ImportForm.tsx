import { useState } from 'react';
import type { Service } from './api.ts';
import { ServiceMark } from './ServiceMark.tsx';

interface Props {
  disabled: boolean;
  onSave: (text: string, service: Service) => Promise<boolean>;
}

export function ImportForm({ disabled, onSave }: Props) {
  const [text, setText] = useState('');
  const [service, setService] = useState<Service | ''>('');
  const lineCount = text.split('\n').filter((line) => line.trim()).length;

  return (
    <form
      className="import"
      onSubmit={async (event) => {
        event.preventDefault();
        if (service && (await onSave(text, service))) setText('');
      }}
    >
      <fieldset className="service-choice">
        <legend>Loại tài khoản</legend>
        {(['google', 'facebook'] as const).map((value) => (
          <label key={value} className={service === value ? 'on' : undefined}>
            <input
              type="radio"
              name="service"
              value={value}
              checked={service === value}
              onChange={() => setService(value)}
            />
            <ServiceMark service={value} decorative />
            {value === 'google' ? 'Google' : 'Facebook'}
          </label>
        ))}
      </fieldset>
      <label htmlFor="account-list">Danh sách tài khoản</label>
      <p id="account-help">
        Mỗi dòng một tài khoản, ngăn bằng dấu <code>|</code>. Mật khẩu và ghi chú có thể bỏ trống. Dán thẳng từ Excel
        cũng được.
      </p>
      <textarea
        id="account-list"
        aria-describedby="account-help"
        rows={16}
        spellCheck={false}
        autoCapitalize="off"
        placeholder={'tài khoản | mật khẩu | ghi chú\nlan@example.com | mk123 | Shop Lan\nminh.sale'}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button className="button primary" disabled={disabled || lineCount === 0 || !service}>
        {service
          ? `Lưu ${lineCount > 0 ? `${lineCount} ` : ''}tài khoản ${service === 'google' ? 'Google' : 'Facebook'}`
          : 'Chọn loại tài khoản ở trên'}
      </button>
      <p>Nhập lại tài khoản đã có (cùng loại) sẽ cập nhật mật khẩu và ghi chú, browser giữ nguyên.</p>
    </form>
  );
}
