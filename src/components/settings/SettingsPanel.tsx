"use client";

import { useEffect, useMemo, useState } from "react";
import type { Facility, SettingsPayload, SettingsScope } from "@/types/domain";
import { DEFAULT_SETTINGS } from "@/domain/settings/default-settings";
import { upsertSettings } from "@/services/client-settings";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

interface SettingsPanelProps {
  selectedShiftId: string | null;
  facilities: Facility[];
  totalCapacity?: number;
}

function getActorUid(): string {
  try {
    const raw = sessionStorage.getItem("currentUser");
    if (raw) {
      const user = JSON.parse(raw);
      return user.uid || user.email || "unknown";
    }
  } catch { /* ignore */ }
  return "unknown";
}

const SCOPE_LABELS: Record<SettingsScope, string> = {
  GLOBAL: "גלובלי (כל המערכת)",
  PER_SHIFT: "למשמרת ספציפית",
  PER_FACILITY_PER_SHIFT: "למתקן במשמרת ספציפית"
};

const SCOPE_DESC: Record<SettingsScope, string> = {
  GLOBAL: "הגדרות ברירת מחדל לכל המערכת. הגדרות ברמות אחרות יעקפו אלו.",
  PER_SHIFT: "הגדרות ספציפיות למשמרת נבחרת. עוקפות הגדרות גלובליות.",
  PER_FACILITY_PER_SHIFT: "הגדרות למתקן ספציפי במשמרת נבחרת. עוקפות הגדרות גלובליות ולמשמרת."
};

// Default system customization
interface SystemCustomization {
  menuLabels: Record<string, string>;
  systemTexts: Record<string, string>;
}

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

// Active settings tab
type SettingsTab = "operational" | "messages" | "appearance" | "system";

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; icon: string }> = [
  { id: "operational", label: "הגדרות תפעול", icon: "⚙️" },
  { id: "messages", label: "תבניות הודעות", icon: "💬" },
  { id: "appearance", label: "שמות תפריטים", icon: "🎨" },
  { id: "system", label: "טקסטים במערכת", icon: "📝" }
];

interface SettingsRow {
  id: string;
  scope: string;
  shiftId?: string;
  facilityId?: string;
  payload: Record<string, any>;
  updatedAt: string;
}

export function SettingsPanel({ selectedShiftId, facilities, totalCapacity }: SettingsPanelProps) {
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>("operational");
  const [scope, setScope] = useState<SettingsScope>("GLOBAL");
  const [facilityId, setFacilityId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [model, setModel] = useState<SettingsPayload>(DEFAULT_SETTINGS);

  // Menu labels and system texts
  const [menuLabels, setMenuLabels] = useState<Record<string, string>>({ ...DEFAULT_MENU_LABELS });
  const [systemTexts, setSystemTexts] = useState<Record<string, string>>({ ...DEFAULT_SYSTEM_TEXTS });
  const [customizationLoaded, setCustomizationLoaded] = useState(false);

  const settingsRows = useRealtimeCollection<SettingsRow>("settings", { orderByField: "updatedAt", orderDirection: "desc" });

  // Load existing settings for current scope
  const currentScopeRows = useMemo(
    () =>
      settingsRows.rows.filter((r) => {
        if (r.scope !== scope) return false;
        if (scope === "GLOBAL") return true;
        if (scope === "PER_SHIFT") return r.shiftId === selectedShiftId;
        return r.shiftId === selectedShiftId && r.facilityId === facilityId;
      }),
    [settingsRows.rows, scope, selectedShiftId, facilityId]
  );

  // Load settings model from Firestore when scope changes
  useEffect(() => {
    if (currentScopeRows.length > 0 && currentScopeRows[0].payload) {
      const loaded = currentScopeRows[0].payload;
      setModel({
        shiftHeadcount: { ...DEFAULT_SETTINGS.shiftHeadcount, ...loaded.shiftHeadcount },
        facilityRules: { ...DEFAULT_SETTINGS.facilityRules, ...loaded.facilityRules },
        assignmentPolicy: { ...DEFAULT_SETTINGS.assignmentPolicy, ...loaded.assignmentPolicy },
        timingMessaging: { ...DEFAULT_SETTINGS.timingMessaging, ...loaded.timingMessaging },
        manualOverrides: { ...DEFAULT_SETTINGS.manualOverrides, ...loaded.manualOverrides },
        messageTemplates: { ...DEFAULT_SETTINGS.messageTemplates, ...loaded.messageTemplates },
        weeklyShifts: { ...DEFAULT_SETTINGS.weeklyShifts, ...loaded.weeklyShifts },
      });
    } else {
      setModel(DEFAULT_SETTINGS);
    }
  }, [currentScopeRows]);

  // Load system customization (menu labels, system texts)
  useEffect(() => {
    if (customizationLoaded) return;
    (async () => {
      try {
        const customRef = doc(db, "systemCustomization", "main");
        const customSnap = await getDoc(customRef);
        if (customSnap.exists()) {
          const data = customSnap.data() as Partial<SystemCustomization>;
          if (data.menuLabels) setMenuLabels({ ...DEFAULT_MENU_LABELS, ...data.menuLabels });
          if (data.systemTexts) setSystemTexts({ ...DEFAULT_SYSTEM_TEXTS, ...data.systemTexts });
        }
      } catch {
        // Ignore errors, use defaults
      }
      setCustomizationLoaded(true);
    })();
  }, [customizationLoaded]);

  async function onSaveOperational() {
    try {
      setSaving(true);
      setError(null);
      setOk(null);

      if (scope === "PER_SHIFT" && !selectedShiftId) {
        setError("יש לבחור משמרת לפני שמירה ברמת משמרת. עבור לטאב 'הגדרות תפעול' ובחר scope גלובלי, או בחר משמרת מהסרגל העליון.");
        return;
      }
      if (scope === "PER_FACILITY_PER_SHIFT" && (!selectedShiftId || !facilityId)) {
        setError("יש לבחור משמרת ומתקן לפני שמירה ברמת מתקן. עבור לטאב 'הגדרות תפעול' ובחר scope גלובלי.");
        return;
      }

      await upsertSettings({
        scope,
        shiftId: scope === "GLOBAL" ? null : selectedShiftId,
        facilityId: scope === "PER_FACILITY_PER_SHIFT" ? facilityId : null,
        payload: model,
        actorUid: getActorUid()
      });
      setOk("ההגדרות נשמרו בהצלחה");
      setTimeout(() => setOk(null), 5000);
    } catch (err) {
      console.error("Settings save error:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function onSaveCustomization() {
    try {
      setSaving(true);
      setError(null);
      setOk(null);
      const customRef = doc(db, "systemCustomization", "main");
      await setDoc(customRef, {
        menuLabels,
        systemTexts,
        updatedAt: new Date().toISOString(),
        updatedBy: getActorUid()
      }, { merge: true });
      setOk("ההתאמות נשמרו בהצלחה");
      setTimeout(() => setOk(null), 5000);
    } catch (err) {
      console.error("Customization save error:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center">
          <span className="text-2xl">⚙️</span>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">הגדרות מערכת</h1>
          <p className="text-slate-500">נהל את כל פרמטרי המערכת - תפעול, הודעות, תפריטים וטקסטים</p>
        </div>
      </div>

      {/* Settings Sub-Tabs */}
      <div className="flex flex-wrap gap-2 bg-white rounded-xl p-2 border" style={{ borderColor: "var(--border-light)" }}>
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveSettingsTab(tab.id);
              setError(null);
              setOk(null);
            }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
              activeSettingsTab === tab.id
                ? "bg-purple-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <span>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Global Feedback (always visible at top) */}
      {ok && <div className="alert alert-success flex items-center gap-2 scale-in"><span>✅</span>{ok}</div>}
      {error && <div className="alert alert-error flex items-center gap-2 scale-in"><span>⚠️</span>{error}</div>}

      {/* Tab: Operational Settings */}
      {activeSettingsTab === "operational" && (
        <>
          {/* Scope Selector */}
          <div className="card space-y-4 bg-gradient-to-br from-purple-50 to-blue-50 border-purple-200">
            <div className="flex items-center gap-2 pb-2 border-b border-purple-200">
              <span className="text-xl">🎯</span>
              <h2 className="font-semibold text-lg text-purple-900">בחירת רמת הגדרות</h2>
            </div>
            <p className="text-sm text-purple-700 bg-white/50 p-3 rounded-lg">{SCOPE_DESC[scope]}</p>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-purple-900 flex items-center gap-2">
                  <span>📊</span> רמת הגדרה
                </label>
                <select
                  className="input border-purple-300 focus:ring-purple-500"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as SettingsScope);
                    setFacilityId(null);
                  }}
                >
                  <option value="GLOBAL">{SCOPE_LABELS.GLOBAL}</option>
                  <option value="PER_SHIFT">{SCOPE_LABELS.PER_SHIFT}</option>
                  <option value="PER_FACILITY_PER_SHIFT">{SCOPE_LABELS.PER_FACILITY_PER_SHIFT}</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-purple-900 flex items-center gap-2">
                  <span>📅</span> משמרת
                </label>
                <input
                  className="input bg-slate-50"
                  value={selectedShiftId ?? "לא נבחרה משמרת"}
                  disabled
                  placeholder="בחר משמרת במסך הראשי"
                />
              </div>
              {scope === "PER_FACILITY_PER_SHIFT" && (
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-purple-900 flex items-center gap-2">
                    <span>🏢</span> מתקן
                  </label>
                  <select
                    className="input border-purple-300 focus:ring-purple-500"
                    value={facilityId ?? ""}
                    onChange={(e) => setFacilityId(e.target.value || null)}
                  >
                    <option value="">בחר מתקן</option>
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          <div className="card space-y-6">
            {/* Assignment Policy */}
            <SettingSection icon="📋" title="מדיניות שיבוץ" description="כללים לשיבוץ אוטומטי" color="orange">
              <div className="grid md:grid-cols-3 gap-4">
                <SelectField
                  label="מצב פעולה"
                  value={model.assignmentPolicy.policyMode}
                  options={[
                    { value: "STRICT", label: "מחמיר (STRICT)" },
                    { value: "FLEX_WITH_APPROVAL", label: "גמיש עם אישור" }
                  ]}
                  onChange={(v) =>
                    setModel((s) => ({ ...s, assignmentPolicy: { ...s.assignmentPolicy, policyMode: v as "STRICT" | "FLEX_WITH_APPROVAL" } }))
                  }
                />
                <SelectField
                  label="אסטרטגיית עדיפות"
                  value={model.assignmentPolicy.priorityStrategy}
                  options={[
                    { value: "FIFO", label: "לפי סדר הגעה" },
                    { value: "RELIABILITY_SCORE", label: "לפי ציון אמינות" },
                    { value: "ROTATION_FAIRNESS", label: "סיבוב הוגן" },
                    { value: "SENIORITY", label: "ותק" }
                  ]}
                  onChange={(v) =>
                    setModel((s) => ({
                      ...s,
                      assignmentPolicy: {
                        ...s.assignmentPolicy,
                        priorityStrategy: v as "FIFO" | "ROTATION_FAIRNESS" | "RELIABILITY_SCORE" | "SENIORITY"
                      }
                    }))
                  }
                />
                <SelectField
                  label="מדיניות חוסר מוסמכים"
                  value={model.assignmentPolicy.insufficientCertifiedPolicy}
                  options={[
                    { value: "DYNAMIC_OPENING", label: "פתיחה דינמית" },
                    { value: "KEEP_OPEN_BUT_BLOCK", label: "שמור פתוח אך חסום" },
                    { value: "FLEX_WITH_APPROVAL", label: "גמיש עם אישור" }
                  ]}
                  onChange={(v) =>
                    setModel((s) => ({
                      ...s,
                      assignmentPolicy: {
                        ...s.assignmentPolicy,
                        insufficientCertifiedPolicy: v as "DYNAMIC_OPENING" | "KEEP_OPEN_BUT_BLOCK" | "FLEX_WITH_APPROVAL"
                      }
                    }))
                  }
                />
              </div>
              <div className="grid md:grid-cols-2 gap-4 mt-4">
                <BooleanField
                  label="פתיחה דינמית של מתקנים"
                  value={model.assignmentPolicy.dynamicFacilityOpening}
                  hint="פתח מתקנים רק אם יש מספיק עוגנים"
                  onChange={(v) => setModel((s) => ({ ...s, assignmentPolicy: { ...s.assignmentPolicy, dynamicFacilityOpening: v } }))}
                />
                <BooleanField
                  label="איזון אוטומטי בביטול"
                  value={model.assignmentPolicy.autoRebalanceOnCancel}
                  hint="נסה למצוא מחליף כשעובד מבטל"
                  onChange={(v) => setModel((s) => ({ ...s, assignmentPolicy: { ...s.assignmentPolicy, autoRebalanceOnCancel: v } }))}
                />
              </div>
            </SettingSection>

            {/* Manual Overrides */}
            <SettingSection icon="✏️" title="שליטה ידנית" description="אפשרויות לשינויים ידניים" color="slate">
              <div className="grid md:grid-cols-3 gap-4">
                <BooleanField
                  label="אפשר גרירה ושחרור"
                  value={model.manualOverrides.allowManualDragDrop}
                  onChange={(v) => setModel((s) => ({ ...s, manualOverrides: { ...s.manualOverrides, allowManualDragDrop: v } }))}
                />
                <BooleanField
                  label="אפשר עקיפת כללים עם סיבה"
                  value={model.manualOverrides.allowRuleBypassWithReason}
                  onChange={(v) => setModel((s) => ({ ...s, manualOverrides: { ...s.manualOverrides, allowRuleBypassWithReason: v } }))}
                />
                <BooleanField
                  label="נעל מתקן בעריכה ידנית"
                  value={model.manualOverrides.lockFacilityDuringManualEdit}
                  onChange={(v) => setModel((s) => ({ ...s, manualOverrides: { ...s.manualOverrides, lockFacilityDuringManualEdit: v } }))}
                />
              </div>
            </SettingSection>

            {/* Weekly Shift Hours */}
            <SettingSection icon="🕐" title="שעות משמרות" description="הגדר את שעות ברירת המחדל למשמרות בוקר, ערב ויום מלא" color="blue">
              <div className="space-y-4">
                {/* Morning */}
                <div className="p-3 rounded-lg bg-yellow-50 border border-yellow-200">
                  <h4 className="text-sm font-semibold text-yellow-800 mb-3 flex items-center gap-2">
                    <span>🌅</span> משמרת בוקר
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <TimeField
                      label="שעת התחלה"
                      value={model.weeklyShifts.defaultMorningStart}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultMorningStart: v } }))}
                    />
                    <TimeField
                      label="שעת סיום"
                      value={model.weeklyShifts.defaultMorningEnd}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultMorningEnd: v } }))}
                    />
                  </div>
                </div>
                {/* Evening */}
                <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200">
                  <h4 className="text-sm font-semibold text-indigo-800 mb-3 flex items-center gap-2">
                    <span>🌙</span> משמרת ערב
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <TimeField
                      label="שעת התחלה"
                      value={model.weeklyShifts.defaultEveningStart}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultEveningStart: v } }))}
                    />
                    <TimeField
                      label="שעת סיום"
                      value={model.weeklyShifts.defaultEveningEnd}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultEveningEnd: v } }))}
                    />
                  </div>
                </div>
                {/* Full Day */}
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <h4 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
                    <span>☀️</span> יום מלא
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <TimeField
                      label="שעת התחלה"
                      value={model.weeklyShifts.defaultFullDayStart}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultFullDayStart: v } }))}
                    />
                    <TimeField
                      label="שעת סיום"
                      value={model.weeklyShifts.defaultFullDayEnd}
                      onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultFullDayEnd: v } }))}
                    />
                  </div>
                </div>
                {/* Additional weekly settings */}
                <div className="grid md:grid-cols-3 gap-4 pt-2">
                  <SelectField
                    label="משמרות ליום"
                    value={String(model.weeklyShifts.defaultShiftsPerDay)}
                    options={[
                      { value: "1", label: "1 משמרת" },
                      { value: "2", label: "2 משמרות (בוקר + ערב)" }
                    ]}
                    onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultShiftsPerDay: Number(v) as 1 | 2 } }))}
                  />
                  <NumberField
                    label="מקסימום בהפסקה"
                    value={model.weeklyShifts.defaultMaxOnBreak}
                    min={0}
                    max={20}
                    hint="כמה עובדים יכולים להיות בהפסקה בו-זמנית"
                    onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, defaultMaxOnBreak: v } }))}
                  />
                  <SelectField
                    label="יום יצירה אוטומטית"
                    value={String(model.weeklyShifts.autoCreateDay)}
                    options={[
                      { value: "0", label: "ראשון" },
                      { value: "1", label: "שני" },
                      { value: "2", label: "שלישי" },
                      { value: "3", label: "רביעי" },
                      { value: "4", label: "חמישי" },
                      { value: "5", label: "שישי" },
                      { value: "6", label: "שבת" }
                    ]}
                    onChange={(v) => setModel((s) => ({ ...s, weeklyShifts: { ...s.weeklyShifts, autoCreateDay: Number(v) } }))}
                  />
                </div>
              </div>
            </SettingSection>

            {/* Save */}
            <div className="flex items-center gap-4 pt-4 border-t border-slate-200">
              <button
                className="btn-primary px-8 py-3 text-lg"
                disabled={saving}
                onClick={onSaveOperational}
              >
                {saving ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    שומר...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <span>💾</span> שמור הגדרות תפעול
                  </span>
                )}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Tab: Message Templates */}
      {activeSettingsTab === "messages" && (
        <div className="card space-y-6">
          <SettingSection icon="💬" title="תבניות הודעות WhatsApp" description="ערוך את נוסח ההודעות שנשלחות לעובדים. השתמש ב-{{name}}, {{date}}, {{facilityName}} כמשתנים." color="purple">
            <div className="space-y-4">
              <TextAreaField
                label="הודעת זמינות (בקשת אישור הגעה)"
                value={model.messageTemplates.availability}
                hint="משתנים: {{name}} - שם העובד, {{date}} - תאריך המשמרת"
                rows={3}
                onChange={(v) => setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, availability: v } }))}
              />
              <TextAreaField
                label="הודעת אישור סופי"
                value={model.messageTemplates.finalConfirm}
                hint="משתנים: {{name}}, {{date}}"
                rows={3}
                onChange={(v) => setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, finalConfirm: v } }))}
              />
              <TextAreaField
                label="הודעת שיבוץ סופי"
                value={model.messageTemplates.finalAssignment}
                hint="משתנים: {{name}}, {{date}}, {{facilityName}} - שם המתקן"
                rows={3}
                onChange={(v) => setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, finalAssignment: v } }))}
              />
              <TextAreaField
                label="הודעת עדכון/ביטול (אופציונלי)"
                value={model.messageTemplates.cancelUpdateOptional}
                hint="משתנים: {{name}}, {{date}}, {{facilityName}}"
                rows={3}
                onChange={(v) => setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, cancelUpdateOptional: v } }))}
              />
            </div>
          </SettingSection>

          <SettingSection icon="✅" title="ערכי תגובה מותרים" description="אילו תגובות נחשבות 'כן' ואילו 'לא'" color="green">
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-green-800">תגובות 'כן' (מופרדות בפסיק)</label>
                <input
                  className="input border-green-300"
                  value={model.messageTemplates.yesValues.join(", ")}
                  onChange={(e) => {
                    const vals = e.target.value.split(",").map(v => v.trim()).filter(Boolean);
                    if (vals.length > 0) {
                      setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, yesValues: vals } }));
                    }
                  }}
                />
                <p className="text-xs text-slate-500">דוגמה: כן, yes, מגיע, מאשר</p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-red-800">תגובות 'לא' (מופרדות בפסיק)</label>
                <input
                  className="input border-red-300"
                  value={model.messageTemplates.noValues.join(", ")}
                  onChange={(e) => {
                    const vals = e.target.value.split(",").map(v => v.trim()).filter(Boolean);
                    if (vals.length > 0) {
                      setModel((s) => ({ ...s, messageTemplates: { ...s.messageTemplates, noValues: vals } }));
                    }
                  }}
                />
                <p className="text-xs text-slate-500">דוגמה: לא, no, לא מגיע</p>
              </div>
            </div>
          </SettingSection>

          <SaveBar
            saving={saving}
            ok={ok}
            error={error}
            label="שמור תבניות הודעות"
            onClick={onSaveOperational}
          />
        </div>
      )}

      {/* Tab: Menu Labels */}
      {activeSettingsTab === "appearance" && (
        <div className="card space-y-6">
          <SettingSection icon="🎨" title="שמות תפריטים" description="שנה את שמות הכרטיסיות בתפריט הראשי" color="purple">
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {Object.entries(menuLabels).map(([key, value]) => (
                <div key={key} className="space-y-1">
                  <label className="text-xs font-medium text-slate-500 uppercase" dir="ltr">{key}</label>
                  <input
                    className="input"
                    value={value}
                    onChange={(e) => setMenuLabels(prev => ({ ...prev, [key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </SettingSection>

          <SaveBar
            saving={saving}
            ok={ok}
            error={error}
            label="שמור שמות תפריטים"
            onClick={onSaveCustomization}
            onReset={() => setMenuLabels({ ...DEFAULT_MENU_LABELS })}
          />
        </div>
      )}

      {/* Tab: System Texts */}
      {activeSettingsTab === "system" && (
        <div className="card space-y-6">
          <SettingSection icon="📝" title="טקסטים במערכת" description="שנה כל טקסט שמופיע במערכת" color="blue">
            <div className="grid md:grid-cols-2 gap-4">
              {Object.entries(systemTexts).map(([key, value]) => (
                <div key={key} className="space-y-1">
                  <label className="text-xs font-medium text-slate-500 uppercase" dir="ltr">{key}</label>
                  <input
                    className="input"
                    value={value}
                    onChange={(e) => setSystemTexts(prev => ({ ...prev, [key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </SettingSection>

          {/* Add custom text */}
          <SettingSection icon="➕" title="הוסף טקסט מותאם" description="הוסף שדה טקסט חדש למערכת" color="slate">
            <AddCustomField
              onAdd={(key, value) => {
                setSystemTexts(prev => ({ ...prev, [key]: value }));
              }}
            />
          </SettingSection>

          <SaveBar
            saving={saving}
            ok={ok}
            error={error}
            label="שמור טקסטים"
            onClick={onSaveCustomization}
            onReset={() => setSystemTexts({ ...DEFAULT_SYSTEM_TEXTS })}
          />
        </div>
      )}

    </section>
  );
}

// ===== Sub-Components =====

function AddCustomField({ onAdd }: { onAdd: (key: string, value: string) => void }) {
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");

  function handleAdd() {
    if (!newKey.trim() || !newValue.trim()) return;
    onAdd(newKey.trim(), newValue.trim());
    setNewKey("");
    setNewValue("");
  }

  return (
    <div className="flex gap-3 items-end">
      <div className="space-y-1 flex-1">
        <label className="text-sm font-medium text-slate-700">מזהה (key)</label>
        <input
          className="input"
          placeholder="customLabel"
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          dir="ltr"
        />
      </div>
      <div className="space-y-1 flex-1">
        <label className="text-sm font-medium text-slate-700">ערך</label>
        <input
          className="input"
          placeholder="הטקסט שיוצג"
          value={newValue}
          onChange={(e) => setNewValue(e.target.value)}
        />
      </div>
      <button
        className="btn-primary px-4 py-2"
        onClick={handleAdd}
        disabled={!newKey.trim() || !newValue.trim()}
      >
        הוסף
      </button>
    </div>
  );
}

interface SettingSectionProps {
  icon: string;
  title: string;
  description: string;
  children: React.ReactNode;
  color?: "blue" | "green" | "orange" | "pink" | "slate" | "purple";
}

const colorClasses = {
  blue: "bg-blue-50 border-blue-200",
  green: "bg-green-50 border-green-200",
  orange: "bg-orange-50 border-orange-200",
  pink: "bg-pink-50 border-pink-200",
  slate: "bg-slate-50 border-slate-200",
  purple: "bg-purple-50 border-purple-200"
};

function SettingSection({ icon, title, description, children, color = "slate" }: SettingSectionProps) {
  return (
    <div className="space-y-4 pb-6 border-b border-slate-100 last:border-0 last:pb-0">
      <div className={`flex items-start gap-3 p-4 rounded-lg border ${colorClasses[color]}`}>
        <span className="text-2xl">{icon}</span>
        <div>
          <h3 className="font-semibold text-lg text-slate-800">{title}</h3>
          <p className="text-sm text-slate-600">{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function NumberField({ label, value, onChange, step = 1, min, max, hint }: {
  label: string; value: number; onChange: (v: number) => void;
  step?: number; min?: number; max?: number; hint?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-slate-700">{label}</label>
      <input
        className="input"
        type="number"
        step={step} min={min} max={max}
        value={value}
        onChange={(e) => {
          const val = Number(e.target.value);
          if ((min === undefined || val >= min) && (max === undefined || val <= max)) onChange(val);
        }}
      />
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function BooleanField({ label, value, onChange, hint }: {
  label: string; value: boolean; onChange: (v: boolean) => void; hint?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-slate-700 block">{label}</label>
      <button
        type="button"
        onClick={() => onChange(!value)}
        className={`w-full input text-right flex items-center justify-between gap-2 transition-all ${
          value ? "bg-green-50 border-green-300 text-green-700" : "bg-slate-50 text-slate-600"
        }`}
      >
        <span className="font-medium">{value ? "מופעל" : "מושבת"}</span>
        <span className={`w-4 h-4 rounded-full transition-colors ${value ? "bg-green-500" : "bg-slate-300"}`} />
      </button>
      {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}

function SelectField({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-slate-700">{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  );
}

function SaveBar({ saving, ok, error, label, onClick, onReset }: {
  saving: boolean; ok: string | null; error: string | null;
  label: string; onClick: () => void; onReset?: () => void;
}) {
  return (
    <div className="space-y-3 pt-4 border-t border-slate-200">
      {/* Inline feedback right above the button */}
      {ok && <div className="alert alert-success flex items-center gap-2 text-sm scale-in">✅ {ok}</div>}
      {error && <div className="alert alert-error flex items-center gap-2 text-sm scale-in">⚠️ {error}</div>}
      <div className="flex items-center gap-4">
        <button
          className="btn-primary px-8 py-3 text-lg"
          disabled={saving}
          onClick={onClick}
        >
          {saving ? (
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              שומר...
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <span>💾</span> {label}
            </span>
          )}
        </button>
        {onReset && (
          <button className="btn-secondary px-6 py-3" onClick={onReset}>
            איפוס לברירת מחדל
          </button>
        )}
      </div>
    </div>
  );
}

function TimeField({ label, value, onChange }: {
  label: string; value: string; onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-slate-700">{label}</label>
      <input
        className="input text-center font-mono text-lg"
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function TextAreaField({ label, value, onChange, hint, rows = 3 }: {
  label: string; value: string; onChange: (v: string) => void;
  hint?: string; rows?: number;
}) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-slate-700">{label}</label>
      <textarea
        className="input resize-y min-h-[60px]"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
