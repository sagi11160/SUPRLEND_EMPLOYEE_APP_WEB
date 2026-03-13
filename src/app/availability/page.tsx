"use client";

import { useState, useEffect } from "react";
import { API_BASE } from "@/lib/api-config";

type AvailabilityChoice = "MORNING" | "EVENING" | "BOTH" | "UNAVAILABLE";

interface ShiftInfo {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  dayOfWeek: number;
  shiftType: string;
}

const HEBREW_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

const CHOICE_OPTIONS: { value: AvailabilityChoice; label: string; emoji: string; color: string }[] = [
  { value: "MORNING", label: "בוקר", emoji: "🌅", color: "bg-yellow-100 text-yellow-800 border-yellow-300" },
  { value: "EVENING", label: "ערב", emoji: "🌙", color: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  { value: "BOTH", label: "שניהם", emoji: "✅", color: "bg-green-100 text-green-800 border-green-300" },
  { value: "UNAVAILABLE", label: "לא זמין", emoji: "❌", color: "bg-red-100 text-red-800 border-red-300" },
];

/** Extract date string (DD/MM) from a shift's startAt for a given day */
function getDateForDay(shifts: ShiftInfo[], day: number): string {
  const shift = shifts.find(s => s.dayOfWeek === day);
  if (!shift?.startAt) return "";
  try {
    const [, m, d] = shift.startAt.split("T")[0].split("-");
    return `${d}/${m}`;
  } catch {
    return "";
  }
}

/** Extract time range (HH:MM-HH:MM) for a specific shift type on a given day */
function getShiftTimeRange(shifts: ShiftInfo[], day: number, type: string): string {
  const shift = shifts.find(s => s.dayOfWeek === day && s.shiftType === type);
  if (!shift) return "";
  try {
    const start = shift.startAt.match(/T(\d{2}:\d{2})/)?.[1] || "";
    const end = shift.endAt.match(/T(\d{2}:\d{2})/)?.[1] || "";
    return start && end ? `${start}-${end}` : "";
  } catch {
    return "";
  }
}

export default function AvailabilityPage() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [operatorName, setOperatorName] = useState("");
  const [weekDates, setWeekDates] = useState({ start: "", end: "" });
  const [shifts, setShifts] = useState<ShiftInfo[]>([]);
  const [responses, setResponses] = useState<Record<number, AvailabilityChoice>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);

  // Extract token from URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("token");
    if (t) {
      setToken(t);
    } else {
      setError("חסר טוקן בקישור");
      setLoading(false);
    }
  }, []);

  // Fetch form data
  useEffect(() => {
    if (!token) return;

    async function fetchData() {
      try {
        const res = await fetch(`${API_BASE}/api/availability/${token}`);
        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: "שגיאה" }));
          throw new Error(data.error || `שגיאה ${res.status}`);
        }
        const data = await res.json();

        if (data.alreadySubmitted) {
          setAlreadySubmitted(true);
          setOperatorName(data.operatorName || "");
        } else {
          setOperatorName(data.operatorName || "");
          setWeekDates({ start: data.weekStartDate, end: data.weekEndDate });
          setShifts(data.shifts || []);

          // Initialize all days as UNAVAILABLE
          const initial: Record<number, AvailabilityChoice> = {};
          for (let d = 0; d <= 6; d++) {
            initial[d] = "UNAVAILABLE";
          }
          setResponses(initial);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, [token]);

  // Submit responses
  async function handleSubmit() {
    if (!token) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/api/availability/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ responses }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "שגיאה" }));
        throw new Error(data.error || `שגיאה ${res.status}`);
      }

      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  // Get unique days from shifts
  const uniqueDays = Array.from(new Set(shifts.map(s => s.dayOfWeek))).sort();
  const hasMorningAndEvening = (day: number) => {
    const dayShifts = shifts.filter(s => s.dayOfWeek === day);
    return dayShifts.some(s => s.shiftType === "MORNING") && dayShifts.some(s => s.shiftType === "EVENING");
  };

  // Loading state
  if (loading) {
    return (
      <div dir="rtl" className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto"></div>
          <p className="mt-4 text-gray-600">טוען...</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error && !shifts.length) {
    return (
      <div dir="rtl" className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">😕</span>
          </div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">שגיאה</h1>
          <p className="text-gray-600">{error}</p>
        </div>
      </div>
    );
  }

  // Already submitted
  if (alreadySubmitted) {
    return (
      <div dir="rtl" className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">✅</span>
          </div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">כבר מולא!</h1>
          <p className="text-gray-600">
            {operatorName && `היי ${operatorName}, `}הזמינות שלך כבר נשלחה. תודה!
          </p>
        </div>
      </div>
    );
  }

  // Success state
  if (submitted) {
    return (
      <div dir="rtl" className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-sm w-full text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
            <span className="text-4xl">🎉</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">תודה רבה!</h1>
          <p className="text-gray-600 mb-4">
            {operatorName && `${operatorName}, `}הזמינות שלך נשמרה בהצלחה.
          </p>
          <p className="text-sm text-gray-500">
            תקבל הודעה כשהשיבוץ יאושר.
          </p>
        </div>
      </div>
    );
  }

  // Form
  return (
    <div dir="rtl" className="min-h-screen bg-gradient-to-b from-blue-50 to-gray-50">
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-lg mx-auto px-4 py-4">
          <h1 className="text-xl font-bold text-gray-900">טופס זמינות שבועי</h1>
          {operatorName && <p className="text-blue-600 font-medium">שלום {operatorName}</p>}
          {weekDates.start && (
            <p className="text-sm text-gray-500 mt-1">
              שבוע {new Date(weekDates.start).toLocaleDateString("he-IL")} - {new Date(weekDates.end).toLocaleDateString("he-IL")}
            </p>
          )}
        </div>
      </div>

      {/* Form Body */}
      <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
        <p className="text-sm text-gray-600 bg-blue-50 rounded-xl p-3 border border-blue-100">
          בחר את הזמינות שלך לכל יום. אם יש שתי משמרות (בוקר/ערב), בחר לאיזו משמרת אתה זמין.
        </p>

        {/* Day Cards */}
        {uniqueDays.map((day) => {
          const dayName = HEBREW_DAYS[day];
          const selected = responses[day];
          const hasTwo = hasMorningAndEvening(day);

          return (
            <div key={day} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-4 py-3 bg-gray-50 border-b border-gray-100">
                <h3 className="font-bold text-gray-900">
                  יום {dayName}{" "}
                  {getDateForDay(shifts, day) && (
                    <span className="font-normal text-gray-500 text-sm">{getDateForDay(shifts, day)}</span>
                  )}
                </h3>
                {hasTwo ? (
                  <div className="flex flex-col gap-0.5 mt-1">
                    <p className="text-xs text-gray-500">
                      🌅 בוקר {getShiftTimeRange(shifts, day, "MORNING")}
                    </p>
                    <p className="text-xs text-gray-500">
                      🌙 ערב {getShiftTimeRange(shifts, day, "EVENING")}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {shifts.find(s => s.dayOfWeek === day)?.shiftType === "MORNING"
                      ? `🌅 בוקר ${getShiftTimeRange(shifts, day, "MORNING")}`
                      : `🌙 ערב ${getShiftTimeRange(shifts, day, "EVENING")}`
                    }
                  </p>
                )}
              </div>

              <div className="p-3 grid grid-cols-2 gap-2">
                {CHOICE_OPTIONS.map((opt) => {
                  // Only show BOTH option if there are 2 shifts
                  if (opt.value === "BOTH" && !hasTwo) return null;
                  // If only one shift type, skip MORNING/EVENING individual options
                  if (!hasTwo && (opt.value === "MORNING" || opt.value === "EVENING")) {
                    // Show a single "available" option instead
                    if (opt.value === "MORNING") {
                      return (
                        <button
                          key="available"
                          className={`
                            flex items-center justify-center gap-2 py-3 px-3 rounded-xl border-2 text-sm font-medium transition-all
                            ${selected === "BOTH" || selected === "MORNING" || selected === "EVENING"
                              ? "bg-green-100 text-green-800 border-green-400 ring-2 ring-green-200"
                              : "border-gray-200 text-gray-600 hover:border-green-200 hover:bg-green-50"
                            }
                          `}
                          onClick={() => setResponses(prev => ({ ...prev, [day]: "BOTH" }))}
                        >
                          <span>✅</span>
                          <span>זמין</span>
                        </button>
                      );
                    }
                    return null; // Skip EVENING if no two shifts
                  }

                  const isSelected = selected === opt.value;

                  return (
                    <button
                      key={opt.value}
                      className={`
                        flex items-center justify-center gap-2 py-3 px-3 rounded-xl border-2 text-sm font-medium transition-all
                        ${isSelected
                          ? `${opt.color} ring-2 ring-offset-1`
                          : "border-gray-200 text-gray-600 hover:border-gray-300"
                        }
                      `}
                      onClick={() => setResponses(prev => ({ ...prev, [day]: opt.value }))}
                    >
                      <span>{opt.emoji}</span>
                      <span>
                        {opt.label}
                        {hasTwo && (opt.value === "MORNING" || opt.value === "EVENING") && (
                          <span className="block text-[10px] opacity-75">
                            {getShiftTimeRange(shifts, day, opt.value)}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {/* Submit */}
        <button
          className="w-full py-4 bg-blue-600 text-white rounded-xl font-bold text-lg shadow-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={handleSubmit}
          disabled={submitting}
        >
          {submitting ? (
            <span className="flex items-center justify-center gap-2">
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
              שולח...
            </span>
          ) : (
            "שלח זמינות"
          )}
        </button>

        <p className="text-xs text-center text-gray-400 pb-8">
          Superlend Employee App
        </p>
      </div>
    </div>
  );
}
