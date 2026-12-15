// Script đăng nhập dựng sẵn, chạy giống script người dùng (xem script-run.ts).
// Gõ tên và mật khẩu như người, rồi chờ kết quả. Gặp xác minh (mã 2 bước, checkpoint) thì dừng và để browser
// mở cho người làm tay, không tìm cách vượt qua. Captcha của Google: chờ người giải rồi chạy tiếp.
import { config } from './config.ts';
import type { Service } from './services.ts';

// Thu thập fingerprint trang web nhìn thấy, để hiện ở trang quản lý.
const observe = `
async function observe() {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      cores: navigator.hardwareConcurrency,
      memory: navigator.deviceMemory ?? null,
      screen: screen.width + 'x' + screen.height,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      languages: navigator.languages.join(', '),
      webgl: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
    };
  });
}
async function typeLikePerson(locator, text) {
  await locator.click();
  await sleep(rand(200, 600));
  await locator.pressSequentially(text, { delay: rand(60, 140) });
}
`;

const facebook = `${observe}
const hasSession = async () => (await context.cookies('https://www.facebook.com')).some((c) => c.name === 'c_user');
const blocked = () => /checkpoint|two_step|two_factor|device-based|recover|login\\/identify/.test(page.url());
await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await sleep(rand(1500, 3000));
const fingerprint = await observe();
if (await hasSession() && !blocked()) return { status: 'logged_in', message: 'Đã đăng nhập sẵn', fingerprint };
if (!account.password) return { status: 'failed', message: 'Tài khoản chưa có mật khẩu', fingerprint };
const email = page.locator('input[name="email"]').first();
await email.waitFor({ timeout: 30000 });
await typeLikePerson(email, account.username);
await sleep(rand(400, 1000));
const pass = page.locator('input[name="pass"]').first();
await typeLikePerson(pass, account.password);
await sleep(rand(500, 1200));
await pass.press('Enter');
log('Đã gửi tên và mật khẩu');
for (let i = 0; i < 45; i++) {
  await sleep(1000);
  if (blocked()) return { status: 'needs_verification', message: 'Facebook yêu cầu xác minh', fingerprint, keepOpen: true };
  if (await hasSession() && !/login/.test(page.url())) return { status: 'logged_in', message: 'Đăng nhập thành công', fingerprint };
}
const shown = await page.locator('#error_box, [role="alert"], ._9ay7').first().textContent({ timeout: 2000 }).catch(() => '');
if (/captcha/i.test(page.url()) || (await page.locator('iframe[src*="captcha"]').count()))
  return { status: 'needs_verification', message: 'Facebook hiện captcha', fingerprint, keepOpen: true };
return { status: 'failed', message: shown?.trim() || 'Không thấy đăng nhập thành công sau 45 giây', fingerprint, keepOpen: true };
`;

// Gặp captcha thì không tự giải: để browser mở, báo lên giao diện và chờ người giải trên Xem màn hình,
// giải xong thì chạy tiếp. Người chỉ cần tick ô reCAPTCHA: script tự bấm Tiếp theo khi ô đã được giải.
const google = `${observe}
const CAPTCHA_WAIT_MS = ${config.captchaWaitMinutes * 60_000};
const done = () => /^https:\\/\\/myaccount\\.google\\.com\\//.test(page.url());
// Trang nhập mật khẩu (/challenge/pwd) và captcha (/challenge/recaptcha) không tính là bị yêu cầu xác minh.
const blocked = () =>
  /\\/challenge\\/|\\/speedbump|\\/deniedsigninrejected|\\/rejected/.test(page.url()) &&
  !/\\/challenge\\/(pwd|recaptcha)/.test(page.url());
// Ô "Tôi không phải người máy" (không tính reCAPTCHA ẩn), trang challenge/recaptcha, hoặc ảnh chữ méo ở bước nhập email.
const captchaBox = page.locator('iframe[src*="/recaptcha/"][src*="anchor"]:not([src*="size=invisible"]):visible, iframe[title="reCAPTCHA"]:visible');
const captchaImage = page.locator('#captchaimg:visible, img[src*="Captcha?"]:visible');
async function captchaShown() {
  if (/\\/challenge\\/recaptcha/.test(page.url())) return true;
  return (await captchaBox.count()) > 0 || (await captchaImage.count()) > 0;
}
// Trả về false khi hết giờ mà captcha vẫn còn.
async function waitForCaptcha() {
  const minutes = Math.round(CAPTCHA_WAIT_MS / 60000);
  log('Gặp captcha, chờ người giải trong ' + minutes + ' phút');
  notify('Đang chờ giải captcha: mở Xem màn hình để giải (còn ' + minutes + ' phút)');
  const until = Date.now() + CAPTCHA_WAIT_MS;
  let lastToken = '';
  let lastNotice = Date.now();
  while (Date.now() < until) {
    await sleep(1500);
    if (!(await captchaShown())) {
      log('Captcha đã được giải, đăng nhập tiếp');
      notify('Captcha đã được giải, đang đăng nhập tiếp');
      await sleep(rand(800, 1500));
      return true;
    }
    // Người đã tick xong ô reCAPTCHA (trang nhận được mã): bấm Tiếp theo thay người.
    const token = await page.locator('textarea[name="g-recaptcha-response"]').first().inputValue({ timeout: 1000 }).catch(() => '');
    if (token && token !== lastToken) {
      lastToken = token;
      log('Captcha đã được tick, bấm Tiếp theo');
      await sleep(rand(600, 1400));
      await page.getByRole('button', { name: /^(next|tiếp theo|tiếp)$/i }).first().click({ timeout: 5000 }).catch(() => log('Không bấm được Tiếp theo, hãy bấm tay'));
    }
    if (Date.now() - lastNotice > 60000 && until - Date.now() > 10000) {
      lastNotice = Date.now();
      notify('Đang chờ giải captcha: mở Xem màn hình để giải (còn ' + Math.ceil((until - Date.now()) / 60000) + ' phút)');
    }
  }
  log('Hết thời gian chờ giải captcha');
  return false;
}
// Trang chỉ cần bấm xác nhận để đi tiếp, không phải xác minh: "I understand" ở /speedbump/gaplustos (tài khoản mới,
// tài khoản Workspace), hoặc "Tôi đồng ý" ở trang điều khoản. Chỉ bấm khi thấy đúng nút này; trang speedbump khác
// (xác minh số điện thoại, tài khoản bị khóa) vẫn để người làm.
const understandButton = page
  .locator('input#confirm:visible, input[type="submit"][value*="understand" i]:visible, input[type="submit"][value*="hiểu" i]:visible')
  .or(page.getByRole('button', { name: /^(i understand|tôi hiểu|tôi đã hiểu)$/i }));
// "Đồng ý", "Chấp nhận" dễ trùng nút khác nên chỉ bấm ở trang speedbump.
const agreeButton = page.getByRole('button', { name: /^(i agree|tôi đồng ý|accept|chấp nhận)$/i });
let acknowledged = 0;
// Trả về true khi đã bấm một nút xác nhận.
async function acknowledge() {
  if (acknowledged >= 3 || !/accounts\\.google\\.com/.test(page.url())) return false;
  let button = understandButton.first();
  if (!(await button.count())) {
    if (!/\\/speedbump\\//.test(page.url())) return false;
    button = agreeButton.first();
    if (!(await button.count())) return false;
  }
  const label = ((await button.getAttribute('value').catch(() => null)) || (await button.textContent().catch(() => '')) || '').trim();
  acknowledged++;
  log('Google hiện trang xác nhận (' + page.url().slice(0, 80) + '), bấm "' + label + '"');
  try {
    await sleep(rand(800, 1600));
    await button.scrollIntoViewIfNeeded({ timeout: 5000 });
    await button.click({ timeout: 5000 });
    await page.waitForURL((url) => !/\\/speedbump\\//.test(url.href), { timeout: 15000 }).catch(() => {});
    await sleep(rand(1000, 2000));
  } catch {
    log('Không bấm được "' + label + '", hãy bấm tay trên Xem màn hình');
  }
  return true;
}
// Google yêu cầu xác minh (mã 2 bước, xác nhận trên điện thoại...): chờ người làm trên Xem màn hình.
// Trả về false khi hết giờ mà vẫn ở trang xác minh.
async function waitForVerification() {
  const minutes = Math.round(CAPTCHA_WAIT_MS / 60000);
  log('Google yêu cầu xác minh, chờ người làm trong ' + minutes + ' phút');
  notify('Đang chờ xác minh: mở Xem màn hình để làm (còn ' + minutes + ' phút)');
  const until = Date.now() + CAPTCHA_WAIT_MS;
  while (Date.now() < until) {
    await sleep(1500);
    // Trang xác nhận có thể hiện sau khi người làm xong bước xác minh.
    await acknowledge();
    if (done() || !blocked()) {
      log('Đã qua bước xác minh, đăng nhập tiếp');
      notify('Đã qua bước xác minh, đang đăng nhập tiếp');
      return true;
    }
  }
  log('Hết thời gian chờ xác minh');
  return false;
}
const verifyTimeout = (fingerprint) => ({
  status: 'needs_verification',
  message: 'Hết thời gian chờ xác minh. Làm xong trên Xem màn hình rồi bấm Kiểm tra đăng nhập',
  fingerprint,
  keepOpen: true,
});
const captchaTimeout = (fingerprint) => ({
  status: 'needs_verification',
  message: 'Hết thời gian chờ giải captcha. Giải trên Xem màn hình rồi bấm Đăng nhập lại',
  fingerprint,
  keepOpen: true,
});

await page.goto('https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F', {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await sleep(rand(1500, 3000));
const fingerprint = await observe();
// Google đổi ô email từ type=email sang type=text #identifierId; nhận cả hai.
const email = page.locator('#identifierId:visible, input[type="email"]:visible').first();
// Trang có sẵn một ô mật khẩu ẩn (hiddenPassword), chỉ lấy ô đang hiện.
const pass = page.locator('input[name="Passwd"]:visible, input[type="password"]:visible').first();
// Profile từng đăng nhập thì Google mở màn "Chọn tài khoản" thay cho ô email.
const accountItems = page.locator('[data-identifier]:visible');
const chooserShown = async () => /accountchooser/i.test(page.url()) || (await accountItems.count()) > 0;
async function chooseAccount() {
  const wanted = account.username.trim().toLowerCase();
  for (let i = 0; i < (await accountItems.count()); i++) {
    const item = accountItems.nth(i);
    if (((await item.getAttribute('data-identifier').catch(() => '')) ?? '').trim().toLowerCase() === wanted) {
      log('Màn chọn tài khoản: chọn ' + account.username);
      await sleep(rand(500, 1200));
      await item.click({ timeout: 5000 });
      return true;
    }
  }
  const other = page.getByText(/^(use another account|sử dụng một tài khoản khác|dùng một tài khoản khác|thêm tài khoản khác)$/i).first();
  if (await other.count()) {
    log('Màn chọn tài khoản: không có ' + account.username + ', bấm Sử dụng một tài khoản khác');
    await sleep(rand(500, 1200));
    await other.click({ timeout: 5000 });
    return true;
  }
  return false;
}

// Màn đầu tiên có thể là: đã đăng nhập, chọn tài khoản, ô email, hoặc ô mật khẩu (Google nhớ sẵn email).
let chosen = 0;
for (let waited = 0; ; waited++) {
  if (done()) return { status: 'logged_in', message: chosen || acknowledged ? 'Đăng nhập thành công' : 'Đã đăng nhập sẵn', fingerprint };
  if ((await pass.count()) || (await email.count())) break;
  if (await captchaShown()) {
    if (!(await waitForCaptcha())) return captchaTimeout(fingerprint);
    waited = 0;
    continue;
  }
  if (await acknowledge()) {
    waited = 0;
    continue;
  }
  if (blocked()) {
    if (!(await waitForVerification())) return verifyTimeout(fingerprint);
    waited = 0;
    continue;
  }
  if (chosen < 2 && (await chooserShown()) && (await chooseAccount())) {
    chosen++;
    waited = 0;
    await sleep(rand(1500, 2500));
    continue;
  }
  if (waited >= 30)
    return { status: 'failed', message: 'Không thấy ô email hay danh sách tài khoản sau 30 giây (' + page.url().slice(0, 120) + ')', fingerprint, keepOpen: true };
  await sleep(1000);
}
if (!account.password) return { status: 'failed', message: 'Tài khoản chưa có mật khẩu', fingerprint, keepOpen: true };
if (!(await pass.count())) {
  await email.fill('');
  await typeLikePerson(email, account.username);
  await sleep(rand(400, 1000));
  await email.press('Enter');
  log('Đã gửi email');
}
for (let waited = 0; waited < 30 && !(await pass.count()); waited++) {
  await sleep(1000);
  if (await captchaShown()) {
    if (!(await waitForCaptcha())) return captchaTimeout(fingerprint);
    waited = 0;
    continue;
  }
  if (await acknowledge()) {
    waited = 0;
    continue;
  }
  if (blocked()) {
    if (!(await waitForVerification())) return verifyTimeout(fingerprint);
    waited = 0;
    continue;
  }
}
if (!(await pass.count())) {
  const shown = await page.locator('[aria-live="assertive"], [jsname="B34EJ"], h1').first().textContent({ timeout: 2000 }).catch(() => '');
  return { status: 'failed', message: shown?.trim() || 'Google không hiện ô mật khẩu', fingerprint, keepOpen: true };
}
await sleep(rand(500, 1200));
await typeLikePerson(pass, account.password);
await sleep(rand(500, 1200));
await pass.press('Enter');
log('Đã gửi mật khẩu');
for (let waited = 0; waited < 45; waited++) {
  await sleep(1000);
  if (done()) return { status: 'logged_in', message: 'Đăng nhập thành công', fingerprint };
  if (await captchaShown()) {
    if (!(await waitForCaptcha())) return captchaTimeout(fingerprint);
    // Có lúc giải captcha xong Google hỏi lại mật khẩu.
    if (await pass.count()) {
      await typeLikePerson(pass, account.password);
      await sleep(rand(500, 1200));
      await pass.press('Enter');
      log('Đã gửi lại mật khẩu sau captcha');
    }
    waited = 0;
    continue;
  }
  if (await acknowledge()) {
    waited = 0;
    continue;
  }
  if (blocked()) {
    if (!(await waitForVerification())) return verifyTimeout(fingerprint);
    waited = 0;
    continue;
  }
}
if (done()) return { status: 'logged_in', message: 'Đăng nhập thành công', fingerprint };
const shown = await page.locator('[aria-live="assertive"]').first().textContent({ timeout: 2000 }).catch(() => '');
return { status: 'failed', message: shown?.trim() || 'Không thấy đăng nhập thành công sau 45 giây', fingerprint, keepOpen: true };
`;

export const loginFlows: Record<Service, string> = { google, facebook };
