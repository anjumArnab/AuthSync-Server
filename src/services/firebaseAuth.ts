import admin from 'firebase-admin';
import type { DecodedIdToken, UserRecord } from 'firebase-admin/auth';

export interface FirebaseUserRecord {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  tokensValidAfterTime: string | null;
}

function toFirebaseUser(record: UserRecord): FirebaseUserRecord {
  return {
    uid: record.uid,
    email: record.email ?? null,
    displayName: record.displayName ?? null,
    photoURL: record.photoURL ?? null,
    emailVerified: record.emailVerified,
    tokensValidAfterTime: record.tokensValidAfterTime ?? null,
  };
}

export const firebaseAuth = {
  verifyIdToken(idToken: string, checkRevoked = true): Promise<DecodedIdToken> {
    return admin.auth().verifyIdToken(idToken, checkRevoked);
  },

  async getUser(uid: string): Promise<FirebaseUserRecord> {
    return toFirebaseUser(await admin.auth().getUser(uid));
  },

  createCustomToken(uid: string): Promise<string> {
    return admin.auth().createCustomToken(uid);
  },

  async revokeRefreshTokens(uid: string): Promise<void> {
    await admin.auth().revokeRefreshTokens(uid);
  },
};

export type FirebaseAuth = typeof firebaseAuth;
