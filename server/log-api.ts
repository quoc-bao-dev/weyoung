// Nhật ký chung của mọi browser: lọc theo ngày, loại việc, script, trạng thái, trình duyệt, tài khoản; xuất JSON.
import { Router, type Request } from 'express';
import { ObjectId, type Filter, type WithId } from 'mongodb';
import { accounts, activities, profiles, type ActivityDoc } from './db.ts';
import { engines } from './engines.ts';
import { HttpError } from './http-error.ts';

export const logApi = Router();

const kinds = ['open', 'close', 'login', 'script'] as const;
const statuses = ['ok', 'failed', 'stopped', 'needs_verification'] as const;
const PAGE_MAX = 500;
const EXPORT_MAX = 50_000;

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function dateOf(value: unknown, label: string): Date | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, `${label} không hợp lệ`);
  return date;
}

function oneOf<T extends string>(value: unknown, list: readonly T[], label: string): T | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  if (!list.includes(raw as T)) throw new HttpError(400, `${label} không hợp lệ`);
  return raw as T;
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Dòng ghi trước khi có tên tài khoản và trình duyệt trong nhật ký: tra theo tài khoản hiện tại.
export async function buildFilter(query: Request['query']): Promise<Filter<ActivityDoc>> {
  const and: Filter<ActivityDoc>[] = [];
  const from = dateOf(query.from, 'Ngày bắt đầu');
  const to = dateOf(query.to, 'Ngày kết thúc');
  if (from || to) and.push({ at: { ...(from && { $gte: from }), ...(to && { $lt: to }) } });

  const kind = oneOf(query.kind, kinds, 'Loại việc');
  if (kind) and.push({ kind });
  const status = oneOf(query.status, statuses, 'Trạng thái');
  if (status) and.push({ status });

  const script = text(query.script);
  if (script) {
    if (!ObjectId.isValid(script)) throw new HttpError(400, 'Mã script không hợp lệ');
    and.push({ scriptId: new ObjectId(script) });
  }
  const run = text(query.run);
  if (run) {
    if (!ObjectId.isValid(run)) throw new HttpError(400, 'Mã lượt chạy không hợp lệ');
    and.push({ runId: new ObjectId(run) });
  }

  const engine = oneOf(query.engine, engines, 'Trình duyệt');
  if (engine) {
    const owned = await profiles
      .find(engine === 'chrome' ? { engine: { $ne: 'fingerprint' as const } } : { engine }, {
        projection: { accountId: 1 },
      })
      .toArray();
    and.push({
      $or: [{ engine }, { engine: { $exists: false }, accountId: { $in: owned.map((p) => p.accountId) } }],
    });
  }

  const q = text(query.q);
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    const matched = await accounts.find({ username: pattern }, { projection: { _id: 1 } }).toArray();
    and.push({
      $or: [
        { username: pattern },
        { message: pattern },
        { username: { $exists: false }, accountId: { $in: matched.map((a) => a._id) } },
      ],
    });
  }
  return and.length ? { $and: and } : {};
}

// Điền tên tài khoản và trình duyệt cho dòng cũ, rồi đổi ObjectId sang chuỗi.
async function present(list: (WithId<ActivityDoc> & { logLines?: number })[], withLogs: boolean) {
  const missing = [...new Set(list.filter((d) => !d.username || !d.engine).map((d) => d.accountId.toHexString()))].map(
    (id) => new ObjectId(id),
  );
  const [accountDocs, profileDocs] = missing.length
    ? await Promise.all([
        accounts.find({ _id: { $in: missing } }, { projection: { username: 1, service: 1 } }).toArray(),
        profiles
          .find({ accountId: { $in: missing } }, { projection: { accountId: 1, engine: 1, fingerprint: 1 } })
          .toArray(),
      ])
    : [[], []];
  const accountOf = new Map(accountDocs.map((a) => [a._id.toHexString(), a]));
  const profileOf = new Map(profileDocs.map((p) => [p.accountId.toHexString(), p]));
  return list.map(({ _id, accountId, scriptId, runId, logs, logLines, ...rest }) => {
    const account = accountOf.get(accountId.toHexString());
    const profile = profileOf.get(accountId.toHexString());
    const engine = rest.engine ?? (profile ? (profile.engine ?? 'chrome') : undefined);
    return {
      id: _id.toHexString(),
      accountId: accountId.toHexString(),
      ...(scriptId && { scriptId: scriptId.toHexString() }),
      ...(runId && { runId: runId.toHexString() }),
      ...rest,
      username: rest.username ?? account?.username ?? null,
      service: rest.service ?? account?.service ?? null,
      engine: engine ?? null,
      platform: rest.platform ?? (engine === 'fingerprint' ? (profile?.fingerprint?.platform ?? null) : null),
      durationMs: rest.startedAt ? rest.at.getTime() - rest.startedAt.getTime() : null,
      ...(withLogs ? { logs: logs ?? [] } : { logLines: logLines ?? logs?.length ?? 0 }),
    };
  });
}

logApi.get('/logs', async (req, res) => {
  const filter = await buildFilter(req.query);
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), PAGE_MAX);
  const skip = Math.max(Number(req.query.skip) || 0, 0);
  const [list, counts] = await Promise.all([
    // Không gửi log từng dòng trong danh sách, chỉ đếm số dòng.
    activities
      .aggregate<WithId<ActivityDoc> & { logLines: number }>([
        { $match: filter },
        { $sort: { at: -1 } },
        { $skip: skip },
        { $limit: limit },
        { $set: { logLines: { $size: { $ifNull: ['$logs', []] } } } },
        { $unset: 'logs' },
      ])
      .toArray(),
    activities
      .aggregate<{ _id: string; n: number }>([{ $match: filter }, { $group: { _id: '$status', n: { $sum: 1 } } }])
      .toArray(),
  ]);
  const byStatus = Object.fromEntries(statuses.map((s) => [s, counts.find((c) => c._id === s)?.n ?? 0]));
  res.json({
    total: counts.reduce((sum, c) => sum + c.n, 0),
    byStatus,
    items: await present(list, false),
  });
});

// Log từng dòng của một mục, tải khi mở ra xem.
logApi.get('/logs/:id', async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new HttpError(400, 'Mã nhật ký không hợp lệ');
  const doc = await activities.findOne({ _id: new ObjectId(req.params.id) });
  if (!doc) throw new HttpError(404, 'Không tìm thấy dòng nhật ký');
  res.json((await present([doc], true))[0]);
});

// Các script từng có trong nhật ký, kể cả script đã xóa, để chọn trong bộ lọc.
logApi.get('/log-scripts', async (_req, res) => {
  const rows = await activities
    .aggregate<{ _id: ObjectId; name: string }>([
      { $match: { scriptId: { $exists: true } } },
      { $sort: { at: 1 } },
      { $group: { _id: '$scriptId', name: { $last: '$name' } } },
      { $sort: { name: 1 } },
    ])
    .toArray();
  res.json(rows.map((r) => ({ id: r._id.toHexString(), name: r.name })));
});

// Xuất các dòng khớp bộ lọc, kèm log từng dòng, thành file JSON.
logApi.get('/logs-export', async (req, res) => {
  const filter = await buildFilter(req.query);
  const list = await activities.find(filter).sort({ at: -1 }).limit(EXPORT_MAX).toArray();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  res.setHeader('Content-Disposition', `attachment; filename="nhat-ky-${stamp}.json"`);
  res.type('application/json').send(
    JSON.stringify(
      {
        exportedAt: new Date(),
        filters: req.query,
        count: list.length,
        truncated: list.length === EXPORT_MAX,
        items: await present(list, true),
      },
      null,
      2,
    ),
  );
});
