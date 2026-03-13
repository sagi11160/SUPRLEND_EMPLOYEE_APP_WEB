import {
  attendanceUpdateSchema,
  createFacilityInputSchema,
  createOperatorInputSchema,
  createShiftInputSchema,
  exportWorkOrderSchema,
  manualMoveInputSchema,
  parseWithSchema,
  roleUpdateSchema,
  settingsPayloadSchema,
  upsertSettingsInputSchema
} from "@/domain/validation";
import { DEFAULT_SETTINGS } from "@/domain/settings/default-settings";

describe("validation schemas", () => {
  test("createOperatorInputSchema accepts valid input", () => {
    const parsed = createOperatorInputSchema.parse({
      fullName: "ישראל ישראלי",
      nationalId: "123456789",
      phoneRaw: "0501234567",
      city: "תל אביב"
    });
    expect(parsed.fullName).toBe("ישראל ישראלי");
  });

  test("createOperatorInputSchema rejects invalid national id", () => {
    expect(() =>
      createOperatorInputSchema.parse({
        fullName: "ישראל ישראלי",
        nationalId: "abc",
        phoneRaw: "0501234567",
        city: "תל אביב"
      })
    ).toThrow();
  });

  test("createFacilityInputSchema enforces non-negative capacity", () => {
    expect(() =>
      createFacilityInputSchema.parse({
        name: "גלגל ענק",
        active: true,
        defaultCapacity: -1,
        defaultMinCertified: 1,
        defaultMaxNonCertified: null
      })
    ).toThrow();
  });

  test("createShiftInputSchema validates date ordering", () => {
    expect(() =>
      createShiftInputSchema.parse({
        title: "משמרת לילה",
        startAt: "2026-02-01T12:00:00.000Z",
        endAt: "2026-02-01T10:00:00.000Z",
        timezone: "Asia/Jerusalem"
      })
    ).toThrow();
  });

  test("createShiftInputSchema accepts valid input", () => {
    const parsed = createShiftInputSchema.parse({
      title: "משמרת בוקר",
      startAt: "2026-02-01T06:00:00.000Z",
      endAt: "2026-02-01T14:00:00.000Z",
      timezone: "Asia/Jerusalem"
    });
    expect(parsed.title).toBe("משמרת בוקר");
  });

  test("manualMoveInputSchema allows null target facility for standby", () => {
    const parsed = manualMoveInputSchema.parse({
      shiftId: "shift_1",
      operatorId: "op_1",
      toFacilityId: null,
      reason: "manual standby"
    });
    expect(parsed.toFacilityId).toBeNull();
  });

  test("manualMoveInputSchema rejects overly long reason", () => {
    expect(() =>
      manualMoveInputSchema.parse({
        shiftId: "shift_1",
        operatorId: "op_1",
        toFacilityId: "facility_1",
        reason: "x".repeat(900)
      })
    ).toThrow();
  });

  test("attendanceUpdateSchema accepts enum statuses only", () => {
    const parsed = attendanceUpdateSchema.parse({
      shiftId: "shift_1",
      operatorId: "op_1",
      attendance: "ARRIVED"
    });
    expect(parsed.attendance).toBe("ARRIVED");
    expect(() =>
      attendanceUpdateSchema.parse({
        shiftId: "shift_1",
        operatorId: "op_1",
        attendance: "DONE"
      })
    ).toThrow();
  });

  test("roleUpdateSchema supports supported roles only", () => {
    const parsed = roleUpdateSchema.parse({
      uid: "uid_1",
      role: "MANAGER"
    });
    expect(parsed.role).toBe("MANAGER");
    expect(() =>
      roleUpdateSchema.parse({
        uid: "uid_1",
        role: "OPERATOR"
      })
    ).toThrow();
  });

  test("settingsPayloadSchema accepts default settings", () => {
    const parsed = settingsPayloadSchema.parse(DEFAULT_SETTINGS);
    expect(parsed.assignmentPolicy.policyMode).toBe("STRICT");
  });

  test("settingsPayloadSchema rejects empty yes/no values", () => {
    expect(() =>
      settingsPayloadSchema.parse({
        ...DEFAULT_SETTINGS,
        messageTemplates: {
          ...DEFAULT_SETTINGS.messageTemplates,
          yesValues: [],
          noValues: []
        }
      })
    ).toThrow();
  });

  test("upsertSettingsInputSchema validates GLOBAL scope contract", () => {
    expect(() =>
      upsertSettingsInputSchema.parse({
        scope: "GLOBAL",
        shiftId: "shift_1",
        facilityId: null,
        payload: DEFAULT_SETTINGS,
        actorUid: "admin"
      })
    ).toThrow();
  });

  test("upsertSettingsInputSchema validates PER_SHIFT scope contract", () => {
    expect(() =>
      upsertSettingsInputSchema.parse({
        scope: "PER_SHIFT",
        shiftId: null,
        facilityId: null,
        payload: DEFAULT_SETTINGS,
        actorUid: "admin"
      })
    ).toThrow();
  });

  test("upsertSettingsInputSchema validates PER_FACILITY_PER_SHIFT scope contract", () => {
    expect(() =>
      upsertSettingsInputSchema.parse({
        scope: "PER_FACILITY_PER_SHIFT",
        shiftId: "shift_1",
        facilityId: null,
        payload: DEFAULT_SETTINGS,
        actorUid: "admin"
      })
    ).toThrow();
  });

  test("upsertSettingsInputSchema accepts valid facility scope input", () => {
    const parsed = upsertSettingsInputSchema.parse({
      scope: "PER_FACILITY_PER_SHIFT",
      shiftId: "shift_1",
      facilityId: "facility_1",
      payload: DEFAULT_SETTINGS,
      actorUid: "admin"
    });
    expect(parsed.scope).toBe("PER_FACILITY_PER_SHIFT");
  });

  test("exportWorkOrderSchema accepts only CSV/XLSX", () => {
    const csv = exportWorkOrderSchema.parse({
      shiftId: "shift_1",
      format: "CSV"
    });
    expect(csv.format).toBe("CSV");
    expect(() =>
      exportWorkOrderSchema.parse({
        shiftId: "shift_1",
        format: "PDF"
      })
    ).toThrow();
  });

  test("parseWithSchema converts ZodError to readable message", () => {
    expect(() =>
      parseWithSchema(createOperatorInputSchema, {
        fullName: "",
        nationalId: "abc",
        phoneRaw: "",
        city: ""
      })
    ).toThrow(/fullName|nationalId|phoneRaw|city|שם מלא|תעודת זהות/);
  });
});
