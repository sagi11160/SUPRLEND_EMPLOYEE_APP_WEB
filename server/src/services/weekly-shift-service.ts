import { db } from '../lib/firebase-admin';
import { getWeeklyShiftSettings, getMessageTemplates, fillTemplate } from './settings-service';
import { sendMessage, scheduleMessage } from './whatsapp-service';
import * as crypto from 'crypto';

const TIMEZONE = 'Asia/Jerusalem';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/**
 * Get the next Sunday's date from a given date (or the Sunday after next week).
 * If called on Tuesday, returns the Sunday of next week.
 */
function getNextWeekSunday(fromDate: Date): Date {
  const d = new Date(fromDate);
  // Convert to Israel time
  const israelStr = d.toLocaleString('en-US', { timeZone: TIMEZONE });
  const israelDate = new Date(israelStr);
  const currentDay = israelDate.getDay(); // 0=Sun, 2=Tue, etc.

  // Days until next Sunday: if today is Tuesday (2), next Sunday is in 5 days
  // We want the Sunday of NEXT week (the week after current)
  const daysUntilNextSunday = (7 - currentDay) % 7 || 7;
  const nextSunday = new Date(israelDate);
  nextSunday.setDate(nextSunday.getDate() + daysUntilNextSunday);
  nextSunday.setHours(0, 0, 0, 0);
  return nextSunday;
}

/**
 * Build a datetime string for a given date and time in Israel timezone.
 * Returns format: "YYYY-MM-DDThh:mm:00" (naive local time).
 * The shift document also stores `timezone: "Asia/Jerusalem"` so consumers
 * know to interpret startAt/endAt in Israel local time.
 *
 * Note: This is NOT UTC. Do not compare directly with `new Date().toISOString()`.
 */
function buildIsraelDateTime(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr.padStart(5, '0')}:00`;
}

function formatDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Create weekly shifts for a given week (Sunday to Saturday).
 * Creates shifts in DRAFT status with ShiftFacilities for each active facility.
 *
 * @returns The weeklyScheduleId and array of created shift IDs
 */
export async function createWeeklyShifts(weekSundayDate?: Date): Promise<{
  weeklyScheduleId: string;
  shiftIds: string[];
  weekStartDate: string;
  weekEndDate: string;
  skippedDays: number[];
  createdShiftCount: number;
}> {
  const settings = await getWeeklyShiftSettings();
  const now = new Date();
  const sunday = weekSundayDate || getNextWeekSunday(now);
  const weekStartDate = formatDateISO(sunday);

  const saturday = new Date(sunday);
  saturday.setDate(saturday.getDate() + 6);
  const weekEndDate = formatDateISO(saturday);

  console.log(`📅 Creating weekly shifts for ${weekStartDate} to ${weekEndDate}`);

  // Check if a weeklySchedule already exists
  let weeklyScheduleId: string;
  let isExistingSchedule = false;
  const existingSnap = await db.collection('weeklySchedules')
    .where('weekStartDate', '==', weekStartDate)
    .limit(1)
    .get();

  if (!existingSnap.empty) {
    weeklyScheduleId = existingSnap.docs[0].id;
    isExistingSchedule = true;
  } else {
    const weeklyRef = db.collection('weeklySchedules').doc();
    weeklyScheduleId = weeklyRef.id;
  }

  // Check per-day: which days already have shifts in this date range
  const existingShiftsSnap = await db.collection('shifts')
    .where('weeklyScheduleId', '==', weeklyScheduleId)
    .get();

  const existingDays = new Set<number>();
  const existingShiftIds = new Set<string>();
  for (const doc of existingShiftsSnap.docs) {
    existingShiftIds.add(doc.id);
    const dayOfWeek = doc.data().dayOfWeek;
    if (dayOfWeek != null) existingDays.add(dayOfWeek);
  }

  // Also check for shifts by date range (catches manually created shifts)
  if (!isExistingSchedule) {
    const rangeSnap = await db.collection('shifts')
      .where('startAt', '>=', `${weekStartDate}T00:00:00`)
      .where('startAt', '<=', `${weekEndDate}T23:59:59`)
      .get();
    for (const doc of rangeSnap.docs) {
      existingShiftIds.add(doc.id);
      const dayOfWeek = doc.data().dayOfWeek;
      if (dayOfWeek != null) existingDays.add(dayOfWeek);
    }
  }

  const skippedDays: number[] = Array.from(existingDays).sort();
  if (skippedDays.length > 0) {
    const dayNames = skippedDays.map(d => HEBREW_DAYS[d]).join(', ');
    console.log(`⚠️ Skipping days that already have shifts: ${dayNames}`);
  }

  // Business rule: if ANY day in the week already has shifts, do not auto-create at all.
  if (existingDays.size > 0) {
    console.log(`⚠️ Existing shifts found for week ${weekStartDate}; auto-create skipped for entire week`);
    return {
      weeklyScheduleId,
      shiftIds: Array.from(existingShiftIds),
      weekStartDate,
      weekEndDate,
      skippedDays,
      createdShiftCount: 0,
    };
  }

  // Fetch active facilities
  const facilitiesSnap = await db.collection('facilities')
    .where('active', '==', true)
    .get();

  const facilities = facilitiesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  const createdShiftIds: string[] = [];
  const nowISO = now.toISOString();

  const BATCH_LIMIT = 450;
  let batch = db.batch();
  let opCount = 0;

  async function flushBatch() {
    if (opCount > 0) {
      await batch.commit();
      batch = db.batch();
      opCount = 0;
    }
  }

  // Create shifts for each day (Sunday=0 to Saturday=6), skipping days with existing shifts
  for (let dayOffset = 0; dayOffset <= 6; dayOffset++) {
    const shiftDate = new Date(sunday);
    shiftDate.setDate(shiftDate.getDate() + dayOffset);
    const dateStr = formatDateISO(shiftDate);
    const dayOfWeek = shiftDate.getDay(); // 0=Sunday
    const dayName = HEBREW_DAYS[dayOfWeek];

    // Skip this day if shifts already exist
    if (existingDays.has(dayOfWeek)) {
      console.log(`⏭️ Skipping day ${dayName} — shifts already exist`);
      continue;
    }

    // Always create morning + evening shifts (2 per day)
    // Create morning shift
    const morningRef = db.collection('shifts').doc();
    batch.set(morningRef, {
      title: `יום ${dayName} - בוקר`,
      startAt: buildIsraelDateTime(dateStr, settings.defaultMorningStart),
      endAt: buildIsraelDateTime(dateStr, settings.defaultMorningEnd),
      status: 'DRAFT',
      timezone: TIMEZONE,
      settingsOverrideId: null,
      weeklyScheduleId,
      dayOfWeek,
      shiftType: 'MORNING',
      maxOnBreak: settings.defaultMaxOnBreak,
      approvedBy: null,
      approvedAt: null,
      createdBy: 'auto-scheduler',
      createdAt: nowISO,
      updatedAt: nowISO,
    });
    createdShiftIds.push(morningRef.id);
    opCount++;

    // Create ShiftFacilities for morning
    for (const fac of facilities) {
      const sfRef = db.collection('shiftFacilities').doc();
      batch.set(sfRef, {
        shiftId: morningRef.id,
        facilityId: fac.id,
        active: true,
        capacityOverride: null,
        minCertifiedOverride: null,
        maxNonCertifiedOverride: null,
        createdAt: nowISO,
        updatedAt: nowISO,
      });
      opCount++;
      if (opCount >= BATCH_LIMIT) await flushBatch();
    }

    // Create evening shift
    const eveningRef = db.collection('shifts').doc();
    batch.set(eveningRef, {
      title: `יום ${dayName} - ערב`,
      startAt: buildIsraelDateTime(dateStr, settings.defaultEveningStart),
      endAt: buildIsraelDateTime(dateStr, settings.defaultEveningEnd),
      status: 'DRAFT',
      timezone: TIMEZONE,
      settingsOverrideId: null,
      weeklyScheduleId,
      dayOfWeek,
      shiftType: 'EVENING',
      maxOnBreak: settings.defaultMaxOnBreak,
      approvedBy: null,
      approvedAt: null,
      createdBy: 'auto-scheduler',
      createdAt: nowISO,
      updatedAt: nowISO,
    });
    createdShiftIds.push(eveningRef.id);
    opCount++;

    // Create ShiftFacilities for evening
    for (const fac of facilities) {
      const sfRef = db.collection('shiftFacilities').doc();
      batch.set(sfRef, {
        shiftId: eveningRef.id,
        facilityId: fac.id,
        active: true,
        capacityOverride: null,
        minCertifiedOverride: null,
        maxNonCertifiedOverride: null,
        createdAt: nowISO,
        updatedAt: nowISO,
      });
      opCount++;
      if (opCount >= BATCH_LIMIT) await flushBatch();
    }

    if (opCount >= BATCH_LIMIT) await flushBatch();
  }

  if (createdShiftIds.length === 0) {
    console.log(`⚠️ No new shifts to create for ${weekStartDate}`);
    const existingIds = existingShiftsSnap.docs.map(d => d.id);
    return {
      weeklyScheduleId,
      shiftIds: existingIds,
      weekStartDate,
      weekEndDate,
      skippedDays,
      createdShiftCount: 0,
    };
  }

  // Collect all shift IDs (existing + new)
  const allShiftIds = [
    ...existingShiftsSnap.docs.map(d => d.id),
    ...createdShiftIds,
  ];

  // Create or update the WeeklySchedule document
  if (isExistingSchedule) {
    batch.update(db.collection('weeklySchedules').doc(weeklyScheduleId), {
      shiftIds: allShiftIds,
      updatedAt: nowISO,
    });
  } else {
    batch.set(db.collection('weeklySchedules').doc(weeklyScheduleId), {
      weekStartDate,
      weekEndDate,
      status: 'DRAFT',
      shiftIds: allShiftIds,
      createdBy: 'auto-scheduler',
      createdAt: nowISO,
      updatedAt: nowISO,
    });
  }
  opCount++;

  await flushBatch();

  const shiftCount = createdShiftIds.length;
  console.log(`✅ Created ${shiftCount} shifts for week ${weekStartDate}-${weekEndDate} (schedule: ${weeklyScheduleId}, skipped ${skippedDays.length} days)`);

  return {
    weeklyScheduleId,
    shiftIds: allShiftIds,
    weekStartDate,
    weekEndDate,
    skippedDays,
    createdShiftCount: createdShiftIds.length,
  };
}

async function openWeeklyShiftsForAvailability(weeklyScheduleId: string, availabilityExpiresAt: string): Promise<number> {
  const shiftsSnap = await db.collection('shifts')
    .where('weeklyScheduleId', '==', weeklyScheduleId)
    .get();

  const processStartedAt = new Date().toISOString();
  const BATCH_LIMIT = 450;
  let batch = db.batch();
  let opCount = 0;
  let transitioned = 0;

  async function flushBatch() {
    if (opCount > 0) {
      await batch.commit();
      batch = db.batch();
      opCount = 0;
    }
  }

  for (const shiftDoc of shiftsSnap.docs) {
    const shiftData = shiftDoc.data();
    if (shiftData.status !== 'DRAFT') continue;

    batch.update(shiftDoc.ref, {
      status: 'AVAILABILITY_OPEN',
      processStartedAt,
      availabilityExpiresAt,
      updatedAt: processStartedAt,
    });
    transitioned++;
    opCount++;

    if (opCount >= BATCH_LIMIT) {
      await flushBatch();
    }
  }

  await flushBatch();
  return transitioned;
}

/**
 * Delete a shift and remove it from its weekly schedule.
 */
export async function deleteShift(shiftId: string): Promise<void> {
  const shiftDoc = await db.collection('shifts').doc(shiftId).get();
  if (!shiftDoc.exists) throw new Error(`Shift ${shiftId} not found`);

  const shiftData = shiftDoc.data()!;
  // Allow deletion of shifts in DRAFT, CANCELED, or COMPLETED status
  // For active shifts (IN_PROGRESS, PUBLISHED), require explicit force flag
  const safeStatuses = ['DRAFT', 'CANCELED', 'COMPLETED'];
  if (!safeStatuses.includes(shiftData.status)) {
    // Still allow, but log a warning
    console.warn(`⚠️ Deleting shift ${shiftId} in status ${shiftData.status}`);
  }

  const batch = db.batch();

  // Delete shift
  batch.delete(shiftDoc.ref);

  // Delete related shiftFacilities
  const sfSnap = await db.collection('shiftFacilities')
    .where('shiftId', '==', shiftId)
    .get();
  for (const doc of sfSnap.docs) {
    batch.delete(doc.ref);
  }

  // Delete related operatorShifts
  const osSnap = await db.collection('operatorShifts')
    .where('shiftId', '==', shiftId)
    .get();
  for (const doc of osSnap.docs) {
    batch.delete(doc.ref);
  }

  // Delete related assignments
  const asSnap = await db.collection('assignments')
    .where('shiftId', '==', shiftId)
    .get();
  for (const doc of asSnap.docs) {
    batch.delete(doc.ref);
  }

  // Update weeklySchedule to remove this shift ID
  // If no shifts remain, delete the weeklySchedule so it can be re-created
  if (shiftData.weeklyScheduleId) {
    const wsRef = db.collection('weeklySchedules').doc(shiftData.weeklyScheduleId);
    const wsDoc = await wsRef.get();
    if (wsDoc.exists) {
      const currentIds: string[] = wsDoc.data()?.shiftIds || [];
      const remainingIds = currentIds.filter(id => id !== shiftId);
      if (remainingIds.length === 0) {
        // No shifts left — delete the weekly schedule so it can be re-created
        batch.delete(wsRef);
      } else {
        batch.update(wsRef, {
          shiftIds: remainingIds,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  await batch.commit();
  console.log(`🗑️ Deleted shift ${shiftId} and related data`);
}

/**
 * Delete an entire weekly schedule and all its shifts.
 */
export async function deleteWeeklySchedule(weeklyScheduleId: string): Promise<{ deleted: number }> {
  const wsDoc = await db.collection('weeklySchedules').doc(weeklyScheduleId).get();
  if (!wsDoc.exists) throw new Error('לוח שבועי לא נמצא');

  const wsData = wsDoc.data()!;
  const shiftIds: string[] = wsData.shiftIds || [];

  let deleted = 0;

  for (const shiftId of shiftIds) {
    try {
      await deleteShift(shiftId);
      deleted++;
    } catch (err: any) {
      console.warn(`Could not delete shift ${shiftId}: ${err.message}`);
    }
  }

  // Delete the weekly schedule document itself
  await db.collection('weeklySchedules').doc(weeklyScheduleId).delete();
  console.log(`🗑️ Deleted weekly schedule ${weeklyScheduleId} with ${deleted} shifts`);

  return { deleted };
}

/**
 * Calculate WhatsApp sending rate based on the formula:
 *   batchSize = activeCount / 6
 *   workersPerMinute = 60 / batchSize
 * Round: >= 0.5 rounds up, < 0.5 rounds down.
 * Returns the number of workers to send to per minute.
 */
function calculateSendRate(activeCount: number): { workersPerMinute: number; intervalMs: number } {
  if (activeCount <= 0) return { workersPerMinute: 1, intervalMs: 60000 };

  const batchSize = activeCount / 6;
  const raw = 60 / batchSize;
  const workersPerMinute = Math.max(1, Math.round(raw)); // Round normally, minimum 1

  // Interval between each individual send
  const intervalMs = Math.floor((60 * 1000) / workersPerMinute);

  console.log(`📊 Send rate: ${activeCount} workers / 6 = ${batchSize.toFixed(1)}, 60 / ${batchSize.toFixed(1)} = ${raw.toFixed(1)} → ${workersPerMinute} workers/min (interval: ${intervalMs}ms)`);
  return { workersPerMinute, intervalMs };
}

/**
 * Create availability tokens and schedule WhatsApp links to all active operators.
 * Each operator gets a unique token URL for the availability form.
 *
 * Sending is distributed over 6 hours using the formula:
 *   workersPerMinute = 60 / (activeCount / 6)
 */
export async function sendAvailabilityLinks(weeklyScheduleId: string): Promise<{
  sent: number;
  scheduled: number;
  errors: string[];
  workersPerMinute: number;
  totalDurationMinutes: number;
  expiresAt: string;
}> {
  const templates = await getMessageTemplates();

  // Get active operators
  const operatorsSnap = await db.collection('operators')
    .where('active', '==', true)
    .get();

  if (operatorsSnap.empty) {
    console.log('⚠️ No active operators to send availability links');
    return { sent: 0, scheduled: 0, errors: ['אין עובדים פעילים'], workersPerMinute: 0, totalDurationMinutes: 0, expiresAt: new Date().toISOString() };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 6 * 60 * 60 * 1000); // 6 hours from now
  const baseUrl = process.env.FRONTEND_URL || 'https://suprlendemployeeappweb.web.app';

  // Create tokens in batch
  const BATCH_LIMIT = 450;
  let tokenBatch = db.batch();
  let batchCount = 0;
  const tokenData: Array<{ operatorId: string; token: string; name: string; phone: string }> = [];

  for (const opDoc of operatorsSnap.docs) {
    const opData = opDoc.data();
    const tokenId = crypto.randomBytes(16).toString('hex');
    const tokenRef = db.collection('availabilityTokens').doc(tokenId);

    tokenBatch.set(tokenRef, {
      id: tokenId,
      operatorId: opDoc.id,
      operatorName: opData.fullName || '',
      weeklyScheduleId,
      expiresAt: expiresAt.toISOString(),
      submittedAt: null,
      createdAt: now.toISOString(),
    });
    batchCount++;

    if (batchCount >= BATCH_LIMIT) {
      await tokenBatch.commit();
      tokenBatch = db.batch();
      batchCount = 0;
    }

    tokenData.push({
      operatorId: opDoc.id,
      token: tokenId,
      name: opData.fullName || 'עובד',
      phone: opData.phoneE164 || opData.phone || '',
    });
  }

  if (batchCount > 0) await tokenBatch.commit();
  console.log(`🔑 Created ${tokenData.length} availability tokens`);

  // Calculate sending rate
  const activeCount = tokenData.length;
  const { workersPerMinute, intervalMs } = calculateSendRate(activeCount);

  // Schedule WhatsApp messages with availability links using the rate formula
  let sent = 0;
  let scheduled = 0;
  const errors: string[] = [];

  for (let i = 0; i < tokenData.length; i++) {
    const td = tokenData[i];

    if (!td.phone) {
      errors.push(`אין טלפון ל-${td.name}`);
      continue;
    }

    const link = `${baseUrl}/availability?token=${td.token}`;
    let message = fillTemplate(templates.availability, {
      name: td.name,
      link,
    });
    // Ensure link is always included even if template doesn't have {{link}}
    if (!message.includes(link)) {
      message += '\n' + link;
    }

    // Calculate when this message should be sent based on the rate
    const minuteOffset = Math.floor(i / workersPerMinute);
    const scheduledAt = new Date(now.getTime() + minuteOffset * 60 * 1000);

    // If within the first minute, send immediately
    if (minuteOffset === 0) {
      try {
        const result = await sendMessage(td.phone, message);
        if (result.success) {
          sent++;
        } else {
          // Fall back to scheduling
          await scheduleMessage(td.phone, message, new Date(now.getTime() + 60000));
          scheduled++;
        }
        // Small delay between immediate sends
        await new Promise(r => setTimeout(r, intervalMs));
      } catch (err: any) {
        errors.push(`שגיאה ב-${td.name}: ${err.message}`);
      }
    } else {
      // Schedule for later
      try {
        await scheduleMessage(td.phone, message, scheduledAt);
        scheduled++;
      } catch (err: any) {
        errors.push(`שגיאה בתזמון ל-${td.name}: ${err.message}`);
      }
    }
  }

  const totalDurationMinutes = Math.ceil(tokenData.length / workersPerMinute);

  // Update weekly schedule status
  await db.collection('weeklySchedules').doc(weeklyScheduleId).update({
    status: 'AVAILABILITY_SENT',
    availabilitySentAt: now.toISOString(),
    availabilityExpiresAt: expiresAt.toISOString(),
    workersPerMinute,
    totalDurationMinutes,
    updatedAt: now.toISOString(),
  });

  console.log(`📨 Sent ${sent} now, scheduled ${scheduled} — rate: ${workersPerMinute}/min over ~${totalDurationMinutes} min (${errors.length} errors)`);
  return { sent, scheduled, errors, workersPerMinute, totalDurationMinutes, expiresAt: expiresAt.toISOString() };
}

/**
 * Check if today is the auto-creation day and create weekly shifts if needed.
 * Called by the scheduler every hour.
 */
export async function checkWeeklyShiftCreation(): Promise<void> {
  const settings = await getWeeklyShiftSettings();

  // Get current day in Israel timezone
  const nowIsrael = new Date().toLocaleString('en-US', { timeZone: TIMEZONE });
  const israelDate = new Date(nowIsrael);
  const currentDay = israelDate.getDay(); // 0=Sun ... 6=Sat
  const currentHour = israelDate.getHours();

  // Only run on the configured day and after the configured time
  if (currentDay !== settings.autoCreateDay) return;

  const configuredHour = parseInt(settings.autoCreateTime.split(':')[0], 10);
  if (currentHour < configuredHour) return;

  // Try to create - will skip if already exists
  try {
    const result = await createWeeklyShifts();
    if (result.createdShiftCount === 0) {
      console.log(`📅 Weekly shift check: no new shifts created for ${result.weekStartDate}`);
      return;
    }

    const sendResult = await sendAvailabilityLinks(result.weeklyScheduleId);
    const transitioned = await openWeeklyShiftsForAvailability(result.weeklyScheduleId, sendResult.expiresAt);

    console.log(
      `📅 Weekly shift check complete: schedule ${result.weeklyScheduleId}, created ${result.createdShiftCount}, sent ${sendResult.sent}, scheduled ${sendResult.scheduled}, transitioned ${transitioned}`
    );
  } catch (err) {
    console.error('Error in weekly shift creation check:', err);
  }
}
