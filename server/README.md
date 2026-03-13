# Shift Manager Backend Server

שרת Backend לניהול משמרות - אינטגרציה עם WhatsApp ו-Google Forms.

## התקנה

### 1. התקן תלויות

```bash
cd server
npm install
```

### 2. הגדר משתני סביבה

```bash
cp .env.example .env
```

ערוך את הקובץ `.env` והזן:
- `GOOGLE_CLIENT_ID` - מ-Google Cloud Console
- `GOOGLE_CLIENT_SECRET` - מ-Google Cloud Console
- `MANAGER_PHONE` - מספר הטלפון של המנהל (פורמט: 972XXXXXXXXX)

### 3. קבל Google OAuth Credentials

1. עבור ל-[Google Cloud Console](https://console.cloud.google.com/)
2. צור פרויקט חדש או בחר קיים
3. הפעל את Google Forms API:
   - APIs & Services → Library → חפש "Google Forms API" → Enable
4. צור OAuth 2.0 credentials:
   - APIs & Services → Credentials → Create Credentials → OAuth client ID
   - Application type: Web application
   - Authorized redirect URIs: `http://localhost:3001/api/forms/callback`
5. העתק את Client ID ו-Client Secret לקובץ `.env`

## הפעלה

### מצב פיתוח
```bash
npm run dev
```

### מצב ייצור
```bash
npm run build
npm start
```

## API Endpoints

### WhatsApp

| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/whatsapp/qr` | קבל QR code לסריקה |
| GET | `/api/whatsapp/status` | בדוק סטטוס חיבור |
| POST | `/api/whatsapp/send` | שלח הודעה |
| POST | `/api/whatsapp/schedule` | תזמן הודעה |
| POST | `/api/whatsapp/disconnect` | התנתק |

### Google Forms

| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/forms/auth-url` | קבל URL לאימות Google |
| GET | `/api/forms/callback` | נקודת סיום OAuth |
| GET | `/api/forms/status` | בדוק סטטוס אימות |
| POST | `/api/forms/create` | צור טופס חדש |
| GET | `/api/forms/:formId/responses` | קבל תשובות |

### Messages

| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/messages/templates` | קבל תבניות הודעה |
| POST | `/api/messages/send-bulk` | שלח הודעות לרשימה |
| GET | `/api/messages/scheduled` | קבל הודעות מתוזמנות |
| POST | `/api/messages/preview` | צפה בהודעה עם placeholders |

### Shifts

| Method | Endpoint | תיאור |
|--------|----------|--------|
| POST | `/api/shifts/start-process` | התחל תהליך שיבוץ |
| GET | `/api/shifts/:shiftId/status` | קבל סטטוס משמרת |
| POST | `/api/shifts/:shiftId/assign` | שבץ עובדים |
| POST | `/api/shifts/:shiftId/alert-manager` | שלח התראה למנהל |

## זרימת עבודה

### 1. חיבור WhatsApp

```bash
# קבל QR code
curl http://localhost:3001/api/whatsapp/qr

# סרוק את ה-QR עם הטלפון
# המתן עד שהסטטוס יהיה "connected"
curl http://localhost:3001/api/whatsapp/status
```

### 2. אימות Google

```bash
# קבל URL לאימות
curl http://localhost:3001/api/forms/auth-url

# פתח את ה-URL בדפדפן ואשר גישה
# לאחר האישור, הטוקנים יישמרו אוטומטית
```

### 3. התחלת תהליך שיבוץ

```bash
POST /api/shifts/start-process
{
  "shiftId": "shift_123",
  "shiftDate": "2025-02-15",
  "employees": [
    {"id": "1", "fullName": "ישראל ישראלי", "phoneE164": "972501234567", "certLevel": 1}
  ],
  "totalRequired": 28,
  "certifiedRequired": 5
}
```

## פתרון בעיות

### WhatsApp לא מתחבר
1. ודא ש-Puppeteer מותקן כראוי
2. בדוק שאין חומת אש חוסמת
3. נסה למחוק את התיקייה `whatsapp-session` ולהתחיל מחדש

### Google Forms לא עובד
1. ודא שה-API מופעל ב-Google Cloud Console
2. בדוק שה-redirect URI נכון
3. נסה למחוק את הטוקנים ולבצע OAuth מחדש

## דרישות מערכת

- Node.js 18+
- npm או yarn
- חיבור לאינטרנט
- מסך (ל-Puppeteer) או הגדרת headless
