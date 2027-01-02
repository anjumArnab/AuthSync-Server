import { test } from 'node:test';
import assert from 'node:assert';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { validate } from '../src/middleware/validate';
import { errorHandler, notFound } from '../src/middleware/errorHandlers';
import { reauthRequired } from '../src/lib/httpError';
import { generateTokenBody } from '../src/schemas/token';
import { listAccountsQuery, preferredAccountBody } from '../src/schemas/accounts';
import { patchProfileBody } from '../src/schemas/profile';

async function withServer<T>(app: express.Express, fn: (base: string) => Promise<T>): Promise<T> {
  const server: Server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

function validationApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.post('/token', validate({ body: generateTokenBody }), (req, res) => {
    res.json({ received: req.body });
  });
  app.get('/accounts', validate({ query: listAccountsQuery }), (req, res) => {
    res.json({ received: req.query });
  });
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

test('errorHandler includes the error code for reauthentication errors', async () => {
  const app = express();
  app.get('/reauth', (_req, _res, next) => next(reauthRequired('Sign in again')));
  app.use(errorHandler);

  await withServer(app, async (base) => {
    const res = await fetch(`${base}/reauth`);
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.deepStrictEqual(body, {
      error: 'Reauthentication Required',
      code: 'REAUTH_REQUIRED',
      message: 'Sign in again',
    });
  });
});

test('validation middleware accepts valid body and strips nothing', async () => {
  await withServer(validationApp(), async (base) => {
    const res = await fetch(`${base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: ' abc123 ' }),
    });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { received: { uid: 'abc123' } });
  });
});

test('validation middleware returns 400 with prefixed paths for invalid body', async () => {
  await withServer(validationApp(), async (base) => {
    const res = await fetch(`${base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'has space' }),
    });
    assert.strictEqual(res.status, 400);
    const body = (await res.json()) as {
      error: string;
      details: Array<{ path: string; message: string }>;
    };
    assert.strictEqual(body.error, 'Validation Error');
    assert.strictEqual(body.details[0]?.path, 'body.uid');
  });
});

test('strict schemas reject unknown fields', async () => {
  await withServer(validationApp(), async (base) => {
    const res = await fetch(`${base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'abc', extra: true }),
    });
    assert.strictEqual(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.strictEqual(body.error, 'Validation Error');
  });
});

test('list query coerces pagination and applies defaults', async () => {
  await withServer(validationApp(), async (base) => {
    const res = await fetch(`${base}/accounts?limit=5&offset=10&sort=lastUsedAt&order=asc&q=work`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), {
      received: { limit: 5, offset: 10, q: 'work', sort: 'lastUsedAt', order: 'asc' },
    });

    const defaults = await fetch(`${base}/accounts`);
    assert.strictEqual(defaults.status, 200);
    assert.deepStrictEqual(await defaults.json(), {
      received: { limit: 20, offset: 0, sort: 'createdAt', order: 'desc' },
    });
  });
});

test('query validation rejects out-of-range limit and bad sort', async () => {
  assert.strictEqual(listAccountsQuery.safeParse({ limit: '101' }).success, false);
  assert.strictEqual(listAccountsQuery.safeParse({ limit: '0' }).success, false);
  assert.strictEqual(listAccountsQuery.safeParse({ sort: 'email' }).success, false);
});

test('preferredAccountBody accepts uid or null and rejects missing uid', () => {
  assert.strictEqual(preferredAccountBody.safeParse({ uid: 'abc' }).success, true);
  assert.strictEqual(preferredAccountBody.safeParse({ uid: null }).success, true);
  assert.strictEqual(preferredAccountBody.safeParse({}).success, false);
});

test('patchProfileBody allows allow-listed fields only and requires at least one', () => {
  assert.strictEqual(patchProfileBody.safeParse({ displayName: 'New Name' }).success, true);
  assert.strictEqual(patchProfileBody.safeParse({ photoURL: null }).success, true);
  assert.strictEqual(
    patchProfileBody.safeParse({ photoURL: 'https://example.com/a.png' }).success,
    true
  );
  assert.strictEqual(patchProfileBody.safeParse({}).success, false);
  assert.strictEqual(patchProfileBody.safeParse({ email: 'a@b.com' }).success, false);
  assert.strictEqual(
    patchProfileBody.safeParse({ photoURL: 'javascript:alert(1)' }).success,
    false
  );
  assert.strictEqual(patchProfileBody.safeParse({ displayName: '   ' }).success, false);
});
