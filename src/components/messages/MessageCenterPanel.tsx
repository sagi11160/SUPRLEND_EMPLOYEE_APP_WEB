"use client";

import { useMemo, useState } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { callRetryFailedMessages } from "@/services/callables";

type MessageLogRow = {
  id: string;
  shiftId: string | null;
  operatorId: string | null;
  channel: "WHATSAPP";
  templateType: "AVAILABILITY" | "FINAL_CONFIRM" | "ASSIGNMENT" | "CANCEL_UPDATE";
  twilioMessageSid: string;
  direction: "OUTBOUND" | "INBOUND";
  status: string;
  payload: Record<string, unknown>;
  responseNormalized: "YES" | "NO" | "UNKNOWN" | null;
  createdAt: string;
  updatedAt: string;
};

export function MessageCenterPanel({ selectedShiftId }: { selectedShiftId: string | null }) {
  const logs = useRealtimeCollection<MessageLogRow>("messageLogs", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "createdAt",
    orderDirection: "desc"
  });
  const [filter, setFilter] = useState<"ALL" | "OUTBOUND" | "INBOUND">("ALL");
  const [retryBusy, setRetryBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === "ALL") return logs.rows;
    return logs.rows.filter((r) => r.direction === filter);
  }, [logs.rows, filter]);

  async function retryFailed() {
    if (!selectedShiftId) return;
    setRetryBusy(true);
    setError(null);
    try {
      const out = await callRetryFailedMessages(selectedShiftId);
      alert(`Retried=${out.retried}, Success=${out.success}, Errors=${out.errors.length}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-lg">WhatsApp Message Center</h2>
          <p className="text-sm text-slate-600">ניהול הודעות יוצאות/נכנסות + Retry לכשלים.</p>
        </div>
        <div className="flex gap-2">
          <select className="input !w-auto" value={filter} onChange={(e) => setFilter(e.target.value as any)}>
            <option value="ALL">ALL</option>
            <option value="OUTBOUND">OUTBOUND</option>
            <option value="INBOUND">INBOUND</option>
          </select>
          <button className="btn-secondary" disabled={!selectedShiftId || retryBusy} onClick={retryFailed}>
            {retryBusy ? "Retry..." : "Retry Failed"}
          </button>
        </div>
      </div>
      {error && <div className="card text-red-700 text-sm">{error}</div>}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-right py-2">createdAt</th>
              <th className="text-right py-2">direction</th>
              <th className="text-right py-2">templateType</th>
              <th className="text-right py-2">status</th>
              <th className="text-right py-2">response</th>
              <th className="text-right py-2">twilio SID</th>
              <th className="text-right py-2">operatorId</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className="border-b border-slate-100">
                <td className="py-2">{r.createdAt}</td>
                <td className="py-2">{r.direction}</td>
                <td className="py-2">{r.templateType}</td>
                <td className="py-2">{r.status}</td>
                <td className="py-2">{r.responseNormalized ?? "-"}</td>
                <td className="py-2">{r.twilioMessageSid}</td>
                <td className="py-2">{r.operatorId ?? "-"}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  אין הודעות להצגה
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

