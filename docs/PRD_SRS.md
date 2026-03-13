# PRD + SRS: מערכת WEB לשיבוץ עובדים למשמרות אוטומטי (Firebase + Twilio WhatsApp)

## 1) הנחות

### הנחות חובה (כי לא סופק ערך סופי)

1. **MUST**: אזור זמן מערכת יוגדר ל-`Asia/Jerusalem`.
2. **MUST**: כל תאריכי משמרת נשמרים ב-UTC אך מוצגים ב-`Asia/Jerusalem`.
3. **MUST**: מזהה תפקיד משתמש מנוהל ב-Custom Claims של Firebase Auth תחת `role`.
4. **MUST**: `Operator` לא נכנס למערכת WEB; כל האינטראקציה שלו דרך WhatsApp בלבד.
5. **MUST**: ערך ברירת מחדל ל-`reliabilityScore` הוא `50` בטווח `0..100`.
6. **MUST**: `certLevel` הוא מספר שלם בלבד בטווח `[0,1,2]`.
7. **MUST**: פלטפורמת ה-UI הראשית היא RTL.

### נתונים חסרים + חלופות מוצעות

1. **נוסחת חישוב `reliabilityScore` לא סופקה**  
חלופות:
1. **חלופה A (מומלצת)**: `YES_ON_TIME` מעלה +2, `FINAL_NO` מוריד -3, `NO_SHOW` מוריד -10.
2. חלופה B: משקל רק ל-30 יום אחרונים.
3. חלופה C: משקל לפי סוג משמרת (רגילה/עומס).

2. **מספר העובדים הנדרש לכל משמרת לא סופק גלובלית**  
חלופות:
1. **חלופה A (מומלצת)**: `requiredOperatorsTotal` נקבע ל-40 כברירת מחדל וניתן override.
2. חלופה B: נגזר אוטומטית מסכום קיבולות מתקנים פעילים.
3. חלופה C: נקבע ידנית לכל משמרת בלבד.

3. **שיטת אישור חריגות (FLEX_WITH_APPROVAL) לא הוגדרה עד הסוף**  
חלופות:
1. **חלופה A (מומלצת)**: אישור מיידי ע"י `ADMIN|MANAGER` עם שדה סיבה חובה.
2. חלופה B: דו-שלבי (`MANAGER` מבקש, `ADMIN` מאשר).
3. חלופה C: חריגה ללא אישור בזמן אמת, אך חסימת publish עד סגירת Audit.

---

## 2) מילון מושגים

1. **Operator**: עובד/מפעיל במשמרות.
2. **Facility**: מתקן בפארק.
3. **Shift**: חלון זמן עבודה מוגדר.
4. **ShiftFacility**: הגדרות מתקן ספציפיות למשמרת (override).
5. **OperatorShift**: סטטוס עובד ביחס למשמרת (state machine מלא).
6. **Assignment**: תוצאת שיבוץ עובד למתקן/Standby.
7. **Anchor**: עובד עם `certLevel>=1` (או לפי `minCertifiedPerFacility`).
8. **STRICT**: אין חריגות בכלל.
9. **FLEX_WITH_APPROVAL**: חריגה אפשרית רק עם אישור + סיבה + Audit.
10. **Idempotency**: מניעת עיבוד כפול של הודעת Twilio לפי `messageSid`.

---

## 3) מסכים ו-UX (כולל Settings "שולט בכל")

### 3.1 מסך Login

1. **MUST**: כניסה עם Firebase Auth (Email/Password).
2. **MUST**: טעינת role מ-claims אחרי login.
3. **MUST**: חסימת גישה למסכים פנימיים ללא Session.

### 3.2 Dashboard ראשי

טאבים:
1. **Operators**  
יכולות:
1. **MUST**: CRUD עובדים.
2. **MUST**: שינוי `certLevel`.
3. **MUST**: הפעלה/השבתה (`active`).
4. **MUST**: חיפוש לפי שם/טלפון/ת"ז.

2. **Scheduling Board (Realtime)**  
יכולות:
1. **MUST**: עמודת Standby + עמודה לכל מתקן פתוח.
2. **MUST**: Drag&Drop.
3. **MUST**: חסימות Drop לפי כללים.
4. **MUST**: Undo/Redo.
5. **MUST**: Override עם סיבה כאשר מותר.

3. **Settings**  
יכולות:
1. **MUST**: עריכת הגדרות ב-3 רמות: `GLOBAL`, `PER_SHIFT`, `PER_FACILITY_PER_SHIFT`.
2. **MUST**: הצגת מקור ערך (Default/Global/Shift/Facility).
3. **MUST**: כל שדה עסקי ניתן לשינוי מה-UI (לפי הרשאות).

4. **Work Order**  
יכולות:
1. **MUST**: תצוגת סידור עבודה לפי מתקנים.
2. **MUST**: יצוא `XLSX` ו-`CSV`.

5. **KPI Dashboard**  
יכולות:
1. **MUST**: מדדי שליחה/תגובה WhatsApp.
2. **MUST**: פערי שיבוץ (חסר עוגן/מתקנים לא מאוישים).
3. **MUST**: מדדי נוכחות.

### 3.3 הרשאות UX

1. `ADMIN`: עריכה מלאה + יבוא/יצוא + חריגות + ניהול הגדרות מלא.
2. `MANAGER`: תפעול שוטף + שינויים + חריגות לפי policy.
3. `VIEWER`: צפייה בלבד.

---

## 4) זרימות תהליך מקצה לקצה

### Flow A: הקמת משמרת עד publish

1. **MUST**: Admin/Manager יוצר Shift.
2. **MUST**: נוצרים מסמכי `shiftFacilities` מכל מתקנים פעילים כברירת מחדל.
3. **MUST**: נטענות הגדרות Effective לפי hierarchy.
4. **MUST**: בשלב `availabilitySendOffsetDays` נשלחות הודעות זמינות.
5. **MUST**: בשלב `finalConfirmSendOffsetDays` נשלחות הודעות וידוא.
6. **MUST**: על בסיס `FINAL_YES` מופעל שיבוץ אוטומטי.
7. **MUST**: ניתן תיקון ידני בלוח Realtime.
8. **MUST**: יצירת Work Order ו-Publish.

### Flow B: תגובת עובד ב-WhatsApp

1. Twilio שולח webhook.
2. המערכת מאמתת חתימה.
3. המערכת מבצעת idempotency לפי `MessageSid`.
4. נעשה parsing ל-YES/NO/UNKNOWN.
5. מתעדכן `operatorShifts.state`.
6. נרשם `messageLogs`.
7. במקרה `UNKNOWN` נרשם חריג ב-Audit.

### Flow C: ביטול ברגע אחרון

1. עובד שהיה `ASSIGNED` שולח `NO` או מסומן `NO_SHOW`.
2. **MUST**: אם `autoRebalanceOnCancel=true` מופעל Auto-Rebalance.
3. **MUST**: ב-STRICT אין שבירת חוקים.
4. **MUST**: אם לא ניתן לתקן, נפתח alert תפעולי.

---

## 5) State Machine + טבלת סטטוסים

### 5.1 מצבים

`NOT_INVITED -> AVAILABILITY_PENDING -> (AVAILABILITY_YES | AVAILABILITY_NO | AVAILABILITY_UNKNOWN) -> FINAL_CONFIRM_PENDING -> (FINAL_YES | FINAL_NO) -> (ASSIGNED | STANDBY) -> (ARRIVED | LATE | NO_SHOW)`  
בנוסף: `CANCELED_AFTER_ASSIGNMENT`.

### 5.2 טבלת מעבר

| From | Event | To | חוק |
|---|---|---|---|
| NOT_INVITED | SEND_AVAILABILITY | AVAILABILITY_PENDING | פתיחת גיוס |
| AVAILABILITY_PENDING | REPLY_YES | AVAILABILITY_YES | parsing yes |
| AVAILABILITY_PENDING | REPLY_NO | AVAILABILITY_NO | parsing no |
| AVAILABILITY_PENDING | REPLY_UNKNOWN | AVAILABILITY_UNKNOWN | חריגה |
| AVAILABILITY_YES | SEND_FINAL_CONFIRM | FINAL_CONFIRM_PENDING | יום לפני |
| FINAL_CONFIRM_PENDING | REPLY_YES | FINAL_YES | כשיר לשיבוץ |
| FINAL_CONFIRM_PENDING | REPLY_NO | FINAL_NO | יוצא מהפול |
| FINAL_YES | ASSIGN | ASSIGNED | שיבוץ |
| ANY_ASSIGNED | MOVE_STANDBY | STANDBY | ידני/אוטומטי |
| ASSIGNED | MARK_ARRIVED | ARRIVED | נוכחות |
| ASSIGNED | MARK_LATE | LATE | איחור |
| ASSIGNED | MARK_NO_SHOW | NO_SHOW | היעדרות |

### 5.3 פסאודו-קוד State Transition

```pseudo
function transition(currentState, event):
  if event not allowed from currentState:
    return error("illegal transition")
  return nextState
```

---

## 6) מנוע הגדרות (מה אפשר לשנות ואיך)

### 6.1 מודל היררכי

1. **MUST**: סדר קדימויות: `GLOBAL < PER_SHIFT < PER_FACILITY_PER_SHIFT`.
2. **MUST**: כל key נשמר עם sourceMap.
3. **MUST**: כל שינוי יוצר AuditEvent.

### 6.2 פסאודו-קוד Resolve

```pseudo
effective = DEFAULT
effective <- merge(effective, GLOBAL.payload)
effective <- merge(effective, PER_SHIFT.payload)
effective <- merge(effective, PER_FACILITY_PER_SHIFT.payload for each facility)
return effective
```

### 6.3 מה configurable (MUST)

1. Shift headcount: `requiredOperatorsTotal`, `standbyBuffer`, `invitePoolSizeStrategy`.
2. Facility rules: `capacityPerFacility`, `minCertifiedPerFacility`, `maxNonCertifiedPerFacility`, `facilityActiveForShift`.
3. Assignment policy: `policyMode`, `priorityStrategy`, `dynamicFacilityOpening`, `autoRebalanceOnCancel`, `insufficientCertifiedPolicy`.
4. Timing/messaging: offsets, windows, reminders, template editability.
5. Manual overrides: dragdrop, bypass, lock facility.

---

## 7) WhatsApp דרך Twilio + Webhooks + Idempotency

### 7.1 Outbound

1. **MUST**: שליחה דרך Twilio Messages API.
2. **MUST**: Retry policy (3 ניסיונות, backoff).
3. **MUST**: Rate-limit אפקטיבי (1 הודעה/שנייה ברירת מחדל scheduler).
4. **MUST**: כל שליחה נרשמת ב-`messageLogs`.

### 7.2 Inbound

1. **MUST**: אימות חתימת Twilio (`X-Twilio-Signature`) בפרודקשן.
2. **MUST**: Idempotency ע"י `messageSid`.
3. **MUST**: parsing לפי `yes_values`/`no_values`.
4. **MUST**: `UNKNOWN_REPLY` נרשם כאירוע Audit.

### 7.3 Status Callback

1. **MUST**: עדכון סטטוס delivered/failed ב-`messageLogs`.
2. **SHOULD**: למדוד SLA של שליחה והגעה.

### 7.4 פסאודו-קוד Inbound

```pseudo
if !verifyTwilioSignature(request): reject 401
if idempotency.exists(messageSid): return 200 duplicate
mark idempotency(messageSid)

operator = findOperatorByPhone(from)
operatorShift = findLatestPendingOperatorShift(operator)
reply = normalize(body, yesValues, noValues)

nextState = transitionBy(reply, operatorShift.state)
update operatorShift(nextState, rawReply, normalizedReply, messageSid)
insert messageLog(direction=INBOUND, status=PROCESSED)
if reply == UNKNOWN: insert auditEvent
```

---

## 8) אלגוריתם שיבוץ + Edge Cases + Auto-Rebalance

### 8.1 חוקים עסקיים (תיאור + פסאודו)

#### Rule R1: ANCHOR_RULE

תיאור מילולי:  
1. **MUST**: בכל מתקן שיש בו עובדים פעילים במשמרת, חייב להיות לפחות עובד `certLevel>=minCertifiedPerFacility`.

פסאודו-קוד:

```pseudo
for facility in openFacilities:
  if assignedCount(facility) > 0:
    assert certifiedCount(facility) >= minCertifiedPerFacility(facility)
```

Acceptance Criteria:
1. כשיש עובד אחד רגיל במתקן וללא מוסמך -> השיבוץ נחסם ב-STRICT.
2. כשהתווסף מוסמך -> השיבוץ מותר.

Test Cases:
1. TC-R1-01: רגיל ראשון למתקן ריק -> FAIL.
2. TC-R1-02: מוסמך ראשון ואז רגיל -> PASS.

#### Rule R2: NON_CERT_REQUIRES_ANCHOR

תיאור מילולי:  
1. **MUST**: עובד `certLevel=0` לא ייכנס למתקן ללא עוגן.

פסאודו-קוד:

```pseudo
if operator.certLevel == 0 and certifiedCount(targetFacility) == 0:
  reject("NON_CERT_REQUIRES_ANCHOR")
```

Acceptance Criteria:
1. Drop של רגיל לעמודה ללא מוסמך נחסם.

Test Cases:
1. TC-R2-01: facility certifiedCount=0 + operator cert=0 -> FAIL.

#### Rule R3: CAPACITY_LIMIT

תיאור מילולי:  
1. **MUST**: לא עוברים את capacity למתקן.

פסאודו-קוד:

```pseudo
if assignedCount(targetFacility) >= capacity(targetFacility):
  reject("FACILITY_FULL")
```

Acceptance Criteria:
1. בשורה החמישית (capacity=5) מותר, שישית נחסמת.

Test Cases:
1. TC-R3-01: occupancy=capacity -> FAIL.

#### Rule R4: NO_DUPLICATE_ASSIGNMENT

תיאור מילולי:  
1. **MUST**: אותו Operator לא ישובץ פעמיים באותה משמרת.

פסאודו-קוד:

```pseudo
if exists assignment where shiftId == currentShift and operatorId == operator.id and status in [ASSIGNED, STANDBY]:
  reject("DUPLICATE_ASSIGNMENT")
```

Acceptance Criteria:
1. גרירה נוספת של אותו עובד למתקן נוסף נחסמת.

Test Cases:
1. TC-R4-01: operator already assigned -> FAIL.

#### Rule R5: INSUFFICIENT_CERTIFIED_POLICY

תיאור מילולי:  
1. **MUST**: כשאין מספיק מוסמכים, המערכת פועלת לפי policy מוגדרת.

פסאודו-קוד:

```pseudo
switch policy:
  DYNAMIC_OPENING:
    openFacilities = firstN(activeFacilities, certifiedOperatorsCount)
  KEEP_OPEN_BUT_BLOCK:
    open all, but block non-certified on facilities without anchor
  FLEX_WITH_APPROVAL:
    allow bypass only with authorized approval + reason + audit
```

Acceptance Criteria:
1. policy משתנה במסך Settings ומשפיעה מיידית על assignment run.

Test Cases:
1. TC-R5-01: DYNAMIC_OPENING סוגר מתקנים ללא עוגן -> PASS.
2. TC-R5-02: KEEP_OPEN_BUT_BLOCK משאיר פתוח אך חוסם רגילים -> PASS.

#### Rule R6: AUTO_REBALANCE_ON_CANCEL

תיאור מילולי:  
1. **MUST**: בביטול `FINAL_NO` או `NO_SHOW` אחרי שיבוץ, יש ניסיון תיקון אוטומטי.

פסאודו-קוד:

```pseudo
on operatorShift.state changed to [FINAL_NO, NO_SHOW, CANCELED_AFTER_ASSIGNMENT]:
  if settings.autoRebalanceOnCancel:
    rerun assignment engine
    keep STRICT constraints if policyMode == STRICT
```

Acceptance Criteria:
1. שינוי state ל-`NO_SHOW` מפעיל ריבלאנס אוטומטי.

Test Cases:
1. TC-R6-01: autoRebalanceOnCancel=true -> assignments recomputed.
2. TC-R6-02: autoRebalanceOnCancel=false -> no recompute.

### 8.2 דוגמת ריצה (3 מתקנים)

קלט:
1. מתקנים: `F1,F2,F3`, capacity=2 כל אחד.
2. עובדים: `C1,C2,C3` (מוסמכים), `N1,N2` (לא מוסמכים).
3. Policy: STRICT + DYNAMIC_OPENING.

תוצאה צפויה:
1. `C1->F1`, `C2->F2`, `C3->F3`.
2. `N1` נכנס למתקן עם anchor פנוי (למשל F1).
3. `N2` נכנס למתקן עם anchor פנוי (למשל F2).
4. אם אין מקום -> Standby.

---

## 9) Drag&Drop + חסימות + Undo/Redo + חריגות עם אישור

### 9.1 חסימות Drop

1. **MUST**: Drop למתקן מלא נחסם.
2. **MUST**: Drop שמפר Anchor Rule נחסם ב-STRICT.
3. **MUST**: Duplicate assignment נחסם.

### 9.2 חריגה עם אישור

1. **MUST**: אם policy=`FLEX_WITH_APPROVAL` ו-`allowRuleBypassWithReason=true`,  
המערכת תציג חלון סיבה ותשמור Audit.
2. **MUST**: אם המשתמש לא מורשה (לפי bypassAllowedRoles), החריגה תיחסם.

### 9.3 Undo/Redo

1. **MUST**: כל פעולה ידנית נשמרת ב-stack.
2. **MUST**: Undo משחזר state קודם (assignment + operatorShift).
3. **SHOULD**: Redo זמין עד פעולה חדשה.

### 9.4 פסאודו-קוד Drop

```pseudo
onDrop(operator, targetFacility):
  validation = validateRules(operator, targetFacility, currentShift, effectiveSettings)
  if validation.pass:
    saveAssignment()
    pushUndo()
  else if settings.policyMode == FLEX_WITH_APPROVAL and userCanBypass():
    reason = promptReason()
    if reason:
      saveAssignment(bypassed=true, reason)
      writeAudit(reason)
      pushUndo()
  else:
    showError(validation.message)
```

---

## 10) Work Order + יצוא XLSX/CSV

### 10.1 תצוגה

1. **MUST**: כותרת תאריך/שעות משמרת.
2. **MUST**: טבלה לפי מתקנים, כל עובד בשורה.
3. **MUST**: עמודת Standby נפרדת.
4. **MUST**: סימון רמת הסמכה (`certLevel`).
5. **SHOULD**: הצגת טלפון/עיר לפי role.

### 10.2 יצוא

1. **MUST**: תמיכה ב-`XLSX` + `CSV`.
2. **MUST**: XLSX עם 2 גיליונות:
1. גיליון 1: "סידור עבודה לפי מתקנים".
2. גיליון 2: "עובדים לפי א-ב + מתקן".
3. **MUST**: עיצוב בסיסי (כותרות מודגשות, גבולות).
4. **MAY**: יצוא צד לקוח או Cloud Function עם URL מאובטח.

### 10.3 פסאודו-קוד יצוא

```pseudo
input: shiftId, format
data = load shift + assignments + operators + facilities
sheet1 = buildByFacilities(data)
sheet2 = buildAlphabetical(data)
if format == XLSX: generateWorkbook(sheet1, sheet2)
if format == CSV: generateCsv(sheet1)
return download
```

---

## 11) Firebase: Firestore Schema + Indexes + Security Rules + Cloud Functions

### 11.1 Collections

1. `operators`
2. `facilities`
3. `shifts`
4. `shiftFacilities`
5. `operatorShifts`
6. `assignments`
7. `messageLogs`
8. `auditEvents`
9. `settings`
10. `idempotency`

### 11.2 סכמות עיקריות

1. **operators**:  
`id, fullName, phoneE164, phoneRaw, nationalId, city, active, certLevel, skills, reliabilityScore, createdAt, updatedAt`
2. **settings**:  
`scope, shiftId, facilityId, payload, active, createdBy, createdAt, updatedAt`
3. **operatorShifts**:  
`shiftId, operatorId, state, responseRaw, responseNormalized, availabilityMessageId, finalConfirmMessageId, ...`

### 11.3 אינדקסים

1. **MUST**: `settings(scope,active)`
2. **MUST**: `settings(scope,shiftId,active)`
3. **MUST**: `settings(scope,shiftId,facilityId,active)`
4. **MUST**: `operatorShifts(shiftId,state,updatedAt desc)`
5. **MUST**: `assignments(shiftId,status,updatedAt desc)`
6. **MUST**: `messageLogs(shiftId,direction,createdAt desc)`

### 11.4 Security Rules (RBAC)

1. **MUST**: `ADMIN/MANAGER/VIEWER` לפי custom claims.
2. **MUST**: Viewer לקריאה בלבד.
3. **MUST**: Manager לעריכה תפעולית.
4. **MUST**: Admin למחיקות/ניהול מלא.
5. **MUST**: `idempotency` חסום לקריאה/כתיבה מצד client.

### 11.5 Cloud Functions

1. `twilioIncomingWebhook` (HTTPS): inbound + signature + idempotency.
2. `twilioStatusCallbackWebhook` (HTTPS): delivery updates.
3. `dispatchScheduledMessages` (Scheduler): שליחת זמינות/וידוא.
4. `runAssignmentJob` (Callable): הפעלת מנוע שיבוץ.
5. `autoRebalanceTrigger` (Firestore Trigger): תיקון אוטומטי בביטול/No-show.
6. `exportWorkOrder` (Callable): יצוא XLSX/CSV ל-Storage signed URL.
7. `importOperatorsFromXlsx` (Callable): import מבוקר + report.

---

## 12) Import XLSX עובדים ל-Firestore

### 12.1 קלט

1. קובץ: `רשימת עובדים מעודכנת - תפעול 2026.xlsx`
2. גיליון: `רשימת עובדים 2026`
3. header row index: 2 (מימוש: range=1 כי index 0-based).
4. mapping:
1. `fullName` <- `"שם מלא"`
2. `nationalId` <- `"תעודת זהות"`
3. `phoneRaw` <- `"מספר טלפון"`
4. `city` <- `"עיר"`

### 12.2 כללי ייבוא

1. **MUST**: שמירת `phoneRaw` בדיוק כפי בקובץ.
2. **MUST**: נרמול `phoneE164` ל-`+972XXXXXXXXX`.
3. **MUST**: dedupe לפי `nationalId`, fallback לפי `phoneE164`.
4. **MUST**: ברירת מחדל `active=true`, `certLevel=0`, `skills=[]`.
5. **MUST**: הפקת דוח:
1. imported count
2. updated count
3. rejected rows + סיבה.

### 12.3 פסאודו-קוד Import

```pseudo
rows = readXlsx(sheetName="רשימת עובדים 2026", headerRow=2)
for row in rows:
  validate required(fullName,nationalId,phoneRaw)
  phoneE164 = normalize(phoneRaw)
  existing = findBy(nationalId) or findBy(phoneE164)
  if exists: update(existing)
  else: insert(new operator with defaults)
  collect report(imported/updated/rejected)
return report
```

---

## 13) Dashboards ו-KPIs

### 13.1 Widgets חובה

1. **MUST**: WhatsApp funnel: sent/delivered/failed/inbound yes/no/unknown.
2. **MUST**: `FINAL_YES`, `ASSIGNED`, `STANDBY`.
3. **MUST**: פערים: חסר עוגן, מתקנים לא מאוישים, עודפים.
4. **MUST**: נוכחות: `ARRIVED/LATE/NO_SHOW`.
5. **SHOULD**: מדד אמינות + השפעה על priority.

### 13.2 יצוא KPI

1. **MUST**: export CSV.

---

## 14) בדיקות ו-Acceptance Criteria

### 14.1 Unit Tests (MUST)

1. State machine transitions חוקיים/לא חוקיים.
2. Rule validation (capacity/anchor/duplicate/policy).
3. Settings resolve hierarchy.
4. WhatsApp parser yes/no/unknown.

### 14.2 Integration Tests (MUST)

1. הרצת מנוע שיבוץ על מספר מתקנים + cert levels.
2. Inbound webhook end-to-end (כולל idempotency).
3. Auto-rebalance trigger on `NO_SHOW`.
4. Export XLSX with two sheets.
5. Import XLSX עם rejected rows.

### 14.3 E2E Tests (SHOULD)

1. יצירת משמרת -> שליחת זמינות -> וידוא -> שיבוץ -> publish.
2. Drag&Drop עם חסימה/חריגה מאושרת.
3. החלפת policy ב-Settings והשפעה מיידית.

### 14.4 Acceptance Criteria גלובליים

1. **MUST**: כל שינוי ידני נרשם ב-`auditEvents`.
2. **MUST**: Realtime board מתעדכן ללא refresh.
3. **MUST**: בהודעות Twilio נכנסות אין עיבוד כפול ל-`messageSid`.
4. **MUST**: ב-STRICT אין הפרת Anchor/Capacity/Duplicate.
5. **MUST**: Work Order מיוצא ל-XLSX/CSV בפורמט קריא.
6. **MUST**: כל שדה הגדרה נגיש ב-Settings לפי role.

---

## 15) סיכונים ותלויות

### 15.1 Twilio/WhatsApp

1. סיכון: מגבלות throughput/Template approval.  
Mitigation: queue + retry + monitor failure codes.
2. סיכון: webhook spoofing.  
Mitigation: signature verification + idempotency store.

### 15.2 Firestore

1. סיכון: contention בעדכונים סימולטניים בלוח.  
Mitigation: transactions + optimistic validation + audit trail.
2. סיכון: missing indexes בזמן scale.  
Mitigation: `firestore.indexes.json` מנוהל מראש.

### 15.3 אבטחה ופרטיות

1. סיכון: דליפת טלפונים/ת"ז ל-Viewer.  
Mitigation: role-aware rendering + rules.
2. סיכון: שימוש לא מורשה בחריגות.  
Mitigation: policy gate + reason חובה + audit.

### 15.4 תפעול

1. סיכון: אי-התאמה בין overrides ברמות שונות.  
Mitigation: sourceMap + effective preview + validation before save.
2. סיכון: איכות נתוני import.  
Mitigation: reject rows report + dedupe strict.

