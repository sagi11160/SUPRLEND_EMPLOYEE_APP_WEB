import 'express-async-errors';
import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

// Import routes
import whatsappRoutes from './routes/whatsapp';
import formsRoutes from './routes/forms';
import messagesRoutes from './routes/messages';
import shiftsRoutes from './routes/shifts';
import schedulerRoutes from './routes/scheduler';
import authRoutes from './routes/auth';
import availabilityRoutes from './routes/availability';
import testFlowRoutes from './routes/test-flow';
import scheduleRoutes from './routes/schedule';

// Import services
import { getSchedulerStatus } from './services/scheduler-service';
import './services/scheduler-service'; // Auto-starts the scheduler

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Cloud Run (and other reverse proxies) set X-Forwarded-For headers.
// Trust the first proxy so express-rate-limit reads the real client IP.
app.set('trust proxy', 1);

// Middleware
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'https://suprlendemployeeappweb.web.app',
  'https://suprlendemployeeappweb.firebaseapp.com',
  process.env.ALLOWED_ORIGIN // Cloud Run or custom domain
].filter(Boolean) as string[];

app.use(cors({
  origin: allowedOrigins,
  credentials: true
}));
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/health', async (req: Request, res: Response) => {
  const schedulerStatus = await getSchedulerStatus();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    whatsappConnected: global.whatsappClient?.info ? true : false,
    scheduler: schedulerStatus
  });
});

// Rate limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many requests, try again later' }
});

const whatsappSendLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: 'Too many messages, slow down' }
});

// Routes
app.use('/api/whatsapp', whatsappSendLimiter, whatsappRoutes);
app.use('/api/forms', formsRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/shifts', shiftsRoutes);
app.use('/api/scheduler', schedulerRoutes);
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/test-flow', testFlowRoutes);
app.use('/api/schedule', scheduleRoutes);

// Error handling
app.use((err: Error, req: Request, res: Response, next: any) => {
  console.error('Error:', err.stack || err.message);
  res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

// Graceful shutdown
async function shutdown() {
  console.log('Shutting down gracefully...');
  try {
    const { disconnect } = await import('./services/whatsapp-service');
    await disconnect();
  } catch (e) {
    console.error('Error during shutdown:', e);
  }
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 WhatsApp API: /api/whatsapp`);
  console.log(`📝 Forms API: /api/forms`);
});

export default app;
