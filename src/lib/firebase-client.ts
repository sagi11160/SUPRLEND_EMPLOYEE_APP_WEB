import { getApps, initializeApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
};

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const firebaseClientApp = app;
export const firebaseAuth = getAuth(app);
// Both `firestore` and `db` refer to the same Firestore instance.
// `firestore` is used by useRealtimeCollection; `db` is used by DashboardApp and other components.
// Keep both exports — removing either would break existing imports.
export const firestore = getFirestore(app);
export const db = firestore;
export const storage = getStorage(app);

let analyticsInstance: Analytics | null = null;

export async function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (analyticsInstance) return analyticsInstance;
  if (typeof window === "undefined") return null;
  if (!firebaseConfig.measurementId) return null;
  const supported = await isSupported().catch(() => false);
  if (!supported) return null;
  analyticsInstance = (() => {
    try {
      return getAnalytics(app);
    } catch {
      return null;
    }
  })();
  return analyticsInstance;
}
