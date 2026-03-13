export type Role = "ADMIN" | "MANAGER" | "VIEWER";

export interface AppUser {
  uid: string;
  fullName: string;
  email: string;
  role: Role;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CertLevel = 0 | 1 | 2;

export interface Operator {
  id: string;
  fullName: string;
  phoneE164: string;
  phoneRaw: string;
  nationalId?: string;
  city: string;
  active: boolean;
  certLevel: CertLevel;
  /** IDs of facilities this operator is certified for. Empty = legacy (cert for all). */
  certifiedFacilityIds: string[];
  skills: string[];
  reliabilityScore: number;
  canBeAchmash: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Facility {
  id: string;
  name: string;
  active: boolean;
  defaultCapacity: number;
  defaultMinCertified: number;
  defaultMaxNonCertified: number | null;
  isAchmashFacility?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ShiftStatus =
  | "DRAFT"
  | "AVAILABILITY_OPEN"
  | "FINAL_CONFIRM_OPEN"
  | "ASSIGNMENT_IN_PROGRESS"
  | "PENDING_APPROVAL"
  | "PUBLISHED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELED";

export type ShiftType = "MORNING" | "EVENING" | "FULL_DAY";

export interface Shift {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  status: ShiftStatus;
  timezone: string;
  settingsOverrideId: string | null;
  weeklyScheduleId: string | null;
  dayOfWeek: number | null;
  shiftType: ShiftType | null;
  maxOnBreak: number;
  breakSlots: BreakSlot[];
  approvedBy: string | null;
  approvedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftFacility {
  id: string;
  shiftId: string;
  facilityId: string;
  active: boolean;
  capacityOverride: number | null;
  minCertifiedOverride: number | null;
  maxNonCertifiedOverride: number | null;
  createdAt: string;
  updatedAt: string;
}

export type OperatorShiftState =
  | "NOT_INVITED"
  | "AVAILABILITY_PENDING"
  | "AVAILABILITY_YES"
  | "AVAILABILITY_NO"
  | "AVAILABILITY_UNKNOWN"
  | "FINAL_CONFIRM_PENDING"
  | "FINAL_YES"
  | "FINAL_NO"
  | "ASSIGNED"
  | "STANDBY"
  | "CANCELED_AFTER_ASSIGNMENT"
  | "ARRIVED"
  | "LATE"
  | "NO_SHOW";

export interface OperatorShift {
  id: string;
  shiftId: string;
  operatorId: string;
  state: OperatorShiftState;
  availabilityMessageId: string | null;
  finalConfirmMessageId: string | null;
  lastInboundMessageSid: string | null;
  responseRaw: string | null;
  responseNormalized: "YES" | "NO" | "UNKNOWN" | null;
  reliabilityScoreSnapshot: number;
  createdAt: string;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  shiftId: string;
  operatorId: string;
  facilityId: string | null;
  slotIndex: number | null;
  status: "ASSIGNED" | "STANDBY" | "CANCELED";
  byEngine: boolean;
  overrideReason: string | null;
  isAchmash: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageLog {
  id: string;
  shiftId: string;
  operatorId: string;
  channel: "WHATSAPP";
  templateType: "AVAILABILITY" | "FINAL_CONFIRM" | "ASSIGNMENT" | "CANCEL_UPDATE";
  twilioMessageSid: string;
  direction: "OUTBOUND" | "INBOUND";
  status:
    | "QUEUED"
    | "SENT"
    | "DELIVERED"
    | "READ"
    | "FAILED"
    | "RECEIVED"
    | "PROCESSED"
    | "DUPLICATE_IGNORED";
  payload: Record<string, unknown>;
  responseNormalized: "YES" | "NO" | "UNKNOWN" | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  id: string;
  actorUid: string;
  actorRole: Role;
  eventType: string;
  targetType: string;
  targetId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  shiftId: string | null;
  createdAt: string;
}

export type PolicyMode = "STRICT" | "FLEX_WITH_APPROVAL";
export type PriorityStrategy =
  | "FIFO"
  | "ROTATION_FAIRNESS"
  | "RELIABILITY_SCORE"
  | "SENIORITY";
export type InsufficientCertifiedPolicy =
  | "DYNAMIC_OPENING"
  | "KEEP_OPEN_BUT_BLOCK"
  | "FLEX_WITH_APPROVAL";

export interface ShiftHeadcountSettings {
  requiredOperatorsTotal: number;
  standbyBuffer: number;
  invitePoolSizeStrategy: "REQUIRED_PLUS_BUFFER" | "MULTIPLIER";
  invitePoolMultiplier: number;
}

export interface FacilityRulesSettings {
  capacityPerFacility: number;
  minCertifiedPerFacility: number;
  maxNonCertifiedPerFacility: number | null;
  facilityActiveForShift: Record<string, boolean>;
}

export interface AssignmentPolicySettings {
  policyMode: PolicyMode;
  priorityStrategy: PriorityStrategy;
  dynamicFacilityOpening: boolean;
  autoRebalanceOnCancel: boolean;
  insufficientCertifiedPolicy: InsufficientCertifiedPolicy;
}

export interface TimingMessagingSettings {
  availabilitySendOffsetDays: number;
  finalConfirmSendOffsetDays: number;
  reminderAfterHours: number;
  responseWindowHours: number;
  messageTemplatesEditable: boolean;
}

export interface ManualOverridesSettings {
  allowManualDragDrop: boolean;
  allowRuleBypassWithReason: boolean;
  bypassAllowedRoles: Role[];
  lockFacilityDuringManualEdit: boolean;
}

export interface MessageTemplateSettings {
  availability: string;
  finalConfirm: string;
  finalAssignment: string;
  cancelUpdateOptional: string;
  yesValues: string[];
  noValues: string[];
}

export interface WeeklyShiftSettings {
  defaultMorningStart: string;
  defaultMorningEnd: string;
  defaultEveningStart: string;
  defaultEveningEnd: string;
  defaultFullDayStart: string;
  defaultFullDayEnd: string;
  autoCreateDay: number;
  autoCreateTime: string;
  defaultShiftsPerDay: 1 | 2;
  defaultMaxOnBreak: number;
}

export interface SettingsPayload {
  shiftHeadcount: ShiftHeadcountSettings;
  facilityRules: FacilityRulesSettings;
  assignmentPolicy: AssignmentPolicySettings;
  timingMessaging: TimingMessagingSettings;
  manualOverrides: ManualOverridesSettings;
  messageTemplates: MessageTemplateSettings;
  weeklyShifts: WeeklyShiftSettings;
}

export type SettingsScope = "GLOBAL" | "PER_SHIFT" | "PER_FACILITY_PER_SHIFT";

export interface SettingsDocument {
  id: string;
  scope: SettingsScope;
  shiftId: string | null;
  facilityId: string | null;
  payload: SettingsPayload;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentValidationResult {
  valid: boolean;
  code:
    | "OK"
    | "FACILITY_FULL"
    | "NON_CERT_REQUIRES_ANCHOR"
    | "MIN_CERTIFIED_BREACH"
    | "DUPLICATE_ASSIGNMENT"
    | "FACILITY_CLOSED"
    | "FORBIDDEN_BY_POLICY";
  message: string;
}

export interface WorkOrderExportRequest {
  shiftId: string;
  format: "XLSX" | "CSV";
  requestedBy: string;
}

/* ─── Weekly Scheduling ─── */

export type WeeklyScheduleStatus =
  | "DRAFT"
  | "AVAILABILITY_SENT"
  | "ASSIGNMENTS_PENDING"
  | "APPROVED"
  | "COMPLETED";

export interface WeeklySchedule {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  status: WeeklyScheduleStatus;
  shiftIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/* ─── Availability Form ─── */

export type AvailabilityChoice = "MORNING" | "EVENING" | "BOTH" | "UNAVAILABLE";

export interface AvailabilityToken {
  id: string;
  operatorId: string;
  weeklyScheduleId: string;
  expiresAt: string;
  submittedAt: string | null;
  createdAt: string;
}

export interface WeeklyAvailabilityResponse {
  id: string;
  operatorId: string;
  weeklyScheduleId: string;
  tokenId: string;
  responses: Record<number, AvailabilityChoice>;
  submittedAt: string;
  updatedAt: string;
}

/* ─── Break Slots (time windows when breaks are allowed) ─── */

export interface BreakSlot {
  id: string;
  startTime: string; // "HH:mm" in Israel timezone
  endTime: string;   // "HH:mm" in Israel timezone
  maxPeople: number; // max concurrent operators on break during this window
}

/* ─── Break Events ─── */

export interface BreakEvent {
  id: string;
  shiftId: string;
  operatorId: string;
  assignmentId: string;
  startedAt: string;
  endedAt: string | null;
  createdAt: string;
}

