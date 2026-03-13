import { randomUUID } from "crypto";
import { adminDb } from "@/lib/firebase-admin";
import { runAssignmentEngine } from "@/domain/assignment/engine";
import { resolveSettings } from "@/domain/settings/resolve-settings";
import { settingsRepo } from "./repositories";
import type { ShiftFacilityRuntime } from "@/domain/assignment/engine";
import type { SettingsPatch } from "@/domain/settings/resolve-settings";
import type { Assignment, Operator } from "@/types/domain";

interface RunAssignmentInput {
  shiftId: string;
  actorUid: string;
}

export async function runAssignmentForShift(input: RunAssignmentInput): Promise<{
  assignmentCount: number;
  standbyCount: number;
  violations: string[];
}> {
  const [operatorsSnap, shiftFacilitiesSnap, operatorShiftsSnap, facilitiesSnap] = await Promise.all([
    adminDb.collection("operators").where("active", "==", true).get(),
    adminDb.collection("shiftFacilities").where("shiftId", "==", input.shiftId).get(),
    adminDb
      .collection("operatorShifts")
      .where("shiftId", "==", input.shiftId)
      .where("state", "==", "FINAL_YES")
      .get(),
    adminDb.collection("facilities").get()
  ]);

  const operatorIds = new Set(operatorShiftsSnap.docs.map((d) => String(d.data().operatorId)));
  const operators = operatorsSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Operator, "id">) }))
    .filter((o) => operatorIds.has(o.id));

  const shiftFacilities: ShiftFacilityRuntime[] = shiftFacilitiesSnap.docs.map((d) => {
    const row = d.data();
    return {
      facilityId: String(row.facilityId),
      active: Boolean(row.active),
      capacity: Number(row.capacityOverride ?? row.capacity ?? 5),
      minCertified: Number(row.minCertifiedOverride ?? row.minCertified ?? 1),
      maxNonCertified:
        row.maxNonCertifiedOverride === null || row.maxNonCertifiedOverride === undefined
          ? null
          : Number(row.maxNonCertifiedOverride)
    };
  });

  const facilities = facilitiesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const globalDoc = await settingsRepo.getGlobal();
  const shiftDoc = await settingsRepo.getPerShift(input.shiftId);
  const resolved = resolveSettings({
    global: (globalDoc?.payload ?? null) as SettingsPatch | null,
    perShift: (shiftDoc?.payload ?? null) as SettingsPatch | null,
    perFacilityPerShift: null
  });

  const engineResult = runAssignmentEngine({
    operators,
    facilities,
    shiftFacilities,
    settings: resolved.effective
  });

  const assignments: Assignment[] = engineResult.assignments.map((item, index) => ({
    id: randomUUID(),
    shiftId: input.shiftId,
    operatorId: item.operatorId,
    facilityId: item.facilityId,
    slotIndex: item.facilityId ? index : null,
    status: item.status,
    byEngine: true,
    overrideReason: item.bypassReason,
    isAchmash: false,
    createdBy: input.actorUid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }));

  await adminDb.runTransaction(async (tx) => {
    // Remove old assignments atomically and rewrite.
    const oldAssignmentsSnap = await tx.get(
      adminDb.collection("assignments").where("shiftId", "==", input.shiftId)
    );
    oldAssignmentsSnap.docs.forEach((doc) => tx.delete(doc.ref));
    assignments.forEach((a) => {
      tx.set(adminDb.collection("assignments").doc(a.id), a);
    });
  });

  const assignmentByOperator = new Map(assignments.map((a) => [a.operatorId, a]));
  const updateBatch = adminDb.batch();
  for (const doc of operatorShiftsSnap.docs) {
    const assignment = assignmentByOperator.get(String(doc.data().operatorId));
    if (!assignment) continue;
    updateBatch.set(
      doc.ref,
      {
        state: assignment.status === "ASSIGNED" ? "ASSIGNED" : "STANDBY",
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
  }
  await updateBatch.commit();

  return {
    assignmentCount: assignments.filter((a) => a.status === "ASSIGNED").length,
    standbyCount: assignments.filter((a) => a.status === "STANDBY").length,
    violations: engineResult.violations
  };
}
