// Lịch chạy chiến dịch: tới giờ thì chạy lại một chiến dịch đã có với đúng cấu hình của nó.
// Lịch lưu ở MongoDB nên backend khởi động lại vẫn còn. Mỗi lần chỉ chạy được một chiến dịch:
// tới giờ mà đang có chiến dịch khác thì chờ nó xong, quá GRACE_MS thì bỏ lần này (ghi "lỡ lịch").
import { Router } from 'express';
import { ObjectId, type WithId } from 'mongodb';
import { configOf, liveCampaign, startCampaign } from './campaign.ts';
import { campaigns, proxies, schedules, scripts, type ScheduleDoc } from './db.ts';
import { HttpError } from './http-error.ts';

const TICK_MS = 15_000;
const GRACE_MS = 60 * 60_000; // trễ quá 1 giờ (backend tắt, chiến dịch khác chạy lâu) thì bỏ lần này
const HISTORY_MAX = 30;

let ticking = false;

export function startScheduler(): void {
  const run = () =>
    void tick()
      .catch((error) => console.error('Lịch chạy lỗi:', error))
      .finally(() => setTimeout(run, TICK_MS));
  run();
}

// Lần chạy kế tiếp sau "now" của lịch hằng ngày, giữ nguyên giờ phút theo giờ máy chủ.
export function nextDaily(from: Date, now: Date): Date {
  const next = new Date(from);
  while (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

async function finishTurn(doc: WithId<ScheduleDoc>, entry: ScheduleDoc['history'][number]): Promise<void> {
  const now = new Date();
  const next = doc.repeat === 'daily' ? nextDaily(doc.nextAt!, now) : undefined;
  await schedules.updateOne(
    { _id: doc._id },
    {
      $push: { history: { $each: [entry], $position: 0, $slice: HISTORY_MAX } },
      $unset: { waitingSince: '', ...(!next && { nextAt: '' }) },
      $set: { ...(next ? { nextAt: next } : { enabled: false }) },
    },
  );
}

export async function tick(now = new Date()): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const due = await schedules
      .find({ enabled: true, nextAt: { $lte: now } })
      .sort({ nextAt: 1 })
      .toArray();
    for (const doc of due) {
      const dueAt = doc.nextAt!;
      if (now.getTime() - dueAt.getTime() > GRACE_MS) {
        await finishTurn(doc, {
          at: now,
          dueAt,
          result: 'missed',
          message: liveCampaign()
            ? `Chiến dịch "${liveCampaign()!.doc.name}" chạy quá lâu, đã trễ hơn 1 giờ`
            : 'Backend không chạy lúc tới giờ, đã trễ hơn 1 giờ',
        });
        continue;
      }
      const live = liveCampaign();
      if (live) {
        if (!doc.waitingSince) await schedules.updateOne({ _id: doc._id }, { $set: { waitingSince: now } });
        continue;
      }
      try {
        // Proxy xoay đã xóa thì bỏ ra; không còn cái nào thì startCampaign sẽ báo lỗi ở lượt đầu.
        const config = { ...doc.config, name: doc.name };
        if (config.proxyMode === 'rotating') {
          const alive = await proxies
            .find({ _id: { $in: config.proxyIds }, rotate: { $exists: true } }, { projection: { _id: 1 } })
            .toArray();
          if (alive.length === 0) throw new Error('Các proxy xoay của chiến dịch đã bị xóa');
          config.proxyIds = alive.map((p) => p._id);
        }
        const campaignId = await startCampaign(config, doc._id);
        await finishTurn(doc, { at: now, dueAt, result: 'started', campaignId });
      } catch (error) {
        await finishTurn(doc, {
          at: now,
          dueAt,
          result: 'error',
          message: (error instanceof Error ? error.message : String(error)).slice(0, 300),
        });
      }
    }
  } finally {
    ticking = false;
  }
}

export const scheduleApi = Router();

function idOf(value: unknown, label: string): ObjectId {
  if (typeof value !== 'string' || !ObjectId.isValid(value)) throw new HttpError(400, `Mã ${label} không hợp lệ`);
  return new ObjectId(value);
}

scheduleApi.get('/schedules', async (_req, res) => {
  const list = await schedules.find().sort({ enabled: -1, nextAt: 1, createdAt: -1 }).toArray();
  const live = liveCampaign();
  res.json(
    list.map(({ _id, config, ...rest }) => ({
      ...rest,
      id: _id,
      config: { ...config, proxyCount: config.proxyIds.length, proxyIds: undefined, filters: undefined },
      // Chiến dịch đang chạy là do lịch này mở.
      running: Boolean(live?.doc.scheduleId?.equals(_id)),
    })),
  );
});

scheduleApi.post('/schedules', async (req, res) => {
  const body = req.body ?? {};
  const source = await campaigns.findOne({ _id: idOf(body.campaignId, 'chiến dịch') }, { projection: { items: 0 } });
  if (!source) throw new HttpError(404, 'Không tìm thấy chiến dịch');
  if (!(await scripts.countDocuments({ _id: source.scriptId })))
    throw new HttpError(409, `Script "${source.scriptName}" của chiến dịch đã bị xóa`);
  const runAt = typeof body.runAt === 'string' ? new Date(body.runAt) : null;
  if (!runAt || Number.isNaN(runAt.getTime())) throw new HttpError(400, 'Chọn ngày giờ chạy');
  const repeat = body.repeat === 'daily' ? 'daily' : 'once';
  const now = new Date();
  if (repeat === 'once' && runAt.getTime() < now.getTime() - 60_000)
    throw new HttpError(400, 'Giờ chạy đã qua. Chọn giờ sau bây giờ');
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : source.name;
  const { insertedId } = await schedules.insertOne({
    name,
    sourceCampaignId: source._id,
    config: { ...configOf(source), name: source.name },
    repeat,
    enabled: true,
    // Lịch hằng ngày đặt giờ đã qua trong hôm nay thì bắt đầu từ ngày mai.
    nextAt: repeat === 'daily' ? nextDaily(runAt, now) : runAt,
    createdAt: now,
    history: [],
  });
  res.json({ id: insertedId });
});

// Bật lại hoặc tạm tắt. Bật lại lịch một lần đã qua giờ thì phải đặt giờ mới.
scheduleApi.post('/schedules/:id/enabled', async (req, res) => {
  const id = idOf(req.params.id, 'lịch');
  const doc = await schedules.findOne({ _id: id });
  if (!doc) throw new HttpError(404, 'Không tìm thấy lịch');
  const enabled = req.body?.enabled === true;
  const now = new Date();
  if (enabled && !doc.nextAt) throw new HttpError(409, 'Lịch một lần đã chạy xong. Tạo lịch mới để chạy lại');
  if (enabled && doc.repeat === 'once' && doc.nextAt!.getTime() < now.getTime() - GRACE_MS)
    throw new HttpError(409, 'Giờ chạy của lịch này đã qua. Tạo lịch mới');
  const nextAt = enabled && doc.repeat === 'daily' && doc.nextAt ? nextDaily(doc.nextAt, now) : doc.nextAt;
  await schedules.updateOne(
    { _id: id },
    { $set: { enabled, ...(nextAt && { nextAt }) }, $unset: { waitingSince: '' } },
  );
  res.json({ ok: true });
});

scheduleApi.post('/schedules/delete', async (req, res) => {
  await schedules.deleteOne({ _id: idOf(req.body?.id, 'lịch') });
  res.json({ ok: true });
});
