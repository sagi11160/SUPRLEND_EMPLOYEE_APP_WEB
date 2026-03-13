# הוראות פריסת השרת ל-Google Cloud Run

## שלב 1: התקנת Google Cloud SDK

1. הורד והתקן מ: https://cloud.google.com/sdk/docs/install
2. לאחר ההתקנה, פתח Terminal חדש והרץ:

```bash
gcloud init
```

3. בחר את הפרוייקט `suprlendemployeeappweb`
4. בחר את האזור `me-west1` (ישראל)

## שלב 2: הפעלת APIs נדרשים

הרץ:

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com containerregistry.googleapis.com
```

## שלב 3: בדיקת service-account.json

ודא שיש לך את הקובץ `service-account.json` בתיקיית `server/`.

אם לא, הורד אותו מ:
https://console.firebase.google.com/project/suprlendemployeeappweb/settings/serviceaccounts/adminsdk

לחץ על "Generate new private key" ושמור כ-`service-account.json`

## שלב 4: פריסה ל-Cloud Run

### אופציה א': דרך סקריפט Bash (אם יש Git Bash מותקן)

```bash
cd server
bash deploy.sh
```

### אופציה ב': פקודות ישירות (PowerShell/CMD)

```powershell
cd server

# בניית Docker image
gcloud builds submit --tag gcr.io/suprlendemployeeappweb/shift-manager-server --project suprlendemployeeappweb

# פריסה ל-Cloud Run
gcloud run deploy shift-manager-server `
  --image gcr.io/suprlendemployeeappweb/shift-manager-server `
  --project suprlendemployeeappweb `
  --region me-west1 `
  --platform managed `
  --allow-unauthenticated `
  --memory 1Gi `
  --cpu 1 `
  --min-instances 1 `
  --max-instances 1 `
  --timeout 300 `
  --set-env-vars "FIREBASE_PROJECT_ID=suprlendemployeeappweb,DEFAULT_MANAGER_PHONE=972523243464,ALLOWED_ORIGIN=https://suprlendemployeeappweb.web.app"
```

## שלב 5: קבלת URL של השרת

```bash
gcloud run services describe shift-manager-server --region me-west1 --project suprlendemployeeappweb --format 'value(status.url)'
```

## שלב 6: חיבור WhatsApp

1. פתח את: https://suprlendemployeeappweb.web.app/dashboard
2. עבור לטאב "WhatsApp"
3. לחץ על "Initialize WhatsApp Client"
4. סרוק את ה-QR code עם WhatsApp Web

**חשוב**: ה-session של WhatsApp נשמר ב-Cloud Run עם `min-instances=1`, אז הוא לא יתנתק כל עוד השרת רץ.

## שלב 7: ניטור

- **דאשבורד Cloud Run**: https://console.cloud.google.com/run?project=suprlendemployeeappweb
- **לוגים**: https://console.cloud.google.com/logs?project=suprlendemployeeappweb
- **עלויות**: https://console.cloud.google.com/billing/010ED8-24876C-4FBDD9/reports?project=suprlendemployeeappweb

## פתרון בעיות

### WhatsApp לא מתחבר

1. בדוק לוגים:
```bash
gcloud run logs read shift-manager-server --region me-west1 --project suprlendemployeeappweb --limit 50
```

2. אתחל מחדש את השרת:
```bash
gcloud run services update shift-manager-server --region me-west1 --project suprlendemployeeappweb --clear-env-vars WHATSAPP_SESSION
```

### שגיאות Firestore

ודא ש-service-account.json נכלל ב-Docker image (הוא לא ב-.dockerignore)

### עדכון השרת

פשוט הרץ שוב את deploy.sh או את הפקודות מהשלב 4.
Cloud Run יעדכן אוטומטית את השרת עם zero downtime.

## עלויות משוערות

עם `min-instances=1`:
- **Cloud Run**: ~$8-15/חודש (instance רץ 24/7)
- **Cloud Build**: ~$0-2/חודש (רק בזמן deployment)
- **Container Registry**: ~$0-1/חודש
- **Firestore**: תלוי בשימוש (כנראה Free Tier)

**סה"כ**: ~$10-20/חודש
