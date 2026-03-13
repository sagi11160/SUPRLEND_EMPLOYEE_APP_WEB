import { Router, Request, Response } from 'express';
import { db } from '../lib/firebase-admin';
import * as crypto from 'crypto';

const router = Router();

/**
 * GET /api/schedule/:token
 * Get an operator's weekly assignment schedule.
 * Returns all assignments for the week, grouped by day with facility names.
 */
router.get('/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;

    // Find the schedule token
    const tokenDoc = await db.collection('scheduleTokens').doc(token).get();
    if (!tokenDoc.exists) {
      return res.status(404).json({ error: 'קישור לא נמצא או שפג תוקפו' });
    }

    const tokenData = tokenDoc.data()!;

    // Check expiration (30 days)
    if (tokenData.expiresAt && new Date(tokenData.expiresAt) < new Date()) {
      return res.status(410).json({ error: 'הקישור פג תוקף' });
    }

    const { operatorId, weeklyScheduleId } = tokenData;

    // Get operator name
    const operatorDoc = await db.collection('operators').doc(operatorId).get();
    const operatorName = operatorDoc.exists ? (operatorDoc.data()?.fullName || '') : '';

    // Get all shifts for this week
    const shiftsSnap = await db.collection('shifts')
      .where('weeklyScheduleId', '==', weeklyScheduleId)
      .get();

    // Get all assignments for this operator in these shifts
    const shiftIds = shiftsSnap.docs.map(d => d.id);
    const assignmentsSnap = await db.collection('assignments')
      .where('operatorId', '==', operatorId)
      .get();

    // Build assignment lookup: shiftId → assignment
    const assignmentByShift = new Map<string, FirebaseFirestore.DocumentData>();
    for (const aDoc of assignmentsSnap.docs) {
      const a = aDoc.data();
      if (shiftIds.includes(a.shiftId) && a.status !== 'CANCELED') {
        assignmentByShift.set(a.shiftId, a);
      }
    }

    // Get all facilities for name lookup
    const facilitiesSnap = await db.collection('facilities').get();
    const facilityById = new Map<string, string>();
    for (const fDoc of facilitiesSnap.docs) {
      facilityById.set(fDoc.id, fDoc.data().name || fDoc.id);
    }

    // Get weekly schedule dates
    const wsDoc = await db.collection('weeklySchedules').doc(weeklyScheduleId).get();
    const wsData = wsDoc.exists ? wsDoc.data()! : {};

    // Build schedule grouped by day
    interface DaySchedule {
      dayOfWeek: number;
      date: string;
      shifts: Array<{
        shiftType: string;
        startAt: string;
        endAt: string;
        status: string;
        assignment: {
          facilityName: string | null;
          assignmentStatus: string; // ASSIGNED | STANDBY
          isAchmash: boolean;
        } | null;
      }>;
    }

    const dayMap = new Map<number, DaySchedule>();

    for (const shiftDoc of shiftsSnap.docs) {
      const s = shiftDoc.data();
      const dow = s.dayOfWeek ?? 0;

      if (!dayMap.has(dow)) {
        const dateStr = s.startAt ? s.startAt.split('T')[0] : '';
        dayMap.set(dow, { dayOfWeek: dow, date: dateStr, shifts: [] });
      }

      const assignment = assignmentByShift.get(shiftDoc.id);

      dayMap.get(dow)!.shifts.push({
        shiftType: s.shiftType || 'FULL_DAY',
        startAt: s.startAt || '',
        endAt: s.endAt || '',
        status: s.status || '',
        assignment: assignment ? {
          facilityName: assignment.facilityId ? (facilityById.get(assignment.facilityId) || null) : null,
          assignmentStatus: assignment.status || 'STANDBY',
          isAchmash: Boolean(assignment.isAchmash),
        } : null,
      });
    }

    // Sort days and shifts within each day
    const schedule = Array.from(dayMap.values())
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
      .map(day => ({
        ...day,
        shifts: day.shifts.sort((a, b) => {
          if (a.shiftType === 'MORNING' && b.shiftType === 'EVENING') return -1;
          if (a.shiftType === 'EVENING' && b.shiftType === 'MORNING') return 1;
          return 0;
        }),
      }));

    res.json({
      operatorName,
      weekStartDate: wsData.weekStartDate || '',
      weekEndDate: wsData.weekEndDate || '',
      schedule,
    });

  } catch (error: any) {
    console.error('Error fetching schedule:', error);
    res.status(500).json({ error: error.message });
  }
});


/**
 * Create schedule tokens for all operators in a weekly schedule.
 * Called internally when all shifts in a week are PUBLISHED.
 * Returns the created tokens for sending via WhatsApp.
 */
export async function createScheduleTokens(weeklyScheduleId: string): Promise<
  Array<{ operatorId: string; token: string; operatorName: string; phone: string }>
> {
  // Get all shifts in this week
  const shiftsSnap = await db.collection('shifts')
    .where('weeklyScheduleId', '==', weeklyScheduleId)
    .get();

  const shiftIds = shiftsSnap.docs.map(d => d.id);

  // Get all ASSIGNED operators for any shift in this week
  const operatorIds = new Set<string>();
  for (const shiftId of shiftIds) {
    const assignSnap = await db.collection('assignments')
      .where('shiftId', '==', shiftId)
      .where('status', '==', 'ASSIGNED')
      .get();
    for (const doc of assignSnap.docs) {
      operatorIds.add(doc.data().operatorId);
    }
  }

  if (operatorIds.size === 0) return [];

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days

  const tokens: Array<{ operatorId: string; token: string; operatorName: string; phone: string }> = [];
  const batch = db.batch();

  for (const opId of operatorIds) {
    // Check if token already exists for this operator + schedule
    const existingSnap = await db.collection('scheduleTokens')
      .where('operatorId', '==', opId)
      .where('weeklyScheduleId', '==', weeklyScheduleId)
      .limit(1)
      .get();

    if (!existingSnap.empty) {
      // Token already exists — reuse it
      const existing = existingSnap.docs[0];
      const opDoc = await db.collection('operators').doc(opId).get();
      const opData = opDoc.exists ? opDoc.data()! : {};
      tokens.push({
        operatorId: opId,
        token: existing.id,
        operatorName: opData.fullName || '',
        phone: opData.phoneE164 || opData.phone || '',
      });
      continue;
    }

    const tokenId = crypto.randomBytes(16).toString('hex');
    const tokenRef = db.collection('scheduleTokens').doc(tokenId);

    const opDoc = await db.collection('operators').doc(opId).get();
    const opData = opDoc.exists ? opDoc.data()! : {};

    batch.set(tokenRef, {
      operatorId: opId,
      weeklyScheduleId,
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString(),
    });

    tokens.push({
      operatorId: opId,
      token: tokenId,
      operatorName: opData.fullName || '',
      phone: opData.phoneE164 || opData.phone || '',
    });
  }

  await batch.commit();
  return tokens;
}

export default router;
