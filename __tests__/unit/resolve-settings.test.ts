import { resolveSettings } from "@/domain/settings/resolve-settings";
import { DEFAULT_SETTINGS } from "@/domain/settings/default-settings";

describe("resolveSettings", () => {
  test("returns defaults when no overrides provided", () => {
    const result = resolveSettings({
      global: null,
      perShift: null,
      perFacilityPerShift: null
    });
    expect(result.effective).toEqual(DEFAULT_SETTINGS);
    expect(result.sourceMap["assignmentPolicy.policyMode"]).toBe("DEFAULT");
  });

  test("applies GLOBAL override", () => {
    const result = resolveSettings({
      global: {
        assignmentPolicy: {
          policyMode: "FLEX_WITH_APPROVAL",
          priorityStrategy: "FIFO"
        }
      },
      perShift: null,
      perFacilityPerShift: null
    });
    expect(result.effective.assignmentPolicy.policyMode).toBe("FLEX_WITH_APPROVAL");
    expect(result.effective.assignmentPolicy.priorityStrategy).toBe("FIFO");
    expect(result.sourceMap["assignmentPolicy.policyMode"]).toBe("GLOBAL");
  });

  test("PER_SHIFT overrides GLOBAL", () => {
    const result = resolveSettings({
      global: {
        assignmentPolicy: {
          policyMode: "FLEX_WITH_APPROVAL",
          priorityStrategy: "FIFO"
        }
      },
      perShift: {
        assignmentPolicy: {
          policyMode: "STRICT",
          priorityStrategy: "RELIABILITY_SCORE"
        }
      },
      perFacilityPerShift: null
    });
    expect(result.effective.assignmentPolicy.policyMode).toBe("STRICT");
    expect(result.effective.assignmentPolicy.priorityStrategy).toBe("RELIABILITY_SCORE");
    expect(result.sourceMap["assignmentPolicy.policyMode"]).toBe("PER_SHIFT");
  });

  test("PER_FACILITY_PER_SHIFT has highest precedence", () => {
    const result = resolveSettings({
      global: {
        facilityRules: {
          capacityPerFacility: 4,
          minCertifiedPerFacility: 1
        }
      },
      perShift: {
        facilityRules: {
          capacityPerFacility: 6
        }
      },
      perFacilityPerShift: {
        facilityRules: {
          capacityPerFacility: 9,
          minCertifiedPerFacility: 2
        }
      }
    });
    expect(result.effective.facilityRules.capacityPerFacility).toBe(9);
    expect(result.effective.facilityRules.minCertifiedPerFacility).toBe(2);
    expect(result.sourceMap["facilityRules.capacityPerFacility"]).toBe("PER_FACILITY_PER_SHIFT");
  });

  test("preserves unrelated keys while overriding one key", () => {
    const result = resolveSettings({
      global: {
        messageTemplates: {
          finalAssignment: "Assigned {{name}}"
        }
      },
      perShift: null,
      perFacilityPerShift: null
    });
    expect(result.effective.messageTemplates.finalAssignment).toBe("Assigned {{name}}");
    expect(result.effective.messageTemplates.availability).toBe(DEFAULT_SETTINGS.messageTemplates.availability);
  });

  test("can override booleans, arrays and maps", () => {
    const result = resolveSettings({
      global: {
        manualOverrides: {
          allowManualDragDrop: false,
          bypassAllowedRoles: ["ADMIN"]
        },
        facilityRules: {
          facilityActiveForShift: {
            facility_001: true,
            facility_002: false
          }
        }
      },
      perShift: {
        manualOverrides: {
          lockFacilityDuringManualEdit: true
        }
      },
      perFacilityPerShift: null
    });

    expect(result.effective.manualOverrides.allowManualDragDrop).toBe(false);
    expect(result.effective.manualOverrides.lockFacilityDuringManualEdit).toBe(true);
    expect(result.effective.manualOverrides.bypassAllowedRoles).toEqual(["ADMIN"]);
    expect(result.effective.facilityRules.facilityActiveForShift).toEqual({
      facility_001: true,
      facility_002: false
    });
  });

  test("source map tracks default/global/shift/facility resolution", () => {
    const result = resolveSettings({
      global: {
        timingMessaging: {
          responseWindowHours: 18
        }
      },
      perShift: {
        timingMessaging: {
          responseWindowHours: 12
        }
      },
      perFacilityPerShift: {
        timingMessaging: {
          responseWindowHours: 8
        }
      }
    });
    expect(result.effective.timingMessaging.responseWindowHours).toBe(8);
    expect(result.sourceMap["timingMessaging.responseWindowHours"]).toBe("PER_FACILITY_PER_SHIFT");
    expect(result.sourceMap["timingMessaging.reminderAfterHours"]).toBe("DEFAULT");
  });
});
