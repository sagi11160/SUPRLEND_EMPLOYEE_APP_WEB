import { db } from '../lib/firebase-admin';

/**
 * Default message templates — mirrors src/domain/settings/default-settings.ts
 */
const DEFAULT_MESSAGE_TEMPLATES = {
  availability:
    'היי {{name}}, מלא את הזמינות שלך לשבוע הבא: {{link}}',
  finalConfirm:
    'מחר המשמרת שלך ({{date}}). אנא אשר הגעה סופית: "כן" / "לא".',
  finalAssignment:
    'שובצת למשמרת בתאריך {{date}}.',
  cancelUpdateOptional:
    'עודכן: השיבוץ שלך למשמרת {{date}} השתנה.',
  managerAlert:
    'היי {{name}} שים לב שאנחנו 24 שעות לפני המשמרת {{date}} וחסרים {{missingCount}} עובדים למשמרת מלאה.',
  yesValues: ['כן', 'כן.', 'yes', 'y', 'ok', 'מגיע', 'מאשר', '👍'],
  noValues: ['לא', 'לא.', 'no', 'n', 'לא מגיע', 'לא מאשר', '👎'],
};

/** Default weekly shift settings */
export const DEFAULT_WEEKLY_SETTINGS = {
  defaultMorningStart: '07:00',
  defaultMorningEnd: '15:00',
  defaultEveningStart: '15:00',
  defaultEveningEnd: '23:00',
  defaultFullDayStart: '07:00',
  defaultFullDayEnd: '23:00',
  autoCreateDay: 2,
  autoCreateTime: '08:00',
  defaultShiftsPerDay: 2 as 1 | 2,
  defaultMaxOnBreak: 2,
};

/**
 * Load weekly shift settings from Firestore GLOBAL scope.
 */
export async function getWeeklyShiftSettings() {
  try {
    const snap = await db.collection('settings')
      .where('scope', '==', 'GLOBAL')
      .where('active', '!=', false)
      .limit(1)
      .get();

    if (!snap.empty) {
      const payload = snap.docs[0].data().payload;
      if (payload?.weeklyShifts) {
        return { ...DEFAULT_WEEKLY_SETTINGS, ...payload.weeklyShifts };
      }
    }
  } catch (err) {
    console.error('Error loading weekly shift settings:', err);
  }
  return { ...DEFAULT_WEEKLY_SETTINGS };
}

export interface MessageTemplates {
  availability: string;
  finalConfirm: string;
  finalAssignment: string;
  cancelUpdateOptional: string;
  managerAlert: string;
  yesValues: string[];
  noValues: string[];
}

// In-memory cache with TTL (refresh every 60 seconds)
let cachedTemplates: MessageTemplates | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60_000;

/**
 * Load message templates from the Firestore `settings` collection (GLOBAL scope).
 * Falls back to defaults if no settings exist.
 * Caches for 60 seconds to avoid hitting Firestore on every message send.
 */
export async function getMessageTemplates(): Promise<MessageTemplates> {
  const now = Date.now();
  if (cachedTemplates && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedTemplates;
  }

  try {
    // Look for GLOBAL scope settings
    const snap = await db.collection('settings')
      .where('scope', '==', 'GLOBAL')
      .where('active', '!=', false)
      .limit(1)
      .get();

    if (!snap.empty) {
      const payload = snap.docs[0].data().payload;
      if (payload?.messageTemplates) {
        const mt = payload.messageTemplates;
        cachedTemplates = {
          availability: mt.availability || DEFAULT_MESSAGE_TEMPLATES.availability,
          finalConfirm: mt.finalConfirm || DEFAULT_MESSAGE_TEMPLATES.finalConfirm,
          finalAssignment: mt.finalAssignment || DEFAULT_MESSAGE_TEMPLATES.finalAssignment,
          cancelUpdateOptional: mt.cancelUpdateOptional || DEFAULT_MESSAGE_TEMPLATES.cancelUpdateOptional,
          managerAlert: mt.managerAlert || DEFAULT_MESSAGE_TEMPLATES.managerAlert,
          yesValues: mt.yesValues?.length ? mt.yesValues : DEFAULT_MESSAGE_TEMPLATES.yesValues,
          noValues: mt.noValues?.length ? mt.noValues : DEFAULT_MESSAGE_TEMPLATES.noValues,
        };
        cacheTimestamp = now;
        return cachedTemplates;
      }
    }
  } catch (err) {
    console.error('Error loading message templates from Firestore:', err);
  }

  // Return defaults
  cachedTemplates = { ...DEFAULT_MESSAGE_TEMPLATES };
  cacheTimestamp = now;
  return cachedTemplates;
}

/**
 * Fill template variables: {{name}}, {{date}}, {{facilityName}}, {{missingCount}}
 */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
  }
  return result;
}

/**
 * Format a date string to Hebrew locale display.
 */
export function formatDateHebrew(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr || 'תאריך לא ידוע';
  return d.toLocaleDateString('he-IL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
