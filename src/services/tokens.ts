import type { PrismaClient } from '../../generated/prisma/client';
import { prisma } from '../db/prisma';
import { forbidden } from '../lib/httpError';
import { firebaseAuth, type FirebaseAuth } from './firebaseAuth';

export interface TokenDeps {
  db: PrismaClient;
  auth: FirebaseAuth;
}

const defaultDeps: TokenDeps = { db: prisma, auth: firebaseAuth };

export async function generateCustomToken(
  ownerUid: string,
  targetUid: string,
  deps: TokenDeps = defaultDeps
): Promise<{ customToken: string; expiresIn: '1h' }> {
  const isSelf = ownerUid === targetUid;

  if (!isSelf) {
    const link = await deps.db.linkedAccount.findUnique({
      where: { ownerUid_linkedUid: { ownerUid, linkedUid: targetUid } },
      select: { id: true, createdAt: true },
    });
    if (!link) {
      throw forbidden('You do not have permission to request a custom token for this UID');
    }

    const target = await deps.auth.getUser(targetUid);
    const tokensValidAfter = target.tokensValidAfterTime
      ? new Date(target.tokensValidAfterTime)
      : null;

    if (
      tokensValidAfter &&
      !Number.isNaN(tokensValidAfter.getTime()) &&
      link.createdAt.getTime() < tokensValidAfter.getTime()
    ) {
      await deps.db.$transaction(async (tx) => {
        await tx.linkedAccount.deleteMany({
          where: {
            OR: [
              { ownerUid, linkedUid: targetUid },
              { ownerUid: targetUid, linkedUid: ownerUid },
            ],
          },
        });
        await tx.user.updateMany({
          where: {
            uid: { in: [ownerUid, targetUid] },
            preferredUid: { in: [ownerUid, targetUid] },
          },
          data: { preferredUid: null },
        });
      });

      throw forbidden('Account credentials changed. Please link the account again');
    }
  }

  const customToken = await deps.auth.createCustomToken(targetUid);
  const now = new Date();

  if (isSelf) {
    await deps.db.user.upsert({
      where: { uid: ownerUid },
      create: { uid: ownerUid, lastActiveAt: now },
      update: { lastActiveAt: now },
    });
  } else {
    await deps.db.linkedAccount.updateMany({
      where: { ownerUid, linkedUid: targetUid },
      data: { lastUsedAt: now },
    });
  }

  return { customToken, expiresIn: '1h' };
}
