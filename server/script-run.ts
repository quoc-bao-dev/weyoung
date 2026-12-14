// Chạy một script trên nhiều tài khoản: mỗi tài khoản bật browser kèm cổng điều khiển nội bộ,
// một tiến trình con kết nối vào và chạy script, xong thì đóng browser.
import { fork, type ChildProcess } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ObjectId, type WithId } from 'mongodb';
import { browserState, closeBrowser, countOpen } from './chrome.ts';
import { config } from './config.ts';
import { record } from './activity.ts';
import { accounts, runs, type ActivityDoc, type ProfileDoc, type RunDoc, type RunItem } from './db.ts';
import { launchProfile, rotateProxiesOf } from './launch.ts';
import { findScreen } from './screen.ts';
import { decrypt } from './secret.ts';

const MAX_LOG_LINES = 300;
// Bật browser lần lượt, cách nhau chừng này: bật cả lượt cùng lúc làm CPU vọt lên và Chrome mở quá hạn.
const LAUNCH_GAP_MS = 1500;
let nextLaunchAt = 0;

// Giữ chỗ bật browser: chờ tới lượt mình rồi đẩy mốc cho người sau.
async function launchTurn(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextLaunchAt);
  nextLaunchAt = at + LAUNCH_GAP_MS;
  if (at > now) await sleep(at - now);
}
const childPath = path.join(import.meta.dirname, 'script-child.ts');

interface Active {
  doc: WithId<RunDoc>;
  done?: Promise<void>;
  stopping: boolean;
  children: Set<ChildProcess>;
}
const active = new Map<string, Active>();

export interface RunOptions {
  scriptName: string;
  scriptId?: ObjectId; // không có: lượt đăng nhập
  code: string;
  concurrency: number;
  timeoutMinutes: number;
  closeAfter: boolean;
  // Luôn đóng browser, kể cả khi script xin để mở (chiến dịch: không để browser chiếm chỗ của lượt sau).
  forceClose?: boolean;
  // Với forceClose: vẫn để mở tài khoản này (ví dụ cần làm tay và còn chỗ). Gọi khi đã có kết quả.
  keepOpenFor?: (profile: WithId<ProfileDoc>, item: RunItem) => boolean;
  skipRotate?: boolean; // đã đổi IP proxy trước khi gọi (chiến dịch)
  // Gọi khi một tài khoản bắt đầu và kết thúc, ví dụ để ghi trạng thái đăng nhập.
  onStart?: (profile: WithId<ProfileDoc>) => Promise<void>;
  onFinish?: (profile: WithId<ProfileDoc>, item: RunItem) => Promise<void>;
  // Script gọi notify(text) giữa chừng.
  onNotify?: (profile: WithId<ProfileDoc>, text: string) => Promise<void>;
}

export interface RunEntry {
  profile: WithId<ProfileDoc>;
  username: string;
  code?: string; // khác script chung, ví dụ đăng nhập Google hay Facebook tùy tài khoản
}

// Script trả về { status, message, keepOpen } theo quy ước của script đăng nhập.
type Verdict = { status?: unknown; message?: unknown; keepOpen?: unknown };

export async function startRun(items: RunEntry[], options: RunOptions) {
  const doc: WithId<RunDoc> = {
    _id: new ObjectId(),
    scriptName: options.scriptName,
    startedAt: new Date(),
    concurrency: options.concurrency,
    items: items.map(({ profile, username }) => ({
      accountId: profile.accountId,
      username,
      status: 'waiting',
      logs: [],
    })),
  };
  await runs.insertOne(doc);
  const run: Active = { doc, stopping: false, children: new Set() };
  active.set(doc._id.toHexString(), run);
  run.done = execute(run, items, options)
    .catch((error) => console.error('Lượt chạy script lỗi:', error))
    .finally(async () => {
      doc.finishedAt = new Date();
      await save(run);
      active.delete(doc._id.toHexString());
    });
  return doc._id;
}

export function runView(id: string): WithId<RunDoc> | undefined {
  return active.get(id)?.doc;
}

// Chờ một lượt chạy xong hẳn (mọi tài khoản đã xong và đã ghi xuống MongoDB).
export async function runDone(id: string): Promise<void> {
  await active.get(id)?.done;
}

export function isRunning(id: string): boolean {
  return active.has(id);
}

export function stopRun(id: string): boolean {
  const run = active.get(id);
  if (!run) return false;
  run.stopping = true;
  for (const child of run.children) child.kill('SIGKILL');
  return true;
}

// Ghi xuống MongoDB thưa thôi: log thay đổi liên tục.
let saving = Promise.resolve();
function save(run: Active): Promise<void> {
  saving = saving
    .then(() => runs.replaceOne({ _id: run.doc._id }, run.doc).then(() => undefined))
    .catch(() => undefined);
  return saving;
}

function log(run: Active, item: RunItem, text: string) {
  const time = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  item.logs.push(`${time} ${text}`);
  if (item.logs.length > MAX_LOG_LINES) item.logs.splice(0, item.logs.length - MAX_LOG_LINES);
}

async function execute(run: Active, items: RunEntry[], options: RunOptions) {
  if (!options.skipRotate)
    await rotateProxiesOf(items.map((i) => i.profile).filter((p) => browserState(p.dir) === 'closed'));
  const queue = items.map((entry, index) => ({
    ...entry,
    item: run.doc.items[index]!,
  }));
  const timer = setInterval(() => void save(run), 2000);
  try {
    await Promise.all(
      Array.from({ length: Math.min(options.concurrency, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await runOne(run, next, next.item, options);
      }),
    );
  } finally {
    clearInterval(timer);
  }
}

// Kết quả của một tài khoản theo quy ước của script: xong, lỗi, đã dừng hay cần xác minh.
export function itemOutcome(item: RunItem): { status: ActivityDoc['status']; message?: string } {
  const verdict = typeof item.result === 'object' && item.result ? (item.result as Verdict) : {};
  const status =
    verdict.status === 'needs_verification'
      ? 'needs_verification'
      : (({ done: 'ok', stopped: 'stopped' } as const)[item.status as 'done' | 'stopped'] ?? 'failed');
  const message = item.error ?? verdict.message;
  return { status, ...(message !== undefined && { message: String(message).slice(0, 500) }) };
}

async function runOne(run: Active, entry: RunEntry, item: RunItem, options: RunOptions) {
  const { profile } = entry;
  await runOneInner(run, entry, item, options);
  // Chỉ ghi nhật ký khi đã thật sự bắt đầu: bị dừng lúc đang chờ thì không tính là một lần chạy.
  if (item.startedAt) {
    const { status, message } = itemOutcome(item);
    await record({
      accountId: profile.accountId,
      kind: options.scriptId ? 'script' : 'login',
      name: options.scriptName,
      ...(options.scriptId && { scriptId: options.scriptId }),
      runId: run.doc._id,
      startedAt: item.startedAt,
      at: item.finishedAt ?? new Date(),
      status,
      ...(message !== undefined && { message }),
      logs: [...item.logs],
    });
  }
  await options.onFinish?.(profile, item).catch((error) => console.error('Không ghi được kết quả:', error));
}

async function runOneInner(run: Active, entry: RunEntry, item: RunItem, options: RunOptions) {
  const { profile } = entry;
  const finish = (status: RunItem['status'], error?: string) => {
    item.status = status;
    item.finishedAt = new Date();
    if (error) item.error = error;
  };
  if (run.stopping) return finish('stopped');
  if (browserState(profile.dir) !== 'closed') return finish('failed', 'Browser đang mở. Đóng lại rồi chạy.');

  // Chờ tới khi còn chỗ theo giới hạn số browser mở cùng lúc. Xem lại sau khi tới lượt bật:
  // nhiều tài khoản cùng thấy còn chỗ thì chỉ người tới lượt trước được bật.
  let waitLogged = false;
  for (;;) {
    while (countOpen() >= config.maxOpen) {
      if (run.stopping) return finish('stopped');
      if (!waitLogged) {
        log(run, item, `Đang chờ chỗ trống: đã mở ${config.maxOpen} browser (MAX_OPEN)`);
        waitLogged = true;
      }
      await sleep(1000);
    }
    await launchTurn();
    if (run.stopping) return finish('stopped');
    if (countOpen() < config.maxOpen) break;
  }
  item.status = 'running';
  item.startedAt = new Date();
  await options.onStart?.(profile);
  let opened = false;
  let keepOpen = false;
  try {
    const screen = await findScreen();
    if (!screen.ready) throw new Error('Chưa có màn hình ảo. Chạy "npm run infra".');
    const account = await accounts.findOne({ _id: profile.accountId });
    if (!account) throw new Error('Tài khoản đã bị xóa');

    log(run, item, 'Bật browser');
    // File cổng của lần chạy trước còn sót thì sẽ đọc nhầm cổng cũ.
    await rm(path.join(config.profilesDir, profile.dir, 'DevToolsActivePort'), {
      force: true,
    });
    // Cổng 0: Chrome tự chọn cổng trống, chỉ nghe trên 127.0.0.1.
    await launchProfile(profile, {
      label: item.username,
      extraArgs: ['--remote-debugging-port=0'],
      env: screen.env,
    });
    opened = true;
    const cdpUrl = `http://127.0.0.1:${await debugPort(profile.dir)}`;
    item.ran = true;
    log(run, item, 'Chạy script');

    const outcome = await runChild(
      run,
      cdpUrl,
      { ...options, code: entry.code ?? options.code },
      {
        username: account.username,
        password: account.password ? decrypt(account.password) : '',
        note: account.note ?? '',
      },
      (text) => log(run, item, text),
      (text) => {
        log(run, item, text);
        options.onNotify?.(profile, text).catch((error) => console.error('Không ghi được trạng thái:', error));
      },
    );
    if (outcome.ok && outcome.result !== undefined) item.result = outcome.result;
    const verdict = (outcome.ok && typeof outcome.result === 'object' ? outcome.result : null) as Verdict | null;
    keepOpen = verdict?.keepOpen === true;
    if (run.stopping) finish('stopped');
    else if (!outcome.ok) finish('failed', outcome.error);
    else if (verdict && typeof verdict.status === 'string' && !['logged_in', 'done', 'ok'].includes(verdict.status))
      finish('failed', String(verdict.message ?? verdict.status));
    else finish('done');
  } catch (error) {
    finish(run.stopping ? 'stopped' : 'failed', error instanceof Error ? error.message : String(error));
  } finally {
    // Script xin để mở (ví dụ cần xác minh tay) thì giữ browser cho người làm tiếp.
    if (options.forceClose) keepOpen = opened && (options.keepOpenFor?.(profile, item) ?? false);
    if (opened && keepOpen) log(run, item, 'Để browser mở để làm tay');
    if (opened && options.closeAfter && !keepOpen) {
      log(run, item, 'Đóng browser');
      await closeBrowser(profile.dir);
    }
  }
}

// Chrome ghi cổng đã chọn vào DevToolsActivePort trong thư mục profile.
async function debugPort(dir: string): Promise<number> {
  const file = path.join(config.profilesDir, dir, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    const port = Number((await readFile(file, 'utf8').catch(() => '')).split('\n')[0]);
    if (Number.isInteger(port) && port > 0) return port;
    await sleep(100);
  }
  throw new Error('Browser không mở cổng điều khiển');
}

function runChild(
  run: Active,
  cdpUrl: string,
  options: RunOptions,
  account: { username: string; password: string; note: string },
  onLog: (text: string) => void,
  onNotify: (text: string) => void,
): Promise<{ ok: true; result?: unknown } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    // Không chuyển .env và biến môi trường của backend (SECRET_KEY...) cho script.
    const child = fork(childPath, {
      execArgv: [],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        LANG: process.env.LANG,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      serialization: 'json',
    });
    run.children.add(child);
    let result: { ok: true; result?: unknown } | { ok: false; error: string } | undefined;
    const timeout = setTimeout(() => {
      result ??= {
        ok: false,
        error: `Quá ${options.timeoutMinutes} phút, đã dừng`,
      };
      child.kill('SIGKILL');
    }, options.timeoutMinutes * 60_000);
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8');
      stream?.on('data', (chunk: string) =>
        chunk
          .split('\n')
          .filter(Boolean)
          .forEach((line) => onLog(line.slice(0, 500))),
      );
    }
    child.on('message', (message: { type: string; text?: string; message?: string; result?: unknown }) => {
      if (message.type === 'log') onLog(String(message.text).slice(0, 500));
      if (message.type === 'notify') onNotify(String(message.text).slice(0, 300));
      if (message.type === 'done') result ??= { ok: true, result: message.result };
      if (message.type === 'error')
        result ??= {
          ok: false,
          error: String(message.message).slice(0, 500),
        };
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      run.children.delete(child);
      resolve(
        result ?? {
          ok: false,
          error: run.stopping ? 'Đã dừng' : `Script thoát bất thường (mã ${code})`,
        },
      );
    });
    child.send({ cdpUrl, code: options.code, account });
  });
}
