"use client";

import { useMemo, useState } from "react";
import type { Assignment, Operator, Shift } from "@/types/domain";
import { callMarkAttendance } from "@/services/callables";
import { startBreak, endBreak } from "@/services/firestore-client-ops";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";

type OperatorShiftRow = {
  id: string;
  shiftId: string;
  operatorId: string;
  state: string;
  updatedAt: string;
};

type BreakEventRow = {
  id: string;
  shiftId: string;
  operatorId: string;
  assignmentId: string;
  startedAt: string;
  endedAt: string | null;
};

type AttendanceStatus = "ARRIVED" | "LATE" | "NO_SHOW";

export function AttendancePanel({
  selectedShiftId,
  selectedShift,
  assignments,
  operators
}: {
  selectedShiftId: string | null;
  selectedShift?: Shift | null;
  assignments: Assignment[];
  operators: Operator[];
}) {
  const operatorShifts = useRealtimeCollection<OperatorShiftRow>("operatorShifts", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "updatedAt",
    orderDirection: "desc"
  });

  const breakEvents = useRealtimeCollection<BreakEventRow>("breakEvents", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
  });

  const [workingOperatorId, setWorkingOperatorId] = useState<string | null>(null);
  const [breakBusy, setBreakBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const operatorById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const operatorShiftByOperatorId = useMemo(
    () => new Map(operatorShifts.rows.map((x) => [x.operatorId, x])),
    [operatorShifts.rows]
  );
  const assigned = useMemo(
    () => assignments.filter((a) => a.status === "ASSIGNED"),
    [assignments]
  );

  // Break tracking
  const activeBreaks = useMemo(
    () => breakEvents.rows.filter((b) => !b.endedAt),
    [breakEvents.rows]
  );
  const activeBreakByOperatorId = useMemo(
    () => new Map(activeBreaks.map((b) => [b.operatorId, b])),
    [activeBreaks]
  );
  const maxOnBreak = selectedShift?.maxOnBreak ?? 2;
  const breaksFull = activeBreaks.length >= maxOnBreak;

  async function mark(operatorId: string, status: AttendanceStatus) {
    if (!selectedShiftId) return;
    setWorkingOperatorId(operatorId);
    setError(null);
    try {
      await callMarkAttendance(selectedShiftId, operatorId, status);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setWorkingOperatorId(null);
    }
  }

  async function handleStartBreak(operatorId: string, assignmentId: string) {
    if (!selectedShiftId) return;
    setBreakBusy(operatorId);
    setError(null);
    try {
      await startBreak(selectedShiftId, operatorId, assignmentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBreakBusy(null);
    }
  }

  async function handleEndBreak(breakEventId: string, operatorId: string) {
    setBreakBusy(operatorId);
    setError(null);
    try {
      await endBreak(breakEventId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBreakBusy(null);
    }
  }

  if (!selectedShiftId) {
    return <section className="card">בחר משמרת כדי לנהל נוכחות.</section>;
  }

  return (
    <section className="space-y-4">
      <div className="card">
        <h2 className="font-semibold text-lg">נוכחות למשמרת</h2>
        <p className="text-sm text-slate-600">
          סימון ידני של הגעה/איחור/אי-הגעה לכל עובד משובץ.
        </p>
        {error && <p className="text-red-700 text-sm mt-2">{error}</p>}
      </div>

      {/* Break Counter */}
      <div className={`card flex items-center justify-between ${breaksFull ? "border-red-200 bg-red-50" : "border-blue-200 bg-blue-50"}`}>
        <div className="flex items-center gap-3">
          <span className="text-2xl">{breaksFull ? "🚫" : "☕"}</span>
          <div>
            <h3 className="font-semibold text-sm">הפסקות</h3>
            <p className="text-xs text-slate-600">
              {breaksFull ? "הפסקות מלאות!" : "ניהול הפסקות עובדים"}
            </p>
          </div>
        </div>
        <div className={`flex items-center gap-2 px-4 py-2 rounded-xl text-lg font-bold ${
          breaksFull ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"
        }`}>
          <span>{activeBreaks.length}</span>
          <span className="text-sm font-normal">/</span>
          <span>{maxOnBreak}</span>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-right py-2">עובד</th>
              <th className="text-right py-2">מתקן</th>
              <th className="text-right py-2">מצב נוכחי</th>
              <th className="text-right py-2">הפסקה</th>
              <th className="text-right py-2">פעולות</th>
            </tr>
          </thead>
          <tbody>
            {assigned.map((assignment) => {
              const operator = operatorById.get(assignment.operatorId);
              const os = operatorShiftByOperatorId.get(assignment.operatorId);
              const busy = workingOperatorId === assignment.operatorId;
              const isBreakBusy = breakBusy === assignment.operatorId;
              const activeBreak = activeBreakByOperatorId.get(assignment.operatorId);
              const isOnBreak = !!activeBreak;
              const isArrived = os?.state === "ARRIVED" || os?.state === "LATE";

              return (
                <tr key={assignment.id} className={`border-b border-slate-100 ${isOnBreak ? "bg-amber-50" : ""}`}>
                  <td className="py-2">
                    <div className="flex items-center gap-2">
                      <span>{operator?.fullName ?? assignment.operatorId}</span>
                      {isOnBreak && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 border border-amber-200">
                          בהפסקה
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2">{assignment.facilityId ?? "גיבוי"}</td>
                  <td className="py-2">{os?.state ?? "-"}</td>
                  <td className="py-2">
                    {isOnBreak ? (
                      <button
                        className="text-xs px-3 py-1.5 bg-green-100 text-green-700 rounded hover:bg-green-200 transition-colors font-medium"
                        disabled={isBreakBusy}
                        onClick={() => handleEndBreak(activeBreak.id, assignment.operatorId)}
                      >
                        {isBreakBusy ? "..." : "חזר מהפסקה"}
                      </button>
                    ) : isArrived ? (
                      <button
                        className={`text-xs px-3 py-1.5 rounded font-medium transition-colors ${
                          breaksFull
                            ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                            : "bg-amber-100 text-amber-700 hover:bg-amber-200"
                        }`}
                        disabled={breaksFull || isBreakBusy}
                        onClick={() => handleStartBreak(assignment.operatorId, assignment.id)}
                        title={breaksFull ? `מקסימום ${maxOnBreak} בהפסקה` : "שלח להפסקה"}
                      >
                        {isBreakBusy ? "..." : "הפסקה"}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200"
                        disabled={busy}
                        onClick={() => mark(assignment.operatorId, "ARRIVED")}
                      >
                        הגיע
                      </button>
                      <button
                        className="text-xs px-2 py-1 bg-yellow-100 text-yellow-700 rounded hover:bg-yellow-200"
                        disabled={busy}
                        onClick={() => mark(assignment.operatorId, "LATE")}
                      >
                        איחור
                      </button>
                      <button
                        className="text-xs px-2 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200"
                        disabled={busy}
                        onClick={() => mark(assignment.operatorId, "NO_SHOW")}
                      >
                        לא הגיע
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {assigned.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  אין עובדים משובצים במשמרת זו.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
