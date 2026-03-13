import type { SettingsPayload } from "@/types/domain";

export const DEFAULT_SETTINGS: SettingsPayload = {
  shiftHeadcount: {
    requiredOperatorsTotal: 0, // computed from facilities total capacity
    standbyBuffer: 6,
    invitePoolSizeStrategy: "REQUIRED_PLUS_BUFFER",
    invitePoolMultiplier: 1.2
  },
  facilityRules: {
    capacityPerFacility: 5,
    minCertifiedPerFacility: 1,
    maxNonCertifiedPerFacility: null,
    facilityActiveForShift: {}
  },
  assignmentPolicy: {
    policyMode: "STRICT",
    priorityStrategy: "RELIABILITY_SCORE",
    dynamicFacilityOpening: true,
    autoRebalanceOnCancel: true,
    insufficientCertifiedPolicy: "DYNAMIC_OPENING"
  },
  timingMessaging: {
    availabilitySendOffsetDays: 7,
    finalConfirmSendOffsetDays: 1,
    reminderAfterHours: 6,
    responseWindowHours: 24,
    messageTemplatesEditable: true
  },
  manualOverrides: {
    allowManualDragDrop: true,
    allowRuleBypassWithReason: true,
    bypassAllowedRoles: ["ADMIN", "MANAGER"],
    lockFacilityDuringManualEdit: false
  },
  messageTemplates: {
    availability:
      'היי {{name}}, מלא את הזמינות שלך לשבוע הבא: {{link}}',
    finalConfirm:
      'מחר המשמרת שלך ({{date}}). אנא אשר הגעה סופית: "כן" / "לא".',
    finalAssignment:
      "שובצת למשמרת בתאריך {{date}}.",
    cancelUpdateOptional:
      "עודכן: השיבוץ שלך למשמרת {{date}} השתנה.",
    yesValues: ["כן", "כן.", "yes", "y", "ok", "מגיע", "מאשר", "👍"],
    noValues: ["לא", "לא.", "no", "n", "לא מגיע", "לא מאשר", "👎"]
  },
  weeklyShifts: {
    defaultMorningStart: "07:00",
    defaultMorningEnd: "15:00",
    defaultEveningStart: "15:00",
    defaultEveningEnd: "23:00",
    defaultFullDayStart: "07:00",
    defaultFullDayEnd: "23:00",
    autoCreateDay: 2,
    autoCreateTime: "08:00",
    defaultShiftsPerDay: 2,
    defaultMaxOnBreak: 2
  }
};

