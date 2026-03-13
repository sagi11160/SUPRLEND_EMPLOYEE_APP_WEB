"use client";

import * as XLSX from "xlsx";
import type { Assignment, Facility, Operator, Shift } from "@/types/domain";
import { assignmentsToCsv, buildWorkOrderWorkbook } from "@/services/work-order-export";

interface WorkOrderPanelProps {
  selectedShift: Shift | null;
  operators: Operator[];
  facilities: Facility[];
  assignments: Assignment[];
}

export function WorkOrderPanel({
  selectedShift,
  operators,
  facilities,
  assignments
}: WorkOrderPanelProps) {
  if (!selectedShift) {
    return <section className="card">בחר משמרת כדי לצפות בסידור עבודה.</section>;
  }
  const shift = selectedShift;

  const assigned = assignments.filter((a) => a.status === "ASSIGNED");
  const standby = assignments.filter((a) => a.status === "STANDBY");
  const operatorsById = new Map(operators.map((o) => [o.id, o]));
  const facilitiesById = new Map(facilities.map((f) => [f.id, f]));

  function exportXlsx() {
    const wb = buildWorkOrderWorkbook({
      shift,
      operators,
      facilities,
      assignments
    });
    XLSX.writeFile(wb, `work-order-${shift.id}.xlsx`);
  }

  function exportCsv() {
    const csv = assignmentsToCsv({
      shift,
      operators,
      facilities,
      assignments
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `work-order-${shift.id}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const isPublished = shift.status === "PUBLISHED" || shift.status === "IN_PROGRESS" || shift.status === "COMPLETED";

  return (
    <section className="space-y-4">
      {/* Lock Banner */}
      {isPublished && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
            <span className="text-xl">🔒</span>
          </div>
          <div>
            <h3 className="font-bold text-green-800">סידור עבודה סגור</h3>
            <p className="text-sm text-green-600">
              המשמרת אושרה{shift.approvedAt ? ` ב-${new Date(shift.approvedAt).toLocaleString("he-IL")}` : ""}
              {shift.approvedBy ? ` ע&quot;י ${shift.approvedBy}` : ""}.
              שינויים אפשריים רק דרך מסך השיבוץ ע&quot;י מנהל.
            </p>
          </div>
        </div>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-lg">סידור עבודה</h2>
          <p className="text-sm text-slate-600">
            {shift.title} | {new Date(shift.startAt).toLocaleDateString("he-IL")} | {new Date(shift.startAt).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })} - {new Date(shift.endAt).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={exportCsv}>
            יצוא CSV
          </button>
          <button className="btn-primary" onClick={exportXlsx}>
            יצוא XLSX
          </button>
        </div>
      </div>

      <div className="card">
        <h3 className="font-semibold mb-2">שיבוצים לפי מתקן</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-right py-2">מתקן</th>
                <th className="text-right py-2">עובד</th>
                <th className="text-right py-2">certLevel</th>
                <th className="text-right py-2">אחמ&quot;ש</th>
                <th className="text-right py-2">טלפון</th>
                <th className="text-right py-2">עיר</th>
              </tr>
            </thead>
            <tbody>
              {assigned.map((a) => {
                const op = operatorsById.get(a.operatorId);
                const fac = a.facilityId ? facilitiesById.get(a.facilityId) : null;
                return (
                  <tr key={a.id} className="border-b border-slate-100">
                    <td className="py-2">{fac?.name ?? "-"}</td>
                    <td className="py-2">{op?.fullName ?? a.operatorId}</td>
                    <td className="py-2">{op?.certLevel ?? "-"}</td>
                    <td className="py-2">
                      {a.isAchmash ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-orange-100 text-orange-700">אחמ&quot;ש</span>
                      ) : "-"}
                    </td>
                    <td className="py-2" dir="ltr">
                      {op?.phoneRaw ?? "-"}
                    </td>
                    <td className="py-2">{op?.city ?? "-"}</td>
                  </tr>
                );
              })}
              {assigned.length === 0 && (
                <tr>
                  <td className="py-6 text-center text-slate-500" colSpan={6}>
                    אין שיבוצים כרגע
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3 className="font-semibold mb-2">Standby</h3>
        <ul className="list-disc pr-6">
          {standby.map((a) => (
            <li key={a.id}>{operatorsById.get(a.operatorId)?.fullName ?? a.operatorId}</li>
          ))}
          {standby.length === 0 && <li className="text-slate-500">אין עובדים ב-Standby</li>}
        </ul>
      </div>
    </section>
  );
}
