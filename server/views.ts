// Danh sách tài khoản như giao diện thấy (trang Browser), dùng chung cho /state và cho chiến dịch.
// Chiến dịch lọc tài khoản bằng đúng hàm lọc của giao diện nên kết quả khớp với trang Browser.
import type { WithId } from 'mongodb';
import { runStats } from './activity.ts';
import { browserState } from './chrome.ts';
import { accounts, profiles, proxies, type ProxyDoc } from './db.ts';
import type { Account } from '../web/src/api.ts';

export async function loadAccountViews(proxyDocs?: WithId<ProxyDoc>[]) {
  const [accountDocs, profileDocs, proxyList, stats] = await Promise.all([
    accounts.find().sort({ _id: 1 }).toArray(),
    profiles.find().toArray(),
    proxyDocs ?? proxies.find().toArray(),
    runStats(),
  ]);
  const profileByAccount = new Map(profileDocs.map((p) => [p.accountId.toHexString(), p]));
  // Múi giờ browser sẽ báo: theo proxy đã gán, không có proxy thì theo máy chủ.
  const timezoneOf = new Map(
    proxyList.flatMap((p) => (p.check?.ok && p.check.timezone ? [[p._id.toHexString(), p.check.timezone]] : [])),
  );
  return accountDocs.map((account) => {
    const profile = profileByAccount.get(account._id.toHexString());
    const browser = profile ? browserState(profile.dir) : 'none';
    return {
      id: account._id,
      service: account.service ?? null,
      username: account.username,
      note: account.note ?? '',
      hasPassword: Boolean(account.password),
      browser,
      engine: profile ? (profile.engine ?? 'chrome') : null,
      platform: profile?.fingerprint?.platform ?? null,
      proxyId: profile?.proxyId ?? null,
      // Chrome chỉ nhận proxy lúc bật lên.
      proxyPending: browser === 'open' && String(profile?.proxyId) !== String(profile?.openedProxyId),
      lastOpenedAt: profile?.lastOpenedAt ?? null,
      login: profile?.login ?? null,
      manual: profile?.manual ?? null,
      fingerprint:
        profile?.engine === 'fingerprint' && profile.fingerprint
          ? {
              seed: profile.fingerprint.seed,
              os: profile.fingerprint.platform,
              timezone: timezoneOf.get(String(profile.proxyId)) ?? null,
              observed: profile.observed ?? null,
            }
          : null,
      openCount: profile?.openCount ?? 0,
      runs: stats.get(account._id.toHexString()) ?? [],
    };
  });
}

// Đúng dạng JSON giao diện nhận được, để chạy hàm lọc của giao diện trên server.
export async function accountsAsClientSees(): Promise<Account[]> {
  return JSON.parse(JSON.stringify(await loadAccountViews())) as Account[];
}
