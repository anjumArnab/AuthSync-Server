import { Prisma, type PrismaClient } from '../../generated/prisma/client';
import { prisma } from '../db/prisma';
import { badRequest, conflict, forbidden, notFound, reauthRequired } from '../lib/httpError';
import type { ListAccountsQuery, LinkAccountBody } from '../schemas/accounts';
import { firebaseAuth, type FirebaseAuth } from './firebaseAuth';
import { upsertFirebaseUser } from './users';

export const MAX_LINKED_ACCOUNTS = 25;
export const MAX_LINK_AUTH_AGE_SECONDS = 5 * 60;
export const MAX_LINK_TRANSACTION_RETRIES = 3;

export interface AccountsDeps {
  db: PrismaClient;
  auth: FirebaseAuth;
}

const defaultDeps: AccountsDeps = { db: prisma, auth: firebaseAuth };

const linkedUserSelect = {
  uid: true,
  email: true,
  displayName: true,
  photoURL: true,
  emailVerified: true,
} as const;

type LinkWithUser = Prisma.LinkedAccountGetPayload<{
  include: { linked: { select: typeof linkedUserSelect } };
}>;

function toAccountSummary(link: LinkWithUser, preferredUid: string | null) {
  return {
    uid: link.linked.uid,
    email: link.linked.email,
    displayName: link.linked.displayName,
    photoURL: link.linked.photoURL,
    emailVerified: link.linked.emailVerified,
    nickname: link.nickname,
    isPreferred: link.linked.uid === preferredUid,
    linkedAt: link.createdAt,
    lastUsedAt: link.lastUsedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function isWriteConflictError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2034'
  );
}

export async function listAccounts(
  ownerUid: string,
  query: ListAccountsQuery,
  deps: AccountsDeps = defaultDeps
) {
  const { db } = deps;

  const where: Prisma.LinkedAccountWhereInput = {
    ownerUid,
    ...(query.q
      ? {
          OR: [
            { nickname: { contains: query.q, mode: 'insensitive' } },
            { linked: { email: { contains: query.q, mode: 'insensitive' } } },
            { linked: { displayName: { contains: query.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.LinkedAccountOrderByWithRelationInput =
    query.sort === 'displayName'
      ? { linked: { displayName: query.order } }
      : query.sort === 'lastUsedAt'
        ? { lastUsedAt: query.order }
        : { createdAt: query.order };

  const [owner, links, total] = await Promise.all([
    db.user.findUnique({
      where: { uid: ownerUid },
      select: { preferredUid: true },
    }),
    db.linkedAccount.findMany({
      where,
      include: { linked: { select: linkedUserSelect } },
      orderBy,
      skip: query.offset,
      take: query.limit,
    }),
    db.linkedAccount.count({ where }),
  ]);

  const preferredUid = owner?.preferredUid ?? null;

  return {
    preferredUid,
    accounts: links.map((link) => toAccountSummary(link, preferredUid)),
    pagination: {
      limit: query.limit,
      offset: query.offset,
      total,
    },
  };
}

export async function linkAccount(
  ownerUid: string,
  input: LinkAccountBody,
  deps: AccountsDeps = defaultDeps
) {
  let targetUid: string;
  let authTime: unknown;
  try {
    const decoded = await deps.auth.verifyIdToken(input.idToken, true);
    targetUid = decoded.uid;
    authTime = decoded.auth_time;
  } catch {
    throw badRequest('Invalid or expired account token');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    typeof authTime !== 'number' ||
    !Number.isFinite(authTime) ||
    nowSeconds - authTime > MAX_LINK_AUTH_AGE_SECONDS
  ) {
    throw reauthRequired('Sign in to the account you are linking again, then retry');
  }

  if (targetUid === ownerUid) {
    throw badRequest('Self-linking is not allowed');
  }

  const [ownerRecord, targetRecord] = await Promise.all([
    deps.auth.getUser(ownerUid),
    deps.auth.getUser(targetUid),
  ]);

  const runLinkTransaction = () =>
    deps.db.$transaction(
      async (tx) => {
        const existing = await tx.linkedAccount.findUnique({
          where: { ownerUid_linkedUid: { ownerUid, linkedUid: targetUid } },
          select: { id: true },
        });
        if (existing) throw conflict('Account already linked');

        const ownerCount = await tx.linkedAccount.count({ where: { ownerUid } });
        const targetCount = await tx.linkedAccount.count({ where: { ownerUid: targetUid } });
        if (ownerCount >= MAX_LINKED_ACCOUNTS) {
          throw badRequest(`You can link at most ${MAX_LINKED_ACCOUNTS} accounts`);
        }
        if (targetCount >= MAX_LINKED_ACCOUNTS) {
          throw badRequest(
            `The target account can have at most ${MAX_LINKED_ACCOUNTS} linked accounts`
          );
        }

        await upsertFirebaseUser(tx, ownerRecord);
        await upsertFirebaseUser(tx, targetRecord);

        // Links are symmetric: each direction gets its own row so either account
        // can switch to the other later.
        await tx.linkedAccount.createMany({
          data: [
            { ownerUid, linkedUid: targetUid, nickname: input.nickname ?? null },
            { ownerUid: targetUid, linkedUid: ownerUid },
          ],
        });

        const link = await tx.linkedAccount.findUniqueOrThrow({
          where: { ownerUid_linkedUid: { ownerUid, linkedUid: targetUid } },
          include: { linked: { select: linkedUserSelect } },
        });
        return toAccountSummary(link, null);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

  for (let attempt = 0; attempt <= MAX_LINK_TRANSACTION_RETRIES; attempt++) {
    try {
      return await runLinkTransaction();
    } catch (error) {
      if (isUniqueConstraintError(error)) throw conflict('Account already linked');
      if (isWriteConflictError(error)) {
        if (attempt < MAX_LINK_TRANSACTION_RETRIES) continue;
        throw conflict('Account link conflict due to concurrent updates. Please try again');
      }
      throw error;
    }
  }

  throw conflict('Account link conflict due to concurrent updates. Please try again');
}

export async function unlinkAccount(
  ownerUid: string,
  targetUid: string,
  deps: AccountsDeps = defaultDeps
): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    const deleted = await tx.linkedAccount.deleteMany({
      where: {
        OR: [
          { ownerUid, linkedUid: targetUid },
          { ownerUid: targetUid, linkedUid: ownerUid },
        ],
      },
    });
    if (deleted.count === 0) throw notFound('Account is not linked');

    await tx.user.updateMany({
      where: {
        uid: { in: [ownerUid, targetUid] },
        preferredUid: { in: [ownerUid, targetUid] },
      },
      data: { preferredUid: null },
    });
  });
}

export async function setPreferredAccount(
  ownerUid: string,
  targetUid: string | null,
  deps: AccountsDeps = defaultDeps
): Promise<string | null> {
  if (targetUid !== null) {
    const link = await deps.db.linkedAccount.findUnique({
      where: { ownerUid_linkedUid: { ownerUid, linkedUid: targetUid } },
      select: { id: true },
    });
    if (!link) throw notFound('Account is not linked');
  }

  const owner = await deps.db.user.upsert({
    where: { uid: ownerUid },
    create: { uid: ownerUid, preferredUid: targetUid },
    update: { preferredUid: targetUid },
    select: { preferredUid: true },
  });
  return owner.preferredUid;
}

export async function isLinked(
  ownerUid: string,
  targetUid: string,
  deps: Pick<AccountsDeps, 'db'> = defaultDeps
): Promise<boolean> {
  const link = await deps.db.linkedAccount.findUnique({
    where: { ownerUid_linkedUid: { ownerUid, linkedUid: targetUid } },
    select: { id: true },
  });
  return link !== null;
}

export async function revokeAccountAccess(
  caller: { uid: string; admin?: boolean },
  targetUid: string,
  deps: AccountsDeps = defaultDeps
): Promise<void> {
  const allowed =
    caller.uid === targetUid ||
    caller.admin === true ||
    (await isLinked(caller.uid, targetUid, deps));

  if (!allowed) {
    throw forbidden('You do not have permission to revoke this account');
  }

  await deps.auth.revokeRefreshTokens(targetUid);

  await deps.db.$transaction(async (tx) => {
    await tx.linkedAccount.deleteMany({
      where: { OR: [{ ownerUid: targetUid }, { linkedUid: targetUid }] },
    });
    await tx.user.updateMany({
      where: { OR: [{ uid: targetUid }, { preferredUid: targetUid }] },
      data: { preferredUid: null },
    });
  });
}
