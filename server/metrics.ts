// Số liệu CPU, RAM, ổ đĩa của máy và của từng browser. Đọc từ /proc nên chỉ chạy trên Linux.
import { readFileSync, readdirSync } from 'node:fs';
import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import { runningPid } from './chrome.ts';
import { config } from './config.ts';

const SAMPLE_MS = 5000;
const KEEP_SAMPLES = (60 * 60 * 1000) / SAMPLE_MS; // một giờ
const CLOCK_TICKS = 100; // USER_HZ trên Linux
const BROWSER_CACHE_MS = 3000;

const DEFAULT_BROWSER_BYTES = 400 * 1024 ** 2; // dùng khi chưa có browser nào đang mở để đo
const RESERVED_BYTES = 1024 ** 3; // chừa lại cho hệ điều hành và chương trình khác

export interface Sample {
  time: number;
  cpu: number; // phần trăm của cả máy
  memUsed: number; // byte
}

export interface BrowserUsage {
  dir: string;
  memory: number; // byte
  cpu: number | null; // phần trăm của cả máy, null khi mới đo lần đầu
  processes: number;
  startedAt: number;
}

interface Proc {
  pid: number;
  ppid: number;
  ticks: number;
  startTicks: number;
}

const history: Sample[] = [];
let lastCpu = cpuTimes();

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.irq + times.idle;
  }
  return { idle, total };
}

function memory() {
  const available = Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))![1]) * 1024;
  return { total: os.totalmem(), available };
}

function takeSample(): void {
  const cpu = cpuTimes();
  const total = cpu.total - lastCpu.total;
  const busy = total > 0 ? 100 * (1 - (cpu.idle - lastCpu.idle) / total) : 0;
  lastCpu = cpu;
  const mem = memory();
  history.push({
    time: Date.now(),
    cpu: Math.min(100, Math.max(0, busy)),
    memUsed: mem.total - mem.available,
  });
  if (history.length > KEEP_SAMPLES) history.shift();
}

export function startSampling(): void {
  setTimeout(takeSample, 500);
  setInterval(takeSample, SAMPLE_MS);
}

export function currentLoad() {
  const last = history.at(-1);
  return last ? { cpu: last.cpu, memory: (100 * last.memUsed) / os.totalmem() } : null;
}

// Tên chương trình nằm trong ngoặc và có thể chứa dấu cách, dấu ngoặc, nên tách từ dấu ")" cuối cùng.
export function parseStat(pid: number, stat: string): Proc {
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return {
    pid,
    ppid: Number(fields[1]),
    ticks: Number(fields[11]) + Number(fields[12]),
    startTicks: Number(fields[19]),
  };
}

export function processTree(root: number, procs: readonly Proc[]): Proc[] {
  const children = Map.groupBy(procs, (p) => p.ppid);
  const tree = procs.filter((p) => p.pid === root);
  for (const proc of tree) tree.push(...(children.get(proc.pid) ?? []));
  return tree;
}

export function roomForMore(input: { open: number; maxOpen: number; available: number; browserMemory: number[] }) {
  const { open, maxOpen, available, browserMemory } = input;
  const average = browserMemory.length
    ? browserMemory.reduce((sum, n) => sum + n, 0) / browserMemory.length
    : DEFAULT_BROWSER_BYTES;
  const byMemory = Math.max(0, Math.floor((available - RESERVED_BYTES) / Math.max(average, 1)));
  const byLimit = Math.max(0, maxOpen - open);
  return {
    count: Math.min(byMemory, byLimit),
    limitedBy: byMemory < byLimit ? 'memory' : 'setting',
  };
}

// PSS chia đều phần bộ nhớ dùng chung giữa các tiến trình, nên cộng lại không bị đếm trùng như RSS.
async function pssBytes(pid: number): Promise<number> {
  try {
    const rollup = await readFile(`/proc/${pid}/smaps_rollup`, 'utf8');
    return Number(/^Pss:\s+(\d+)/m.exec(rollup)?.[1] ?? 0) * 1024;
  } catch {
    return 0; // tiến trình vừa thoát
  }
}

let previous = { time: 0, ticks: new Map<number, number>() };

async function measureBrowsers(): Promise<BrowserUsage[]> {
  const procs: Proc[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      procs.push(parseStat(Number(name), readFileSync(`/proc/${name}/stat`, 'utf8')));
    } catch {
      // tiến trình vừa thoát
    }
  }

  const now = Date.now();
  const seconds = (now - previous.time) / 1000;
  const ticks = new Map<number, number>();
  const bootTime = now - os.uptime() * 1000;
  const result: BrowserUsage[] = [];

  for (const dir of readdirSync(config.profilesDir).filter((name) => /^[0-9a-f]{24}$/.test(name))) {
    const root = runningPid(dir);
    const tree = root ? processTree(root, procs) : [];
    if (!root || !tree[0]) continue;
    const used = tree.reduce((sum, p) => sum + Math.max(0, p.ticks - (previous.ticks.get(p.pid) ?? 0)), 0);
    const cpu = previous.ticks.has(root) ? (100 * used) / CLOCK_TICKS / seconds / os.cpus().length : null;
    for (const p of tree) ticks.set(p.pid, p.ticks);
    result.push({
      dir,
      memory: (await Promise.all(tree.map((p) => pssBytes(p.pid)))).reduce((sum, n) => sum + n, 0),
      cpu,
      processes: tree.length,
      startedAt: bootTime + (tree[0].startTicks / CLOCK_TICKS) * 1000,
    });
  }
  previous = { time: now, ticks };
  return result;
}

// Nhiều tab cùng xem thì dùng chung một lần đo.
let cached: { time: number; value: Promise<BrowserUsage[]> } | undefined;
function browserUsage(): Promise<BrowserUsage[]> {
  if (!cached || Date.now() - cached.time > BROWSER_CACHE_MS) cached = { time: Date.now(), value: measureBrowsers() };
  return cached.value;
}

export async function readMetrics() {
  const [measured, disk] = await Promise.all([browserUsage(), statfs(config.profilesDir)]);
  const browsers = measured.filter((b) => runningPid(b.dir)); // bỏ cái vừa đóng sau lần đo
  const mem = memory();
  return {
    history,
    cores: os.cpus().length,
    memory: mem,
    disk: {
      total: disk.blocks * disk.bsize,
      available: disk.bavail * disk.bsize,
    },
    uptimeSeconds: os.uptime(),
    room: roomForMore({
      open: browsers.length,
      maxOpen: config.maxOpen,
      available: mem.available,
      browserMemory: browsers.map((b) => b.memory),
    }),
    browsers,
  };
}
