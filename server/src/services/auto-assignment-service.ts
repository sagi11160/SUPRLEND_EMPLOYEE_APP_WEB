import { db } from '../lib/firebase-admin';
import {
  runAssignmentEngine,
  validateAssignmentRule,
  type OperatorInput,
  type FacilityInput,
  type ShiftFacilityRuntime,
  type AssignmentPolicyInput,
  type FacilityOccupancy
} from '../domain/assignment-core';
import { validateAndTransition, type OperatorShiftState } from '../domain/operator-shift-machine';

/**
 * Server-side assignment service.
 * Uses the shared assignment engine core (server/src/domain/assignment-core.ts)
 * which mirrors the client-side engine in src/domain/assignment/engine.ts.
 * 
 * This service handles: Firestore I/O, operatorShift state updates, shift status.
 * The pure algorithm lives in assignment-core.ts.
 */

/**
 * Run auto-assignment for a shift:
 * 1. Get operators who said YES
 * 2. Two-pass algorithm (certified anchors first, then non-certified)
 * 3. Create assignment docs in Firestore
 * 4. Update operatorShift states
 * 5. Send assignment WhatsApp notifications
 */
export async function runAutoAssignment(shiftId: string): Promise<{
  assigned: number;
  standby: number;
  violations: string[];
  notified: number;
}> {
  console.log(`🤖 Running auto-assignment for shift ${shiftId}`);

  // 1. Fetch data
  const [shiftDoc, operatorsSnap, sfSnap, osSnap, facilitiesSnap] = await Promise.all([
    db.collection('shifts').doc(shiftId).get(),
    db.collection('operators').where('active', '==', true).get(),
    db.collection('shiftFacilities').where('shiftId', '==', shiftId).where('active', '==', true).get(),
    db.collection('operatorShifts').where('shiftId', '==', shiftId).get(),
    db.collection('facilities').where('active', '==', true).get()
  ]);

  if (!shiftDoc.exists) throw new Error(`Shift ${shiftId} not found`);
  const shiftData = shiftDoc.data()!;

  // 2. Find operators who said YES (AVAILABILITY_YES state)
  const yesOperatorIds = new Set<string>();
  for (const doc of osSnap.docs) {
    const state = doc.data().state;
    if (state === 'AVAILABILITY_YES' || state === 'FINAL_YES') {
      yesOperatorIds.add(doc.data().operatorId);
    }
  }

  if (yesOperatorIds.size === 0) {
    console.log(`⚠️ No operators said YES for shift ${shiftId}`);
    return { assigned: 0, standby: 0, violations: ['אין עובדים שאישרו זמינות'], notified: 0 };
  }

  // Build operator list for the shared engine
  const operators: OperatorInput[] = operatorsSnap.docs
    .map(d => {
      const data = d.data();
      return {
        id: d.id,
        fullName: data.fullName || d.id,
        active: Boolean(data.active),
        certLevel: Number(data.certLevel || 0),
        reliabilityScore: Number(data.reliabilityScore ?? 50),
        canBeAchmash: Boolean(data.canBeAchmash),
        certifiedFacilityIds: data.certifiedFacilityIds || [],
        createdAt: data.createdAt || ''
      };
    })
    .filter(o => yesOperatorIds.has(o.id));

  // Build facility data for the shared engine
  // Also build a map of defaults so shiftFacilities can fall back to them when overrides are null.
  const facilityDefaultsById = new Map<string, { capacity: number; minCertified: number }>();

  const facilities: FacilityInput[] = facilitiesSnap.docs.map(d => {
    const data = d.data();
    const capacity = Number(data.defaultCapacity || 5);
    const minCertified = Number(data.defaultMinCertified || 1);
    facilityDefaultsById.set(d.id, { capacity, minCertified });
    return {
      id: d.id,
      name: data.name || d.id,
      active: Boolean(data.active),
      capacity,
      isAchmashFacility: Boolean(data.isAchmashFacility),
    };
  });

  const shiftFacilities: ShiftFacilityRuntime[] = sfSnap.docs.map(d => {
    const row = d.data();
    const facilityId = String(row.facilityId);
    const defaults = facilityDefaultsById.get(facilityId) ?? { capacity: 5, minCertified: 1 };
    return {
      facilityId,
      active: Boolean(row.active),
      capacity: row.capacityOverride != null ? Number(row.capacityOverride) : defaults.capacity,
      minCertified: row.minCertifiedOverride != null ? Number(row.minCertifiedOverride) : defaults.minCertified,
      maxNonCertified: row.maxNonCertifiedOverride != null ? Number(row.maxNonCertifiedOverride) : null
    };
  }).filter(f => f.active);

  // 3. Fetch settings for assignment policy
  const settingsSnap = await db.collection('settings').doc('global').get();
  const settingsData = settingsSnap.exists ? settingsSnap.data() : {};
  const policy: AssignmentPolicyInput = {
    policyMode: settingsData?.assignmentPolicy?.policyMode || 'STRICT',
    priorityStrategy: settingsData?.assignmentPolicy?.priorityStrategy || 'RELIABILITY_SCORE',
    insufficientCertifiedPolicy: settingsData?.assignmentPolicy?.insufficientCertifiedPolicy,
    dynamicFacilityOpening: settingsData?.assignmentPolicy?.dynamicFacilityOpening
  };

  // 4. Run the shared assignment engine (same algorithm as client)
  const result = runAssignmentEngine({ operators, facilities, shiftFacilities, policy });
  const { assignments, violations } = result;

  // Build lookup for canBeAchmash flag
  const operatorById = new Map(operators.map(o => [o.id, o]));

  // 5. Write assignments to Firestore
  const now = new Date().toISOString();

  // Delete old assignments and write new ones in a single atomic batch
  const oldAssignments = await db.collection('assignments').where('shiftId', '==', shiftId).get();

  const BATCH_LIMIT = 450; // Leave margin below Firestore's 500 limit
  let batch = db.batch();
  let opCount = 0;

  // Add deletes
  for (const d of oldAssignments.docs) {
    batch.delete(d.ref);
    opCount++;
    if (opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = db.batch();
      opCount = 0;
    }
  }

  // Add creates
  for (let idx = 0; idx < assignments.length; idx++) {
    const a = assignments[idx];
    const ref = db.collection('assignments').doc();
    const op = operatorById.get(a.operatorId);
    batch.set(ref, {
      shiftId,
      operatorId: a.operatorId,
      facilityId: a.facilityId,
      slotIndex: a.facilityId ? idx : null,
      status: a.status,
      byEngine: true,
      bypassedRule: a.bypassedRule || false,
      bypassReason: a.bypassReason || null,
      overrideReason: null,
      isAchmash: Boolean(op?.canBeAchmash),
      createdBy: 'auto-scheduler',
      createdAt: now,
      updatedAt: now
    });
    opCount++;
    if (opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = db.batch();
      opCount = 0;
    }
  }

  // Commit remaining
  if (opCount > 0) {
    await batch.commit();
  }

  // 5. Update operatorShift states to ASSIGNED/STANDBY (with state machine validation)
  const assignmentByOp = new Map(assignments.map(a => [a.operatorId, a]));
  for (let i = 0; i < osSnap.docs.length; i += BATCH_LIMIT) {
    const chunk = osSnap.docs.slice(i, i + BATCH_LIMIT);
    const batch = db.batch();
    for (const doc of chunk) {
      const data = doc.data();
      const opId = data.operatorId;
      const assignment = assignmentByOp.get(opId);
      if (!assignment) continue;

      const currentState = (data.state || 'FINAL_YES') as OperatorShiftState;
      const targetState = (assignment.status === 'ASSIGNED' ? 'ASSIGNED' : 'STANDBY') as OperatorShiftState;
      const transition = validateAndTransition(currentState, targetState);

      if (transition.ok) {
        batch.update(doc.ref, {
          state: transition.nextState,
          updatedAt: now
        });
      } else {
        console.warn(`⚠️ Skipping invalid state transition for operator ${opId}: ${transition.reason}`);
      }
    }
    await batch.commit();
  }

  // 6. Update shift status to PENDING_APPROVAL (manager must approve before notifications)
  const assignedCount = assignments.filter(a => a.status === 'ASSIGNED').length;
  const standbyCount = assignments.filter(a => a.status === 'STANDBY').length;

  await db.collection('shifts').doc(shiftId).update({
    status: 'PENDING_APPROVAL',
    assignmentRanAt: now,
    assignedCount,
    standbyCount,
    approvedBy: null,
    approvedAt: null,
    updatedAt: now
  });

  // NOTE: Notifications are NOT sent here anymore.
  // Manager must approve the shift via POST /api/shifts/:shiftId/approve
  // which will then send notifications WITHOUT facility name.

  console.log(`✅ Auto-assignment complete: ${assignedCount} assigned, ${standbyCount} standby — awaiting manager approval`);

  return {
    assigned: assignedCount,
    standby: standbyCount,
    violations,
    notified: 0
  };
}


/**
 * Auto-assign a SINGLE operator to a shift immediately after they confirm availability.
 * Uses the same rules as the full engine but for one operator at a time.
 *
 * Logic:
 *  1. If certLevel >= 1 (certified):  place at a certified facility with capacity
 *  2. If certLevel === 0 (non-cert):  place only where an anchor (certified) already exists
 *  3. canBeAchmash operators are certified for ALL facilities
 *  4. If no slot → STANDBY
 */
export async function autoAssignSingleOperator(
  shiftId: string,
  operatorId: string,
  collectionPrefix = ''
): Promise<{ status: 'ASSIGNED' | 'STANDBY'; facilityId: string | null }> {
  const pfx = collectionPrefix; // '' or 'test_'
  console.log(`🤖 Auto-assigning operator ${operatorId} for shift ${shiftId}`);

  // 1. Fetch operator
  const opDoc = await db.collection('operators').doc(operatorId).get();
  if (!opDoc.exists) {
    console.warn(`⚠️ Operator ${operatorId} not found — assigning STANDBY`);
    return { status: 'STANDBY', facilityId: null };
  }
  const opData = opDoc.data()!;
  // Achmash operators (shift supervisors) are treated as certified for assignment
  // purposes — they can serve as anchors and don't need an existing anchor.
  const rawCertLevel = Number(opData.certLevel || 0);
  const isAchmash = Boolean(opData.canBeAchmash);
  const effectiveCertLevel = isAchmash ? Math.max(rawCertLevel, 1) : rawCertLevel;

  const operator: OperatorInput = {
    id: opDoc.id,
    fullName: opData.fullName || opDoc.id,
    active: Boolean(opData.active),
    certLevel: effectiveCertLevel,
    reliabilityScore: Number(opData.reliabilityScore ?? 50),
    canBeAchmash: isAchmash,
    certifiedFacilityIds: opData.certifiedFacilityIds || [],
    createdAt: opData.createdAt || '',
  };

  // 2. Fetch active shiftFacilities + facility defaults
  const [sfSnap, facilitiesSnap, existingAssignmentsSnap] = await Promise.all([
    db.collection(`${pfx}shiftFacilities`).where('shiftId', '==', shiftId).where('active', '==', true).get(),
    db.collection('facilities').where('active', '==', true).get(),
    db.collection(`${pfx}assignments`).where('shiftId', '==', shiftId).get(),
  ]);

  const facilityDefaultsById = new Map<string, { capacity: number; minCertified: number }>();
  const facilityById = new Map<string, FacilityInput>();
  for (const d of facilitiesSnap.docs) {
    const data = d.data();
    const capacity = Number(data.defaultCapacity || 5);
    const minCertified = Number(data.defaultMinCertified || 1);
    facilityDefaultsById.set(d.id, { capacity, minCertified });
    facilityById.set(d.id, { id: d.id, name: data.name || d.id, active: Boolean(data.active), capacity, isAchmashFacility: Boolean(data.isAchmashFacility) });
  }

  const shiftFacilities: ShiftFacilityRuntime[] = sfSnap.docs.map(d => {
    const row = d.data();
    const facilityId = String(row.facilityId);
    const defaults = facilityDefaultsById.get(facilityId) ?? { capacity: 5, minCertified: 1 };
    return {
      facilityId,
      active: Boolean(row.active),
      capacity: row.capacityOverride != null ? Number(row.capacityOverride) : defaults.capacity,
      minCertified: row.minCertifiedOverride != null ? Number(row.minCertifiedOverride) : defaults.minCertified,
      maxNonCertified: row.maxNonCertifiedOverride != null ? Number(row.maxNonCertifiedOverride) : null,
    };
  }).filter(f => f.active);

  // 3. Build current occupancy from existing assignments
  const occupancyMap = new Map<string, FacilityOccupancy>();
  for (const sf of shiftFacilities) {
    occupancyMap.set(sf.facilityId, {
      facilityId: sf.facilityId,
      assignedOperatorIds: [],
      certifiedCount: 0,
      nonCertifiedCount: 0,
      capacity: sf.capacity,
      active: sf.active,
    });
  }

  const existingAssignedIds = new Set<string>();
  for (const d of existingAssignmentsSnap.docs) {
    const a = d.data();
    if (a.status === 'CANCELED') continue;
    existingAssignedIds.add(a.operatorId);
    const occ = occupancyMap.get(a.facilityId);
    if (occ) {
      occ.assignedOperatorIds.push(a.operatorId);
      // We need to know if this already-assigned operator is certified
      // Look up from operators collection (we already have facilitiesSnap but need operators)
    }
  }

  // Check if this operator is already assigned to this shift
  if (existingAssignedIds.has(operatorId)) {
    console.log(`ℹ️ Operator ${operatorId} already assigned to shift ${shiftId}`);
    return { status: 'ASSIGNED', facilityId: null };
  }

  // Rebuild certified counts from existing assignments
  // Fetch all already-assigned operator cert levels + canBeAchmash
  const assignedOpIds = Array.from(existingAssignedIds);
  const certLevelMap = new Map<string, number>();
  for (let i = 0; i < assignedOpIds.length; i += 30) {
    const chunk = assignedOpIds.slice(i, i + 30);
    if (chunk.length === 0) continue;
    const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
    for (const doc of opsSnap.docs) {
      const d = doc.data();
      const cl = Number(d.certLevel || 0);
      // Achmash operators count as certified (anchor)
      const effective = Boolean(d.canBeAchmash) ? Math.max(cl, 1) : cl;
      certLevelMap.set(doc.id, effective);
    }
  }

  // Update occupancy with cert-level counts
  for (const d of existingAssignmentsSnap.docs) {
    const a = d.data();
    if (a.status === 'CANCELED') continue;
    const occ = occupancyMap.get(a.facilityId);
    if (!occ) continue;
    const cl = certLevelMap.get(a.operatorId) ?? 0;
    if (cl >= 1) occ.certifiedCount++;
    else occ.nonCertifiedCount++;
  }

  // 4. Find best facility for this operator
  // Helper: is operator certified for a specific facility
  function isCertForFacility(facilityId: string): boolean {
    const fac = facilityById.get(facilityId);
    // Achmash operators can ONLY go to achmash facilities
    if (operator.canBeAchmash) {
      return Boolean(fac?.isAchmashFacility);
    }
    // Non-achmash operators cannot go to achmash facilities
    if (fac?.isAchmashFacility) return false;
    const ids = operator.certifiedFacilityIds;
    if (!ids || ids.length === 0) return true; // no restriction
    return ids.includes(facilityId);
  }

  let bestFacilityId: string | null = null;

  // Sort facilities: prefer those with more available capacity
  const sortedFacilities = [...shiftFacilities].sort((a, b) => {
    const occA = occupancyMap.get(a.facilityId)!;
    const occB = occupancyMap.get(b.facilityId)!;
    const availA = a.capacity - occA.assignedOperatorIds.length;
    const availB = b.capacity - occB.assignedOperatorIds.length;
    return availB - availA; // prefer more room
  });

  for (const sf of sortedFacilities) {
    const fac = facilityById.get(sf.facilityId);
    const occ = occupancyMap.get(sf.facilityId);
    if (!fac || !occ) continue;

    // Check facility-specific certification
    if (!isCertForFacility(sf.facilityId)) continue;

    const validation = validateAssignmentRule({
      operator,
      facility: fac,
      occupancy: occ,
      policy: { policyMode: 'STRICT', priorityStrategy: 'RELIABILITY_SCORE' },
      minCertifiedRequired: sf.minCertified,
      maxNonCertified: sf.maxNonCertified,
      existingAssignmentOperatorIds: existingAssignedIds,
    });

    if (validation.valid) {
      bestFacilityId = sf.facilityId;
      break;
    }
  }

  const assignmentStatus: 'ASSIGNED' | 'STANDBY' = bestFacilityId ? 'ASSIGNED' : 'STANDBY';
  const now = new Date().toISOString();

  // 5. Create assignment document
  await db.collection(`${pfx}assignments`).add({
    shiftId,
    operatorId,
    facilityId: bestFacilityId,
    slotIndex: null,
    status: assignmentStatus,
    byEngine: true,
    bypassedRule: false,
    bypassReason: null,
    overrideReason: null,
    isAchmash: Boolean(operator.canBeAchmash),
    createdBy: 'auto-assign-on-confirm',
    createdAt: now,
    updatedAt: now,
  });

  // 6. Update operatorShift state → ASSIGNED or STANDBY
  const osSnap = await db.collection(`${pfx}operatorShifts`)
    .where('shiftId', '==', shiftId)
    .where('operatorId', '==', operatorId)
    .limit(1)
    .get();

  if (!osSnap.empty) {
    const osDoc = osSnap.docs[0];
    const currentState = (osDoc.data().state || 'AVAILABILITY_YES') as OperatorShiftState;
    const targetState = assignmentStatus as OperatorShiftState;
    const transition = validateAndTransition(currentState, targetState);
    if (transition.ok) {
      await osDoc.ref.update({ state: transition.nextState, updatedAt: now });
    } else {
      console.warn(`⚠️ Cannot transition ${currentState} → ${targetState}: ${transition.reason}`);
    }
  }

  console.log(`✅ Operator ${operator.fullName} → ${assignmentStatus}${bestFacilityId ? ` at facility ${bestFacilityId}` : ''}`);
  return { status: assignmentStatus, facilityId: bestFacilityId };
}
