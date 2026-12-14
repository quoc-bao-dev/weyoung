// Đăng nhập weyoung.vn bằng Google. Browser phải đăng nhập Google sẵn (dùng nút Đăng nhập của hệ thống trước).
// Kết quả: ok khi weyoung hiện nút trang cá nhân; needs_verification (để browser mở) khi gặp captcha/xác minh.
const SITE = 'https://weyoung.vn/';
// Thời gian chờ (web tải chậm qua proxy thì tăng các số này).
const PAGE_LOAD_MS = 300000; // mở trang: 5 phút
const LOGIN_STATE_FIRST_S = 480; // chờ trang hiện nút đăng nhập/trang cá nhân lần đầu: 8 phút
const LOGIN_STATE_AFTER_S = 300; // chờ weyoung xác nhận sau khi đăng nhập Google: 5 phút
const ELEMENT_WAIT_MS = 180000; // chờ một nút hiện ra trên trang: 3 phút
const POPUP_OPEN_S = 30; // chờ popup đăng nhập mở sau mỗi lần bấm
const GOOGLE_TAB_MS = 180000; // chờ tab Google mở và tải: 3 phút
const GOOGLE_FLOW_MS = 240000; // chờ chọn tài khoản trong cửa sổ Google: 4 phút
const email = account.username.toLowerCase();

const visible = (locator) => locator.first().isVisible().catch(() => false);
const profileBtn = page.locator('.js-profile-button:not(.hid)');
const loginBtn = page.locator('.js-popup-login-button:not(.hid)');

// Chờ tới khi trang báo đã hay chưa đăng nhập (trang hỏi server rồi mới hiện nút). Qua proxy chậm có thể lâu.
async function waitLoginState(seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (await visible(profileBtn)) return 'in';
    if (await visible(loginBtn)) return 'out';
    await sleep(3000);
  }
  return 'unknown';
}

// Trang chạy hiệu ứng liên tục nên click() thường của Playwright có thể chờ nút "đứng yên" rất lâu.
// Tự đọc vị trí bằng JavaScript trên trang rồi bấm chuột theo toạ độ, có di chuột như người.
async function rectOf(selector) {
  const deadline = Date.now() + ELEMENT_WAIT_MS;
  while (Date.now() < deadline) {
    const rect = await Promise.race([
      page
        .evaluate((sel) => {
          const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
        }, selector)
        .catch(() => null),
      sleep(30000).then(() => null),
    ]);
    if (rect) return rect;
    await sleep(2000);
  }
  throw new Error('Không thấy vị trí của ' + selector);
}

async function clickAt(box) {
  const x = box.x + box.width * (0.35 + Math.random() * 0.3);
  const y = box.y + box.height * (0.35 + Math.random() * 0.3);
  await page.mouse.move(x - rand(40, 120), y + rand(20, 80));
  await page.mouse.move(x, y, { steps: rand(8, 16) });
  await sleep(rand(120, 350));
  await page.mouse.click(x, y);
}

async function memberName() {
  return (await page.locator('.js-login-name').first().innerText({ timeout: 5000 }).catch(() => '')).trim();
}

log('Mở weyoung.vn');
// Trang tải quá lâu thì vẫn đi tiếp: bước chờ nút đăng nhập bên dưới sẽ biết trang đã dùng được chưa.
await page
  .goto(SITE, { waitUntil: 'domcontentloaded', timeout: PAGE_LOAD_MS })
  .catch((e) => log('Trang tải chậm, vẫn chờ tiếp (' + e.message.split('\n')[0] + ')'));

let state = await waitLoginState(LOGIN_STATE_FIRST_S);
if (state === 'in') {
  const name = await memberName();
  return { status: 'ok', message: `Đã đăng nhập weyoung từ trước${name ? ': ' + name : ''}`, name };
}
if (state === 'unknown') return { status: 'failed', message: `Trang không hiện nút đăng nhập sau ${LOGIN_STATE_FIRST_S / 60} phút` };

log('Bấm nút đăng nhập');
await sleep(rand(800, 1800));
// Bấm tới khi popup đăng nhập mở (tối đa 3 lần): bấm sớm quá thì trang chưa gắn sự kiện.
const popupOpen = () =>
  page
    .evaluate(() => {
      const el = document.querySelector('#login-popup');
      return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden';
    })
    .catch(() => false);
for (let attempt = 1; attempt <= 3 && !(await popupOpen()); attempt++) {
  await clickAt(await rectOf('.js-popup-login-button:not(.hid)'));
  for (let i = 0; i < POPUP_OPEN_S && !(await popupOpen()); i++) await sleep(1000);
}
if (!(await popupOpen())) return { status: 'failed', message: 'Bấm nút đăng nhập nhưng popup không mở' };
log('Popup đăng nhập đã mở');

// Nút Google là iframe của Google nằm trong popup đăng nhập.
const googleFrame = '#login-popup iframe[src*="accounts.google.com/gsi/button"]';
await rectOf(googleFrame);
log('Thấy nút Google');
await sleep(rand(1500, 3000)); // chờ popup mở hẳn

log('Chọn đăng nhập bằng Google');
// Bấm thẳng vào nút trong iframe; không được thì bấm theo toạ độ của iframe.
const googleButton = page.frameLocator(googleFrame).locator('[role="button"]').first();
const popupPromise = context.waitForEvent('page', { timeout: GOOGLE_TAB_MS });
await googleButton.click({ timeout: ELEMENT_WAIT_MS }).catch(async (error) => {
  log('Bấm trong iframe không được (' + error.message.split('\n')[0] + '), bấm theo toạ độ');
  await clickAt(await rectOf(googleFrame));
});
const popup = await popupPromise;
log('Đã mở tab Google: ' + popup.url().slice(0, 60));
await popup.waitForLoadState('domcontentloaded', { timeout: GOOGLE_TAB_MS }).catch(() => undefined);

// Cửa sổ Google: chọn đúng tài khoản, bấm Tiếp tục nếu Google hỏi. Không vượt captcha hay xác minh.
const blocked = /challenge|speedbump|recaptcha|signin\/rejected/i;
const deadline = Date.now() + GOOGLE_FLOW_MS;
let picked = false;
while (!popup.isClosed() && Date.now() < deadline) {
  const url = popup.url();
  if (blocked.test(url)) {
    return { status: 'needs_verification', message: 'Google yêu cầu xác minh trong cửa sổ đăng nhập', keepOpen: true };
  }
  if (await visible(popup.locator('#identifierId, input[type="email"]'))) {
    await popup.close().catch(() => undefined);
    return { status: 'failed', message: 'Browser này chưa đăng nhập Google. Đăng nhập Google trước rồi chạy lại.' };
  }
  const mine = popup.locator(`[data-identifier="${email}" i], [data-email="${email}" i]`);
  if (!picked && (await visible(mine))) {
    log('Chọn tài khoản ' + email);
    await sleep(rand(600, 1500));
    await mine.first().click();
    picked = true;
  } else if (!picked && (await visible(popup.locator('[data-identifier], [data-email]')))) {
    log('Không thấy đúng email, chọn tài khoản đầu tiên');
    await sleep(rand(600, 1500));
    await popup.locator('[data-identifier], [data-email]').first().click();
    picked = true;
  }
  const consent = popup.getByRole('button', { name: /^(continue|tiếp tục|confirm|xác nhận|allow|cho phép)$/i });
  if (await visible(consent)) {
    log('Bấm Tiếp tục');
    await sleep(rand(600, 1500));
    await consent.first().click();
  }
  await sleep(2000);
}
if (!popup.isClosed()) {
  return { status: 'needs_verification', message: `Cửa sổ Google chưa xong sau ${GOOGLE_FLOW_MS / 60000} phút`, keepOpen: true };
}

// Weyoung hiện captcha Cloudflare "Xác nhận để tiếp tục"; thường tự qua, xong thì trang tải lại.
log('Chờ weyoung xác nhận và tải lại');
state = await waitLoginState(LOGIN_STATE_AFTER_S);
if (state === 'in') {
  const name = await memberName();
  log('Đã đăng nhập weyoung' + (name ? ': ' + name : ''));
  return { status: 'ok', message: `Đăng nhập weyoung thành công${name ? ': ' + name : ''}`, name };
}
return {
  status: 'needs_verification',
  message: 'Chưa thấy đăng nhập xong. Có thể đang chờ captcha "Xác nhận để tiếp tục", bấm Xem để làm tay.',
  keepOpen: true,
};
