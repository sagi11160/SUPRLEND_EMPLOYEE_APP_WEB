# Use Case Coverage Matrix

This document maps core use-cases to implemented files and runtime flows.

Legend:

1. `Implemented` means code exists and is wired to active runtime paths.
2. `Manual/Auto` indicates whether execution is user-triggered, scheduler-triggered, or webhook-triggered.

## A. Users and RBAC

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-A1 Login | Implemented | Manual | `src/app/login/page.tsx`, `src/services/client-auth.ts`, `src/components/auth/AuthGate.tsx` |
| UC-A2 User role management | Implemented | Manual | `src/components/users/UsersPanel.tsx`, `src/services/callables.ts`, `functions/src/http/rbac-admin.ts` |
| UC-K4 Audit view | Implemented | Manual + Realtime | `src/components/audit/AuditPanel.tsx`, `functions/src/services/audit.ts`, `firestore.rules` |

## B. Configurations / Overrides

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-B1 Global settings | Implemented | Manual | `src/components/settings/SettingsPanel.tsx`, `src/services/client-settings.ts` |
| UC-B2 Shift override | Implemented | Manual | `src/components/settings/SettingsPanel.tsx`, `functions/src/services/settings.ts` |
| UC-B3 Facility-in-shift override | Implemented | Manual | `src/components/settings/SettingsPanel.tsx`, `functions/src/services/settings.ts` |

Resolution hierarchy:

1. `GLOBAL`
2. `PER_SHIFT`
3. `PER_FACILITY_PER_SHIFT`

Implemented in:

1. `src/domain/settings/resolve-settings.ts`
2. `functions/src/services/settings.ts`

## C. Facilities

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-C1 Facility seed | Implemented | Manual script | `scripts/seed-facilities.ts`, `src/data/facilities-seed.ts` |
| UC-C2 Facility management | Implemented | Manual | `src/components/facilities/FacilitiesPanel.tsx`, `src/services/client-facilities.ts` |

## D. Operators (Repository + Qualification)

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-D1 Import from Excel | Implemented | Manual (UI + callable + script) | `src/components/operators/ImportOperatorsPanel.tsx`, `functions/src/http/import-operators.ts`, `scripts/import-operators.ts` |
| UC-D2 Add manually | Implemented | Manual | `src/components/operators/OperatorsPanel.tsx`, `src/services/client-operators.ts` |
| UC-D3 Update cert level / skills basis | Implemented | Manual | `src/components/operators/OperatorsPanel.tsx`, `src/services/client-operators.ts` |
| UC-D4 Disable operator | Implemented | Manual | `src/components/operators/OperatorsPanel.tsx`, `src/services/client-operators.ts` |

## E. Shift + Messaging (Availability / Final Confirm)

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-E1 Create shift | Implemented | Manual callable | `src/components/shifts/ShiftsPanel.tsx`, `functions/src/http/shift-admin.ts` |
| UC-E2 Required + standby config | Implemented | Manual settings | `src/components/settings/SettingsPanel.tsx`, `functions/src/services/settings.ts` |
| UC-E3 Open availability window | Implemented | Scheduled | `functions/src/jobs/scheduled-messages.ts` |
| UC-E4 Send availability WA1 | Implemented | Scheduled | `functions/src/jobs/scheduled-messages.ts`, `functions/src/services/twilio.ts` |
| UC-E5 Handle availability reply | Implemented | Webhook | `functions/src/http/twilio-webhooks.ts`, `functions/src/services/inbound-processing.ts` |
| UC-E6 Availability reminder | Implemented | Scheduled | `functions/src/jobs/scheduled-messages.ts` |
| UC-E7 Close availability window | Implemented | Scheduled | `functions/src/jobs/scheduled-messages.ts` |
| UC-E8 Send final confirm WA2 | Implemented | Scheduled | `functions/src/jobs/scheduled-messages.ts`, `functions/src/services/twilio.ts` |
| UC-E9 Handle final confirm reply | Implemented | Webhook | `functions/src/http/twilio-webhooks.ts` |

Reliability mechanisms in this flow:

1. Inbound idempotency by `MessageSid` via `functions/src/services/idempotency.ts`.
2. Retry for outbound WA send via `sendWhatsAppWithRetry` in `functions/src/services/twilio.ts`.
3. Delivery/failed tracking via status callback `twilioStatusCallbackWebhook`.

## F. Automatic Assignment Engine

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-F1 Trigger assignment | Implemented | Manual + Scheduled + Auto trigger | `functions/src/jobs/assignment-job.ts`, `functions/src/jobs/scheduled-messages.ts` |
| UC-F2 Rule-based assignment | Implemented | Engine | `functions/src/services/assignment-engine.ts`, `functions/src/services/rules.ts` |
| UC-F3 Send final assignment WA3 | Implemented | Engine post-process | `functions/src/services/execute-assignment.ts` |
| UC-F4 Auto rebalance | Implemented | Firestore trigger | `functions/src/jobs/auto-rebalance-trigger.ts` |

## G. Realtime Board + Manual Control

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-G1 Realtime board view | Implemented | Realtime snapshot | `src/components/scheduling/SchedulingBoardPanel.tsx`, `src/hooks/useRealtimeCollection.ts` |
| UC-G2 Drag & drop reassignment | Implemented | Manual callable | `src/components/scheduling/SchedulingBoardPanel.tsx`, `functions/src/http/manual-move-assignment.ts` |
| UC-G3 Managed bypass with reason | Implemented | Manual callable | `functions/src/http/manual-move-assignment.ts` |
| UC-G4 Undo/Redo לפעולות | Implemented | Manual | `src/components/scheduling/SchedulingBoardPanel.tsx`, `functions/src/http/manual-move-assignment.ts` |
| UC-G5 Qualification awareness in board | Implemented | UI + rule validation | `src/components/scheduling/SchedulingBoardPanel.tsx`, `functions/src/services/rules.ts` |

Implementation note:

1. Undo/Redo is executed as real server-side move commands (not local visual-only changes), and each operation is audited.

## H. Work Order + Export

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-H1 Show work order | Implemented | Manual + Realtime | `src/components/work-order/WorkOrderPanel.tsx` |
| UC-H2 Export Excel/CSV | Implemented | Manual UI + callable | `src/services/work-order-export.ts`, `functions/src/http/export-work-order.ts` |

## I. Attendance

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-I1 Manual attendance mark | Implemented | Manual callable | `src/components/attendance/AttendancePanel.tsx`, `functions/src/http/shift-admin.ts` |
| UC-I2 QR check-in | Optional / Not implemented | - | - |
| UC-I3 Automatic no-show by time | Implemented | Scheduled | `functions/src/jobs/no-show-job.ts` |

## J. Dashboards and Reporting

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-J1 KPI dashboard | Implemented | Realtime | `src/components/kpi/KpiPanel.tsx` |
| UC-J2 Drilldown + filtering | Implemented | Manual + Realtime | `src/components/kpi/KpiPanel.tsx`, `src/components/audit/AuditPanel.tsx`, `src/components/messages/MessageCenterPanel.tsx` |
| UC-J3 Export reports CSV | Implemented | Manual | `src/services/work-order-export.ts`, `functions/src/http/export-work-order.ts` |

## K. Twilio Integrations + Reliability

| UC | Status | Execution | Primary Files |
|---|---|---|---|
| UC-K1 Incoming webhook | Implemented | Twilio webhook | `functions/src/http/twilio-webhooks.ts` |
| UC-K2 Status callback | Implemented | Twilio callback | `functions/src/http/twilio-webhooks.ts` |
| UC-K3 Retry failed sends | Implemented | Manual callable | `functions/src/http/messages-admin.ts`, `functions/src/services/twilio.ts` |

## Cross-Cutting Requirements Evidence

### Error handling

1. UI try/catch in panels and callables wrappers.
2. Cloud Functions throw explicit `HttpsError` codes.
3. Scheduler jobs guard each shift iteration with error logging.

### Idempotency

1. Incoming WA processing gate in `functions/src/services/inbound-processing.ts`.
2. Outbound template send dedupe in `functions/src/services/execute-assignment.ts` and `functions/src/jobs/scheduled-messages.ts`.

### Validation

1. Client-side Zod schemas in `src/domain/validation/schemas.ts`.
2. Function-level argument checks in HTTP/callable handlers.
3. Rule-level assignment validation in domain and functions layers.

### RBAC

1. Firestore rules in `firestore.rules`.
2. Callable role checks in functions handlers.
3. UI tab/feature gating in `src/components/DashboardApp.tsx` + `src/domain/rbac/permissions.ts`.

### Audit log

1. Central writer `functions/src/services/audit.ts`.
2. Event writes in shift/user/message/manual-move/no-show flows.
3. Realtime visualization in `src/components/audit/AuditPanel.tsx`.

### Realtime updates

1. Shared hook `src/hooks/useRealtimeCollection.ts`.
2. Board/KPI/Audit/Messages/Attendance panels stream Firestore snapshots.
