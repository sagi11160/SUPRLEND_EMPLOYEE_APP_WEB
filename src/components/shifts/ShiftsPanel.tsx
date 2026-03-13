"use client";

import { useEffect, useMemo, useState } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { callUpdateShift } from "@/services/callables";
import { API_BASE } from "@/lib/api-config";
import { collection, query, where, getDocs, updateDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase-client";

type ShiftRow = {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  timezone: string;
  status: string;
  shiftType?: "single" | "double" | "MORNING" | "EVENING" | "FULL_DAY";
  weeklyScheduleId?: string | null;
  dayOfWeek?: number | null;
  maxOnBreak?: number;
  approvedBy?: string | null;
  approvedAt?: string | null;
};

const SHIFT_STATUSES = [
  { value: "DRAFT", label: "טיוטה", color: "bg-slate-100 text-slate-700" },
  { value: "AVAILABILITY_OPEN", label: "פתוחה לאישורים", color: "bg-blue-100 text-blue-700" },
  { value: "FINAL_CONFIRM_OPEN", label: "אישור סופי", color: "bg-purple-100 text-purple-700" },
  { value: "ASSIGNMENT_IN_PROGRESS", label: "משבץ", color: "bg-yellow-100 text-yellow-700" },
  { value: "PENDING_APPROVAL", label: "ממתין לאישור", color: "bg-amber-100 text-amber-700" },
  { value: "PUBLISHED", label: "פורסם", color: "bg-green-100 text-green-700" },
  { value: "IN_PROGRESS", label: "בביצוע", color: "bg-orange-100 text-orange-700" },
  { value: "COMPLETED", label: "הושלם", color: "bg-slate-100 text-slate-600" },
  { value: "CANCELED", label: "בוטל", color: "bg-red-100 text-red-700" }
];

function getStatusBadge(status: string) {
  const found = SHIFT_STATUSES.find(s => s.value === status);
  return found || { label: status, color: "bg-gray-100 text-gray-700" };
}

function formatDate(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat("he-IL", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  } catch {
    return dateStr;
  }
}

/** Extract "HH:MM" from an ISO/local datetime string like "2024-11-03T08:00:00" */
function extractTime(dateStr: string): string {
  try {
    const match = dateStr.match(/T(\d{2}:\d{2})/);
    return match ? match[1] : "00:00";
  } catch {
    return "00:00";
  }
}

/** Extract "YYYY-MM-DD" from an ISO/local datetime string */
function extractDate(dateStr: string): string {
  try {
    const match = dateStr.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : dateStr.split("T")[0];
  } catch {
    return dateStr.split("T")[0];
  }
}

/** Build a new datetime string by swapping the time component */
function replaceTime(original: string, newTime: string): string {
  const datePart = extractDate(original);
  return `${datePart}T${newTime}:00`;
}

// Default shift hours
const DEFAULT_HOURS = {
  morningStart: "07:00",
  morningEnd: "15:00",
  eveningStart: "15:00",
  eveningEnd: "23:00",
};

export function ShiftsPanel({ onShiftSelected }: { onShiftSelected?: (shiftId: string) => void }) {
  const shifts = useRealtimeCollection<ShiftRow>("shifts", {
    orderByField: "startAt",
    orderDirection: "desc"
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [creatingWeekly, setCreatingWeekly] = useState(false);
  const [approvingShiftId, setApprovingShiftId] = useState<string | null>(null);
  const [sendingAvailability, setSendingAvailability] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "weekly">("list");

  // Edit shift state — title + optional time overrides
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editStartTime, setEditStartTime] = useState(""); // HH:MM
  const [editEndTime, setEditEndTime] = useState("");     // HH:MM
  const [editSaving, setEditSaving] = useState(false);

  // Shift hours config
  const [showHoursConfig, setShowHoursConfig] = useState(false);
  const [morningStart, setMorningStart] = useState(DEFAULT_HOURS.morningStart);
  const [morningEnd, setMorningEnd] = useState(DEFAULT_HOURS.morningEnd);
  const [eveningStart, setEveningStart] = useState(DEFAULT_HOURS.eveningStart);
  const [eveningEnd, setEveningEnd] = useState(DEFAULT_HOURS.eveningEnd);
  const [hoursSaving, setHoursSaving] = useState(false);
  const [hoursLoaded, setHoursLoaded] = useState(false);

  // Load current shift hours from Firestore GLOBAL settings
  useEffect(() => {
    if (hoursLoaded) return;
    (async () => {
      try {
        const q = query(
          collection(db, "settings"),
          where("scope", "==", "GLOBAL"),
          where("active", "==", true)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          const payload = snap.docs[0].data().payload;
          if (payload?.weeklyShifts) {
            const ws = payload.weeklyShifts;
            if (ws.defaultMorningStart) setMorningStart(ws.defaultMorningStart);
            if (ws.defaultMorningEnd) setMorningEnd(ws.defaultMorningEnd);
            if (ws.defaultEveningStart) setEveningStart(ws.defaultEveningStart);
            if (ws.defaultEveningEnd) setEveningEnd(ws.defaultEveningEnd);
          }
        }
      } catch { /* use defaults */ }
      setHoursLoaded(true);
    })();
  }, [hoursLoaded]);

  // Save shift hours to Firestore GLOBAL settings
  async function saveShiftHours() {
    setHoursSaving(true);
    try {
      const q = query(
        collection(db, "settings"),
        where("scope", "==", "GLOBAL"),
        where("active", "==", true)
      );
      const snap = await getDocs(q);

      const weeklyShifts = {
        defaultMorningStart: morningStart,
        defaultMorningEnd: morningEnd,
        defaultEveningStart: eveningStart,
        defaultEveningEnd: eveningEnd,
        defaultFullDayStart: morningStart,
        defaultFullDayEnd: eveningEnd,
      };

      if (!snap.empty) {
        const docRef = snap.docs[0].ref;
        const existing = snap.docs[0].data().payload || {};
        await updateDoc(docRef, {
          "payload.weeklyShifts": { ...existing.weeklyShifts, ...weeklyShifts },
          updatedAt: new Date().toISOString(),
          _updatedServerAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, "settings"), {
          scope: "GLOBAL",
          shiftId: null,
          facilityId: null,
          payload: { weeklyShifts },
          active: true,
          createdBy: "admin",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          _createdServerAt: serverTimestamp(),
          _updatedServerAt: serverTimestamp()
        });
      }

      setSuccess("שעות המשמרות נשמרו");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setHoursSaving(false);
    }
  }

  const sorted = useMemo(() => shifts.rows, [shifts.rows]);

  // ─── Edit handlers ────────────────────────────────────────────────────────
  function startEditShift(shift: ShiftRow) {
    setEditingShiftId(shift.id);
    setEditTitle(shift.title);
    setEditStartTime(extractTime(shift.startAt));
    setEditEndTime(extractTime(shift.endAt));
  }

  async function saveShiftEdit(shift: ShiftRow) {
    if (!editTitle.trim()) return;
    setEditSaving(true);
    try {
      const titleChanged = editTitle.trim() !== shift.title;
      const startChanged = editStartTime !== extractTime(shift.startAt);
      const endChanged   = editEndTime   !== extractTime(shift.endAt);

      // Title is saved via callUpdateShift (Firestore client); times via server PATCH.
      if (titleChanged) {
        await callUpdateShift(shift.id, { title: editTitle.trim() });
      }

      if (startChanged || endChanged) {
        const newStartAt = startChanged ? replaceTime(shift.startAt, editStartTime) : shift.startAt;
        const newEndAt   = endChanged   ? replaceTime(shift.endAt,   editEndTime)   : shift.endAt;
        const res = await fetch(`${API_BASE}/api/shifts/${shift.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ startAt: newStartAt, endAt: newEndAt }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: "שגיאת שרת" }));
          throw new Error(data.error || `שגיאה ${res.status}`);
        }
      }

      setEditingShiftId(null);
      setSuccess("המשמרת עודכנה");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEditSaving(false);
    }
  }

  // ─── Weekly assignment process (correct flow: sends form link via WhatsApp) ──
  async function startWeeklyAssignmentProcess(wsId: string) {
    if (!confirm("להתחיל את תהליך השיבוץ?\n\nהמערכת תשלח טופס זמינות שבועי לכל העובדים בווטסאפ.\nלעובדים יהיו 6 שעות למלא את הטופס.")) return;
    setSendingAvailability(wsId);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/send-availability/${wsId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `Server error ${res.status}`);
      }
      const data = await res.json();
      if (data.success) {
        const totalSent = (data.sent || 0) + (data.scheduled || 0);
        setSuccess(`תהליך השיבוץ התחיל!\n${totalSent} טופסי זמינות נשלחו/תוזמנו (${data.workersPerMinute || '?'} עובדים/דקה).\n${data.transitioned || 0} משמרות עודכנו.`);
        setTimeout(() => setSuccess(null), 8000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingAvailability(null);
    }
  }

  async function createWeeklyShifts() {
    if (!confirm("ליצור משמרות שבועיות לשבוע הבא (ראשון עד שבת)?")) return;
    setCreatingWeekly(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/create-weekly`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Server error ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = await res.json();
      if (data.success) {
        setSuccess(`נוצרו ${data.shiftIds.length} משמרות לשבוע ${data.weekStartDate} - ${data.weekEndDate}`);
        setTimeout(() => setSuccess(null), 5000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingWeekly(false);
    }
  }

  async function approveShift(shiftId: string, shiftTitle: string) {
    if (!confirm(`לאשר את המשמרת "${shiftTitle}" ולשלוח הודעות שיבוץ לעובדים?`)) return;
    setApprovingShiftId(shiftId);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/${shiftId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedBy: "admin" })
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Server error ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = await res.json();
      if (data.success) {
        setSuccess(`המשמרת אושרה! נשלחו ${data.notified} הודעות שיבוץ`);
        setTimeout(() => setSuccess(null), 5000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApprovingShiftId(null);
    }
  }

  async function deleteShiftFromServer(shiftId: string, shiftTitle: string) {
    if (!confirm(`למחוק את המשמרת "${shiftTitle}"?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/shifts/${shiftId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `Server error ${res.status}`);
      }
      setSuccess("המשמרת נמחקה בהצלחה");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      alert(`שגיאה: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function deleteWeeklyScheduleFromServer(wsId: string) {
    if (!confirm("למחוק את כל המשמרות של השבוע?")) return;
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/weekly-schedule/${wsId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `Server error ${res.status}`);
      }
      const data = await res.json();
      setSuccess(`נמחקו ${data.deleted} משמרות בהצלחה`);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  // Group shifts by week for weekly view
  const weeklyGrouped = useMemo(() => {
    const groups = new Map<string, ShiftRow[]>();
    for (const s of sorted) {
      if (!s.weeklyScheduleId) continue;
      const key = s.weeklyScheduleId;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(s);
    }
    for (const [, weekShifts] of groups) {
      weekShifts.sort((a, b) => {
        const dayA = a.dayOfWeek ?? 0;
        const dayB = b.dayOfWeek ?? 0;
        if (dayA !== dayB) return dayA - dayB;
        if (a.shiftType === "MORNING" && b.shiftType === "EVENING") return -1;
        if (a.shiftType === "EVENING" && b.shiftType === "MORNING") return 1;
        return 0;
      });
    }
    return groups;
  }, [sorted]);

  // Group shifts by day within each week (merge morning+evening into one day card)
  interface DayGroup {
    dayOfWeek: number;
    date: string; // YYYY-MM-DD
    morningShift: ShiftRow | null;
    eveningShift: ShiftRow | null;
    shifts: ShiftRow[];
    status: string; // worst status of the group
  }

  const weeklyByDay = useMemo(() => {
    const result = new Map<string, DayGroup[]>();
    for (const [wsId, weekShifts] of weeklyGrouped) {
      const dayMap = new Map<number, DayGroup>();
      for (const s of weekShifts) {
        const dow = s.dayOfWeek ?? 0;
        if (!dayMap.has(dow)) {
          dayMap.set(dow, {
            dayOfWeek: dow,
            date: extractDate(s.startAt),
            morningShift: null,
            eveningShift: null,
            shifts: [],
            status: s.status,
          });
        }
        const group = dayMap.get(dow)!;
        group.shifts.push(s);
        if (s.shiftType === "MORNING") group.morningShift = s;
        else if (s.shiftType === "EVENING") group.eveningShift = s;
        else {
          // FULL_DAY or unknown — treat as morning
          if (!group.morningShift) group.morningShift = s;
        }
      }
      const days = Array.from(dayMap.values()).sort((a, b) => a.dayOfWeek - b.dayOfWeek);
      result.set(wsId, days);
    }
    return result;
  }, [weeklyGrouped]);

  const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const SHIFT_TYPE_LABELS: Record<string, string> = {
    MORNING: "בוקר",
    EVENING: "ערב",
    FULL_DAY: "יום מלא",
    single: "1 משמרת",
    double: "2 משמרות",
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-orange-100 flex items-center justify-center">
            <span className="text-2xl">📅</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">ניהול משמרות</h1>
            <p className="text-slate-500">נהל משמרות קיימות</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* View toggle */}
          <div className="flex bg-slate-100 rounded-lg p-0.5">
            <button
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${viewMode === "list" ? "bg-white shadow-sm text-slate-700" : "text-slate-500"}`}
              onClick={() => setViewMode("list")}
            >
              רשימה
            </button>
            <button
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${viewMode === "weekly" ? "bg-white shadow-sm text-slate-700" : "text-slate-500"}`}
              onClick={() => setViewMode("weekly")}
            >
              שבועי
            </button>
          </div>

          {/* Shift hours config toggle */}
          <button
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-1 ${
              showHoursConfig ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
            onClick={() => setShowHoursConfig(!showHoursConfig)}
            title="הגדר שעות משמרות"
          >
            🕐
          </button>

          {/* Create weekly button */}
          <button
            className="btn-primary px-4 py-2 flex items-center gap-2"
            onClick={createWeeklyShifts}
            disabled={creatingWeekly}
          >
            {creatingWeekly ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                יוצר...
              </span>
            ) : (
              <>
                <span>📅</span>
                צור משמרות לשבוע הבא
              </>
            )}
          </button>
        </div>
      </div>

      {/* Shift Hours Config */}
      {showHoursConfig && (
        <div className="card border-blue-200 bg-blue-50/50 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-blue-900 flex items-center gap-2">
              <span>🕐</span> שעות ברירת מחדל למשמרות
            </h3>
            <button
              className="text-xs text-slate-500 hover:text-slate-700"
              onClick={() => setShowHoursConfig(false)}
            >
              ✕ סגור
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {/* Morning */}
            <div className="p-3 rounded-lg bg-yellow-50 border border-yellow-200">
              <h4 className="text-sm font-semibold text-yellow-800 mb-2 flex items-center gap-1">
                🌅 בוקר
              </h4>
              <div className="flex items-center gap-2">
                <input type="time" className="input text-center font-mono py-1 text-sm" value={morningStart} onChange={(e) => setMorningStart(e.target.value)} />
                <span className="text-slate-400">–</span>
                <input type="time" className="input text-center font-mono py-1 text-sm" value={morningEnd} onChange={(e) => setMorningEnd(e.target.value)} />
              </div>
            </div>
            {/* Evening */}
            <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200">
              <h4 className="text-sm font-semibold text-indigo-800 mb-2 flex items-center gap-1">
                🌙 ערב
              </h4>
              <div className="flex items-center gap-2">
                <input type="time" className="input text-center font-mono py-1 text-sm" value={eveningStart} onChange={(e) => setEveningStart(e.target.value)} />
                <span className="text-slate-400">–</span>
                <input type="time" className="input text-center font-mono py-1 text-sm" value={eveningEnd} onChange={(e) => setEveningEnd(e.target.value)} />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              className="btn-primary px-5 py-2 text-sm"
              onClick={saveShiftHours}
              disabled={hoursSaving}
            >
              {hoursSaving ? "שומר..." : "💾 שמור שעות"}
            </button>
            <p className="text-xs text-slate-500">השעות ישפיעו על משמרות שבועיות חדשות שנוצרות</p>
          </div>
        </div>
      )}

      {/* Global messages */}
      {error && (
        <div className="flex items-center gap-2 text-red-700 bg-red-50 px-4 py-2 rounded-lg">
          <span className="text-sm">{error}</span>
          <button onClick={() => setError(null)} className="mr-auto text-red-400 hover:text-red-600">✕</button>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 text-green-700 bg-green-50 px-4 py-2 rounded-lg">
          <span className="text-sm font-medium whitespace-pre-line">{success}</span>
        </div>
      )}

      {/* ─── Weekly View ─────────────────────────────────────────────────── */}
      {viewMode === "weekly" && (
        <div className="space-y-4">
          {weeklyByDay.size === 0 && (
            <div className="card py-16 text-center text-slate-500">
              <div className="flex flex-col items-center gap-4">
                <span className="text-6xl">📅</span>
                <div>
                  <p className="text-lg font-medium">אין לוחות שבועיים</p>
                  <p className="text-sm">לחץ &quot;צור משמרות לשבוע הבא&quot; כדי להתחיל</p>
                </div>
              </div>
            </div>
          )}

          {Array.from(weeklyByDay.entries()).map(([wsId, dayGroups]) => {
            const allShifts = dayGroups.flatMap(dg => dg.shifts);
            const firstShift = allShifts[0];
            const startDate = firstShift?.startAt ? new Date(firstShift.startAt).toLocaleDateString("he-IL") : "";
            const hasAnyDraft = allShifts.some(s => s.status === "DRAFT");
            const isWeeklySending = sendingAvailability === wsId;

            return (
              <div key={wsId} className="card space-y-3">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <h3 className="font-semibold text-lg">שבוע {startDate}</h3>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-slate-500">{dayGroups.length} ימים</span>
                    {hasAnyDraft && (
                      <>
                        <button
                          className="text-xs px-3 py-1.5 bg-green-600 text-white rounded hover:bg-green-700 font-medium"
                          onClick={() => startWeeklyAssignmentProcess(wsId)}
                          disabled={isWeeklySending}
                        >
                          {isWeeklySending ? (
                            <span className="flex items-center gap-1">
                              <span className="w-3 h-3 border border-white/30 border-t-white rounded-full animate-spin"></span>
                              מתחיל תהליך...
                            </span>
                          ) : (
                            "התחל תהליך שיבוץ"
                          )}
                        </button>
                        <button
                          className="text-xs px-3 py-1.5 bg-red-100 text-red-700 rounded hover:bg-red-200 font-medium"
                          onClick={() => deleteWeeklyScheduleFromServer(wsId)}
                        >
                          מחק שבוע
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {dayGroups.map((dayGroup) => {
                    const dayName = HEBREW_DAYS[dayGroup.dayOfWeek] ?? "";
                    const morning = dayGroup.morningShift;
                    const evening = dayGroup.eveningShift;
                    // Use worst status among the day's shifts
                    const dayStatus = dayGroup.shifts.some(s => s.status === "DRAFT") ? "DRAFT"
                      : dayGroup.shifts.some(s => s.status === "AVAILABILITY_OPEN") ? "AVAILABILITY_OPEN"
                      : dayGroup.shifts[0]?.status ?? "DRAFT";
                    const statusBadge = getStatusBadge(dayStatus);
                    const isEditingMorning = morning && editingShiftId === morning.id;
                    const isEditingEvening = evening && editingShiftId === evening.id;

                    return (
                      <div key={`day-${dayGroup.dayOfWeek}`} className="border border-slate-200 rounded-xl p-3 hover:shadow-sm transition-shadow space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm">{dayName}</span>
                            <span className="px-2 py-0.5 rounded text-xs bg-blue-50 text-blue-700">יום מלא</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge.color}`}>
                            {statusBadge.label}
                          </span>
                        </div>

                        {/* Morning time row */}
                        {morning && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-700">🌅 בוקר</span>
                            {isEditingMorning ? (
                              <div className="flex items-center gap-1 flex-1">
                                <input type="time" className="input text-xs py-0.5 px-1 w-20" value={editStartTime} onChange={(e) => setEditStartTime(e.target.value)} />
                                <span className="text-slate-400 text-xs">–</span>
                                <input type="time" className="input text-xs py-0.5 px-1 w-20" value={editEndTime} onChange={(e) => setEditEndTime(e.target.value)} />
                                <button className="text-[10px] px-1.5 py-0.5 bg-green-100 text-green-700 rounded" onClick={() => saveShiftEdit(morning)} disabled={editSaving}>{editSaving ? "..." : "✓"}</button>
                                <button className="text-[10px] px-1 py-0.5 bg-slate-100 text-slate-600 rounded" onClick={() => setEditingShiftId(null)}>✕</button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500 cursor-pointer hover:text-blue-600" onClick={() => startEditShift(morning)}>
                                {extractTime(morning.startAt)} – {extractTime(morning.endAt)}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Evening time row */}
                        {evening && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">🌙 ערב</span>
                            {isEditingEvening ? (
                              <div className="flex items-center gap-1 flex-1">
                                <input type="time" className="input text-xs py-0.5 px-1 w-20" value={editStartTime} onChange={(e) => setEditStartTime(e.target.value)} />
                                <span className="text-slate-400 text-xs">–</span>
                                <input type="time" className="input text-xs py-0.5 px-1 w-20" value={editEndTime} onChange={(e) => setEditEndTime(e.target.value)} />
                                <button className="text-[10px] px-1.5 py-0.5 bg-green-100 text-green-700 rounded" onClick={() => saveShiftEdit(evening)} disabled={editSaving}>{editSaving ? "..." : "✓"}</button>
                                <button className="text-[10px] px-1 py-0.5 bg-slate-100 text-slate-600 rounded" onClick={() => setEditingShiftId(null)}>✕</button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500 cursor-pointer hover:text-blue-600" onClick={() => startEditShift(evening)}>
                                {extractTime(evening.startAt)} – {extractTime(evening.endAt)}
                              </span>
                            )}
                          </div>
                        )}

                        {/* If only one shift (FULL_DAY) */}
                        {!morning && !evening && dayGroup.shifts[0] && (
                          <div className="text-xs text-slate-500">
                            {extractTime(dayGroup.shifts[0].startAt)} – {extractTime(dayGroup.shifts[0].endAt)}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {dayGroup.shifts.map(s => (
                            <button
                              key={s.id}
                              className="btn-secondary text-xs px-2 py-1"
                              onClick={() => onShiftSelected?.(s.id)}
                            >
                              בחר {s.shiftType === "MORNING" ? "בוקר" : s.shiftType === "EVENING" ? "ערב" : ""}
                            </button>
                          ))}

                          {dayGroup.shifts.some(s => s.status === "PENDING_APPROVAL") && dayGroup.shifts.filter(s => s.status === "PENDING_APPROVAL").map(s => (
                            <button
                              key={`approve-${s.id}`}
                              className="text-xs px-2 py-1 bg-amber-500 text-white rounded hover:bg-amber-600 font-medium"
                              onClick={() => approveShift(s.id, s.title)}
                              disabled={approvingShiftId === s.id}
                            >
                              {approvingShiftId === s.id ? "מאשר..." : `אשר ${s.shiftType === "MORNING" ? "בוקר" : "ערב"}`}
                            </button>
                          ))}

                          <button
                            className="text-xs px-2 py-1 text-red-600 hover:bg-red-50 rounded"
                            onClick={() => {
                              for (const s of dayGroup.shifts) {
                                deleteShiftFromServer(s.id, s.title);
                              }
                            }}
                          >
                            מחק יום
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ─── List View (merged by day) ──────────────────────────────────── */}
      {viewMode === "list" && (
        <div className="space-y-4">
          {shifts.loading && (
            <div className="card flex items-center justify-center py-12 text-slate-500">
              <div className="flex items-center gap-3">
                <span className="w-5 h-5 border-2 border-slate-300 border-t-orange-600 rounded-full animate-spin"></span>
                <span>טוען משמרות...</span>
              </div>
            </div>
          )}

          {shifts.error && (
            <div className="card bg-red-50 text-red-700 p-4 text-center">
              {shifts.error}
            </div>
          )}

          {!shifts.loading && !shifts.error && weeklyByDay.size === 0 && sorted.length === 0 && (
            <div className="card py-16 text-center text-slate-500">
              <div className="flex flex-col items-center gap-4">
                <span className="text-6xl">📅</span>
                <div>
                  <p className="text-lg font-medium">אין משמרות עדיין</p>
                  <p className="text-sm">לחץ &quot;צור משמרות לשבוע הבא&quot; כדי להתחיל</p>
                </div>
              </div>
            </div>
          )}

          {/* Weekly grouped by day */}
          {Array.from(weeklyByDay.entries()).map(([wsId, dayGroups]) => {
            const allShifts = dayGroups.flatMap(dg => dg.shifts);
            const firstShift = allShifts[0];
            const startDate = firstShift?.startAt ? new Date(firstShift.startAt).toLocaleDateString("he-IL") : "";
            const hasAnyDraft = allShifts.some(s => s.status === "DRAFT");
            const isWeeklySending = sendingAvailability === wsId;

            return (
              <div key={wsId} className="card overflow-hidden space-y-3">
                {/* Week header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-3">
                    <h3 className="font-semibold text-lg">שבוע {startDate}</h3>
                    <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-full text-sm">
                      {dayGroups.length} ימים · {allShifts.length} משמרות
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {hasAnyDraft && (
                      <>
                        <button
                          className="text-xs px-3 py-1.5 bg-green-600 text-white rounded hover:bg-green-700 font-medium"
                          onClick={() => startWeeklyAssignmentProcess(wsId)}
                          disabled={isWeeklySending}
                        >
                          {isWeeklySending ? (
                            <span className="flex items-center gap-1">
                              <span className="w-3 h-3 border border-white/30 border-t-white rounded-full animate-spin"></span>
                              מתחיל תהליך...
                            </span>
                          ) : (
                            "התחל תהליך שיבוץ"
                          )}
                        </button>
                        <button
                          className="text-xs px-3 py-1.5 bg-red-100 text-red-700 rounded hover:bg-red-200 font-medium"
                          onClick={() => deleteWeeklyScheduleFromServer(wsId)}
                        >
                          מחק שבוע
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Day rows table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">יום</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">🌅 בוקר</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">🌙 ערב</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">סטטוס</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">פעולות</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dayGroups.map((dayGroup) => {
                        const dayName = HEBREW_DAYS[dayGroup.dayOfWeek] ?? "";
                        const morning = dayGroup.morningShift;
                        const evening = dayGroup.eveningShift;
                        const dayDate = new Date(dayGroup.date + "T00:00:00").toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" });
                        const dayStatus = dayGroup.shifts.some(s => s.status === "DRAFT") ? "DRAFT"
                          : dayGroup.shifts.some(s => s.status === "AVAILABILITY_OPEN") ? "AVAILABILITY_OPEN"
                          : dayGroup.shifts.some(s => s.status === "PENDING_APPROVAL") ? "PENDING_APPROVAL"
                          : dayGroup.shifts[0]?.status ?? "DRAFT";
                        const statusBadge = getStatusBadge(dayStatus);
                        const isEditingMorning = morning && editingShiftId === morning.id;
                        const isEditingEvening = evening && editingShiftId === evening.id;
                        const hasPendingApproval = dayGroup.shifts.some(s => s.status === "PENDING_APPROVAL");

                        return (
                          <tr key={`day-${dayGroup.dayOfWeek}`} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                            {/* Day name + date */}
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold">{dayName}</span>
                                <span className="text-xs text-slate-400">{dayDate}</span>
                              </div>
                            </td>

                            {/* Morning times */}
                            <td className="py-3 px-4">
                              {morning ? (
                                isEditingMorning ? (
                                  <div className="flex items-center gap-1">
                                    <input type="time" className="input text-xs py-1 px-1.5 w-[5.5rem]" value={editStartTime} onChange={(e) => setEditStartTime(e.target.value)} />
                                    <span className="text-slate-400 text-xs">–</span>
                                    <input type="time" className="input text-xs py-1 px-1.5 w-[5.5rem]" value={editEndTime} onChange={(e) => setEditEndTime(e.target.value)} />
                                    <button className="text-xs px-1.5 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200" onClick={() => saveShiftEdit(morning)} disabled={editSaving}>{editSaving ? "..." : "✓"}</button>
                                    <button className="text-xs px-1 py-1 bg-slate-100 text-slate-600 rounded hover:bg-slate-200" onClick={() => setEditingShiftId(null)}>✕</button>
                                  </div>
                                ) : (
                                  <span className="cursor-pointer hover:text-blue-600 transition-colors text-slate-600" onClick={() => startEditShift(morning)} title="לחץ לשינוי שעות בוקר">
                                    {extractTime(morning.startAt)} – {extractTime(morning.endAt)}
                                  </span>
                                )
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>

                            {/* Evening times */}
                            <td className="py-3 px-4">
                              {evening ? (
                                isEditingEvening ? (
                                  <div className="flex items-center gap-1">
                                    <input type="time" className="input text-xs py-1 px-1.5 w-[5.5rem]" value={editStartTime} onChange={(e) => setEditStartTime(e.target.value)} />
                                    <span className="text-slate-400 text-xs">–</span>
                                    <input type="time" className="input text-xs py-1 px-1.5 w-[5.5rem]" value={editEndTime} onChange={(e) => setEditEndTime(e.target.value)} />
                                    <button className="text-xs px-1.5 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200" onClick={() => saveShiftEdit(evening)} disabled={editSaving}>{editSaving ? "..." : "✓"}</button>
                                    <button className="text-xs px-1 py-1 bg-slate-100 text-slate-600 rounded hover:bg-slate-200" onClick={() => setEditingShiftId(null)}>✕</button>
                                  </div>
                                ) : (
                                  <span className="cursor-pointer hover:text-blue-600 transition-colors text-slate-600" onClick={() => startEditShift(evening)} title="לחץ לשינוי שעות ערב">
                                    {extractTime(evening.startAt)} – {extractTime(evening.endAt)}
                                  </span>
                                )
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>

                            {/* Status */}
                            <td className="py-3 px-4">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusBadge.color}`}>
                                {statusBadge.label}
                              </span>
                            </td>

                            {/* Actions */}
                            <td className="py-3 px-4">
                              <div className="flex flex-wrap gap-1.5">
                                {dayGroup.shifts.map(s => (
                                  <button
                                    key={s.id}
                                    className="btn-secondary text-xs px-2 py-1"
                                    onClick={() => onShiftSelected?.(s.id)}
                                  >
                                    בחר {s.shiftType === "MORNING" ? "בוקר" : s.shiftType === "EVENING" ? "ערב" : ""}
                                  </button>
                                ))}

                                {hasPendingApproval && dayGroup.shifts.filter(s => s.status === "PENDING_APPROVAL").map(s => (
                                  <button
                                    key={`approve-${s.id}`}
                                    className="text-xs px-2 py-1 bg-amber-500 text-white rounded hover:bg-amber-600 font-medium"
                                    onClick={() => approveShift(s.id, s.title)}
                                    disabled={approvingShiftId === s.id}
                                  >
                                    {approvingShiftId === s.id ? "מאשר..." : `אשר ${s.shiftType === "MORNING" ? "בוקר" : "ערב"}`}
                                  </button>
                                ))}

                                <button
                                  className="text-xs px-2 py-1 text-red-600 hover:bg-red-50 rounded"
                                  onClick={() => {
                                    if (!confirm(`למחוק את כל משמרות יום ${dayName}?`)) return;
                                    for (const s of dayGroup.shifts) {
                                      deleteShiftFromServer(s.id, s.title);
                                    }
                                  }}
                                >
                                  מחק
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}

          {/* Non-weekly individual shifts */}
          {(() => {
            const nonWeekly = sorted.filter(s => !s.weeklyScheduleId);
            if (nonWeekly.length === 0) return null;
            return (
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                  <div className="flex items-center gap-3">
                    <h2 className="font-semibold text-lg">משמרות בודדות</h2>
                    <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-full text-sm">{nonWeekly.length}</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">משמרת</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">התחלה</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">סיום</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">סטטוס</th>
                        <th className="text-right py-3 px-4 font-semibold text-slate-700">פעולות</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nonWeekly.map((s) => {
                        const sBadge = getStatusBadge(s.status);
                        const isEd = editingShiftId === s.id;
                        return (
                          <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-4 font-medium">
                              {isEd ? (
                                <input className="input text-sm py-1 px-2" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveShiftEdit(s); if (e.key === "Escape") setEditingShiftId(null); }} autoFocus />
                              ) : (
                                <span className="cursor-pointer hover:text-blue-600" onClick={() => startEditShift(s)}>{s.title}</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {isEd ? <input type="time" className="input text-xs py-1 px-2" value={editStartTime} onChange={(e) => setEditStartTime(e.target.value)} /> : <span className="cursor-pointer hover:text-blue-600" onClick={() => startEditShift(s)}>{formatDate(s.startAt)}</span>}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {isEd ? (
                                <div className="flex items-center gap-1">
                                  <input type="time" className="input text-xs py-1 px-2" value={editEndTime} onChange={(e) => setEditEndTime(e.target.value)} />
                                  <button className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded" onClick={() => saveShiftEdit(s)} disabled={editSaving}>{editSaving ? "..." : "✓"}</button>
                                  <button className="text-xs px-1.5 py-1 bg-slate-100 text-slate-600 rounded" onClick={() => setEditingShiftId(null)}>✕</button>
                                </div>
                              ) : <span className="cursor-pointer hover:text-blue-600" onClick={() => startEditShift(s)}>{formatDate(s.endAt)}</span>}
                            </td>
                            <td className="py-3 px-4"><span className={`px-2 py-1 rounded-full text-xs font-medium ${sBadge.color}`}>{sBadge.label}</span></td>
                            <td className="py-3 px-4">
                              <div className="flex gap-2">
                                <button className="btn-secondary text-xs px-3 py-1.5" onClick={() => onShiftSelected?.(s.id)}>בחר</button>
                                <button className="text-xs px-3 py-1.5 bg-red-100 text-red-700 rounded hover:bg-red-200" onClick={() => deleteShiftFromServer(s.id, s.title)}>מחק</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </section>
  );
}
