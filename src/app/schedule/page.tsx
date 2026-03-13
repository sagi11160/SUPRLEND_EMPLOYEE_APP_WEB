"use client";

import { useState, useEffect } from "react";
import { API_BASE } from "@/lib/api-config";

const HEBREW_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

const SHIFT_TYPE_LABELS: Record<string, string> = {
  MORNING: "בוקר 🌅",
  EVENING: "ערב 🌙",
  FULL_DAY: "יום מלא",
};

interface ShiftAssignment {
  shiftType: string;
  startAt: string;
  endAt: string;
  status: string;
  assignment: {
    facilityName: string | null;
    assignmentStatus: string;
    isAchmash: boolean;
  } | null;
}

interface DaySchedule {
  dayOfWeek: number;
  date: string;
  shifts: ShiftAssignment[];
}

interface ScheduleData {
  operatorName: string;
  weekStartDate: string;
  weekEndDate: string;
  schedule: DaySchedule[];
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "";
  try {
    const [, m, d] = dateStr.split("-");
    return `${d}/${m}`;
  } catch {
    return dateStr;
  }
}

function formatTime(isoStr: string): string {
  if (!isoStr) return "";
  try {
    return isoStr.match(/T(\d{2}:\d{2})/)?.[1] || "";
  } catch {
    return "";
  }
}

function formatWeekRange(start: string, end: string): string {
  if (!start || !end) return "";
  return `${formatDate(start)} - ${formatDate(end)}`;
}

export default function SchedulePage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ScheduleData | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (!token) {
      setError("חסר טוקן בקישור");
      setLoading(false);
      return;
    }

    async function fetchSchedule() {
      try {
        const res = await fetch(`${API_BASE}/api/schedule/${token}`);
        if (!res.ok) {
          const body = await res.json().catch(() => ({ error: "שגיאה" }));
          throw new Error(body.error || `שגיאה ${res.status}`);
        }
        const json = await res.json();
        setData(json);
      } catch (err: any) {
        setError(err.message || "שגיאה בטעינת הנתונים");
      } finally {
        setLoading(false);
      }
    }
    fetchSchedule();
  }, []);

  if (loading) {
    return (
      <div dir="rtl" className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-lg p-8 text-center">
          <div className="animate-spin w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-4" />
          <p className="text-gray-600 text-lg">טוען לוח שיבוצים...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div dir="rtl" className="min-h-screen bg-gradient-to-br from-red-50 to-orange-100 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-lg p-8 text-center max-w-md">
          <div className="text-5xl mb-4">⚠️</div>
          <h2 className="text-xl font-bold text-red-700 mb-2">שגיאה</h2>
          <p className="text-gray-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const hasAssignments = data.schedule.some(day =>
    day.shifts.some(s => s.assignment !== null)
  );

  return (
    <div dir="rtl" className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-6 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg p-6 mb-4 text-center">
          <div className="text-4xl mb-2">📋</div>
          <h1 className="text-2xl font-bold text-gray-800 mb-1">לוח שיבוצים שבועי</h1>
          <p className="text-lg text-blue-600 font-semibold">{data.operatorName}</p>
          {data.weekStartDate && data.weekEndDate && (
            <p className="text-sm text-gray-500 mt-1">
              שבוע {formatWeekRange(data.weekStartDate, data.weekEndDate)}
            </p>
          )}
        </div>

        {!hasAssignments ? (
          <div className="bg-white rounded-2xl shadow-lg p-8 text-center">
            <div className="text-4xl mb-3">📭</div>
            <p className="text-gray-600 text-lg">אין שיבוצים לשבוע זה</p>
          </div>
        ) : (
          /* Schedule Table */
          <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-blue-600 text-white">
                  <th className="py-3 px-3 text-right font-semibold">יום</th>
                  <th className="py-3 px-3 text-right font-semibold">תאריך</th>
                  <th className="py-3 px-3 text-right font-semibold">משמרת</th>
                  <th className="py-3 px-3 text-right font-semibold">שעות</th>
                  <th className="py-3 px-3 text-right font-semibold">מתקן</th>
                  <th className="py-3 px-3 text-right font-semibold">סטטוס</th>
                </tr>
              </thead>
              <tbody>
                {data.schedule.map((day, di) =>
                  day.shifts
                    .filter(s => s.assignment !== null)
                    .map((shift, si) => (
                      <tr
                        key={`${di}-${si}`}
                        className={`border-b border-gray-100 ${di % 2 === 0 ? "bg-gray-50" : "bg-white"} hover:bg-blue-50 transition-colors`}
                      >
                        <td className="py-3 px-3 font-medium text-gray-800">
                          יום {HEBREW_DAYS[day.dayOfWeek] || day.dayOfWeek}
                        </td>
                        <td className="py-3 px-3 text-gray-600">
                          {formatDate(day.date)}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                            shift.shiftType === "MORNING"
                              ? "bg-yellow-100 text-yellow-800"
                              : shift.shiftType === "EVENING"
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-gray-100 text-gray-800"
                          }`}>
                            {SHIFT_TYPE_LABELS[shift.shiftType] || shift.shiftType}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-gray-600 font-mono text-xs">
                          {formatTime(shift.startAt)} - {formatTime(shift.endAt)}
                        </td>
                        <td className="py-3 px-3 text-gray-800 font-medium">
                          {shift.assignment?.facilityName || "—"}
                          {shift.assignment?.isAchmash && (
                            <span className="mr-1 text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded-full">
                              אחמ״ש
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {shift.assignment?.assignmentStatus === "ASSIGNED" ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                              שובץ ✅
                            </span>
                          ) : shift.assignment?.assignmentStatus === "STANDBY" ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                              המתנה ⏳
                            </span>
                          ) : (
                            <span className="text-gray-400 text-xs">
                              {shift.assignment?.assignmentStatus || "—"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer */}
        <div className="text-center mt-4 text-xs text-gray-400">
          שופרלנד — מערכת ניהול משמרות
        </div>
      </div>
    </div>
  );
}
