"use client";

import {
  addDoc,
  collection,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "firebase/firestore";
import { firestore } from "@/lib/firebase-client";
import type { SettingsPayload, SettingsScope } from "@/types/domain";
import { parseWithSchema, upsertSettingsInputSchema } from "@/domain/validation";

interface SaveSettingsInput {
  scope: SettingsScope;
  shiftId: string | null;
  facilityId: string | null;
  payload: SettingsPayload;
  actorUid: string;
}

export async function upsertSettings(input: SaveSettingsInput): Promise<void> {
  const parsed = parseWithSchema(upsertSettingsInputSchema, input);
  const q = query(
    collection(firestore, "settings"),
    where("scope", "==", parsed.scope),
    where("shiftId", "==", parsed.shiftId),
    where("facilityId", "==", parsed.facilityId),
    where("active", "==", true)
  );
  const existing = await getDocs(q);
  if (!existing.empty) {
    await updateDoc(existing.docs[0].ref, {
      payload: parsed.payload,
      updatedAt: new Date().toISOString(),
      _updatedServerAt: serverTimestamp()
    });
    return;
  }

  await addDoc(collection(firestore, "settings"), {
    scope: parsed.scope,
    shiftId: parsed.shiftId,
    facilityId: parsed.facilityId,
    payload: parsed.payload,
    active: true,
    createdBy: parsed.actorUid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    _createdServerAt: serverTimestamp(),
    _updatedServerAt: serverTimestamp()
  });
}
