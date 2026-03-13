"use client";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "firebase/firestore";
import { firestore } from "@/lib/firebase-client";
import type { Assignment, Facility, Operator, SettingsPayload } from "@/types/domain";
import { validateAssignmentRule } from "@/domain/assignment/rules";
import { DEFAULT_SETTINGS } from "@/domain/settings/default-settings";

interface MoveAssignmentInput {
  shiftId: string;
  operatorId: string;
  toFacilityId: string | null;
  reason: string | null;
}

export async function moveAssignmentWithValidation(input: MoveAssignmentInput): Promise<void> {
  const settings = DEFAULT_SETTINGS as SettingsPayload;
  const operatorDoc = await getDoc(doc(firestore, "operators", input.operatorId));
  if (!operatorDoc.exists()) throw new Error("Operator not found.");
  const operator = { id: operatorDoc.id, ...(operatorDoc.data() as Omit<Operator, "id">) } as Operator;

  const existingAssignmentsSnap = await getDocs(
    query(
      collection(firestore, "assignments"),
      where("shiftId", "==", input.shiftId),
      where("status", "in", ["ASSIGNED", "STANDBY"])
    )
  );

  const existingAssignments = existingAssignmentsSnap.docs.map(
    (d) => ({ id: d.id, ...(d.data() as Omit<Assignment, "id">) }) as Assignment
  );
  const targetAssignment = existingAssignments.find((a) => a.operatorId === input.operatorId);
  if (!targetAssignment) throw new Error("Assignment record not found for operator.");

  if (input.toFacilityId === null) {
    await runTransaction(firestore, async (tx) => {
      tx.set(
        doc(firestore, "assignments", targetAssignment.id),
        {
          facilityId: null,
          status: "STANDBY",
          overrideReason: input.reason ?? "manual_move_to_standby",
          updatedAt: new Date().toISOString(),
          _updatedServerAt: serverTimestamp()
        },
        { merge: true }
      );
    });
    return;
  }

  const facilityDoc = await getDoc(doc(firestore, "facilities", input.toFacilityId));
  if (!facilityDoc.exists()) throw new Error("Facility not found.");
  const facility = { id: facilityDoc.id, ...(facilityDoc.data() as Omit<Facility, "id">) } as Facility;

  const assignmentsToFacility = existingAssignments.filter(
    (a) => a.facilityId === input.toFacilityId && a.status === "ASSIGNED"
  );
  const assignmentOperatorIds = new Set(existingAssignments.map((a) => a.operatorId));

  let certifiedCount = 0;
  let nonCertifiedCount = 0;
  for (const a of assignmentsToFacility) {
    if (a.operatorId === input.operatorId) continue;
    const opDoc = await getDoc(doc(firestore, "operators", a.operatorId));
    if (!opDoc.exists()) continue;
    const op = opDoc.data() as Operator;
    if (op.certLevel >= 1) certifiedCount += 1;
    else nonCertifiedCount += 1;
  }

  const validation = validateAssignmentRule({
    operator,
    facility,
    occupancy: {
      facilityId: facility.id,
      assignedOperatorIds: assignmentsToFacility.map((a) => a.operatorId),
      certifiedCount,
      nonCertifiedCount,
      capacity: facility.defaultCapacity,
      active: facility.active
    },
    policy: settings.assignmentPolicy,
    minCertifiedRequired: settings.facilityRules.minCertifiedPerFacility,
    maxNonCertified: settings.facilityRules.maxNonCertifiedPerFacility,
    existingAssignmentOperatorIds: new Set(
      [...assignmentOperatorIds].filter((id) => id !== input.operatorId)
    )
  });

  if (!validation.valid) {
    throw new Error(validation.message);
  }

  await runTransaction(firestore, async (tx) => {
    tx.set(
      doc(firestore, "assignments", targetAssignment.id),
      {
        facilityId: input.toFacilityId,
        status: "ASSIGNED",
        overrideReason: input.reason,
        updatedAt: new Date().toISOString(),
        _updatedServerAt: serverTimestamp()
      },
      { merge: true }
    );
  });
}

