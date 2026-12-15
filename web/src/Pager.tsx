import { useEffect, useState } from 'react';

export const PAGE_SIZES = [25, 50, 100, 200, 500];

// Số dòng mỗi trang, nhớ theo từng bảng.
export function usePageSize(key: string, fallback = 50) {
  const [size, setSize] = useState(() => Number(localStorage.getItem(`page-size:${key}`)) || fallback);
  useEffect(() => localStorage.setItem(`page-size:${key}`, String(size)), [key, size]);
  return [size, setSize] as const;
}

// Trang đang xem, về trang đầu khi resetKey đổi (ví dụ đổi bộ lọc), không vượt quá trang cuối.
export function usePage(total: number, size: number, resetKey: string) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [resetKey, size]);
  const last = Math.max(0, Math.ceil(total / size) - 1);
  return [Math.min(page, last), setPage, last] as const;
}

interface Props {
  total: number;
  page: number;
  last: number;
  size: number;
  label: string; // tên thứ đang đếm, ví dụ "tài khoản"
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function Pager({ total, page, last, size, label, onPage, onSize }: Props) {
  if (total <= PAGE_SIZES[0]!) return null;
  const from = page * size + 1;
  const to = Math.min(total, from + size - 1);
  return (
    <nav className="pager" aria-label={`Trang ${label}`}>
      <span className="pager-range">
        {from}–{to} / {total} {label}
      </span>
      <span className="pager-buttons">
        <button type="button" className="button" disabled={page === 0} onClick={() => onPage(0)} aria-label="Trang đầu">
          «
        </button>
        <button type="button" className="button" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Trước
        </button>
        <span className="pager-at">
          Trang {page + 1}/{last + 1}
        </span>
        <button type="button" className="button" disabled={page === last} onClick={() => onPage(page + 1)}>
          Sau
        </button>
        <button
          type="button"
          className="button"
          disabled={page === last}
          onClick={() => onPage(last)}
          aria-label="Trang cuối"
        >
          »
        </button>
      </span>
      <label className="pager-size">
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>{' '}
        dòng mỗi trang
      </label>
    </nav>
  );
}
