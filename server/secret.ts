import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.ts';

function key(): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(config.secretKey)) {
    throw new Error('SECRET_KEY phải là 64 ký tự hex. Chạy "npm run setup" để tạo file .env.');
  }
  return Buffer.from(config.secretKey, 'hex');
}

export function assertSecretKey(): void {
  key();
}

// Định dạng lưu: base64(iv 12 byte | tag 16 byte | dữ liệu)
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decrypt(stored: string): string {
  const raw = Buffer.from(stored, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}
