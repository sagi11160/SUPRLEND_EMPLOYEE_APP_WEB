import { Router, Request, Response } from 'express';
import { db } from '../lib/firebase-admin';
import { sendMessage, scheduleMessage, startTest, getTestStatus, updateTest, getConnectionStatus } from '../services/whatsapp-service';
import { getMessageTemplates, fillTemplate, formatDateHebrew } from '../services/settings-service';
import { createWeeklyShifts, deleteShift, deleteWeeklySchedule, sendAvailabilityLinks } from '../services/weekly-shift-service';
import { validateAndTransition, OperatorShiftState } from '../domain/operator-shift-machine';
import { getRequiredStaffFromFacilities } from '../services/staff-requirements';
import { createScheduleTokens } from './schedule';

const router = Router();

// Build availability message from Firestore settings
async function createMessage(employeeName: string, shiftDate: string): Promise<string> {
  const templates = await getMessageTemplates();
  return fillTemplate(templates.availability, {
    name: employeeName,
    date: formatDateHebrew(shiftDate),
  });
}

// Calculate message distribution
function calculateSchedule(totalMessages: number, startTime: Date): Array<{ scheduledAt: Date }> {
  const schedule: Array<{ scheduledAt: Date }> = [];

  if (totalMessages === 0) return schedule;

  // Distribution percentages
  const windows = [
    { startHour: 8, endHour: 12, percentage: 0.32 },
    { startHour: 13, endHour: 17, percentage: 0.32 },
    { startHour: 17, endHour: 20, percentage: 0.36 }
  ];

  let messageIndex = 0;
  let currentDay = new Date(startTime);

  // Find first valid window
  const currentHour = currentDay.getHours();
  let startWindowIndex = 0;

  for (let i = 0; i < windows.length; i++) {
    if (currentHour < windows[i].endHour) {
      startWindowIndex = i;
      break;
    }
  }

  // Calculate counts per window
  const counts = windows.map(w => Math.round(totalMessages * w.percentage));
  // Fix rounding errors
  const totalAssigned = counts.reduce((a, b) => a + b, 0);
  counts[counts.length - 1] += totalMessages - totalAssigned;

  for (let windowIndex = startWindowIndex; windowIndex < windows.length && messageIndex < totalMessages; windowIndex++) {
    const window = windows[windowIndex];
    const count = counts[windowIndex];

    if (count === 0) continue;

    const windowDuration = (window.endHour - window.startHour) * 60; // minutes
    const baseInterval = windowDuration / Math.max(count, 1);

    for (let i = 0; i < count && messageIndex < totalMessages; i++) {
      const scheduledAt = new Date(currentDay);
      scheduledAt.setHours(window.startHour, 0, 0, 0);
      scheduledAt.setMinutes(scheduledAt.getMinutes() + i * baseInterval);

      // Add random jitter (-1 to +2 minutes)
      const jitter = (Math.random() * 3 - 1) * 60 * 1000;
      scheduledAt.setTime(scheduledAt.getTime() + jitter);

      // Clamp to window
      const windowStart = new Date(currentDay);
      windowStart.setHours(window.startHour, 0, 0, 0);
      const windowEnd = new Date(currentDay);
      windowEnd.setHours(window.endHour, 0, 0, 0);

      if (scheduledAt < windowStart) scheduledAt.setTime(windowStart.getTime());
      if (scheduledAt > windowEnd) scheduledAt.setTime(windowEnd.getTime() - 30000);

      schedule.push({ scheduledAt });
      messageIndex++;
    }
  }

  // Sort by time
  schedule.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  return schedule;
}

/**
 * POST /api/shifts/start-process
 * Start the assignment process - actually send WhatsApp messages
 */
router.post('/start-process', async (req: Request, res: Response) => {
  try {
    const { shiftId, shiftDate, shiftType } = req.body;

    if (!shiftId || !shiftDate) {
      return res.status(400).json({ error: 'Missing shiftId or shiftDate' });
    }

    // Fetch employees from Firestore
    let employees: any[] = [];

    try {
      // Try operators collection first
      const operatorsSnap = await db.collection('operators').where('active', '==', true).get();

      if (!operatorsSnap.empty) {
        employees = operatorsSnap.docs.map(d => ({
          id: d.id,
          fullName: d.data().fullName || d.data().name || 'Unknown',
          phoneE164: d.data().phoneE164 || d.data().phone || '',
          certLevel: d.data().certLevel || 0
        }));
      }
    } catch (err) {
      console.error('Error fetching employees:', err);
    }

    const messageCount = employees.length;

    // Bug 6: return error if no employees found
    if (messageCount === 0) {
      return res.status(400).json({
        success: false,
        error: 'לא נמצאו עובדים פעילים לשליחת הודעות'
      });
    }

    // Bug 5: idempotency — check if process already started for this shift
    const existingOsSnap = await db.collection('operatorShifts')
      .where('shiftId', '==', shiftId)
      .limit(1)
      .get();
    if (!existingOsSnap.empty) {
      return res.status(409).json({
        success: false,
        error: 'תהליך השיבוץ כבר הופעל עבור משמרת זו'
      });
    }

    const now = new Date();

    // For ≤30 active operators: send all messages immediately
    // For >30: distribute across time windows (8-12, 13-17, 17-20)
    const IMMEDIATE_THRESHOLD = 30;
    const sendAllImmediately = messageCount <= IMMEDIATE_THRESHOLD;

    let schedule: Array<{ scheduledAt: Date }>;

    if (sendAllImmediately) {
      schedule = employees.map(() => ({ scheduledAt: now }));
      console.log(`⚡ ${messageCount} operators (≤${IMMEDIATE_THRESHOLD}) — sending all immediately`);
    } else {
      const shiftStart = new Date(shiftDate);
      const offsetMs = 48 * 60 * 60 * 1000;
      let scheduleStart = new Date(shiftStart.getTime() - offsetMs);
      if (scheduleStart.getTime() < now.getTime()) {
        scheduleStart = now;
      }
      schedule = calculateSchedule(messageCount, scheduleStart);
      console.log(`📅 ${messageCount} operators (>${IMMEDIATE_THRESHOLD}) — distributing across time windows`);
    }

    // Create operatorShift documents for each employee (AVAILABILITY_PENDING)
    // Firestore batch limit is 500 docs, so we chunk if needed
    const BATCH_LIMIT = 500;
    for (let i = 0; i < employees.length; i += BATCH_LIMIT) {
      const chunk = employees.slice(i, i + BATCH_LIMIT);
      const batch = db.batch();
      for (const employee of chunk) {
        const osRef = db.collection('operatorShifts').doc();
        batch.set(osRef, {
          shiftId,
          operatorId: employee.id,
          state: 'AVAILABILITY_PENDING',
          reminderCount: 0,
          responseRaw: null,
          responseNormalized: null,
          respondedAt: null,
          responseSource: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }
      await batch.commit();
    }
    console.log(`Created ${employees.length} operatorShift documents for shift ${shiftId}`);

    let scheduled = 0;
    let sentNow = 0;
    const errors: string[] = [];

    for (let i = 0; i < employees.length && i < schedule.length; i++) {
      const employee = employees[i];
      const { scheduledAt } = schedule[i];

      if (!employee.phoneE164) {
        errors.push(`No phone for ${employee.fullName}`);
        continue;
      }

      const message = await createMessage(employee.fullName, shiftDate);

      // If scheduled time is in the past or within 30 seconds, send now
      const timeDiff = scheduledAt.getTime() - Date.now();
      const sendImmediately = timeDiff < 30000;

      // Record message in Firestore messages collection with pending status
      let msgRef: FirebaseFirestore.DocumentReference | null = null;
      try {
        msgRef = await db.collection('messages').add({
          shiftId,
          employeeId: employee.id,
          employeeName: employee.fullName,
          employeePhone: employee.phoneE164,
          type: 'initial',
          content: message,
          status: sendImmediately ? 'sending' : 'scheduled',
          scheduledAt: scheduledAt.toISOString(),
          sentAt: null,
          createdAt: now.toISOString()
        });
      } catch (err) {
        console.error('Error writing message record:', err);
      }

      if (sendImmediately) {
        // Send immediately — if WhatsApp isn't connected, fall back to scheduled queue
        try {
          const result = await sendMessage(employee.phoneE164, message);
          if (result.success) {
            sentNow++;
            scheduled++;
            // Update message status to sent
            if (msgRef) {
              await msgRef.update({ status: 'sent', sentAt: new Date().toISOString() });
            }
          } else if (result.error === 'WhatsApp not connected') {
            // WhatsApp not ready yet — schedule for retry in 1 minute instead of marking as failed
            console.log(`⏳ WhatsApp not connected, scheduling message to ${employee.fullName} for retry`);
            await scheduleMessage(employee.phoneE164, message, new Date(Date.now() + 60_000));
            scheduled++;
            if (msgRef) {
              await msgRef.update({ status: 'scheduled', scheduledAt: new Date(Date.now() + 60_000).toISOString() });
            }
          } else {
            errors.push(`Failed to send to ${employee.fullName}: ${result.error}`);
            // Update message status to failed
            if (msgRef) {
              await msgRef.update({ status: 'failed', error: result.error });
            }
          }
        } catch (err: any) {
          errors.push(`Error sending to ${employee.fullName}: ${err.message}`);
          // Update message status to failed
          if (msgRef) {
            try { await msgRef.update({ status: 'failed', error: err.message }); } catch {}
          }
        }

        // Small delay between immediate sends to avoid rate limiting
        await new Promise(r => setTimeout(r, 500));
      } else {
        // Schedule for later
        const messageId = await scheduleMessage(employee.phoneE164, message, scheduledAt);
        scheduled++;
        console.log(`Scheduled message ${messageId} to ${employee.fullName} at ${scheduledAt.toISOString()}`);
      }
    }

    // Calculate required staff from facilities
    const { totalRequired, requiredCertified } = await getRequiredStaffFromFacilities(shiftId);

    // Update shift status in Firestore with computed staff requirements
    try {
      await db.collection('shifts').doc(shiftId).set({
        status: 'AVAILABILITY_OPEN',
        processStartedAt: now.toISOString(),
        messagesScheduled: scheduled,
        employeesFound: messageCount,
        requiredStaff: totalRequired,
        requiredCertified: requiredCertified,
        updatedAt: now.toISOString()
      }, { merge: true });
    } catch (err) {
      console.error('Error updating shift status:', err);
    }

    res.json({
      success: true,
      messagesScheduled: scheduled,
      sentImmediately: sentNow,
      employeesFound: messageCount,
      requiredStaff: totalRequired,
      requiredCertified: requiredCertified,
      phase1EndTime: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
      status: 'AVAILABILITY_OPEN',
      shiftType: shiftType || 'single',
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (error: any) {
    console.error('Error in start-process:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/shifts/:shiftId/status
 * Get shift status and response summary
 */
router.get('/:shiftId/status', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;

    // Fetch real data from Firestore
    let totalEmployees = 0;
    let certifiedCount = 0;

    try {
      const operatorsSnap = await db.collection('operators').where('active', '==', true).get();
      totalEmployees = operatorsSnap.size;
      certifiedCount = operatorsSnap.docs.filter(d => (d.data().certLevel || 0) > 0).length;

      if (totalEmployees === 0) {
        const employeesSnap = await db.collection('employees').where('active', '==', true).get();
        totalEmployees = employeesSnap.size;
        certifiedCount = employeesSnap.docs.filter(d => (d.data().certLevel || 0) > 0).length;
      }
    } catch (err) {
      console.error('Error fetching employee counts:', err);
    }

    // Get shift status
    let shiftStatus = 'DRAFT';
    let processStartedAt: string | null = null;
    try {
      const shiftDoc = await db.collection('shifts').doc(shiftId).get();
      if (shiftDoc.exists) {
        const data = shiftDoc.data()!;
        shiftStatus = data.status || 'DRAFT';
        processStartedAt = data.processStartedAt || null;
      }
    } catch (err) {
      console.error('Error fetching shift:', err);
    }

    // Query actual operatorShift responses
    let yesCount = 0;
    let noCount = 0;
    let pendingCount = 0;
    let unknownCount = 0;
    let certifiedYesCount = 0;

    try {
      const osSnap = await db.collection('operatorShifts')
        .where('shiftId', '==', shiftId)
        .get();

      // Collect operatorIds for YES responses to batch-fetch operator docs
      const yesOperatorIds: string[] = [];

      for (const doc of osSnap.docs) {
        const state = doc.data().state;
        if (state === 'AVAILABILITY_YES') {
          yesCount++;
          yesOperatorIds.push(doc.data().operatorId);
        } else if (state === 'AVAILABILITY_NO') {
          noCount++;
        } else if (state === 'AVAILABILITY_PENDING') {
          pendingCount++;
        } else if (state === 'AVAILABILITY_UNKNOWN') {
          unknownCount++;
        }
      }

      // Batch fetch operators to check certLevel (Firestore 'in' query supports up to 30 items)
      const operatorsMap = new Map<string, any>();
      for (let i = 0; i < yesOperatorIds.length; i += 30) {
        const chunk = yesOperatorIds.slice(i, i + 30);
        if (chunk.length > 0) {
          const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
          opsSnap.docs.forEach(d => operatorsMap.set(d.id, d.data()));
        }
      }

      // Count certified YES operators
      for (const opId of yesOperatorIds) {
        const opData = operatorsMap.get(opId);
        if (opData && (opData.certLevel || 0) > 0) {
          certifiedYesCount++;
        }
      }
    } catch (err) {
      console.error('Error fetching operatorShifts:', err);
    }

    // Calculate phase status
    const hoursSinceStart = processStartedAt
      ? (Date.now() - new Date(processStartedAt).getTime()) / (1000 * 60 * 60)
      : 0;
    const phase1Complete = hoursSinceStart >= 12;
    const phase2Started = phase1Complete && (pendingCount > 0 || unknownCount > 0);

    // Calculate required staff from facilities
    const { totalRequired, requiredCertified } = await getRequiredStaffFromFacilities(shiftId);

    res.json({
      shiftId,
      status: shiftStatus,
      totalEmployees,
      certifiedEmployees: certifiedCount,
      responsesReceived: yesCount + noCount,
      yesCount,
      noCount,
      pendingCount: pendingCount + unknownCount,
      certifiedYesCount,
      totalRequired,
      certifiedRequired: requiredCertified,
      phase1Complete,
      phase2Started
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/:shiftId/send-test
 * Send a test message to a specific phone number
 */
router.post('/:shiftId/send-test', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;
    const { phone, employeeName } = req.body;

    if (!phone) {
      return res.status(400).json({ error: 'Missing phone number' });
    }

    const shiftDoc = await db.collection('shifts').doc(shiftId).get();
    const shiftData = shiftDoc.exists ? shiftDoc.data() : null;
    const shiftDate = shiftData?.startAt || new Date().toISOString();

    const message = await createMessage(employeeName || 'עובד', shiftDate);

    const result = await sendMessage(phone, message);

    res.json({
      success: result.success,
      messageId: result.messageId,
      error: result.error
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/:shiftId/alert-manager
 * Send alert to manager about insufficient staff
 */
router.post('/:shiftId/alert-manager', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;
    const { managerPhone, managerName, shiftDate, missingCount } = req.body;

    const templates = await getMessageTemplates();
    const message = fillTemplate(templates.managerAlert, {
      name: managerName || 'מנהל',
      date: new Date(shiftDate).toLocaleDateString('he-IL'),
      missingCount: String(missingCount),
    });

    if (managerPhone) {
      const result = await sendMessage(managerPhone, message);
      res.json({
        success: result.success,
        message,
        sentTo: managerPhone,
        messageId: result.messageId,
        error: result.error
      });
    } else {
      res.json({
        success: false,
        message,
        error: 'No manager phone configured'
      });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/test-flow
 * End-to-end test: send availability msg to ONE operator, wait for response, assign.
 * Skips scheduling delays — everything happens immediately.
 */
router.post('/test-flow', async (req: Request, res: Response) => {
  try {
    const { shiftId, operatorId } = req.body;

    if (!shiftId || !operatorId) {
      return res.status(400).json({ error: 'Missing shiftId or operatorId' });
    }

    // Verify WhatsApp is connected
    const waStatus = getConnectionStatus();
    if (!waStatus.connected) {
      return res.status(400).json({ error: 'WhatsApp not connected. Connect first in the WhatsApp tab.' });
    }

    // 1. Fetch operator
    const operatorDoc = await db.collection('operators').doc(operatorId).get();
    let operator: any;
    if (operatorDoc.exists) {
      operator = { id: operatorDoc.id, ...operatorDoc.data() };
    } else {
      // Try employees collection
      const empDoc = await db.collection('employees').doc(operatorId).get();
      if (!empDoc.exists) {
        return res.status(404).json({ error: `Operator ${operatorId} not found` });
      }
      operator = { id: empDoc.id, ...empDoc.data() };
    }

    const phone = operator.phoneE164 || operator.phone || operator.phoneRaw;
    if (!phone) {
      return res.status(400).json({ error: `Operator ${operator.fullName || operator.name} has no phone number` });
    }
    const operatorName = operator.fullName || operator.name || 'עובד';

    // 2. Fetch shift
    const shiftDoc = await db.collection('shifts').doc(shiftId).get();
    if (!shiftDoc.exists) {
      return res.status(404).json({ error: `Shift ${shiftId} not found` });
    }
    const shiftData = shiftDoc.data()!;
    const shiftDate = shiftData.startAt || new Date().toISOString();

    // 3. Create operatorShift doc → AVAILABILITY_PENDING
    const now = new Date();
    const osRef = db.collection('operatorShifts').doc();
    await osRef.set({
      shiftId,
      operatorId,
      state: 'AVAILABILITY_PENDING',
      reminderCount: 0,
      responseRaw: null,
      responseNormalized: null,
      respondedAt: null,
      responseSource: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    });

    // 4. Start test tracker (for monitoring the response)
    const test = startTest(phone);
    updateTest(test.id, { operatorId, operatorShiftId: osRef.id });

    // 5. Send availability WhatsApp message immediately
    const message = await createMessage(operatorName, shiftDate);
    const sendResult = await sendMessage(phone, message);

    if (!sendResult.success) {
      updateTest(test.id, { status: 'failed', error: sendResult.error });
      return res.json({
        testId: test.id,
        step: 'send_failed',
        error: sendResult.error,
        operatorName,
        phone
      });
    }

    updateTest(test.id, { status: 'waiting', sentAt: now.toISOString(), messageId: sendResult.messageId });

    // Record in messages collection
    await db.collection('messages').add({
      shiftId,
      employeeId: operatorId,
      employeeName: operatorName,
      employeePhone: phone,
      type: 'initial',
      content: message,
      status: 'sent',
      scheduledAt: now.toISOString(),
      sentAt: now.toISOString(),
      createdAt: now.toISOString()
    });

    res.json({
      testId: test.id,
      operatorShiftId: osRef.id,
      step: 'waiting_for_response',
      operatorName,
      phone,
      shiftTitle: shiftData.title,
      shiftDate
    });

  } catch (error: any) {
    console.error('Error in test-flow:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/shifts/test-flow/:testId
 * Poll the status of a test flow. When response is received, also updates operatorShift.
 */
router.get('/test-flow/:testId', async (req: Request, res: Response) => {
  try {
    const test = getTestStatus(req.params.testId);
    if (!test) {
      return res.status(404).json({ error: 'Test not found' });
    }

    // If response received, update operatorShift in Firestore
    if (test.status === 'response_received') {
      const responseBody = (test.response || '').trim().toLowerCase();
      let normalized: 'YES' | 'NO' | 'UNKNOWN' = 'UNKNOWN';
      let newState = 'AVAILABILITY_UNKNOWN';

      if (responseBody.includes('כן') || responseBody === 'yes' || responseBody === '1') {
        normalized = 'YES';
        newState = 'AVAILABILITY_YES';
      } else if (responseBody.includes('לא') || responseBody === 'no' || responseBody === '0') {
        normalized = 'NO';
        newState = 'AVAILABILITY_NO';
      }

      // Update the operatorShift directly using stored ID (with state machine validation)
      try {
        const osId = (test as any).operatorShiftId;
        if (osId) {
          const osDoc = await db.collection('operatorShifts').doc(osId).get();
          const currentState = (osDoc.exists ? osDoc.data()?.state : 'AVAILABILITY_PENDING') as OperatorShiftState;
          const transition = validateAndTransition(currentState, newState as OperatorShiftState);

          if (transition.ok) {
            console.log(`📝 Updating operatorShift ${osId}: ${currentState} → ${transition.nextState}`);
            await db.collection('operatorShifts').doc(osId).update({
              state: transition.nextState,
              responseRaw: test.response,
              responseNormalized: normalized,
              respondedAt: test.respondedAt,
              responseSource: 'WHATSAPP',
              updatedAt: new Date().toISOString()
            });
            console.log(`✅ operatorShift ${osId} updated to ${transition.nextState}`);
          } else {
            console.warn(`⚠️ Invalid state transition for ${osId}: ${transition.reason}`);
          }
        } else {
          console.warn('⚠️ No operatorShiftId stored in test session, trying fallback search');
          // Fallback: search by operatorId
          const opId = (test as any).operatorId;
          const osSnap = opId
            ? await db.collection('operatorShifts')
                .where('operatorId', '==', opId)
                .where('state', '==', 'AVAILABILITY_PENDING')
                .limit(1)
                .get()
            : { docs: [] } as any;

          if (osSnap.docs[0]) {
            const currentState = (osSnap.docs[0].data().state || 'AVAILABILITY_PENDING') as OperatorShiftState;
            const transition = validateAndTransition(currentState, newState as OperatorShiftState);

            if (transition.ok) {
              await osSnap.docs[0].ref.update({
                state: transition.nextState,
                responseRaw: test.response,
                responseNormalized: normalized,
                respondedAt: test.respondedAt,
                responseSource: 'WHATSAPP',
                updatedAt: new Date().toISOString()
              });
            } else {
              console.warn(`⚠️ Invalid state transition (fallback): ${transition.reason}`);
            }
          }
        }
      } catch (err) {
        console.error('Error updating operatorShift from test:', err);
      }

      res.json({
        ...test,
        normalized,
        newState,
        step: 'response_processed'
      });
    } else {
      res.json(test);
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/create-weekly
 * Manually create weekly shifts for next week (or specified week).
 */
router.post('/create-weekly', async (req: Request, res: Response) => {
  try {
    const { weekStartDate } = req.body;
    let sundayDate: Date | undefined;

    if (weekStartDate) {
      sundayDate = new Date(weekStartDate);
      if (isNaN(sundayDate.getTime())) {
        return res.status(400).json({ error: 'Invalid weekStartDate' });
      }
    }

    const result = await createWeeklyShifts(sundayDate);
    res.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Error creating weekly shifts:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/shifts/:shiftId
 * Delete a shift (only DRAFT status).
 */
router.delete('/:shiftId', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;
    await deleteShift(shiftId);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting shift:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/:shiftId/approve
 * Manager approves a shift in PENDING_APPROVAL status.
 * Sends assignment notifications WITHOUT facility name.
 */
router.post('/:shiftId/approve', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;
    const { approvedBy } = req.body;

    // Verify shift is in PENDING_APPROVAL status
    const shiftDoc = await db.collection('shifts').doc(shiftId).get();
    if (!shiftDoc.exists) {
      return res.status(404).json({ error: 'Shift not found' });
    }

    const shiftData = shiftDoc.data()!;
    if (shiftData.status !== 'PENDING_APPROVAL') {
      return res.status(400).json({
        error: `המשמרת בסטטוס ${shiftData.status}, ניתן לאשר רק משמרות בסטטוס "ממתין לאישור"`
      });
    }

    // Phase 4: Require at least one achmash before approval
    const achmashSnap = await db.collection('assignments')
      .where('shiftId', '==', shiftId)
      .where('isAchmash', '==', true)
      .where('status', '==', 'ASSIGNED')
      .limit(1)
      .get();

    if (achmashSnap.empty) {
      return res.status(400).json({
        error: 'לא ניתן לאשר משמרת ללא אחמ"ש מוקצה. יש לשבץ אחמ"ש לפני האישור.'
      });
    }

    const now = new Date().toISOString();

    // Update shift status to PUBLISHED
    await db.collection('shifts').doc(shiftId).update({
      status: 'PUBLISHED',
      approvedBy: approvedBy || 'admin',
      approvedAt: now,
      updatedAt: now,
    });

    // Check if ALL shifts in this weekly schedule are now PUBLISHED
    let notified = 0;
    const weeklyScheduleId = shiftData.weeklyScheduleId;

    if (weeklyScheduleId) {
      const allWeekShiftsSnap = await db.collection('shifts')
        .where('weeklyScheduleId', '==', weeklyScheduleId)
        .get();

      const allPublished = allWeekShiftsSnap.docs.every(
        d => d.data().status === 'PUBLISHED'
      );

      if (allPublished) {
        // All shifts in the week are PUBLISHED — send weekly schedule links
        const baseUrl = process.env.FRONTEND_URL || 'https://suprlendemployeeappweb.web.app';
        const tokens = await createScheduleTokens(weeklyScheduleId);

        for (const { phone, operatorName, token } of tokens) {
          if (!phone) continue;
          const scheduleUrl = `${baseUrl}/schedule?token=${token}`;
          const message = `שלום ${operatorName}, לוח השיבוצים השבועי שלך מוכן!\nלצפייה: ${scheduleUrl}`;

          try {
            const result = await sendMessage(phone, message);
            if (result.success) notified++;
            await new Promise(r => setTimeout(r, 500));
          } catch (err) {
            console.error(`Failed to notify ${operatorName}:`, err);
          }
        }
      }
      // If not all published yet — no notifications sent (will be sent when last shift is approved)
    } else {
      // Non-weekly shift — send individual assignment notification (legacy)
      const assignmentsSnap = await db.collection('assignments')
        .where('shiftId', '==', shiftId)
        .where('status', '==', 'ASSIGNED')
        .get();

      const templates = await getMessageTemplates();
      const shiftDate = shiftData.startAt || '';

      for (const aDoc of assignmentsSnap.docs) {
        const assignment = aDoc.data();
        const operatorDoc = await db.collection('operators').doc(assignment.operatorId).get();
        if (!operatorDoc.exists) continue;

        const op = operatorDoc.data()!;
        const phone = op.phoneE164 || op.phone || '';
        if (!phone) continue;

        const message = fillTemplate(templates.finalAssignment, {
          name: op.fullName || 'עובד',
          date: formatDateHebrew(shiftDate),
        });

        try {
          const result = await sendMessage(phone, message);
          if (result.success) notified++;
          await new Promise(r => setTimeout(r, 500));
        } catch (err) {
          console.error(`Failed to notify ${op.fullName}:`, err);
        }
      }
    }

    // Log audit event
    await db.collection('auditEvents').add({
      actorUid: approvedBy || 'admin',
      actorRole: 'ADMIN',
      eventType: 'SHIFT_APPROVED',
      targetType: 'SHIFT',
      targetId: shiftId,
      before: { status: 'PENDING_APPROVAL' },
      after: { status: 'PUBLISHED', notified },
      reason: 'Manager approved shift assignments',
      shiftId,
      createdAt: now,
    });

    res.json({
      success: true,
      notified,
    });

  } catch (error: any) {
    console.error('Error approving shift:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/shifts/weekly-schedule/:weeklyScheduleId
 * Delete an entire weekly schedule and all its shifts.
 */
router.delete('/weekly-schedule/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;
    const result = await deleteWeeklySchedule(weeklyScheduleId);
    res.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Error deleting weekly schedule:', error);
    res.status(error.message.includes('לא נמצא') ? 404 : 500).json({ error: error.message });
  }
});

/**
 * GET /api/shifts/weekly-schedules
 * Get all weekly schedules with optional status filter.
 */
router.get('/weekly-schedules', async (req: Request, res: Response) => {
  try {
    const { status } = req.query;
    let query: FirebaseFirestore.Query = db.collection('weeklySchedules');

    if (status && typeof status === 'string') {
      query = query.where('status', '==', status);
    }

    const snap = await query.orderBy('weekStartDate', 'desc').limit(10).get();
    const schedules = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    res.json({ schedules });
  } catch (error: any) {
    console.error('Error fetching weekly schedules:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * PATCH /api/shifts/:shiftId
 * Update shift fields (times, maxOnBreak, shiftType, etc.)
 */
router.patch('/:shiftId', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.params;
    const allowedFields = ['title', 'startAt', 'endAt', 'shiftType', 'maxOnBreak', 'dayOfWeek', 'breakSlots'];
    const updates: Record<string, any> = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    updates.updatedAt = new Date().toISOString();

    await db.collection('shifts').doc(shiftId).update(updates);
    res.json({ success: true, updated: Object.keys(updates) });
  } catch (error: any) {
    console.error('Error updating shift:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/send-availability/:weeklyScheduleId
 * Start the assignment process for an entire weekly schedule:
 * 1. Send availability form links to all active operators via WhatsApp
 * 2. Transition all DRAFT shifts in the schedule to AVAILABILITY_OPEN
 * 3. Set 6-hour window for responses (availabilityExpiresAt)
 *
 * Sending rate follows the formula:
 *   workersPerMinute = 60 / (activeCount / 6)
 * Messages are distributed over 6 hours.
 */
router.post('/send-availability/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;

    // Check that the weekly schedule exists
    const wsDoc = await db.collection('weeklySchedules').doc(weeklyScheduleId).get();
    if (!wsDoc.exists) {
      return res.status(404).json({ error: 'לוח שבועי לא נמצא' });
    }

    // Check if already sent (idempotency)
    const wsData = wsDoc.data()!;
    // Removed restriction to allow resending availability
    // if (wsData.status === 'AVAILABILITY_SENT') {
    //   return res.status(409).json({ error: 'טופסי זמינות כבר נשלחו לשבוע זה' });
    // }

    // Send availability links with rate limiting.
    // `result.expiresAt` is the canonical expiry time used for tokens; reuse it
    // for all shift documents so tokens and shift expiry are always in sync.
    const result = await sendAvailabilityLinks(weeklyScheduleId);

    // Transition all DRAFT shifts to AVAILABILITY_OPEN
    const processStartedAt = new Date().toISOString();
    const availabilityExpiresAt = result.expiresAt; // same timestamp used for tokens

    const shiftsSnap = await db.collection('shifts')
      .where('weeklyScheduleId', '==', weeklyScheduleId)
      .get();

    const BATCH_LIMIT = 450;
    let batch = db.batch();
    let opCount = 0;
    let transitioned = 0;

    // Get active operators for operatorShift creation and staff calculation
    const activeOpsSnap = await db.collection('operators').where('active', '==', true).get();
    const employeesFound = activeOpsSnap.size;
    const activeOperators = activeOpsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    // Fetch facility defaults so shiftFacility capacity/minCertified can fall back correctly
    // shiftFacilities only store *override* values (null when not overridden).
    // The base values live on the `facilities` collection.
    const facilitiesSnap = await db.collection('facilities').get();
    const facilityDefaultsById = new Map<string, { defaultCapacity: number; defaultMinCertified: number }>();
    for (const fDoc of facilitiesSnap.docs) {
      const fd = fDoc.data();
      facilityDefaultsById.set(fDoc.id, {
        defaultCapacity: Number(fd.defaultCapacity || 3),
        defaultMinCertified: Number(fd.defaultMinCertified || 1),
      });
    }

    // Collect DRAFT shift IDs for operatorShift creation
    const draftShiftIds: string[] = [];

    for (const shiftDoc of shiftsSnap.docs) {
      const shiftData = shiftDoc.data();
      if (shiftData.status !== 'DRAFT') continue;

      draftShiftIds.push(shiftDoc.id);

      // Calculate required staff for each shift using correct facility defaults
      const sfSnap = await db.collection('shiftFacilities')
        .where('shiftId', '==', shiftDoc.id)
        .where('active', '==', true)
        .get();

      let totalRequired = 0;
      let requiredCertified = 0;
      for (const sf of sfSnap.docs) {
        const sfData = sf.data();
        const facilityDefaults = facilityDefaultsById.get(sfData.facilityId) ?? { defaultCapacity: 3, defaultMinCertified: 1 };
        totalRequired += sfData.capacityOverride != null ? sfData.capacityOverride : facilityDefaults.defaultCapacity;
        requiredCertified += sfData.minCertifiedOverride != null ? sfData.minCertifiedOverride : facilityDefaults.defaultMinCertified;
      }

      batch.update(shiftDoc.ref, {
        status: 'AVAILABILITY_OPEN',
        processStartedAt,
        availabilityExpiresAt,
        employeesFound,
        requiredStaff: totalRequired || 10,
        requiredCertified: requiredCertified || 1,
        updatedAt: processStartedAt,
      });
      opCount++;
      transitioned++;

      if (opCount >= BATCH_LIMIT) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }

    if (opCount > 0) await batch.commit();

    // Create operatorShift documents for each operator × each shift
    // This is required for the WhatsApp response handler and auto-assignment to work
    let osCreated = 0;
    let osBatch = db.batch();
    let osBatchCount = 0;

    for (const shiftId of draftShiftIds) {
      for (const op of activeOperators) {
        const osRef = db.collection('operatorShifts').doc();
        osBatch.set(osRef, {
          shiftId,
          operatorId: op.id,
          state: 'AVAILABILITY_PENDING',
          reminderCount: 0,
          responseRaw: null,
          responseNormalized: null,
          respondedAt: null,
          responseSource: null,
          createdAt: processStartedAt,
          updatedAt: processStartedAt,
        });
        osBatchCount++;
        osCreated++;

        if (osBatchCount >= BATCH_LIMIT) {
          await osBatch.commit();
          osBatch = db.batch();
          osBatchCount = 0;
        }
      }
    }

    if (osBatchCount > 0) await osBatch.commit();

    console.log(`✅ Transitioned ${transitioned} shifts to AVAILABILITY_OPEN, created ${osCreated} operatorShifts, sent ${result.sent} forms`);

    res.json({
      success: true,
      ...result,
      transitioned,
      availabilityExpiresAt,
    });
  } catch (error: any) {
    console.error('Error sending availability links:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/shifts/resend-failed
 * Resend availability messages that failed (e.g., WhatsApp wasn't ready).
 * Finds messages with status='failed' for a shift and resends them.
 */
router.post('/resend-failed', async (req: Request, res: Response) => {
  try {
    const { shiftId } = req.body;
    if (!shiftId) {
      return res.status(400).json({ error: 'Missing shiftId' });
    }

    // Check WhatsApp is connected before trying
    const waStatus = getConnectionStatus();
    if (!waStatus.connected) {
      return res.status(503).json({ error: 'WhatsApp לא מחובר. חבר קודם ואז נסה שוב.' });
    }

    // Find failed messages for this shift
    const failedSnap = await db.collection('messages')
      .where('shiftId', '==', shiftId)
      .where('status', '==', 'failed')
      .get();

    if (failedSnap.empty) {
      return res.json({ success: true, resent: 0, message: 'אין הודעות שנכשלו למשמרת זו' });
    }

    let resent = 0;
    const errors: string[] = [];

    for (const msgDoc of failedSnap.docs) {
      const msgData = msgDoc.data();
      const phone = msgData.employeePhone;
      const content = msgData.content;

      if (!phone || !content) {
        errors.push(`Missing phone/content for message ${msgDoc.id}`);
        continue;
      }

      const result = await sendMessage(phone, content);
      if (result.success) {
        await msgDoc.ref.update({
          status: 'sent',
          sentAt: new Date().toISOString(),
          resentAt: new Date().toISOString()
        });
        resent++;
        console.log(`✅ Resent message to ${msgData.employeeName || phone}`);
      } else {
        errors.push(`Failed: ${msgData.employeeName || phone} — ${result.error}`);
      }

      // Small delay between sends
      await new Promise(r => setTimeout(r, 500));
    }

    res.json({ success: true, resent, total: failedSnap.size, errors });
  } catch (error: any) {
    console.error('Error resending failed messages:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
