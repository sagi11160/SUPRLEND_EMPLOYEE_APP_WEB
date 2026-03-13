"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

// Default system customization values — keep in sync with SettingsPanel defaults
const DEFAULT_MENU_LABELS: Record<string, string> = {
  shifts: "משמרות",
  operators: "עובדים",
  facilities: "מתקנים",
  board: "לוח שיבוץ",
  attendance: "נוכחות",
  workorder: "סידור עבודה",
  whatsapp: "ווטסאפ",
  messages: "הודעות",
  messageTracking: "מעקב הודעות",
  kpi: "דשבורדים",
  audit: "יומן שינויים",
  users: "משתמשים",
  settings: "הגדרות"
};

const DEFAULT_SYSTEM_TEXTS: Record<string, string> = {
  appTitle: "Superlend",
  appSubtitle: "מערכת שיבוץ עובדים",
  shiftSelectPlaceholder: "בחר משמרת",
  noShiftSelected: "בחר משמרת כדי להתחיל",
  noOperators: "אין עובדים להצגה",
  noFacilities: "אין מתקנים להצגה",
  confirmDelete: "האם למחוק?",
  saveSuccess: "נשמר בהצלחה",
  saveError: "שגיאה בשמירה",
  certLevel0: "רגיל",
  certLevel1: "מוסמך",
  certLevel2: "מוסמך בכיר"
};

interface SystemCustomization {
  menuLabels: Record<string, string>;
  systemTexts: Record<string, string>;
  loaded: boolean;
}

/**
 * Real-time hook that subscribes to systemCustomization/main document.
 * When the admin saves menu labels or system texts in SettingsPanel,
 * this hook receives the update immediately via onSnapshot.
 */
export function useSystemCustomization(): SystemCustomization {
  const [menuLabels, setMenuLabels] = useState<Record<string, string>>(DEFAULT_MENU_LABELS);
  const [systemTexts, setSystemTexts] = useState<Record<string, string>>(DEFAULT_SYSTEM_TEXTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "systemCustomization", "main"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.menuLabels) setMenuLabels({ ...DEFAULT_MENU_LABELS, ...data.menuLabels });
          if (data.systemTexts) setSystemTexts({ ...DEFAULT_SYSTEM_TEXTS, ...data.systemTexts });
        }
        setLoaded(true);
      },
      () => {
        // On error, keep defaults
        setLoaded(true);
      }
    );
    return unsub;
  }, []);

  return { menuLabels, systemTexts, loaded };
}

export { DEFAULT_MENU_LABELS, DEFAULT_SYSTEM_TEXTS };
