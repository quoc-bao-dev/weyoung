// Chrome không nhận tài khoản proxy qua dòng lệnh. Mỗi proxy vì vậy có một cổng trung chuyển riêng trên 127.0.0.1,
// cổng này tự đăng nhập vào proxy thật. Cổng được lưu lại để browser đang mở vẫn có mạng sau khi backend khởi động lại.
import https from 'node:https';
import net from 'node:net';
import { Server } from 'proxy-chain';
import type { WithId } from 'mongodb';
import { config } from './config.ts';
import { proxies, type ProxyDoc } from './db.ts';
import { decrypt } from './secret.ts';

const CHECK_TIMEOUT_MS = 15_000;
const relays = new Map<string, { server: Server; upstream: string }>();

function upstreamUrl(proxy: ProxyDoc): string {
  if (!proxy.host) throw new Error('Proxy xoay chưa lấy được địa chỉ, kiểm tra key');
  const password = proxy.password ? decrypt(proxy.password) : '';
  const login = proxy.username ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(password)}@` : '';
  // socks5h: để proxy phân giải tên miền, nếu không máy chủ tự hỏi DNS và lộ trang đang xem.
  const scheme = proxy.protocol === 'socks5' ? 'socks5h' : proxy.protocol;
  return `${scheme}://${login}${proxy.host}:${proxy.port}`;
}

async function listen(id: string, port: number): Promise<Server> {
  const server = new Server({
    host: '127.0.0.1',
    port,
    // Lấy địa chỉ lúc có yêu cầu: cập nhật mật khẩu proxy là có hiệu lực ngay.
    prepareRequestFunction: () => ({
      upstreamProxyUrl: relays.get(id)!.upstream,
    }),
  });
  await server.listen();
  return server;
}

// Trả về cổng trung chuyển, bật lên nếu chưa chạy.
export async function ensureRelay(proxy: WithId<ProxyDoc>): Promise<number> {
  const id = proxy._id.toHexString();
  const upstream = upstreamUrl(proxy);
  const running = relays.get(id);
  if (running) {
    running.upstream = upstream;
    return running.server.port;
  }
  const server = await listen(id, proxy.relayPort ?? 0).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') throw error;
    return listen(id, 0);
  });
  const raced = relays.get(id);
  if (raced) {
    await server.close(true);
    return raced.server.port;
  }
  relays.set(id, { server, upstream });
  if (server.port !== proxy.relayPort)
    await proxies.updateOne({ _id: proxy._id }, { $set: { relayPort: server.port } });
  return server.port;
}

export async function startRelays(): Promise<void> {
  for (const proxy of await proxies.find({ host: { $ne: '' } }).toArray()) {
    await ensureRelay(proxy).catch((error) =>
      console.error(`Không bật được proxy ${proxy.host}:${proxy.port}:`, error),
    );
  }
}

export async function stopRelay(id: string): Promise<void> {
  const relay = relays.get(id);
  relays.delete(id);
  await relay?.server.close(true);
}

function fetchIp(relayPort: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const agent = new https.Agent({
      proxyEnv: { HTTPS_PROXY: `http://127.0.0.1:${relayPort}` },
    });
    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
    const request = https.get(config.ipCheckUrl, { agent, signal }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
        if (body.length > 1000) request.destroy(new Error('Trang kiểm tra IP trả về dữ liệu lạ'));
      });
      response.on('error', reject);
      response.on('end', () => {
        const ip = body.trim();
        if (net.isIP(ip)) resolve(ip);
        else reject(new Error(`Trang kiểm tra IP trả về mã ${response.statusCode}`));
      });
    });
    request.on('error', (error) => reject(signal.aborted ? new Error('Quá 15 giây không phản hồi') : error));
    request.on('close', () => agent.destroy());
  });
}

export function isTimezone(zone: string): boolean {
  if (!/^[A-Za-z]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone }); // nhận cả tên cũ lẫn mới, như Asia/Ho_Chi_Minh
    return true;
  } catch {
    return false;
  }
}

// Múi giờ của IP proxy, để Fingerprint-Chromium báo cùng múi giờ với nơi proxy đặt.
// Hỏi thẳng từ máy chủ, chỉ gửi đi IP của proxy. Lỗi thì bỏ qua.
async function locate(ip: string): Promise<{ timezone?: string; country?: string }> {
  if (config.geoLookupUrl === 'off') return {};
  try {
    const response = await fetch(`${config.geoLookupUrl}${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(8000),
    });
    const data = (await response.json()) as {
      timezone?: { id?: unknown };
      country_code?: unknown;
    };
    const zone = data.timezone?.id;
    // Kiểm tra tên múi giờ: giá trị này được đưa thẳng vào tham số dòng lệnh của trình duyệt.
    const timezone = typeof zone === 'string' && isTimezone(zone);
    return {
      ...(timezone && { timezone: zone as string }),
      ...(typeof data.country_code === 'string' &&
        /^[A-Z]{2}$/.test(data.country_code) && { country: data.country_code }),
    };
  } catch {
    return {};
  }
}

function explain(message: string): string {
  if (/\b(407|597)\b|auth/i.test(message)) return 'Sai tài khoản hoặc mật khẩu proxy';
  if (/\b59\d\b|ECONNREFUSED|ECONNRESET|ENOTFOUND|socket hang up/i.test(message)) return 'Không kết nối được tới proxy';
  return message;
}

export async function checkProxy(proxy: WithId<ProxyDoc>): Promise<void> {
  const started = Date.now();
  let check: ProxyDoc['check'];
  try {
    const ip = await fetchIp(await ensureRelay(proxy));
    const ms = Date.now() - started;
    check = { at: new Date(), ok: true, ip, ms, ...(await locate(ip)) };
  } catch (error) {
    check = {
      at: new Date(),
      ok: false,
      error: explain(error instanceof Error ? error.message : String(error)),
    };
  }
  await proxies.updateOne({ _id: proxy._id }, { $set: { check } });
}
