// Bật browser của một profile kèm proxy và fingerprint. Dùng chung cho nút Mở và cho chạy script.
import type { WithId } from 'mongodb';
import { openBrowser } from './chrome.ts';
import { profiles, proxies, type ProfileDoc } from './db.ts';
import { launchCommand } from './engines.ts';
import { ensureRelay } from './proxy-relay.ts';
import { rotateProxy } from './proxy-rotate.ts';

// Trước một đợt mở: mỗi proxy xoay đổi IP một lần, rồi mọi browser trong đợt dùng chung IP mới.
export async function rotateProxiesOf(items: WithId<ProfileDoc>[]): Promise<void> {
  const ids = items.flatMap((p) => p.proxyId ?? []);
  const found = await proxies.find({ _id: { $in: ids }, rotate: { $exists: true } }).toArray();
  await Promise.all(found.map(rotateProxy));
}

export async function launchProfile(
  profile: WithId<ProfileDoc>,
  options: {
    label: string;
    url?: string;
    extraArgs?: string[];
    env: Record<string, string>;
  },
): Promise<void> {
  const proxy = profile.proxyId ? await proxies.findOne({ _id: profile.proxyId }) : undefined;
  if (profile.proxyId && !proxy) throw new Error('Proxy đã gán không còn, hãy chọn proxy khác');
  // Không chạy bằng IP thật khi proxy xoay chưa lấy được địa chỉ nào.
  if (proxy && !proxy.host) throw new Error(`Proxy xoay chưa có IP: ${proxy.rotate?.error ?? 'kiểm tra key'}`);
  const proxyPort = proxy ? await ensureRelay(proxy) : undefined;
  const timezone = proxy?.check?.ok ? proxy.check.timezone : undefined;
  const command = launchCommand(profile.engine ?? 'chrome', profile.fingerprint, { timezone });
  await openBrowser(profile.dir, {
    bin: command.bin,
    args: [...command.args, ...(options.extraArgs ?? [])],
    label: options.label,
    url: options.url,
    proxyPort,
    env: options.env,
  });
  await profiles.updateOne(
    { _id: profile._id },
    {
      $set: {
        lastOpenedAt: new Date(),
        ...(profile.proxyId && { openedProxyId: profile.proxyId }),
      },
      ...(!profile.proxyId && { $unset: { openedProxyId: '' } }),
      $inc: { openCount: 1 },
    },
  );
}
