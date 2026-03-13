"use client";

import { useMemo } from "react";
import type { Assignment, MessageLog, Operator } from "@/types/domain";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";

interface KpiPanelProps {
  selectedShiftId: string | null;
  assignments: Assignment[];
  operators: Operator[];
}

export function KpiPanel({ selectedShiftId, assignments, operators }: KpiPanelProps) {
  const messageLogsState = useRealtimeCollection<MessageLog>("messageLogs", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "createdAt",
    orderDirection: "desc"
  });

  const metrics = useMemo(() => {
    const totalAssigned = assignments.filter((a) => a.status === "ASSIGNED").length;
    const totalStandby = assignments.filter((a) => a.status === "STANDBY").length;
    const activeOperators = operators.filter((o) => o.active).length;
    const delivered = messageLogsState.rows.filter((m) => m.status === "DELIVERED").length;
    const failed = messageLogsState.rows.filter((m) => m.status === "FAILED").length;
    const yes = messageLogsState.rows.filter((m) => m.responseNormalized === "YES").length;
    const no = messageLogsState.rows.filter((m) => m.responseNormalized === "NO").length;
    const unknown = messageLogsState.rows.filter((m) => m.responseNormalized === "UNKNOWN").length;
    return {
      totalAssigned,
      totalStandby,
      activeOperators,
      delivered,
      failed,
      yes,
      no,
      unknown
    };
  }, [assignments, operators, messageLogsState.rows]);

  return (
    <section className="space-y-4">
      <div className="card">
        <h2 className="font-semibold text-lg">מדדים בזמן אמת</h2>
        <p className="text-sm text-slate-600">מבוסס assignments + messageLogs למשמרת הנבחרת.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <MetricCard title="עובדים פעילים" value={metrics.activeOperators} />
        <MetricCard title="משובצים" value={metrics.totalAssigned} />
        <MetricCard title="Standby" value={metrics.totalStandby} />
        <MetricCard title="הודעות שנמסרו" value={metrics.delivered} />
        <MetricCard title="כשלי שליחה" value={metrics.failed} />
        <MetricCard title='תשובות "כן"' value={metrics.yes} />
        <MetricCard title='תשובות "לא"' value={metrics.no} />
        <MetricCard title="תגובה חריגה" value={metrics.unknown} />
      </div>
    </section>
  );
}

function MetricCard({ title, value }: { title: string; value: number }) {
  return (
    <div className="card">
      <div className="text-xs text-slate-600">{title}</div>
      <div className="text-3xl font-bold">{value}</div>
    </div>
  );
}

