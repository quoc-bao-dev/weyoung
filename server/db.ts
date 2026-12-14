import { MongoClient, type ObjectId } from 'mongodb';
import { config } from './config.ts';
import type { Engine, Fingerprint } from './engines.ts';
import type { ProxyProtocol } from './proxy-parse.ts';
import type { LoginStatus, Service } from './services.ts';

export interface AccountDoc {
  service?: Service; // không có: tài khoản nhập trước khi có phân loại
  username: string;
  password?: string; // đã mã hóa, xem secret.ts
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProfileDoc {
  accountId: ObjectId;
  dir: string; // tên thư mục nằm trong PROFILES_DIR, của trình duyệt đang dùng
  engine?: Engine; // không có là chrome (browser tạo trước khi có Fingerprint-Chromium)
  fingerprint?: Fingerprint;
  // Thư mục của trình duyệt còn lại, giữ để đổi qua lại không mất đăng nhập.
  otherDir?: string;
  createdAt: Date;
  lastOpenedAt?: Date;
  openCount: number;
  proxyId?: ObjectId;
  openedProxyId?: ObjectId; // proxy browser dùng từ lần mở gần nhất
  login?: { status: LoginStatus; at: Date; message?: string };
  // Đánh dấu cần làm tay, ví dụ chiến dịch chạy script không thành công. Xóa khi bấm Đã xử lý hoặc chạy lại thành công.
  // ip, proxy: lúc chạy không thành công. Mở lại bằng IP khác thì Google, Facebook dễ hỏi xác minh lại.
  manual?: { at: Date; reason: string; source: string; ip?: string; proxy?: string; keptOpen?: boolean };
  // Fingerprint trang web thấy được ở lần đăng nhập gần nhất.
  observed?: { at: Date } & Record<string, string | number | null | Date>;
}

export interface ProxyDoc {
  key: string; // địa chỉ kèm tên đăng nhập, để không lưu trùng
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string; // đã mã hóa, xem secret.ts
  relayPort?: number; // cổng trung chuyển trên 127.0.0.1, xem proxy-relay.ts
  // Proxy xoay theo key, xem proxy-rotate.ts. host rỗng là chưa lấy được proxy nào.
  rotate?: {
    url: string;
    changedAt?: Date;
    nextChangeAt?: Date;
    error?: string;
    errorAt?: Date;
  }; // url đã mã hóa
  createdAt: Date;
  check?:
    | {
        at: Date;
        ok: true;
        ip: string;
        ms: number;
        timezone?: string;
        country?: string;
      }
    | { at: Date; ok: false; error: string };
}

export interface ScriptDoc {
  name: string;
  code: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RunItem {
  accountId: ObjectId;
  username: string;
  result?: unknown; // giá trị script trả về
  status: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
  // Đã bật được browser và bắt đầu chạy script. Lỗi trước đó (màn hình, proxy...) là lỗi môi trường, không phải của tài khoản.
  ran?: boolean;
  logs: string[];
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface RunDoc {
  scriptName: string;
  startedAt: Date;
  finishedAt?: Date;
  concurrency: number;
  items: RunItem[];
}

// Một dòng nhật ký của browser. at là lúc xong việc (mở, đóng xong, script chạy xong).
export interface ActivityDoc {
  accountId: ObjectId;
  kind: 'open' | 'close' | 'login' | 'script';
  at: Date;
  startedAt?: Date;
  status: 'ok' | 'failed' | 'stopped' | 'needs_verification';
  name?: string; // tên script
  scriptId?: ObjectId;
  runId?: ObjectId;
  message?: string;
  logs?: string[];
  // Browser lúc ghi, giữ lại để xem về sau dù tài khoản đã đổi trình duyệt hay proxy.
  username?: string;
  service?: Service;
  engine?: Engine;
  platform?: string;
  proxy?: string; // host:port
  ip?: string; // IP proxy kiểm tra gần nhất
}

// Bộ lọc nhanh: một bộ lọc đặt tên của trang Browser, lưu nguyên như giao diện gửi lên.
export interface PresetDoc {
  name: string;
  filters: Record<string, string | number>;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignItem {
  accountId: ObjectId;
  username: string;
  round: number;
  status: ActivityDoc['status'];
  message?: string;
  env?: boolean; // lỗi môi trường trước khi chạy script: không tính là tài khoản lỗi
  at: Date;
}

// Chiến dịch chạy script tới khi đủ số lần thành công, xem campaign.ts.
export interface CampaignDoc {
  name: string;
  scriptId: ObjectId;
  scriptName: string;
  filters: Record<string, string | number>; // bộ lọc của trang Browser lúc bắt đầu
  filterText: string;
  target: number;
  batchSize: number;
  timeoutMinutes: number;
  // keep: giữ proxy đã gán; fill: gán proxy cho tài khoản chưa có;
  // rotating: đầu mỗi lượt đổi IP các proxy xoay đã chọn rồi gán cho mọi browser trong lượt.
  proxyMode: 'keep' | 'fill' | 'rotating';
  proxyIds: ObjectId[];
  skipManual: boolean;
  // Để browser của tài khoản cần làm tay mở sẵn (trong số chỗ còn trống), giữ nguyên trang và IP.
  keepManualOpen?: boolean;
  scheduleId?: ObjectId; // chạy theo lịch
  // draft: đã lưu cấu hình, chưa chạy (dùng để đặt lịch hoặc chạy sau).
  status: 'draft' | 'running' | 'reached' | 'exhausted' | 'stopped' | 'interrupted' | 'error';
  message?: string;
  successes: number;
  startedAt: Date;
  finishedAt?: Date;
  rounds: { runId?: ObjectId; startedAt: Date; finishedAt?: Date; size: number; ok: number; proxyNote?: string }[];
  items: CampaignItem[];
}

// Cấu hình đủ để chạy lại một chiến dịch, chụp lại lúc đặt lịch.
export interface CampaignConfig {
  name: string;
  scriptId: ObjectId;
  filters: Record<string, string | number>;
  target: number;
  batchSize: number;
  timeoutMinutes: number;
  proxyMode: CampaignDoc['proxyMode'];
  proxyIds: ObjectId[];
  skipManual: boolean;
  keepManualOpen?: boolean;
}

// Lịch chạy chiến dịch, xem schedule.ts.
export interface ScheduleDoc {
  name: string;
  sourceCampaignId: ObjectId; // chiến dịch được chọn lúc đặt lịch
  config: CampaignConfig;
  repeat: 'once' | 'daily';
  enabled: boolean;
  nextAt?: Date; // lần chạy tới; không có là đã xong (lịch một lần)
  waitingSince?: Date; // tới giờ nhưng đang có chiến dịch khác chạy
  createdAt: Date;
  history: { at: Date; dueAt: Date; result: 'started' | 'missed' | 'error'; campaignId?: ObjectId; message?: string }[];
}

const client = new MongoClient(config.mongoUrl, {
  serverSelectionTimeoutMS: 5000,
});
const db = client.db();

export const accounts = db.collection<AccountDoc>('accounts');
export const profiles = db.collection<ProfileDoc>('profiles');
export const proxies = db.collection<ProxyDoc>('proxies');
export const scripts = db.collection<ScriptDoc>('scripts');
export const runs = db.collection<RunDoc>('runs');
export const activities = db.collection<ActivityDoc>('activities');
export const presets = db.collection<PresetDoc>('presets');
export const campaigns = db.collection<CampaignDoc>('campaigns');
export const schedules = db.collection<ScheduleDoc>('schedules');

export async function connect(): Promise<void> {
  await client.connect();
  // Cùng một email có thể vừa là tài khoản Google vừa là tài khoản Facebook.
  await accounts.dropIndex('username_1').catch(() => undefined);
  await accounts.createIndex({ service: 1, username: 1 }, { unique: true });
  await profiles.createIndex({ accountId: 1 }, { unique: true });
  await proxies.createIndex({ key: 1 }, { unique: true });
  await runs.createIndex({ startedAt: -1 });
  await activities.createIndex({ accountId: 1, at: -1 });
  await activities.createIndex({ at: -1 });
  await presets.createIndex({ name: 1 }, { unique: true });
  await campaigns.createIndex({ startedAt: -1 });
  await schedules.createIndex({ enabled: 1, nextAt: 1 });
}
