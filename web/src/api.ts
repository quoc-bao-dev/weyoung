export type BrowserState = 'none' | 'closed' | 'opening' | 'open';

export type Service = 'google' | 'facebook';
export type LoginStatus = 'logged_in' | 'logged_out' | 'needs_verification' | 'failed' | 'logging_in';

export type ActivityStatus = 'ok' | 'failed' | 'stopped' | 'needs_verification';

// Thống kê lượt chạy của một script (hoặc của đăng nhập) trên một tài khoản.
export interface RunStat {
  key: string; // id script, hoặc "login"
  name: string;
  kind: 'login' | 'script';
  count: number;
  ok: number;
  lastAt: string;
  lastStatus: ActivityStatus;
  lastOkAt: string | null;
}

export interface Preset {
  id: string;
  name: string;
  filters: Record<string, string | number>;
}

export type CampaignStatus = 'draft' | 'running' | 'reached' | 'exhausted' | 'stopped' | 'interrupted' | 'error';

export interface Campaign {
  id: string;
  name: string;
  scriptName: string;
  filterText: string;
  target: number;
  batchSize: number;
  timeoutMinutes: number;
  proxyMode: 'keep' | 'fill' | 'rotating';
  skipManual: boolean;
  scheduleId?: string; // chạy theo lịch
  status: CampaignStatus;
  message?: string;
  successes: number;
  tried: number;
  failed: number;
  startedAt: string;
  finishedAt?: string;
  running: boolean;
  rounds: { startedAt: string; finishedAt?: string; size: number; ok: number; proxyNote?: string }[];
  // Chỉ có khi xem một chiến dịch:
  items?: {
    accountId: string;
    username: string;
    round: number;
    status: ActivityStatus;
    message?: string;
    at: string;
  }[];
  current?: { accountId: string; username: string; status: RunStatus; lastLog: string | null }[];
}

export interface Schedule {
  id: string;
  name: string;
  sourceCampaignId: string;
  config: {
    name: string;
    target: number;
    batchSize: number;
    timeoutMinutes: number;
    proxyMode: 'keep' | 'fill' | 'rotating';
    proxyCount: number;
    skipManual: boolean;
  };
  repeat: 'once' | 'daily';
  enabled: boolean;
  nextAt?: string;
  waitingSince?: string;
  running: boolean;
  createdAt: string;
  history: { at: string; dueAt: string; result: 'started' | 'missed' | 'error'; campaignId?: string; message?: string }[];
}

export interface Activity {
  id: string;
  kind: 'open' | 'close' | 'login' | 'script';
  at: string;
  startedAt?: string;
  status: ActivityStatus;
  name?: string;
  message?: string;
  runId?: string;
  logs?: string[];
}

// Một dòng ở trang Nhật ký: việc đã làm kèm browser lúc đó.
export interface LogEntry {
  id: string;
  accountId: string;
  kind: Activity['kind'];
  at: string;
  startedAt?: string;
  durationMs: number | null;
  status: ActivityStatus;
  name?: string;
  scriptId?: string;
  runId?: string;
  message?: string;
  username: string | null;
  service: Service | null;
  engine: 'fingerprint' | 'chrome' | null;
  platform: string | null;
  proxy?: string;
  ip?: string;
  logLines?: number;
  logs?: string[];
}

export interface LogPage {
  total: number;
  byStatus: Record<ActivityStatus, number>;
  items: LogEntry[];
}

export type LogQuery = Partial<Record<'from' | 'to' | 'kind' | 'status' | 'script' | 'engine' | 'q', string>>;

export function logQueryString(query: LogQuery, extra: Record<string, string | number> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...extra })) if (value !== '' && value !== undefined) params.set(key, String(value));
  return params.toString();
}

export interface Account {
  id: string;
  service: Service | null;
  login: { status: LoginStatus; at: string; message?: string } | null;
  // cần làm tay; ip, proxy: lúc chạy không thành công
  manual: { at: string; reason: string; source: string; ip?: string; proxy?: string; keptOpen?: boolean } | null;
  fingerprint: {
    seed: number;
    os: 'windows' | 'macos' | 'linux';
    timezone: string | null;
    observed: ({ at: string } & Record<string, string | number | null>) | null;
  } | null;
  username: string;
  note: string;
  hasPassword: boolean;
  browser: BrowserState;
  engine: 'fingerprint' | 'chrome' | null;
  platform: 'windows' | 'macos' | 'linux' | null;
  proxyId: string | null;
  proxyPending: boolean; // đang mở bằng proxy cũ, mở lại mới đổi
  lastOpenedAt: string | null;
  openCount: number;
  runs: RunStat[];
}

export interface Proxy {
  id: string;
  protocol: string;
  address: string;
  username: string;
  check:
    { ok: true; ip: string; ms: number; timezone?: string; country?: string } | { ok: false; error: string } | null;
  rotating: { changedAt: string | null; nextChangeAt: string | null; error: string | null } | null;
}

export interface Script {
  id: string;
  name: string;
  code: string;
  updatedAt: string;
}

export type RunStatus = 'waiting' | 'running' | 'done' | 'failed' | 'stopped';

export interface Run {
  id: string;
  scriptName: string;
  startedAt: string;
  finishedAt?: string;
  running: boolean;
  items: { accountId: string; username: string; status: RunStatus; logs: string[]; error?: string }[];
}

export interface AppState {
  maxOpen: number;
  load: { cpu: number; memory: number } | null; // phần trăm
  screen: { ready: boolean; viewUrl: string | null };
  accounts: Account[];
  proxies: Proxy[];
}

export interface OpenResult {
  opened: string[];
  failed: { username: string; reason: string }[];
  overLimit: number;
}

export interface Metrics {
  history: { time: number; cpu: number; memUsed: number }[];
  cores: number;
  memory: { total: number; available: number };
  disk: { total: number; available: number };
  uptimeSeconds: number;
  room: { count: number; limitedBy: 'memory' | 'setting' };
  browsers: {
    accountId: string | null;
    username: string;
    memory: number;
    cpu: number | null;
    processes: number;
    startedAt: number;
  }[];
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...(body !== undefined && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new Error('Không kết nối được backend. Kiểm tra xem server còn chạy không.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Backend trả về lỗi ${response.status}`);
  return data as T;
}

export const api = {
  state: () => request<AppState>('/state'),
  metrics: () => request<Metrics>('/metrics'),
  saveAccounts: (text: string, service: Service) =>
    request<{ added: number; updated: number; invalidLines: number[] }>('/accounts', { text, service }),
  login: (accountIds: string[]) =>
    request<{ id: string; started: number; busy: number; skipped: number }>('/accounts/login', { accountIds }),
  checkLogin: (accountIds: string[]) =>
    request<{ checked: number; loggedIn: number; withoutBrowser: number }>('/accounts/check-login', { accountIds }),
  setService: (accountIds: string[], service: Service) =>
    request<{ changed: number }>('/accounts/service', { accountIds, service }),
  password: (id: string) => request<{ password: string }>(`/accounts/${id}/password`),
  saveProxies: (text: string, protocol: string) =>
    request<{ added: number; updated: number; invalidLines: number[] }>('/proxies', { text, protocol }),
  checkProxies: (proxyIds: string[]) => request<{ total: number; ok: number }>('/proxies/check', { proxyIds }),
  deleteProxies: (proxyIds: string[]) => request<{ deleted: number }>('/proxies/delete', { proxyIds }),
  assignProxies: (accountIds: string[], proxyIds: string[]) =>
    request<{ assigned: number; withoutBrowser: number }>('/proxies/assign', { accountIds, proxyIds }),
  setEngine: (accountIds: string[], engine: string, platform?: string) =>
    request<{ changed: number; skipped: number; fresh: number }>('/browsers/engine', { accountIds, engine, platform }),
  deleteAccounts: (accountIds: string[]) => request<{ deleted: number }>('/accounts/delete', { accountIds }),
  createBrowsers: (accountIds?: string[]) => request<{ created: number }>('/browsers', { accountIds }),
  open: (accountIds: string[], url: string) => request<OpenResult>('/browsers/open', { accountIds, url }),
  openRandom: (count: number, url: string) => request<OpenResult>('/browsers/open-random', { count, url }),
  saveRotateKeys: (text: string, protocol: string) =>
    request<{ added: number; updated: number; invalidLines: number[]; failed: number }>('/proxies/rotating', {
      text,
      protocol,
    }),
  rotate: (proxyIds: string[]) => request<{ total: number }>('/proxies/rotate', { proxyIds }),
  scripts: () => request<Script[]>('/scripts'),
  saveScript: (script: { id?: string; name: string; code: string }) => request<{ id: string }>('/scripts', script),
  deleteScript: (id: string) => request<{ ok: true }>('/scripts/delete', { id }),
  startRun: (body: {
    scriptId: string;
    accountIds: string[];
    concurrency: number;
    timeoutMinutes: number;
    closeAfter: boolean;
  }) => request<{ id: string; skipped: number }>('/runs', body),
  latestRun: () => request<{ id: string | null }>('/runs/latest'),
  run: (id: string) => request<Run>(`/runs/${id}`),
  stopRun: (id: string) => request<{ stopped: boolean }>(`/runs/${id}/stop`, {}),
  activities: (accountId: string) => request<Activity[]>(`/accounts/${accountId}/activities?limit=100`),
  logs: (query: LogQuery, skip: number, limit: number) =>
    request<LogPage>(`/logs?${logQueryString(query, { skip, limit })}`),
  log: (id: string) => request<LogEntry>(`/logs/${id}`),
  logScripts: () => request<{ id: string; name: string }[]>('/log-scripts'),
  logExportUrl: (query: LogQuery) => `/api/logs-export?${logQueryString(query)}`,
  presets: () => request<Preset[]>('/presets'),
  savePreset: (name: string, filters: object) => request<{ replaced: boolean }>('/presets', { name, filters }),
  deletePreset: (id: string) => request<{ ok: true }>('/presets/delete', { id }),
  campaigns: () => request<Campaign[]>('/campaigns'),
  campaign: (id: string) => request<Campaign>(`/campaigns/${id}`),
  startCampaign: (body: {
    name: string;
    scriptId: string;
    filters: object;
    target: number;
    batchSize: number;
    timeoutMinutes: number;
    proxyMode: 'keep' | 'fill' | 'rotating';
    proxyIds: string[];
    skipManual: boolean;
    keepManualOpen: boolean;
    start?: boolean; // false: chỉ lưu, chưa chạy
  }) => request<{ id: string }>('/campaigns', body),
  rerunCampaign: (id: string) => request<{ id: string }>(`/campaigns/${id}/rerun`, {}),
  stopCampaign: (id: string) => request<{ stopped: boolean }>(`/campaigns/${id}/stop`, {}),
  schedules: () => request<Schedule[]>('/schedules'),
  createSchedule: (body: { campaignId: string; runAt: string; repeat: 'once' | 'daily'; name: string }) =>
    request<{ id: string }>('/schedules', body),
  setScheduleEnabled: (id: string, enabled: boolean) => request<{ ok: true }>(`/schedules/${id}/enabled`, { enabled }),
  deleteSchedule: (id: string) => request<{ ok: true }>('/schedules/delete', { id }),
  clearManual: (accountIds: string[]) => request<{ cleared: number }>('/accounts/manual/clear', { accountIds }),
  focus: (accountId: string) => request<{ raised: number }>('/browsers/focus', { accountId }),
  close: (accountIds?: string[]) => request<{ closed: number; stuck: string[] }>('/browsers/close', { accountIds }),
};
