# Runbook: Shift Assignment System (Firebase + Twilio WhatsApp)

## 1. Scope

This runbook covers end-to-end operation of:

1. Web frontend (Next.js static export) on Firebase Hosting.
2. Firebase Auth + Firestore + Security Rules + Firestore Indexes.
3. Firebase Cloud Functions (TypeScript).
4. Twilio WhatsApp inbound webhook + status callback.
5. Assignment engine + realtime board + manual overrides + audit.

## 2. Prerequisites

Install these tools before running local or production workflows:

1. Node.js `20.x` (Functions runtime target).
2. npm `>=10`.
3. Firebase CLI (`firebase-tools`) installed globally.
4. Java (for Firestore emulator).
5. Twilio account with WhatsApp-enabled sender.

Verify versions:

```bash
node -v
npm -v
firebase --version
java -version
```

## 3. Required ENV Variables

Create `.env.local` from `.env.example`:

```bash
cp .env.example .env.local
```

Set values:

1. Firebase Web SDK (`NEXT_PUBLIC_FIREBASE_*`).
2. Twilio server vars:
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_NUMBER`, `TWILIO_STATUS_CALLBACK_URL`.
3. Firebase Admin vars (for scripts and server-side tooling):
`FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`.

Important:

1. `FIREBASE_ADMIN_PRIVATE_KEY` must keep `\n` escapes if injected as a single-line environment value.
2. `TWILIO_WHATSAPP_NUMBER` format: `whatsapp:+1415xxxxxxx`.

## 4. Install Dependencies

From repo root:

```bash
npm install
npm --prefix functions install
```

## 5. Local Development

### 5.1 Run Web App (Next dev)

```bash
npm run dev
```

App URL:

`http://localhost:3000`

### 5.2 Run Firebase Emulators (Firestore/Functions/Auth/Hosting)

Use the all-in-one command:

```bash
npm run emulators
```

Or explicit:

```bash
firebase emulators:start --only firestore,functions,auth,hosting
```

### 5.3 Serve static hosting build locally (recommended pre-deploy check)

```bash
npm run build:web
firebase emulators:start --only hosting
```

This validates `firebase.json` hosting behavior and SPA fallback.

## 6. Seed and Import Data

### 6.1 Seed facilities

```bash
npm run seed:facilities
```

### 6.2 Import operators from XLSX

CLI import:

```bash
npm run import:operators
```

UI import:

1. Login as `ADMIN`.
2. Go to Operators tab.
3. Upload `.xlsx` in "ייבוא עובדים מאקסל".

Cloud Function endpoint used:

`importOperatorsFromXlsx`

## 7. Twilio WhatsApp Webhook Setup

## 7.1 Production endpoints

After deploy, use these functions URLs:

1. Inbound webhook:
`https://us-central1-<PROJECT_ID>.cloudfunctions.net/twilioIncomingWebhook`
2. Status callback:
`https://us-central1-<PROJECT_ID>.cloudfunctions.net/twilioStatusCallbackWebhook`

Configure both in Twilio Console:

1. Sandbox/WhatsApp sender incoming webhook -> inbound URL.
2. Status callback URL -> callback URL.
3. HTTP method -> `POST`.

## 7.2 Local testing with tunnel

Expose local emulator function URLs using a tunneling tool (for example `ngrok`), then configure Twilio to the tunnel URL.

Examples of emulator endpoint paths:

1. `/your-project/us-central1/twilioIncomingWebhook`
2. `/your-project/us-central1/twilioStatusCallbackWebhook`

## 8. Core End-to-End Flows (Smoke Tests)

## 8.1 Auth + RBAC

1. Login with `ADMIN`, verify tabs include Users/Audit/Messages.
2. Login with `VIEWER`, verify only Board/WorkOrder/KPI tabs appear.
3. Ensure restricted actions return permission errors if invoked without rights.

## 8.2 Shift creation to assignment

1. Open Shifts tab.
2. Create shift via `createShift` callable.
3. Select the shift in header selector.
4. Trigger assignment with "הרץ שיבוץ" (`runAssignmentJob` callable).
5. Confirm records in `assignments` and status `PUBLISHED`.

## 8.3 Availability/Final confirm WA flow

1. Scheduler sends availability and final confirm (or trigger by date/time conditions).
2. Incoming Twilio reply reaches `twilioIncomingWebhook`.
3. `operatorShifts.state` changes according to normalized reply.
4. `messageLogs` contains inbound/outbound entries.
5. For duplicate `MessageSid`, idempotency prevents double processing.

## 8.4 Manual override + audit

1. In Board tab (ADMIN/MANAGER), drag operator between facilities.
2. If policy requires reason/bypass, provide reason.
3. Verify assignment update.
4. Verify audit rows in `auditEvents`.

## 8.5 Attendance / no-show

1. Mark ARRIVED/LATE/NO_SHOW in Attendance tab.
2. Verify `operatorShifts` state update.
3. For NO_SHOW, verify assignment cancellation.
4. Scheduler `markNoShowByTime` auto-marks after grace window.

## 8.6 Export work order

1. Open Work Order tab.
2. Export CSV and XLSX from UI.
3. Optionally run callable `exportWorkOrder` and verify signed URL download.

## 9. Automated Tests

Run full Jest suite:

```bash
npm test
```

Coverage run:

```bash
npm run test:coverage
```

## 10. Build and Deploy

### 10.1 Full deploy (Hosting + Functions + Rules + Indexes)

```bash
npm run deploy
```

Equivalent Firebase CLI:

```bash
firebase deploy
```

### 10.2 Partial deploys

Hosting only:

```bash
npm run deploy:web
firebase deploy --only hosting
```

Functions only:

```bash
npm run deploy:functions
firebase deploy --only functions
```

Rules + indexes only:

```bash
npm run deploy:rules
firebase deploy --only firestore:rules,firestore:indexes
```

## 11. Post-Deploy Verification

After each production deployment:

1. Open Hosting URL and verify login + dashboard loads.
2. Check callable functions (`createShift`, `runAssignmentJob`, `manualMoveAssignment`).
3. Send test WA message and verify inbound webhook logs.
4. Check status callback updates for sent message.
5. Verify Firestore rules/indexes deployed without errors.

## 12. Troubleshooting

1. `permission-denied` on callable:
check Firebase Auth custom claim `role`.
2. Query index errors:
deploy `firestore.indexes.json`.
3. Twilio signature validation fails:
verify exact webhook URL and `TWILIO_AUTH_TOKEN`.
4. WA messages not sent:
verify `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_NUMBER`.
5. Frontend blank after hosting deploy:
run `npm run build:web` before deploy and confirm `out/` artifacts.

## 13. Operational Notes

1. Assignment and messaging flows are stateful and audit-driven; avoid manual document edits in production.
2. All schedule-driven jobs run in `us-central1` with timezone `Asia/Jerusalem`.
3. Keep least-privilege role model:
`ADMIN` for identity/role management, `MANAGER` for operations, `VIEWER` for read-only dashboards.
