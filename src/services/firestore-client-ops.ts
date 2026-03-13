"use client";

import { collection, doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, query, where, orderBy, limit, writeBatch, serverTimestamp, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

/**
 * Seed facilities from Superland
 */
export async function seedSuperlandFacilities(): Promise<{ added: number; skipped: number; error?: string }> {
  console.log("Starting seedSuperlandFacilities...");

  const facilities = [
    { name: "בריכת כדורים מינילנד", code: "miniland_balls" },
    { name: "ספינת החלומות", code: "dream_ship" },
    { name: "סקי קוסטר", code: "ski_coaster" },
    { name: "סמבה הלון", code: "samba_balloon" },
    { name: "רכבת הרים לילדים", code: "kids_rollercoaster" },
    { name: "רכבת הרים קומבה", code: "kumba_coaster" },
    { name: "גראנד קניון", code: "grand_canyon" },
    { name: "סחרחרת חיות מעופפות", code: "flying_animals" },
    { name: "מכוניות מתנגשות", code: "bumping_cars" },
    { name: "מיני מכוניות מתנגשות", code: "mini_bumping_cars" },
    { name: "ברבורים באגם", code: "swans_lake" },
    { name: "מתקן מכוניות ענתיקות", code: "antique_cars" },
    { name: "קרוסלה מוזיקאלית", code: "musical_carousel" },
    { name: "קרוסלת ספלים", code: "teacups_carousel" },
    { name: "קרוסלת צבי הנינג'ה", code: "ninja_turtles_carousel" },
    { name: "קרוסלת סוסים", code: "horses_carousel" },
    { name: "מיני גלגל", code: "mini_wheel" },
    { name: "רכבת הפארק - לא בשימוש", code: "park_train_inactive", active: false },
    { name: "נהר הקונגו", code: "congo_river" },
    { name: "מגדלור", code: "lighthouse" },
    { name: "מפלי האימה", code: "horror_falls" },
    { name: "מטוסים", code: "airplanes" },
    { name: "רוקינג טאג", code: "rocking_tug" },
    { name: "רכבל (לא בשימוש)", code: "cable_car_inactive", active: false },
    { name: "גלגל ענק", code: "ferris_wheel" },
    { name: "חביות", code: "barrels" },
    { name: "טייפון", code: "typhoon" },
    { name: "סקייפול", code: "skyfall" }
  ];

  try {
    const batch = writeBatch(db);
    let added = 0;
    let skipped = 0;

    // Check existing facilities
    console.log("Checking existing facilities...");
    const existingSnap = await getDocs(collection(db, "facilities"));
    const existingNames = new Set(existingSnap.docs.map(d => d.data().name));
    console.log(`Found ${existingNames.size} existing facilities`);

    for (const facility of facilities) {
      if (existingNames.has(facility.name)) {
        console.log(`Skipping existing: ${facility.name}`);
        skipped++;
        continue;
      }

      const id = doc(collection(db, "facilities")).id;
      const ref = doc(db, "facilities", id);
      const facilityData = {
        id,
        name: facility.name,
        code: facility.code,
        active: facility.active ?? true,
        defaultCapacity: 3,
        defaultMinCertified: 1,
        defaultMaxNonCertified: 2,
        description: `מתקן ${facility.name} בסופרלנד`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      batch.set(ref, facilityData);
      console.log(`Adding: ${facility.name} (${id})`);
      added++;
    }

    if (added > 0) {
      console.log(`Committing batch with ${added} facilities...`);
      await batch.commit();
      console.log("Batch committed successfully!");
    } else {
      console.log("No new facilities to add");
    }

    return { added, skipped };
  } catch (error) {
    console.error("Error in seedSuperlandFacilities:", error);
    return { added: 0, skipped: 0, error: String(error) };
  }
}

// Helper to generate ID
function generateId() {
  return doc(collection(db, "_")).id;
}

// Helper for current timestamp
function now() {
  return new Date().toISOString();
}

/**
 * Create a new shift with associated shiftFacilities
 */
export async function createShift(input: {
  title: string;
  startAt: string;
  endAt: string;
  timezone?: string;
}): Promise<{ shiftId: string }> {
  const { title, startAt, endAt, timezone = "Asia/Jerusalem" } = input;

  const shiftId = generateId();
  const batch = writeBatch(db);

  // Create shift document
  const shiftRef = doc(db, "shifts", shiftId);
  batch.set(shiftRef, {
    id: shiftId,
    title,
    startAt,
    endAt,
    timezone,
    status: "DRAFT",
    settingsOverrideId: null,
    createdBy: "client",
    createdAt: now(),
    updatedAt: now()
  });

  // Get all active facilities and create shiftFacilities
  const facilitiesQuery = query(collection(db, "facilities"), where("active", "==", true));
  const facilitiesSnap = await getDocs(facilitiesQuery);

  for (const facilityDoc of facilitiesSnap.docs) {
    const f = facilityDoc.data();
    const sfId = generateId();
    const sfRef = doc(db, "shiftFacilities", sfId);
    batch.set(sfRef, {
      id: sfId,
      shiftId,
      facilityId: facilityDoc.id,
      active: true,
      capacityOverride: null,
      minCertifiedOverride: null,
      maxNonCertifiedOverride: null,
      capacity: Number(f.defaultCapacity ?? 5),
      minCertified: Number(f.defaultMinCertified ?? 1),
      maxNonCertified: f.defaultMaxNonCertified ?? null,
      createdAt: now(),
      updatedAt: now()
    });
  }

  await batch.commit();
  return { shiftId };
}

/**
 * Update shift status
 */
export async function setShiftStatus(shiftId: string, status: string): Promise<void> {
  const allowed = [
    "DRAFT",
    "AVAILABILITY_OPEN",
    "FINAL_CONFIRM_OPEN",
    "ASSIGNMENT_IN_PROGRESS",
    "PUBLISHED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELED"
  ];

  if (!allowed.includes(status)) {
    throw new Error(`Invalid status: ${status}`);
  }

  const ref = doc(db, "shifts", shiftId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error("Shift not found");
  }

  await setDoc(ref, { status, updatedAt: now() }, { merge: true });
}

export async function updateShift(shiftId: string, patch: { title?: string; maxOnBreak?: number }): Promise<void> {
  const updates: Record<string, unknown> = { updatedAt: now() };
  if (patch.title !== undefined) updates.title = patch.title.trim();
  if (patch.maxOnBreak !== undefined) updates.maxOnBreak = patch.maxOnBreak;
  await setDoc(doc(db, "shifts", shiftId), updates, { merge: true });
}

export async function deleteShift(shiftId: string): Promise<void> {
  await deleteDoc(doc(db, "shifts", shiftId));
}

/**
 * Mark operator attendance for a shift
 */
export async function markAttendance(
  shiftId: string,
  operatorId: string,
  attendance: "ARRIVED" | "LATE" | "NO_SHOW"
): Promise<void> {
  const allowed = ["ARRIVED", "LATE", "NO_SHOW"];
  if (!allowed.includes(attendance)) {
    throw new Error(`Invalid attendance: ${attendance}`);
  }

  const batch = writeBatch(db);

  // Update operatorShift
  const operatorShiftRef = doc(db, "operatorShifts", `${shiftId}_${operatorId}`);
  batch.set(operatorShiftRef, {
    state: attendance,
    updatedAt: now()
  }, { merge: true });

  // If NO_SHOW, cancel the assignment
  if (attendance === "NO_SHOW") {
    const assignmentsQuery = query(
      collection(db, "assignments"),
      where("shiftId", "==", shiftId),
      where("operatorId", "==", operatorId),
      limit(1)
    );
    const assignmentsSnap = await getDocs(assignmentsQuery);

    if (!assignmentsSnap.empty) {
      const assignmentRef = assignmentsSnap.docs[0].ref;
      batch.set(assignmentRef, {
        status: "CANCELED",
        updatedAt: now(),
        overrideReason: "NO_SHOW"
      }, { merge: true });
    }
  }

  await batch.commit();
}

/**
 * Set user role (stored in users collection)
 */
export async function setUserRole(uid: string, role: "ADMIN" | "MANAGER" | "VIEWER"): Promise<void> {
  const ref = doc(db, "users", uid);
  await setDoc(ref, {
    uid,
    role,
    updatedAt: now()
  }, { merge: true });
}

export async function createUser(input: {
  email: string;
  fullName: string;
  role: "ADMIN" | "MANAGER" | "VIEWER";
}): Promise<string> {
  const id = `user_${Date.now()}`;
  const ref = doc(db, "users", id);
  await setDoc(ref, {
    id,
    uid: id,
    email: input.email.trim(),
    fullName: input.fullName.trim(),
    role: input.role,
    active: true,
    createdAt: now(),
    updatedAt: now()
  });
  return id;
}

export async function deleteUser(uid: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid));
}

/**
 * Manual move assignment
 */
export async function manualMoveAssignment(input: {
  shiftId: string;
  operatorId: string;
  toFacilityId: string | null;
  reason: string | null;
}): Promise<void> {
  const { shiftId, operatorId, toFacilityId, reason } = input;

  // Find existing assignment
  const assignmentsQuery = query(
    collection(db, "assignments"),
    where("shiftId", "==", shiftId),
    where("operatorId", "==", operatorId),
    limit(1)
  );
  const assignmentsSnap = await getDocs(assignmentsQuery);

  const batch = writeBatch(db);

  if (!assignmentsSnap.empty) {
    const assignmentRef = assignmentsSnap.docs[0].ref;
    const existingData = assignmentsSnap.docs[0].data();

    if (toFacilityId === null) {
      // Move to standby
      batch.set(assignmentRef, {
        facilityId: null,
        status: "STANDBY",
        overrideReason: reason,
        updatedAt: now()
      }, { merge: true });
    } else {
      // Move to new facility
      batch.set(assignmentRef, {
        facilityId: toFacilityId,
        status: "ASSIGNED",
        overrideReason: reason,
        updatedAt: now()
      }, { merge: true });
    }
  } else if (toFacilityId) {
    // Create new assignment
    const assignmentId = generateId();
    const assignmentRef = doc(db, "assignments", assignmentId);
    batch.set(assignmentRef, {
      id: assignmentId,
      shiftId,
      operatorId,
      facilityId: toFacilityId,
      slotIndex: null,
      status: "ASSIGNED",
      byEngine: false,
      isAchmash: false,
      overrideReason: reason,
      createdBy: "manual",
      createdAt: now(),
      updatedAt: now()
    });
  }

  // Update operatorShift state to ASSIGNED
  const operatorShiftRef = doc(db, "operatorShifts", `${shiftId}_${operatorId}`);
  batch.set(operatorShiftRef, {
    state: toFacilityId ? "ASSIGNED" : "STANDBY",
    updatedAt: now()
  }, { merge: true });

  await batch.commit();
}

/**
 * Import operators from data array
 */
export async function importOperators(
  operators: Array<{
    phone: string;
    name: string;
    city?: string;
    certLevel?: number;
    reliabilityScore?: number;
  }>
): Promise<{ imported: number; updated: number; rejected: number; rejectedRows: Array<{ rowIndex: number; reason: string }> }> {
  const results = {
    imported: 0,
    updated: 0,
    rejected: 0,
    rejectedRows: [] as Array<{ rowIndex: number; reason: string }>
  };

  // Get existing operators by phoneE164 (in chunks of 10 due to Firestore limit)
  const phones = operators.map(o => o.phone).filter(Boolean);
  const existingByPhone = new Map<string, { id: string; data: any }>();

  for (let i = 0; i < phones.length; i += 10) {
    const chunk = phones.slice(i, i + 10);
    const existingQuery = query(collection(db, "operators"), where("phoneE164", "in", chunk));
    const existingSnap = await getDocs(existingQuery);
    existingSnap.docs.forEach(d => {
      const data = d.data();
      if (data.phoneE164) {
        existingByPhone.set(data.phoneE164, { id: d.id, data });
      }
    });
  }

  // Use batches of 500 (Firestore limit)
  const BATCH_SIZE = 500;
  let currentBatch = writeBatch(db);
  let batchCount = 0;

  for (let i = 0; i < operators.length; i++) {
    const op = operators[i];
    const rowIndex = i + 1;

    // Validation
    if (!op.phone || !op.name) {
      results.rejected++;
      results.rejectedRows.push({ rowIndex, reason: "Missing phone or name" });
      continue;
    }

    const phoneE164 = op.phone.trim();
    const fullName = op.name.trim();

    if (phoneE164.length < 10) {
      results.rejected++;
      results.rejectedRows.push({ rowIndex, reason: "Invalid phone number" });
      continue;
    }

    // Extract local phone (without +972)
    const phoneRaw = phoneE164.replace("+972", "0");

    const existing = existingByPhone.get(phoneE164);
    const operatorId = existing?.id || generateId();
    const ref = doc(db, "operators", operatorId);

    const data = {
      id: operatorId,
      fullName,
      phoneRaw,
      phoneE164,
      city: op.city || "",
      certLevel: op.certLevel ?? 0,
      reliabilityScore: op.reliabilityScore ?? 50,
      active: true,
      skills: [],
      updatedAt: now()
    };

    if (existing) {
      currentBatch.set(ref, data, { merge: true });
      results.updated++;
    } else {
      currentBatch.set(ref, {
        ...data,
        createdAt: now()
      });
      results.imported++;
    }

    batchCount++;

    // Commit batch every 500 operations
    if (batchCount >= BATCH_SIZE) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      batchCount = 0;
    }
  }

  // Commit remaining operations
  if (batchCount > 0) {
    await currentBatch.commit();
  }

  return results;
}

/**
 * Retry failed messages by querying messageLogs for failed entries
 * and re-sending them via the server WhatsApp API.
 */
export async function retryFailedMessages(shiftId: string): Promise<{
  retried: number;
  success: number;
  errors: string[];
}> {
  const { API_BASE } = await import("@/lib/api-config");

  // Find failed message logs for this shift
  const logsQuery = query(
    collection(db, "messageLogs"),
    where("shiftId", "==", shiftId),
    where("status", "==", "FAILED")
  );
  const logsSnap = await getDocs(logsQuery);

  if (logsSnap.empty) {
    return { retried: 0, success: 0, errors: [] };
  }

  let success = 0;
  const errors: string[] = [];

  for (const logDoc of logsSnap.docs) {
    const logData = logDoc.data();
    try {
      const res = await fetch(`${API_BASE}/api/whatsapp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: logData.to || logData.phoneE164,
          message: logData.content || logData.message
        })
      });

      if (res.ok) {
        await updateDoc(doc(db, "messageLogs", logDoc.id), {
          status: "SENT",
          retriedAt: new Date().toISOString()
        });
        success++;
      } else {
        const errData = await res.json().catch(() => ({ error: "Unknown error" }));
        errors.push(`${logData.to}: ${errData.error}`);
      }
    } catch (err) {
      errors.push(`${logData.to}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    retried: logsSnap.size,
    success,
    errors
  };
}

/**
 * Run assignment algorithm client-side
 */
export async function runAssignment(shiftId: string): Promise<{
  assigned: number;
  standby: number;
  violations: string[];
}> {
  // Get shift data
  const shiftRef = doc(db, "shifts", shiftId);
  const shiftSnap = await getDoc(shiftRef);
  if (!shiftSnap.exists()) {
    throw new Error("Shift not found");
  }

  // Get operator shifts for this shift
  const operatorShiftsQuery = query(
    collection(db, "operatorShifts"),
    where("shiftId", "==", shiftId)
  );
  const operatorShiftsSnap = await getDocs(operatorShiftsQuery);

  // Get shift facilities
  const shiftFacilitiesQuery = query(
    collection(db, "shiftFacilities"),
    where("shiftId", "==", shiftId),
    where("active", "==", true)
  );
  const shiftFacilitiesSnap = await getDocs(shiftFacilitiesQuery);

  // Get operators
  const operatorsSnap = await getDocs(collection(db, "operators"));

  // Build maps
  const operatorsMap = new Map<string, any>();
  operatorsSnap.docs.forEach(d => {
    operatorsMap.set(d.id, { id: d.id, ...d.data() });
  });

  const shiftFacilities = shiftFacilitiesSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));

  // Get available operators (AVAILABILITY_YES or FINAL_YES state)
  const availableOperatorShifts = operatorShiftsSnap.docs
    .map(d => ({ id: d.id, ...d.data() } as any))
    .filter(os => os.state === "AVAILABILITY_YES" || os.state === "FINAL_YES");

  const violations: string[] = [];
  const assignments: Array<{ id: string; shiftId: string; operatorId: string; facilityId: string | null; type: string; status: string }> = [];

  // Simple assignment: place certified operators first, then non-certified
  const certified = availableOperatorShifts
    .map(os => ({ ...os, operator: operatorsMap.get(os.operatorId) }))
    .filter(os => os.operator && os.operator.certLevel >= 1)
    .sort((a, b) => (b.operator?.reliabilityScore ?? 0) - (a.operator?.reliabilityScore ?? 0));

  const nonCertified = availableOperatorShifts
    .map(os => ({ ...os, operator: operatorsMap.get(os.operatorId) }))
    .filter(os => os.operator && os.operator.certLevel === 0)
    .sort((a, b) => (b.operator?.reliabilityScore ?? 0) - (a.operator?.reliabilityScore ?? 0));

  // Assign certified to facilities
  let facilityIndex = 0;
  const facilityAssignments = new Map<string, any[]>();

  shiftFacilities.forEach(sf => {
    facilityAssignments.set(sf.facilityId, []);
  });

  for (const os of certified) {
    const facilities = Array.from(facilityAssignments.keys());
    if (facilities.length === 0) break;

    const facilityId = facilities[facilityIndex % facilities.length];
    const facilityOps = facilityAssignments.get(facilityId)!;
    const sf = shiftFacilities.find(f => f.facilityId === facilityId);

    if (sf && facilityOps.length < (sf.capacity ?? 5)) {
      const assignmentId = generateId();
      assignments.push({
        id: assignmentId,
        shiftId,
        operatorId: os.operatorId,
        facilityId,
        type: "FACILITY",
        status: "ASSIGNED"
      });
      facilityOps.push(os);
      facilityIndex++;
    }
  }

  // Assign non-certified (only to facilities with anchors)
  for (const os of nonCertified) {
    const facilities = Array.from(facilityAssignments.keys());

    for (const facilityId of facilities) {
      const facilityOps = facilityAssignments.get(facilityId)!;
      const sf = shiftFacilities.find(f => f.facilityId === facilityId);
      const hasAnchor = facilityOps.some(op => op.operator?.certLevel >= 1);

      if (sf && facilityOps.length < (sf.capacity ?? 5) && hasAnchor) {
        const assignmentId = generateId();
        assignments.push({
          id: assignmentId,
          shiftId,
          operatorId: os.operatorId,
          facilityId,
          type: "FACILITY",
          status: "ASSIGNED"
        });
        facilityOps.push(os);
        break;
      }
    }
  }

  // Assign remaining to standby
  const assignedIds = new Set(assignments.map(a => a.operatorId));
  let standbyCount = 0;

  for (const os of availableOperatorShifts) {
    if (!assignedIds.has(os.operatorId)) {
      const assignmentId = generateId();
      assignments.push({
        id: assignmentId,
        shiftId,
        operatorId: os.operatorId,
        facilityId: null,
        type: "STANDBY",
        status: "STANDBY"
      });
      standbyCount++;
    }
  }

  // Delete existing assignments and create new ones
  const BATCH_LIMIT = 450;
  let batch = writeBatch(db);
  let opCount = 0;

  async function commitIfNeeded() {
    if (opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  }

  const existingAssignmentsQuery = query(
    collection(db, "assignments"),
    where("shiftId", "==", shiftId)
  );
  const existingAssignmentsSnap = await getDocs(existingAssignmentsQuery);

  for (const d of existingAssignmentsSnap.docs) {
    batch.delete(d.ref);
    opCount++;
    await commitIfNeeded();
  }

  // Create new assignments
  const now_ts = now();
  for (const a of assignments) {
    const ref = doc(db, "assignments", a.id);
    batch.set(ref, {
      id: a.id,
      shiftId: a.shiftId,
      operatorId: a.operatorId,
      facilityId: a.facilityId,
      slotIndex: null,
      status: a.status,
      byEngine: true,
      isAchmash: false,
      overrideReason: null,
      createdBy: "manual-engine",
      createdAt: now_ts,
      updatedAt: now_ts
    });
    opCount++;
    await commitIfNeeded();

    // Update operatorShift state
    const osRef = doc(db, "operatorShifts", `${shiftId}_${a.operatorId}`);
    batch.set(osRef, {
      state: a.facilityId ? "ASSIGNED" : "STANDBY",
      updatedAt: now_ts
    }, { merge: true });
    opCount++;
    await commitIfNeeded();
  }

  // Update shift status
  batch.set(shiftRef, {
    status: "PUBLISHED",
    updatedAt: now_ts
  }, { merge: true });
  opCount++;

  // Final commit
  if (opCount > 0) {
    await batch.commit();
  }

  return {
    assigned: assignments.filter(a => a.type === "FACILITY").length,
    standby: standbyCount,
    violations
  };
}

/**
 * Export work order — generates XLSX/CSV client-side and returns a blob URL.
 * Uses the same data as WorkOrderPanel but callable programmatically.
 */
export async function exportWorkOrder(
  shiftId: string,
  format: "XLSX" | "CSV"
): Promise<{ downloadUrl: string }> {
  const { buildWorkOrderWorkbook, assignmentsToCsv } = await import("@/services/work-order-export");
  const XLSX = await import("xlsx");

  // Fetch all required data
  const shiftSnap = await getDoc(doc(db, "shifts", shiftId));
  if (!shiftSnap.exists()) throw new Error("Shift not found");
  const shift = { id: shiftSnap.id, ...shiftSnap.data() } as import("@/types/domain").Shift;

  const [facilitiesSnap, operatorsSnap, assignmentsSnap] = await Promise.all([
    getDocs(collection(db, "facilities")),
    getDocs(collection(db, "operators")),
    getDocs(query(collection(db, "assignments"), where("shiftId", "==", shiftId)))
  ]);

  const facilities = facilitiesSnap.docs.map(d => ({ id: d.id, ...d.data() })) as import("@/types/domain").Facility[];
  const operators = operatorsSnap.docs.map(d => ({ id: d.id, ...d.data() })) as import("@/types/domain").Operator[];
  const assignments = assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() })) as import("@/types/domain").Assignment[];

  const input = { shift, facilities, operators, assignments };

  let blob: Blob;
  let filename: string;

  if (format === "XLSX") {
    const wb = buildWorkOrderWorkbook(input);
    const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    filename = `work-order-${shiftId}.xlsx`;
  } else {
    const csv = assignmentsToCsv(input);
    blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    filename = `work-order-${shiftId}.csv`;
  }

  // Trigger download
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { downloadUrl: url };
}

/* ─── Achma'sh (Shift Supervisor) ─── */

/**
 * Toggle Achma'sh designation on an assignment.
 */
export async function toggleAchmash(assignmentId: string, isAchmash: boolean): Promise<void> {
  const ref = doc(db, "assignments", assignmentId);
  await updateDoc(ref, {
    isAchmash,
    updatedAt: now()
  });
}

/* ─── Break Management ─── */

/**
 * Start a break for an operator in a shift.
 * Checks maxOnBreak limit before creating.
 */
export async function startBreak(
  shiftId: string,
  operatorId: string,
  assignmentId: string
): Promise<{ breakEventId: string }> {
  // Check current breaks count
  const activeBreaksQuery = query(
    collection(db, "breakEvents"),
    where("shiftId", "==", shiftId),
    where("endedAt", "==", null)
  );
  const activeBreaksSnap = await getDocs(activeBreaksQuery);

  // Check maxOnBreak from shift + optional break slots
  const shiftSnap = await getDoc(doc(db, "shifts", shiftId));
  const shiftData = shiftSnap.exists() ? shiftSnap.data() : null;
  const maxOnBreak = shiftData?.maxOnBreak ?? 2;
  const breakSlots: Array<{ id: string; startTime: string; endTime: string; maxPeople: number }> =
    shiftData?.breakSlots ?? [];

  // If break slots are defined, validate time window and per-slot limit
  if (breakSlots.length > 0) {
    const nowIsrael = new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' });
    const israelDate = new Date(nowIsrael);
    const currentMinutes = israelDate.getHours() * 60 + israelDate.getMinutes();

    const activeSlot = breakSlots.find(slot => {
      const [sh, sm] = slot.startTime.split(':').map(Number);
      const [eh, em] = slot.endTime.split(':').map(Number);
      const slotStart = sh * 60 + sm;
      const slotEnd = eh * 60 + em;
      return currentMinutes >= slotStart && currentMinutes < slotEnd;
    });

    if (!activeSlot) {
      const slotsText = breakSlots.map(s => `${s.startTime}–${s.endTime}`).join(', ');
      throw new Error(`הפסקות מותרות רק בחלונות הזמן: ${slotsText}`);
    }

    if (activeBreaksSnap.size >= activeSlot.maxPeople) {
      throw new Error(
        `מקסימום ${activeSlot.maxPeople} אנשים בהפסקה בחלון ${activeSlot.startTime}–${activeSlot.endTime}. כרגע ${activeBreaksSnap.size} בהפסקה.`
      );
    }
  } else if (activeBreaksSnap.size >= maxOnBreak) {
    throw new Error(`מקסימום ${maxOnBreak} אנשים בהפסקה בו-זמנית. כרגע ${activeBreaksSnap.size} בהפסקה.`);
  }

  // Check if operator already on break
  const existingBreakQuery = query(
    collection(db, "breakEvents"),
    where("shiftId", "==", shiftId),
    where("operatorId", "==", operatorId),
    where("endedAt", "==", null)
  );
  const existingBreak = await getDocs(existingBreakQuery);
  if (!existingBreak.empty) {
    throw new Error("העובד כבר בהפסקה");
  }

  const breakRef = doc(collection(db, "breakEvents"));
  const nowTs = now();
  await setDoc(breakRef, {
    shiftId,
    operatorId,
    assignmentId,
    startedAt: nowTs,
    endedAt: null,
    createdAt: nowTs,
  });

  return { breakEventId: breakRef.id };
}

/**
 * End a break (mark endedAt).
 */
export async function endBreak(breakEventId: string): Promise<void> {
  const ref = doc(db, "breakEvents", breakEventId);
  await updateDoc(ref, {
    endedAt: now(),
  });
}
