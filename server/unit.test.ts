import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.SECRET_KEY = 'ab'.repeat(32);
const { parseAccounts, parseStartUrl } = await import('./parse.ts');
const { parseProxies, spreadEvenly } = await import('./proxy-parse.ts');
const { pickRandom } = await import('./random.ts');
const { decrypt, encrypt } = await import('./secret.ts');

test('đọc danh sách: đủ cột, thiếu cột, dòng trống, dán từ Excel', () => {
  const { accounts, invalidLines } = parseAccounts(
    'lan | mk1 | Shop Lan\r\n\nminh\nhoa||chỉ có ghi chú\n | mk thiếu tên\nexcel\tp|w\tghi chú',
  );
  assert.deepEqual(accounts, [
    { username: 'lan', password: 'mk1', note: 'Shop Lan' },
    { username: 'minh' },
    { username: 'hoa', note: 'chỉ có ghi chú' },
    { username: 'excel', password: 'p|w', note: 'ghi chú' },
  ]);
  assert.deepEqual(invalidLines, [5]);
});

test('tài khoản lặp trong danh sách thì lấy dòng cuối', () => {
  assert.deepEqual(parseAccounts('a|1\na|2').accounts, [{ username: 'a', password: '2' }]);
});

test('địa chỉ trang: tự thêm https, chặn thứ không phải trang web', () => {
  assert.equal(parseStartUrl('example.com/x'), 'https://example.com/x');
  assert.equal(parseStartUrl('http://localhost:3000'), 'http://localhost:3000/');
  assert.equal(parseStartUrl('  '), undefined);
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', '--no-sandbox --x', 5]) {
    assert.throws(() => parseStartUrl(bad), { status: 400 }, String(bad));
  }
});

test('mã hóa mật khẩu: giải ra đúng, mỗi lần một khác, sửa dữ liệu thì báo lỗi', () => {
  const stored = encrypt('mật khẩu 🔑');
  assert.equal(decrypt(stored), 'mật khẩu 🔑');
  assert.notEqual(stored, encrypt('mật khẩu 🔑'));
  const broken = Buffer.from(stored, 'base64');
  broken[broken.length - 1]! ^= 1;
  assert.throws(() => decrypt(broken.toString('base64')));
});

test('chọn ngẫu nhiên: không trùng, không quá số có sẵn, phần tử nào cũng có cơ hội', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const picked = pickRandom(items, 2);
    assert.equal(new Set(picked).size, 2);
    picked.forEach((item) => seen.add(item));
  }
  assert.equal(seen.size, items.length);
  assert.deepEqual(pickRandom(items, 99).sort(), items);
  assert.deepEqual(items, ['a', 'b', 'c', 'd', 'e']);
});

test('đọc proxy: các dạng thường gặp, dòng sai, dòng trùng', () => {
  const { proxies, invalidLines } = parseProxies(
    [
      '1.2.3.4:8080',
      '1.2.3.4:8080:user:pa:ss',
      'socks5://u:p@ss@Proxy.Example.com:1080/',
      'u2:p2@5.6.7.8:3128',
      'thiếu-cổng',
      '1.2.3.4:99999',
      'ftp://1.2.3.4:21',
      '1.2.3.4:8080:user:m@oi:1',
      '--flag:80',
    ].join('\n'),
    'http',
  );
  assert.deepEqual(proxies, [
    { protocol: 'http', host: '1.2.3.4', port: 8080 },
    {
      protocol: 'http',
      host: '1.2.3.4',
      port: 8080,
      username: 'user',
      password: 'm@oi:1',
    },
    {
      protocol: 'socks5',
      host: 'proxy.example.com',
      port: 1080,
      username: 'u',
      password: 'p@ss',
    },
    {
      protocol: 'http',
      host: '5.6.7.8',
      port: 3128,
      username: 'u2',
      password: 'p2',
    },
  ]);
  assert.deepEqual(invalidLines, [5, 6, 7, 9]);
});

test('chia đều proxy, có tính số browser đang dùng sẵn', () => {
  const plan = spreadEvenly(['a', 'b', 'c', 'd'], ['p1', 'p2'], new Map([['p1', 2]]));
  assert.deepEqual(
    plan.map((x) => x.proxyId),
    ['p2', 'p2', 'p1', 'p2'],
  );
});

test('lệnh bật trình duyệt: Chrome không thêm gì, Fingerprint có seed, hệ điều hành, múi giờ', async () => {
  const { launchCommand, newFingerprint } = await import('./engines.ts');
  assert.deepEqual(launchCommand('chrome', undefined, { timezone: 'Asia/Tokyo' }).args, []);
  const { args } = launchCommand('fingerprint', { seed: 42, platform: 'macos' }, { timezone: 'Asia/Tokyo' });
  assert.deepEqual(args, [
    '--fingerprint=42',
    '--fingerprint-platform=macos',
    '--disable-spoofing=canvas',
    '--timezone=Asia/Tokyo',
  ]);
  assert.deepEqual(launchCommand('fingerprint', { seed: 42, platform: 'linux' }, {}).args.length, 3);
  assert.throws(() => launchCommand('fingerprint', undefined, {}));
  const seeds = new Set(Array.from({ length: 50 }, () => newFingerprint().seed));
  assert.ok(seeds.size > 45 && [...seeds].every((s) => s > 0 && s < 2 ** 31));
});

test('tên múi giờ hợp lệ mới được đưa vào tham số trình duyệt', async () => {
  const { isTimezone } = await import('./proxy-relay.ts');
  for (const ok of ['Asia/Ho_Chi_Minh', 'Asia/Saigon', 'America/Argentina/Buenos_Aires', 'UTC'])
    assert.ok(isTimezone(ok), ok);
  for (const bad of ['Mars/Olympus', '--no-sandbox', 'Asia/Tokyo --x', '../etc', '']) assert.ok(!isTimezone(bad), bad);
});

test('key proxy xoay: nhận key trần hoặc link API, bỏ dòng sai', async () => {
  const { parseRotateKeys, rotateKeyOf } = await import('./proxy-rotate.ts');
  const { urls, invalidLines } = parseRotateKeys(
    'abc123def456\n\nhttp://api.example.com/change.php?key=zz\nkhông phải key\nftp://x/?a=1\nabc123def456',
  );
  assert.equal(urls.length, 2);
  assert.match(urls[0]!, /changeProxy\.php\?key=abc123def456$/);
  assert.equal(urls[1], 'http://api.example.com/change.php?key=zz');
  assert.deepEqual(invalidLines, [4, 5]);
  assert.ok(!rotateKeyOf(urls[0]!).includes('abc123'));
});

test('đọc phản hồi API đổi proxy', async () => {
  const { parseRotateAnswer } = await import('./proxy-rotate.ts');
  assert.deepEqual(
    parseRotateAnswer({
      success: true,
      proxy: '14.244.89.25:20106',
      location: '20',
      next_change: '30',
      timeout: '900',
    }),
    { proxy: '14.244.89.25:20106', nextChangeSeconds: 30 },
  );
  assert.deepEqual(
    parseRotateAnswer({
      success: false,
      message: 'Chưa đến thời gian đổi',
      next_change: 12,
    }),
    {
      error: 'Chưa đến thời gian đổi (đổi được sau 12 giây)',
      waitSeconds: 12,
    },
  );
  assert.deepEqual(parseRotateAnswer({ statusCode: 400, message: 'Bạn cần đợi thêm 298s' }), {
    error: 'Bạn cần đợi thêm 298s',
    waitSeconds: 298,
  });
  assert.deepEqual(parseRotateAnswer({ statusCode: 401, message: 'Key không hợp lệ' }), { error: 'Key không hợp lệ' });
  assert.ok('error' in parseRotateAnswer(null));
  assert.ok('error' in parseRotateAnswer({ success: true, proxy: '' }));
});

test('phiên đăng nhập: đúng tên cookie, đúng miền, còn hạn', async () => {
  const { hasSession } = await import('./login-state.ts');
  const now = Date.UTC(2026, 11, 13);
  const future = BigInt(Date.UTC(2027, 0, 1) - Date.UTC(1601, 0, 1)) * 1000n;
  const past = BigInt(Date.UTC(2026, 0, 1) - Date.UTC(1601, 0, 1)) * 1000n;
  const fb = { host_key: '.facebook.com', name: 'c_user', expires_utc: future };
  assert.ok(hasSession([fb], 'facebook', now));
  assert.ok(!hasSession([{ ...fb, expires_utc: past }], 'facebook', now));
  assert.ok(!hasSession([{ ...fb, host_key: '.notfacebook.com' }], 'facebook', now));
  assert.ok(!hasSession([{ ...fb, name: 'datr' }], 'facebook', now));
  assert.ok(!hasSession([fb], 'google', now));
  assert.ok(hasSession([{ host_key: '.google.com', name: '__Secure-3PSID', expires_utc: 0 }], 'google', now));
});
