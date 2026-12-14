import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { configOf, liveCampaign, saveDraft, startCampaign, stopCampaign } from './campaign.ts';
import { config } from './config.ts';
import { campaigns, profiles, proxies, type CampaignDoc, type CampaignItem } from './db.ts';
import { HttpError } from './http-error.ts';
import { parseIds } from './parse.ts';
import { runView } from './script-run.ts';
import type { WithId } from 'mongodb';

export const campaignApi = Router();

function idOf(value: unknown): ObjectId {
  if (typeof value !== 'string' || !ObjectId.isValid(value)) throw new HttpError(400, 'Mã chiến dịch không hợp lệ');
  return new ObjectId(value);
}

function intIn(value: unknown, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max)
    throw new HttpError(400, `${label} phải từ ${min} đến ${max}`);
  return value as number;
}

const isManualFail = (i: CampaignItem) => i.status !== 'ok' && i.status !== 'stopped' && !i.env;

// Bản đang chạy lấy từ bộ nhớ, kèm trạng thái từng tài khoản của lượt hiện tại.
function view(doc: WithId<CampaignDoc>, full: boolean) {
  const live = liveCampaign();
  const running = live?.doc._id.equals(doc._id) ?? false;
  const current = running && live?.runId ? runView(live.runId) : undefined;
  const { items, ...rest } = doc;
  return {
    ...rest,
    id: doc._id,
    running,
    tried: new Set(items.map((i) => String(i.accountId))).size,
    failed: items.filter(isManualFail).length,
    ...(full && {
      items,
      current: current?.items.map((i) => ({
        accountId: i.accountId,
        username: i.username,
        status: i.status,
        lastLog: i.logs.at(-1) ?? null,
      })),
    }),
  };
}

async function parseProxyMode(
  body: Record<string, unknown>,
): Promise<{ proxyMode: CampaignDoc['proxyMode']; proxyIds: ObjectId[] }> {
  const proxyMode = body.proxyMode ?? 'keep';
  if (proxyMode !== 'keep' && proxyMode !== 'fill' && proxyMode !== 'rotating')
    throw new HttpError(400, 'Chế độ proxy không hợp lệ');
  if (proxyMode !== 'rotating') return { proxyMode, proxyIds: [] };
  const proxyIds = parseIds(body.proxyIds, 'proxy');
  const found = await proxies.countDocuments({ _id: { $in: proxyIds }, rotate: { $exists: true } });
  if (proxyIds.length === 0 || found !== proxyIds.length)
    throw new HttpError(400, 'Chọn ít nhất một proxy xoay còn tồn tại');
  return { proxyMode, proxyIds };
}

// Danh sách được tải lại vài giây một lần: chỉ đếm trong MongoDB, không kéo kết quả từng tài khoản về.
campaignApi.get('/campaigns', async (_req, res) => {
  const list = await campaigns
    .aggregate<WithId<CampaignDoc> & { tried: number; failed: number }>([
      { $sort: { startedAt: -1 } },
      { $limit: 30 },
      {
        $set: {
          tried: { $size: { $setUnion: ['$items.accountId', []] } },
          failed: {
            $size: {
              $filter: {
                input: '$items',
                cond: {
                  $and: [{ $not: [{ $in: ['$$this.status', ['ok', 'stopped']] }] }, { $ne: ['$$this.env', true] }],
                },
              },
            },
          },
        },
      },
      { $unset: 'items' },
    ])
    .toArray();
  const live = liveCampaign();
  res.json(
    list.map((doc) =>
      live?.doc._id.equals(doc._id) ? view(live.doc, false) : { ...doc, id: doc._id, running: false },
    ),
  );
});

campaignApi.get('/campaigns/:id', async (req, res) => {
  const id = idOf(req.params.id);
  const live = liveCampaign();
  const doc = live?.doc._id.equals(id) ? live.doc : await campaigns.findOne({ _id: id });
  if (!doc) throw new HttpError(404, 'Không tìm thấy chiến dịch');
  res.json(view(doc, true));
});

campaignApi.post('/campaigns', async (req, res) => {
  const body = req.body ?? {};
  const filters = body.filters;
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) throw new HttpError(400, 'Chọn bộ lọc');
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) throw new HttpError(400, 'Đặt tên cho chiến dịch');
  const id = await (body.start === false ? saveDraft : startCampaign)({
    name,
    scriptId: idOf(body.scriptId),
    filters,
    target: intIn(body.target, 1, 100000, 'Số lần thành công'),
    batchSize: intIn(body.batchSize, 1, config.maxOpen, 'Số browser mỗi lượt'),
    timeoutMinutes: intIn(body.timeoutMinutes, 1, 240, 'Thời gian tối đa mỗi tài khoản (phút)'),
    ...(await parseProxyMode(body)),
    skipManual: body.skipManual !== false,
    keepManualOpen: body.keepManualOpen === true,
  });
  res.json({ id });
});

// Chạy lại một chiến dịch (đã lưu hoặc đã chạy) với đúng cấu hình của nó.
campaignApi.post('/campaigns/:id/rerun', async (req, res) => {
  const doc = await campaigns.findOne({ _id: idOf(req.params.id) }, { projection: { items: 0 } });
  if (!doc) throw new HttpError(404, 'Không tìm thấy chiến dịch');
  res.json({ id: await startCampaign(configOf(doc)) });
});

campaignApi.post('/campaigns/:id/stop', (req, res) => {
  res.json({ stopped: stopCampaign(String(idOf(req.params.id))) });
});

// Bỏ đánh dấu cần làm tay sau khi đã xử lý xong.
campaignApi.post('/accounts/manual/clear', async (req, res) => {
  const result = await profiles.updateMany(
    { accountId: { $in: parseIds(req.body?.accountIds) } },
    { $unset: { manual: '' } },
  );
  res.json({ cleared: result.modifiedCount });
});
