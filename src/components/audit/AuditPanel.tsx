"use client";

import { useMemo, useState } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";

type AuditRow = {
  id: string;
  actorUid: string;
  actorRole: string;
  eventType: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  shiftId: string | null;
  createdAt: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export function AuditPanel({ selectedShiftId }: { selectedShiftId: string | null }) {
  const audit = useRealtimeCollection<AuditRow>("auditEvents", {
    orderByField: "createdAt",
    orderDirection: "desc"
  });
  const [eventFilter, setEventFilter] = useState("");

  const rows = useMemo(() => {
    return audit.rows.filter((r) => {
      if (selectedShiftId && r.shiftId && r.shiftId !== selectedShiftId) return false;
      if (eventFilter && !r.eventType.toLowerCase().includes(eventFilter.toLowerCase())) return false;
      return true;
    });
  }, [audit.rows, selectedShiftId, eventFilter]);

  return (
    <section className="space-y-4">
      <div className="card flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-lg">Audit Log</h2>
          <p className="text-sm text-slate-600">מי שינה מה, מתי, לפני/אחרי, וסיבת חריגה.</p>
        </div>
        <input
          className="input max-w-xs"
          placeholder="סנן לפי eventType"
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value)}
        />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-right py-2">createdAt</th>
              <th className="text-right py-2">actor</th>
              <th className="text-right py-2">eventType</th>
              <th className="text-right py-2">target</th>
              <th className="text-right py-2">reason</th>
              <th className="text-right py-2">payload</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100">
                <td className="py-2">{r.createdAt}</td>
                <td className="py-2">
                  {r.actorRole} | {r.actorUid}
                </td>
                <td className="py-2">{r.eventType}</td>
                <td className="py-2">
                  {r.targetType}:{r.targetId}
                </td>
                <td className="py-2">{r.reason ?? "-"}</td>
                <td className="py-2">
                  <details>
                    <summary>before/after</summary>
                    <pre className="text-xs max-w-[420px] overflow-auto bg-slate-50 p-2 rounded border border-slate-200">
                      {JSON.stringify({ before: r.before, after: r.after }, null, 2)}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  אין אירועי Audit להצגה
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

