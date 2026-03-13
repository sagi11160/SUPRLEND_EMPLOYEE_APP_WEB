"use client";

import { setDoc, collection, doc, serverTimestamp, updateDoc, deleteDoc, writeBatch, getDocs } from "firebase/firestore";
import { firestore } from "@/lib/firebase-client";
import type { CertLevel } from "@/types/domain";
import { normalizeIsraeliPhoneToE164 } from "./phone";
import { certLevelSchema, createOperatorInputSchema, parseWithSchema } from "@/domain/validation";

export interface CreateOperatorInput {
  fullName: string;
  phoneRaw: string;
  city: string;
}

export async function createOperator(input: CreateOperatorInput): Promise<void> {
  const parsed = parseWithSchema(createOperatorInputSchema, input);
  const now = new Date().toISOString();
  const phoneE164 = normalizeIsraeliPhoneToE164(parsed.phoneRaw);
  const payload = {
    fullName: parsed.fullName.trim(),
    phoneRaw: parsed.phoneRaw.trim(),
    phoneE164,
    city: parsed.city.trim(),
    active: true,
    certLevel: 0,
    skills: [],
    reliabilityScore: 50,
    createdAt: now,
    updatedAt: now,
    _createdServerAt: serverTimestamp(),
    _updatedServerAt: serverTimestamp()
  };
  const ref = doc(collection(firestore, "operators"));
  await setDoc(ref, { ...payload, id: ref.id });
}

export async function updateOperatorCertLevel(operatorId: string, certLevel: CertLevel): Promise<void> {
  parseWithSchema(certLevelSchema, certLevel);
  await updateDoc(doc(firestore, "operators", operatorId), {
    certLevel,
    updatedAt: new Date().toISOString(),
    _updatedServerAt: serverTimestamp()
  });
}

export async function setOperatorActive(operatorId: string, active: boolean): Promise<void> {
  await updateDoc(doc(firestore, "operators", operatorId), {
    active,
    updatedAt: new Date().toISOString(),
    _updatedServerAt: serverTimestamp()
  });
}

export interface UpdateOperatorInput {
  fullName?: string;
  phoneRaw?: string;
  city?: string;
  reliabilityScore?: number;
  canBeAchmash?: boolean;
  certifiedFacilityIds?: string[];
}

export async function updateOperator(operatorId: string, input: UpdateOperatorInput): Promise<void> {
  const updates: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
    _updatedServerAt: serverTimestamp()
  };
  if (input.fullName !== undefined) updates.fullName = input.fullName.trim();
  if (input.city !== undefined) updates.city = input.city.trim();
  if (input.reliabilityScore !== undefined) updates.reliabilityScore = input.reliabilityScore;
  if (input.canBeAchmash !== undefined) updates.canBeAchmash = input.canBeAchmash;
  if (input.certifiedFacilityIds !== undefined) updates.certifiedFacilityIds = input.certifiedFacilityIds;
  if (input.phoneRaw !== undefined) {
    updates.phoneRaw = input.phoneRaw.trim();
    updates.phoneE164 = normalizeIsraeliPhoneToE164(input.phoneRaw.trim());
  }
  await updateDoc(doc(firestore, "operators", operatorId), updates);
}

export async function deleteOperator(operatorId: string): Promise<void> {
  await deleteDoc(doc(firestore, "operators", operatorId));
}

/**
 * Bulk set active status for multiple operators
 */
export async function bulkSetOperatorsActive(operatorIds: string[], active: boolean): Promise<void> {
  const BATCH_SIZE = 450;
  const now = new Date().toISOString();

  for (let i = 0; i < operatorIds.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestore);
    const chunk = operatorIds.slice(i, i + BATCH_SIZE);
    for (const id of chunk) {
      const ref = doc(firestore, "operators", id);
      batch.update(ref, {
        active,
        updatedAt: now,
        _updatedServerAt: serverTimestamp()
      });
    }
    await batch.commit();
  }
}

/**
 * Bulk delete multiple operators
 */
export async function bulkDeleteOperators(operatorIds: string[]): Promise<void> {
  const BATCH_SIZE = 450;

  for (let i = 0; i < operatorIds.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestore);
    const chunk = operatorIds.slice(i, i + BATCH_SIZE);
    for (const id of chunk) {
      const ref = doc(firestore, "operators", id);
      batch.delete(ref);
    }
    await batch.commit();
  }
}

/**
 * Set all operators active status
 */
export async function setAllOperatorsActive(active: boolean): Promise<{ count: number }> {
  const BATCH_SIZE = 450;
  const now = new Date().toISOString();

  const snapshot = await getDocs(collection(firestore, "operators"));
  const docs = snapshot.docs;

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestore);
    const chunk = docs.slice(i, i + BATCH_SIZE);
    for (const docSnap of chunk) {
      batch.update(docSnap.ref, {
        active,
        updatedAt: now,
        _updatedServerAt: serverTimestamp()
      });
    }
    await batch.commit();
  }

  return { count: docs.length };
}

/**
 * Delete all operators
 */
export async function deleteAllOperators(): Promise<{ count: number }> {
  const BATCH_SIZE = 450;

  const snapshot = await getDocs(collection(firestore, "operators"));
  const docs = snapshot.docs;

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = writeBatch(firestore);
    const chunk = docs.slice(i, i + BATCH_SIZE);
    for (const docSnap of chunk) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
  }

  return { count: docs.length };
}
