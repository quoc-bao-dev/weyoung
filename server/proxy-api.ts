import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { profiles, proxies } from './db.ts';
import { HttpError } from './http-error.ts';
import { parseIds } from './parse.ts';
import { parseProxies, proxyKey, proxyProtocols, spreadEvenly } from './proxy-parse.ts';
import { checkProxy, ensureRelay, stopRelay } from './proxy-relay.ts';
import { encrypt } from './secret.ts';
import { parseRotateKeys, rotateProxy, saveRotateKey } from './proxy-rotate.ts';

const CHECKS_AT_ONCE = 10;

export const proxyApi = Router();

proxyApi.post('/', async (req, res) => {
  const { text, protocol } = req.body ?? {};
  if (typeof text !== 'string') throw new HttpError(400, 'Thiếu danh sách proxy');
  if (!proxyProtocols.includes(protocol)) throw new HttpError(400, 'Loại proxy không hợp lệ');
  const { proxies: lines, invalidLines } = parseProxies(text, protocol);
  if (lines.length === 0) throw new HttpError(400, 'Không có dòng nào đúng dạng proxy. Ví dụ: 1.2.3.4:8080:user:pass');

  let added = 0;
  for (const line of lines) {
    const { password, ...address } = line;
    const saved = await proxies.findOneAndUpdate(
      { key: proxyKey(line) },
      {
        $set: { ...address, ...(password && { password: encrypt(password) }) },
        $unset: { check: '' },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!saved.lastErrorObject?.updatedExisting) added++;
    await ensureRelay(saved.value!);
  }
  res.json({ added, updated: lines.length - added, invalidLines });
});

// Key proxy xoay: mỗi dòng một key hoặc một link API.
proxyApi.post('/rotating', async (req, res) => {
  const { text, protocol } = req.body ?? {};
  if (typeof text !== 'string') throw new HttpError(400, 'Thiếu key proxy');
  if (!proxyProtocols.includes(protocol)) throw new HttpError(400, 'Loại proxy không hợp lệ');
  const { urls, invalidLines } = parseRotateKeys(text);
  if (urls.length === 0) throw new HttpError(400, 'Không có dòng nào là key hoặc link API đổi proxy');
  let added = 0;
  for (const url of urls) if ((await saveRotateKey(url, protocol)).added) added++;
  const saved = await proxies.find({ rotate: { $exists: true } }).toArray();
  const failed = saved.filter((p) => !p.host).length;
  res.json({ added, updated: urls.length - added, invalidLines, failed });
});

// Đổi IP ngay cho các proxy xoay đã chọn (bỏ qua proxy đang có browser dùng hoặc chưa tới giờ đổi).
proxyApi.post('/rotate', async (req, res) => {
  const ids = parseIds(req.body?.proxyIds, 'proxy');
  const list = await proxies.find({ _id: { $in: ids }, rotate: { $exists: true } }).toArray();
  await Promise.all(list.map(rotateProxy));
  res.json({ total: list.length });
});

proxyApi.post('/check', async (req, res) => {
  const queue = await proxies.find({ _id: { $in: parseIds(req.body?.proxyIds, 'proxy') } }).toArray();
  const total = queue.length;
  await Promise.all(
    Array.from({ length: CHECKS_AT_ONCE }, async () => {
      for (let proxy = queue.shift(); proxy; proxy = queue.shift()) await checkProxy(proxy);
    }),
  );
  const ids = parseIds(req.body.proxyIds, 'proxy');
  res.json({
    total,
    ok: await proxies.countDocuments({ _id: { $in: ids }, 'check.ok': true }),
  });
});

// Không xóa proxy đang gán: browser sẽ âm thầm chạy bằng IP thật của máy chủ.
proxyApi.post('/delete', async (req, res) => {
  const ids = parseIds(req.body?.proxyIds, 'proxy');
  const used = await profiles.countDocuments({
    $or: [{ proxyId: { $in: ids } }, { openedProxyId: { $in: ids } }],
  });
  if (used) throw new HttpError(409, `Còn ${used} browser đang gán các proxy này. Gỡ hoặc đổi proxy cho chúng trước.`);
  const { deletedCount } = await proxies.deleteMany({ _id: { $in: ids } });
  for (const id of ids) await stopRelay(id.toHexString());
  res.json({ deleted: deletedCount });
});

// proxyIds rỗng là gỡ proxy. Nhiều proxy thì chia đều.
proxyApi.post('/assign', async (req, res) => {
  const accountIds = parseIds(req.body?.accountIds);
  const removing = Array.isArray(req.body?.proxyIds) && req.body.proxyIds.length === 0;
  const proxyIds = removing ? [] : parseIds(req.body?.proxyIds, 'proxy');
  if ((await proxies.countDocuments({ _id: { $in: proxyIds } })) !== new Set(proxyIds.map(String)).size) {
    throw new HttpError(409, 'Có proxy vừa bị xóa, hãy chọn lại');
  }

  const targets = await profiles
    .find({ accountId: { $in: accountIds } })
    .sort({ accountId: 1 })
    .toArray();
  if (targets.length === 0) throw new HttpError(409, 'Các tài khoản đã chọn chưa có browser. Bấm Tạo browser trước.');

  if (proxyIds.length === 0) {
    await profiles.updateMany({ _id: { $in: targets.map((t) => t._id) } }, { $unset: { proxyId: '' } });
  } else {
    const others = await profiles
      .find(
        {
          _id: { $nin: targets.map((t) => t._id) },
          proxyId: { $in: proxyIds },
        },
        { projection: { proxyId: 1 } },
      )
      .toArray();
    const inUse = new Map<string, number>();
    for (const { proxyId } of others) inUse.set(String(proxyId), (inUse.get(String(proxyId)) ?? 0) + 1);
    const plan = spreadEvenly(
      targets.map((t) => String(t._id)),
      proxyIds.map(String),
      inUse,
    );
    await profiles.bulkWrite(
      plan.map(({ target, proxyId }) => ({
        updateOne: {
          filter: { _id: new ObjectId(target) },
          update: { $set: { proxyId: new ObjectId(proxyId) } },
        },
      })),
    );
  }
  res.json({
    assigned: targets.length,
    withoutBrowser: new Set(accountIds.map(String)).size - targets.length,
  });
});
