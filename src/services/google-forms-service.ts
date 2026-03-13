"use client";

import { collection, doc, setDoc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

export interface GoogleFormConfig {
  formId: string;
  formUrl: string;
  shiftId: string;
  createdAt: string;
}

export interface FormResponse {
  responseId: string;
  employeeId: string;
  employeeName: string;
  employeePhone: string;
  answer: "yes" | "no" | "pending";
  respondedAt: string;
}

/**
 * Create a confirmation form for a shift.
 * Calls the server API to create a real Google Form, then stores tracking data in Firestore.
 * Falls back to local Firestore-only tracking if the server is unavailable.
 */
export async function createShiftConfirmationForm(
  shiftId: string,
  shiftDate: string,
  employees: Array<{ id: string; fullName: string; phoneE164: string }>
): Promise<GoogleFormConfig> {
  const { API_BASE } = await import("@/lib/api-config");

  let formId: string;
  let formUrl: string;

  // Try to create a real Google Form via server API
  try {
    const res = await fetch(`${API_BASE}/api/forms/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shiftId, shiftDate, employees: employees.map(e => ({ id: e.id, fullName: e.fullName })) })
    });

    if (res.ok) {
      const data = await res.json();
      formId = data.formId;
      formUrl = data.formUrl;
    } else {
      // Server unavailable or Google not authenticated — use local tracking
      formId = `local_${shiftId}_${Date.now()}`;
      formUrl = "";
    }
  } catch {
    formId = `local_${shiftId}_${Date.now()}`;
    formUrl = "";
  }

  // Store form configuration in Firestore for tracking
  const ref = doc(db, "googleForms", formId);
  await setDoc(ref, {
    id: formId,
    formId,
    formUrl,
    shiftId,
    shiftDate,
    employees: employees.map(e => ({
      id: e.id,
      fullName: e.fullName,
      phoneE164: e.phoneE164,
      responded: false,
      answer: "pending"
    })),
    createdAt: new Date().toISOString()
  });

  return { formId, formUrl, shiftId, createdAt: new Date().toISOString() };
}

/**
 * Get form configuration
 */
export async function getFormConfig(formId: string): Promise<GoogleFormConfig | null> {
  const ref = doc(db, "googleForms", formId);
  const snap = await getDoc(ref);

  if (!snap.exists()) return null;

  return snap.data() as GoogleFormConfig;
}

/**
 * Get form for a shift
 */
export async function getFormForShift(shiftId: string): Promise<GoogleFormConfig | null> {
  const q = query(
    collection(db, "googleForms"),
    where("shiftId", "==", shiftId)
  );

  const snap = await getDocs(q);

  if (snap.empty) return null;

  return snap.docs[0].data() as GoogleFormConfig;
}

/**
 * Generate pre-filled form URL for an employee
 */
export function generatePrefilledFormUrl(
  formUrl: string,
  employeeId: string,
  employeeName: string
): string {
  const separator = formUrl.includes("?") ? "&" : "?";
  return `${formUrl}${separator}employee_name=${encodeURIComponent(employeeName)}&employee_id=${employeeId}`;
}

/**
 * Record a form response from an employee
 */
export async function recordFormResponse(
  formId: string,
  employeeId: string,
  answer: "yes" | "no"
): Promise<void> {
  const ref = doc(db, "googleForms", formId);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    throw new Error("Form not found");
  }

  const data = snap.data();
  const employees = data.employees || [];

  // Update the employee's response
  const updatedEmployees = employees.map((e: any) => {
    if (e.id === employeeId) {
      return {
        ...e,
        responded: true,
        answer,
        respondedAt: new Date().toISOString()
      };
    }
    return e;
  });

  await setDoc(ref, {
    ...data,
    employees: updatedEmployees,
    updatedAt: new Date().toISOString()
  }, { merge: true });

  // Also save to responses collection
  const responseId = `${formId}_${employeeId}`;
  const responseRef = doc(db, "formResponses", responseId);

  const employee = employees.find((e: any) => e.id === employeeId);

  await setDoc(responseRef, {
    id: responseId,
    formId,
    shiftId: data.shiftId,
    employeeId,
    employeeName: employee?.fullName || "",
    employeePhone: employee?.phoneE164 || "",
    answer,
    respondedAt: new Date().toISOString()
  });
}

/**
 * Get all responses for a form
 */
export async function getFormResponses(formId: string): Promise<FormResponse[]> {
  const q = query(
    collection(db, "formResponses"),
    where("formId", "==", formId)
  );

  const snap = await getDocs(q);
  return snap.docs.map(d => d.data() as FormResponse);
}

/**
 * Get response summary for a shift
 */
export async function getShiftResponseSummary(shiftId: string): Promise<{
  total: number;
  yes: number;
  no: number;
  pending: number;
  certifiedYes: number;
  certifiedTotal: number;
}> {
  const formConfig = await getFormForShift(shiftId);

  if (!formConfig) {
    return { total: 0, yes: 0, no: 0, pending: 0, certifiedYes: 0, certifiedTotal: 0 };
  }

  const ref = doc(db, "googleForms", formConfig.formId);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    return { total: 0, yes: 0, no: 0, pending: 0, certifiedYes: 0, certifiedTotal: 0 };
  }

  const data = snap.data();
  const employees = data.employees || [];

  // Fetch operators to resolve certification status
  const employeeIds = employees.map((e: any) => e.id).filter(Boolean);
  const certifiedSet = new Set<string>();

  // Firestore 'in' queries support max 30 items per batch
  for (let i = 0; i < employeeIds.length; i += 30) {
    const batch = employeeIds.slice(i, i + 30);
    const opQuery = query(
      collection(db, "operators"),
      where("__name__", "in", batch)
    );
    const opSnap = await getDocs(opQuery);
    for (const opDoc of opSnap.docs) {
      const opData = opDoc.data();
      if (opData.certLevel && opData.certLevel >= 1) {
        certifiedSet.add(opDoc.id);
      }
    }
  }

  let yes = 0;
  let no = 0;
  let pending = 0;
  let certifiedYes = 0;
  let certifiedTotal = certifiedSet.size;

  for (const e of employees) {
    if (e.answer === "yes") {
      yes++;
      if (certifiedSet.has(e.id)) certifiedYes++;
    } else if (e.answer === "no") {
      no++;
    } else {
      pending++;
    }
  }

  return {
    total: employees.length,
    yes,
    no,
    pending,
    certifiedYes,
    certifiedTotal
  };
}

/**
 * Check if enough employees have confirmed
 */
export async function checkShiftCapacity(
  shiftId: string,
  requiredTotal: number,
  requiredCertified: number
): Promise<{
  hasEnoughTotal: boolean;
  hasEnoughCertified: boolean;
  confirmedCount: number;
  certifiedCount: number;
  missingTotal: number;
  missingCertified: number;
}> {
  const summary = await getShiftResponseSummary(shiftId);

  return {
    hasEnoughTotal: summary.yes >= requiredTotal,
    hasEnoughCertified: summary.certifiedYes >= requiredCertified,
    confirmedCount: summary.yes,
    certifiedCount: summary.certifiedYes,
    missingTotal: Math.max(0, requiredTotal - summary.yes),
    missingCertified: Math.max(0, requiredCertified - summary.certifiedYes)
  };
}
