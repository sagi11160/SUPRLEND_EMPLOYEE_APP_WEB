import { runAssignmentEngine } from "@/domain/assignment/engine";
import { DEFAULT_SETTINGS } from "@/domain/settings/default-settings";

describe("assignment engine integration", () => {
  test("assigns 3 facilities with cert levels", () => {
    const res = runAssignmentEngine({
      operators: [
        {
          id: "c1",
          fullName: "Cert 1",
          phoneE164: "+972501111111",
          phoneRaw: "0501111111",
          nationalId: "1",
          city: "A",
          active: true,
          certLevel: 2,
          skills: [],
          reliabilityScore: 90,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "c2",
          fullName: "Cert 2",
          phoneE164: "+972502222222",
          phoneRaw: "0502222222",
          nationalId: "2",
          city: "B",
          active: true,
          certLevel: 1,
          skills: [],
          reliabilityScore: 88,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "c3",
          fullName: "Cert 3",
          phoneE164: "+972503333333",
          phoneRaw: "0503333333",
          nationalId: "3",
          city: "C",
          active: true,
          certLevel: 1,
          skills: [],
          reliabilityScore: 70,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "n1",
          fullName: "Non 1",
          phoneE164: "+972504444444",
          phoneRaw: "0504444444",
          nationalId: "4",
          city: "D",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 60,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "n2",
          fullName: "Non 2",
          phoneE164: "+972505555555",
          phoneRaw: "0505555555",
          nationalId: "5",
          city: "E",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 50,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      facilities: [
        {
          id: "f1",
          name: "F1",
          active: true,
          defaultCapacity: 5,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "f2",
          name: "F2",
          active: true,
          defaultCapacity: 5,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "f3",
          name: "F3",
          active: true,
          defaultCapacity: 5,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      shiftFacilities: [
        { facilityId: "f1", active: true, capacity: 5, minCertified: 1, maxNonCertified: null },
        { facilityId: "f2", active: true, capacity: 5, minCertified: 1, maxNonCertified: null },
        { facilityId: "f3", active: true, capacity: 5, minCertified: 1, maxNonCertified: null }
      ],
      settings: DEFAULT_SETTINGS
    });

    const assigned = res.assignments.filter((a) => a.status === "ASSIGNED");
    expect(assigned.length).toBe(5);

    const byFacility = new Map<string, string[]>();
    assigned.forEach((a) => {
      if (!a.facilityId) return;
      if (!byFacility.has(a.facilityId)) byFacility.set(a.facilityId, []);
      byFacility.get(a.facilityId)!.push(a.operatorId);
    });

    expect(byFacility.size).toBeGreaterThanOrEqual(3);
  });

  test("STRICT mode keeps non-certified on standby without anchor", () => {
    const res = runAssignmentEngine({
      operators: [
        {
          id: "n1",
          fullName: "Non 1",
          phoneE164: "+972504444444",
          phoneRaw: "0504444444",
          nationalId: "4",
          city: "D",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 60,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "n2",
          fullName: "Non 2",
          phoneE164: "+972505555555",
          phoneRaw: "0505555555",
          nationalId: "5",
          city: "E",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 50,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      facilities: [
        {
          id: "f1",
          name: "F1",
          active: true,
          defaultCapacity: 5,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      shiftFacilities: [{ facilityId: "f1", active: true, capacity: 5, minCertified: 1, maxNonCertified: null }],
      settings: {
        ...DEFAULT_SETTINGS,
        assignmentPolicy: {
          ...DEFAULT_SETTINGS.assignmentPolicy,
          policyMode: "STRICT"
        }
      }
    });

    expect(res.assignments.every((x) => x.status === "STANDBY")).toBe(true);
    expect(res.violations.length).toBeGreaterThan(0);
  });

  test("FLEX_WITH_APPROVAL can place non-certified with bypass", () => {
    const res = runAssignmentEngine({
      operators: [
        {
          id: "n1",
          fullName: "Non 1",
          phoneE164: "+972504444444",
          phoneRaw: "0504444444",
          nationalId: "4",
          city: "D",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 60,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      facilities: [
        {
          id: "f1",
          name: "F1",
          active: true,
          defaultCapacity: 5,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      shiftFacilities: [{ facilityId: "f1", active: true, capacity: 5, minCertified: 1, maxNonCertified: null }],
      settings: {
        ...DEFAULT_SETTINGS,
        assignmentPolicy: {
          ...DEFAULT_SETTINGS.assignmentPolicy,
          policyMode: "FLEX_WITH_APPROVAL"
        }
      }
    });

    expect(res.assignments[0].status).toBe("ASSIGNED");
    expect(res.assignments[0].bypassedRule).toBe(true);
    expect(res.violations.some((v) => v.includes("בוצעה חריגה"))).toBe(true);
  });

  test("capacity limit moves overflow operators to standby", () => {
    const res = runAssignmentEngine({
      operators: [
        {
          id: "c1",
          fullName: "Cert 1",
          phoneE164: "+972501111111",
          phoneRaw: "0501111111",
          nationalId: "1",
          city: "A",
          active: true,
          certLevel: 2,
          skills: [],
          reliabilityScore: 90,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "n1",
          fullName: "Non 1",
          phoneE164: "+972502222222",
          phoneRaw: "0502222222",
          nationalId: "2",
          city: "B",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 70,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        },
        {
          id: "n2",
          fullName: "Non 2",
          phoneE164: "+972503333333",
          phoneRaw: "0503333333",
          nationalId: "3",
          city: "C",
          active: true,
          certLevel: 0,
          skills: [],
          reliabilityScore: 65,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      facilities: [
        {
          id: "f1",
          name: "F1",
          active: true,
          defaultCapacity: 1,
          defaultMinCertified: 1,
          defaultMaxNonCertified: null,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01"
        }
      ],
      shiftFacilities: [{ facilityId: "f1", active: true, capacity: 1, minCertified: 1, maxNonCertified: null }],
      settings: DEFAULT_SETTINGS
    });

    const assigned = res.assignments.filter((x) => x.status === "ASSIGNED");
    const standby = res.assignments.filter((x) => x.status === "STANDBY");
    expect(assigned.length).toBe(1);
    expect(standby.length).toBe(2);
  });
});
