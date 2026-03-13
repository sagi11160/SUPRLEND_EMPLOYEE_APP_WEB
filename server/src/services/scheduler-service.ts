import { processScheduledMessages, getScheduledMessages } from './whatsapp-service';
import { sendReminders, checkAndAlertManagers } from './reminder-service';
import { runAutoAssignment } from './auto-assignment-service';
import { checkWeeklyShiftCreation } from './weekly-shift-service';
import { db } from '../lib/firebase-admin';

// Scheduler state
let cronInterval: NodeJS.Timeout | null = null;
let reminderInterval: NodeJS.Timeout | null = null;
let managerAlertInterval: NodeJS.Timeout | null = null;
let autoAssignInterval: NodeJS.Timeout | null = null;
let weeklyShiftInterval: NodeJS.Timeout | null = null;

// Scheduler status cache
let cachedPendingCount = 0;
let cachedPendingCountAt = 0;
const CACHE_TTL_MS = 30_000; // 30 seconds

const AVAILABILITY_WINDOW_MS = 6 * 60 * 60 * 1000; // 6 hours — fixed window for all teams

/**
 * Check shifts that are ready for auto-assignment.
 * Runs every 2 minutes.
 *
 * After the 6-hour availability window passes (or all operators responded):
 * - Run auto-assignment for operators who said YES
 * - Transition shift to PENDING_APPROVAL
 * - Operators who didn't respond within 6 hours are marked as no-response
 *
 * Always requires at least 1 YES response.
 */
async function checkAutoAssignment(): Promise<void> {
  try {
    const now = Date.now();

    // Find shifts in AVAILABILITY_OPEN status
    const shiftsSnap = await db.collection('shifts')
      .where('status', '==', 'AVAILABILITY_OPEN')
      .get();

    if (shiftsSnap.empty) return;

    for (const shiftDoc of shiftsSnap.docs) {
      const data = shiftDoc.data();
      const processStartedAt = data.processStartedAt;

      if (!processStartedAt) continue;

      const startedTime = new Date(processStartedAt).getTime();
      const elapsed = now - startedTime;
      const minutesSinceStart = elapsed / (1000 * 60);
      const hoursSinceStart = minutesSinceStart / 60;

      // Use availabilityExpiresAt if set, otherwise fall back to 6-hour window
      const expiresAt = data.availabilityExpiresAt
        ? new Date(data.availabilityExpiresAt).getTime()
        : startedTime + AVAILABILITY_WINDOW_MS;
      const windowPassed = now >= expiresAt;

      // Count operatorShift responses (from availability form submissions)
      const allOsSnap = await db.collection('operatorShifts')
        .where('shiftId', '==', shiftDoc.id)
        .get();

      const totalOps = allOsSnap.size;
      let yesCount = 0;
      let noCount = 0;
      let pendingCount = 0;

      for (const osDoc of allOsSnap.docs) {
        const state = osDoc.data().state;
        if (state === 'AVAILABILITY_YES' || state === 'FINAL_YES') yesCount++;
        else if (state === 'AVAILABILITY_NO' || state === 'FINAL_NO') noCount++;
        else pendingCount++;
      }

      const allResponded = pendingCount === 0 && totalOps > 0;

      // Trigger assignment when: 6-hour window passed OR all operators responded
      const shouldAssign = windowPassed || allResponded;

      if (!shouldAssign) {
        // Log progress every ~10 minutes (5 checks × 2 min interval)
        if (Math.floor(minutesSinceStart) % 10 === 0) {
          console.log(`⏳ Shift ${shiftDoc.id}: ${hoursSinceStart.toFixed(1)}h elapsed, ${yesCount} yes / ${noCount} no / ${pendingCount} pending — waiting for 6h window`);
        }
        continue;
      }

      if (yesCount === 0) {
        console.log(`⏳ Shift ${shiftDoc.id}: 6h passed but no YES responses — skipping assignment`);
        continue;
      }

      const trigger = allResponded ? `all ${totalOps} responded` : `6h window passed`;
      console.log(`🤖 Shift ${shiftDoc.id}: ${trigger} — ${yesCount} yes, ${noCount} no, ${pendingCount} no-response — triggering assignment`);

      try {
        const result = await runAutoAssignment(shiftDoc.id);
        console.log(`✅ Auto-assignment for ${shiftDoc.id}: ${result.assigned} assigned, ${result.standby} standby`);

        // Log audit event
        await db.collection('auditEvents').add({
          actorUid: 'auto-scheduler',
          actorRole: 'SYSTEM',
          eventType: 'AUTO_ASSIGNMENT',
          targetType: 'SHIFT',
          targetId: shiftDoc.id,
          before: { status: 'AVAILABILITY_OPEN' },
          after: { status: 'PENDING_APPROVAL', assigned: result.assigned, standby: result.standby },
          reason: `Auto-assignment after ${trigger} (${yesCount} yes / ${totalOps} total, ${pendingCount} no-response)`,
          shiftId: shiftDoc.id,
          createdAt: new Date().toISOString()
        });
      } catch (err) {
        console.error(`❌ Auto-assignment failed for shift ${shiftDoc.id}:`, err);
      }
    }
  } catch (error) {
    console.error('Error in auto-assignment check:', error);
  }
}

/**
 * Start the message processing cron job
 * Runs every minute to check for scheduled messages
 */
export function startScheduler(): void {
  if (cronInterval) {
    console.log('Scheduler already running');
    return;
  }

  console.log('Starting message scheduler...');

  // Process scheduled messages every minute
  cronInterval = setInterval(async () => {
    try {
      const pendingCount = (await getScheduledMessages()).filter(m => m.status === 'pending').length;

      if (pendingCount > 0) {
        console.log(`Processing ${pendingCount} pending messages...`);
        await processScheduledMessages();
      }
    } catch (error) {
      console.error('Error in message scheduler:', error);
    }
  }, 60 * 1000); // Every 1 minute

  // Start reminder scheduler - runs every 30 minutes
  reminderInterval = setInterval(async () => {
    try {
      await sendReminders();
    } catch (error) {
      console.error('Error in reminder scheduler:', error);
    }
  }, 30 * 60 * 1000); // Every 30 minutes

  // Start manager alert scheduler - runs every hour
  managerAlertInterval = setInterval(async () => {
    try {
      await checkAndAlertManagers();
    } catch (error) {
      console.error('Error in manager alert scheduler:', error);
    }
  }, 60 * 60 * 1000); // Every 1 hour

  // Auto-assignment checker - runs every 2 minutes (fast for small teams)
  autoAssignInterval = setInterval(async () => {
    try {
      await checkAutoAssignment();
    } catch (error) {
      console.error('Error in auto-assignment scheduler:', error);
    }
  }, 2 * 60 * 1000); // Every 2 minutes

  // Weekly shift creation check - runs every hour
  weeklyShiftInterval = setInterval(async () => {
    try {
      await checkWeeklyShiftCreation();
    } catch (error) {
      console.error('Error in weekly shift creation scheduler:', error);
    }
  }, 60 * 60 * 1000); // Every 1 hour

  console.log('Schedulers started:');
  console.log('  - Message processor: every 1 minute');
  console.log('  - Reminder sender: every 30 minutes');
  console.log('  - Manager alerts: every 1 hour');
  console.log('  - Auto-assignment: every 2 minutes');
  console.log('  - Weekly shift creation: every 1 hour');
}

/**
 * Stop all schedulers
 */
export function stopScheduler(): void {
  if (cronInterval) {
    clearInterval(cronInterval);
    cronInterval = null;
    console.log('Message scheduler stopped');
  }

  if (reminderInterval) {
    clearInterval(reminderInterval);
    reminderInterval = null;
    console.log('Reminder scheduler stopped');
  }

  if (managerAlertInterval) {
    clearInterval(managerAlertInterval);
    managerAlertInterval = null;
    console.log('Manager alert scheduler stopped');
  }

  if (autoAssignInterval) {
    clearInterval(autoAssignInterval);
    autoAssignInterval = null;
    console.log('Auto-assignment scheduler stopped');
  }

  if (weeklyShiftInterval) {
    clearInterval(weeklyShiftInterval);
    weeklyShiftInterval = null;
    console.log('Weekly shift creation scheduler stopped');
  }
}

/**
 * Get scheduler status
 */
export async function getSchedulerStatus(): Promise<{
  running: boolean;
  pendingMessages: number;
  nextRun: string;
}> {
  const now = Date.now();
  if (now - cachedPendingCountAt > CACHE_TTL_MS) {
    const pending = (await getScheduledMessages()).filter(m => m.status === 'pending');
    cachedPendingCount = pending.length;
    cachedPendingCountAt = now;
  }

  return {
    running: cronInterval !== null,
    pendingMessages: cachedPendingCount,
    nextRun: cronInterval ? 'in ~1 minute' : 'not running'
  };
}

// Run immediately on start (after 5 seconds delay for initialization)
setTimeout(() => {
  startScheduler();
}, 5000);
