import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Account, RunStat } from '../web/src/api.ts';
import { applyFilters, defaultFilters, describeFilters, sameFilters, statOf, toFilters } from '../web/src/filters.ts';

const now = Date.parse('2026-12-13T12:00:00Z');
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();

function run(
  key: string,
  count: number,
  ok: number,
  lastH: number,
  lastOkH: number | null,
  failedLast = false,
): RunStat {
  return {
    key,
    name: key,
    kind: key === 'login' ? 'login' : 'script',
    count,
    ok,
    lastAt: hoursAgo(lastH),
    lastStatus: failedLast ? 'failed' : 'ok',
    lastOkAt: lastOkH === null ? null : hoursAgo(lastOkH),
  };
}

function account(username: string, runs: RunStat[]): Account {
  return {
    id: username,
    service: 'facebook',
    login: null,
    manual: null,
    fingerprint: null,
    username,
    note: '',
    hasPassword: true,
    browser: 'closed',
    engine: 'fingerprint',
    platform: 'windows',
    proxyId: null,
    proxyPending: false,
    lastOpenedAt: null,
    openCount: 0,
    runs,
  };
}

const list = [
  account('a', [run('s1', 5, 5, 6, 6)]), // xong 6 giờ trước
  account('b', [run('s1', 2, 2, 1, 1)]), // xong 1 giờ trước
  account('c', []), // chưa chạy
  account('d', [run('s1', 3, 1, 0.5, 10, true), run('s2', 4, 4, 2, 2), run('login', 1, 1, 50, 50)]),
];
const names = (f: Partial<typeof defaultFilters>) =>
  applyFilters(list, { ...defaultFilters, ...f }, now).map((a) => a.username);

test('statOf gộp mọi script, không tính đăng nhập', () => {
  const stat = statOf(list[3]!, 'any');
  assert.equal(stat.count, 7);
  assert.equal(stat.ok, 5);
  assert.equal(stat.lastStatus, 'failed'); // lần chạy gần nhất là s1 lúc 0,5 giờ trước
  assert.equal(stat.lastOkAt, Date.parse(hoursAgo(2)));
});

test('lọc theo thời gian chạy xong', () => {
  assert.deepEqual(names({ script: 's1', done: 'older', hours: 4 }), ['a', 'd']);
  assert.deepEqual(names({ script: 's1', done: 'within', hours: 4 }), ['b']);
  assert.deepEqual(names({ script: 's1', done: 'never' }), ['c']);
  assert.deepEqual(names({ script: 's1', done: 'ready', hours: 4 }), ['a', 'c', 'd']);
});

test('sắp xếp ít lần chạy nhất, hòa thì lâu chưa chạy lên trước', () => {
  assert.deepEqual(names({ script: 's1', sort: 'fewest' }), ['c', 'b', 'd', 'a']);
  assert.deepEqual(names({ sort: 'most' }), ['d', 'a', 'b', 'c']);
});

test('lọc lần chạy gần nhất lỗi', () => {
  assert.deepEqual(names({ last: 'failed' }), ['d']);
  assert.deepEqual(names({ script: 'login', last: 'ok' }), ['d']);
});

test('lọc và sắp xếp tính riêng theo từng script', () => {
  // d chạy s1 3 lần nhưng s2 4 lần; chỉ d có s2.
  assert.deepEqual(names({ script: 's2', done: 'within', hours: 4 }), ['d']);
  assert.deepEqual(names({ script: 's2', done: 'older', hours: 4 }), []);
  assert.deepEqual(names({ script: 's1', sort: 'fewestOk' }), ['c', 'd', 'b', 'a']);
  assert.deepEqual(names({ script: 's2', sort: 'fewest' }).slice(-1), ['d']);
});

test('đọc bộ lọc nhanh đã lưu, bỏ giá trị lạ', () => {
  const f = toFilters({ script: 's1', done: 'older', hours: 6, sort: 'bogus', login: 1, extra: 'x' });
  assert.equal(f.script, 's1');
  assert.equal(f.done, 'older');
  assert.equal(f.hours, 6);
  assert.equal(f.sort, 'default');
  assert.equal(f.login, 'all');
  assert.ok(sameFilters(toFilters({ ...f }), f));
  assert.ok(!sameFilters(f, defaultFilters));
  assert.equal(
    describeFilters({ ...f, service: 'facebook', sort: 'fewest' }, () => 'Script Nuôi'),
    'Facebook; Script Nuôi: xong từ 6 giờ trước, chạy ít lần nhất trước',
  );
});
