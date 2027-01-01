import fs from 'node:fs';
import path from 'node:path';
import admin from 'firebase-admin';

function loadServiceAccount(): admin.ServiceAccount {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY) as admin.ServiceAccount;
  }

  const keyPath = path.resolve(process.cwd(), 'serviceAccountKey.json');
  return JSON.parse(fs.readFileSync(keyPath, 'utf8')) as admin.ServiceAccount;
}

/**
 * Initializes the Firebase Admin SDK from FIREBASE_SERVICE_ACCOUNT_KEY (JSON
 * string) or, as a fallback, a local serviceAccountKey.json file.
 * Throws if credentials are missing or invalid.
 */
export function initFirebase(): void {
  const serviceAccount = loadServiceAccount();

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });

  console.log('Firebase Admin SDK initialized successfully');
}
