import type {
  AssignmentPolicySettings,
  Facility,
  Operator,
  SettingsPayload
} from "@/types/domain";
import { validateAssignmentRule, type FacilityOccupancy } from "./rules";

export interface ShiftFacilityRuntime {
  facilityId: string;
  active: boolean;
  capacity: number;
  minCertified: number;
  maxNonCertified: number | null;
}

export interface AssignmentPlanItem {
  operatorId: string;
  facilityId: string | null;
  status: "ASSIGNED" | "STANDBY";
  bypassedRule: boolean;
  bypassReason: string | null;
}

export interface AssignmentEngineInput {
  operators: Operator[];
  facilities: Facility[];
  shiftFacilities: ShiftFacilityRuntime[];
  settings: SettingsPayload;
}

export interface AssignmentEngineResult {
  assignments: AssignmentPlanItem[];
  violations: string[];
  facilityOccupancy: FacilityOccupancy[];
}

function sortOperators(operators: Operator[], policy: AssignmentPolicySettings): Operator[] {
  const copy = [...operators];
  switch (policy.priorityStrategy) {
    case "FIFO":
      // Limitation: Operator type has no availabilityRespondedAt field.
      // Ideally FIFO should sort by response timestamp (first to respond = highest priority).
      // Using createdAt ascending as fallback (first registered = first served).
      return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case "SENIORITY":
      // Most senior first (oldest createdAt = ascending), with reliabilityScore as tiebreaker
      return copy.sort((a, b) => {
        const dateCompare = a.createdAt.localeCompare(b.createdAt);
        if (dateCompare !== 0) return dateCompare;
        return (b.reliabilityScore ?? 50) - (a.reliabilityScore ?? 50);
      });
    case "ROTATION_FAIRNESS":
      // TODO: Should sort by recentShiftCount (least shifts = highest priority)
      // Currently using reliabilityScore descending as approximation
      return copy.sort((a, b) => (b.reliabilityScore ?? 50) - (a.reliabilityScore ?? 50));
    case "RELIABILITY_SCORE":
    default:
      return copy.sort((a, b) => b.reliabilityScore - a.reliabilityScore);
  }
}

function initOccupancy(shiftFacilities: ShiftFacilityRuntime[]): FacilityOccupancy[] {
  return shiftFacilities
    .filter((f) => f.active)
    .map((f) => ({
      facilityId: f.facilityId,
      assignedOperatorIds: [],
      certifiedCount: 0,
      nonCertifiedCount: 0,
      capacity: f.capacity,
      active: f.active
    }));
}

function canBypass(policy: AssignmentPolicySettings): boolean {
  return policy.policyMode === "FLEX_WITH_APPROVAL";
}

/**
 * Check if an operator is certified to work at a specific facility.
 * - Achmash operators (canBeAchmash) are certified for ALL facilities.
 * - Any non-Achmash operator is restricted by certifiedFacilityIds when provided.
 * - If certifiedFacilityIds is empty/missing, no facility restriction is applied.
 * The anchor requirement for certLevel=0 is enforced separately by NON_CERT_REQUIRES_ANCHOR.
 */
function isCertifiedForFacility(op: Operator, facilityId: string, facility?: Facility): boolean {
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

export function runAssignmentEngine(input: AssignmentEngineInput): AssignmentEngineResult {
  const eligibleEarly = input.operators.filter((o) => o.active);
  const activeFacilitiesEarly = input.shiftFacilities.filter((f) => f.active);

  // Guard: no active facilities but there are eligible operators
  if (activeFacilitiesEarly.length === 0 && eligibleEarly.length > 0) {
    const standbyAssignments: AssignmentPlanItem[] = eligibleEarly.map((op) => ({
      operatorId: op.id,
      facilityId: null,
      status: "STANDBY" as const,
      bypassedRule: false,
      bypassReason: null
    }));
    return {
      assignments: standbyAssignments,
      violations: ["אין מתקנים פעילים לשיבוץ"],
      facilityOccupancy: []
    };
  }

  const violations: string[] = [];
  const assignments: AssignmentPlanItem[] = [];
  const policy = input.settings.assignmentPolicy;

  const facilityById = new Map<string, Facility>(input.facilities.map((f) => [f.id, f]));
  const occupancy = initOccupancy(input.shiftFacilities);
  const occupancyById = new Map(occupancy.map((o) => [o.facilityId, o]));

  const eligibleOperators = input.operators.filter((o) => o.active);
  const yesOperators = sortOperators(eligibleOperators, policy);
  const certified = yesOperators.filter((o) => o.certLevel >= 1);
  const nonCertified = yesOperators.filter((o) => o.certLevel === 0);

  const activeFacilities = input.shiftFacilities.filter((f) => f.active);

  let facilitiesForAnchors = activeFacilities;
  if (policy.insufficientCertifiedPolicy === "DYNAMIC_OPENING" || policy.dynamicFacilityOpening) {
    facilitiesForAnchors = activeFacilities.slice(0, Math.max(1, certified.length));
  }

  const assignedOperatorIds = new Set<string>();

  // Pass 1: place anchors (certified operators) first.
  let anchorIndex = 0;
  for (const op of certified) {
    if (facilitiesForAnchors.length === 0) {
      assignments.push({
        operatorId: op.id,
        facilityId: null,
        status: "STANDBY",
        bypassedRule: false,
        bypassReason: null
      });
      continue;
    }

    let placed = false;
    const loopCount = facilitiesForAnchors.length;
    for (let i = 0; i < loopCount; i += 1) {
      const runtime = facilitiesForAnchors[(anchorIndex + i) % loopCount];
      const fac = facilityById.get(runtime.facilityId);
      const occ = occupancyById.get(runtime.facilityId);
      if (!fac || !occ) continue;

      // Check facility-specific certification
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
          status: "ASSIGNED",
          bypassedRule: false,
          bypassReason: null
        });
        anchorIndex = (anchorIndex + i + 1) % loopCount;
        placed = true;
        break;
      }
    }

    if (!placed) {
      assignments.push({
        operatorId: op.id,
        facilityId: null,
        status: "STANDBY",
        bypassedRule: false,
        bypassReason: null
      });
      violations.push(`לא נמצא מתקן פנוי לעובד מוסמך ${op.fullName}.`);
    }
  }

  // Collect facilities that received at least one anchor in Pass 1
  const facilitiesWithAnchors = new Set<string>();
  for (const a of assignments) {
    if (a.status === "ASSIGNED" && a.facilityId) {
      const op = certified.find(c => c.id === a.operatorId);
      if (op) facilitiesWithAnchors.add(a.facilityId);
    }
  }

  // When dynamic opening is active and mode is STRICT, only allow non-certified in facilities that got anchors
  // In FLEX_WITH_APPROVAL mode, allow all facilities (bypass logic handles violations)
  const dynamicOpeningActive = policy.insufficientCertifiedPolicy === "DYNAMIC_OPENING" || policy.dynamicFacilityOpening;
  const pass2Facilities = (dynamicOpeningActive && !canBypass(policy))
    ? activeFacilities.filter(f => facilitiesWithAnchors.has(f.facilityId))
    : activeFacilities;

  // Pass 2: place non-certified operators where anchor exists.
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
          status: "ASSIGNED",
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
          status: "ASSIGNED",
          bypassedRule: true,
          bypassReason: `BYPASS:${validation.code}`
        });
        violations.push(
          `בוצעה חריגה בשיבוץ ${op.fullName} למתקן ${fac.name}: ${validation.message}`
        );
        placed = true;
        break;
      }
    }

    if (!placed) {
      assignments.push({
        operatorId: op.id,
        facilityId: null,
        status: "STANDBY",
        bypassedRule: false,
        bypassReason: null
      });
      violations.push(`העובד ${op.fullName} הועבר ל-Standby (אין תקן זמין).`);
    }
  }

  return {
    assignments,
    violations,
    facilityOccupancy: occupancy
  };
}

