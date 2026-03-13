import { z } from "zod";

export const roleSchema = z.enum(["ADMIN", "MANAGER", "VIEWER"]);
export const certLevelSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export const policyModeSchema = z.enum(["STRICT", "FLEX_WITH_APPROVAL"]);
export const priorityStrategySchema = z.enum([
  "FIFO",
  "ROTATION_FAIRNESS",
  "RELIABILITY_SCORE",
  "SENIORITY"
]);
export const insufficientCertifiedPolicySchema = z.enum([
  "DYNAMIC_OPENING",
  "KEEP_OPEN_BUT_BLOCK",
  "FLEX_WITH_APPROVAL"
]);

export const nationalIdSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    // National ID is optional in this project. If empty, skip validation.
    if (value === "") return;

    if (value.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "תעודת זהות קצרה מדי."
      });
    }

    if (value.length > 12) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "תעודת זהות ארוכה מדי."
      });
    }

    if (!/^\d+$/.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "תעודת זהות חייבת להכיל ספרות בלבד."
      });
    }
  });

export const phoneRawSchema = z
  .string()
  .trim()
  .min(8, "מספר טלפון קצר מדי.")
  .max(20, "מספר טלפון ארוך מדי.");

export const nonEmptyTextSchema = (label: string, maxLen: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} הוא שדה חובה.`)
    .max(maxLen, `${label} ארוך מדי.`);

export const createOperatorInputSchema = z.object({
  fullName: nonEmptyTextSchema("שם מלא", 120),
  phoneRaw: phoneRawSchema,
  city: nonEmptyTextSchema("עיר", 80),
  certLevel: certLevelSchema.default(0),
  reliabilityScore: z.number().min(0).max(100).default(50),
  active: z.boolean().default(true)
});

export const createFacilityInputSchema = z.object({
  name: nonEmptyTextSchema("שם מתקן", 120),
  active: z.boolean(),
  defaultCapacity: z.number().int().min(0).max(100),
  defaultMinCertified: z.number().int().min(0).max(50),
  defaultMaxNonCertified: z.number().int().min(0).max(50).nullable(),
  isAchmashFacility: z.boolean().optional().default(false),
});

export const updateFacilityPatchSchema = z
  .object({
    name: nonEmptyTextSchema("שם מתקן", 120).optional(),
    active: z.boolean().optional(),
    defaultCapacity: z.number().int().min(0).max(100).optional(),
    defaultMinCertified: z.number().int().min(0).max(50).optional(),
    defaultMaxNonCertified: z.number().int().min(0).max(50).nullable().optional(),
    isAchmashFacility: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "נדרש לפחות שדה אחד לעדכון."
  });

export const shiftStatusSchema = z.enum([
  "DRAFT",
  "AVAILABILITY_OPEN",
  "FINAL_CONFIRM_OPEN",
  "ASSIGNMENT_IN_PROGRESS",
  "PENDING_APPROVAL",
  "PUBLISHED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELED"
]);

export const createShiftInputSchema = z
  .object({
    title: nonEmptyTextSchema("כותרת משמרת", 120),
    startAt: z.string().trim().min(1, "startAt הוא שדה חובה."),
    endAt: z.string().trim().min(1, "endAt הוא שדה חובה."),
    timezone: z.string().trim().min(1).max(60).default("Asia/Jerusalem")
  })
  .superRefine((value, ctx) => {
    const start = new Date(value.startAt);
    const end = new Date(value.endAt);
    if (Number.isNaN(start.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startAt"],
        message: "פורמט startAt לא תקין."
      });
    }
    if (Number.isNaN(end.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endAt"],
        message: "פורמט endAt לא תקין."
      });
    }
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end <= start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endAt"],
        message: "endAt חייב להיות אחרי startAt."
      });
    }
  });

export const shiftIdSchema = z.string().trim().min(1, "shiftId הוא שדה חובה.");
export const operatorIdSchema = z.string().trim().min(1, "operatorId הוא שדה חובה.");
export const userIdSchema = z.string().trim().min(1, "uid הוא שדה חובה.");

export const manualMoveInputSchema = z
  .object({
    shiftId: shiftIdSchema,
    operatorId: operatorIdSchema,
    toFacilityId: z.string().trim().min(1).nullable(),
    reason: z
      .string()
      .trim()
      .max(500, "סיבת חריגה ארוכה מדי.")
      .nullable()
  })
  .superRefine((data, ctx) => {
    if (data.toFacilityId === null && !data.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Reason is required when moving to standby",
        path: ["reason"]
      });
    }
  });

export const attendanceStatusSchema = z.enum(["ARRIVED", "LATE", "NO_SHOW"]);

export const attendanceUpdateSchema = z.object({
  shiftId: shiftIdSchema,
  operatorId: operatorIdSchema,
  attendance: attendanceStatusSchema
});

export const roleUpdateSchema = z.object({
  uid: userIdSchema,
  role: roleSchema
});

const shiftHeadcountSettingsSchema = z.object({
  requiredOperatorsTotal: z.number().int().min(0).max(2000),
  standbyBuffer: z.number().int().min(0).max(500),
  invitePoolSizeStrategy: z.enum(["REQUIRED_PLUS_BUFFER", "MULTIPLIER"]),
  invitePoolMultiplier: z.number().min(0).max(10)
});

const facilityRulesSettingsSchema = z.object({
  capacityPerFacility: z.number().int().min(0).max(500),
  minCertifiedPerFacility: z.number().int().min(0).max(500),
  maxNonCertifiedPerFacility: z.number().int().min(0).max(500).nullable(),
  facilityActiveForShift: z.record(z.boolean())
});

const assignmentPolicySettingsSchema = z.object({
  policyMode: policyModeSchema,
  priorityStrategy: priorityStrategySchema,
  dynamicFacilityOpening: z.boolean(),
  autoRebalanceOnCancel: z.boolean(),
  insufficientCertifiedPolicy: insufficientCertifiedPolicySchema
});

const timingMessagingSettingsSchema = z.object({
  availabilitySendOffsetDays: z.number().int().min(0).max(365),
  finalConfirmSendOffsetDays: z.number().int().min(0).max(365),
  reminderAfterHours: z.number().int().min(0).max(168),
  responseWindowHours: z.number().int().min(1).max(168),
  messageTemplatesEditable: z.boolean()
});

const manualOverridesSettingsSchema = z.object({
  allowManualDragDrop: z.boolean(),
  allowRuleBypassWithReason: z.boolean(),
  bypassAllowedRoles: z.array(roleSchema).nonempty(),
  lockFacilityDuringManualEdit: z.boolean()
});

const messageTemplateSettingsSchema = z.object({
  availability: z.string().trim().min(1).max(2000),
  finalConfirm: z.string().trim().min(1).max(2000),
  finalAssignment: z.string().trim().min(1).max(2000),
  cancelUpdateOptional: z.string().trim().min(1).max(2000),
  yesValues: z.array(z.string().trim().min(1).max(120)).nonempty(),
  noValues: z.array(z.string().trim().min(1).max(120)).nonempty()
});

export const settingsPayloadSchema = z.object({
  shiftHeadcount: shiftHeadcountSettingsSchema,
  facilityRules: facilityRulesSettingsSchema,
  assignmentPolicy: assignmentPolicySettingsSchema,
  timingMessaging: timingMessagingSettingsSchema,
  manualOverrides: manualOverridesSettingsSchema,
  messageTemplates: messageTemplateSettingsSchema
});

export const settingsScopeSchema = z.enum([
  "GLOBAL",
  "PER_SHIFT",
  "PER_FACILITY_PER_SHIFT"
]);

export const upsertSettingsInputSchema = z
  .object({
    scope: settingsScopeSchema,
    shiftId: z.string().trim().min(1).nullable(),
    facilityId: z.string().trim().min(1).nullable(),
    payload: settingsPayloadSchema,
    actorUid: z.string().trim().min(1)
  })
  .superRefine((value, ctx) => {
    if (value.scope === "GLOBAL" && (value.shiftId !== null || value.facilityId !== null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope"],
        message: "GLOBAL חייב להגיע עם shiftId/facilityId ריקים."
      });
    }

    if (value.scope === "PER_SHIFT" && !value.shiftId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shiftId"],
        message: "PER_SHIFT דורש shiftId."
      });
    }

    if (value.scope === "PER_SHIFT" && value.facilityId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["facilityId"],
        message: "PER_SHIFT לא אמור להכיל facilityId."
      });
    }

    if (value.scope === "PER_FACILITY_PER_SHIFT" && (!value.shiftId || !value.facilityId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope"],
        message: "PER_FACILITY_PER_SHIFT דורש shiftId ו-facilityId."
      });
    }
  });

export const exportWorkOrderSchema = z.object({
  shiftId: shiftIdSchema,
  format: z.enum(["XLSX", "CSV"])
});

export const retryMessagesSchema = z.object({
  shiftId: shiftIdSchema
});

export const importOperatorsSchema = z.object({
  fileBase64: z.string().trim().min(1),
  fileName: z.string().trim().min(1)
});

export type CreateOperatorInput = z.infer<typeof createOperatorInputSchema>;
export type CreateFacilityInput = z.infer<typeof createFacilityInputSchema>;
export type UpdateFacilityPatch = z.infer<typeof updateFacilityPatchSchema>;
export type CreateShiftInput = z.infer<typeof createShiftInputSchema>;
export type ManualMoveInput = z.infer<typeof manualMoveInputSchema>;
export type UpsertSettingsInput = z.infer<typeof upsertSettingsInputSchema>;
