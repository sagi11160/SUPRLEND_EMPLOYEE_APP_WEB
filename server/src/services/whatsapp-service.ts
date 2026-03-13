import { Client, LocalAuth, Message } from 'whatsapp-web.js';
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import { db } from '../lib/firebase-admin';
import { saveSessionToGCS, restoreSessionFromGCS, deleteSessionFromGCS } from './session-store';

const SESSION_PATH = path.join(__dirname, '../../whatsapp-session');

// Global WhatsApp client
let client: Client | null = null;
let qrCodeData: string | null = null;
let isConnected = false;
let connectionStatus = 'disconnected';
let intentionalDisconnect = false; // Prevents auto-reconnect during reset/shutdown
let initInProgress = false; // Lock to prevent concurrent init attempts
let initLockTimer: ReturnType<typeof setTimeout> | null = null; // Safety timeout for init lock
let reconnectAttempts = 0; // Exponential backoff counter
const MAX_RECONNECT_DELAY = 60_000; // Max 60s between reconnect attempts
const BASE_RECONNECT_DELAY = 5_000; // Start with 5s delay

// Message queue — backed by Firestore `scheduledMessages` collection
interface ScheduledMessage {
  id: string;
  to: string;
  content: string;
  scheduledAt: Date;
  status: 'pending' | 'sent' | 'failed';
  sentAt?: Date;
  error?: string;
}

// (in-memory array removed — using Firestore instead)

// ---- Quick test tracking ----
interface TestSession {
  id: string;
  phone: string;
  operatorId?: string;
  operatorShiftId?: string;
  status: 'sending' | 'waiting' | 'response_received' | 'failed';
  startedAt: number;
  sentAt?: string;
  messageId?: string;
  response?: string;
  respondedAt?: string;
  error?: string;
}

const activeTests = new Map<string, TestSession>();

// Clean up stale test sessions every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [id, test] of activeTests) {
    if (now - test.startedAt > 10 * 60 * 1000) { // 10 minutes TTL
      activeTests.delete(id);
    }
  }
}, 5 * 60 * 1000);

/** Strip everything except digits from a phone string */
function digitsOnly(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

/** Listener for test responses — called from the message handler */
function checkTestResponse(from: string, body: string) {
  const fromDigits = digitsOnly(from.replace(/@.*$/, ''));
  console.log(`🔍 checkTestResponse: from=${from}, fromDigits=${fromDigits}, activeTests=${activeTests.size}`);

  for (const [id, test] of activeTests) {
    if (test.status !== 'waiting') continue;
    const testDigits = test.phone; // already digits-only from startTest
    console.log(`🔍 Comparing fromDigits=${fromDigits} vs testDigits=${testDigits}`);
    if (fromDigits === testDigits || fromDigits.endsWith(testDigits) || testDigits.endsWith(fromDigits)) {
      test.status = 'response_received';
      test.response = body;
      test.respondedAt = new Date().toISOString();
      console.log(`✅ Test ${id}: got response "${body}" from ${fromDigits}`);
      return true;
    }
  }

  // No fallback matching: we intentionally do NOT match arbitrary messages to
  // arbitrary test sessions, as this causes false positives (BUG-3). The phone
  // number comparison above is the only reliable matching strategy.

  return false;
}

export function startTest(phone: string): TestSession {
  const id = `test_${Date.now()}`;
  // Store phone as digits only for reliable matching
  const test: TestSession = { id, phone: digitsOnly(phone), status: 'sending', startedAt: Date.now() };
  activeTests.set(id, test);
  return test;
}

export function getTestStatus(testId: string): TestSession | null {
  return activeTests.get(testId) ?? null;
}

export function updateTest(testId: string, update: Partial<TestSession>) {
  const test = activeTests.get(testId);
  if (test) Object.assign(test, update);
}

/** Clear the init lock and its safety timer */
function clearInitLock() {
  initInProgress = false;
  if (initLockTimer) {
    clearTimeout(initLockTimer);
    initLockTimer = null;
  }
}

/**
 * Initialize WhatsApp client.
 * Uses initInProgress lock to prevent concurrent init attempts (race condition
 * between the auto-init on server start and user-triggered reset).
 */
export async function initWhatsApp(): Promise<void> {
  // If a client already exists, keep it while it's still negotiating auth/ready.
  // Destroy only when the state is explicitly broken/disconnected.
  if (client) {
    const transientStates = ['initializing', 'qr_ready', 'authenticated'];
    if (isConnected || transientStates.includes(connectionStatus)) {
      return;
    }

    console.log(`⚠️ Replacing stale WhatsApp client in state=${connectionStatus}`);
    try { await client.destroy(); } catch { /* ignore */ }
    client = null;
    global.whatsappClient = null;
  }

  if (initInProgress) {
    console.log('⏳ initWhatsApp already in progress, skipping duplicate call');
    return;
  }

  initInProgress = true;
  connectionStatus = 'initializing';

  // Safety timeout: auto-clear the init lock after 2 minutes to prevent permanent deadlock
  initLockTimer = setTimeout(() => {
    if (initInProgress) {
      console.error('⚠️ initInProgress lock held for >2 minutes — force-releasing to prevent deadlock');
      initInProgress = false;
      initLockTimer = null;
      // If we're still not connected, clean up the broken client
      if (!isConnected && client) {
        connectionStatus = 'init_failed';
        client.destroy().catch(() => {});
        client = null;
        global.whatsappClient = null;
      }
    }
  }, 120_000);

  try {
    // Restore WhatsApp session from GCS before launching Chromium so LocalAuth
    // can pick up the saved credentials without requiring a new QR scan.
    await restoreSessionFromGCS();

    // Container-only args (Cloud Run/Docker) — cause instability on Windows
    const isContainer = !!process.env.PUPPETEER_EXECUTABLE_PATH || !!process.env.K_SERVICE;
    const containerArgs = isContainer ? [
      '--disable-dev-shm-usage',   // /dev/shm is only 64MB in Cloud Run
      '--single-process',           // avoids Chromium multi-process crashes in containers
      '--no-zygote',                // required for containerized environments
    ] : [];

    // Use shorter timeouts on Windows dev, longer on containers (Cloud Run cold start is slow)
    const protocolTimeout = isContainer ? 300_000 : 90_000;
    const puppeteerTimeout = isContainer ? 120_000 : 60_000;

    client = new Client({
      authStrategy: new LocalAuth({
        dataPath: SESSION_PATH
      }),
      puppeteer: {
        headless: true,
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        protocolTimeout,
        timeout: puppeteerTimeout,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--disable-gpu',
          '--disable-extensions',
          '--disable-background-networking',
          '--disable-default-apps',
          '--disable-sync',
          '--disable-translate',
          '--mute-audio',
          '--no-default-browser-check',
          ...containerArgs
        ]
      }
    });

    // Make client available globally after creation
    global.whatsappClient = client;

    client.on('qr', async (qr: string) => {
      console.log('📱 QR Code received');
      qrCodeData = qr;
      connectionStatus = 'qr_ready';
      clearInitLock();

      // Generate QR code as data URL
      try {
        const qrImage = await QRCode.toDataURL(qr);
        global.qrCodeImage = qrImage;
      } catch (err) {
        console.error('Error generating QR image:', err);
      }
    });

    client.on('ready', () => {
      console.log('✅ WhatsApp client is ready!');
      isConnected = true;
      connectionStatus = 'connected';
      clearInitLock();
      reconnectAttempts = 0; // Reset backoff on successful connection
      qrCodeData = null;
      global.qrCodeImage = null;
      global.whatsappClient = client;
      // Persist the session to GCS so the next cold start skips the QR scan
      saveSessionToGCS().catch(err => console.error('❌ [GCS] saveSessionToGCS error in ready:', (err as Error).message));
    });

    client.on('authenticated', () => {
      console.log('🔐 WhatsApp authenticated');
      connectionStatus = 'authenticated';
      // Persist immediately after auth in case the process restarts before 'ready'
      saveSessionToGCS().catch(err => console.error('❌ [GCS] saveSessionToGCS error in authenticated:', (err as Error).message));
    });

    client.on('auth_failure', (msg: string) => {
      console.error('❌ Auth failure:', msg);
      connectionStatus = 'auth_failure';
      isConnected = false;
      clearInitLock();

      // Delete stale session so next attempt gets a fresh QR instead of looping
      try {
        if (fs.existsSync(SESSION_PATH)) {
          fs.rmSync(SESSION_PATH, { recursive: true, force: true });
          console.log('🗑️ Deleted stale WhatsApp session after auth failure');
        }
      } catch { /* ignore */ }

      // Also delete from GCS so stale session isn't restored on next startup
      deleteSessionFromGCS().catch(() => {});
    });

    client.on('disconnected', (reason: string) => {
      console.log('🔌 WhatsApp disconnected:', reason);
      isConnected = false;
      connectionStatus = 'disconnected';
      qrCodeData = null;
      global.qrCodeImage = null;
      clearInitLock();

      // Reset client so initWhatsApp() can reinitialize on next request
      client = null;
      global.whatsappClient = null;

      // Only auto-reconnect if this wasn't an intentional disconnect (reset/shutdown)
      if (!intentionalDisconnect) {
        // Auth-related disconnects indicate stale session — delete before reconnecting
        const authReasons = ['UNPAIRED', 'LOGOUT', 'TOS_BLOCK', 'UNPAIRED_IDLE'];
        if (authReasons.includes(reason)) {
          console.log(`🗑️ Deleting stale session (reason: ${reason}) before reconnect`);
          try {
            if (fs.existsSync(SESSION_PATH)) {
              fs.rmSync(SESSION_PATH, { recursive: true, force: true });
            }
          } catch { /* ignore */ }
          // Delete from GCS too so stale session isn't restored
          deleteSessionFromGCS().catch(() => {});
        }

        // Exponential backoff: 5s → 10s → 20s → 40s → 60s (max)
        const delay = Math.min(BASE_RECONNECT_DELAY * Math.pow(2, reconnectAttempts), MAX_RECONNECT_DELAY);
        reconnectAttempts++;
        console.log(`🔄 WhatsApp disconnected, attempting reconnect in ${delay / 1000}s (attempt #${reconnectAttempts})...`);

        setTimeout(() => {
          if (!intentionalDisconnect) {
            console.log('Attempting WhatsApp reconnection...');
            initWhatsApp().catch(err => console.error('Reconnection failed:', err));
          }
        }, delay);
      } else {
        console.log('WhatsApp intentionally disconnected, skipping auto-reconnect.');
      }
    });

    client.on('message', async (message: Message) => {
      // Ignore group messages, status broadcasts, and system messages
      if (message.from.endsWith('@g.us')) return;
      if (message.from === 'status@broadcast') return;
      if (message.type !== 'chat') return; // Only process text chat messages

      // Check if this is a response to an active test
      if (checkTestResponse(message.from, message.body)) return;

      // Handle incoming messages - parse YES/NO responses
      if (!message.fromMe) {
        try {
          await handleIncomingMessage(message);
        } catch (err) {
          // Don't let Firestore errors crash/destabilize the WhatsApp connection
          console.error('Error processing incoming message (ignored):', (err as Error).message);
        }
      }
    });

    // message_create fires for ALL messages including self-chat and own sends
    // Only handle outgoing (fromMe) messages here — incoming handled by 'message' event
    client.on('message_create', async (message: Message) => {
      if (!message.fromMe) return;
      if (message.from.endsWith('@g.us')) return; // Ignore groups

      // Check tests for fromMe (self-chat scenario)
      if (checkTestResponse(message.from, message.body)) return;

      // fromMe=true: The connected phone might also be an operator.
      // Process short yes/no responses (skip long outgoing template messages).
      const body = message.body.trim();
      if (body.length <= 10 && isYesNoResponse(body)) {
        console.log(`📨 Processing fromMe response as operator reply: "${body}"`);
        try {
          await handleIncomingMessage(message);
        } catch (err) {
          console.error('Error processing fromMe message (ignored):', (err as Error).message);
        }
      }
    });

    client.initialize().catch(async (err) => {
      const errMsg = (err as Error).message;
      console.error('❌ WhatsApp initialize failed:', errMsg);
      connectionStatus = 'init_failed';
      isConnected = false;
      clearInitLock();

      // Clean up broken client
      try { await client?.destroy(); } catch { /* ignore */ }
      client = null;
      global.whatsappClient = null;

      // Only delete session on AUTH failures — Chromium crashes should KEEP the session
      // so auto-reconnect can reuse it without requiring a new QR scan
      const isAuthError = errMsg.includes('auth') || errMsg.includes('Auth') || errMsg.includes('UNPAIRED');
      const isChrashError = errMsg.includes('Target closed') || errMsg.includes('timed out')
        || errMsg.includes('frame was detached') || errMsg.includes('Protocol error');
      const isBrowserLockError = errMsg.includes('already running for') || errMsg.includes('userDataDir');

      if (isAuthError && !isChrashError) {
        try {
          if (fs.existsSync(SESSION_PATH)) {
            fs.rmSync(SESSION_PATH, { recursive: true, force: true });
            console.log('🗑️ Deleted stale WhatsApp session after auth failure');
          }
        } catch { /* ignore */ }
        deleteSessionFromGCS().catch(() => {});
      } else {
        console.log('💾 Keeping WhatsApp session (Chromium crash, not auth failure)');
      }

      // Auto-retry with exponential backoff
      if (!intentionalDisconnect) {
        const delay = isBrowserLockError
          ? 30_000
          : Math.min(BASE_RECONNECT_DELAY * Math.pow(2, reconnectAttempts), MAX_RECONNECT_DELAY);

        if (isBrowserLockError) {
          console.log('⏳ Browser lock detected; waiting 30s before retrying init to avoid launch thrashing.');
          reconnectAttempts = 0;
        } else {
          reconnectAttempts++;
        }

        console.log(`🔄 Auto-retrying WhatsApp init in ${delay / 1000}s (attempt #${reconnectAttempts})...`);
        setTimeout(() => {
          if (!client && !intentionalDisconnect && !initInProgress) {
            console.log('🔄 Retrying WhatsApp initialization...');
            initWhatsApp().catch(e => console.error('Retry also failed:', (e as Error).message));
          }
        }, delay);
      }
    });
  } catch (err) {
    clearInitLock();
    throw err;
  }
}

/**
 * Get QR code for WhatsApp connection
 */
export async function getQRCode(): Promise<{ qr: string | null; qrImage: string | null; status: string }> {
  if (!client && !initInProgress) {
    await initWhatsApp();
  }
  // Wait up to 45s for QR code or connection (Chromium startup is slower on Cloud Run)
  for (let i = 0; i < 90; i++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (qrCodeData || isConnected || connectionStatus === 'init_failed') break;
  }

  return {
    qr: qrCodeData,
    qrImage: global.qrCodeImage || null,
    status: connectionStatus
  };
}

/**
 * Get connection status
 */
export function getConnectionStatus(): { connected: boolean; status: string; phoneNumber?: string } {
  const info = client?.info;

  return {
    connected: isConnected,
    status: connectionStatus,
    phoneNumber: info?.wid?.user
  };
}

/**
 * Send a message to a phone number
 */
export async function sendMessage(to: string, content: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (!client || !isConnected) {
    return { success: false, error: 'WhatsApp not connected' };
  }

  try {
    // Format phone number: remove non-digits, strip leading +, add @c.us
    let chatId = to.replace(/[^\d]/g, '');
    if (!chatId.includes('@')) {
      chatId = `${chatId}@c.us`;
    }

    const message = await client.sendMessage(chatId, content);
    console.log(`✅ Message sent to ${chatId}: ${message.id._serialized}`);

    return {
      success: true,
      messageId: message.id._serialized
    };
  } catch (error: any) {
    console.error('Error sending message:', error);
    // Provide a clearer error message for common Puppeteer failures
    let errorMsg = error.message || String(error);
    if (errorMsg.length < 5 || errorMsg === 't: t' || errorMsg === 't') {
      errorMsg = `שגיאה בשליחת הודעה ל-${to}. ייתכן שהמספר לא רשום בווטסאפ או שהחיבור התנתק. נסה לאפס את החיבור.`;
    }
    return {
      success: false,
      error: errorMsg
    };
  }
}

/**
 * Schedule a message for later delivery (persisted to Firestore)
 */
export async function scheduleMessage(to: string, content: string, scheduledAt: Date): Promise<string> {
  const id = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  await db.collection('scheduledMessages').doc(id).set({
    id,
    to,
    content,
    scheduledAt: scheduledAt.toISOString(),
    status: 'pending',
    createdAt: new Date().toISOString()
  });

  console.log(`📅 Message scheduled: ${id} for ${scheduledAt.toISOString()}`);
  return id;
}

/**
 * Get scheduled messages from Firestore
 */
export async function getScheduledMessages(): Promise<ScheduledMessage[]> {
  const snap = await db.collection('scheduledMessages')
    .orderBy('scheduledAt', 'asc')
    .limit(200)
    .get();

  return snap.docs.map(d => {
    const data = d.data();
    return {
      id: data.id,
      to: data.to,
      content: data.content,
      scheduledAt: new Date(data.scheduledAt),
      status: data.status,
      sentAt: data.sentAt ? new Date(data.sentAt) : undefined,
      error: data.error
    };
  });
}

/**
 * Process scheduled messages from Firestore (called by cron job)
 */
export async function processScheduledMessages(): Promise<void> {
  const now = new Date();
  const israelHour = parseInt(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jerusalem' }));

  // Only process between 08:00 and 23:00 Israel time (extended for evening shifts)
  // Uncomment below to send 24/7:
  // if (israelHour < 0) { ...skipping check... }
  if (israelHour < 8 || israelHour >= 23) {
    console.log('⏰ Outside message window (08:00-23:00 Israel time), skipping');
    return;
  }

  // Skip lunch break 12:00-13:00 Israel time
  if (israelHour === 12) {
    console.log('☕ Lunch break (12:00-13:00 Israel time), skipping');
    return;
  }

  const pendingSnap = await db.collection('scheduledMessages')
    .where('status', '==', 'pending')
    .where('scheduledAt', '<=', now.toISOString())
    .limit(50)
    .get();

  // Also pick up failed messages with retries left
  const retrySnap = await db.collection('scheduledMessages')
    .where('status', '==', 'retrying')
    .where('scheduledAt', '<=', now.toISOString())
    .limit(20)
    .get();

  const allDocs = [...pendingSnap.docs, ...retrySnap.docs];

  for (const doc of allDocs) {
    const msg = doc.data();
    const retryCount = msg.retryCount || 0;
    const result = await sendMessage(msg.to, msg.content);

    if (result.success) {
      await doc.ref.update({
        status: 'sent',
        sentAt: new Date().toISOString()
      });
    } else if (retryCount < 3) {
      // Schedule retry with exponential backoff (2min, 8min, 32min)
      const backoffMs = Math.pow(4, retryCount + 1) * 30_000;
      const retryAt = new Date(Date.now() + backoffMs);
      await doc.ref.update({
        status: 'retrying',
        retryCount: retryCount + 1,
        scheduledAt: retryAt.toISOString(),
        lastError: result.error
      });
    } else {
      await doc.ref.update({
        status: 'failed',
        error: result.error,
        retryCount
      });
    }
  }
}

/**
 * Disconnect WhatsApp
 */
export async function disconnect(): Promise<void> {
  intentionalDisconnect = true;
  if (client) {
    try {
      await client.destroy();
      console.log('WhatsApp client destroyed');
    } catch (e) {
      console.error('Error destroying WhatsApp client:', e);
    }
    client = null;
    isConnected = false;
    connectionStatus = 'disconnected';
    qrCodeData = null;
    global.qrCodeImage = null;
    global.whatsappClient = null;
    clearInitLock();
    reconnectAttempts = 0;
    // Wait for Chromium to fully release the userDataDir lock
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
}

/**
 * Reset WhatsApp: destroy client, delete saved session, reinitialize.
 * Forces a fresh QR code on next connect.
 */
export async function resetWhatsApp(): Promise<{ qr: string | null; qrImage: string | null; status: string }> {
  console.log('🔄 Resetting WhatsApp...');

  // 1. Destroy existing client (closes Chromium)
  await disconnect();

  // 2. Delete saved session so it won't auto-authenticate with stale creds
  try {
    if (fs.existsSync(SESSION_PATH)) {
      fs.rmSync(SESSION_PATH, { recursive: true, force: true });
      console.log('🗑️ Deleted saved WhatsApp session');
    }
  } catch (err) {
    console.error('Warning: could not fully delete session folder:', (err as Error).message);
  }

  // Also clear from GCS so stale session isn't restored
  await deleteSessionFromGCS().catch(() => {});

  // 3. Clear intentional flag, reset backoff & reinitialize — will generate a fresh QR code
  intentionalDisconnect = false;
  reconnectAttempts = 0;
  await initWhatsApp();

  // 4. Wait for QR code (up to 60s — Chromium startup is very slow on Cloud Run)
  for (let i = 0; i < 120; i++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (qrCodeData || isConnected || connectionStatus === 'init_failed') break;
  }

  return {
    qr: qrCodeData,
    qrImage: global.qrCodeImage || null,
    status: connectionStatus
  };
}

/** Check if a message body is a yes/no response */
function isYesNoResponse(body: string): boolean {
  const b = body.trim().toLowerCase();
  return b === 'כן' || b === 'לא' || b === 'yes' || b === 'no' || b === '1' || b === '0'
    || b.includes('כן') || b.includes('לא');
}

/**
 * Handle incoming WhatsApp messages
 * Parses YES/NO responses and updates operatorShifts
 */
async function handleIncomingMessage(message: Message): Promise<void> {
  try {
    const body = message.body.trim().toLowerCase();
    // Strip WhatsApp suffixes: @c.us, @lid, etc.
    let from = message.from.replace(/@.*$/, '');

    console.log(`📩 Processing message from ${from}: "${body}"`);

    // If this is a LID (Linked ID) — not a real phone number — resolve via contact
    const isLid = message.from.includes('@lid') || from.length > 15 || !from.match(/^[0-9+]{7,15}$/);
    if (isLid) {
      try {
        const contact = await message.getContact();
        const realNumber = contact?.number || contact?.id?.user;
        if (realNumber) {
          console.log(`🔗 Resolved LID ${from} → real number: ${realNumber}`);
          from = realNumber;
        } else {
          console.log(`⚠️ Could not resolve LID ${from} to a real phone number`);
        }
      } catch (err) {
        console.error(`Error resolving LID contact:`, err);
      }
    }

    // Parse response
    let response: 'yes' | 'no' | 'unknown' = 'unknown';

    if (body === 'כן' || body === 'yes' || body === '1' || body.includes('כן')) {
      response = 'yes';
    } else if (body === 'לא' || body === 'no' || body === '0' || body.includes('לא')) {
      response = 'no';
    }

    if (response === 'unknown') {
      console.log(`⚠️ Could not parse response: "${body}"`);
      return;
    }

    // Find operator by phone — try multiple formats
    const phoneVariations = [
      from,                                           // 972523243464
      `+${from}`,                                     // +972523243464
      from.startsWith('972') ? `0${from.slice(3)}` : null, // 0523243464
      from.startsWith('+972') ? `0${from.slice(4)}` : null, // handle +972 prefix
    ].filter(Boolean) as string[];

    console.log(`🔍 Looking up operator with phones: ${phoneVariations.join(', ')}`);

    let operatorDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;

    for (const phone of phoneVariations) {
      // Try phoneE164 field — prefer active operators to avoid duplicates
      let snap = await db.collection('operators').where('phoneE164', '==', phone).where('active', '==', true).limit(1).get();
      if (!snap.empty) { operatorDoc = snap.docs[0]; break; }

      // Try phone field — prefer active operators
      snap = await db.collection('operators').where('phone', '==', phone).where('active', '==', true).limit(1).get();
      if (!snap.empty) { operatorDoc = snap.docs[0]; break; }

      // Fallback: try without active filter
      snap = await db.collection('operators').where('phoneE164', '==', phone).limit(1).get();
      if (!snap.empty) { operatorDoc = snap.docs[0]; break; }
    }

    if (!operatorDoc) {
      console.log(`❌ No operator found for phone: ${from} (tried: ${phoneVariations.join(', ')})`);
      return;
    }

    console.log(`✅ Found operator: ${operatorDoc.id} (${operatorDoc.data().fullName})`);
    await updateOperatorShiftState(operatorDoc.id, response, from);
  } catch (error) {
    console.error('Error handling incoming message:', error);
  }
}

/**
 * Update operator shift state based on response
 */
async function updateOperatorShiftState(
  operatorId: string,
  response: 'yes' | 'no',
  phone: string
): Promise<void> {
  // Find active operatorShifts for this operator
  const operatorShiftsSnapshot = await db
    .collection('operatorShifts')
    .where('operatorId', '==', operatorId)
    .where('state', 'in', ['AVAILABILITY_PENDING', 'AVAILABILITY_UNKNOWN'])
    .get();

  if (operatorShiftsSnapshot.empty) {
    console.log(`No pending operatorShifts for operator: ${operatorId}`);
    return;
  }

  const now = new Date();
  const newState = response === 'yes' ? 'AVAILABILITY_YES' : 'AVAILABILITY_NO';

  for (const osDoc of operatorShiftsSnapshot.docs) {
    await osDoc.ref.update({
      state: newState,
      respondedAt: now.toISOString(),
      responseSource: 'whatsapp',
      updatedAt: now.toISOString()
    });

    console.log(`Updated operatorShift ${osDoc.id} to ${newState}`);

    // Send confirmation message
    const operatorDoc = await db.collection('operators').doc(operatorId).get();
    const operatorData = operatorDoc.exists ? operatorDoc.data() : null;
    const operatorName = operatorData?.fullName || 'עובד';

    // Get shift details for date
    const osData = osDoc.data();
    let shiftDateStr = '';
    if (osData.shiftId) {
      const shiftDoc = await db.collection('shifts').doc(osData.shiftId).get();
      if (shiftDoc.exists) {
        const shiftData = shiftDoc.data();
        shiftDateStr = new Date(shiftData?.startAt || '').toLocaleDateString('he-IL', {
          weekday: 'long',
          day: 'numeric',
          month: 'long'
        });
      }
    }

    if (response === 'yes') {
      const confirmationMsg = `תודה ${operatorName}! קיבלנו את אישורך למשמרת${shiftDateStr ? ` ב${shiftDateStr}` : ''}. במידה ותשובץ למשמרת תקבל עדכון בהמשך.`;
      await sendMessage(phone, confirmationMsg);
    } else {
      const confirmationMsg = `תודה ${operatorName}! קיבלנו את סירובך. נשמח לשתף איתך פעם הבאה.`;
      await sendMessage(phone, confirmationMsg);
    }

    // Write to messages collection (synced with frontend)
    await db.collection('messages').add({
      shiftId: osData.shiftId,
      employeeId: operatorId,
      employeeName: operatorName,
      employeePhone: phone,
      type: 'custom',
      content: response === 'yes' ? 'תודה על האישור' : 'תודה על העדכון',
      status: 'sent',
      scheduledAt: now.toISOString(),
      sentAt: now.toISOString(),
      createdAt: now.toISOString()
    });

    // Also log incoming response
    await db.collection('messages').add({
      shiftId: osData.shiftId,
      employeeId: operatorId,
      employeeName: operatorName,
      employeePhone: phone,
      type: 'custom',
      content: `תשובת עובד: ${response === 'yes' ? 'כן' : 'לא'}`,
      status: 'delivered',
      scheduledAt: now.toISOString(),
      sentAt: now.toISOString(),
      createdAt: now.toISOString()
    });

  }
}

// Global type extension
declare global {
  var whatsappClient: Client | null;
  var qrCodeImage: string | null;
}

// Note: global.whatsappClient is set inside initWhatsApp() and the 'ready' event handler
