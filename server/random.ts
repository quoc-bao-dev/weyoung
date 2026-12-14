import { randomInt } from 'node:crypto';

// Lấy ngẫu nhiên tối đa `count` phần tử, không trùng (Fisher-Yates).
export function pickRandom<T>(items: readonly T[], count: number): T[] {
  const pool = [...items];
  const size = Math.min(count, pool.length);
  for (let i = 0; i < size; i++) {
    const j = randomInt(i, pool.length);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, size);
}
