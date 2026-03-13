import fs from "fs";
import path from "path";
import XLSX from "xlsx";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { normalizeIsraeliPhoneToE164 } from "../src/services/phone";

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail =
  process.env.FIREBASE_ADMIN_CLIENT_EMAIL ?? process.env.FIREBASE_ADMIN_CLIENT_ID;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId || !clientEmail || !privateKey) {
  throw new Error("Missing Firebase Admin env vars.");
}

if (getApps().length === 0) {
  initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey
    })
  });
}

const db = getFirestore();

type RowReport = {
  rowIndex: number;
  nationalId: string;
  fullName: string;
  status: "IMPORTED" | "UPDATED" | "REJECTED";
  reason: string | null;
};

async function main() {
  const filePath = path.resolve(process.cwd(), "רשימת עובדים מעודכנת - תפעול 2026.xlsx");
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const workbook = XLSX.readFile(filePath);
  const sheet = workbook.Sheets["רשימת עובדים 2026"];
  if (!sheet) {
    throw new Error("Sheet 'רשימת עובדים 2026' not found.");
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    range: 1,
    defval: ""
  });

  const report: RowReport[] = [];
  let imported = 0;
  let updated = 0;
  let rejected = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const rowIndex = i + 3;
    const fullName = String(row["שם מלא"] ?? "").trim();
    const nationalId = String(row["תעודת זהות"] ?? "").trim();
    const phoneRaw = String(row["מספר טלפון"] ?? "").trim();
    const city = String(row["עיר"] ?? "").trim();

    if (!fullName || !nationalId || !phoneRaw) {
      report.push({
        rowIndex,
        nationalId,
        fullName,
        status: "REJECTED",
        reason: "Missing required fields (fullName/nationalId/phoneRaw)."
      });
      rejected += 1;
      continue;
    }

    let phoneE164: string;
    try {
      phoneE164 = normalizeIsraeliPhoneToE164(phoneRaw);
    } catch (error) {
      report.push({
        rowIndex,
        nationalId,
        fullName,
        status: "REJECTED",
        reason: `Phone normalize failed: ${String(error)}`
      });
      rejected += 1;
      continue;
    }

    const existingByNationalId = await db
      .collection("operators")
      .where("nationalId", "==", nationalId)
      .limit(1)
      .get();

    const existingByPhone =
      existingByNationalId.empty
        ? await db.collection("operators").where("phoneE164", "==", phoneE164).limit(1).get()
        : existingByNationalId;

    const payload = {
      fullName,
      nationalId,
      phoneRaw,
      phoneE164,
      city,
      active: true,
      certLevel: 0,
      skills: [],
      reliabilityScore: 50,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    };

    if (existingByPhone.empty) {
      const docRef = db.collection("operators").doc();
      await docRef.set({
        id: docRef.id,
        ...payload
      });
      imported += 1;
      report.push({
        rowIndex,
        nationalId,
        fullName,
        status: "IMPORTED",
        reason: null
      });
      continue;
    }

    const existingDoc = existingByPhone.docs[0];
    await existingDoc.ref.set(
      {
        fullName,
        phoneRaw,
        phoneE164,
        nationalId,
        city,
        active: true,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
    updated += 1;
    report.push({
      rowIndex,
      nationalId,
      fullName,
      status: "UPDATED",
      reason: null
    });
  }

  const summary = {
    imported,
    updated,
    rejected,
    totalRows: rows.length
  };
  const output = { summary, rows: report };

  const reportsDir = path.resolve(process.cwd(), "docs", "import-reports");
  fs.mkdirSync(reportsDir, { recursive: true });
  const reportPath = path.resolve(reportsDir, `operators-import-${Date.now()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(output, null, 2), "utf8");

  console.log(JSON.stringify(output, null, 2));
  console.log(`Report written to ${reportPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

