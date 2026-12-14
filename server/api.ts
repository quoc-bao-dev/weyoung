import { Router } from 'express';
import { ObjectId, type WithId } from 'mongodb';
import { forget, record } from './activity.ts';
import { loadAccountViews } from './views.ts';
import { ensureProfiles } from './profiles.ts';
import { browserState, closeBrowser, countOpen, createProfileDir, removeProfileDir, runningPid } from './chrome.ts';
import { engineInstalled, engines, fingerprintPlatforms, newFingerprint } from './engines.ts';
import { launchProfile, rotateProxiesOf } from './launch.ts';
import { config } from './config.ts';
import { accounts, activities, profiles, proxies, type ProfileDoc } from './db.ts';
import { HttpError } from './http-error.ts';
import { currentLoad, readMetrics } from './metrics.ts';
import { parseAccounts, parseIds, parseStartUrl } from './parse.ts';
import { campaignApi } from './campaign-api.ts';
import { logApi } from './log-api.ts';
import { scheduleApi } from './schedule.ts';
import { presetApi } from './preset-api.ts';
import { proxyApi } from './proxy-api.ts';
import { scriptApi } from './script-api.ts';
import { startRun } from './script-run.ts';
import { loginFlows } from './login-flows.ts';
import { readSession } from './login-state.ts';
import { serviceName, services, type LoginStatus, type Service } from './services.ts';
import { pickRandom } from './random.ts';
import { findScreen, screenViewUrl } from './screen.ts';
import { decrypt, encrypt } from './secret.ts';
import { raiseWindowsOf } from './x11.ts';

export const api = Router();
api.use('/proxies', proxyApi);
api.use('/presets', presetApi);
api.use(campaignApi);
api.use(scriptApi);
api.use(logApi);
api.use(scheduleApi);

async function usernamesOf(items: WithId<ProfileDoc>[]): Promise<Map<string, string>> {
  const found = await accounts
    .find({ _id: { $in: items.map((p) => p.accountId) } }, { projection: { username: 1 } })
    .toArray();
  return new Map(found.map((a) => [a._id.toHexString(), a.username]));
}

api.get('/state', async (req, res) => {
  const proxyDocs = await proxies.find().sort({ _id: 1 }).toArray();
  const [screen, accountViews] = await Promise.all([findScreen(), loadAccountViews(proxyDocs)]);
  res.json({
    maxOpen: config.maxOpen,
    load: currentLoad(),
    screen: {
      ready: screen.ready,
      viewUrl: screen.virtual ? screenViewUrl(req.hostname) : null,
    },
    proxies: proxyDocs.map((p) => ({
      id: p._id,
      protocol: p.protocol,
      address: p.host ? `${p.host}:${p.port}` : '',
      username: p.username ?? '',
      check: p.check ?? null,
      // Không gửi key ra trình duyệt.
      rotating: p.rotate
        ? {
            changedAt: p.rotate.changedAt ?? null,
            nextChangeAt: p.rotate.nextChangeAt ?? null,
            error: p.rotate.error ?? null,
          }
        : null,
    })),
    accounts: accountViews,
  });
});

api.get('/metrics', async (_req, res) => {
  const { browsers, ...machine } = await readMetrics();
  const owners = await profiles.find({ dir: { $in: browsers.map((b) => b.dir) } }).toArray();
  const usernames = await usernamesOf(owners);
  const ownerByDir = new Map(owners.map((p) => [p.dir, p.accountId.toHexString()]));
  res.json({
    ...machine,
    browsers: browsers.map(({ dir, ...usage }) => {
      const accountId = ownerByDir.get(dir) ?? null;
      return {
        ...usage,
        accountId,
        username: (accountId && usernames.get(accountId)) ?? dir,
      };
    }),
  });
});

// Tài khoản đã có thì cập nhật mật khẩu, ghi chú; browser của nó giữ nguyên.
api.post('/accounts', async (req, res) => {
  if (typeof req.body?.text !== 'string') throw new HttpError(400, 'Thiếu danh sách tài khoản');
  const service = req.body?.service;
  if (!services.includes(service)) throw new HttpError(400, 'Chọn loại tài khoản: Google hoặc Facebook');
  const { accounts: lines, invalidLines } = parseAccounts(req.body.text);
  if (lines.length === 0) throw new HttpError(400, 'Danh sách chưa có tài khoản nào hợp lệ');

  const now = new Date();
  const result = await accounts.bulkWrite(
    lines.map(({ username, password, note }) => ({
      updateOne: {
        filter: { service, username },
        update: {
          $set: {
            updatedAt: now,
            ...(password && { password: encrypt(password) }),
            ...(note && { note }),
          },
          $setOnInsert: { createdAt: now },
        },
        upsert: true,
      },
    })),
  );
  res.json({
    added: result.upsertedCount,
    updated: result.matchedCount,
    invalidLines,
  });
});

api.get('/accounts/:id/password', async (req, res) => {
  const account = await accounts.findOne({ _id: parseIds([req.params.id])[0] });
  if (!account?.password) throw new HttpError(404, 'Tài khoản này chưa lưu mật khẩu');
  res.set('Cache-Control', 'no-store').json({ password: decrypt(account.password) });
});

api.post('/accounts/delete', async (req, res) => {
  const ids = parseIds(req.body?.accountIds);
  const owned = await profiles.find({ accountId: { $in: ids } }).toArray();
  if (owned.some((p) => browserState(p.dir) !== 'closed')) {
    throw new HttpError(409, 'Có browser đang mở trong số đã chọn. Đóng lại rồi xóa.');
  }
  for (const profile of owned) {
    await removeProfileDir(profile.dir);
    if (profile.otherDir) await removeProfileDir(profile.otherDir);
    await profiles.deleteOne({ _id: profile._id });
  }
  const result = await accounts.deleteMany({ _id: { $in: ids } });
  await activities.deleteMany({ accountId: { $in: ids } });
  forget();
  res.json({ deleted: result.deletedCount });
});

api.post('/browsers', async (req, res) => {
  const ids = req.body?.accountIds === undefined ? undefined : parseIds(req.body.accountIds);
  res.json({ created: await ensureProfiles(ids) });
});

// Đăng nhập Google hoặc Facebook tùy loại tài khoản, chạy như một lượt script (xem ở trang Script).
api.post('/accounts/login', async (req, res) => {
  const ids = parseIds(req.body?.accountIds);
  const list = await accounts.find({ _id: { $in: ids }, service: { $exists: true } }).toArray();
  if (list.length === 0) throw new HttpError(409, 'Các tài khoản đã chọn chưa có loại Google hay Facebook');
  await ensureProfiles(list.map((a) => a._id));
  const owned = await profiles.find({ accountId: { $in: list.map((a) => a._id) } }).toArray();
  const accountOf = new Map(list.map((a) => [a._id.toHexString(), a]));
  const busy = owned.filter((p) => browserState(p.dir) !== 'closed');
  const ready = owned.filter((p) => browserState(p.dir) === 'closed');
  if (ready.length === 0) throw new HttpError(409, 'Browser của các tài khoản này đang mở. Đóng lại rồi đăng nhập.');
  const items = ready
    .map((profile) => {
      const account = accountOf.get(profile.accountId.toHexString())!;
      return {
        profile,
        username: account.username,
        code: loginFlows[account.service!],
      };
    })
    .sort((a, b) => a.username.localeCompare(b.username));
  const id = await startRun(items, {
    scriptName: 'Đăng nhập',
    code: '',
    concurrency: Math.min(config.loginConcurrency, config.maxOpen),
    // Thêm thời gian chờ người giải captcha.
    timeoutMinutes: 5 + config.captchaWaitMinutes,
    closeAfter: true,
    onStart: (profile) => setLogin(profile._id, 'logging_in', 'Đang đăng nhập'),
    onNotify: (profile, text) => setLogin(profile._id, 'logging_in', text),
    onFinish: async (profile, item) => {
      const result = (item.result ?? {}) as {
        status?: unknown;
        message?: unknown;
        fingerprint?: unknown;
      };
      const status = loginStatuses.includes(result.status as LoginStatus) ? (result.status as LoginStatus) : 'failed';
      const message = String(
        result.message ?? item.error ?? (item.status === 'stopped' ? 'Đã dừng' : 'Không rõ kết quả'),
      );
      await setLogin(profile._id, item.status === 'stopped' ? 'logged_out' : status, message.slice(0, 300));
      if (result.fingerprint && typeof result.fingerprint === 'object') {
        await profiles.updateOne(
          { _id: profile._id },
          {
            $set: {
              observed: {
                ...(result.fingerprint as Record<string, string>),
                at: new Date(),
              },
            },
          },
        );
      }
    },
  });
  res.json({
    id,
    started: items.length,
    busy: busy.length,
    skipped: ids.length - list.length,
  });
});

const loginStatuses: LoginStatus[] = ['logged_in', 'logged_out', 'needs_verification', 'failed'];

async function setLogin(profileId: ObjectId, status: LoginStatus, message: string) {
  await profiles.updateOne({ _id: profileId }, { $set: { login: { status, at: new Date(), message } } });
}

// Kiểm tra nhanh bằng cookie trong profile, không mở browser.
api.post('/accounts/check-login', async (req, res) => {
  const list = await accounts
    .find({
      _id: { $in: parseIds(req.body?.accountIds) },
      service: { $exists: true },
    })
    .toArray();
  const owned = await profiles.find({ accountId: { $in: list.map((a) => a._id) } }).toArray();
  const serviceOf = new Map(list.map((a) => [a._id.toHexString(), a.service!]));
  let loggedIn = 0;
  for (const profile of owned) {
    if (profile.login?.status === 'logging_in') continue;
    let session: boolean | undefined;
    try {
      session = await readSession(profile.dir, serviceOf.get(profile.accountId.toHexString())!);
    } catch (error) {
      console.error('Không đọc được cookie:', error);
      await setLogin(profile._id, 'failed', 'Không đọc được cookie của browser');
      continue;
    }
    if (session) loggedIn++;
    // Không có cookie nhưng đang chờ xác minh tay: giữ nguyên để không mất lời nhắc.
    if (!session && profile.login?.status === 'needs_verification') continue;
    await setLogin(
      profile._id,
      session ? 'logged_in' : 'logged_out',
      session === undefined
        ? 'Browser chưa mở lần nào'
        : session
          ? 'Có phiên đăng nhập trong cookie'
          : 'Không có phiên đăng nhập',
    );
  }
  res.json({
    checked: owned.length,
    loggedIn,
    withoutBrowser: list.length - owned.length,
  });
});

api.post('/accounts/service', async (req, res) => {
  const service = req.body?.service;
  if (!services.includes(service)) throw new HttpError(400, 'Loại tài khoản phải là Google hoặc Facebook');
  try {
    const result = await accounts.updateMany({ _id: { $in: parseIds(req.body?.accountIds) } }, { $set: { service } });
    res.json({ changed: result.modifiedCount });
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new HttpError(409, `Đã có tài khoản ${serviceName[service as Service]} cùng tên với một trong số đã chọn`);
    throw error;
  }
});

async function openAll(items: WithId<ProfileDoc>[], url: string | undefined) {
  const screen = await findScreen();
  if (!screen.ready) {
    throw new HttpError(503, 'Chưa có màn hình để hiện browser. Chạy "npm run infra" để bật màn hình ảo.');
  }
  const usernames = await usernamesOf(items);
  // Tài khoản cần làm tay: không đổi IP. Mở lại bằng IP khác với lúc gặp xác minh thì Google, Facebook dễ đá phiên.
  await rotateProxiesOf(items.filter((p) => browserState(p.dir) === 'closed' && !p.manual));
  const opened: string[] = [];
  const failed: { username: string; reason: string }[] = [];
  let overLimit = 0;

  // Bật lần lượt để máy không bị dồn tải.
  for (const profile of items) {
    const username = usernames.get(profile.accountId.toHexString()) ?? profile.dir;
    if (browserState(profile.dir) !== 'closed') continue;
    if (countOpen() >= config.maxOpen) {
      overLimit++;
      continue;
    }
    const startedAt = new Date();
    try {
      await launchProfile(profile, { label: username, url, env: screen.env });
      opened.push(username);
      await record({
        accountId: profile.accountId,
        kind: 'open',
        startedAt,
        at: new Date(),
        status: 'ok',
        ...(url && { message: url }),
      });
    } catch (error) {
      console.error(`Không bật được browser của ${username}:`, error);
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ username, reason });
      await record({
        accountId: profile.accountId,
        kind: 'open',
        startedAt,
        at: new Date(),
        status: 'failed',
        message: reason.slice(0, 500),
      });
    }
  }
  return { opened, failed, overLimit };
}

api.post('/browsers/open', async (req, res) => {
  const url = parseStartUrl(req.body?.url);
  const items = await profiles.find({ accountId: { $in: parseIds(req.body?.accountIds) } }).toArray();
  if (items.length === 0) throw new HttpError(409, 'Các tài khoản đã chọn chưa có browser. Bấm Tạo browser trước.');
  res.json(await openAll(items, url));
});

api.post('/browsers/open-random', async (req, res) => {
  const url = parseStartUrl(req.body?.url);
  const count = req.body?.count;
  if (!Number.isInteger(count) || count < 1) throw new HttpError(400, 'Số browser cần mở phải từ 1 trở lên');
  const closed = (await profiles.find().toArray()).filter((p) => browserState(p.dir) === 'closed');
  if (closed.length === 0) throw new HttpError(409, 'Không còn browser nào để mở thêm, tất cả đang mở hoặc chưa tạo');
  res.json(await openAll(pickRandom(closed, count), url));
});

// Đóng các browser được chọn, hoặc tất cả.
// Đổi trình duyệt. Mỗi loại có thư mục riêng, đổi lại thì đăng nhập cũ vẫn còn.
api.post('/browsers/engine', async (req, res) => {
  const engine = req.body?.engine;
  if (!engines.includes(engine)) throw new HttpError(400, 'Loại trình duyệt không hợp lệ');
  const platform = req.body?.platform;
  if (platform !== undefined && !fingerprintPlatforms.includes(platform))
    throw new HttpError(400, 'Hệ điều hành không hợp lệ');
  if (!engineInstalled(engine))
    throw new HttpError(409, 'Chưa cài Fingerprint-Chromium. Chạy: bash scripts/install-fingerprint-chromium.sh');
  const targets = await profiles.find({ accountId: { $in: parseIds(req.body?.accountIds) } }).toArray();
  const changing = targets.filter(
    (p) => (p.engine ?? 'chrome') !== engine || (platform && p.fingerprint?.platform !== platform),
  );
  if (changing.some((p) => browserState(p.dir) !== 'closed')) {
    throw new HttpError(409, 'Có browser đang mở trong số đã chọn. Đóng lại rồi đổi.');
  }
  let fresh = 0;
  for (const profile of changing) {
    const switching = (profile.engine ?? 'chrome') !== engine;
    const dir = switching ? (profile.otherDir ?? new ObjectId().toHexString()) : profile.dir;
    if (switching && !profile.otherDir) fresh++;
    createProfileDir(dir);
    // Giữ seed khi chỉ đổi hệ điều hành, để vẫn là cùng một "máy".
    const fingerprint =
      engine === 'fingerprint'
        ? {
            ...(profile.fingerprint ?? newFingerprint()),
            ...(platform && { platform }),
          }
        : profile.fingerprint;
    await profiles.updateOne(
      { _id: profile._id },
      {
        $set: {
          dir,
          engine,
          ...(fingerprint && { fingerprint }),
          ...(switching && { otherDir: profile.dir }),
        },
      },
    );
  }
  // fresh: số browser sang thư mục mới tinh, phải đăng nhập lại.
  res.json({
    changed: changing.length,
    skipped: targets.length - changing.length,
    fresh,
  });
});

api.post('/browsers/close', async (req, res) => {
  const filter = req.body?.accountIds === undefined ? {} : { accountId: { $in: parseIds(req.body.accountIds) } };
  const open = (await profiles.find(filter).toArray()).filter((p) => browserState(p.dir) === 'open');
  const usernames = await usernamesOf(open);
  const results = await Promise.all(open.map((p) => closeBrowser(p.dir)));
  await Promise.all(
    open.map((p, i) =>
      record({
        accountId: p.accountId,
        kind: 'close',
        at: new Date(),
        status: results[i] ? 'ok' : 'failed',
        ...(!results[i] && { message: 'Browser không chịu đóng' }),
      }),
    ),
  );
  res.json({
    closed: results.filter(Boolean).length,
    stuck: open.filter((_, i) => !results[i]).map((p) => usernames.get(p.accountId.toHexString()) ?? p.dir),
  });
});

// Nhật ký của một browser, mới nhất trước.
api.get('/accounts/:id/activities', async (req, res) => {
  const accountId = parseIds([req.params.id])[0]!;
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const list = await activities.find({ accountId }).sort({ at: -1 }).limit(limit).toArray();
  res.json(
    list.map(({ _id, accountId: _, scriptId: __, ...rest }) => ({
      id: _id,
      ...rest,
    })),
  );
});

// Đưa cửa sổ browser lên trước trên màn hình ảo, giao diện mở trang Xem màn hình sau đó.
api.post('/browsers/focus', async (req, res) => {
  const profile = await profiles.findOne({
    accountId: parseIds([req.body?.accountId])[0],
  });
  const pid = profile && runningPid(profile.dir);
  if (!pid) throw new HttpError(409, 'Browser này đang đóng');
  const screen = await findScreen();
  if (!screen.ready) throw new HttpError(503, 'Màn hình ảo chưa chạy. Chạy "npm run infra".');
  // Màn hình ảo, hoặc desktop X11 của người dùng. Wayland không cho chương trình khác đưa cửa sổ lên.
  const display = screen.env.DISPLAY ?? process.env.DISPLAY;
  res.json({ raised: display ? await raiseWindowsOf(display, pid) : 0 });
});
