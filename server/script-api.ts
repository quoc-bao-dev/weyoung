import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { config } from './config.ts';
import { accounts, profiles, runs, scripts } from './db.ts';
import { HttpError } from './http-error.ts';
import { parseIds } from './parse.ts';
import { isRunning, runView, startRun, stopRun } from './script-run.ts';

export const scriptApi = Router();

function idOf(value: unknown, kind: string): ObjectId {
  if (typeof value !== 'string' || !ObjectId.isValid(value)) throw new HttpError(400, `Mã ${kind} không hợp lệ`);
  return new ObjectId(value);
}

scriptApi.get('/scripts', async (_req, res) => {
  const list = await scripts.find().sort({ name: 1 }).toArray();
  res.json(
    list.map((s) => ({
      id: s._id,
      name: s.name,
      code: s.code,
      updatedAt: s.updatedAt,
    })),
  );
});

scriptApi.post('/scripts', async (req, res) => {
  const { id, name, code } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, 'Đặt tên cho script');
  if (typeof code !== 'string' || !code.trim()) throw new HttpError(400, 'Script đang trống');
  const now = new Date();
  if (id) {
    const result = await scripts.updateOne(
      { _id: idOf(id, 'script') },
      { $set: { name: name.trim(), code, updatedAt: now } },
    );
    if (!result.matchedCount) throw new HttpError(404, 'Script đã bị xóa');
    return void res.json({ id });
  }
  const { insertedId } = await scripts.insertOne({
    name: name.trim(),
    code,
    createdAt: now,
    updatedAt: now,
  });
  res.json({ id: insertedId });
});

scriptApi.post('/scripts/delete', async (req, res) => {
  await scripts.deleteOne({ _id: idOf(req.body?.id, 'script') });
  res.json({ ok: true });
});

scriptApi.post('/runs', async (req, res) => {
  const { scriptId, concurrency, timeoutMinutes, closeAfter } = req.body ?? {};
  const script = await scripts.findOne({ _id: idOf(scriptId, 'script') });
  if (!script) throw new HttpError(404, 'Script đã bị xóa');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > config.maxOpen) {
    throw new HttpError(400, `Số chạy cùng lúc phải từ 1 đến ${config.maxOpen}`);
  }
  if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0 || timeoutMinutes > 240) {
    throw new HttpError(400, 'Thời gian tối đa phải từ 1 đến 240 phút');
  }
  const accountIds = parseIds(req.body?.accountIds);
  const found = await profiles.find({ accountId: { $in: accountIds } }).toArray();
  if (found.length === 0) throw new HttpError(409, 'Các tài khoản đã chọn chưa có browser. Bấm Tạo browser trước.');
  const names = await accounts
    .find({ _id: { $in: found.map((p) => p.accountId) } }, { projection: { username: 1 } })
    .toArray();
  const usernameOf = new Map(names.map((a) => [a._id.toHexString(), a.username]));
  const items = found
    .map((profile) => ({
      profile,
      username: usernameOf.get(profile.accountId.toHexString()) ?? profile.dir,
    }))
    .sort((a, b) => a.username.localeCompare(b.username));
  const id = await startRun(items, {
    scriptName: script.name,
    scriptId: script._id,
    code: script.code,
    concurrency,
    timeoutMinutes,
    closeAfter: closeAfter !== false,
  });
  res.json({ id, skipped: accountIds.length - found.length });
});

scriptApi.get('/runs/latest', async (_req, res) => {
  const latest = await runs.findOne({}, { sort: { startedAt: -1 }, projection: { _id: 1 } });
  res.json({ id: latest?._id ?? null });
});

scriptApi.get('/runs/:id', async (req, res) => {
  const id = idOf(req.params.id, 'lượt chạy').toHexString();
  const doc = runView(id) ?? (await runs.findOne({ _id: new ObjectId(id) }));
  if (!doc) throw new HttpError(404, 'Không tìm thấy lượt chạy');
  res.json({ ...doc, id: doc._id, running: isRunning(id) });
});

scriptApi.post('/runs/:id/stop', (req, res) => {
  res.json({
    stopped: stopRun(idOf(req.params.id, 'lượt chạy').toHexString()),
  });
});
