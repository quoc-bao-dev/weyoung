// Tiến trình con chạy script của người dùng cho một tài khoản. Tách riêng để script lỗi hay treo
// không kéo theo backend, và dừng được bằng cách giết tiến trình.
import { chromium } from 'patchright-core';

interface Job {
  cdpUrl: string;
  code: string;
  account: { username: string; password: string; note: string };
}

type Message =
  | { type: 'log'; text: string }
  | { type: 'notify'; text: string }
  | { type: 'done'; result?: unknown } | { type: 'error'; message: string };

const send = (message: Message) => new Promise<void>((resolve) => process.send!(message, () => resolve()));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rand = (min: number, max: number) => Math.floor(min + Math.random() * (max - min + 1));
const AsyncFunction = (async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

process.once('message', async (job: Job) => {
  try {
    const browser = await chromium.connectOverCDP(job.cdpUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());
    const log = (...parts: unknown[]) =>
      void send({
        type: 'log',
        text: parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' '),
      });
    // Báo trạng thái giữa chừng cho giao diện, ví dụ đang chờ người giải captcha.
    const notify = (text: unknown) => void send({ type: 'notify', text: String(text) });
    const run = new AsyncFunction('page', 'context', 'account', 'log', 'sleep', 'rand', 'notify', job.code);
    const result = await run(page, context, job.account, log, sleep, rand, notify);
    // JSON hóa để chỉ gửi dữ liệu thuần về backend.
    await send({
      type: 'done',
      result: result === undefined ? undefined : JSON.parse(JSON.stringify(result)),
    });
  } catch (error) {
    await send({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  // Chỉ ngắt kết nối, không đóng browser: backend đóng bằng SIGINT để giữ cookie.
  process.exit(0);
});
