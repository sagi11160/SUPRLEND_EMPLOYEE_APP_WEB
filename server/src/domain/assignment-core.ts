/**
 * Shared assignment engine core.
 * Mirrors the client-side engine in src/domain/assignment/engine.ts
 * so both server and client use the same algorithm.
 * 
 * If you change this file, update the client engine too — they must stay in sync.
 */

// ─── Types ─────────────────────────────────────────

export interface FacilityOccupancy {
  facilityId: string;
  assignedOperatorIds: string[];
  certifiedCount: number;
  nonCertifiedCount: number;
  capacity: number;
  active: boolean;
}

export interface ShiftFacilityRuntime {
  facilityId: string;
  active: boolean;
  capacity: number;
  minCertified: number;
  maxNonCertified: number | null;
}

export interface OperatorInput {
  id: string;
  fullName: string;
  active: boolean;
  certLevel: number;
  reliabilityScore: number;
  canBeAchmash?: boolean;
  certifiedFacilityIds?: string[];
  createdAt: string;
}

export interface FacilityInput {
  id: string;
  name: string;
  active: boolean;
  capacity: number;
  isAchmashFacility?: boolean;
}

export interface AssignmentPolicyInput {
  policyMode: 'STRICT' | 'FLEX_WITH_APPROVAL';
  priorityStrategy: 'RELIABILITY_SCORE' | 'FIFO' | 'SENIORITY' | 'ROTATION_FAIRNESS';
  insufficientCertifiedPolicy?: 'BLOCK' | 'DYNAMIC_OPENING';
  dynamicFacilityOpening?: boolean;
}

export interface AssignmentPlanItem {
  operatorId: string;
  facilityId: string | null;
  status: 'ASSIGNED' | 'STANDBY';
  bypassedRule: boolean;
  bypassReason: string | null;
}

export interface AssignmentEngineInput {
  operators: OperatorInput[];
  facilities: FacilityInput[];
  shiftFacilities: ShiftFacilityRuntime[];
  policy: AssignmentPolicyInput;
}

export interface AssignmentEngineResult {
  assignments: AssignmentPlanItem[];
  violations: string[];
  facilityOccupancy: FacilityOccupancy[];
}

export interface AssignmentValidationResult {
  valid: boolean;
  code: string;
  message: string;
}

// ─── Rules (matches src/domain/assignment/rules.ts) ─

export interface RuleEvaluationInput {
  operator: OperatorInput;
  facility: FacilityInput;
  occupancy: FacilityOccupancy;
  policy: AssignmentPolicyInput;
  minCertifiedRequired: number;
  maxNonCertified: number | null;
  existingAssignmentOperatorIds: Set<string>;
}

export function validateAssignmentRule(input: RuleEvaluationInput): AssignmentValidationResult {
  if (!input.occupancy.active) {
    return { valid: false, code: 'FACILITY_CLOSED', message: 'המתקן סגור למשמרת זו.' };
  }

  if (input.existingAssignmentOperatorIds.has(input.operator.id)) {
    return { valid: false, code: 'DUPLICATE_ASSIGNMENT', message: 'אותו עובד כבר שובץ למשמרת זו.' };
  }

  if (input.occupancy.assignedOperatorIds.length >= input.occupancy.capacity) {
    return { valid: false, code: 'FACILITY_FULL', message: `המתקן מלא (קיבולת ${input.occupancy.capacity}).` };
  }

  if (input.operator.certLevel === 0 && input.occupancy.certifiedCount < input.minCertifiedRequired) {
    return { valid: false, code: 'NON_CERT_REQUIRES_ANCHOR', message: 'לא ניתן לשבץ עובד certLevel=0 ללא עוגן מוסמך.' };
  }

  if (
    input.maxNonCertified !== null &&
    input.operator.certLevel === 0 &&
    input.occupancy.nonCertifiedCount >= input.maxNonCertified
  ) {
    return { valid: false, code: 'FORBIDDEN_BY_POLICY', message: `חריגה ממקסימום עובדים לא מוסמכים במתקן (${input.maxNonCertified}).` };
  }

  if (
    input.policy.policyMode === 'STRICT' &&
    input.operator.certLevel === 0 &&
    input.occupancy.certifiedCount < 1
  ) {
    return { valid: false, code: 'MIN_CERTIFIED_BREACH', message: 'במצב STRICT חייב להיות לפחות עובד מוסמך במתקן.' };
  }

  return { valid: true, code: 'OK', message: 'ניתן לשבץ.' };
}

// ─── Helper functions ───────────────────────────────

function isCertifiedForFacility(op: OperatorInput, facilityId: string, facility?: FacilityInput): boolean {
  // Achmash operators can ONLY be assigned to achmash facilities
  if (op.canBeAchmash) {
    return Boolean(facility?.isAchmashFacility);
  }
  // Non-achmash operators cannot be assigned to achmash facilities
  if (facility?.isAchmashFacility) return false;
  const ids = op.certifiedFacilityIds;
  if (!ids || ids.length === 0) return true; // no specific restriction
  return ids.includes(facilityId);
}

function sortOperators(operators: OperatorInput[], policy: AssignmentPolicyInput): OperatorInput[] {
  const copy = [...operators];
  switch (policy.priorityStrategy) {
    case 'FIFO':
      return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'SENIORITY':
      return copy.sort((a, b) => {
        const dateCompare = a.createdAt.localeCompare(b.createdAt);
        if (dateCompare !== 0) return dateCompare;
        return (b.reliabilityScore ?? 50) - (a.reliabilityScore ?? 50);
      });
    case 'ROTATION_FAIRNESS':
      return copy.sort((a, b) => (b.reliabilityScore ?? 50) - (a.reliabilityScore ?? 50));
    case 'RELIABILITY_SCORE':
    default:
      return copy.sort((a, b) => b.reliabilityScore - a.reliabilityScore);
  }
}

function initOccupancy(shiftFacilities: ShiftFacilityRuntime[]): FacilityOccupancy[] {
  return shiftFacilities
    .filter(f => f.active)
    .map(f => ({
      facilityId: f.facilityId,
      assignedOperatorIds: [],
      certifiedCount: 0,
      nonCertifiedCount: 0,
      capacity: f.capacity,
      active: f.active
    }));
}

function canBypass(policy: AssignmentPolicyInput): boolean {
  return policy.policyMode === 'FLEX_WITH_APPROVAL';
}

// ─── Engine (matches src/domain/assignment/engine.ts) ─

export function runAssignmentEngine(input: AssignmentEngineInput): AssignmentEngineResult {
  const eligibleEarly = input.operators.filter(o => o.active);
  const activeFacilitiesEarly = input.shiftFacilities.filter(f => f.active);

  // Guard: no active facilities but there are eligible operators
  if (activeFacilitiesEarly.length === 0 && eligibleEarly.length > 0) {
    const standbyAssignments: AssignmentPlanItem[] = eligibleEarly.map(op => ({
      operatorId: op.id,
      facilityId: null,
      status: 'STANDBY' as const,
      bypassedRule: false,
      bypassReason: null
    }));
    return {
      assignments: standbyAssignments,
      violations: ['אין מתקנים פעילים לשיבוץ'],
      facilityOccupancy: []
    };
  }

  const violations: string[] = [];
  const assignments: AssignmentPlanItem[] = [];
  const policy = input.policy;

  const facilityById = new Map<string, FacilityInput>(input.facilities.map(f => [f.id, f]));
  const occupancy = initOccupancy(input.shiftFacilities);
  const occupancyById = new Map(occupancy.map(o => [o.facilityId, o]));

  const eligibleOperators = input.operators.filter(o => o.active);
  const yesOperators = sortOperators(eligibleOperators, policy);
  const certified = yesOperators.filter(o => o.certLevel >= 1);
  const nonCertified = yesOperators.filter(o => o.certLevel === 0);

  const activeFacilities = input.shiftFacilities.filter(f => f.active);

  let facilitiesForAnchors = activeFacilities;
  if (policy.insufficientCertifiedPolicy === 'DYNAMIC_OPENING' || policy.dynamicFacilityOpening) {
    facilitiesForAnchors = activeFacilities.slice(0, Math.max(1, certified.length));
  }

  const assignedOperatorIds = new Set<string>();

  // Pass 1: place anchors (certified operators) round-robin
  let anchorIndex = 0;
  for (const op of certified) {
    if (facilitiesForAnchors.length === 0) {
      assignments.push({ operatorId: op.id, facilityId: null, status: 'STANDBY', bypassedRule: false, bypassReason: null });
      continue;
    }

    let placed = false;
    const loopCount = facilitiesForAnchors.length;
    for (let i = 0; i < loopCount; i += 1) {
      const runtime = facilitiesForAnchors[(anchorIndex + i) % loopCount];
      const fac = facilityById.get(runtime.facilityId);
      const occ = occupancyById.get(runtime.facilityId);
      if (!fac || !occ) continue;

      if (!isCertifiedForFacility(op, runtime.facilityId, fac)) continue;

      const validation = validateAssignmentRule({
        operator: op,
        facility: fac,
        occupancy: occ,
        policy,
        minCertifiedRequired: runtime.minCertified,
        maxNonCertified: runtime.maxNonCertified,
        existingAssignmentOperatorIds: assignedOperatorIds
      });

      if (validation.valid) {
        occ.assignedOperatorIds.push(op.id);
        occ.certifiedCount += 1;
        assignedOperatorIds.add(op.id);
        assignments.push({
          operatorId: op.id,
          facilityId: runtime.facilityId,
          status: 'ASSIGNED',
          bypassedRule: false,
          bypassReason: null
        });
        anchorIndex = (anchorIndex + i + 1) % loopCount;
        placed = true;
        break;
      }
    }

    if (!placed) {
      assignments.push({ operatorId: op.id, facilityId: null, status: 'STANDBY', bypassedRule: false, bypassReason: null });
      violations.push(`לא נמצא מתקן פנוי לעובד מוסמך ${op.fullName}.`);
    }
  }

  // Collect facilities that received at least one anchor in Pass 1
  const facilitiesWithAnchors = new Set<string>();
  for (const a of assignments) {
    if (a.status === 'ASSIGNED' && a.facilityId) {
      const op = certified.find(c => c.id === a.operatorId);
      if (op) facilitiesWithAnchors.add(a.facilityId);
    }
  }

  const dynamicOpeningActive = policy.insufficientCertifiedPolicy === 'DYNAMIC_OPENING' || policy.dynamicFacilityOpening;
  const pass2Facilities = (dynamicOpeningActive && !canBypass(policy))
    ? activeFacilities.filter(f => facilitiesWithAnchors.has(f.facilityId))
    : activeFacilities;

  // Pass 2: place non-certified operators where anchor exists
  for (const op of nonCertified) {
    let placed = false;
    for (const runtime of pass2Facilities) {
      const fac = facilityById.get(runtime.facilityId);
      const occ = occupancyById.get(runtime.facilityId);
      if (!fac || !occ) continue;

      // Check facility-specific certification (certifiedFacilityIds)
      if (!isCertifiedForFacility(op, runtime.facilityId, fac)) continue;

      const validation = validateAssignmentRule({
        operator: op,
        facility: fac,
        occupancy: occ,
        policy,
        minCertifiedRequired: runtime.minCertified,
        maxNonCertified: runtime.maxNonCertified,
        existingAssignmentOperatorIds: assignedOperatorIds
      });

      if (validation.valid) {
        occ.assignedOperatorIds.push(op.id);
        occ.nonCertifiedCount += 1;
        assignedOperatorIds.add(op.id);
        assignments.push({
          operatorId: op.id,
          facilityId: runtime.facilityId,
          status: 'ASSIGNED',
          bypassedRule: false,
          bypassReason: null
        });
        placed = true;
        break;
      }

      if (!validation.valid && canBypass(policy)) {
        occ.assignedOperatorIds.push(op.id);
        occ.nonCertifiedCount += 1;
        assignedOperatorIds.add(op.id);
        assignments.push({
          operatorId: op.id,
          facilityId: runtime.facilityId,
          status: 'ASSIGNED',
          bypassedRule: true,
          bypassReason: `BYPASS:${validation.code}`
        });
        violations.push(`בוצעה חריגה בשיבוץ ${op.fullName} למתקן ${fac.name}: ${validation.message}`);
        placed = true;
        break;
      }
    }

    if (!placed) {
      assignments.push({ operatorId: op.id, facilityId: null, status: 'STANDBY', bypassedRule: false, bypassReason: null });
      violations.push(`העובד ${op.fullName} הועבר ל-Standby (אין תקן זמין).`);
    }
  }

  return {
    assignments,
    violations,
    facilityOccupancy: occupancy
  };
}
