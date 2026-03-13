"use client";

import { useMemo, useState } from "react";
import type { Assignment, Operator, OperatorShift, Shift } from "@/types/domain";

interface ResponseStatusPanelProps {
  selectedShift: Shift | null;
  operators: Operator[];
  operatorShifts: OperatorShift[];
  assignments: Assignment[];
}

type StatusFilter = "all" | "yes" | "no" | "pending" | "assigned" | "standby" | "approvedNotAssigned";

export function ResponseStatusPanel({
  selectedShift,
  operators,
  operatorShifts,
  assignments,
}: ResponseStatusPanelProps) {
  const [activeFilter, setActiveFilter] = useState<StatusFilter>("all");

  const operatorById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);

  const standby = useMemo(() => assignments.filter((a) => a.status === "STANDBY"), [assignments]);

  const approvedNotAssigned = useMemo(() => {
    const assignedIds = new Set(assignments.map((a) => a.operatorId));
    return operatorShifts
      .filter((os) => os.state === "AVAILABILITY_YES" && !assignedIds.has(os.operatorId))
      .map((os) => ({ operatorShiftId: os.id, operatorId: os.operatorId }));
  }, [operatorShifts, assignments]);

  const declined = useMemo(() => {
    return operatorShifts
      .filter((os) => os.state === "AVAILABILITY_NO" || os.state === "FINAL_NO")
      .map((os) => ({ operatorShiftId: os.id, operatorId: os.operatorId }));
  }, [operatorShifts]);

  const noResponse = useMemo(() => {
    return operatorShifts
      .filter((os) => os.state === "AVAILABILITY_PENDING" || os.state === "AVAILABILITY_UNKNOWN")
      .map((os) => ({ operatorShiftId: os.id, operatorId: os.operatorId }));
  }, [operatorShifts]);

  const stats = useMemo(() => {
    const yesCount = operatorShifts.filter((os) => os.state === "AVAILABILITY_YES").length;
    const noCount = operatorShifts.filter((os) => os.state === "AVAILABILITY_NO" || os.state === "FINAL_NO").length;
    const pendingCount = operatorShifts.filter((os) => os.state === "AVAILABILITY_PENDING" || os.state === "AVAILABILITY_UNKNOWN").length;
    const assignedCount = assignments.filter((a) => a.facilityId !== null).length;
    return { yesCount, noCount, pendingCount, assignedCount, standbyCount: standby.length, approvedNotAssignedCount: approvedNotAssigned.length };
  }, [operatorShifts, assignments, standby, approvedNotAssigned]);

  if (!selectedShift) {
    return <section className="card">בחר משמרת כדי לצפות בסטטוס מענה.</section>;
  }

  const STAT_CARDS: Array<{ key: StatusFilter; label: string; count: number; color: string; bgActive: string }> = [
    { key: "yes", label: "אישרו", count: stats.yesCount, color: "text-green-600", bgActive: "bg-green-50 ring-green-300" },
    { key: "no", label: "סירבו", count: stats.noCount, color: "text-red-600", bgActive: "bg-red-50 ring-red-300" },
    { key: "pending", label: "לא ענו", count: stats.pendingCount, color: "text-yellow-600", bgActive: "bg-yellow-50 ring-yellow-300" },
    { key: "assigned", label: "שובצו", count: stats.assignedCount, color: "text-blue-600", bgActive: "bg-blue-50 ring-blue-300" },
    { key: "standby", label: "גיבוי", count: stats.standbyCount, color: "text-slate-600", bgActive: "bg-slate-50 ring-slate-300" },
    { key: "approvedNotAssigned", label: "אישר ולא שובץ", count: stats.approvedNotAssignedCount, color: "text-orange-600", bgActive: "bg-orange-50 ring-orange-300" },
  ];

  const total = operatorShifts.length;

  return (
    <section className="space-y-4">
      {/* Summary Stats */}
      {operatorShifts.length > 0 && (
        <>
          {/* Progress bar */}
          <div className="card">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-700">סה״כ נשלחו: {total}</span>
              <span className="text-xs text-slate-400">
                {stats.yesCount + stats.assignedCount + stats.standbyCount} מתוך {total} זמינים
              </span>
            </div>
            <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
              {stats.assignedCount > 0 && (
                <div className="bg-blue-500 h-full" style={{ width: `${(stats.assignedCount / total) * 100}%` }} />
              )}
              {stats.standbyCount > 0 && (
                <div className="bg-slate-400 h-full" style={{ width: `${(stats.standbyCount / total) * 100}%` }} />
              )}
              {stats.approvedNotAssignedCount > 0 && (
                <div className="bg-orange-400 h-full" style={{ width: `${(stats.approvedNotAssignedCount / total) * 100}%` }} />
              )}
              {stats.yesCount > 0 && (
                <div className="bg-green-500 h-full" style={{ width: `${(stats.yesCount / total) * 100}%` }} />
              )}
              {stats.noCount > 0 && (
                <div className="bg-red-400 h-full" style={{ width: `${(stats.noCount / total) * 100}%` }} />
              )}
              {stats.pendingCount > 0 && (
                <div className="bg-yellow-400 h-full" style={{ width: `${(stats.pendingCount / total) * 100}%` }} />
              )}
            </div>
          </div>

          {/* Counter cards - clickable to filter */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {STAT_CARDS.map((card) => {
              const isActive = activeFilter === card.key;
              return (
                <button
                  key={card.key}
                  onClick={() => setActiveFilter(isActive ? "all" : card.key)}
                  className={`card text-center py-3 transition-all cursor-pointer ${
                    isActive ? `${card.bgActive} ring-2` : "hover:shadow-md"
                  }`}
                >
                  <div className={`text-xl font-bold ${card.color}`}>{card.count}</div>
                  <div className="text-xs text-slate-500">{card.label}</div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Operator lists by status */}
      <div className="grid gap-4 lg:grid-cols-4 md:grid-cols-2 grid-cols-1">
        {/* Assigned Column (שובצו) */}
        {(activeFilter === "all" || activeFilter === "assigned") && (
          <StatusColumn
            title="שובצו"
            count={stats.assignedCount}
            borderColor="border-blue-300"
            bgColor="bg-blue-50/50"
            titleColor="text-blue-800"
            badgeBg="bg-blue-100"
            badgeColor="text-blue-600"
            emptyText="אין שיבוצים"
          >
            {assignments
              .filter((a) => a.facilityId !== null)
              .map((a) => {
                const op = operatorById.get(a.operatorId);
                if (!op) return null;
                return <OperatorCard key={a.id} operator={op} />;
              })}
          </StatusColumn>
        )}

        {/* Standby Column (גיבוי) */}
        {(activeFilter === "all" || activeFilter === "standby") && (
          <StatusColumn
            title="גיבוי"
            count={stats.standbyCount}
            borderColor="border-slate-300"
            bgColor="bg-slate-50/50"
            titleColor="text-slate-800"
            badgeBg="bg-slate-100"
            badgeColor="text-slate-600"
            emptyText="אין עובדים בגיבוי"
          >
            {standby.map((a) => {
              const op = operatorById.get(a.operatorId);
              if (!op) return null;
              return <OperatorCard key={a.id} operator={op} />;
            })}
          </StatusColumn>
        )}

        {/* Approved Not Assigned Column */}
        {(activeFilter === "all" || activeFilter === "approvedNotAssigned") && approvedNotAssigned.length > 0 && (
          <StatusColumn
            title="אישר ולא שובץ"
            count={approvedNotAssigned.length}
            borderColor="border-orange-300"
            bgColor="bg-orange-50/50"
            titleColor="text-orange-800"
            badgeBg="bg-orange-100"
            badgeColor="text-orange-600"
            emptyText=""
          >
            {approvedNotAssigned.map((item) => {
              const op = operatorById.get(item.operatorId);
              if (!op) return null;
              return <OperatorCard key={item.operatorShiftId} operator={op} />;
            })}
          </StatusColumn>
        )}

        {/* Approved (yes) Column */}
        {(activeFilter === "all" || activeFilter === "yes") && stats.yesCount > 0 && (
          <StatusColumn
            title="אישרו זמינות"
            count={stats.yesCount}
            borderColor="border-green-300"
            bgColor="bg-green-50/50"
            titleColor="text-green-800"
            badgeBg="bg-green-100"
            badgeColor="text-green-600"
            emptyText=""
          >
            {operatorShifts
              .filter((os) => os.state === "AVAILABILITY_YES")
              .map((os) => {
                const op = operatorById.get(os.operatorId);
                if (!op) return null;
                return <OperatorCard key={os.id} operator={op} />;
              })}
          </StatusColumn>
        )}

        {/* No Response Column */}
        {(activeFilter === "all" || activeFilter === "pending") && noResponse.length > 0 && (
          <StatusColumn
            title="לא ענה"
            count={noResponse.length}
            borderColor="border-yellow-300"
            bgColor="bg-yellow-50/50"
            titleColor="text-yellow-800"
            badgeBg="bg-yellow-100"
            badgeColor="text-yellow-600"
            emptyText=""
          >
            {noResponse.map((item) => {
              const op = operatorById.get(item.operatorId);
              if (!op) return null;
              return <OperatorCard key={item.operatorShiftId} operator={op} muted />;
            })}
          </StatusColumn>
        )}

        {/* Declined Column */}
        {(activeFilter === "all" || activeFilter === "no") && declined.length > 0 && (
          <StatusColumn
            title="סירב"
            count={declined.length}
            borderColor="border-red-300"
            bgColor="bg-red-50/50"
            titleColor="text-red-800"
            badgeBg="bg-red-100"
            badgeColor="text-red-600"
            emptyText=""
          >
            {declined.map((item) => {
              const op = operatorById.get(item.operatorId);
              if (!op) return null;
              return <OperatorCard key={item.operatorShiftId} operator={op} muted />;
            })}
          </StatusColumn>
        )}
      </div>

      {operatorShifts.length === 0 && (
        <div className="card text-center py-8 text-slate-400">
          אין נתוני מענה למשמרת זו.
        </div>
      )}
    </section>
  );
}

function StatusColumn({
  title,
  count,
  borderColor,
  bgColor,
  titleColor,
  badgeBg,
  badgeColor,
  emptyText,
  children,
}: {
  title: string;
  count: number;
  borderColor: string;
  bgColor: string;
  titleColor: string;
  badgeBg: string;
  badgeColor: string;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`card min-h-[220px] border-dashed ${borderColor} ${bgColor}`}>
      <div className="flex items-center justify-between mb-2">
        <h3 className={`font-semibold ${titleColor}`}>{title}</h3>
        <span className={`text-xs ${badgeColor} ${badgeBg} px-2 py-1 rounded-full`}>{count}</span>
      </div>
      <div className="space-y-2">
        {children}
        {count === 0 && emptyText && <div className="text-sm text-slate-400">{emptyText}</div>}
      </div>
    </div>
  );
}

function OperatorCard({ operator, muted = false }: { operator: Operator; muted?: boolean }) {
  const certLabel = operator.certLevel === 2 ? "מוסמך בכיר" : operator.certLevel === 1 ? "מוסמך" : "";

  return (
    <div className={`rounded-lg border p-2 ${muted ? "border-slate-200 bg-slate-50/50 opacity-60" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex items-center justify-between">
        <div>
          <div className="font-medium text-sm">{operator.fullName}</div>
          {certLabel && (
            <span
              className={`text-xs px-1.5 py-0.5 rounded ${
                operator.certLevel === 2 ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"
              }`}
            >
              {certLabel}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
