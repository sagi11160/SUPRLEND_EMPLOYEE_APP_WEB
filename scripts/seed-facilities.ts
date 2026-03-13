import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FACILITIES_SEED } from "../src/data/facilities-seed";

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail =
  process.env.FIREBASE_ADMIN_CLIENT_EMAIL ?? process.env.FIREBASE_ADMIN_CLIENT_ID;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId || !clientEmail || !privateKey) {
  throw new Error("Missing Firebase Admin env vars.");
}

if (getApps().length === 0) {
  initializeApp({
    credential: cert({ projectId, clientEmail, privateKey })
  });
}

const db = getFirestore();

async function main() {
  const batch = db.batch();
  for (const facility of FACILITIES_SEED) {
    const ref = db.collection("facilities").doc(facility.id);
    batch.set(ref, facility, { merge: true });
  }
  await batch.commit();
  console.log(`Seeded facilities: ${FACILITIES_SEED.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

