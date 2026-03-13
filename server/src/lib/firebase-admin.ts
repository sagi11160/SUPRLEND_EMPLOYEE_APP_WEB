import * as dotenv from 'dotenv';
import * as path from 'path';
import { initializeApp, getApps, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

// Load environment variables FIRST
dotenv.config();

const projectId = process.env.FIREBASE_PROJECT_ID || 'suprlendemployeeappweb';
const storageBucket = process.env.FIREBASE_STORAGE_BUCKET || 'suprlendemployeeappweb-server-data';

// Initialize Firebase Admin if not already initialized
if (!getApps().length) {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

  if (emulatorHost) {
    console.log(`🔥 Using Firebase Emulator at ${emulatorHost}`);
    initializeApp({ projectId, storageBucket });
  } else if (credPath) {
    // Resolve relative path from server/ directory
    const resolvedPath = path.isAbsolute(credPath)
      ? credPath
      : path.resolve(process.cwd(), credPath);
    console.log(`🔑 Loading service account from ${resolvedPath}`);
    try {
      const serviceAccount = require(resolvedPath);
      initializeApp({
        projectId,
        credential: cert(serviceAccount),
        storageBucket
      });
      console.log('✅ Firebase Admin initialized with service account');
    } catch (e) {
      console.error('Error loading service account:', (e as Error).message);
      initializeApp({ projectId, storageBucket });
    }
  } else {
    try {
      initializeApp({
        projectId,
        credential: applicationDefault(),
        storageBucket
      });
      console.log('🔐 Using application default credentials');
    } catch (e) {
      console.log('⚠️ No credentials found, using project ID only');
      initializeApp({ projectId, storageBucket });
    }
  }
}

export const db = getFirestore();
export const storage = getStorage();
