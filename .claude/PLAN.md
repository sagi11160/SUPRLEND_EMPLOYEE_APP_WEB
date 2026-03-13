# תוכנית יישום — שינויים במערכת Suprlend

## החלטות עיצוב (מהתשובות)
- טופס זמינות: קישור לדף Web (Next.js) עם token ייחודי לכל עובד
- אחמ"שים: רישום + כלל עסקי (לא ניתן לאשר משמרת ללא אחמ"ש)
- הפסקות: לוח זמנים הפסקות (חלונות זמן מוגדרים)
- באגים: אחרי הפיצ'רים

---

## שלב 1 — יצירת משמרות שבועיות אוטומטית (כל יום שלישי)

### Backend
- `server/src/services/scheduler-service.ts` — מימוש `checkWeeklyShiftCreation()`:
  - בודק כל שעה אם היום שלישי ולא נוצרו משמרות לשבוע הבא
  - יוצר `WeeklySchedule` doc עם תצורת משמרות לכל יום (א'-ש')
  - יוצר `Shift` docs (בוקר/ערב/שתיהם) לפי config
- `server/src/routes/shifts.ts` — endpoint לעדכון config יומי (1/2 משמרות)

### Frontend
- `src/components/shifts/ShiftsPanel.tsx` — הוספת:
  - כרטיס "לוח שבועי" עם משמרות מקובצות לפי יום
  - כפתור "מחק משמרת" לכל משמרת
  - כפתור "מחק שבוע" לכל לוח שבועי
  - toggle: בוקר / ערב / שניהם / ללא — לכל יום

---

## שלב 2 — טופס זמינות שבועי

### Backend
- `server/src/services/scheduler-service.ts` — שליחת לינקים כל יום שלישי
- חדש: `server/src/routes/availability.ts` — CRUD על availability responses
- Firestore: `availabilityTokens`, `weeklyAvailabilityResponses` collections

### Frontend (דף ציבורי לעובדים)
- חדש: `src/app/availability/[token]/page.tsx` — דף טופס לעובדים
  - מציג את כל משמרות השבוע
  - לכל משמרת: בוקר / ערב / שניהם / לא זמין
  - שליחת הטופס → שמירה ב-Firestore

### Dashboard
- `src/components/response-status/ResponseStatusPanel.tsx` — הצגת מי ענה/לא ענה

---

## שלב 3 — זרימת אישור מנהל

### Backend (כבר קיים חלקית)
- `/api/shifts/:shiftId/approve` — כבר קיים, שולח הודעות ללא שם מתקן
- ✅ לוודא שאחרי auto-assignment → תמיד PENDING_APPROVAL (לא PUBLISHED)

### Frontend
- `src/components/scheduling/SchedulingBoardPanel.tsx` — כפתור "אשר משמרת"
- הצגת assignments בלי שם מתקן בהודעות

---

## שלב 4 — אחמ"שים

### Domain
- `src/types/domain.ts` — הוספת `AchmashAssignment` type
- Firestore: `achmashAssignments` collection

### Backend
- כלל עסקי: לא ניתן לאשר משמרת (`/approve`) ללא אחמ"ש מוגדר
- `server/src/routes/shifts.ts` — endpoint לשיבוץ/ביטול אחמ"ש

### Frontend
- `src/components/scheduling/SchedulingBoardPanel.tsx` — סקציית אחמ"שים
  - רשימת עובדים עם `canBeAchmash=true`
  - הקצאת אחמ"ש למשמרת
- `src/components/operators/OperatorsPanel.tsx` — סימון "יכול להיות אחמ"ש"

---

## שלב 5 — הפסקות עם לוח זמנים

### Domain
- `src/types/domain.ts` — הוספת `BreakSlot` type (חלון זמן + max אנשים)
- Shift: הוספת `breakSlots: BreakSlot[]`

### Backend
- שמירת break slots בשיבוץ
- בדיקה בעת התחלת הפסקה: האם חלון זמן קיים? האם לא עבר ה-max?

### Frontend
- `src/components/scheduling/SchedulingBoardPanel.tsx` — הפסקות:
  - הגדרת חלונות זמן
  - מי בהפסקה כרגע
  - מניעת הפסקה מעל המקסימום
- `src/components/settings/SettingsPanel.tsx` — הגדרת הפסקות default

---

## שלב 6 — תיקון 10 הבאגים הקריטיים (אחרי הפיצ'רים)
1. JWT Secret — throw אם חסר
2. Firestore rules — הגבלה לפי collection
3. PENDING_APPROVAL חסר ב-Zod
4. status:"ACTIVE" ← תקן ל-"ASSIGNED"/"STANDBY"
5. idempotency ב-start-process
6. success:true עם 0 עובדים — תקן
7. איחוד 3 מנועי שיבוץ
8. state machine בצד שרת
9. הודעות מתוזמנות ב-Firestore (לא בזיכרון)
10. כיסוי טסטים למכונת state
