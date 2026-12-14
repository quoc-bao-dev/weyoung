import { ObjectId } from 'mongodb';
import { createProfileDir } from './chrome.ts';
import { config } from './config.ts';
import { accounts, profiles } from './db.ts';
import { newFingerprint } from './engines.ts';

// Tạo browser cho các tài khoản chưa có. Bấm hai lần cũng không tạo hai browser cho một tài khoản.
export async function ensureProfiles(accountIds?: ObjectId[]): Promise<number> {
  const filter = accountIds === undefined ? {} : { _id: { $in: accountIds } };
  const wanted = await accounts.find(filter, { projection: { _id: 1 } }).toArray();
  let created = 0;
  for (const { _id: accountId } of wanted) {
    const dir = new ObjectId().toHexString();
    const result = await profiles.updateOne(
      { accountId },
      {
        $setOnInsert: {
          dir,
          engine: config.defaultEngine,
          ...(config.defaultEngine === 'fingerprint' && {
            fingerprint: newFingerprint(),
          }),
          createdAt: new Date(),
          openCount: 0,
        },
      },
      { upsert: true },
    );
    if (result.upsertedCount) {
      createProfileDir(dir);
      created++;
    }
  }
  return created;
}
