// Dùng Chrome giả: script tạo SingletonLock giống Chrome thật và chỉ lưu cookie khi nhận SIGINT.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(path.join(os.tmpdir(), 'browser-manager-test-'));
const fakeChrome = path.join(root, 'fake-chrome');
writeFileSync(
  fakeChrome,
  `#!/usr/bin/env node
const fs = require('node:fs');
const dir = process.argv[2].replace('--user-data-dir=', '');
if (process.argv.some((arg) => arg.includes('fail.example'))) process.exit(7);
fs.symlinkSync('host-' + process.pid, dir + '/SingletonLock');
const exit = () => { fs.unlinkSync(dir + '/SingletonLock'); process.exit(0); };
process.on('SIGTERM', exit);
process.on('SIGINT', () => { fs.writeFileSync(dir + '/cookies-saved', ''); exit(); });
setInterval(() => {}, 1000);
`,
  { mode: 0o755 },
);
process.env.PROFILES_DIR = path.join(root, 'profiles');
process.env.CHROME_PATH = fakeChrome;

const { browserState, closeBrowser, countOpen, createProfileDir, openBrowser, removeProfileDir } =
  await import('./chrome.ts');
const id = (n: number) => n.toString(16).padStart(24, '0');

after(() => rmSync(root, { recursive: true, force: true }));

test('mở rồi đóng: trạng thái đổi theo tiến trình thật', async () => {
  const opening = openBrowser(id(1), {
    bin: fakeChrome,
    args: [],
    label: 'lan',
    env: {},
  });
  assert.equal(browserState(id(1)), 'opening');
  assert.equal(countOpen(), 1);
  await opening;
  assert.equal(browserState(id(1)), 'open');
  assert.equal(await closeBrowser(id(1)), true);
  assert.equal(browserState(id(1)), 'closed');
  assert.equal(countOpen(), 0);
  assert.ok(existsSync(path.join(root, 'profiles', id(1), 'cookies-saved')), 'đóng browser phải giữ cookie');
});

test('Chrome tắt ngay khi bật thì báo lỗi và trở về đang đóng', async () => {
  await assert.rejects(
    openBrowser(id(2), {
      bin: fakeChrome,
      args: [],
      label: 'x',
      url: 'https://fail.example',
      env: {},
    }),
    /mã 7/,
  );
  assert.equal(browserState(id(2)), 'closed');
});

test('lock cũ trỏ tới chương trình khác không bị coi là đang mở', () => {
  createProfileDir(id(3));
  symlinkSync(`host-${process.pid}`, path.join(root, 'profiles', id(3), 'SingletonLock'));
  assert.equal(browserState(id(3)), 'closed');
});

test('không xóa được thư mục nằm ngoài chỗ chứa profile', async () => {
  await assert.rejects(removeProfileDir('../..'), /không hợp lệ/);
});

test('Ubuntu chặn sandbox thì báo cách sửa thay vì lỗi chung chung', async () => {
  const sandboxless = path.join(root, 'no-sandbox');
  writeFileSync(
    sandboxless,
    '#!/bin/sh\necho "FATAL: No usable sandbox! If you are running on Ubuntu" >&2\nexit 133\n',
    { mode: 0o755 },
  );
  await assert.rejects(
    openBrowser(id(4), { bin: sandboxless, args: [], label: 'x', env: {} }),
    /allow-fingerprint-chromium/,
  );
});
