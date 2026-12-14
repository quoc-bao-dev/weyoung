// Bộ lọc nhanh của trang Browser. Lưu ở MongoDB để mở từ máy nào cũng thấy.
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { presets } from './db.ts';
import { HttpError } from './http-error.ts';

export const presetApi = Router();

const MAX_PRESETS = 50;

// Chỉ nhận một object phẳng gồm chuỗi và số ngắn, giao diện tự kiểm tra từng trường khi dùng.
function parseFilters(value: unknown): Record<string, string | number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Bộ lọc không hợp lệ');
  const entries = Object.entries(value);
  if (entries.length > 30) throw new HttpError(400, 'Bộ lọc không hợp lệ');
  for (const [key, v] of entries) {
    const ok = (typeof v === 'string' && v.length <= 200) || (typeof v === 'number' && Number.isFinite(v));
    if (!ok || key.length > 40) throw new HttpError(400, 'Bộ lọc không hợp lệ');
  }
  return Object.fromEntries(entries) as Record<string, string | number>;
}

presetApi.get('/', async (_req, res) => {
  const list = await presets.find().sort({ createdAt: 1 }).toArray();
  res.json(list.map((p) => ({ id: p._id, name: p.name, filters: p.filters })));
});

// Trùng tên thì ghi đè: lưu lại bộ lọc đang dùng vào một bộ lọc nhanh đã có.
presetApi.post('/', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
  if (!name) throw new HttpError(400, 'Đặt tên cho bộ lọc nhanh');
  const filters = parseFilters(req.body?.filters);
  const exists = await presets.findOne({ name });
  if (!exists && (await presets.countDocuments()) >= MAX_PRESETS)
    throw new HttpError(409, `Tối đa ${MAX_PRESETS} bộ lọc nhanh. Xóa bớt rồi lưu.`);
  const now = new Date();
  await presets.updateOne(
    { name },
    { $set: { filters, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
  res.json({ replaced: Boolean(exists) });
});

presetApi.post('/delete', async (req, res) => {
  const id = req.body?.id;
  if (typeof id !== 'string' || !ObjectId.isValid(id)) throw new HttpError(400, 'Mã bộ lọc không hợp lệ');
  await presets.deleteOne({ _id: new ObjectId(id) });
  res.json({ ok: true });
});
