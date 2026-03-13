import { Router, Request, Response } from 'express';
import { sendMessage, scheduleMessage, getScheduledMessages } from '../services/whatsapp-service';
import { getMessageTemplates } from '../services/settings-service';

const router = Router();

/**
 * GET /api/messages/templates
 * Get message templates from Firestore settings
 */
router.get('/templates', async (req: Request, res: Response) => {
  try {
    const templates = await getMessageTemplates();
    res.json({
      initial: { title: 'אישור הגעה למשמרת', content: templates.availability },
      reminder: { title: 'אישור הגעה למשמרת (תזכורת)', content: templates.availability },
      assignment: { title: 'שיבוץ למשמרת', content: templates.finalAssignment },
      manager_alert: { title: 'התראת מנהל', content: templates.managerAlert },
    });
  } catch (error) {
    console.error('Error fetching templates:', error);
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

/**
 * POST /api/messages/send-bulk
 * Send messages to multiple recipients with scheduling
 */
router.post('/send-bulk', async (req: Request, res: Response) => {
  try {
    const { messages, startTime } = req.body;

    if (!Array.isArray(messages) || !startTime) {
      return res.status(400).json({ error: 'messages array and startTime are required' });
    }

    // Calculate message distribution
    const totalMessages = messages.length;
    const distribution = calculateMessageDistribution(totalMessages, new Date(startTime));

    const results: Array<{ employeeId: string; scheduledAt: string; messageId: string }> = [];

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const schedule = distribution[i];

      if (schedule) {
        const messageId = await scheduleMessage(msg.to, msg.content, schedule.scheduledAt);
        results.push({
          employeeId: msg.employeeId,
          scheduledAt: schedule.scheduledAt.toISOString(),
          messageId
        });
      }
    }

    res.json({
      success: true,
      totalScheduled: results.length,
      messages: results
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/messages/scheduled
 * Get all scheduled messages
 */
router.get('/scheduled', async (req: Request, res: Response) => {
  const messages = await getScheduledMessages();
  res.json(messages);
});

/**
 * POST /api/messages/preview
 * Preview a message with placeholders replaced
 */
router.post('/preview', async (req: Request, res: Response) => {
  try {
    const { template, data } = req.body;

    const templates = await getMessageTemplates();
    const templateMap: Record<string, string> = {
      initial: templates.availability,
      reminder: templates.availability,
      assignment: templates.finalAssignment,
      manager_alert: templates.managerAlert,
    };

    let content = templateMap[template] || template;

    // Replace placeholders
    for (const [key, value] of Object.entries(data)) {
      content = content.split(`{{${key}}}`).join(String(value));
    }

    res.json({ content });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Calculate message distribution across time windows
 */
function calculateMessageDistribution(
  totalMessages: number,
  startDate: Date
): Array<{ scheduledAt: Date }> {
  const distribution: Array<{ scheduledAt: Date }> = [];

  // Time windows with percentages
  const windows = [
    { startHour: 8, endHour: 12, percentage: 0.32 },    // 32%
    { startHour: 12, endHour: 13, percentage: 0 },        // 0% (lunch)
    { startHour: 13, endHour: 17, percentage: 0.32 },   // 32%
    { startHour: 17, endHour: 20, percentage: 0.36 }    // 36%
  ];

  let messageIndex = 0;
  let currentDay = new Date(startDate);

  // Find the first valid window
  const currentHour = currentDay.getHours();
  let startWindowIndex = windows.findIndex(w => currentHour < w.endHour);
  if (startWindowIndex === -1) {
    // Move to next day, start at 08:00
    currentDay.setDate(currentDay.getDate() + 1);
    currentDay.setHours(8, 0, 0, 0);
    startWindowIndex = 0;
  }

  // Calculate messages per window
  const windowCounts = windows.map(w => Math.round(totalMessages * w.percentage));

  // Adjust last window to account for rounding
  const totalAssigned = windowCounts.reduce((a, b) => a + b, 0);
  windowCounts[windowCounts.length - 1] += totalMessages - totalAssigned;

  for (let windowIndex = startWindowIndex; windowIndex < windows.length && messageIndex < totalMessages; windowIndex++) {
    const window = windows[windowIndex];
    const count = windowCounts[windowIndex];

    if (count === 0) continue;

    const windowDuration = (window.endHour - window.startHour) * 60; // in minutes
    const baseInterval = windowDuration / count; // minutes between messages

    for (let i = 0; i < count && messageIndex < totalMessages; i++) {
      // Calculate scheduled time
      const scheduledAt = new Date(currentDay);
      scheduledAt.setHours(window.startHour, 0, 0, 0);
      scheduledAt.setMinutes(scheduledAt.getMinutes() + i * baseInterval);

      // Add random jitter: -1 to +2 minutes
      const jitter = (Math.random() * 3 - 1) * 60 * 1000; // in ms
      scheduledAt.setTime(scheduledAt.getTime() + jitter);

      // Clamp to window bounds
      const windowStart = new Date(currentDay);
      windowStart.setHours(window.startHour, 0, 0, 0);
      const windowEnd = new Date(currentDay);
      windowEnd.setHours(window.endHour, 0, 0, 0);

      if (scheduledAt < windowStart) scheduledAt.setTime(windowStart.getTime());
      if (scheduledAt > windowEnd) scheduledAt.setTime(windowEnd.getTime() - 30000);

      distribution.push({ scheduledAt });
      messageIndex++;
    }
  }

  // If we still have messages, continue to next day
  while (messageIndex < totalMessages) {
    currentDay.setDate(currentDay.getDate() + 1);
    currentDay.setHours(8, 0, 0, 0);

    for (let windowIndex = 0; windowIndex < windows.length && messageIndex < totalMessages; windowIndex++) {
      const window = windows[windowIndex];
      const remainingMessages = totalMessages - messageIndex;
      const remainingWindows = windows.filter(w => w.percentage > 0).slice(windowIndex);
      const remainingPercentage = remainingWindows.reduce((a, w) => a + w.percentage, 0);
      const count = remainingWindows.length === 1
        ? remainingMessages
        : Math.round(remainingMessages * (window.percentage / remainingPercentage));

      if (count === 0 || window.percentage === 0) continue;

      const windowDuration = (window.endHour - window.startHour) * 60;
      const baseInterval = windowDuration / count;

      for (let i = 0; i < count && messageIndex < totalMessages; i++) {
        const scheduledAt = new Date(currentDay);
        scheduledAt.setHours(window.startHour, 0, 0, 0);
        scheduledAt.setMinutes(scheduledAt.getMinutes() + i * baseInterval);

        const jitter = (Math.random() * 3 - 1) * 60 * 1000;
        scheduledAt.setTime(scheduledAt.getTime() + jitter);

        distribution.push({ scheduledAt });
        messageIndex++;
      }
    }
  }

  // Sort by scheduled time
  distribution.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());

  return distribution;
}

export default router;
