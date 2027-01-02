import { test } from 'node:test';
import assert from 'node:assert';
import type { AccountsDeps } from '../src/services/accounts';
import type { FirebaseAuth, FirebaseUserRecord } from '../src/services/firebaseAuth';
import { HttpError } from '../src/lib/httpError';
import {
  linkAccount,
  listAccounts,
  revokeAccountAccess,
  setPreferredAccount,
  unlinkAccount,
  MAX_LINKED_ACCOUNTS,
  MAX_LINK_AUTH_AGE_SECONDS,
  MAX_LINK_TRANSACTION_RETRIES,
} from '../src/services/accounts';
import { generateCustomToken } from '../src/services/tokens';

type UserRow = FirebaseUserRecord & {
  preferredUid: string | null;
  lastActiveAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
type LinkRow = {
  id: string;
  ownerUid: string;
  linkedUid: string;
  nickname: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
};

function makeFakeDeps(seedUsers: FirebaseUserRecord[] = []) {
  let nextId = 1;
  const users = new Map<string, UserRow>();
  const links = new Map<string, LinkRow>();
  const revoked: string[] = [];
  const transactionOptions: Array<{ isolationLevel?: string } | undefined> = [];
  let now = new Date('2027-01-01T00:00:00.000Z');
  const advanceTime = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };

  for (const user of seedUsers) {
    users.set(user.uid, {
      ...user,
      preferredUid: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
  }

  const linkKey = (ownerUid: string, linkedUid: string) => `${ownerUid}|${linkedUid}`;

  const matchesLink = (link: LinkRow, where: Record<string, any>): boolean => {
    if (where.ownerUid && link.ownerUid !== where.ownerUid) return false;
    if (where.OR) return where.OR.some((clause: Record<string, any>) => matchesClause(link, clause));
    return true;
  };

  const matchesClause = (link: LinkRow, clause: Record<string, any>): boolean => {
    if (clause.nickname?.contains !== undefined) {
      return (link.nickname ?? '').toLowerCase().includes(clause.nickname.contains.toLowerCase());
    }
    const linked = users.get(link.linkedUid);
    const field = clause.linked?.email ? 'email' : clause.linked?.displayName ? 'displayName' : null;
    if (field) {
      const needle = clause.linked[field].contains.toLowerCase();
      return (linked?.[field] ?? '').toLowerCase().includes(needle);
    }
    return false;
  };

  const withLinked = (link: LinkRow) => ({ ...link, linked: users.get(link.linkedUid)! });

  const db = {
    user: {
      async findUnique({ where }: any) {
        return users.get(where.uid) ?? null;
      },
      async upsert({ where, create, update }: any) {
        const existing = users.get(where.uid);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return { ...existing };
        }
        const row: UserRow = {
          uid: create.uid,
          email: create.email ?? null,
          displayName: create.displayName ?? null,
          photoURL: create.photoURL ?? null,
          emailVerified: create.emailVerified ?? false,
          tokensValidAfterTime: create.tokensValidAfterTime ?? null,
          preferredUid: create.preferredUid ?? null,
          lastActiveAt: create.lastActiveAt ?? null,
          createdAt: new Date(now),
          updatedAt: new Date(now),
        };
        users.set(row.uid, row);
        return { ...row };
      },
      async updateMany({ where, data }: any) {
        let count = 0;
        for (const user of users.values()) {
          const matches = where.OR
            ? (where.OR as Array<Record<string, unknown>>).some((clause) =>
                Object.entries(clause).every(([field, value]) => (user as any)[field] === value)
              )
            : where.uid?.in?.includes(user.uid) &&
              where.preferredUid?.in?.includes(user.preferredUid);
          if (matches) {
            Object.assign(user, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    linkedAccount: {
      async findUnique({ where }: any) {
        const key = linkKey(where.ownerUid_linkedUid.ownerUid, where.ownerUid_linkedUid.linkedUid);
        return links.get(key) ?? null;
      },
      async findUniqueOrThrow({ where }: any) {
        const key = linkKey(where.ownerUid_linkedUid.ownerUid, where.ownerUid_linkedUid.linkedUid);
        const link = links.get(key);
        if (!link) throw new Error('Not found');
        return withLinked(link);
      },
      async findMany({ where, orderBy, skip = 0, take = 100 }: any) {
        let rows = [...links.values()].filter((link) => matchesLink(link, where));
        const direction = orderBy.linked?.displayName ?? orderBy.lastUsedAt ?? orderBy.createdAt;
        const order = orderBy.linked ? orderBy.linked.displayName : direction;
        const key = orderBy.linked ? null : Object.keys(orderBy)[0]!;
        rows.sort((a, b) => {
          const aValue = key ? (a as any)[key] : users.get(a.linkedUid)?.displayName;
          const bValue = key ? (b as any)[key] : users.get(b.linkedUid)?.displayName;
          const av = aValue instanceof Date ? aValue.getTime() : (aValue ?? '');
          const bv = bValue instanceof Date ? bValue.getTime() : (bValue ?? '');
          return av < bv ? -1 : av > bv ? 1 : 0;
        });
        if (order === 'desc') rows.reverse();
        return rows.slice(skip, skip + take).map(withLinked);
      },
      async count({ where }: any) {
        return [...links.values()].filter((link) => matchesLink(link, where)).length;
      },
      async createMany({ data }: any) {
        for (const row of data) {
          const key = linkKey(row.ownerUid, row.linkedUid);
          if (links.has(key)) {
            const error = new Error('Unique constraint failed') as Error & { code: string };
            error.code = 'P2002';
            throw error;
          }
          links.set(key, {
            id: String(nextId++),
            ownerUid: row.ownerUid,
            linkedUid: row.linkedUid,
            nickname: row.nickname ?? null,
            createdAt: new Date(now),
            lastUsedAt: null,
          });
        }
        return { count: data.length };
      },
      async updateMany({ where, data }: any) {
        let count = 0;
        for (const link of links.values()) {
          if (link.ownerUid === where.ownerUid && link.linkedUid === where.linkedUid) {
            Object.assign(link, data);
            count += 1;
          }
        }
        return { count };
      },
      async deleteMany({ where }: any) {
        let count = 0;
        for (const [key, link] of [...links.entries()]) {
          const matches = (where.OR as Array<Record<string, string>>).some((clause) =>
            Object.entries(clause).every(([field, value]) => (link as any)[field] === value)
          );
          if (matches) {
            links.delete(key);
            count += 1;
          }
        }
        return { count };
      },
    },
    async $transaction<T>(
      fn: (tx: unknown) => Promise<T>,
      options?: { isolationLevel?: string }
    ): Promise<T> {
      transactionOptions.push(options);
      return fn(db);
    },
  };

  const alice: FirebaseUserRecord = {
    uid: 'alice',
    email: 'alice@example.com',
    displayName: 'Alice',
    photoURL: null,
    emailVerified: true,
    tokensValidAfterTime: null,
  };
  const bob: FirebaseUserRecord = {
    uid: 'bob',
    email: 'bob@example.com',
    displayName: 'Bob',
    photoURL: null,
    emailVerified: true,
    tokensValidAfterTime: null,
  };
  const firebaseUsers = new Map<string, FirebaseUserRecord>([
    ['alice', alice],
    ['bob', bob],
  ]);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const tokenAuthTimes = new Map<string, number | undefined>([
    ['token-bob', nowSeconds],
    ['token-alice', nowSeconds],
  ]);

  const auth: FirebaseAuth = {
    async verifyIdToken(idToken: string) {
      const uid =
        idToken === 'token-bob' ? 'bob' : idToken === 'token-alice' ? 'alice' : null;
      if (!uid) throw new Error('invalid token');
      return { uid, auth_time: tokenAuthTimes.get(idToken) } as any;
    },
    async getUser(uid: string) {
      const user = firebaseUsers.get(uid);
      if (user) return user;
      const error = new Error('user not found') as Error & { code: string };
      error.code = 'auth/user-not-found';
      throw error;
    },
    async createCustomToken(uid: string) {
      return `custom-token-${uid}`;
    },
    async revokeRefreshTokens(uid: string) {
      revoked.push(uid);
    },
  };

  const deps: AccountsDeps = {
    db: db as unknown as AccountsDeps['db'],
    auth,
  };

  return {
    deps,
    users,
    links,
    revoked,
    firebaseUsers,
    tokenAuthTimes,
    transactionOptions,
    advanceTime,
  };
}

function assertHttpError(
  fn: () => Promise<unknown>,
  status: number,
  message: string,
  code?: string
) {
  return assert.rejects(fn, (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.strictEqual(error.status, status);
    assert.strictEqual(error.message, message);
    if (code !== undefined) assert.strictEqual(error.code, code);
    return true;
  });
}

test('linkAccount creates symmetric links and caches both users', async () => {
  const { deps, users, links } = makeFakeDeps();

  const account = await linkAccount('alice', { idToken: 'token-bob', nickname: 'Work' }, deps);

  assert.strictEqual(account.uid, 'bob');
  assert.strictEqual(account.nickname, 'Work');
  assert.strictEqual(account.isPreferred, false);
  assert.strictEqual(links.has('alice|bob'), true);
  assert.strictEqual(links.has('bob|alice'), true);
  assert.strictEqual(users.get('alice')?.email, 'alice@example.com');
  assert.strictEqual(users.get('bob')?.displayName, 'Bob');
});

test('linkAccount accepts a target token with a recent auth_time', async () => {
  const { deps, links, tokenAuthTimes } = makeFakeDeps();
  tokenAuthTimes.set('token-bob', Math.floor(Date.now() / 1000) - 60);

  const account = await linkAccount('alice', { idToken: 'token-bob' }, deps);

  assert.strictEqual(account.uid, 'bob');
  assert.strictEqual(links.size, 2);
});

test('linkAccount rejects target tokens with an old auth_time', async () => {
  const { deps, links, tokenAuthTimes } = makeFakeDeps();
  tokenAuthTimes.set(
    'token-bob',
    Math.floor(Date.now() / 1000) - MAX_LINK_AUTH_AGE_SECONDS - 1
  );

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    401,
    'Sign in to the account you are linking again, then retry',
    'REAUTH_REQUIRED'
  );
  assert.strictEqual(links.size, 0);
});

test('linkAccount rejects target tokens without auth_time', async () => {
  const { deps, links, tokenAuthTimes } = makeFakeDeps();
  tokenAuthTimes.delete('token-bob');

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    401,
    'Sign in to the account you are linking again, then retry',
    'REAUTH_REQUIRED'
  );
  assert.strictEqual(links.size, 0);
});

test('linkAccount rejects when the caller is at the account limit', async () => {
  const { deps } = makeFakeDeps();
  deps.db.linkedAccount.count = (async ({ where }: any) =>
    where.ownerUid === 'alice' ? MAX_LINKED_ACCOUNTS : 0) as any;

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    400,
    `You can link at most ${MAX_LINKED_ACCOUNTS} accounts`
  );
});

test('linkAccount rejects when the target is at the account limit', async () => {
  const { deps } = makeFakeDeps();
  deps.db.linkedAccount.count = (async ({ where }: any) =>
    where.ownerUid === 'bob' ? MAX_LINKED_ACCOUNTS : 0) as any;

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    400,
    `The target account can have at most ${MAX_LINKED_ACCOUNTS} linked accounts`
  );
});

test('linkAccount uses a serializable transaction', async () => {
  const { deps, links, transactionOptions } = makeFakeDeps();

  await linkAccount('alice', { idToken: 'token-bob' }, deps);

  assert.strictEqual(links.size, 2);
  assert.deepStrictEqual(transactionOptions.at(-1), { isolationLevel: 'Serializable' });
});

test('linkAccount retries the transaction on P2034 and then succeeds', async () => {
  const { deps, links, transactionOptions } = makeFakeDeps();
  const originalTransaction = deps.db.$transaction.bind(deps.db);
  let attempts = 0;

  deps.db.$transaction = (async (fn: any, options?: any) => {
    attempts += 1;
    if (attempts <= 2) {
      const error = new Error('Transaction write conflict') as Error & { code: string };
      error.code = 'P2034';
      throw error;
    }
    return originalTransaction(fn, options);
  }) as any;

  const account = await linkAccount('alice', { idToken: 'token-bob' }, deps);

  assert.strictEqual(account.uid, 'bob');
  assert.strictEqual(attempts, 3);
  assert.strictEqual(links.size, 2);
  assert.deepStrictEqual(transactionOptions.at(-1), { isolationLevel: 'Serializable' });
});

test('linkAccount returns 409 after P2034 retries are exhausted', async () => {
  const { deps } = makeFakeDeps();
  let attempts = 0;

  deps.db.$transaction = (async () => {
    attempts += 1;
    const error = new Error('Transaction write conflict') as Error & { code: string };
    error.code = 'P2034';
    throw error;
  }) as any;

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    409,
    'Account link conflict due to concurrent updates. Please try again'
  );
  assert.strictEqual(attempts, MAX_LINK_TRANSACTION_RETRIES + 1);
});

test('linkAccount rejects invalid token, self-link, duplicate, and account limit', async () => {
  const { deps } = makeFakeDeps();

  await assertHttpError(
    () => linkAccount('alice', { idToken: 'not-a-token' }, deps),
    400,
    'Invalid or expired account token'
  );
  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-alice' }, deps),
    400,
    'Self-linking is not allowed'
  );

  await linkAccount('alice', { idToken: 'token-bob' }, deps);
  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, deps),
    409,
    'Account already linked'
  );

  const { deps: limitedDeps } = makeFakeDeps();
  limitedDeps.db.linkedAccount.count = (async () => MAX_LINKED_ACCOUNTS) as any;
  await assertHttpError(
    () => linkAccount('alice', { idToken: 'token-bob' }, limitedDeps),
    400,
    `You can link at most ${MAX_LINKED_ACCOUNTS} accounts`
  );
});

test('listAccounts returns linked accounts with preferred flag, search, and pagination', async () => {
  const { deps } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob', nickname: 'Work' }, deps);
  await setPreferredAccount('alice', 'bob', deps);

  const result = await listAccounts(
    'alice',
    { limit: 20, offset: 0, sort: 'createdAt', order: 'desc', q: 'bob@' },
    deps
  );

  assert.strictEqual(result.preferredUid, 'bob');
  assert.strictEqual(result.pagination.total, 1);
  assert.strictEqual(result.accounts.length, 1);
  assert.strictEqual(result.accounts[0]?.uid, 'bob');
  assert.strictEqual(result.accounts[0]?.isPreferred, true);

  const noMatch = await listAccounts(
    'alice',
    { limit: 20, offset: 0, sort: 'createdAt', order: 'desc', q: 'nobody' },
    deps
  );
  assert.strictEqual(noMatch.accounts.length, 0);
  assert.strictEqual(noMatch.pagination.total, 0);
});

test('setPreferredAccount rejects unlinked accounts and supports clearing', async () => {
  const { deps } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);

  await assertHttpError(() => setPreferredAccount('alice', 'ghost', deps), 404, 'Account is not linked');
  assert.strictEqual(await setPreferredAccount('alice', 'bob', deps), 'bob');
  assert.strictEqual(await setPreferredAccount('alice', null, deps), null);
});

test('unlinkAccount removes both link directions and clears preferred', async () => {
  const { deps, links, users } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);
  await setPreferredAccount('alice', 'bob', deps);

  await unlinkAccount('alice', 'bob', deps);

  assert.strictEqual(links.size, 0);
  assert.strictEqual(users.get('alice')?.preferredUid, null);
  await assertHttpError(() => unlinkAccount('alice', 'bob', deps), 404, 'Account is not linked');
});

test('generateCustomToken allows self and linked accounts and updates usage timestamps', async () => {
  const { deps, users, links } = makeFakeDeps();

  const self = await generateCustomToken('alice', 'alice', deps);
  assert.strictEqual(self.customToken, 'custom-token-alice');
  assert.strictEqual(self.expiresIn, '1h');
  assert.ok(users.get('alice')?.lastActiveAt instanceof Date);

  await linkAccount('alice', { idToken: 'token-bob' }, deps);
  const linked = await generateCustomToken('alice', 'bob', deps);
  assert.strictEqual(linked.customToken, 'custom-token-bob');
  assert.ok(links.get('alice|bob')?.lastUsedAt instanceof Date);
});

test('generateCustomToken rejects unlinked target accounts', async () => {
  const { deps } = makeFakeDeps();
  await assertHttpError(
    () => generateCustomToken('alice', 'bob', deps),
    403,
    'You do not have permission to request a custom token for this UID'
  );
});

test('generateCustomToken rejects and removes link when target credentials changed after linking', async () => {
  const { deps, users, links, firebaseUsers } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);
  await setPreferredAccount('alice', 'bob', deps);
  await setPreferredAccount('bob', 'alice', deps);

  firebaseUsers.get('bob')!.tokensValidAfterTime = '2027-01-02T00:00:00.000Z';

  await assertHttpError(
    () => generateCustomToken('alice', 'bob', deps),
    403,
    'Account credentials changed. Please link the account again'
  );

  assert.strictEqual(links.size, 0);
  assert.strictEqual(users.get('alice')?.preferredUid, null);
  assert.strictEqual(users.get('bob')?.preferredUid, null);
});

test('generateCustomToken allows a link created after the target credential change', async () => {
  const { deps, links, firebaseUsers } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);

  firebaseUsers.get('bob')!.tokensValidAfterTime = '2026-12-31T23:59:59.000Z';

  const result = await generateCustomToken('alice', 'bob', deps);

  assert.strictEqual(result.customToken, 'custom-token-bob');
  assert.strictEqual(links.size, 2);
  assert.ok(links.get('alice|bob')?.lastUsedAt instanceof Date);
});

test('generateCustomToken allows relinking after a stale link was removed', async () => {
  const { deps, links, firebaseUsers, advanceTime } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);

  firebaseUsers.get('bob')!.tokensValidAfterTime = '2027-01-02T00:00:00.000Z';

  await assertHttpError(
    () => generateCustomToken('alice', 'bob', deps),
    403,
    'Account credentials changed. Please link the account again'
  );
  assert.strictEqual(links.size, 0);

  advanceTime(2 * 24 * 60 * 60 * 1000);
  await linkAccount('alice', { idToken: 'token-bob' }, deps);

  const result = await generateCustomToken('alice', 'bob', deps);

  assert.strictEqual(result.customToken, 'custom-token-bob');
  assert.strictEqual(links.size, 2);
  assert.ok(links.get('alice|bob')?.lastUsedAt instanceof Date);
});

test('revokeAccountAccess rejects unlinked non-admin and cleans up linked accounts', async () => {
  const { deps, links, users, revoked } = makeFakeDeps();
  await linkAccount('alice', { idToken: 'token-bob' }, deps);
  await setPreferredAccount('alice', 'bob', deps);
  await setPreferredAccount('bob', 'alice', deps);

  await assertHttpError(
    () => revokeAccountAccess({ uid: 'ghost' }, 'bob', deps),
    403,
    'You do not have permission to revoke this account'
  );

  await revokeAccountAccess({ uid: 'alice' }, 'bob', deps);
  assert.deepStrictEqual(revoked, ['bob']);
  assert.strictEqual(links.size, 0);
  assert.strictEqual(users.get('alice')?.preferredUid, null);
  assert.strictEqual(users.get('bob')?.preferredUid, null);
});

test('revokeAccountAccess permits self and admin callers', async () => {
  const selfRun = makeFakeDeps();
  await revokeAccountAccess({ uid: 'alice' }, 'alice', selfRun.deps);
  assert.deepStrictEqual(selfRun.revoked, ['alice']);

  const adminRun = makeFakeDeps();
  await revokeAccountAccess({ uid: 'admin-uid', admin: true }, 'bob', adminRun.deps);
  assert.deepStrictEqual(adminRun.revoked, ['bob']);
});
