import { test, before, after } from 'node:test';
import assert from 'node:assert';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';

let server: Server;
let base: string;

before(async () => {
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
});

after(() => {
  server.close();
});

test('GET /health reports OK without auth', async () => {
  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
  const body = (await res.json()) as { status?: string };
  assert.strictEqual(body.status, 'OK');
});

test('POST /api/generateCustomToken requires a bearer token', async () => {
  const res = await fetch(`${base}/api/generateCustomToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: 'abc' }),
  });
  assert.strictEqual(res.status, 401);
  const body = (await res.json()) as { error?: string };
  assert.strictEqual(body.error, 'Unauthorized');
});

test('GET /api/userProfile/:uid requires a bearer token', async () => {
  const res = await fetch(`${base}/api/userProfile/abc`);
  assert.strictEqual(res.status, 401);
});

test('removed /api/validateToken is not exposed', async () => {
  const res = await fetch(`${base}/api/validateToken`, { method: 'POST' });
  assert.notStrictEqual(res.status, 200);
});

test('accounts routes require a bearer token', async () => {
  const requests = [
    fetch(`${base}/api/accounts`),
    fetch(`${base}/api/accounts/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'x'.repeat(20) }),
    }),
    fetch(`${base}/api/accounts/bob`, { method: 'DELETE' }),
    fetch(`${base}/api/accounts/bob/revoke`, { method: 'POST' }),
    fetch(`${base}/api/accounts/preferred`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'bob' }),
    }),
  ];
  for (const res of await Promise.all(requests)) {
    assert.strictEqual(res.status, 401);
  }
});

test('unknown routes return 404 JSON', async () => {
  const res = await fetch(`${base}/nope`);
  assert.strictEqual(res.status, 404);
  const body = (await res.json()) as { error?: string };
  assert.strictEqual(body.error, 'Not Found');
});
