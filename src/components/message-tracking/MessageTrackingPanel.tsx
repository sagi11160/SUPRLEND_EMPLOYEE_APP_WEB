"use client";

import { useMemo, useState, useEffect } from "react";
import type { Operator, OperatorShift, Facility } from "@/types/domain";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";

interface MessageTrackingPanelProps {
  selectedShiftId: string | null;
  operators: Operator[];
  operatorShifts: OperatorShift[];
  facilities?: Facility[];
}

type StatusGroup = "achmash" | "backupAchmash" | "approved" | "refused" | "noResponse" | "assigned" | "standby" | "approvedNotAssigned";

const STATUS_CONFIG: Record<StatusGroup, { label: string; color: string; bgColor: string; borderColor: string }> = {
  achmash: { label: 'אחמ"שים', color: "text-orange-700", bgColor: "bg-orange-50", borderColor: "border-orange-200" },
  backupAchmash: { label: 'אחמ"שים גיבוי', color: "text-amber-700", bgColor: "bg-amber-50", borderColor: "border-amber-200" },
  approved: { label: "מילאו טופס", color: "text-green-700", bgColor: "bg-green-50", borderColor: "border-green-200" },
  refused: { label: "לא זמינים", color: "text-red-700", bgColor: "bg-red-50", borderColor: "border-red-200" },
  noResponse: { label: "לא מילאו", color: "text-yellow-700", bgColor: "bg-yellow-50", borderColor: "border-yellow-200" },
  assigned: { label: "שובצו", color: "text-blue-700", bgColor: "bg-blue-50", borderColor: "border-blue-200" },
  standby: { label: "גיבוי", color: "text-slate-700", bgColor: "bg-slate-50", borderColor: "border-slate-200" },
  approvedNotAssigned: { label: "אישר ולא שובץ", color: "text-purple-700", bgColor: "bg-purple-50", borderColor: "border-purple-200" }
};

const STATE_LABELS: Record<string, string> = {
  NOT_INVITED: "לא הוזמן",
  AVAILABILITY_PENDING: "ממתין לתשובה",
  AVAILABILITY_YES: "מילא טופס - זמין",
  AVAILABILITY_NO: "מילא טופס - לא זמין",
  AVAILABILITY_UNKNOWN: "לא ידוע",
  FINAL_CONFIRM_PENDING: "ממתין לאישור סופי",
  FINAL_YES: "אישר סופי",
  FINAL_NO: "סירב סופי",
  ASSIGNED: "שובץ",
  STANDBY: "גיבוי",
  CANCELED_AFTER_ASSIGNMENT: "בוטל אחרי שיבוץ",
  ARRIVED: "הגיע",
  LATE: "איחר",
  NO_SHOW: "לא הופיע"
};

function getStateBadgeColor(state: string): string {
  switch (state) {
    case "AVAILABILITY_YES":
    case "FINAL_YES":
    case "ARRIVED":
      return "bg-green-100 text-green-700";
    case "AVAILABILITY_NO":
    case "FINAL_NO":
    case "CANCELED_AFTER_ASSIGNMENT":
      return "bg-red-100 text-red-700";
    case "AVAILABILITY_PENDING":
    case "AVAILABILITY_UNKNOWN":
      return "bg-yellow-100 text-yellow-700";
    case "ASSIGNED":
      return "bg-blue-100 text-blue-700";
    case "STANDBY":
      return "bg-slate-100 text-slate-700";
    case "LATE":
      return "bg-orange-100 text-orange-700";
    case "NO_SHOW":
      return "bg-red-100 text-red-700";
    default:
      return "bg-gray-100 text-gray-700";
  }
}

export function MessageTrackingPanel({ selectedShiftId, operators, operatorShifts, facilities }: MessageTrackingPanelProps) {
  const [activeFilter, setActiveFilter] = useState<StatusGroup | "all">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [timeRemaining, setTimeRemaining] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState(false);

  // Load the shift document to get availabilityExpiresAt
  const shiftsState = useRealtimeCollection<{
    id: string;
    status: string;
    processStartedAt?: string;
    availabilityExpiresAt?: string;
  }>("shifts", {
    skip: !selectedShiftId,
  });

  const currentShift = useMemo(
    () => shiftsState.rows.find(s => s.id === selectedShiftId),
    [shiftsState.rows, selectedShiftId]
  );

  // Timer for countdown
  useEffect(() => {
    if (!currentShift?.availabilityExpiresAt) {
      setTimeRemaining(null);
      setIsExpired(false);
      return;
    }

    function updateTimer() {
      const expiresAt = new Date(currentShift!.availabilityExpiresAt!).getTime();
      const now = Date.now();
      const diff = expiresAt - now;

      if (diff <= 0) {
        setIsExpired(true);
        setTimeRemaining("הזמן נגמר");
      } else {
        setIsExpired(false);
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        setTimeRemaining(`${hours} שעות ו-${minutes} דקות`);
      }
    }

    updateTimer();
    const interval = setInterval(updateTimer, 30000); // Update every 30 seconds
    return () => clearInterval(interval);
  }, [currentShift?.availabilityExpiresAt]);

  // Load messages from Firestore for this shift
  const messagesState = useRealtimeCollection<{
    id: string;
    shiftId: string;
    employeeId: string;
    employeeName: string;
    employeePhone: string;
    type: string;
    status: string;
    scheduledAt: string;
    sentAt: string | null;
    createdAt: string;
    error?: string;
  }>("messages", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "createdAt",
    orderDirection: "desc"
  });

  const operatorById = useMemo(
    () => new Map(operators.map((o) => [o.id, o])),
    [operators]
  );

  // Calculate total required achmash from facilities
  const totalRequiredAchmash = useMemo(() => {
    if (!facilities) return 0;
    return facilities.filter(f => f.active).reduce((sum, f) => sum + (f.defaultMinCertified || 1), 0);
  }, [facilities]);

  // Group operator shifts by status with achmash sections
  const grouped = useMemo(() => {
    const result: Record<StatusGroup, Array<{ os: OperatorShift; operator: Operator | undefined }>> = {
      achmash: [],
      backupAchmash: [],
      approved: [],
      refused: [],
      noResponse: [],
      assigned: [],
      standby: [],
      approvedNotAssigned: []
    };

    const assignedStates = new Set(["ASSIGNED", "ARRIVED", "LATE"]);
    const standbyStates = new Set(["STANDBY"]);
    const approvedStates = new Set(["AVAILABILITY_YES", "FINAL_YES"]);
    const refusedStates = new Set(["AVAILABILITY_NO", "FINAL_NO", "CANCELED_AFTER_ASSIGNMENT"]);
    const pendingStates = new Set(["AVAILABILITY_PENDING", "AVAILABILITY_UNKNOWN", "FINAL_CONFIRM_PENDING"]);

    // First pass: categorize all
    const allApprovedAchmash: Array<{ os: OperatorShift; operator: Operator | undefined }> = [];

    for (const os of operatorShifts) {
      const operator = operatorById.get(os.operatorId);
      const item = { os, operator };
      const isAchmash = operator?.canBeAchmash === true;
      const hasApproved = approvedStates.has(os.state) || assignedStates.has(os.state) || standbyStates.has(os.state);

      // Track achmash who approved
      if (isAchmash && hasApproved) {
        allApprovedAchmash.push(item);
      }

      if (assignedStates.has(os.state)) {
        result.assigned.push(item);
      } else if (standbyStates.has(os.state)) {
        result.standby.push(item);
      } else if (approvedStates.has(os.state)) {
        result.approvedNotAssigned.push(item);
      } else if (refusedStates.has(os.state)) {
        result.refused.push(item);
      } else if (pendingStates.has(os.state)) {
        result.noResponse.push(item);
      }
    }

    // Split achmash into regular and backup based on facility requirements
    const requiredCount = totalRequiredAchmash || 1;
    result.achmash = allApprovedAchmash.slice(0, requiredCount);
    result.backupAchmash = allApprovedAchmash.slice(requiredCount);

    // "approved" = all who said yes (includes assigned + standby + approvedNotAssigned, excluding achmash)
    result.approved = [
      ...result.assigned,
      ...result.standby,
      ...result.approvedNotAssigned
    ];

    return result;
  }, [operatorShifts, operatorById, totalRequiredAchmash]);

  // Stats
  const stats = useMemo(() => ({
    achmash: grouped.achmash.length,
    backupAchmash: grouped.backupAchmash.length,
    approved: grouped.approved.length,
    refused: grouped.refused.length,
    noResponse: grouped.noResponse.length,
    assigned: grouped.assigned.length,
    standby: grouped.standby.length,
    approvedNotAssigned: grouped.approvedNotAssigned.length,
    total: operatorShifts.length
  }), [grouped, operatorShifts]);

  // Filtered list for the table
  const filteredList = useMemo(() => {
    let items: Array<{ os: OperatorShift; operator: Operator | undefined }>;

    if (activeFilter === "all") {
      items = operatorShifts.map(os => ({ os, operator: operatorById.get(os.operatorId) }));
    } else {
      items = grouped[activeFilter];
    }

    if (searchTerm.trim()) {
      const term = searchTerm.trim().toLowerCase();
      items = items.filter(({ operator }) =>
        operator?.fullName?.toLowerCase().includes(term) ||
        operator?.phoneRaw?.includes(term) ||
        operator?.phoneE164?.includes(term)
      );
    }

    return items;
  }, [activeFilter, grouped, operatorShifts, operatorById, searchTerm]);

  // Message status map
  const messagesByOperator = useMemo(() => {
    const map = new Map<string, typeof messagesState.rows[0]>();
    for (const msg of messagesState.rows) {
      if (!map.has(msg.employeeId)) {
        map.set(msg.employeeId, msg);
      }
    }
    return map;
  }, [messagesState.rows]);

  if (!selectedShiftId) {
    return (
      <section className="space-y-4">
        <div className="card text-center py-12">
          <span className="text-5xl block mb-4">📨</span>
          <h2 className="text-xl font-bold text-slate-700 mb-2">מעקב הודעות</h2>
          <p className="text-slate-500">בחר משמרת כדי לראות את סטטוס ההודעות שנשלחו לעובדים</p>
        </div>
      </section>
    );
  }

  if (operatorShifts.length === 0) {
    return (
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center">
            <span className="text-2xl">📨</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">מעקב הודעות</h1>
            <p className="text-slate-500">מעקב אחר הודעות שנשלחו וסטטוס תגובות העובדים</p>
          </div>
        </div>
        <div className="card text-center py-12">
          <span className="text-5xl block mb-4">📭</span>
          <p className="text-lg text-slate-600 font-medium">לא נשלחו הודעות למשמרת זו</p>
          <p className="text-sm text-slate-400 mt-2">
            עבור למסך &quot;משמרות&quot; ולחץ על &quot;התחל תהליך שיבוץ&quot; כדי לשלוח טופסי זמינות לעובדים
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center">
          <span className="text-2xl">📨</span>
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-slate-800">מעקב הודעות</h1>
          <p className="text-slate-500">
            נשלחו טפסים ל-{stats.total} עובדים
          </p>
        </div>

        {/* Timer */}
        {timeRemaining && (
          <div className={`px-4 py-2 rounded-xl border-2 text-center ${
            isExpired
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-blue-50 border-blue-200 text-blue-700"
          }`}>
            <div className="text-xs font-medium">{isExpired ? "הטופס נסגר" : "זמן שנותר למילוי"}</div>
            <div className="text-lg font-bold">{timeRemaining}</div>
          </div>
        )}
      </div>

      {/* Achmash Section - Always at top */}
      {(stats.achmash > 0 || stats.backupAchmash > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Regular Achmash */}
          <div className="card border-2 border-orange-200 bg-orange-50/50">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-orange-800 flex items-center gap-2">
                <span className="text-lg">🛡️</span>
                {`אחמ"שים`} ({stats.achmash})
                {totalRequiredAchmash > 0 && (
                  <span className="text-xs font-normal text-orange-600">
                    (תקן: {totalRequiredAchmash})
                  </span>
                )}
              </h3>
            </div>
            <div className="space-y-2">
              {grouped.achmash.map(({ os, operator }) => (
                <div key={os.id} className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-orange-100">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-full bg-orange-200 flex items-center justify-center text-sm font-bold text-orange-800">
                      {(operator?.fullName || "?")[0]}
                    </span>
                    <div>
                      <div className="font-medium text-sm">{operator?.fullName || "עובד"}</div>
                      <div className="text-xs text-slate-500">{operator?.phoneRaw || ""}</div>
                    </div>
                  </div>
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStateBadgeColor(os.state)}`}>
                    {STATE_LABELS[os.state] || os.state}
                  </span>
                </div>
              ))}
              {stats.achmash === 0 && (
                <p className="text-sm text-orange-600 text-center py-2">{`אין אחמ"שים שמילאו את הטופס`}</p>
              )}
            </div>
          </div>

          {/* Backup Achmash */}
          {stats.backupAchmash > 0 && (
            <div className="card border-2 border-amber-200 bg-amber-50/50">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-amber-800 flex items-center gap-2">
                  <span className="text-lg">🔄</span>
                  {`אחמ"שים גיבוי`} ({stats.backupAchmash})
                </h3>
              </div>
              <div className="space-y-2">
                {grouped.backupAchmash.map(({ os, operator }) => (
                  <div key={os.id} className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-amber-100">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-amber-200 flex items-center justify-center text-sm font-bold text-amber-800">
                        {(operator?.fullName || "?")[0]}
                      </span>
                      <div>
                        <div className="font-medium text-sm">{operator?.fullName || "עובד"}</div>
                        <div className="text-xs text-slate-500">{operator?.phoneRaw || ""}</div>
                      </div>
                    </div>
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStateBadgeColor(os.state)}`}>
                      {STATE_LABELS[os.state] || os.state}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {(["approved", "refused", "noResponse", "assigned", "standby", "approvedNotAssigned"] as StatusGroup[]).map((key) => {
          const config = STATUS_CONFIG[key];
          const count = stats[key];
          const isActive = activeFilter === key;

          return (
            <button
              key={key}
              onClick={() => setActiveFilter(isActive ? "all" : key)}
              className={`card text-center py-4 transition-all cursor-pointer border-2 ${
                isActive
                  ? `${config.borderColor} ${config.bgColor} shadow-md scale-[1.02]`
                  : "border-transparent hover:border-slate-200"
              }`}
            >
              <div className={`text-3xl font-bold ${config.color}`}>{count}</div>
              <div className="text-xs text-slate-600 mt-1 font-medium">{config.label}</div>
            </button>
          );
        })}
      </div>

      {/* Progress Bar */}
      {stats.total > 0 && (
        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm text-slate-700">התקדמות מילוי טפסים</h3>
            <span className="text-xs text-slate-500">
              {stats.approved + stats.refused} / {stats.total} מילאו טופס
              ({stats.total > 0 ? Math.round(((stats.approved + stats.refused) / stats.total) * 100) : 0}%)
            </span>
          </div>
          <div className="w-full h-4 bg-slate-100 rounded-full overflow-hidden flex">
            {stats.assigned > 0 && (
              <div
                className="h-full bg-blue-500 transition-all"
                style={{ width: `${(stats.assigned / stats.total) * 100}%` }}
                title={`שובצו: ${stats.assigned}`}
              />
            )}
            {stats.standby > 0 && (
              <div
                className="h-full bg-slate-400 transition-all"
                style={{ width: `${(stats.standby / stats.total) * 100}%` }}
                title={`גיבוי: ${stats.standby}`}
              />
            )}
            {stats.approvedNotAssigned > 0 && (
              <div
                className="h-full bg-green-400 transition-all"
                style={{ width: `${(stats.approvedNotAssigned / stats.total) * 100}%` }}
                title={`מילאו טופס: ${stats.approvedNotAssigned}`}
              />
            )}
            {stats.refused > 0 && (
              <div
                className="h-full bg-red-400 transition-all"
                style={{ width: `${(stats.refused / stats.total) * 100}%` }}
                title={`לא זמינים: ${stats.refused}`}
              />
            )}
            {stats.noResponse > 0 && (
              <div
                className="h-full bg-yellow-300 transition-all"
                style={{ width: `${(stats.noResponse / stats.total) * 100}%` }}
                title={`לא מילאו: ${stats.noResponse}`}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-3 mt-2 text-xs text-slate-500">
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-blue-500" /> שובצו</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-slate-400" /> גיבוי</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-green-400" /> מילאו טופס</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-red-400" /> לא זמינים</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-yellow-300" /> לא מילאו</span>
          </div>
        </div>
      )}

      {/* Expired Notice - Show list of operators who didn't fill the form */}
      {isExpired && stats.noResponse > 0 && (
        <div className="card border-2 border-red-200 bg-red-50/50">
          <h3 className="font-bold text-red-800 mb-3 flex items-center gap-2">
            <span>⚠️</span>
            עובדים שלא מילאו את הטופס ({stats.noResponse})
          </h3>
          <p className="text-sm text-red-600 mb-3">
            חלון 6 השעות נסגר. העובדים הבאים לא מילאו את טופס הזמינות:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {grouped.noResponse.map(({ os, operator }) => (
              <div key={os.id} className="flex items-center gap-2 bg-white rounded-lg px-3 py-2 border border-red-100">
                <span className="w-7 h-7 rounded-full bg-red-100 flex items-center justify-center text-xs font-bold text-red-700">
                  {(operator?.fullName || "?")[0]}
                </span>
                <div>
                  <div className="font-medium text-sm">{operator?.fullName || "עובד"}</div>
                  <div className="text-xs text-slate-400">{operator?.phoneRaw || ""}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filter */}
      <div className="card">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <input
              className="input"
              placeholder="חפש עובד לפי שם או טלפון..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {activeFilter !== "all" && (
            <button
              className="btn-secondary text-sm px-4"
              onClick={() => setActiveFilter("all")}
            >
              הצג הכל ({stats.total})
            </button>
          )}
        </div>
      </div>

      {/* Operators Table */}
      <div className="card overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-lg">
            {activeFilter === "all" ? "כל העובדים" : STATUS_CONFIG[activeFilter].label}
            <span className="text-sm font-normal text-slate-500 mr-2">
              ({filteredList.length})
            </span>
          </h3>
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="text-right py-3 px-3 font-semibold text-slate-700">#</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">עובד</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">טלפון</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">הסמכה</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">{`אחמ"ש`}</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">סטטוס</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">הודעה</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">עודכן</th>
            </tr>
          </thead>
          <tbody>
            {filteredList.map(({ os, operator }, idx) => {
              const msg = messagesByOperator.get(os.operatorId);
              const certLabel = operator?.certLevel === 2
                ? "מוסמך בכיר"
                : operator?.certLevel === 1
                  ? "מוסמך"
                  : "רגיל";

              return (
                <tr key={os.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td className="py-3 px-3 text-slate-400">{idx + 1}</td>
                  <td className="py-3 px-3 font-medium">
                    {operator?.fullName ?? `עובד ${os.operatorId.slice(0, 6)}`}
                  </td>
                  <td className="py-3 px-3 text-slate-600 font-mono text-xs" dir="ltr">
                    {operator?.phoneRaw || operator?.phoneE164 || "-"}
                  </td>
                  <td className="py-3 px-3">
                    <span className={`px-2 py-0.5 rounded text-xs ${
                      (operator?.certLevel ?? 0) >= 2
                        ? "bg-blue-100 text-blue-700"
                        : (operator?.certLevel ?? 0) >= 1
                          ? "bg-green-100 text-green-700"
                          : "bg-slate-100 text-slate-600"
                    }`}>
                      {certLabel}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    {operator?.canBeAchmash ? (
                      <span className="px-2 py-0.5 rounded text-xs bg-orange-100 text-orange-700 font-medium">{`אחמ"ש`}</span>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStateBadgeColor(os.state)}`}>
                      {STATE_LABELS[os.state] || os.state}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    {msg ? (
                      <span className={`px-2 py-0.5 rounded text-xs ${
                        msg.status === "sent" ? "bg-green-100 text-green-700" :
                        msg.status === "failed" ? "bg-red-100 text-red-700" :
                        msg.status === "scheduled" ? "bg-yellow-100 text-yellow-700" :
                        msg.status === "sending" ? "bg-blue-100 text-blue-700" :
                        "bg-slate-100 text-slate-600"
                      }`}>
                        {msg.status === "sent" ? "נשלחה" :
                         msg.status === "failed" ? "נכשלה" :
                         msg.status === "scheduled" ? "מתוזמנת" :
                         msg.status === "sending" ? "שולח..." :
                         msg.status}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-500">
                    {os.updatedAt ? formatRelativeTime(os.updatedAt) : "-"}
                  </td>
                </tr>
              );
            })}
            {filteredList.length === 0 && (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-500">
                  <span className="text-3xl block mb-2">🔍</span>
                  {searchTerm ? "לא נמצאו עובדים התואמים לחיפוש" : "אין נתונים להצגה"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Message Delivery Info */}
      {messagesState.rows.length > 0 && (
        <div className="card">
          <h3 className="font-semibold mb-3 flex items-center gap-2">
            <span>📊</span>
            סיכום שליחת הודעות
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-green-50 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-green-700">
                {messagesState.rows.filter(m => m.status === "sent").length}
              </div>
              <div className="text-xs text-green-600">נשלחו בהצלחה</div>
            </div>
            <div className="bg-yellow-50 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-yellow-700">
                {messagesState.rows.filter(m => m.status === "scheduled").length}
              </div>
              <div className="text-xs text-yellow-600">מתוזמנות</div>
            </div>
            <div className="bg-blue-50 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-blue-700">
                {messagesState.rows.filter(m => m.status === "sending").length}
              </div>
              <div className="text-xs text-blue-600">בשליחה</div>
            </div>
            <div className="bg-red-50 rounded-lg p-3 text-center">
              <div className="text-xl font-bold text-red-700">
                {messagesState.rows.filter(m => m.status === "failed").length}
              </div>
              <div className="text-xs text-red-600">נכשלו</div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function formatRelativeTime(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHrs = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHrs / 24);

    if (diffMin < 1) return "עכשיו";
    if (diffMin < 60) return `לפני ${diffMin} דק'`;
    if (diffHrs < 24) return `לפני ${diffHrs} שע'`;
    if (diffDays < 7) return `לפני ${diffDays} ימים`;
    return date.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" });
  } catch {
    return dateStr;
  }
}
