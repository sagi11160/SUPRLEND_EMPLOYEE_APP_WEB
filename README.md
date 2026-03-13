# מערכת WEB לשיבוץ עובדים למשמרות

Stack:
1. Firebase Hosting
2. Firebase Auth
3. Cloud Firestore
4. Firebase Cloud Functions
5. Twilio WhatsApp
6. Next.js (UI)

## קבצים מרכזיים

1. אפיון מלא: `docs/PRD_SRS.md`
2. Runbook תפעולי מלא: `docs/RUNBOOK.md`
3. מיפוי כיסוי Use Cases: `docs/USE_CASE_COVERAGE.md`
4. דוח LOC: `docs/LOC_REPORT.md`
5. מנוע שיבוץ: `src/domain/assignment/engine.ts`
6. State Machine: `src/domain/state-machine/operator-shift-machine.ts`
7. Functions Twilio: `functions/src/http/twilio-webhooks.ts`
8. Import XLSX: `scripts/import-operators.ts` + `functions/src/http/import-operators.ts`
9. Work Order Export: `src/services/work-order-export.ts` + `functions/src/http/export-work-order.ts`
10. Rules + Indexes: `firestore.rules`, `firestore.indexes.json`

## הפעלה מקומית

```bash
npm install
cd functions && npm install && cd ..
npm run dev
```

להרצת Firebase emulators:

```bash
npm run emulators
```

## ייבוא עובדים מ-XLSX (סקריפט אדמין)

```bash
npm run import:operators
```

נכתב דוח תחת `docs/import-reports`.

## Seed מתקנים

```bash
npm run seed:facilities
```

## בדיקות

```bash
npm test
```

## דיפלוי

דיפלוי מלא (Hosting + Functions + Rules + Indexes):

```bash
npm run deploy
```

דיפלוי חלקי:

```bash
npm run deploy:web
npm run deploy:functions
npm run deploy:rules
```

## דוח LOC

יצירה/רענון דוח LOC:

```bash
bash scripts/generate-loc-report.sh
```
