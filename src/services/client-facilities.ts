"use client";

import {
  setDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
  deleteDoc
} from "firebase/firestore";
import { firestore } from "@/lib/firebase-client";
import {
  createFacilityInputSchema,
  updateFacilityPatchSchema,
  parseWithSchema
} from "@/domain/validation";

export async function createFacility(input: {
  name: string;
  active: boolean;
  defaultCapacity: number;
  defaultMinCertified: number;
  defaultMaxNonCertified: number | null;
  isAchmashFacility?: boolean;
}): Promise<void> {
  const parsed = parseWithSchema(createFacilityInputSchema, input);
  const now = new Date().toISOString();
  const ref = doc(collection(firestore, "facilities"));
  await setDoc(ref, {
    id: ref.id,
    name: parsed.name.trim(),
    active: parsed.active,
    defaultCapacity: parsed.defaultCapacity,
    defaultMinCertified: parsed.defaultMinCertified,
    defaultMaxNonCertified: parsed.defaultMaxNonCertified,
    isAchmashFacility: Boolean(parsed.isAchmashFacility),
    createdAt: now,
    updatedAt: now,
    _createdServerAt: serverTimestamp(),
    _updatedServerAt: serverTimestamp()
  });
}

export async function updateFacility(
  facilityId: string,
  patch: Partial<{
    name: string;
    active: boolean;
    defaultCapacity: number;
    defaultMinCertified: number;
    defaultMaxNonCertified: number | null;
    isAchmashFacility: boolean;
  }>
): Promise<void> {
  const parsedPatch = parseWithSchema(updateFacilityPatchSchema, patch);
  await updateDoc(doc(firestore, "facilities", facilityId), {
    ...parsedPatch,
    updatedAt: new Date().toISOString(),
    _updatedServerAt: serverTimestamp()
  });
}

export async function deleteFacility(facilityId: string): Promise<void> {
  await deleteDoc(doc(firestore, "facilities", facilityId));
}
