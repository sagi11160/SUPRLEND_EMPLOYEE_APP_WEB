import { db } from '../lib/firebase-admin';
import { sendMessage } from './whatsapp-service';
import { getMessageTemplates, fillTemplate } from './settings-service';
import { getRequiredStaffFromFacilities } from './staff-requirements';

// Reminder configuration
const REMINDER_CONFIG = {
  firstReminderHours: 4,     // First reminder after 4 hours
  secondReminderHours: 8,    // Second reminder after 8 hours
  finalReminderHours: 12,    // Final reminder after 12 hours (before phase 2)
  managerAlertHours: 24      // Alert manager 24 hours before shift
};

interface ShiftWithResponses {
  shiftId: string;
  shiftDate: string;
  status: string;
  processStartedAt: string;
  operatorShifts: Array<{
    id: string;
    operatorId: string;
    phone: string;
    fullName: string;
    state: string;
    reminderCount: number;
    lastReminderAt?: string;
  }>;
}

/**
 * Send reminders to operators who haven't responded
 */
export async function sendReminders(): Promise<{
  sent: number;
  skipped: number;
  errors: string[];
}> {
  const result = {
    sent: 0,
    skipped: 0,
    errors: [] as string[]
  };

  // Only run between 08:00 and 23:00 Israel time
  const now = new Date();
  const israelHour = parseInt(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jerusalem' }));

  if (israelHour < 8 || israelHour >= 23) {
    console.log('Outside reminder window (08:00-23:00 Israel time)');
    return result;
  }

  // Skip lunch hour
  if (israelHour === 12) {
    console.log('Lunch hour, skipping reminders');
    return result;
  }

  try {
    // Find shifts in COLLECTING status
    const shiftsSnapshot = await db
      .collection('shifts')
      .where('status', '==', 'AVAILABILITY_OPEN')
      .get();

    for (const shiftDoc of shiftsSnapshot.docs) {
      const shiftData = shiftDoc.data();
      const shiftId = shiftDoc.id;
      const processStartedAt = new Date(shiftData.processStartedAt || shiftData.createdAt);
      const hoursSinceStart = (Date.now() - processStartedAt.getTime()) / (1000 * 60 * 60);

      // After first 12 hours (phase 2): check what's actually missing
      let onlyCertifiedMissing = false;
      if (hoursSinceStart >= 12) {
        const allOsSnap = await db.collection('operatorShifts')
          .where('shiftId', '==', shiftId).get();

        let totalYes = 0;
        let certifiedYes = 0;
        const yesOperatorIds: string[] = [];
        for (const doc of allOsSnap.docs) {
          if (doc.data().state === 'AVAILABILITY_YES') {
            totalYes++;
            yesOperatorIds.push(doc.data().operatorId);
          }
        }

        // Batch fetch operators to check certLevel (Firestore 'in' supports up to 30 items)
        const opsMap = new Map<string, any>();
        for (let i = 0; i < yesOperatorIds.length; i += 30) {
          const chunk = yesOperatorIds.slice(i, i + 30);
          if (chunk.length > 0) {
            const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
            opsSnap.docs.forEach(d => opsMap.set(d.id, d.data()));
          }
        }
        for (const opId of yesOperatorIds) {
          const opData = opsMap.get(opId);
          if (opData && (opData.certLevel || 0) > 0) {
            certifiedYes++;
          }
        }

        // Get required counts from facilities
        const staffReq = await getRequiredStaffFromFacilities(shiftId);
        const totalRequired = staffReq.totalRequired;
        const requiredCertified = staffReq.requiredCertified;

        // If enough total workers AND enough certified → skip reminders entirely
        if (totalYes >= totalRequired && certifiedYes >= requiredCertified) {
          console.log(`Shift ${shiftId}: sufficient staff (${totalYes}/${totalRequired}, certified ${certifiedYes}/${requiredCertified}) - skipping reminders`);
          continue;
        }

        // If enough total workers but missing certified → only remind certified operators
        if (totalYes >= totalRequired && certifiedYes < requiredCertified) {
          onlyCertifiedMissing = true;
          console.log(`Shift ${shiftId}: enough total (${totalYes}/${totalRequired}) but missing certified (${certifiedYes}/${requiredCertified}) - reminding only certified`);
        }
      }

      // Find operatorShifts that need reminders
      const operatorShiftsSnapshot = await db
        .collection('operatorShifts')
        .where('shiftId', '==', shiftId)
        .where('state', 'in', ['AVAILABILITY_PENDING', 'AVAILABILITY_UNKNOWN'])
        .get();

      // Pre-fetch all operators needed for reminders (batch to avoid N+1)
      const reminderOperatorIds = operatorShiftsSnapshot.docs.map(d => d.data().operatorId);
      const reminderOpsMap = new Map<string, any>();
      for (let i = 0; i < reminderOperatorIds.length; i += 30) {
        const chunk = reminderOperatorIds.slice(i, i + 30);
        if (chunk.length > 0) {
          const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
          opsSnap.docs.forEach(d => reminderOpsMap.set(d.id, d.data()));
        }
      }

      for (const osDoc of operatorShiftsSnapshot.docs) {
        const osData = osDoc.data();
        const reminderCount = osData.reminderCount || 0;
        const lastReminderAt = osData.lastReminderAt ? new Date(osData.lastReminderAt) : null;
        const hoursSinceLastReminder = lastReminderAt
          ? (Date.now() - lastReminderAt.getTime()) / (1000 * 60 * 60)
          : Infinity;

        // Determine if reminder is needed
        let shouldRemind = false;
        let reminderType = '';

        if (reminderCount === 0 && hoursSinceStart >= REMINDER_CONFIG.firstReminderHours) {
          shouldRemind = true;
          reminderType = 'first';
        } else if (reminderCount === 1 && hoursSinceLastReminder >= 4) {
          shouldRemind = true;
          reminderType = 'second';
        } else if (reminderCount === 2 && hoursSinceLastReminder >= 4 && hoursSinceStart >= REMINDER_CONFIG.finalReminderHours) {
          shouldRemind = true;
          reminderType = 'final';
        }

        if (!shouldRemind) {
          result.skipped++;
          continue;
        }

        // Get operator data from pre-fetched map
        const operatorData = reminderOpsMap.get(osData.operatorId);
        if (!operatorData) {
          result.errors.push(`Operator ${osData.operatorId} not found`);
          continue;
        }
        const phone = operatorData.phoneE164 || operatorData.phone;

        // If only certified are missing, skip non-certified operators
        if (onlyCertifiedMissing && (operatorData.certLevel || 0) === 0) {
          result.skipped++;
          continue;
        }

        if (!phone) {
          result.errors.push(`No phone for operator ${osData.operatorId}`);
          continue;
        }

        // Create reminder message from settings templates
        const templates = await getMessageTemplates();
        const shiftDateStr = new Date(shiftData.startAt).toLocaleDateString('he-IL', {
          weekday: 'long',
          day: 'numeric',
          month: 'long'
        });

        const reminderPrefix = reminderType === 'final' ? 'תזכורת אחרונה! ' : 'תזכורת: ';
        const message = reminderPrefix + fillTemplate(templates.availability, {
          name: operatorData.fullName || 'עובד',
          date: shiftDateStr,
        });

        // Send reminder
        const sendResult = await sendMessage(phone, message);

        if (sendResult.success) {
          // Update reminder count
          await osDoc.ref.update({
            reminderCount: reminderCount + 1,
            lastReminderAt: now.toISOString(),
            lastReminderType: reminderType,
            updatedAt: now.toISOString()
          });

          result.sent++;
          console.log(`Sent ${reminderType} reminder to ${operatorData.fullName || 'עובד'}`);

          // Small delay between messages
          await new Promise(r => setTimeout(r, 500));
        } else {
          result.errors.push(`Failed to send reminder to ${operatorData.fullName || 'עובד'}: ${sendResult.error}`);
        }
      }
    }
  } catch (error: any) {
    console.error('Error sending reminders:', error);
    result.errors.push(error.message);
  }

  return result;
}

/**
 * Check and alert managers about shifts with insufficient staff
 */
export async function checkAndAlertManagers(): Promise<{
  alertsSent: number;
  errors: string[];
}> {
  const result = {
    alertsSent: 0,
    errors: [] as string[]
  };

  try {
    // Find shifts happening in the next 24 hours
    // startAt is stored in Israel local time (naive), so compare with Israel-local now
    const now = new Date();
    const israelNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
    const nowStr = `${israelNow.getFullYear()}-${String(israelNow.getMonth() + 1).padStart(2, '0')}-${String(israelNow.getDate()).padStart(2, '0')}T${String(israelNow.getHours()).padStart(2, '0')}:${String(israelNow.getMinutes()).padStart(2, '0')}:00`;
    const in24h = new Date(israelNow.getTime() + 24 * 60 * 60 * 1000);
    const in24hStr = `${in24h.getFullYear()}-${String(in24h.getMonth() + 1).padStart(2, '0')}-${String(in24h.getDate()).padStart(2, '0')}T${String(in24h.getHours()).padStart(2, '0')}:${String(in24h.getMinutes()).padStart(2, '0')}:00`;

    const shiftsSnapshot = await db
      .collection('shifts')
      .where('status', 'in', ['AVAILABILITY_OPEN', 'FINAL_CONFIRM_OPEN', 'ASSIGNMENT_IN_PROGRESS'])
      .where('startAt', '>=', nowStr)
      .where('startAt', '<=', in24hStr)
      .get();

    for (const shiftDoc of shiftsSnapshot.docs) {
      const shiftData = shiftDoc.data();
      const shiftId = shiftDoc.id;

      // Count confirmed operators
      const confirmedSnapshot = await db
        .collection('operatorShifts')
        .where('shiftId', '==', shiftId)
        .where('state', '==', 'AVAILABILITY_YES')
        .get();

      // Count certified operators
      const certifiedCount = await countCertifiedOperators(shiftId);

      // Get required counts from facilities
      const staffReq = await getRequiredStaffFromFacilities(shiftId);
      const requiredStaff = staffReq.totalRequired;
      const requiredCertified = staffReq.requiredCertified;

      const missingStaff = requiredStaff - confirmedSnapshot.size;
      const missingCertified = requiredCertified - certifiedCount;

      // Only alert if there's a significant shortage
      if (missingStaff > 2 || missingCertified > 1) {
        // Get manager info from settings or users collection
        const managerPhone = shiftData.managerPhone || process.env.DEFAULT_MANAGER_PHONE;
        const managerName = shiftData.managerName || 'מנהל';

        if (!managerPhone) {
          result.errors.push(`No manager phone configured for shift ${shiftId}`);
          continue;
        }

        // Check if we already sent an alert recently
        const lastAlertAt = shiftData.lastManagerAlertAt ? new Date(shiftData.lastManagerAlertAt) : null;
        if (lastAlertAt && (Date.now() - lastAlertAt.getTime()) < 6 * 60 * 60 * 1000) {
          continue; // Don't alert more than once every 6 hours
        }

        const templates = await getMessageTemplates();
        const shiftDateStr = new Date(shiftData.startAt).toLocaleDateString('he-IL');
        const message = fillTemplate(templates.managerAlert, {
          name: managerName,
          date: shiftDateStr,
          missingCount: String(missingStaff),
        });

        const sendResult = await sendMessage(managerPhone, message);

        if (sendResult.success) {
          await shiftDoc.ref.update({
            lastManagerAlertAt: now.toISOString(),
            managerAlertsSent: (shiftData.managerAlertsSent || 0) + 1
          });

          result.alertsSent++;
          console.log(`Sent manager alert for shift ${shiftId}`);
        } else {
          result.errors.push(`Failed to send manager alert for shift ${shiftId}: ${sendResult.error}`);
        }
      }
    }
  } catch (error: any) {
    console.error('Error checking manager alerts:', error);
    result.errors.push(error.message);
  }

  return result;
}

/**
 * Count certified operators for a shift
 */
async function countCertifiedOperators(shiftId: string): Promise<number> {
  const operatorShiftsSnapshot = await db
    .collection('operatorShifts')
    .where('shiftId', '==', shiftId)
    .where('state', '==', 'AVAILABILITY_YES')
    .get();

  const operatorIds = operatorShiftsSnapshot.docs.map(d => d.data().operatorId);
  if (operatorIds.length === 0) return 0;

  // Batch fetch operators (Firestore 'in' query supports up to 30 items)
  let certifiedCount = 0;
  for (let i = 0; i < operatorIds.length; i += 30) {
    const chunk = operatorIds.slice(i, i + 30);
    if (chunk.length > 0) {
      const opsSnap = await db.collection('operators').where('__name__', 'in', chunk).get();
      for (const doc of opsSnap.docs) {
        if ((doc.data().certLevel || 0) > 0) {
          certifiedCount++;
        }
      }
    }
  }

  return certifiedCount;
}

export { REMINDER_CONFIG };
