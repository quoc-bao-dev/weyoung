import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { app } from './app.ts';

let server: http.Server;
before(() => new Promise<void>((resolve) => (server = app.listen(0, '127.0.0.1', () => resolve()))));
after(() => server.close());

function status(headers: Record<string, string>): Promise<number> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        port,
        host: '127.0.0.1',
        path: '/api/khong-co',
        method: 'POST',
        headers,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode!);
      },
    );
    req.on('error', reject).end();
  });
}

test('chỉ nhận lệnh từ giao diện của chính nó', async () => {
  assert.equal(await status({ Host: 'localhost:4000', Origin: 'http://localhost:4000' }), 404);
  assert.equal(await status({ Host: 'localhost:4000' }), 404);
  assert.equal(await status({ Host: 'localhost:4000', Origin: 'https://evil.example' }), 403);
  assert.equal(await status({ Host: 'localhost:4000', Origin: 'null' }), 403);
  assert.equal(
    await status({
      Host: 'evil.example:4000',
      Origin: 'http://evil.example:4000',
    }),
    403,
  );
});
