import { Router, Request, Response } from 'express';
import {
  startScheduler,
  stopScheduler,
  getSchedulerStatus
} from '../services/scheduler-service';
import { sendReminders, checkAndAlertManagers, REMINDER_CONFIG } from '../services/reminder-service';

const router = Router();

/**
 * GET /api/scheduler/status
 * Get scheduler status
 */
router.get('/status', async (req: Request, res: Response) => {
  const status = await getSchedulerStatus();
  res.json({
    ...status,
    config: REMINDER_CONFIG
  });
});

/**
 * POST /api/scheduler/start
 * Start the scheduler
 */
router.post('/start', (req: Request, res: Response) => {
  startScheduler();
  res.json({ success: true, message: 'Scheduler started' });
});

/**
 * POST /api/scheduler/stop
 * Stop the scheduler
 */
router.post('/stop', (req: Request, res: Response) => {
  stopScheduler();
  res.json({ success: true, message: 'Scheduler stopped' });
});

/**
 * POST /api/scheduler/reminders/send
 * Manually trigger reminder sending
 */
router.post('/reminders/send', async (req: Request, res: Response) => {
  try {
    const result = await sendReminders();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/scheduler/alerts/check
 * Manually check and send manager alerts
 */
router.post('/alerts/check', async (req: Request, res: Response) => {
  try {
    const result = await checkAndAlertManagers();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
