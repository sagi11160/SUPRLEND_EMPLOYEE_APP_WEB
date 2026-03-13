import { Router, Request, Response } from 'express';
import { db } from '../lib/firebase-admin';
import {
  runAssignmentEngine,
  type OperatorInput,
  type FacilityInput,
  type ShiftFacilityRuntime,
  type AssignmentPolicyInput
} from '../domain/assignment-core';
import { validateAndTransition, type OperatorShiftState } from '../domain/operator-shift-machine';
import { getWeeklyShiftSettings, getMessageTemplates, fillTemplate } from '../services/settings-service';
import { sendMessage } from '../services/whatsapp-service';
import * as crypto from 'crypto';

const router = Router();

// ── Helpers ─────────────────────────────────────────────────────────
/** Return a reference to a test-isolated collection (test_ prefix). */
const testCol = (name: string) => db.collection(`test_${name}`);

const TIMEZONE = 'Asia/Jerusalem';
const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const BATCH_LIMIT = 450;

function formatDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildIsraelDateTime(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr.padStart(5, '0')}:00`;
}

function getNextWeekSunday(fromDate: Date): Date {
  const israelStr = fromDate.toLocaleString('en-US', { timeZone: TIMEZONE });
  const israelDate = new Date(israelStr);
  const currentDay = israelDate.getDay();
  const daysUntilNextSunday = (7 - currentDay) % 7 || 7;
  const nextSunday = new Date(israelDate);
  nextSunday.setDate(nextSunday.getDate() + daysUntilNextSunday);
  nextSunday.setHours(0, 0, 0, 0);
  return nextSunday;
}

// ── Step 1: Create shifts (into test_ collections) ─────────────────
router.post('/create-shifts', async (req: Request, res: Response) => {
  try {
    const { weekStartDate } = req.body;
    const settings = await getWeeklyShiftSettings();
    const now = new Date();
    let sunday: Date;

    if (weekStartDate) {
      sunday = new Date(weekStartDate);
      if (isNaN(sunday.getTime())) {
        return res.status(400).json({ error: 'Invalid weekStartDate' });
      }
    } else {
      sunday = getNextWeekSunday(now);
    }

    const weekStart = formatDateISO(sunday);
    const saturday = new Date(sunday);
    saturday.setDate(saturday.getDate() + 6);
    const weekEnd = formatDateISO(saturday);

    // Check if a test weeklySchedule already exists for this week
    const existingSnap = await testCol('weeklySchedules')
      .where('weekStartDate', '==', weekStart)
      .limit(1)
      .get();

    let weeklyScheduleId: string;
    if (!existingSnap.empty) {
      weeklyScheduleId = existingSnap.docs[0].id;
    } else {
      weeklyScheduleId = testCol('weeklySchedules').doc().id;
    }

    // Check which days already have test shifts
    const existingShiftsSnap = await testCol('shifts')
      .where('weeklyScheduleId', '==', weeklyScheduleId)
      .get();
    const existingDays = new Set<number>();
    for (const doc of existingShiftsSnap.docs) {
      const dayOfWeek = doc.data().dayOfWeek;
      if (dayOfWeek != null) existingDays.add(dayOfWeek);
    }

    if (existingDays.size >= 7) {
      const existingIds = existingShiftsSnap.docs.map(d => d.id);
      return res.json({ success: true, step: 'create-shifts', weeklyScheduleId, shiftIds: existingIds, weekStartDate: weekStart, weekEndDate: weekEnd, skippedDays: Array.from(existingDays).sort() });
    }

    // Fetch real active facilities
    const facilitiesSnap = await db.collection('facilities').where('active', '==', true).get();
    const facilities = facilitiesSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));

    const createdShiftIds: string[] = [];
    const nowISO = now.toISOString();
    let batch = db.batch();
    let opCount = 0;

    async function flushBatch() {
      if (opCount > 0) { await batch.commit(); batch = db.batch(); opCount = 0; }
    }

    for (let dayOffset = 0; dayOffset <= 6; dayOffset++) {
      const shiftDate = new Date(sunday);
      shiftDate.setDate(shiftDate.getDate() + dayOffset);
      const dateStr = formatDateISO(shiftDate);
      const dayOfWeek = shiftDate.getDay();
      const dayName = HEBREW_DAYS[dayOfWeek];

      if (existingDays.has(dayOfWeek)) continue;

      // Morning shift
      const morningRef = testCol('shifts').doc();
      batch.set(morningRef, {
        title: `יום ${dayName} - בוקר`,
        startAt: buildIsraelDateTime(dateStr, settings.defaultMorningStart),
        endAt: buildIsraelDateTime(dateStr, settings.defaultMorningEnd),
        status: 'DRAFT', timezone: TIMEZONE, settingsOverrideId: null,
        weeklyScheduleId, dayOfWeek, shiftType: 'MORNING',
        maxOnBreak: settings.defaultMaxOnBreak,
        approvedBy: null, approvedAt: null,
        createdBy: 'test-flow', createdAt: nowISO, updatedAt: nowISO,
      });
      createdShiftIds.push(morningRef.id);
      opCount++;

      for (const fac of facilities) {
        const sfRef = testCol('shiftFacilities').doc();
        batch.set(sfRef, {
          shiftId: morningRef.id, facilityId: fac.id, active: true,
          capacityOverride: null, minCertifiedOverride: null, maxNonCertifiedOverride: null,
          createdAt: nowISO, updatedAt: nowISO,
        });
        opCount++;
        if (opCount >= BATCH_LIMIT) await flushBatch();
      }

      // Evening shift
      const eveningRef = testCol('shifts').doc();
      batch.set(eveningRef, {
        title: `יום ${dayName} - ערב`,
        startAt: buildIsraelDateTime(dateStr, settings.defaultEveningStart),
        endAt: buildIsraelDateTime(dateStr, settings.defaultEveningEnd),
        status: 'DRAFT', timezone: TIMEZONE, settingsOverrideId: null,
        weeklyScheduleId, dayOfWeek, shiftType: 'EVENING',
        maxOnBreak: settings.defaultMaxOnBreak,
        approvedBy: null, approvedAt: null,
        createdBy: 'test-flow', createdAt: nowISO, updatedAt: nowISO,
      });
      createdShiftIds.push(eveningRef.id);
      opCount++;

      for (const fac of facilities) {
        const sfRef = testCol('shiftFacilities').doc();
        batch.set(sfRef, {
          shiftId: eveningRef.id, facilityId: fac.id, active: true,
          capacityOverride: null, minCertifiedOverride: null, maxNonCertifiedOverride: null,
          createdAt: nowISO, updatedAt: nowISO,
        });
        opCount++;
        if (opCount >= BATCH_LIMIT) await flushBatch();
      }

      if (opCount >= BATCH_LIMIT) await flushBatch();
    }

    await flushBatch();

    // Create/update test weeklySchedule
    const allShiftIds = [...existingShiftsSnap.docs.map(d => d.id), ...createdShiftIds];
    await testCol('weeklySchedules').doc(weeklyScheduleId).set({
      weekStartDate: weekStart,
      weekEndDate: weekEnd,
      status: 'DRAFT',
      shiftIds: allShiftIds,
      createdBy: 'test-flow',
      createdAt: nowISO,
      updatedAt: nowISO,
    }, { merge: true });

    const skippedDays = Array.from(existingDays).sort();
    console.log(`[test-flow] Step 1: Created ${createdShiftIds.length} test shifts for ${weekStart}`);
    res.json({ success: true, step: 'create-shifts', weeklyScheduleId, shiftIds: allShiftIds, weekStartDate: weekStart, weekEndDate: weekEnd, skippedDays });
  } catch (error: any) {
    console.error('[test-flow] Error creating shifts:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Step 2: Send availability (tokens + operatorShifts in test_ collections) ──
router.post('/send-availability/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;

    const wsDoc = await testCol('weeklySchedules').doc(weeklyScheduleId).get();
    if (!wsDoc.exists) return res.status(404).json({ error: 'לוח שבועי לא נמצא' });

    // Real operators
    const activeOpsSnap = await db.collection('operators').where('active', '==', true).get();
    if (activeOpsSnap.empty) return res.status(400).json({ error: 'אין עובדים פעילים' });

    const employeesFound = activeOpsSnap.size;
    const activeOperators = activeOpsSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
    const now = new Date();
    const processStartedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const availabilityExpiresAt = expiresAt.toISOString();
    const baseUrl = process.env.FRONTEND_URL || 'https://suprlendemployeeappweb.web.app';

    // 1. Create availability tokens in test collection
    let tokenBatch = db.batch();
    let batchCount = 0;
    const tokens: Array<{ operatorId: string; token: string; name: string; phone: string; link: string }> = [];

    for (const op of activeOperators) {
      const tokenId = crypto.randomBytes(16).toString('hex');
      const tokenRef = testCol('availabilityTokens').doc(tokenId);
      tokenBatch.set(tokenRef, {
        id: tokenId, operatorId: op.id, operatorName: op.fullName || '',
        weeklyScheduleId, expiresAt: availabilityExpiresAt,
        submittedAt: null, createdAt: processStartedAt,
      });
      batchCount++;
      if (batchCount >= BATCH_LIMIT) { await tokenBatch.commit(); tokenBatch = db.batch(); batchCount = 0; }

      tokens.push({
        operatorId: op.id, token: tokenId,
        name: op.fullName || 'עובד',
        phone: op.phoneE164 || op.phone || '',
        link: `${baseUrl}/availability?token=${tokenId}`,
      });
    }
    if (batchCount > 0) await tokenBatch.commit();

    // 2. Update test weeklySchedule status
    await testCol('weeklySchedules').doc(weeklyScheduleId).update({
      status: 'AVAILABILITY_SENT', availabilitySentAt: processStartedAt,
      availabilityExpiresAt, updatedAt: processStartedAt,
    });

    // 3. Transition DRAFT test shifts to AVAILABILITY_OPEN
    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();

    // Real facility defaults
    const facilitiesSnap = await db.collection('facilities').get();
    const facilityDefaultsById = new Map<string, { defaultCapacity: number; defaultMinCertified: number }>();
    for (const fDoc of facilitiesSnap.docs) {
      const fd = fDoc.data();
      facilityDefaultsById.set(fDoc.id, { defaultCapacity: Number(fd.defaultCapacity || 3), defaultMinCertified: Number(fd.defaultMinCertified || 1) });
    }

    let shiftBatch = db.batch();
    let shiftBatchCount = 0;
    let transitioned = 0;
    const draftShiftIds: string[] = [];

    for (const shiftDoc of shiftsSnap.docs) {
      if (shiftDoc.data().status !== 'DRAFT') continue;
      draftShiftIds.push(shiftDoc.id);

      const sfSnap = await testCol('shiftFacilities').where('shiftId', '==', shiftDoc.id).where('active', '==', true).get();
      let totalRequired = 0;
      let requiredCertified = 0;
      for (const sf of sfSnap.docs) {
        const sfData = sf.data();
        const defaults = facilityDefaultsById.get(sfData.facilityId) ?? { defaultCapacity: 3, defaultMinCertified: 1 };
        totalRequired += sfData.capacityOverride != null ? sfData.capacityOverride : defaults.defaultCapacity;
        requiredCertified += sfData.minCertifiedOverride != null ? sfData.minCertifiedOverride : defaults.defaultMinCertified;
      }

      shiftBatch.update(shiftDoc.ref, {
        status: 'AVAILABILITY_OPEN', processStartedAt, availabilityExpiresAt,
        employeesFound, requiredStaff: totalRequired || 10, requiredCertified: requiredCertified || 1,
        updatedAt: processStartedAt,
      });
      shiftBatchCount++;
      transitioned++;
      if (shiftBatchCount >= BATCH_LIMIT) { await shiftBatch.commit(); shiftBatch = db.batch(); shiftBatchCount = 0; }
    }
    if (shiftBatchCount > 0) await shiftBatch.commit();

    // 4. Create test operatorShifts
    let osCreated = 0;
    let osBatch = db.batch();
    let osBatchCount = 0;
    for (const shiftId of draftShiftIds) {
      for (const op of activeOperators) {
        const osRef = testCol('operatorShifts').doc();
        osBatch.set(osRef, {
          shiftId, operatorId: op.id, state: 'AVAILABILITY_PENDING',
          reminderCount: 0, responseRaw: null, responseNormalized: null,
          respondedAt: null, responseSource: null,
          createdAt: processStartedAt, updatedAt: processStartedAt,
        });
        osBatchCount++;
        osCreated++;
        if (osBatchCount >= BATCH_LIMIT) { await osBatch.commit(); osBatch = db.batch(); osBatchCount = 0; }
      }
    }
    if (osBatchCount > 0) await osBatch.commit();

    // 5. Optionally send WhatsApp messages with form links
    const { sendWhatsApp: doSendWA } = req.body;
    let whatsappSent = 0;
    const whatsappErrors: string[] = [];

    if (doSendWA) {
      const templates = await getMessageTemplates();
      for (const t of tokens) {
        if (!t.phone) { whatsappErrors.push(`אין טלפון ל-${t.name}`); continue; }
        try {
          let message = fillTemplate(templates.availability, { name: t.name, link: t.link });
          if (!message.includes(t.link)) message += '\n' + t.link;
          const result = await sendMessage(t.phone, message);
          if (result.success) whatsappSent++;
          else whatsappErrors.push(`${t.name}: ${result.error}`);
        } catch (err: any) { whatsappErrors.push(`${t.name}: ${err.message}`); }
      }
      console.log(`[test-flow] Step 2: WhatsApp sent ${whatsappSent}/${tokens.length}`);
    }

    console.log(`[test-flow] Step 2: ${transitioned} shifts transitioned, ${osCreated} operatorShifts, ${tokens.length} tokens`);
    res.json({
      success: true, step: 'send-availability', transitioned, osCreated,
      tokensCreated: tokens.length, tokens, availabilityExpiresAt,
      whatsappSent, whatsappErrors,
    });
  } catch (error: any) {
    console.error('[test-flow] Error in send-availability:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Step 3: Simulate responses (test_ collections) ─────────────────
router.post('/simulate-responses/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;
    const { mode = 'all_available' } = req.body;

    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    if (shiftsSnap.empty) return res.status(404).json({ error: 'לא נמצאו משמרות' });

    const shiftIds = shiftsSnap.docs.map(d => d.id);
    const now = new Date().toISOString();
    let updated = 0, yesCount = 0, noCount = 0;

    for (let i = 0; i < shiftIds.length; i += 30) {
      const chunk = shiftIds.slice(i, i + 30);
      const osSnap = await testCol('operatorShifts').where('shiftId', 'in', chunk).get();
      let batch = db.batch();
      let batchCount = 0;

      for (const osDoc of osSnap.docs) {
        if (osDoc.data().state !== 'AVAILABILITY_PENDING') continue;
        const isAvailable = mode === 'all_available' ? true : mode === 'random' ? Math.random() > 0.3 : true;

        batch.update(osDoc.ref, {
          state: isAvailable ? 'AVAILABILITY_YES' : 'AVAILABILITY_NO',
          responseRaw: isAvailable ? 'BOTH' : 'UNAVAILABLE',
          responseNormalized: isAvailable ? 'YES' : 'NO',
          respondedAt: now, responseSource: 'TEST_SIMULATION', updatedAt: now,
        });
        batchCount++; updated++;
        if (isAvailable) yesCount++; else noCount++;
        if (batchCount >= BATCH_LIMIT) { await batch.commit(); batch = db.batch(); batchCount = 0; }
      }
      if (batchCount > 0) await batch.commit();
    }

    // Mark test tokens as submitted
    const tokensSnap = await testCol('availabilityTokens').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    if (!tokensSnap.empty) {
      let tokenBatch = db.batch();
      let tokenBatchCount = 0;
      for (const tokenDoc of tokensSnap.docs) {
        if (tokenDoc.data().submittedAt) continue;
        tokenBatch.update(tokenDoc.ref, { submittedAt: now });
        tokenBatchCount++;
        if (tokenBatchCount >= BATCH_LIMIT) { await tokenBatch.commit(); tokenBatch = db.batch(); tokenBatchCount = 0; }
      }
      if (tokenBatchCount > 0) await tokenBatch.commit();
    }

    console.log(`[test-flow] Step 3: Simulated ${updated} responses (${yesCount} yes, ${noCount} no) mode=${mode}`);
    res.json({ success: true, step: 'simulate-responses', mode, updated, yesCount, noCount });
  } catch (error: any) {
    console.error('[test-flow] Error simulating responses:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Step 4: Run assignment (reads real operators/facilities, test_ for the rest) ──
router.post('/run-assignment/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;

    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    if (shiftsSnap.empty) return res.status(404).json({ error: 'לא נמצאו משמרות' });

    const results: Array<{ shiftId: string; title: string; assigned: number; standby: number; violations: string[] }> = [];

    // Real operators & facilities (shared data)
    const [operatorsSnap, facilitiesSnap] = await Promise.all([
      db.collection('operators').where('active', '==', true).get(),
      db.collection('facilities').where('active', '==', true).get(),
    ]);

    const facilityDefaultsById = new Map<string, { capacity: number; minCertified: number }>();
    const facilityInputs: FacilityInput[] = facilitiesSnap.docs.map(d => {
      const data = d.data();
      const capacity = Number(data.defaultCapacity || 5);
      const minCertified = Number(data.defaultMinCertified || 1);
      facilityDefaultsById.set(d.id, { capacity, minCertified });
      return { id: d.id, name: data.name || d.id, active: true, capacity };
    });

    // Settings
    const settingsSnap = await db.collection('settings').doc('global').get();
    const settingsData = settingsSnap.exists ? settingsSnap.data() : {} as any;
    const policy: AssignmentPolicyInput = {
      policyMode: settingsData?.assignmentPolicy?.policyMode || 'STRICT',
      priorityStrategy: settingsData?.assignmentPolicy?.priorityStrategy || 'RELIABILITY_SCORE',
      insufficientCertifiedPolicy: settingsData?.assignmentPolicy?.insufficientCertifiedPolicy,
      dynamicFacilityOpening: settingsData?.assignmentPolicy?.dynamicFacilityOpening,
    };

    for (const shiftDoc of shiftsSnap.docs) {
      const shiftData = shiftDoc.data();
      if (shiftData.status !== 'AVAILABILITY_OPEN') {
        results.push({ shiftId: shiftDoc.id, title: shiftData.title || shiftDoc.id, assigned: 0, standby: 0, violations: [`סטטוס ${shiftData.status} - דילוג`] });
        continue;
      }

      try {
        // Read test operatorShifts & shiftFacilities
        const [osSnap, sfSnap] = await Promise.all([
          testCol('operatorShifts').where('shiftId', '==', shiftDoc.id).get(),
          testCol('shiftFacilities').where('shiftId', '==', shiftDoc.id).where('active', '==', true).get(),
        ]);

        const yesOperatorIds = new Set<string>();
        for (const doc of osSnap.docs) {
          const state = doc.data().state;
          if (state === 'AVAILABILITY_YES' || state === 'FINAL_YES') yesOperatorIds.add(doc.data().operatorId);
        }

        if (yesOperatorIds.size === 0) {
          results.push({ shiftId: shiftDoc.id, title: shiftData.title, assigned: 0, standby: 0, violations: ['אין עובדים שאישרו זמינות'] });
          continue;
        }

        const operatorInputs: OperatorInput[] = operatorsSnap.docs
          .map(d => {
            const data = d.data();
            return {
              id: d.id, fullName: data.fullName || d.id, active: true,
              certLevel: Number(data.certLevel || 0),
              reliabilityScore: Number(data.reliabilityScore ?? 50),
              canBeAchmash: Boolean(data.canBeAchmash),
              certifiedFacilityIds: data.certifiedFacilityIds || [],
              createdAt: data.createdAt || '',
            };
          })
          .filter(o => yesOperatorIds.has(o.id));

        const shiftFacilities: ShiftFacilityRuntime[] = sfSnap.docs.map(d => {
          const row = d.data();
          const facilityId = String(row.facilityId);
          const defaults = facilityDefaultsById.get(facilityId) ?? { capacity: 5, minCertified: 1 };
          return {
            facilityId, active: true,
            capacity: row.capacityOverride != null ? Number(row.capacityOverride) : defaults.capacity,
            minCertified: row.minCertifiedOverride != null ? Number(row.minCertifiedOverride) : defaults.minCertified,
            maxNonCertified: row.maxNonCertifiedOverride != null ? Number(row.maxNonCertifiedOverride) : null,
          };
        });

        const engineResult = runAssignmentEngine({ operators: operatorInputs, facilities: facilityInputs, shiftFacilities, policy });
        const { assignments, violations } = engineResult;
        const operatorById = new Map(operatorInputs.map(o => [o.id, o]));
        const now = new Date().toISOString();

        // Delete old test assignments for this shift
        const oldAssSnap = await testCol('assignments').where('shiftId', '==', shiftDoc.id).get();
        let batch = db.batch();
        let opCount = 0;
        for (const d of oldAssSnap.docs) { batch.delete(d.ref); opCount++; if (opCount >= BATCH_LIMIT) { await batch.commit(); batch = db.batch(); opCount = 0; } }

        // Create new test assignments
        for (let idx = 0; idx < assignments.length; idx++) {
          const a = assignments[idx];
          const ref = testCol('assignments').doc();
          const op = operatorById.get(a.operatorId);
          batch.set(ref, {
            shiftId: shiftDoc.id, operatorId: a.operatorId, facilityId: a.facilityId,
            slotIndex: a.facilityId ? idx : null, status: a.status,
            byEngine: true, bypassedRule: a.bypassedRule || false, bypassReason: a.bypassReason || null,
            overrideReason: null, isAchmash: Boolean(op?.canBeAchmash),
            createdBy: 'test-flow', createdAt: now, updatedAt: now,
          });
          opCount++;
          if (opCount >= BATCH_LIMIT) { await batch.commit(); batch = db.batch(); opCount = 0; }
        }
        if (opCount > 0) await batch.commit();

        // Update test operatorShift states
        const assignmentByOp = new Map(assignments.map(a => [a.operatorId, a]));
        for (let i = 0; i < osSnap.docs.length; i += BATCH_LIMIT) {
          const chunk = osSnap.docs.slice(i, i + BATCH_LIMIT);
          const osBatch = db.batch();
          for (const doc of chunk) {
            const data = doc.data();
            const assignment = assignmentByOp.get(data.operatorId);
            if (!assignment) continue;
            const currentState = (data.state || 'FINAL_YES') as OperatorShiftState;
            const targetState = (assignment.status === 'ASSIGNED' ? 'ASSIGNED' : 'STANDBY') as OperatorShiftState;
            const transition = validateAndTransition(currentState, targetState);
            if (transition.ok) osBatch.update(doc.ref, { state: transition.nextState, updatedAt: now });
          }
          await osBatch.commit();
        }

        // Update test shift status
        const assignedCount = assignments.filter(a => a.status === 'ASSIGNED').length;
        const standbyCount = assignments.filter(a => a.status === 'STANDBY').length;
        await testCol('shifts').doc(shiftDoc.id).update({
          status: 'PENDING_APPROVAL', assignmentRanAt: now,
          assignedCount, standbyCount, approvedBy: null, approvedAt: null, updatedAt: now,
        });

        results.push({ shiftId: shiftDoc.id, title: shiftData.title, assigned: assignedCount, standby: standbyCount, violations });
      } catch (err: any) {
        results.push({ shiftId: shiftDoc.id, title: shiftData.title || shiftDoc.id, assigned: 0, standby: 0, violations: [`שגיאה: ${err.message}`] });
      }
    }

    const totalAssigned = results.reduce((sum, r) => sum + r.assigned, 0);
    const totalStandby = results.reduce((sum, r) => sum + r.standby, 0);
    console.log(`[test-flow] Step 4: ${totalAssigned} assigned, ${totalStandby} standby across ${results.length} shifts`);
    res.json({ success: true, step: 'run-assignment', totalAssigned, totalStandby, shiftsProcessed: results.length, results });
  } catch (error: any) {
    console.error('[test-flow] Error in run-assignment:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Step 5: Approve (test_ collections) ─────────────────────────────
router.post('/approve/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;
    const now = new Date().toISOString();
    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    let approved = 0, skipped = 0;
    let batch = db.batch();
    let batchCount = 0;

    for (const shiftDoc of shiftsSnap.docs) {
      if (shiftDoc.data().status !== 'PENDING_APPROVAL') { skipped++; continue; }
      batch.update(shiftDoc.ref, { status: 'PUBLISHED', approvedBy: 'test-flow', approvedAt: now, updatedAt: now });
      batchCount++; approved++;
      if (batchCount >= BATCH_LIMIT) { await batch.commit(); batch = db.batch(); batchCount = 0; }
    }
    if (batchCount > 0) await batch.commit();

    console.log(`[test-flow] Step 5: Approved ${approved} shifts (skipped ${skipped})`);
    res.json({ success: true, step: 'approve', approved, skipped });
  } catch (error: any) {
    console.error('[test-flow] Error in approve:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Status ──────────────────────────────────────────────────────────
router.get('/status/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;
    const wsDoc = await testCol('weeklySchedules').doc(weeklyScheduleId).get();
    if (!wsDoc.exists) return res.status(404).json({ error: 'לוח שבועי לא נמצא' });
    const wsData = wsDoc.data()!;

    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    const shifts = shiftsSnap.docs.map(d => {
      const data = d.data();
      return { id: d.id, title: data.title, status: data.status, dayOfWeek: data.dayOfWeek, shiftType: data.shiftType, startAt: data.startAt, endAt: data.endAt };
    }).sort((a, b) => a.dayOfWeek !== b.dayOfWeek ? a.dayOfWeek - b.dayOfWeek : (a.shiftType === 'MORNING' ? -1 : 1));

    const shiftIds = shiftsSnap.docs.map(d => d.id);
    const osStats: Record<string, { yes: number; no: number; pending: number }> = {};
    const assignmentStats: Record<string, { assigned: number; standby: number }> = {};

    for (let i = 0; i < shiftIds.length; i += 30) {
      const chunk = shiftIds.slice(i, i + 30);
      const [osSnap, assSnap] = await Promise.all([
        testCol('operatorShifts').where('shiftId', 'in', chunk).get(),
        testCol('assignments').where('shiftId', 'in', chunk).get(),
      ]);

      for (const doc of osSnap.docs) {
        const data = doc.data();
        const sid = data.shiftId;
        if (!osStats[sid]) osStats[sid] = { yes: 0, no: 0, pending: 0 };
        const st = data.state;
        if (st === 'AVAILABILITY_YES' || st === 'FINAL_YES' || st === 'ASSIGNED' || st === 'STANDBY') osStats[sid].yes++;
        else if (st === 'AVAILABILITY_NO' || st === 'FINAL_NO') osStats[sid].no++;
        else osStats[sid].pending++;
      }

      for (const doc of assSnap.docs) {
        const data = doc.data();
        const sid = data.shiftId;
        if (!assignmentStats[sid]) assignmentStats[sid] = { assigned: 0, standby: 0 };
        if (data.status === 'ASSIGNED') assignmentStats[sid].assigned++;
        else if (data.status === 'STANDBY') assignmentStats[sid].standby++;
      }
    }

    const tokensSnap = await testCol('availabilityTokens').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    const tokensSubmitted = tokensSnap.docs.filter(d => d.data().submittedAt).length;

    let currentStep = 'not_started';
    if (wsData.status === 'DRAFT') currentStep = 'shifts_created';
    else if (wsData.status === 'AVAILABILITY_SENT') {
      const statuses = shifts.map(s => s.status);
      if (statuses.some(s => s === 'PUBLISHED')) currentStep = 'approved';
      else if (statuses.some(s => s === 'PENDING_APPROVAL')) currentStep = 'assignment_done';
      else if (statuses.some(s => s === 'AVAILABILITY_OPEN')) {
        currentStep = Object.values(osStats).some(s => s.yes > 0 || s.no > 0) ? 'responses_received' : 'availability_sent';
      }
    }

    res.json({
      weeklyScheduleId, weekStartDate: wsData.weekStartDate, weekEndDate: wsData.weekEndDate,
      scheduleStatus: wsData.status, currentStep,
      shifts: shifts.map(s => ({ ...s, responses: osStats[s.id] || { yes: 0, no: 0, pending: 0 }, assignments: assignmentStats[s.id] || { assigned: 0, standby: 0 } })),
      tokens: { total: tokensSnap.size, submitted: tokensSubmitted, pending: tokensSnap.size - tokensSubmitted },
    });
  } catch (error: any) {
    console.error('[test-flow] Error in status:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Cleanup ─────────────────────────────────────────────────────────
router.delete('/cleanup/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;
    const shiftsSnap = await testCol('shifts').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    const shiftIds = shiftsSnap.docs.map(d => d.id);
    let deleted = 0;

    // Delete test assignments, operatorShifts, shiftFacilities per shift
    for (const shiftId of shiftIds) {
      for (const col of ['assignments', 'operatorShifts', 'shiftFacilities']) {
        const snap = await testCol(col).where('shiftId', '==', shiftId).get();
        let batch = db.batch();
        let batchCount = 0;
        for (const doc of snap.docs) {
          batch.delete(doc.ref); batchCount++; deleted++;
          if (batchCount >= BATCH_LIMIT) { await batch.commit(); batch = db.batch(); batchCount = 0; }
        }
        if (batchCount > 0) await batch.commit();
      }
    }

    // Delete test shifts
    let shiftBatch = db.batch();
    let shiftBatchCount = 0;
    for (const doc of shiftsSnap.docs) {
      shiftBatch.delete(doc.ref); shiftBatchCount++; deleted++;
      if (shiftBatchCount >= BATCH_LIMIT) { await shiftBatch.commit(); shiftBatch = db.batch(); shiftBatchCount = 0; }
    }
    if (shiftBatchCount > 0) await shiftBatch.commit();

    // Delete test tokens
    const tokensSnap = await testCol('availabilityTokens').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    let tokenBatch = db.batch();
    let tokenBatchCount = 0;
    for (const doc of tokensSnap.docs) {
      tokenBatch.delete(doc.ref); tokenBatchCount++; deleted++;
      if (tokenBatchCount >= BATCH_LIMIT) { await tokenBatch.commit(); tokenBatch = db.batch(); tokenBatchCount = 0; }
    }
    if (tokenBatchCount > 0) await tokenBatch.commit();

    // Delete test weekly availability
    const waSnap = await testCol('weeklyAvailability').where('weeklyScheduleId', '==', weeklyScheduleId).get();
    let waBatch = db.batch();
    let waBatchCount = 0;
    for (const doc of waSnap.docs) {
      waBatch.delete(doc.ref); waBatchCount++; deleted++;
      if (waBatchCount >= BATCH_LIMIT) { await waBatch.commit(); waBatch = db.batch(); waBatchCount = 0; }
    }
    if (waBatchCount > 0) await waBatch.commit();

    // Delete test weeklySchedule
    await testCol('weeklySchedules').doc(weeklyScheduleId).delete();
    deleted++;

    console.log(`[test-flow] Cleanup: deleted ${deleted} test documents`);
    res.json({ success: true, deleted });
  } catch (error: any) {
    console.error('[test-flow] Error in cleanup:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
