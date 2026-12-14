import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStat, processTree, roomForMore } from './metrics.ts';

const GB = 1024 ** 3;

test('đọc /proc/pid/stat kể cả khi tên chương trình có dấu cách và ngoặc', () => {
  const stat = '42 (a) b (c) S 7 1 1 0 -1 0 0 0 0 0 150 50 0 0 20 0 1 0 9000 0';
  assert.deepEqual(parseStat(42, stat), {
    pid: 42,
    ppid: 7,
    ticks: 200,
    startTicks: 9000,
  });
});

test('cây tiến trình gồm cả cháu, không lẫn tiến trình khác', () => {
  const proc = (pid: number, ppid: number) => ({
    pid,
    ppid,
    ticks: 0,
    startTicks: 0,
  });
  const tree = processTree(10, [proc(1, 0), proc(12, 11), proc(10, 1), proc(11, 10), proc(20, 1)]);
  assert.deepEqual(
    tree.map((p) => p.pid),
    [10, 11, 12],
  );
});

test('số browser mở thêm được: theo RAM hoặc theo giới hạn, không bao giờ âm', () => {
  const base = { open: 2, maxOpen: 8, browserMemory: [GB / 2, GB / 2] };
  assert.deepEqual(roomForMore({ ...base, available: 2 * GB }), {
    count: 2,
    limitedBy: 'memory',
  });
  assert.deepEqual(roomForMore({ ...base, available: 50 * GB }), {
    count: 6,
    limitedBy: 'setting',
  });
  assert.equal(roomForMore({ ...base, available: GB / 2 }).count, 0);
  assert.equal(roomForMore({ ...base, open: 9, available: 50 * GB }).count, 0);
});
