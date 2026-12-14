import type { Service } from './api.ts';

// Dấu nhỏ cho loại tài khoản: chữ cái đầu trên nền màu riêng, kèm tên đầy đủ cho trình đọc màn hình.
// decorative: đã có chữ bên cạnh, không đọc lại tên.
export function ServiceMark({ service, decorative = false }: { service: Service | null; decorative?: boolean }) {
  const label = service === 'google' ? 'Google' : service === 'facebook' ? 'Facebook' : 'Chưa phân loại';
  return (
    <span className={`service-mark ${service ?? 'none'}`} title={decorative ? undefined : label}>
      <span aria-hidden="true">{service === 'google' ? 'G' : service === 'facebook' ? 'f' : '?'}</span>
      {!decorative && <span className="visually-hidden">{label}</span>}
    </span>
  );
}
