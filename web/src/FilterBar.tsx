import { useState } from 'react';
import type { Account, Preset, Script } from './api.ts';
import {
  activeFilterCount,
  defaultFilters,
  describeFilters,
  matchesService,
  sameFilters,
  toFilters,
  type Filters,
} from './filters.ts';

const services: { value: Filters['service']; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'google', label: 'Google' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'none', label: 'Chưa phân loại' },
];

interface Props {
  filters: Filters;
  onChange: (next: Filters) => void;
  accounts: Account[]; // mọi tài khoản, để đếm theo loại
  scripts: Script[];
  shown: number;
  disabled: boolean;
  onSelectFirst: (count: number) => void;
  presets: Preset[];
  onSavePreset: (name: string) => Promise<boolean>;
  onDeletePreset: (preset: Preset) => void;
}

export function FilterBar(props: Props) {
  const { filters, onChange, accounts, scripts, shown, disabled, onSelectFirst, presets } = props;
  const [firstCount, setFirstCount] = useState('5');
  const [naming, setNaming] = useState<string | null>(null); // đang đặt tên để lưu bộ lọc nhanh
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });
  // Script đã xóa nhưng vẫn còn trong nhật ký thì vẫn lọc được theo tên cũ.
  const known = new Set(scripts.map((s) => s.id));
  const removed = new Map<string, string>();
  for (const account of accounts)
    for (const run of account.runs) if (run.kind === 'script' && !known.has(run.key)) removed.set(run.key, run.name);
  const scriptName = (key: string) =>
    key === 'any'
      ? 'Mọi script'
      : key === 'login'
        ? 'Đăng nhập'
        : `Script ${scripts.find((s) => s.id === key)?.name ?? removed.get(key) ?? 'đã xóa'}`;
  const current = presets.find((p) => sameFilters(toFilters(p.filters), filters));
  const needsHours = filters.done !== 'any' && filters.done !== 'never';
  const active = activeFilterCount(filters);
  const first = Number(firstCount);

  return (
    <div className="filter-bar">
      <div className="presets" role="group" aria-label="Bộ lọc nhanh">
        <span className="presets-label">Lọc nhanh</span>
        {presets.length === 0 && naming === null && (
          <span className="muted">Chưa có. Chỉnh bộ lọc bên dưới rồi bấm Lưu bộ lọc đang dùng.</span>
        )}
        {presets.map((preset) => (
          <span key={preset.id} className="preset">
            <button
              type="button"
              className="filter"
              aria-pressed={preset === current}
              title={describeFilters(toFilters(preset.filters), scriptName)}
              onClick={() => onChange(toFilters(preset.filters))}
            >
              {preset.name}
            </button>
            <button
              type="button"
              className="preset-remove"
              aria-label={`Xóa bộ lọc nhanh ${preset.name}`}
              disabled={disabled}
              onClick={() => props.onDeletePreset(preset)}
            >
              ×
            </button>
          </span>
        ))}
        {naming === null ? (
          !current && (
            <button type="button" className="link" disabled={disabled} onClick={() => setNaming('')}>
              Lưu bộ lọc đang dùng
            </button>
          )
        ) : (
          <form
            className="preset-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = naming.trim();
              if (presets.some((p) => p.name === name) && !confirm(`Ghi đè bộ lọc nhanh "${name}"?`)) return;
              if (await props.onSavePreset(name)) setNaming(null);
            }}
          >
            <input
              type="text"
              autoFocus
              maxLength={60}
              placeholder="Tên, ví dụ: Nuôi lại sau 4 giờ"
              aria-label="Tên bộ lọc nhanh"
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
            />
            <button className="button" disabled={disabled || !naming.trim()}>
              Lưu
            </button>
            <button type="button" className="link" onClick={() => setNaming(null)}>
              Hủy
            </button>
          </form>
        )}
      </div>

      <div className="filters" role="group" aria-label="Lọc theo loại tài khoản">
        {services
          .filter((s) => s.value !== 'none' || accounts.some((a) => !a.service))
          .map((s) => (
            <button
              key={s.value}
              type="button"
              className="filter"
              aria-pressed={filters.service === s.value}
              onClick={() => set('service', s.value)}
            >
              {s.label} <span>{accounts.filter((a) => matchesService(a, s.value)).length}</span>
            </button>
          ))}
        <input
          type="search"
          className="filter-search"
          placeholder="Tìm tài khoản, ghi chú"
          aria-label="Tìm tài khoản"
          value={filters.search}
          onChange={(e) => set('search', e.target.value)}
        />
      </div>

      <div className="filter-fields">
        <label>
          Tính lượt chạy theo
          <select value={filters.script} onChange={(e) => set('script', e.target.value)}>
            <option value="any">Mọi script</option>
            <option value="login">Đăng nhập</option>
            {scripts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            {[...removed].map(([key, name]) => (
              <option key={key} value={key}>
                {name} (đã xóa)
              </option>
            ))}
          </select>
        </label>
        <label>
          Chạy xong
          <select value={filters.done} onChange={(e) => set('done', e.target.value as Filters['done'])}>
            <option value="any">Bất kỳ</option>
            <option value="older">Từ … giờ trước</option>
            <option value="ready">Từ … giờ trước, hoặc chưa xong</option>
            <option value="within">Trong … giờ qua</option>
            <option value="never">Chưa xong lần nào</option>
          </select>
        </label>
        {needsHours && (
          <label>
            Số giờ
            <input
              type="number"
              className="narrow"
              min={0}
              step={0.5}
              value={filters.hours}
              onChange={(e) => set('hours', Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
        )}
        <label>
          Lần chạy gần nhất
          <select value={filters.last} onChange={(e) => set('last', e.target.value as Filters['last'])}>
            <option value="any">Bất kỳ</option>
            <option value="ok">Xong</option>
            <option value="failed">Lỗi, dừng hoặc cần xác minh</option>
          </select>
        </label>
        <label>
          Đăng nhập
          <select value={filters.login} onChange={(e) => set('login', e.target.value as Filters['login'])}>
            <option value="all">Bất kỳ</option>
            <option value="logged_in">Đã đăng nhập</option>
            <option value="not">Chưa đăng nhập</option>
            <option value="needs_verification">Cần xác minh</option>
            <option value="failed">Đăng nhập lỗi</option>
          </select>
        </label>
        <label>
          Browser
          <select value={filters.browser} onChange={(e) => set('browser', e.target.value as Filters['browser'])}>
            <option value="all">Bất kỳ</option>
            <option value="open">Đang mở</option>
            <option value="closed">Đang đóng</option>
            <option value="none">Chưa tạo</option>
          </select>
        </label>
        <label>
          Làm tay
          <select value={filters.manual} onChange={(e) => set('manual', e.target.value as Filters['manual'])}>
            <option value="all">Bất kỳ</option>
            <option value="yes">Cần làm tay</option>
            <option value="no">Không cần làm tay</option>
          </select>
        </label>
        <label>
          Sắp xếp
          <select value={filters.sort} onChange={(e) => set('sort', e.target.value as Filters['sort'])}>
            <option value="default">Theo thứ tự thêm</option>
            <option value="fewest">Chạy ít lần nhất</option>
            <option value="fewestOk">Xong ít lần nhất</option>
            <option value="most">Chạy nhiều lần nhất</option>
            <option value="oldest">Lâu chưa chạy nhất</option>
            <option value="newest">Mới chạy gần đây</option>
          </select>
        </label>
      </div>

      <div className="filter-summary">
        <span>
          Đang hiện {shown}/{accounts.length} tài khoản
          <small className="filter-describe">{describeFilters(filters, scriptName)}</small>
        </span>
        <form
          className="random"
          onSubmit={(e) => {
            e.preventDefault();
            onSelectFirst(first);
          }}
        >
          <button className="button" disabled={disabled || shown === 0 || !Number.isInteger(first) || first < 1}>
            Chọn
          </button>
          <input
            type="number"
            min={1}
            value={firstCount}
            onChange={(e) => setFirstCount(e.target.value)}
            aria-label="Số tài khoản đầu danh sách cần chọn"
          />
          <span>tài khoản đầu danh sách</span>
        </form>
        {(active > 0 || filters.sort !== 'default' || filters.script !== 'any') && (
          <button
            type="button"
            className="link"
            onClick={() => onChange({ ...defaultFilters, service: filters.service, hours: filters.hours })}
          >
            Bỏ lọc{active > 0 && ` (${active})`}
          </button>
        )}
      </div>
    </div>
  );
}
