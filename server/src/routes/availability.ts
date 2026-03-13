import { Router, Request, Response } from 'express';
import { db } from '../lib/firebase-admin';
import * as crypto from 'crypto';
import { autoAssignSingleOperator } from '../services/auto-assignment-service';

const router = Router();

/**
 * GET /api/availability/:token
 * Get availability form data for an operator token.
 * Returns shifts for the week and operator info.
 */
router.get('/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;

    // Find the token — check both regular and test collections
    let tokenDoc;
    let isTestToken = false;
    for (const collName of ['availabilityTokens', 'test_availabilityTokens']) {
      const snap = await db.collection(collName)
        .where('id', '==', token)
        .limit(1)
        .get();
      if (!snap.empty) {
        tokenDoc = snap.docs[0];
        isTestToken = collName.startsWith('test_');
        break;
      }
      const directDoc = await db.collection(collName).doc(token).get();
      if (directDoc.exists) {
        tokenDoc = directDoc;
        isTestToken = collName.startsWith('test_');
        break;
      }
    }

    if (!tokenDoc) {
      return res.status(404).json({ error: 'טוקן לא נמצא או שפג תוקפו' });
    }

    const tokenData = tokenDoc.data()!;
    const prefix = isTestToken ? 'test_' : '';

    // Check expiration
    if (tokenData.expiresAt && new Date(tokenData.expiresAt) < new Date()) {
      return res.status(410).json({ error: 'הטוקן פג תוקף' });
    }

    // Check if already submitted — return no personal data
    if (tokenData.submittedAt) {
      return res.status(200).json({ alreadySubmitted: true });
    }

    // Get the weekly schedule
    const wsDoc = await db.collection(`${prefix}weeklySchedules`).doc(tokenData.weeklyScheduleId).get();
    if (!wsDoc.exists) {
      return res.status(404).json({ error: 'לוח שבועי לא נמצא' });
    }
    const wsData = wsDoc.data()!;

    // Get shifts for this week
    const shiftsSnap = await db.collection(`${prefix}shifts`)
      .where('weeklyScheduleId', '==', tokenData.weeklyScheduleId)
      .get();

    const shifts = shiftsSnap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        title: data.title,
        startAt: data.startAt,
        endAt: data.endAt,
        dayOfWeek: data.dayOfWeek,
        shiftType: data.shiftType,
      };
    }).sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.shiftType === 'MORNING' && b.shiftType === 'EVENING') return -1;
      return 1;
    });

    // Get operator name
    const operatorDoc = await db.collection('operators').doc(tokenData.operatorId).get();
    const operatorName = operatorDoc.exists ? (operatorDoc.data()?.fullName || '') : '';

    res.json({
      operatorName,
      weekStartDate: wsData.weekStartDate,
      weekEndDate: wsData.weekEndDate,
      shifts,
      alreadySubmitted: false,
    });

  } catch (error: any) {
    console.error('Error fetching availability:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/availability/:token
 * Submit availability responses.
 * Body: { responses: { [dayOfWeek]: "MORNING" | "EVENING" | "BOTH" | "UNAVAILABLE" } }
 */
router.post('/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    const { responses } = req.body;

    if (!responses || typeof responses !== 'object') {
      return res.status(400).json({ error: 'Missing responses' });
    }

    // Find the token — check both regular and test collections
    let tokenDoc;
    let isTestToken = false;
    for (const collName of ['availabilityTokens', 'test_availabilityTokens']) {
      const snap = await db.collection(collName)
        .where('id', '==', token)
        .limit(1)
        .get();
      if (!snap.empty) {
        tokenDoc = snap.docs[0];
        isTestToken = collName.startsWith('test_');
        break;
      }
      const directDoc = await db.collection(collName).doc(token).get();
      if (directDoc.exists) {
        tokenDoc = directDoc;
        isTestToken = collName.startsWith('test_');
        break;
      }
    }

    if (!tokenDoc) {
      return res.status(404).json({ error: 'טוקן לא נמצא' });
    }

    const tokenData = tokenDoc.data()!;

    // Check expiration
    if (tokenData.expiresAt && new Date(tokenData.expiresAt) < new Date()) {
      return res.status(410).json({ error: 'הטוקן פג תוקף' });
    }

    const now = new Date().toISOString();
    const prefix = isTestToken ? 'test_' : '';

    // Save the availability response
    const responseRef = db.collection(`${prefix}weeklyAvailability`).doc();
    await responseRef.set({
      operatorId: tokenData.operatorId,
      weeklyScheduleId: tokenData.weeklyScheduleId,
      tokenId: tokenDoc.id,
      responses,
      submittedAt: now,
      updatedAt: now,
    });

    // Mark token as submitted
    await tokenDoc.ref.update({
      submittedAt: now,
    });

    // Update existing operatorShift entries based on availability responses.
    // The send-availability route creates AVAILABILITY_PENDING records for all operators.
    // Here we update them to YES or NO based on the form submission.
    const shiftsSnap = await db.collection(`${prefix}shifts`)
      .where('weeklyScheduleId', '==', tokenData.weeklyScheduleId)
      .get();

    // Fetch existing operatorShifts for this operator in this schedule
    const existingOsSnap = await db.collection(`${prefix}operatorShifts`)
      .where('operatorId', '==', tokenData.operatorId)
      .get();

    // Build lookup: shiftId → operatorShift doc
    const osByShift = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const doc of existingOsSnap.docs) {
      const d = doc.data();
      if (shiftsSnap.docs.some(s => s.id === d.shiftId)) {
        osByShift.set(d.shiftId, doc);
      }
    }

    const batch = db.batch();
    let createdCount = 0;

    for (const shiftDoc of shiftsSnap.docs) {
      const shiftData = shiftDoc.data();
      const dayOfWeek = shiftData.dayOfWeek;
      const shiftType = shiftData.shiftType; // MORNING, EVENING, FULL_DAY

      const dayResponse = responses[String(dayOfWeek)];

      // Check if the response matches this shift type
      const isAvailable = dayResponse && dayResponse !== 'UNAVAILABLE' && (
        dayResponse === 'BOTH' ||
        (dayResponse === 'MORNING' && shiftType === 'MORNING') ||
        (dayResponse === 'EVENING' && shiftType === 'EVENING') ||
        shiftType === 'FULL_DAY'
      );

      const existingOs = osByShift.get(shiftDoc.id);
      const newState = isAvailable ? 'AVAILABILITY_YES' : 'AVAILABILITY_NO';

      if (existingOs) {
        // Update existing operatorShift record
        batch.update(existingOs.ref, {
          state: newState,
          responseRaw: dayResponse || 'UNAVAILABLE',
          responseNormalized: isAvailable ? 'YES' : 'NO',
          respondedAt: now,
          responseSource: 'AVAILABILITY_FORM',
          updatedAt: now,
        });
      } else {
        // Create new record if none exists (fallback for start-process flow)
        const osRef = db.collection(`${prefix}operatorShifts`).doc();
        batch.set(osRef, {
          shiftId: shiftDoc.id,
          operatorId: tokenData.operatorId,
          state: newState,
          reminderCount: 0,
          responseRaw: dayResponse || 'UNAVAILABLE',
          responseNormalized: isAvailable ? 'YES' : 'NO',
          respondedAt: now,
          responseSource: 'AVAILABILITY_FORM',
          createdAt: now,
          updatedAt: now,
        });
      }

      if (isAvailable) createdCount++;
    }

    await batch.commit();

    // ── Auto-assign operator to each shift they said YES to ──────────
    // This runs AFTER state updates, so operatorShift is already AVAILABILITY_YES.
    const autoAssignResults: Array<{ shiftId: string; status: string; facilityId: string | null }> = [];
    for (const shiftDoc of shiftsSnap.docs) {
      const shiftData = shiftDoc.data();
      const dayOfWeek = shiftData.dayOfWeek;
      const shiftType = shiftData.shiftType;
      const dayResponse = responses[String(dayOfWeek)];
      const isAvailable = dayResponse && dayResponse !== 'UNAVAILABLE' && (
        dayResponse === 'BOTH' ||
        (dayResponse === 'MORNING' && shiftType === 'MORNING') ||
        (dayResponse === 'EVENING' && shiftType === 'EVENING') ||
        shiftType === 'FULL_DAY'
      );
      if (isAvailable) {
        try {
          const result = await autoAssignSingleOperator(shiftDoc.id, tokenData.operatorId, prefix);
          autoAssignResults.push({ shiftId: shiftDoc.id, status: result.status, facilityId: result.facilityId });
        } catch (assignErr: any) {
          console.error(`Failed to auto-assign operator ${tokenData.operatorId} to shift ${shiftDoc.id}:`, assignErr);
        }
      }
    }

    const assignedCount = autoAssignResults.filter(r => r.status === 'ASSIGNED').length;
    const standbyCount = autoAssignResults.filter(r => r.status === 'STANDBY').length;
    console.log(`🤖 Auto-assign results for ${tokenData.operatorId}: ${assignedCount} assigned, ${standbyCount} standby`);

    res.json({
      success: true,
      shiftsConfirmed: createdCount,
      autoAssigned: assignedCount,
      standby: standbyCount,
    });

    // Archive then delete the token — truly one-time use.
    // Do this AFTER responding so the client always gets a success reply
    // even if the cleanup step fails (failures are logged, not fatal).
    try {
      await db.collection('usedTokens').doc(tokenDoc.id).set({
        tokenId: tokenDoc.id,
        operatorId: tokenData.operatorId,
        weeklyScheduleId: tokenData.weeklyScheduleId,
        submittedAt: now,
        isTestToken,
      });
      await tokenDoc.ref.delete();
    } catch (cleanupErr: any) {
      console.error('Failed to archive/delete token after submission:', cleanupErr);
    }

  } catch (error: any) {
    console.error('Error submitting availability:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/availability/status/:weeklyScheduleId
 * Get availability response status for a weekly schedule (admin view).
 */
router.get('/status/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;

    // Get all tokens for this schedule
    const tokensSnap = await db.collection('availabilityTokens')
      .where('weeklyScheduleId', '==', weeklyScheduleId)
      .get();

    const submitted: string[] = [];
    const pending: string[] = [];

    for (const doc of tokensSnap.docs) {
      const data = doc.data();
      if (data.submittedAt) {
        submitted.push(data.operatorId);
      } else {
        pending.push(data.operatorId);
      }
    }

    // Get operator names
    const allIds = [...submitted, ...pending];
    const operatorNames = new Map<string, string>();

    for (let i = 0; i < allIds.length; i += 30) {
      const chunk = allIds.slice(i, i + 30);
      if (chunk.length > 0) {
        const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
        opsSnap.docs.forEach(d => operatorNames.set(d.id, d.data().fullName || ''));
      }
    }

    res.json({
      total: tokensSnap.size,
      submittedCount: submitted.length,
      pendingCount: pending.length,
      submitted: submitted.map(id => ({ id, name: operatorNames.get(id) || id })),
      pending: pending.map(id => ({ id, name: operatorNames.get(id) || id })),
    });

  } catch (error: any) {
    console.error('Error fetching availability status:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/availability/create-tokens/:weeklyScheduleId
 * Create availability tokens for all active operators.
 */
router.post('/create-tokens/:weeklyScheduleId', async (req: Request, res: Response) => {
  try {
    const { weeklyScheduleId } = req.params;

    // Verify weekly schedule exists
    const wsDoc = await db.collection('weeklySchedules').doc(weeklyScheduleId).get();
    if (!wsDoc.exists) {
      return res.status(404).json({ error: 'Weekly schedule not found' });
    }

    // Get active operators
    const operatorsSnap = await db.collection('operators')
      .where('active', '==', true)
      .get();

    if (operatorsSnap.empty) {
      return res.status(400).json({ error: 'No active operators found' });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 1 week

    const batch = db.batch();
    const tokens: Array<{ operatorId: string; token: string; operatorName: string; phone: string }> = [];

    for (const opDoc of operatorsSnap.docs) {
      const opData = opDoc.data();
      const tokenId = crypto.randomBytes(16).toString('hex');

      const tokenRef = db.collection('availabilityTokens').doc(tokenId);
      batch.set(tokenRef, {
        id: tokenId,
        operatorId: opDoc.id,
        operatorName: opData.fullName || '',
        weeklyScheduleId,
        expiresAt: expiresAt.toISOString(),
        submittedAt: null,
        createdAt: now.toISOString(),
      });

      tokens.push({
        operatorId: opDoc.id,
        token: tokenId,
        operatorName: opData.fullName || '',
        phone: opData.phoneE164 || opData.phone || '',
      });
    }

    await batch.commit();

    res.json({
      success: true,
      tokensCreated: tokens.length,
      tokens,
    });

  } catch (error: any) {
    console.error('Error creating availability tokens:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
