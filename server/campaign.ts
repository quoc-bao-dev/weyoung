// Chiến dịch: chạy một script theo từng lượt cho tới khi đủ số lần thành công mong muốn.
// Mỗi lượt lọc lại tài khoản bằng đúng bộ lọc của trang Browser, lấy tối đa N tài khoản chưa thử trong chiến dịch,
// gán proxy nếu cần, chạy script cùng lúc rồi đóng browser. Chưa đủ thì sang lượt sau.
// Tài khoản không thành công được đánh dấu "cần làm tay" để người vào xử lý.
import { ObjectId, type WithId } from 'mongodb';
import { applyFilters, describeFilters, toFilters } from '../web/src/filters.ts';
import {
  campaigns,
  profiles,
  proxies,
  scripts,
  type CampaignConfig,
  type CampaignDoc,
  type CampaignItem,
} from './db.ts';
import { HttpError } from './http-error.ts';
import { ensureProfiles } from './profiles.ts';
import { rotateProxy } from './proxy-rotate.ts';
import { findScreen } from './screen.ts';
import { browserInfo } from './activity.ts';
import { browserState } from './chrome.ts';
import { config } from './config.ts';
import { itemOutcome, runDone, startRun, stopRun } from './script-run.ts';
import { accountsAsClientSees } from './views.ts';

interface Live {
  doc: WithId<CampaignDoc>;
  stopping: boolean;
  runId?: string;
}
let live: Live | undefined;

export function liveCampaign(): Live | undefined {
  return live;
}

export type CampaignInput = CampaignConfig;

// Lỗi môi trường lặp lại quá số lần này thì thôi không thử lại tài khoản đó trong chiến dịch.
const ENV_RETRIES = 2;

// Cấu hình để chạy lại một chiến dịch đã có (đặt lịch).
export function configOf(doc: CampaignDoc): CampaignConfig {
  const { name, scriptId, filters, target, batchSize, timeoutMinutes, proxyMode, proxyIds, skipManual } = doc;
  const keepManualOpen = doc.keepManualOpen === true;
  return {
    name,
    scriptId,
    filters,
    target,
    batchSize,
    timeoutMinutes,
    proxyMode,
    proxyIds,
    skipManual,
    keepManualOpen,
  };
}

// Lưu chiến dịch mà chưa chạy, để đặt lịch hoặc chạy sau.
export async function saveDraft(input: CampaignInput): Promise<ObjectId> {
  const doc = await buildDoc(input, 'draft');
  await campaigns.insertOne(doc);
  return doc._id;
}

export async function startCampaign(input: CampaignInput, scheduleId?: ObjectId): Promise<ObjectId> {
  if (live) throw new HttpError(409, `Chiến dịch "${live.doc.name}" đang chạy. Dừng nó hoặc chờ xong rồi bắt đầu.`);
  const doc = await buildDoc(input, 'running', scheduleId);
  const script = (await scripts.findOne({ _id: input.scriptId }))!;
  // Kiểm tra lại sau các lần chờ ở trên: lịch tới giờ đúng lúc người bấm Bắt đầu thì chỉ một bên được chạy.
  const other = liveCampaign();
  if (other) throw new HttpError(409, `Chiến dịch "${other.doc.name}" đang chạy. Dừng nó hoặc chờ xong rồi bắt đầu.`);
  live = { doc, stopping: false };
  const current = live;
  try {
    await campaigns.insertOne(doc);
  } catch (error) {
    live = undefined;
    throw error;
  }
  void loop(current, script.code)
    .catch(async (error) => {
      current.doc.status = 'error';
      current.doc.message = error instanceof Error ? error.message : String(error);
      console.error('Chiến dịch lỗi:', error);
    })
    .finally(async () => {
      current.doc.finishedAt = new Date();
      await save(current.doc);
      live = undefined;
    });
  return doc._id;
}

async function buildDoc(
  input: CampaignInput,
  status: 'draft' | 'running',
  scheduleId?: ObjectId,
): Promise<WithId<CampaignDoc>> {
  const script = await scripts.findOne({ _id: input.scriptId });
  if (!script) throw new HttpError(404, 'Script đã bị xóa');
  const filters = toFilters(input.filters);
  const doc: WithId<CampaignDoc> = {
    _id: new ObjectId(),
    name: input.name || `${script.name}, ${input.target} lần`,
    scriptId: script._id,
    scriptName: script.name,
    filters: input.filters,
    filterText: describeFilters(filters, (key) =>
      key === 'any'
        ? 'Mọi script'
        : key === 'login'
          ? 'Đăng nhập'
          : key === String(script._id)
            ? `Script ${script.name}`
            : 'Script khác',
    ),
    target: input.target,
    batchSize: input.batchSize,
    timeoutMinutes: input.timeoutMinutes,
    proxyMode: input.proxyMode,
    proxyIds: input.proxyIds,
    skipManual: input.skipManual,
    keepManualOpen: input.keepManualOpen === true,
    ...(scheduleId && { scheduleId }),
    status,
    successes: 0,
    startedAt: new Date(),
    rounds: [],
    items: [],
  };
  return doc;
}

export function stopCampaign(id: string): boolean {
  if (!live || String(live.doc._id) !== id) return false;
  live.stopping = true;
  if (live.runId) stopRun(live.runId);
  return true;
}

// Backend khởi động lại giữa chừng thì chiến dịch đang chạy không chạy tiếp được.
export async function markInterrupted(): Promise<void> {
  await campaigns.updateMany(
    { status: 'running' },
    {
      $set: {
        status: 'interrupted',
        message: 'Backend khởi động lại khi chiến dịch đang chạy',
        finishedAt: new Date(),
      },
    },
  );
}

let saving = Promise.resolve();
function save(doc: WithId<CampaignDoc>): Promise<void> {
  saving = saving
    .then(() => campaigns.replaceOne({ _id: doc._id }, doc).then(() => undefined))
    .catch((error) => console.error('Không lưu được chiến dịch:', error));
  return saving;
}

async function loop(current: Live, code: string) {
  const { doc } = current;
  const filters = toFilters(doc.filters);
  const tried = new Set<string>();
  const envFails = new Map<string, number>();
  // Browser cần làm tay đang được để mở. Chỉ giữ trong số chỗ thừa ra ngoài một lượt,
  // để lượt sau vẫn đủ chỗ bật browser.
  const keptOpen = new Set<string>();
  const keepRoom = Math.max(0, config.maxOpen - doc.batchSize);

  while (!current.stopping && doc.successes < doc.target) {
    // Không có màn hình thì browser nào cũng lỗi: dừng luôn, không đánh dấu oan cả danh sách tài khoản.
    if (!(await findScreen()).ready) throw new Error('Chưa có màn hình ảo để bật browser. Chạy "npm run infra".');
    // Lọc lại mỗi lượt: lượt trước vừa chạy xong nên thống kê lượt chạy đã đổi.
    const candidates = applyFilters(await accountsAsClientSees(), filters, Date.now()).filter(
      (a) => !tried.has(a.id) && a.browser !== 'open' && a.browser !== 'opening' && !(doc.skipManual && a.manual),
    );
    const take = candidates.slice(0, Math.min(doc.batchSize, doc.target - doc.successes));
    if (take.length === 0) {
      doc.status = 'exhausted';
      doc.message = `Hết tài khoản khớp bộ lọc, mới được ${doc.successes}/${doc.target} lần thành công`;
      return;
    }
    for (const a of take) tried.add(a.id);
    const ids = take.map((a) => new ObjectId(a.id));
    await ensureProfiles(ids);
    const proxyNote =
      doc.proxyMode === 'rotating'
        ? await rotateAndAssign(doc.proxyIds, ids)
        : doc.proxyMode === 'fill'
          ? await assignMissingProxies(ids)
          : undefined;

    const owned = await profiles.find({ accountId: { $in: ids } }).toArray();
    const username = new Map(take.map((a) => [a.id, a.username]));
    const order = new Map(take.map((a, i) => [a.id, i]));
    const items = owned
      .map((profile) => ({ profile, username: username.get(String(profile.accountId)) ?? profile.dir }))
      .sort((a, b) => order.get(String(a.profile.accountId))! - order.get(String(b.profile.accountId))!);

    // Ghi lượt trước khi chạy để kết quả của từng tài khoản luôn có chỗ cộng vào.
    const roundDoc: CampaignDoc['rounds'][number] = {
      startedAt: new Date(),
      size: items.length,
      ok: 0,
      ...(proxyNote && { proxyNote }),
    };
    doc.rounds.push(roundDoc);
    const round = doc.rounds.length;
    const outcomes: { ran: boolean; status: CampaignItem['status']; message?: string }[] = [];
    const runId = await startRun(items, {
      scriptName: doc.scriptName,
      scriptId: doc.scriptId,
      code,
      concurrency: items.length,
      timeoutMinutes: doc.timeoutMinutes,
      closeAfter: true,
      forceClose: true,
      keepOpenFor: (profile, item) => {
        if (!doc.keepManualOpen || !item.ran || item.status === 'done' || item.status === 'stopped') return false;
        for (const dir of keptOpen) if (browserState(dir) === 'closed') keptOpen.delete(dir);
        if (keptOpen.size >= keepRoom) return false;
        keptOpen.add(profile.dir);
        return true;
      },
      // Chế độ proxy xoay đã đổi IP ở trên; các chế độ khác để lượt chạy tự đổi như bình thường.
      skipRotate: doc.proxyMode === 'rotating',
      onFinish: async (profile, item) => {
        const { status, message } = itemOutcome(item);
        const ran = item.ran === true;
        outcomes.push({ ran, status, ...(message && { message }) });
        // Chưa chạy được script (màn hình, proxy, browser không mở...): lỗi của máy, không phải của tài khoản.
        // Không đánh dấu cần làm tay, cho thử lại ở lượt sau vài lần.
        const env = !ran && status !== 'ok' && status !== 'stopped';
        const entry: CampaignItem = {
          accountId: profile.accountId,
          username: item.username,
          round,
          status,
          at: new Date(),
          ...(message && { message: env ? `Chưa chạy được script: ${message}` : message }),
          ...(env && { env: true }),
        };
        doc.items.push(entry);
        if (env) {
          const id = String(profile.accountId);
          const fails = (envFails.get(id) ?? 0) + 1;
          envFails.set(id, fails);
          if (fails < ENV_RETRIES) tried.delete(id);
        } else if (status === 'ok') {
          doc.successes++;
          roundDoc.ok++;
          await profiles.updateOne({ _id: profile._id }, { $unset: { manual: '' } });
        } else if (status !== 'stopped') {
          const { ip, proxy } = await browserInfo(profile.accountId);
          await profiles.updateOne(
            { _id: profile._id },
            {
              $set: {
                manual: {
                  at: new Date(),
                  reason: `${status === 'needs_verification' ? 'Cần xác minh' : 'Lỗi'}: ${message ?? 'không rõ'}`.slice(
                    0,
                    300,
                  ),
                  source: `Chiến dịch ${doc.name}`,
                  ...(ip && { ip }),
                  ...(proxy && { proxy }),
                  ...(keptOpen.has(profile.dir) && browserState(profile.dir) !== 'closed' && { keptOpen: true }),
                },
              },
            },
          );
        }
        await save(doc);
      },
    });
    current.runId = String(runId);
    roundDoc.runId = runId;
    await save(doc);
    await runDone(String(runId));
    roundDoc.finishedAt = new Date();
    current.runId = undefined;
    await save(doc);
    if (current.stopping) break;

    // Cả lượt không bật được browser nào: lượt sau cũng vậy, dừng để người kiểm tra máy.
    const failedEnv = outcomes.filter((o) => !o.ran && o.status !== 'ok' && o.status !== 'stopped');
    if (outcomes.length > 0 && failedEnv.length === outcomes.length)
      throw new Error(`Cả lượt không chạy được script: ${failedEnv[0]!.message ?? 'không rõ'}`);
    // Cả lượt lỗi cùng một thông báo (thường là script sai): dừng để không đánh dấu cần làm tay thêm tài khoản nào.
    const ranFailed = outcomes.filter((o) => o.ran && o.status === 'failed');
    if (
      outcomes.length >= 2 &&
      ranFailed.length === outcomes.length &&
      new Set(ranFailed.map((o) => o.message)).size === 1
    )
      throw new Error(
        `Cả lượt ${outcomes.length} tài khoản lỗi giống nhau, có thể script sai: ${ranFailed[0]!.message ?? 'không rõ'}`,
      );
  }
  doc.status = current.stopping ? 'stopped' : 'reached';
  if (doc.status === 'reached') doc.message = `Đủ ${doc.successes}/${doc.target} lần thành công`;
}

// Đầu mỗi lượt: gọi API của từng proxy xoay để lấy IP mới (chưa tới giờ đổi thì dùng IP cũ),
// rồi gán lại toàn bộ browser của lượt cho các proxy này, chia đều. Trả về ghi chú để hiện trong lượt.
async function rotateAndAssign(proxyIds: ObjectId[], accountIds: ObjectId[]): Promise<string> {
  const before = await proxies.find({ _id: { $in: proxyIds } }).toArray();
  if (before.length === 0) throw new Error('Các proxy xoay đã chọn không còn, hãy chọn lại');
  await Promise.all(before.map(rotateProxy));
  const after = await proxies.find({ _id: { $in: before.map((p) => p._id) } }).toArray();
  const usable = after.filter((p) => p.host);
  if (usable.length === 0) {
    throw new Error(`Không lấy được IP từ proxy xoay: ${after.map((p) => p.rotate?.error ?? 'không rõ').join('; ')}`);
  }
  const owned = await profiles.find({ accountId: { $in: accountIds } }, { projection: { _id: 1 } }).toArray();
  await Promise.all(
    owned.map((profile, i) =>
      profiles.updateOne({ _id: profile._id }, { $set: { proxyId: usable[i % usable.length]!._id } }),
    ),
  );
  return after
    .map((p) => {
      const old = before.find((b) => b._id.equals(p._id));
      const address = p.host ? `${p.host}:${p.port}` : 'chưa có IP';
      if (!p.host) return `Key lỗi: ${p.rotate?.error ?? 'không rõ'}`;
      if (old?.host !== p.host || old?.port !== p.port) return `IP mới ${address}`;
      const wait = p.rotate?.nextChangeAt ? Math.ceil((p.rotate.nextChangeAt.getTime() - Date.now()) / 1000) : 0;
      return `Dùng lại ${address}${wait > 0 ? ` (còn ${wait} giây mới đổi được)` : p.rotate?.error ? ` (${p.rotate.error})` : ''}`;
    })
    .join('; ');
}

// Tài khoản chưa có proxy: gán proxy đang ít browser dùng nhất, chia đều.
async function assignMissingProxies(accountIds: ObjectId[]): Promise<string | undefined> {
  const all = await proxies.find({}, { projection: { _id: 1 } }).toArray();
  if (all.length === 0) return;
  const without = await profiles.find({ accountId: { $in: accountIds }, proxyId: { $exists: false } }).toArray();
  if (without.length === 0) return;
  const usage = new Map(all.map((p) => [String(p._id), 0]));
  for (const p of await profiles.find({ proxyId: { $exists: true } }, { projection: { proxyId: 1 } }).toArray()) {
    const key = String(p.proxyId);
    if (usage.has(key)) usage.set(key, usage.get(key)! + 1);
  }
  for (const profile of without) {
    const [id] = [...usage].sort((a, b) => a[1] - b[1])[0]!;
    usage.set(id, usage.get(id)! + 1);
    await profiles.updateOne({ _id: profile._id }, { $set: { proxyId: new ObjectId(id) } });
  }
  return `Gán proxy cho ${without.length} tài khoản chưa có`;
}
