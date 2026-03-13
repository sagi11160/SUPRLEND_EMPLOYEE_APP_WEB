"use client";

import { useMemo, useState } from "react";
import type { Assignment, BreakEvent, BreakSlot, Facility, Operator, Shift } from "@/types/domain";
import { callManualMoveAssignment } from "@/services/callables";
import { toggleAchmash, startBreak, endBreak, updateShift } from "@/services/firestore-client-ops";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { API_BASE } from "@/lib/api-config";

interface SchedulingBoardPanelProps {
  selectedShift: Shift | null;
  operators: Operator[];
  facilities: Facility[];
  assignments: Assignment[];
  canEdit?: boolean;
}

interface MoveHistoryItem {
  operatorId: string;
  fromFacilityId: string | null;
  toFacilityId: string | null;
  reason: string | null;
  happenedAt: string;
}

/* ─── Capacity Helpers ─── */
function capacityPercent(count: number, cap: number): number {
  if (cap <= 0) return 0;
  return Math.min(Math.round((count / cap) * 100), 100);
}

function capacityColor(pct: number): { bar: string; bg: string; text: string; ring: string } {
  if (pct >= 100) return { bar: "bg-red-500", bg: "bg-red-50", text: "text-red-700", ring: "ring-red-200" };
  if (pct >= 75) return { bar: "bg-amber-500", bg: "bg-amber-50", text: "text-amber-700", ring: "ring-amber-200" };
  return { bar: "bg-emerald-500", bg: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-200" };
}

/* ─── Cert Badge Config ─── */
function certConfig(level: 0 | 1 | 2) {
  if (level === 2) return { label: "מוסמך בכיר", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200", dot: "bg-indigo-500" };
  if (level === 1) return { label: "מוסמך", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", dot: "bg-emerald-500" };
  return null;
}

function avatarGradient(certLevel: 0 | 1 | 2): string {
  if (certLevel === 2) return "from-indigo-500 to-violet-600";
  if (certLevel === 1) return "from-emerald-500 to-teal-600";
  return "from-slate-400 to-slate-500";
}

/* ═══════════════════════════════════════════════════════
   Main Component
   ═══════════════════════════════════════════════════════ */
export function SchedulingBoardPanel({
  selectedShift,
  operators,
  facilities,
  assignments,
  canEdit = true,
}: SchedulingBoardPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const [busyOperatorId, setBusyOperatorId] = useState<string | null>(null);
  const [history, setHistory] = useState<MoveHistoryItem[]>([]);
  const [redoHistory, setRedoHistory] = useState<MoveHistoryItem[]>([]);
  const [dragOverFacilityId, setDragOverFacilityId] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [approveSuccess, setApproveSuccess] = useState(false);
  const [togglingAchmash, setTogglingAchmash] = useState<string | null>(null);
  const [togglingBreak, setTogglingBreak] = useState<string | null>(null);
  const [editingBreakSlots, setEditingBreakSlots] = useState(false);
  const [breakSlots, setBreakSlots] = useState<BreakSlot[]>(() => selectedShift?.breakSlots ?? []);
  const [newSlot, setNewSlot] = useState({ startTime: "10:00", endTime: "10:30", maxPeople: 2 });
  const [savingSlots, setSavingSlots] = useState(false);

  /* ─── Break Events (realtime) ─── */
  const breakEventsState = useRealtimeCollection<BreakEvent>("breakEvents", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShift?.id ?? "",
    skip: !selectedShift,
  });

  const operatorById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const openFacilities = useMemo(() => facilities.filter((f) => f.active), [facilities]);

  const grouped = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const f of openFacilities) map.set(f.id, []);
    for (const a of assignments) {
      if (!a.facilityId) continue;
      if (!map.has(a.facilityId)) continue;
      map.get(a.facilityId)!.push(a);
    }
    return map;
  }, [openFacilities, assignments]);

  const assignmentByOperatorId = useMemo(
    () => new Map(assignments.map((a) => [a.operatorId, a])),
    [assignments]
  );

  /* ─── Achmash assignments ─── */
  const achmashAssignments = useMemo(
    () => assignments.filter((a) => a.isAchmash && a.status === "ASSIGNED"),
    [assignments]
  );

  /* ─── Active breaks ─── */
  const activeBreaks = useMemo(
    () => breakEventsState.rows.filter((b) => !b.endedAt),
    [breakEventsState.rows]
  );
  const activeBreakByOperatorId = useMemo(
    () => new Map(activeBreaks.map((b) => [b.operatorId, b])),
    [activeBreaks]
  );
  const maxOnBreak = selectedShift?.maxOnBreak ?? 2;

  /* ─── Empty State ─── */
  if (!selectedShift) {
    return (
      <section className="empty-state py-20">
        <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-brand-100 to-brand-200 flex items-center justify-center mb-5">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-brand-500">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
            <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
          </svg>
        </div>
        <h3 className="empty-state-title text-lg">לוח השיבוץ ממתין למשמרת</h3>
        <p className="empty-state-description mt-2 max-w-xs">
          בחר משמרת מהסרגל העליון כדי לצפות בשיבוצים ולגרור עובדים בין מתקנים
        </p>
      </section>
    );
  }

  const shiftId = selectedShift.id;
  const isPendingApproval = selectedShift.status === "PENDING_APPROVAL";
  const isApproved = selectedShift.status === "PUBLISHED" && selectedShift.approvedAt;

  /* ─── Move Logic ─── */
  async function move(
    operatorId: string,
    toFacilityId: string | null,
    mode: "USER" | "UNDO" | "REDO" = "USER",
    predefinedReason?: string | null
  ): Promise<boolean> {
    if (!canEdit) return false;

    // ── Capacity check: block if target facility is at or over capacity ──
    if (toFacilityId && toFacilityId !== "__standby__") {
      const targetFacility = openFacilities.find(f => f.id === toFacilityId);
      if (targetFacility) {
        const currentItems = grouped.get(toFacilityId) ?? [];
        // Don't count the operator if they're already in this facility (internal reorder)
        const current = assignmentByOperatorId.get(operatorId);
        const alreadyInTarget = current?.facilityId === toFacilityId;
        if (!alreadyInTarget && currentItems.length >= targetFacility.defaultCapacity) {
          setError(`המתקן "${targetFacility.name}" מלא (${currentItems.length}/${targetFacility.defaultCapacity}). לא ניתן להוסיף עובד נוסף.`);
          return false;
        }
      }
    }

    try {
      setError(null);
      setBusyOperatorId(operatorId);
      const current = assignmentByOperatorId.get(operatorId);
      const fromFacilityId = current?.facilityId ?? null;
      const reason = predefinedReason
        ? predefinedReason
        : toFacilityId === null
          ? "Manual move to standby"
          : prompt("סיבת שינוי ידני (חובה בחריגה):", "שינוי ידני") ?? "שינוי ידני";
      await callManualMoveAssignment({ shiftId, operatorId, toFacilityId, reason });
      if (mode === "USER") {
        setHistory((prev) => [
          ...prev,
          { operatorId, fromFacilityId, toFacilityId, reason, happenedAt: new Date().toISOString() },
        ]);
        setRedoHistory([]);
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusyOperatorId(null);
    }
  }

  async function undoLastMove() {
    if (!canEdit || history.length === 0) return;
    const item = history[history.length - 1];
    const ok = await move(item.operatorId, item.fromFacilityId, "UNDO", `UNDO: ${item.reason ?? "manual move"}`);
    if (!ok) return;
    setHistory((prev) => prev.slice(0, -1));
    setRedoHistory((prev) => [...prev, item]);
  }

  async function redoLastMove() {
    if (!canEdit || redoHistory.length === 0) return;
    const item = redoHistory[redoHistory.length - 1];
    const ok = await move(item.operatorId, item.toFacilityId, "REDO", `REDO: ${item.reason ?? "manual move"}`);
    if (!ok) return;
    setRedoHistory((prev) => prev.slice(0, -1));
    setHistory((prev) => [...prev, item]);
  }

  /* ─── Approve Shift ─── */
  async function handleApproveShift() {
    if (!confirm("לאשר את המשמרת ולשלוח הודעות שיבוץ לכל העובדים?")) return;
    setApproving(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/${shiftId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvedBy: "admin" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `Server error ${res.status}`);
      }
      setApproveSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApproving(false);
    }
  }

  /* ─── Toggle Achma'sh ─── */
  async function handleToggleAchmash(assignmentId: string, currentValue: boolean) {
    setTogglingAchmash(assignmentId);
    try {
      await toggleAchmash(assignmentId, !currentValue);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTogglingAchmash(null);
    }
  }

  /* ─── Break Toggle ─── */
  async function handleToggleBreak(operatorId: string, assignmentId: string) {
    setTogglingBreak(operatorId);
    setError(null);
    try {
      const existing = activeBreakByOperatorId.get(operatorId);
      if (existing) {
        await endBreak(existing.id);
      } else {
        await startBreak(shiftId, operatorId, assignmentId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTogglingBreak(null);
    }
  }

  /* ─── Break Slots ─── */
  async function handleSaveBreakSlots(slots: typeof breakSlots) {
    setSavingSlots(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/shifts/${shiftId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ breakSlots: slots }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "שגיאה" }));
        throw new Error(data.error || `שגיאת שרת ${res.status}`);
      }
      setBreakSlots(slots);
      setEditingBreakSlots(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSlots(false);
    }
  }

  function addBreakSlot() {
    if (!newSlot.startTime || !newSlot.endTime || newSlot.maxPeople < 1) return;
    const updated = [...breakSlots, { id: crypto.randomUUID(), ...newSlot }];
    setBreakSlots(updated);
    handleSaveBreakSlots(updated);
  }

  function removeBreakSlot(id: string) {
    const updated = breakSlots.filter(s => s.id !== id);
    setBreakSlots(updated);
    handleSaveBreakSlots(updated);
  }

  return (
    <section className="space-y-5 fade-in">
      {/* ─── Approval Banner ─── */}
      {isPendingApproval && !approveSuccess && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-amber-600">
                <path d="M12 9v4M12 17h.01" />
                <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
            <div>
              <h3 className="font-bold text-amber-800">משמרת ממתינה לאישור מנהל</h3>
              <p className="text-sm text-amber-600">עבור על השיבוצים, בצע שינויים לפי הצורך, ולחץ &quot;אשר&quot; לשליחת הודעות</p>
            </div>
          </div>
          <button
            className="px-6 py-2.5 bg-green-600 text-white rounded-xl font-bold hover:bg-green-700 transition-colors shadow-sm disabled:opacity-50"
            onClick={handleApproveShift}
            disabled={approving}
          >
            {approving ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                מאשר...
              </span>
            ) : (
              "אשר ושלח הודעות"
            )}
          </button>
        </div>
      )}

      {/* ─── Approved Banner ─── */}
      {(approveSuccess || isApproved) && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="text-green-600">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          <div>
            <h3 className="font-bold text-green-800">המשמרת אושרה</h3>
            <p className="text-sm text-green-600">הודעות שיבוץ נשלחו לעובדים</p>
          </div>
        </div>
      )}

      {/* ─── Error Banner ─── */}
      {error && (
        <div className="alert alert-error flex items-center gap-3 scale-in">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="flex-shrink-0">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4M12 16h.01" />
          </svg>
          <span className="text-sm font-medium">{error}</span>
          <button onClick={() => setError(null)} className="mr-auto p-1 rounded-lg hover:bg-red-100 transition-colors">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* ─── Undo / Redo Toolbar ─── */}
      {canEdit && (history.length > 0 || redoHistory.length > 0) && (
        <div className="flex items-center gap-2 px-1">
          <button
            className="btn-secondary flex items-center gap-2 text-sm"
            disabled={history.length === 0 || busyOperatorId !== null}
            onClick={undoLastMove}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
            </svg>
            ביטול
          </button>
          <button
            className="btn-secondary flex items-center gap-2 text-sm"
            disabled={redoHistory.length === 0 || busyOperatorId !== null}
            onClick={redoLastMove}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 11-2.12-9.36L23 10" />
            </svg>
            חזרה
          </button>
          <span className="text-xs text-gray-400 mr-2">
            {history.length} פעולות
          </span>
        </div>
      )}

      {/* ─── Board Grid: Facilities + Achmash + Breaks ─── */}
      <div className="grid gap-4 lg:grid-cols-3 xl:grid-cols-4 md:grid-cols-2 grid-cols-1">
        {openFacilities.map((facility, idx) => {
          const items = grouped.get(facility.id) ?? [];
          const pct = capacityPercent(items.length, facility.defaultCapacity);
          const colors = capacityColor(pct);
          const isDragOver = dragOverFacilityId === facility.id;
          const certCount = items.filter((a) => {
            const op = operatorById.get(a.operatorId);
            return op && op.certLevel >= 1;
          }).length;

          return (
            <div
              key={facility.id}
              className={`
                rounded-2xl border bg-white transition-all duration-200
                ${isDragOver ? `ring-2 ${colors.ring} border-brand-300 shadow-soft-lg` : "border-gray-100 shadow-soft-sm hover:shadow-soft-md"}
              `}
              style={{ animationDelay: `${idx * 60}ms` }}
              onDragOver={(e) => {
                if (canEdit) {
                  e.preventDefault();
                  setDragOverFacilityId(facility.id);
                }
              }}
              onDragLeave={() => setDragOverFacilityId(null)}
              onDrop={async (e) => {
                if (!canEdit) return;
                e.preventDefault();
                setDragOverFacilityId(null);
                const operatorId = e.dataTransfer.getData("operatorId");
                if (operatorId) await move(operatorId, facility.id);
              }}
            >
              {/* Facility Header */}
              <div className="px-4 pt-4 pb-3 border-b border-gray-50">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className={`w-9 h-9 rounded-xl ${colors.bg} flex items-center justify-center`}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={colors.text}>
                        <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" />
                        <path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-gray-900 leading-tight">{facility.name}</h3>
                      <span className="text-[11px] text-gray-400">
                        {certCount > 0 && `${certCount} מוסמכים`}
                      </span>
                    </div>
                  </div>
                  <div className={`
                    flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold
                    ${colors.bg} ${colors.text}
                  `}>
                    {items.length}/{facility.defaultCapacity}
                  </div>
                </div>

                {/* Capacity Bar */}
                <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${colors.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Operator List */}
              <div className="p-3 space-y-2 min-h-[100px]">
                {items.map((a) => {
                  const op = operatorById.get(a.operatorId);
                  if (!op) return null;
                  return (
                    <OperatorCard
                      key={a.id}
                      operator={op}
                      assignment={a}
                      loading={busyOperatorId === op.id}
                      draggable={canEdit}
                      onMoveToStandby={() => move(op.id, null)}
                      onToggleAchmash={() => handleToggleAchmash(a.id, a.isAchmash ?? false)}
                      togglingAchmash={togglingAchmash === a.id}
                      canEdit={canEdit}
                    />
                  );
                })}

                {items.length === 0 && (
                  <div className={`
                    flex flex-col items-center justify-center py-6 rounded-xl border-2 border-dashed
                    ${isDragOver ? "border-brand-300 bg-brand-50/50" : "border-gray-100 bg-gray-50/30"}
                    transition-colors duration-200
                  `}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={isDragOver ? "text-brand-400" : "text-gray-300"}>
                      <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4-4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <line x1="19" y1="8" x2="19" y2="14" />
                      <line x1="22" y1="11" x2="16" y2="11" />
                    </svg>
                    <span className={`text-xs mt-2 ${isDragOver ? "text-brand-500 font-medium" : "text-gray-400"}`}>
                      {isDragOver ? "שחרר כאן" : "אין שיבוצים"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ─── Standby Operators Section ─── */}
      {(() => {
        const standbyOps = assignments.filter(a => a.status === "STANDBY");
        if (standbyOps.length === 0) return null;
        return (
          <div
            className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-gray-50 shadow-soft-sm"
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragOverFacilityId("__standby__"); } }}
            onDragLeave={() => setDragOverFacilityId(null)}
            onDrop={async (e) => {
              if (!canEdit) return;
              e.preventDefault();
              setDragOverFacilityId(null);
              const operatorId = e.dataTransfer.getData("operatorId");
              if (operatorId) await move(operatorId, null);
            }}
          >
            <div className="px-4 pt-4 pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-slate-500">
                      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4-4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 00-3-3.87" />
                      <path d="M16 3.13a4 4 0 010 7.75" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-slate-800 leading-tight">עובדים בגיבוי</h3>
                    <span className="text-[11px] text-slate-400">גרור למתקן כדי לשבץ</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
                  {standbyOps.length}
                </div>
              </div>
            </div>
            <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 min-h-[60px]">
              {standbyOps.map((a) => {
                const op = operatorById.get(a.operatorId);
                if (!op) return null;
                return (
                  <OperatorCard
                    key={a.id}
                    operator={op}
                    assignment={a}
                    loading={busyOperatorId === op.id}
                    draggable={canEdit}
                    canEdit={canEdit}
                  />
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ─── Achmash + Supplies + Breaks Row ─── */}
      <div className="grid gap-4 md:grid-cols-3 grid-cols-1">
        {/* ─── Achmash (Shift Supervisors) Card ─── */}
        <div className="rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 shadow-soft-sm">
          <div className="px-4 pt-4 pb-3 border-b border-orange-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-100 flex items-center justify-center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-orange-600">
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                  </svg>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-orange-900 leading-tight">אחמ&quot;שים</h3>
                  <span className="text-[11px] text-orange-500">אחראי משמרת</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-700">
                {achmashAssignments.length}
              </div>
            </div>
          </div>
          <div className="p-3 space-y-2 min-h-[60px]">
            {achmashAssignments.map((a) => {
              const op = operatorById.get(a.operatorId);
              if (!op) return null;
              const fac = facilities.find((f) => f.id === a.facilityId);
              return (
                <div key={a.id} className="flex items-center gap-2.5 rounded-xl border border-orange-200 bg-white/70 p-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center text-white text-[11px] font-bold shadow-sm">
                    {op.fullName.split(" ").map((w) => w[0]).slice(0, 2).join("")}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-sm text-gray-900 truncate block">{op.fullName}</span>
                    {fac && <span className="text-[10px] text-orange-600">{fac.name}</span>}
                  </div>
                </div>
              );
            })}
            {achmashAssignments.length === 0 && (
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <span className="text-xs text-orange-400">לא הוגדרו אחמ&quot;שים למשמרת</span>
              </div>
            )}
          </div>
        </div>

        {/* ─── Breaks Card ─── */}
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-cyan-50 shadow-soft-sm">
          <div className="px-4 pt-4 pb-3 border-b border-sky-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-100 flex items-center justify-center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-sky-600">
                    <path d="M17 8h1a4 4 0 110 8h-1" />
                    <path d="M3 8h14v9a4 4 0 01-4 4H7a4 4 0 01-4-4V8z" />
                    <line x1="6" y1="2" x2="6" y2="4" />
                    <line x1="10" y1="2" x2="10" y2="4" />
                    <line x1="14" y1="2" x2="14" y2="4" />
                  </svg>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-sky-900 leading-tight">הפסקות</h3>
                  <span className="text-[11px] text-sky-500">
                    {breakSlots.length > 0 ? `${breakSlots.length} חלונות זמן` : `מקסימום ${maxOnBreak} בו-זמנית`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    className="text-[10px] font-medium px-2 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-700 transition-colors"
                    onClick={() => setEditingBreakSlots(v => !v)}
                  >
                    {editingBreakSlots ? "סגור" : "הגדר"}
                  </button>
                )}
                <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                  activeBreaks.length >= maxOnBreak ? "bg-red-100 text-red-700" : "bg-sky-100 text-sky-700"
                }`}>
                  {activeBreaks.length}/{maxOnBreak}
                </div>
              </div>
            </div>
          </div>
          <div className="p-3 space-y-2 min-h-[60px]">
            {/* ─── Break Slot Editor ─── */}
            {editingBreakSlots && canEdit && (
              <div className="rounded-xl border border-sky-200 bg-white/80 p-3 space-y-2.5 mb-2">
                <div className="flex items-center gap-2 mb-2 pb-2 border-b border-sky-100">
                  <span className="text-xs font-bold text-sky-800">מקס׳ בהפסקה בו-זמנית (ללא חלון):</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={maxOnBreak}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      if (val > 0 && selectedShift) {
                        updateShift(selectedShift.id, { maxOnBreak: val });
                      }
                    }}
                    className="text-xs border border-sky-200 rounded-lg px-1.5 py-1 w-16 bg-white outline-none focus:border-sky-400"
                  />
                </div>
                <p className="text-xs font-bold text-sky-800">חלונות זמן להפסקה</p>
                {breakSlots.map(slot => (
                  <div key={slot.id} className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-sky-700 flex-1">{slot.startTime}–{slot.endTime}</span>
                    <span className="text-sky-500">מקס׳ {slot.maxPeople}</span>
                    <button
                      className="text-red-400 hover:text-red-600 transition-colors disabled:opacity-50"
                      onClick={() => removeBreakSlot(slot.id)}
                      disabled={savingSlots}
                      title="מחק חלון"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                        <path d="M18 6L6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
                {breakSlots.length === 0 && (
                  <p className="text-[10px] text-sky-400">לא הוגדרו חלונות — נוצר כל הזמן</p>
                )}
                <div className="flex items-center gap-1.5 pt-1 border-t border-sky-100">
                  <input
                    type="time"
                    value={newSlot.startTime}
                    onChange={e => setNewSlot(s => ({ ...s, startTime: e.target.value }))}
                    className="text-xs border border-sky-200 rounded-lg px-1.5 py-1 w-20 bg-white"
                  />
                  <span className="text-[10px] text-sky-400">עד</span>
                  <input
                    type="time"
                    value={newSlot.endTime}
                    onChange={e => setNewSlot(s => ({ ...s, endTime: e.target.value }))}
                    className="text-xs border border-sky-200 rounded-lg px-1.5 py-1 w-20 bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newSlot.maxPeople}
                    onChange={e => setNewSlot(s => ({ ...s, maxPeople: parseInt(e.target.value) || 1 }))}
                    className="text-xs border border-sky-200 rounded-lg px-1.5 py-1 w-12 bg-white"
                    placeholder="מקס׳"
                  />
                  <button
                    className="text-[10px] font-bold px-2 py-1 rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors disabled:opacity-50"
                    onClick={addBreakSlot}
                    disabled={savingSlots}
                  >
                    {savingSlots ? "..." : "+ הוסף"}
                  </button>
                </div>
              </div>
            )}

            {activeBreaks.map((b) => {
              const op = operatorById.get(b.operatorId);
              if (!op) return null;
              const startTime = new Date(b.startedAt).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
              return (
                <div key={b.id} className="flex items-center gap-2.5 rounded-xl border border-sky-200 bg-white/70 p-2.5">
                  <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${avatarGradient(op.certLevel)} flex items-center justify-center text-white text-[11px] font-bold shadow-sm`}>
                    {op.fullName.split(" ").map((w) => w[0]).slice(0, 2).join("")}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-sm text-gray-900 truncate block">{op.fullName}</span>
                    <span className="text-[10px] text-sky-600">מאז {startTime}</span>
                  </div>
                  {canEdit && (
                    <button
                      className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-700 transition-colors disabled:opacity-50"
                      onClick={() => handleToggleBreak(b.operatorId, b.assignmentId)}
                      disabled={togglingBreak === b.operatorId}
                    >
                      {togglingBreak === b.operatorId ? "..." : "סיים הפסקה"}
                    </button>
                  )}
                </div>
              );
            })}
            {activeBreaks.length === 0 && (
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <span className="text-xs text-sky-400">אין עובדים בהפסקה כרגע</span>
              </div>
            )}

            {/* Quick-start break for assigned operators */}
            {canEdit && activeBreaks.length < maxOnBreak && assignments.filter((a) => a.status === "ASSIGNED").length > 0 && (
              <div className="pt-2 border-t border-sky-100">
                <p className="text-[11px] text-sky-500 mb-2 font-medium">שלח להפסקה:</p>
                <div className="flex flex-wrap gap-1.5">
                  {assignments
                    .filter((a) => a.status === "ASSIGNED" && !activeBreakByOperatorId.has(a.operatorId))
                    .slice(0, 8)
                    .map((a) => {
                      const op = operatorById.get(a.operatorId);
                      if (!op) return null;
                      return (
                        <button
                          key={a.id}
                          className="text-[10px] font-medium px-2 py-1 rounded-lg border border-sky-200 bg-white hover:bg-sky-50 text-sky-700 transition-colors disabled:opacity-50"
                          onClick={() => handleToggleBreak(a.operatorId, a.id)}
                          disabled={togglingBreak === a.operatorId}
                        >
                          {togglingBreak === a.operatorId ? "..." : op.fullName}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ─── Bottom Approval Button ─── */}
      {isPendingApproval && !approveSuccess && (
        <div className="flex justify-center pt-4">
          <button
            className="px-10 py-3 bg-green-600 text-white rounded-xl font-bold text-lg hover:bg-green-700 transition-colors shadow-lg disabled:opacity-50"
            onClick={handleApproveShift}
            disabled={approving}
          >
            {approving ? (
              <span className="flex items-center gap-2">
                <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                מאשר...
              </span>
            ) : (
              "אישור"
            )}
          </button>
        </div>
      )}

    </section>
  );
}

/* ═══════════════════════════════════════════════════════
   Operator Card
   ═══════════════════════════════════════════════════════ */
function OperatorCard({
  operator,
  assignment,
  loading,
  draggable,
  onMoveToStandby,
  onToggleAchmash,
  togglingAchmash = false,
  canEdit = true,
  muted = false,
}: {
  operator: Operator;
  assignment?: Assignment;
  loading: boolean;
  draggable: boolean;
  onMoveToStandby?: () => void;
  onToggleAchmash?: () => void;
  togglingAchmash?: boolean;
  canEdit?: boolean;
  muted?: boolean;
}) {
  const cert = certConfig(operator.certLevel);
  const grad = avatarGradient(operator.certLevel);
  const initials = operator.fullName
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  const isAchmash = assignment?.isAchmash ?? false;

  return (
    <div
      className={`
        group rounded-xl border p-2.5 transition-all duration-150
        ${isAchmash
          ? "border-orange-200 bg-orange-50/40 ring-1 ring-orange-200"
          : muted
            ? "border-amber-100 bg-amber-50/30 opacity-75 hover:opacity-100"
            : "border-gray-100 bg-white hover:border-gray-200 hover:shadow-soft-sm"
        }
        ${draggable ? "cursor-grab active:cursor-grabbing" : ""}
        ${loading ? "animate-pulse-soft" : ""}
      `}
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable) return;
        e.dataTransfer.setData("operatorId", operator.id);
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      <div className="flex items-center gap-2.5">
        {/* Avatar */}
        <div className={`
          w-8 h-8 rounded-lg bg-gradient-to-br ${grad}
          flex items-center justify-center flex-shrink-0
          text-white text-[11px] font-bold shadow-sm
        `}>
          {initials}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-sm text-gray-900 truncate">{operator.fullName}</span>
            {isAchmash && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-orange-100 text-orange-700 border border-orange-200">
                אחמ&quot;ש
              </span>
            )}
            {loading && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-brand-500 animate-spin flex-shrink-0">
                <path d="M21 12a9 9 0 11-6.219-8.56" />
              </svg>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            {cert && (
              <span className={`
                inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md
                ${cert.bg} ${cert.text} border ${cert.border}
              `}>
                <span className={`w-1.5 h-1.5 rounded-full ${cert.dot}`} />
                {cert.label}
              </span>
            )}
            <span className="text-[10px] text-gray-400">
              {operator.reliabilityScore}%
            </span>
          </div>
        </div>

        {/* Drag Handle */}
        {draggable && (
          <div className="opacity-0 group-hover:opacity-40 transition-opacity flex-shrink-0">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-gray-500">
              <circle cx="8" cy="4" r="2" />
              <circle cx="16" cy="4" r="2" />
              <circle cx="8" cy="12" r="2" />
              <circle cx="16" cy="12" r="2" />
              <circle cx="8" cy="20" r="2" />
              <circle cx="16" cy="20" r="2" />
            </svg>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      {canEdit && !loading && (
        <div className="flex items-center gap-1.5 mt-2 opacity-0 group-hover:opacity-100 transition-all duration-150">
          {/* Achma'sh Toggle */}
          {onToggleAchmash && (
            <button
              className={`
                flex-1 flex items-center justify-center gap-1
                text-[11px] font-medium py-1.5 rounded-lg border transition-colors
                ${isAchmash
                  ? "text-orange-700 border-orange-200 bg-orange-50 hover:bg-orange-100"
                  : "text-gray-400 border-transparent hover:border-orange-200 hover:bg-orange-50 hover:text-orange-600"
                }
              `}
              onClick={onToggleAchmash}
              disabled={togglingAchmash}
            >
              {togglingAchmash ? "..." : isAchmash ? "הסר אחמ\"ש" : "הגדר אחמ\"ש"}
            </button>
          )}

          {/* Move to Standby */}
          {onMoveToStandby && (
            <button
              className="
                flex-1 flex items-center justify-center gap-1
                text-[11px] font-medium text-gray-400 hover:text-amber-600
                py-1.5 rounded-lg border border-transparent
                hover:border-amber-200 hover:bg-amber-50
                transition-all duration-150
              "
              onClick={onMoveToStandby}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 12h14M12 5l7 7-7 7" />
              </svg>
              גיבוי
            </button>
          )}
        </div>
      )}
    </div>
  );
}
