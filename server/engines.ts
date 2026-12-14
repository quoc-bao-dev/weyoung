// Hai loại trình duyệt: Google Chrome của máy, và Fingerprint-Chromium (mỗi profile một fingerprint riêng).
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { config } from './config.ts';

export const engines = ['fingerprint', 'chrome'] as const;
export type Engine = (typeof engines)[number];

export const fingerprintPlatforms = ['windows', 'macos', 'linux'] as const;
export type FingerprintPlatform = (typeof fingerprintPlatforms)[number];

export interface Fingerprint {
  seed: number; // giữ cố định để lần nào mở cũng là cùng một "máy"
  platform: FingerprintPlatform;
}

export function newFingerprint(platform: FingerprintPlatform = 'windows'): Fingerprint {
  return { seed: randomInt(1, 2 ** 31), platform };
}

export function launchCommand(
  engine: Engine,
  fingerprint: Fingerprint | undefined,
  options: { timezone?: string },
): { bin: string; args: string[] } {
  if (engine === 'chrome') return { bin: config.chromePath, args: [] };
  if (!fingerprint) throw new Error('Profile này thiếu fingerprint, hãy đổi trình duyệt lại');
  return {
    bin: config.fingerprintChromiumPath,
    args: [
      `--fingerprint=${fingerprint.seed}`,
      `--fingerprint-platform=${fingerprint.platform}`,
      // Giả lập canvas của bản 150 làm sập tab (SIGSEGV) trên Facebook khoảng một nửa số lần,
      // và đo thử cũng không thấy nó đổi được canvas giữa các profile.
      '--disable-spoofing=canvas',
      // Múi giờ theo nơi đặt proxy. Không có thì dùng múi giờ máy chủ, khớp với IP thật.
      ...(options.timezone ? [`--timezone=${options.timezone}`] : []),
    ],
  };
}

// Ubuntu 23.10 trở lên chặn sandbox của Chromium tự tải về, trừ khi có quy tắc AppArmor riêng.
export function explainLaunchFailure(logFile: string): string | undefined {
  try {
    if (readFileSync(logFile, 'utf8').includes('No usable sandbox')) {
      return 'Ubuntu đang chặn sandbox của Fingerprint-Chromium. Chạy một lần: sudo bash scripts/allow-fingerprint-chromium.sh';
    }
  } catch {
    // không có log
  }
  return undefined;
}

export function engineInstalled(engine: Engine): boolean {
  return engine === 'chrome' || existsSync(config.fingerprintChromiumPath);
}
