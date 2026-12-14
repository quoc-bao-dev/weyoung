// Nhật ký làm việc của từng browser: mở, đóng, đăng nhập, chạy script.
// Thống kê lượt chạy (bao nhiêu lần, lần xong gần nhất) tính từ nhật ký, dùng cho bộ lọc.
import type { ObjectId } from 'mongodb';
import { accounts, activities, profiles, proxies, type ActivityDoc } from './db.ts';

export async function record(doc: ActivityDoc): Promise<void> {
  try {
    await activities.insertOne({ ...(await browserInfo(doc.accountId)), ...doc });
    version++;
  } catch (error) {
    console.error('Không ghi được nhật ký:', error);
  }
}

// Tài khoản, trình duyệt và proxy của browser lúc ghi nhật ký. Thiếu gì thì bỏ trống, không làm hỏng việc ghi.
export async function browserInfo(accountId: ObjectId): Promise<Partial<ActivityDoc>> {
  try {
    const [account, profile] = await Promise.all([
      accounts.findOne({ _id: accountId }, { projection: { username: 1, service: 1 } }),
      profiles.findOne({ accountId }),
    ]);
    const proxyId = profile?.openedProxyId ?? profile?.proxyId;
    const proxy = proxyId ? await proxies.findOne({ _id: proxyId }) : null;
    const engine = profile ? (profile.engine ?? 'chrome') : undefined;
    return {
      ...(account && { username: account.username }),
      ...(account?.service && { service: account.service }),
      ...(engine && { engine }),
      ...(engine === 'fingerprint' && profile?.fingerprint && { platform: profile.fingerprint.platform }),
      ...(proxy?.host && { proxy: `${proxy.host}:${proxy.port}` }),
      ...(proxy?.check?.ok && { ip: proxy.check.ip }),
    };
  } catch {
    return {};
  }
}

export interface RunStat {
  key: string; // id script, hoặc "login"
  name: string;
  kind: 'login' | 'script';
  count: number; // số lần đã chạy
  ok: number; // số lần xong
  lastAt: Date;
  lastStatus: ActivityDoc['status'];
  lastOkAt: Date | null;
}

// Đọc lại MongoDB chỉ khi có nhật ký mới: /state được gọi 2 giây một lần.
let version = 0;
let cache: { version: number; stats: Map<string, RunStat[]> } | undefined;

export async function runStats(): Promise<Map<string, RunStat[]>> {
  if (cache?.version === version) return cache.stats;
  const seen = version;
  const rows = await activities
    .aggregate<RunStat & { _id: { accountId: ObjectId; key: unknown } }>([
      { $match: { kind: { $in: ['login', 'script'] } } },
      { $sort: { at: 1 } },
      {
        $group: {
          _id: {
            accountId: '$accountId',
            key: { $ifNull: ['$scriptId', '$kind'] },
          },
          kind: { $last: '$kind' },
          name: { $last: '$name' },
          count: { $sum: 1 },
          ok: { $sum: { $cond: [{ $eq: ['$status', 'ok'] }, 1, 0] } },
          lastAt: { $last: '$at' },
          lastStatus: { $last: '$status' },
          lastOkAt: {
            $max: { $cond: [{ $eq: ['$status', 'ok'] }, '$at', null] },
          },
        },
      },
    ])
    .toArray();
  const stats = new Map<string, RunStat[]>();
  for (const { _id, ...row } of rows) {
    const id = _id.accountId.toHexString();
    const key = String(_id.key);
    stats.set(id, [...(stats.get(id) ?? []), { ...row, key }]);
  }
  cache = { version: seen, stats };
  return stats;
}

export function forget(): void {
  version++;
}
