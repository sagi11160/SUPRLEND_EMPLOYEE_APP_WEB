import { Router, Request, Response } from 'express';
import {
  initWhatsApp,
  getQRCode,
  getConnectionStatus,
  sendMessage,
  scheduleMessage,
  getScheduledMessages,
  disconnect,
  resetWhatsApp,
  startTest,
  getTestStatus,
  updateTest
} from '../services/whatsapp-service';

const router = Router();

/**
 * GET /api/whatsapp/qr
 * Get QR code for WhatsApp connection
 */
router.get('/qr', async (req: Request, res: Response) => {
  try {
    const qrData = await getQRCode();
    res.json(qrData);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/whatsapp/status
 * Get connection status
 */
router.get('/status', (req: Request, res: Response) => {
  const status = getConnectionStatus();
  res.json(status);
});

/**
 * POST /api/whatsapp/connect
 * Start/connect WhatsApp without deleting existing session
 */
router.post('/connect', async (req: Request, res: Response) => {
  try {
    await initWhatsApp();
    const qrData = await getQRCode();
    res.json(qrData);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/whatsapp/send
 * Send a message
 */
router.post('/send', async (req: Request, res: Response) => {
  try {
    const { to, message } = req.body;

    if (!to || !message) {
      return res.status(400).json({ error: 'Missing "to" or "message" field' });
    }

    const result = await sendMessage(to, message);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/whatsapp/schedule
 * Schedule a message for later
 */
router.post('/schedule', async (req: Request, res: Response) => {
  try {
    const { to, message, scheduledAt } = req.body;

    if (!to || !message || !scheduledAt) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const id = await scheduleMessage(to, message, new Date(scheduledAt));
    res.json({ success: true, messageId: id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/whatsapp/scheduled
 * Get scheduled messages
 */
router.get('/scheduled', async (req: Request, res: Response) => {
  const messages = await getScheduledMessages();
  res.json(messages);
});

/**
 * POST /api/whatsapp/disconnect
 * Disconnect WhatsApp
 */
router.post('/disconnect', async (req: Request, res: Response) => {
  try {
    await disconnect();
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/whatsapp/test
 * Send a test message and track the response
 */
router.post('/test', async (req: Request, res: Response) => {
  try {
    const { phone, operatorName } = req.body;
    if (!phone) {
      return res.status(400).json({ error: 'Missing phone number' });
    }

    const test = startTest(phone);
    const name = operatorName || 'עובד/ת';

    const msg = `שלום ${name}, זוהי הודעת בדיקה ממערכת שיבוץ Superlend.\nהשב/י "כן" או "לא" כדי לאשר שההודעה התקבלה.`;
    const result = await sendMessage(phone, msg);

    if (result.success) {
      updateTest(test.id, { status: 'waiting', sentAt: new Date().toISOString(), messageId: result.messageId });
      res.json({ testId: test.id, status: 'waiting', message: 'Message sent, waiting for response' });
    } else {
      updateTest(test.id, { status: 'failed', error: result.error });
      res.json({ testId: test.id, status: 'failed', error: result.error });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/whatsapp/test/:testId
 * Check the status of a test
 */
router.get('/test/:testId', (req: Request, res: Response) => {
  const test = getTestStatus(req.params.testId);
  if (!test) {
    return res.status(404).json({ error: 'Test not found' });
  }
  res.json(test);
});

/**
 * POST /api/whatsapp/reset
 * Full reset: destroy client, delete saved session, generate fresh QR
 */
router.post('/reset', async (req: Request, res: Response) => {
  try {
    const result = await resetWhatsApp();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
