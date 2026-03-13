"use client";

import * as XLSX from "xlsx";
import {
  createShift as fsCreateShift,
  setShiftStatus as fsSetShiftStatus,
  deleteShift as fsDeleteShift,
  updateShift as fsUpdateShift,
  markAttendance as fsMarkAttendance,
  setUserRole as fsSetUserRole,
  createUser as fsCreateUser,
  deleteUser as fsDeleteUser,
  manualMoveAssignment as fsManualMoveAssignment,
  importOperators as fsImportOperators,
  retryFailedMessages as fsRetryFailedMessages,
  runAssignment as fsRunAssignment,
  exportWorkOrder as fsExportWorkOrder
} from "./firestore-client-ops";

// These functions now use direct Firestore operations instead of Cloud Functions

export async function callSetUserRole(uid: string, role: "ADMIN" | "MANAGER" | "VIEWER"): Promise<void> {
  await fsSetUserRole(uid, role);
}

export async function callCreateUser(input: {
  email: string;
  fullName: string;
  role: "ADMIN" | "MANAGER" | "VIEWER";
}): Promise<string> {
  return await fsCreateUser(input);
}

export async function callDeleteUser(uid: string): Promise<void> {
  await fsDeleteUser(uid);
}

export async function callCreateShift(input: {
  title: string;
  startAt: string;
  endAt: string;
  timezone?: string;
}): Promise<{ shiftId: string }> {
  return await fsCreateShift(input);
}

export async function callSetShiftStatus(shiftId: string, status: string): Promise<void> {
  await fsSetShiftStatus(shiftId, status);
}

export async function callDeleteShift(shiftId: string): Promise<void> {
  await fsDeleteShift(shiftId);
}

export async function callUpdateShift(shiftId: string, patch: { title?: string }): Promise<void> {
  await fsUpdateShift(shiftId, patch);
}

export async function callRunAssignment(shiftId: string): Promise<{
  assigned: number;
  standby: number;
  violations: string[];
}> {
  return await fsRunAssignment(shiftId);
}

export async function callManualMoveAssignment(input: {
  shiftId: string;
  operatorId: string;
  toFacilityId: string | null;
  reason: string | null;
}): Promise<void> {
  await fsManualMoveAssignment(input);
}

export async function callMarkAttendance(
  shiftId: string,
  operatorId: string,
  attendance: "ARRIVED" | "LATE" | "NO_SHOW"
): Promise<void> {
  await fsMarkAttendance(shiftId, operatorId, attendance);
}

export async function callExportWorkOrder(
  shiftId: string,
  format: "XLSX" | "CSV"
): Promise<{ downloadUrl: string }> {
  return await fsExportWorkOrder(shiftId, format);
}

export async function callRetryFailedMessages(shiftId: string): Promise<{
  retried: number;
  success: number;
  errors: string[];
}> {
  return await fsRetryFailedMessages(shiftId);
}

/**
 * Parse XLSX file and import operators to Firestore
 */
export async function callImportOperatorsFromXlsx(fileBase64: string, fileName: string): Promise<{
  imported: number;
  updated: number;
  rejected: number;
  rejectedRows: Array<{ rowIndex: number; reason: string }>;
}> {
  console.log("Import called for:", fileName);

  try {
    // Decode base64 to binary
    const binaryString = atob(fileBase64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // Parse workbook
    const workbook = XLSX.read(bytes, { type: "array" });

    // Find the correct sheet
    let sheetName = workbook.SheetNames.find(name =>
      name.includes("עובדים") ||
      name.includes("employees") ||
      name === "Sheet1" ||
      name === "גיליון1"
    );

    if (!sheetName) {
      sheetName = workbook.SheetNames[0];
    }

    const sheet = workbook.Sheets[sheetName];

    // Convert to JSON with header row detection
    // The file has headers at row 3 (index 2)
    const rawData = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: ""
    }) as string[][];

    // Find header row (look for "שם מלא" or "fullName")
    let headerRowIndex = -1;
    for (let i = 0; i < Math.min(10, rawData.length); i++) {
      const row = rawData[i];
      if (row && row.some(cell =>
        String(cell).includes("שם מלא") ||
        String(cell).includes("fullName") ||
        String(cell).includes("שם") ||
        String(cell).toLowerCase().includes("name")
      )) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      return {
        imported: 0,
        updated: 0,
        rejected: 1,
        rejectedRows: [{ rowIndex: 0, reason: "לא נמצאה שורת כותרות. ודא שהקובץ מכיל עמודות 'שם מלא' ו'מספר טלפון'" }]
      };
    }

    const headers = rawData[headerRowIndex] as string[];
    const dataRows = rawData.slice(headerRowIndex + 1);

    // Map column indices
    const colMap: Record<string, number> = {};
    headers.forEach((h, i) => {
      const header = String(h).trim();
      if (header.includes("שם מלא") || header.toLowerCase().includes("fullname") || header.toLowerCase() === "name") {
        colMap.fullName = i;
      } else if (header.includes("מספר טלפון") || header.includes("טלפון") || header.toLowerCase().includes("phone")) {
        colMap.phone = i;
      } else if (header.includes("עיר") || header.toLowerCase().includes("city")) {
        colMap.city = i;
      } else if (header.includes("הסמכה") || header.toLowerCase().includes("cert")) {
        colMap.certLevel = i;
      }
    });

    // Parse rows into operator objects
    const operators: Array<{
      phone: string;
      name: string;
      city?: string;
      certLevel?: number;
    }> = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      if (!row || row.every(cell => !String(cell).trim())) continue;

      const fullName = colMap.fullName !== undefined ? String(row[colMap.fullName] || "").trim() : "";
      const phone = colMap.phone !== undefined ? String(row[colMap.phone] || "").trim() : "";
      const city = colMap.city !== undefined ? String(row[colMap.city] || "").trim() : "";
      const certRaw = colMap.certLevel !== undefined ? String(row[colMap.certLevel] || "").trim() : "";

      // Parse cert level
      let certLevel = 0;
      if (certRaw) {
        const certLower = certRaw.toLowerCase();
        if (certLower.includes("מתקדם") || certLower.includes("advanced") || certRaw === "2") {
          certLevel = 2;
        } else if (certLower.includes("מוסמך") || certLower.includes("certified") || certRaw === "1") {
          certLevel = 1;
        }
      }

      if (!fullName || !phone) {
        continue; // Skip rows without name or phone
      }

      // Format phone number
      let formattedPhone = phone.replace(/[\s\-\(\)]/g, "");
      if (formattedPhone.startsWith("0")) {
        formattedPhone = "+972" + formattedPhone.substring(1);
      } else if (!formattedPhone.startsWith("+")) {
        formattedPhone = "+972" + formattedPhone;
      }

      operators.push({
        phone: formattedPhone,
        name: fullName,
        city,
        certLevel
      });
    }

    if (operators.length === 0) {
      return {
        imported: 0,
        updated: 0,
        rejected: 1,
        rejectedRows: [{ rowIndex: 0, reason: "לא נמצאו עובדים תקינים בקובץ. ודא שהקובץ מכיל עמודות 'שם מלא' ו'מספר טלפון'" }]
      };
    }

    // Import to Firestore
    return await fsImportOperators(operators);

  } catch (err) {
    console.error("Import error:", err);
    return {
      imported: 0,
      updated: 0,
      rejected: 1,
      rejectedRows: [{
        rowIndex: 0,
        reason: `שגיאה בקריאת הקובץ: ${err instanceof Error ? err.message : String(err)}`
      }]
    };
  }
}
