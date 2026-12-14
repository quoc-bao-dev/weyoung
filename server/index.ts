import { mkdirSync } from 'node:fs';
import { app } from './app.ts';
import { config } from './config.ts';
import { markInterrupted } from './campaign.ts';
import { startScheduler } from './schedule.ts';
import { connect } from './db.ts';
import { startSampling } from './metrics.ts';
import { startRelays } from './proxy-relay.ts';
import { assertSecretKey } from './secret.ts';

try {
  assertSecretKey();
  mkdirSync(config.profilesDir, { recursive: true, mode: 0o700 });
  await connect();
  await markInterrupted();
} catch (error) {
  console.error('Không khởi động được:', error instanceof Error ? error.message : error);
  console.error('Nếu lỗi kết nối MongoDB, chạy "npm run infra" trước.');
  process.exit(1);
}

startSampling();
await startRelays();
// Sau khi proxy trung chuyển đã sẵn sàng: lịch tới giờ lúc khởi động sẽ chạy ngay.
startScheduler();

app.listen(config.port, config.host, (error) => {
  if (error) {
    console.error(`Không mở được cổng ${config.port}:`, error.message);
    process.exit(1);
  }
  console.log(`Mở http://localhost:${config.port}`);
});
