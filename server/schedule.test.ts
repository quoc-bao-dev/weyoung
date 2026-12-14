import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextDaily } from './schedule.ts';

test('lịch hằng ngày: lần tới là cùng giờ, sau bây giờ', () => {
  const at = new Date(2026, 11, 14, 8, 30);
  assert.deepEqual(nextDaily(at, new Date(2026, 11, 14, 7, 0)), at);
  assert.deepEqual(nextDaily(at, new Date(2026, 11, 14, 8, 30)), new Date(2026, 11, 15, 8, 30));
  // Backend tắt mấy ngày: nhảy tới ngày gần nhất còn ở tương lai, không chạy bù.
  assert.deepEqual(nextDaily(at, new Date(2026, 11, 18, 9, 0)), new Date(2026, 11, 19, 8, 30));
});
