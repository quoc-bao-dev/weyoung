// Proxy xoay theo key: gọi API của nhà cung cấp để lấy IP mới trước mỗi lần mở browser hoặc chạy script.
// Chưa tới lúc được đổi, API lỗi, hoặc còn browser đang dùng IP hiện tại thì dùng lại proxy cũ.
import { createHash } from 'node:crypto';
import type { WithId } from 'mongodb';
import { browserState } from './chrome.ts';
import { config } from './config.ts';
import { profiles, proxies, type ProxyDoc } from './db.ts';
import { parseProxies, type ProxyProtocol } from './proxy-parse.ts';
import { checkProxy, ensureRelay } from './proxy-relay.ts';
import { decrypt, encrypt } from './secret.ts';

const API_TIMEOUT_MS = 20_000;
const rotating = new Map<string, Promise<void>>(); // mỗi key chỉ gọi API một lần cùng lúc

// Mỗi dòng: link API đầy đủ, hoặc chỉ key.
export function parseRotateKeys(text: string): {
  urls: string[];
  invalidLines: number[];
} {
  const urls = new Set<string>();
  const invalidLines: number[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    if (/^[A-Za-z0-9_-]{8,200}$/.test(line)) {
      urls.add(config.rotateApiUrl + encodeURIComponent(line));
      return;
    }
    try {
      const url = new URL(line);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.search) return void urls.add(url.href);
    } catch {
      // sai dạng
    }
    invalidLines.push(index + 1);
  });
  return { urls: [...urls], invalidLines };
}

// Khóa không lộ key: dùng để không lưu trùng.
export function rotateKeyOf(url: string): string {
  return `rotate:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;
}

export interface RotateAnswer {
  proxy: string; // host:port hoặc host:port:user:pass
  nextChangeSeconds?: number;
}

// {"success":true,"proxy":"14.244.89.25:20106","location":"20","next_change":"30","timeout":"900"}
// Chưa tới giờ đổi. proxyfb trả {"statusCode":400,"message":"Bạn cần đợi thêm 298s"}.
export class RotateWait extends Error {
  readonly seconds: number;
  constructor(seconds: number) {
    super(`Chưa tới giờ đổi, còn ${seconds} giây`);
    this.seconds = seconds;
  }
}

export function parseRotateAnswer(data: unknown): RotateAnswer | { error: string; waitSeconds?: number } {
  const answer = (data ?? {}) as Record<string, unknown>;
  const seconds = Number(answer.next_change);
  if ((answer.success === true || answer.success === 'true') && typeof answer.proxy === 'string' && answer.proxy) {
    return {
      proxy: answer.proxy.trim(),
      ...(Number.isFinite(seconds) && seconds >= 0 && { nextChangeSeconds: seconds }),
    };
  }
  const message = [answer.message, answer.msg, answer.error, answer.description].find((v) => typeof v === 'string');
  const said = typeof message === 'string' ? /(?:đợi|chờ|wait)\D{0,20}(\d+)\s*(?:s\b|giây|sec)/i.exec(message) : null;
  const waitSeconds = said ? Number(said[1]) : Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  const wait = waitSeconds && !said ? ` (đổi được sau ${waitSeconds} giây)` : '';
  return {
    error: `${(message as string | undefined) ?? 'API không trả về proxy mới'}${wait}`.slice(0, 300),
    ...(waitSeconds !== undefined && { waitSeconds }),
  };
}

async function callApi(url: string): Promise<RotateAnswer> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new Error('Không gọi được API đổi proxy');
  }
  const body = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(`API đổi proxy trả về mã ${response.status}, không phải JSON`);
  }
  const answer = parseRotateAnswer(data);
  if ('error' in answer) throw answer.waitSeconds ? new RotateWait(answer.waitSeconds) : new Error(answer.error);
  return answer;
}

// Lưu key, lấy luôn proxy đầu tiên.
export async function saveRotateKey(url: string, protocol: ProxyProtocol): Promise<{ added: boolean }> {
  const result = await proxies.findOneAndUpdate(
    { key: rotateKeyOf(url) },
    {
      $set: { protocol },
      $setOnInsert: {
        host: '',
        port: 0,
        createdAt: new Date(),
        rotate: { url: encrypt(url) },
      },
    },
    { upsert: true, returnDocument: 'after', includeResultMetadata: true },
  );
  await rotateProxy(result.value!);
  return { added: !result.lastErrorObject?.updatedExisting };
}

async function inUse(proxy: WithId<ProxyDoc>): Promise<boolean> {
  const users = await profiles.find({ openedProxyId: proxy._id }, { projection: { dir: 1 } }).toArray();
  return users.some((p) => browserState(p.dir) !== 'closed');
}

// Gọi trước khi mở browser. Không bao giờ ném lỗi: không đổi được thì giữ proxy cũ.
export function rotateProxy(proxy: WithId<ProxyDoc>): Promise<void> {
  const id = proxy._id.toHexString();
  const pending = rotating.get(id);
  if (pending) return pending;
  const job = rotateNow(proxy).finally(() => rotating.delete(id));
  rotating.set(id, job);
  return job;
}

async function rotateNow(stale: WithId<ProxyDoc>): Promise<void> {
  const proxy = (await proxies.findOne({ _id: stale._id })) ?? stale;
  if (!proxy.rotate) return;
  // Browser khác đang dùng IP này: đổi bây giờ thì nó bị mất mạng giữa chừng.
  if (proxy.host && (await inUse(proxy))) return;
  if (proxy.host && proxy.rotate.nextChangeAt && proxy.rotate.nextChangeAt > new Date()) return;
  try {
    const answer = await callApi(decrypt(proxy.rotate.url));
    const parsed = parseProxies(answer.proxy, proxy.protocol).proxies[0];
    if (!parsed) throw new Error(`API trả về proxy sai dạng: ${answer.proxy.slice(0, 80)}`);
    const now = new Date();
    await proxies.updateOne(
      { _id: proxy._id },
      {
        $set: {
          protocol: parsed.protocol,
          host: parsed.host,
          port: parsed.port,
          'rotate.changedAt': now,
          ...(answer.nextChangeSeconds !== undefined && {
            'rotate.nextChangeAt': new Date(now.getTime() + answer.nextChangeSeconds * 1000),
          }),
          ...(parsed.username
            ? {
                username: parsed.username,
                password: encrypt(parsed.password ?? ''),
              }
            : {}),
        },
        $unset: {
          check: '',
          'rotate.error': '',
          ...(!parsed.username && { username: '', password: '' }),
          ...(answer.nextChangeSeconds === undefined && {
            'rotate.nextChangeAt': '',
          }),
        },
      },
    );
    const fresh = (await proxies.findOne({ _id: proxy._id }))!;
    await ensureRelay(fresh);
    await checkProxy(fresh); // lấy IP thật và múi giờ mới
  } catch (error) {
    if (error instanceof RotateWait) {
      // Không phải lỗi: dùng tiếp IP cũ, ghi lại giờ được đổi để khỏi gọi API thừa.
      await proxies.updateOne(
        { _id: proxy._id },
        {
          $set: {
            'rotate.nextChangeAt': new Date(Date.now() + error.seconds * 1000),
          },
          $unset: { 'rotate.error': '' },
        },
      );
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    await proxies.updateOne({ _id: proxy._id }, { $set: { 'rotate.error': message, 'rotate.errorAt': new Date() } });
  }
}
