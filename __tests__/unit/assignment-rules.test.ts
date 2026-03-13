import { validateAssignmentRule } from "@/domain/assignment/rules";

const baseInput = {
  operator: {
    id: "op_1",
    fullName: "O1",
    phoneE164: "+972501111111",
    phoneRaw: "0501111111",
    nationalId: "1",
    city: "A",
    active: true,
    certLevel: 0 as const,
    skills: [],
    reliabilityScore: 80,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  },
  facility: {
    id: "fac_1",
    name: "F1",
    active: true,
    defaultCapacity: 5,
    defaultMinCertified: 1,
    defaultMaxNonCertified: null,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  },
  occupancy: {
    facilityId: "fac_1",
    assignedOperatorIds: [],
    certifiedCount: 0,
    nonCertifiedCount: 0,
    capacity: 5,
    active: true
  },
  policy: {
    policyMode: "STRICT" as const,
    priorityStrategy: "RELIABILITY_SCORE" as const,
    dynamicFacilityOpening: true,
    autoRebalanceOnCancel: true,
    insufficientCertifiedPolicy: "DYNAMIC_OPENING" as const
  },
  minCertifiedRequired: 1,
  maxNonCertified: null,
  existingAssignmentOperatorIds: new Set<string>()
};

describe("validateAssignmentRule", () => {
  test("blocks non-certified without anchor", () => {
    const out = validateAssignmentRule(baseInput);
    expect(out.valid).toBe(false);
    expect(out.code).toBe("NON_CERT_REQUIRES_ANCHOR");
  });

  test("allows non-certified when anchor exists", () => {
    const out = validateAssignmentRule({
      ...baseInput,
      occupancy: {
        ...baseInput.occupancy,
        certifiedCount: 1
      }
    });
    expect(out.valid).toBe(true);
    expect(out.code).toBe("OK");
  });

  test("blocks when capacity full", () => {
    const out = validateAssignmentRule({
      ...baseInput,
      occupancy: {
        ...baseInput.occupancy,
        assignedOperatorIds: ["a", "b", "c", "d", "e"],
        certifiedCount: 1,
        capacity: 5
      }
    });
    expect(out.valid).toBe(false);
    expect(out.code).toBe("FACILITY_FULL");
  });
});

