import type {
  AssignmentValidationResult,
  AssignmentPolicySettings,
  Facility,
  Operator
} from "@/types/domain";

export interface FacilityOccupancy {
  facilityId: string;
  assignedOperatorIds: string[];
  certifiedCount: number;
  nonCertifiedCount: number;
  capacity: number;
  active: boolean;
}

export interface RuleEvaluationInput {
  operator: Operator;
  facility: Facility;
  occupancy: FacilityOccupancy;
  policy: AssignmentPolicySettings;
  minCertifiedRequired: number;
  maxNonCertified: number | null;
  existingAssignmentOperatorIds: Set<string>;
}

export function validateAssignmentRule(input: RuleEvaluationInput): AssignmentValidationResult {
  if (!input.occupancy.active) {
    return {
      valid: false,
      code: "FACILITY_CLOSED",
      message: "המתקן סגור למשמרת זו."
    };
  }

  if (input.existingAssignmentOperatorIds.has(input.operator.id)) {
    return {
      valid: false,
      code: "DUPLICATE_ASSIGNMENT",
      message: "אותו עובד כבר שובץ למשמרת זו."
    };
  }

  if (input.occupancy.assignedOperatorIds.length >= input.occupancy.capacity) {
    return {
      valid: false,
      code: "FACILITY_FULL",
      message: `המתקן מלא (קיבולת ${input.occupancy.capacity}).`
    };
  }

  if (input.operator.certLevel === 0 && input.occupancy.certifiedCount < input.minCertifiedRequired) {
    return {
      valid: false,
      code: "NON_CERT_REQUIRES_ANCHOR",
      message: "לא ניתן לשבץ עובד certLevel=0 ללא עוגן מוסמך."
    };
  }

  if (
    input.maxNonCertified !== null &&
    input.operator.certLevel === 0 &&
    input.occupancy.nonCertifiedCount >= input.maxNonCertified
  ) {
    return {
      valid: false,
      code: "FORBIDDEN_BY_POLICY",
      message: `חריגה ממקסימום עובדים לא מוסמכים במתקן (${input.maxNonCertified}).`
    };
  }

  // Note: MIN_CERTIFIED_BREACH is only reachable if minCertifiedRequired is set to 0
  // but policy mode is STRICT. In standard configuration, NON_CERT_REQUIRES_ANCHOR
  // will fire first since it also checks certifiedCount < minCertifiedRequired.
  if (
    input.policy.policyMode === "STRICT" &&
    input.operator.certLevel === 0 &&
    input.occupancy.certifiedCount < 1
  ) {
    return {
      valid: false,
      code: "MIN_CERTIFIED_BREACH",
      message: "במצב STRICT חייב להיות לפחות עובד מוסמך במתקן."
    };
  }

  return {
    valid: true,
    code: "OK",
    message: "ניתן לשבץ."
  };
}

