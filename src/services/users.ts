import type { Prisma } from '../../generated/prisma/client';
import type { FirebaseUserRecord } from './firebaseAuth';

type UserWriteClient = Pick<Prisma.TransactionClient, 'user'>;

export async function upsertFirebaseUser(
  db: UserWriteClient,
  user: FirebaseUserRecord
): Promise<void> {
  await db.user.upsert({
    where: { uid: user.uid },
    create: {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      photoURL: user.photoURL,
      emailVerified: user.emailVerified,
    },
    update: {
      email: user.email,
      displayName: user.displayName,
      photoURL: user.photoURL,
      emailVerified: user.emailVerified,
    },
  });
}
