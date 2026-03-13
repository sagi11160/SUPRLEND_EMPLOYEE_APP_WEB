"use client";

import { collection, doc, setDoc, getDocs, query, where, orderBy, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

// WhatsApp Web Client State
let whatsappClient: any = null;
let isConnected = false;
let qrCode: string | null = null;

export interface WhatsAppConnection {
  connected: boolean;
  qrCode: string | null;
  lastConnected: string | null;
}

export interface MessageRecord {
  id: string;
  shiftId: string;
  employeeId: string;
  employeeName: string;
  employeePhone: string;
  type: "initial" | "reminder" | "assignment" | "manager_alert" | "custom";
  content: string;
  status: "queued" | "scheduled" | "sent" | "delivered" | "failed";
  scheduledAt: string;
  sentAt: string | null;
  formUrl?: string;
  createdAt: string;
}

// Message Templates
export const MESSAGE_TEMPLATES = {
  initial: {
    title: "אישור הגעה למשמרת",
    content: `היי {{employeeName}} האם אתה זמין לעבודה {{shiftDate}}?
• כן
• לא

עם התשובה כן תופיע הודעה – במידה ותשובץ למשמרת תקבל עדכון בהמשך`
  },
  reminder: {
    title: "אישור הגעה למשמרת",
    content: `היי {{employeeName}} האם אתה זמין לעבודה {{shiftDate}}?
• כן
• לא

עם התשובה כן תופיע הודעה – במידה ותשובץ למשמרת תקבל עדכון בהמשך`
  },
  assignment: {
    title: "שיבוץ למשמרת",
    content: `היי {{employeeName}} שובצת ב{{shiftDate}}`
  },
  manager_alert: {
    title: "התראת מנהל",
    content: `היי {{managerName}} שים לב שאנחנו 24 שעות לפני המשמרת {{shiftDate}} וחסרים {{missingCount}} עובדים למשמרת מלאה.`
  }
};

/**
 * Calculate message distribution for a given number of employees
 * Returns array of time slots with message counts
 */
export function calculateMessageDistribution(totalEmployees: number): Array<{
  windowStart: string;
  windowEnd: string;
  count: number;
  percentage: number;
}> {
  // Distribution percentages
  const windows = [
    { start: "08:00", end: "12:00", percentage: 0.32 },   // 32% - Morning
    { start: "12:00", end: "13:00", percentage: 0 },       // 0% - Lunch break
    { start: "13:00", end: "17:00", percentage: 0.32 },   // 32% - Afternoon
    { start: "17:00", end: "20:00", percentage: 0.36 }    // 36% - Evening
  ];

  const distribution: Array<{
    windowStart: string;
    windowEnd: string;
    count: number;
    percentage: number;
  }> = [];

  let assigned = 0;

  for (const window of windows) {
    if (window.percentage === 0) {
      distribution.push({
        windowStart: window.start,
        windowEnd: window.end,
        count: 0,
        percentage: 0
      });
      continue;
    }

    // Calculate count for this window
    let count: number;
    if (distribution.length === windows.length - 1) {
      // Last window gets remainder
      count = totalEmployees - assigned;
    } else {
      count = Math.round(totalEmployees * window.percentage);
    }

    assigned += count;

    distribution.push({
      windowStart: window.start,
      windowEnd: window.end,
      count,
      percentage: window.percentage
    });
  }

  return distribution;
}

/**
 * Generate scheduled times for messages within a time window
 * Adds random jitter to look human-like
 */
export function generateMessageSchedule(
  employeeIds: string[],
  startDate: Date,
  phaseHours: number = 12
): Array<{ employeeId: string; scheduledAt: Date }> {
  const schedule: Array<{ employeeId: string; scheduledAt: Date }> = [];
  const totalEmployees = employeeIds.length;

  // Calculate distribution across time windows
  const distribution = calculateMessageDistribution(totalEmployees);

  // Time window ranges in minutes from midnight
  const windowRanges = [
    { start: 8 * 60, end: 12 * 60 },    // 08:00 - 12:00
    { start: 12 * 60, end: 13 * 60 },   // 12:00 - 13:00 (skip)
    { start: 13 * 60, end: 17 * 60 },   // 13:00 - 17:00
    { start: 17 * 60, end: 20 * 60 }    // 17:00 - 20:00
  ];

  let employeeIndex = 0;

  // Calculate the date range for the phase
  // We need to fit messages within the phase hours, respecting time windows
  const phaseStart = new Date(startDate);
  let currentDay = new Date(phaseStart);

  for (let windowIndex = 0; windowIndex < distribution.length && employeeIndex < totalEmployees; windowIndex++) {
    const window = distribution[windowIndex];
    const range = windowRanges[windowIndex];

    if (window.count === 0) continue;

    const windowDuration = range.end - range.start; // in minutes
    const baseInterval = windowDuration / window.count; // minutes between messages

    for (let i = 0; i < window.count && employeeIndex < totalEmployees; i++) {
      // Calculate base time within window
      const minutesFromWindowStart = i * baseInterval;

      // Add random jitter: -1 to +2 minutes
      const jitter = (Math.random() * 3 - 1) * 60 * 1000; // in milliseconds

      // Create scheduled time
      const scheduledAt = new Date(currentDay);
      scheduledAt.setHours(Math.floor(range.start / 60), range.start % 60, 0, 0);
      scheduledAt.setMinutes(scheduledAt.getMinutes() + minutesFromWindowStart);
      scheduledAt.setTime(scheduledAt.getTime() + jitter);

      // Clamp to window bounds
      const windowStart = new Date(currentDay);
      windowStart.setHours(Math.floor(range.start / 60), range.start % 60, 0, 0);

      const windowEnd = new Date(currentDay);
      windowEnd.setHours(Math.floor(range.end / 60), range.end % 60, 0, 0);

      if (scheduledAt < windowStart) scheduledAt.setTime(windowStart.getTime());
      if (scheduledAt > windowEnd) scheduledAt.setTime(windowEnd.getTime() - 30000);

      schedule.push({
        employeeId: employeeIds[employeeIndex],
        scheduledAt
      });

      employeeIndex++;
    }
  }

  // Sort by scheduled time
  schedule.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());

  return schedule;
}

/**
 * Check if current time is within message window (08:00-20:00)
 */
export function isWithinMessageWindow(): boolean {
  const now = new Date();
  const hours = now.getHours();
  return hours >= 8 && hours < 20;
}

/**
 * Get next available message window
 */
export function getNextMessageWindow(): { start: Date; end: Date } | null {
  const now = new Date();
  const hours = now.getHours();
  const minutes = now.getMinutes();

  // Define windows
  const windows = [
    { startHour: 8, endHour: 12 },
    { startHour: 13, endHour: 17 },
    { startHour: 17, endHour: 20 }
  ];

  // Find next window
  for (const window of windows) {
    if (hours < window.startHour || (hours === window.startHour && minutes === 0)) {
      const start = new Date(now);
      start.setHours(window.startHour, 0, 0, 0);

      const end = new Date(now);
      end.setHours(window.endHour, 0, 0, 0);

      return { start, end };
    }

    if (hours >= window.startHour && hours < window.endHour) {
      const start = new Date(now);
      const end = new Date(now);
      end.setHours(window.endHour, 0, 0, 0);
      return { start, end };
    }
  }

  // After 20:00 - next window is tomorrow at 08:00
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const end = new Date(tomorrow);
  end.setHours(12, 0, 0, 0);

  return { start: tomorrow, end };
}

/**
 * Save message to Firestore
 */
export async function saveMessage(message: Omit<MessageRecord, "id" | "createdAt">): Promise<string> {
  const id = doc(collection(db, "messages")).id;
  const ref = doc(db, "messages", id);

  await setDoc(ref, {
    ...message,
    id,
    createdAt: new Date().toISOString()
  });

  return id;
}

/**
 * Get all messages for a shift
 */
export async function getMessagesForShift(shiftId: string): Promise<MessageRecord[]> {
  const q = query(
    collection(db, "messages"),
    where("shiftId", "==", shiftId),
    orderBy("scheduledAt", "asc")
  );

  const snap = await getDocs(q);
  return snap.docs.map(d => d.data() as MessageRecord);
}

/**
 * Get all queued messages
 */
export async function getQueuedMessages(): Promise<MessageRecord[]> {
  const q = query(
    collection(db, "messages"),
    where("status", "==", "queued"),
    orderBy("scheduledAt", "asc")
  );

  const snap = await getDocs(q);
  return snap.docs.map(d => d.data() as MessageRecord);
}

/**
 * Update message status
 */
export async function updateMessageStatus(messageId: string, status: MessageRecord["status"], sentAt?: string): Promise<void> {
  const ref = doc(db, "messages", messageId);
  await setDoc(ref, {
    status,
    ...(sentAt && { sentAt })
  }, { merge: true });
}

/**
 * Queue messages for a shift
 */
export async function queueShiftMessages(
  shiftId: string,
  employees: Array<{ id: string; fullName: string; phoneE164: string }>,
  shiftDate: string,
  type: "initial" | "reminder",
  formUrl: string,
  startTime: Date
): Promise<number> {
  const employeeIds = employees.map(e => e.id);
  const schedule = generateMessageSchedule(employeeIds, startTime);

  const batch = writeBatch(db);
  let count = 0;

  for (const { employeeId, scheduledAt } of schedule) {
    const employee = employees.find(e => e.id === employeeId);
    if (!employee) continue;

    const messageId = doc(collection(db, "messages")).id;
    const ref = doc(db, "messages", messageId);

    const template = MESSAGE_TEMPLATES[type];
    const content = template.content
      .replace("{{employeeName}}", employee.fullName)
      .replace("{{shiftDate}}", shiftDate);

    batch.set(ref, {
      id: messageId,
      shiftId,
      employeeId,
      employeeName: employee.fullName,
      employeePhone: employee.phoneE164,
      type,
      content,
      status: "queued",
      scheduledAt: scheduledAt.toISOString(),
      sentAt: null,
      formUrl,
      createdAt: new Date().toISOString()
    });

    count++;
  }

  await batch.commit();
  return count;
}
