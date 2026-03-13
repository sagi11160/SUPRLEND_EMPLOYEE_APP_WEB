import { Router, Request, Response } from 'express';
import {
  getAuthUrl,
  handleOAuthCallback,
  isGoogleAuthenticated,
  createShiftConfirmationForm,
  getFormResponses,
  setupFormWatch
} from '../services/google-forms-service';

const router = Router();

/**
 * GET /api/forms/auth-url
 * Get Google OAuth URL
 */
router.get('/auth-url', (req: Request, res: Response) => {
  try {
    const url = getAuthUrl();
    res.json({ url });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/forms/callback
 * OAuth callback endpoint
 */
router.get('/callback', async (req: Request, res: Response) => {
  try {
    const { code } = req.query;

    if (!code) {
      return res.status(400).json({ error: 'Missing authorization code' });
    }

    const result = await handleOAuthCallback(code as string);

    if (result.success) {
      res.send(`
        <html>
          <body>
            <h1>✅ Authentication Successful!</h1>
            <p>You can close this window and return to the application.</p>
            <script>window.close();</script>
          </body>
        </html>
      `);
    } else {
      res.status(400).json({ error: result.error });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/forms/status
 * Check authentication status
 */
router.get('/status', (req: Request, res: Response) => {
  const authenticated = isGoogleAuthenticated();
  res.json({ authenticated });
});

/**
 * POST /api/forms/create
 * Create a shift confirmation form
 */
router.post('/create', async (req: Request, res: Response) => {
  try {
    const { shiftId, shiftDate, employees } = req.body;

    if (!shiftId || !shiftDate || !employees) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const result = await createShiftConfirmationForm(shiftId, shiftDate, employees);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/forms/:formId/responses
 * Get form responses
 */
router.get('/:formId/responses', async (req: Request, res: Response) => {
  try {
    const { formId } = req.params;
    const result = await getFormResponses(formId);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/forms/:formId/watch
 * Set up webhook for form responses
 */
router.post('/:formId/watch', async (req: Request, res: Response) => {
  try {
    const { formId } = req.params;
    const { webhookUrl } = req.body;

    if (!webhookUrl) {
      return res.status(400).json({ error: 'Missing webhookUrl' });
    }

    const result = await setupFormWatch(formId, webhookUrl);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
