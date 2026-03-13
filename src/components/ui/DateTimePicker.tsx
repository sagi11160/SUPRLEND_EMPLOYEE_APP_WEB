"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ─── Hebrew locale data ─── */
const HE_MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];
const HE_DAYS_SHORT = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];

/* ─── Helpers ─── */
function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

/** Convert "YYYY-MM-DDThh:mm" → { year, month, day, hour, minute } or null */
function parseDatetimeLocal(value: string): { year: number; month: number; day: number; hour: number; minute: number } | null {
  if (!value) return null;
  const [datePart, timePart] = value.split("T");
  if (!datePart) return null;
  const [y, m, d] = datePart.split("-").map(Number);
  const [h, min] = (timePart ?? "00:00").split(":").map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
  return { year: y, month: m - 1, day: d, hour: h ?? 0, minute: min ?? 0 };
}

/** Compose back to "YYYY-MM-DDThh:mm" */
function toDatetimeLocal(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

/* ═══════════════════════════════════════════════════════
   DateTimePicker
   ═══════════════════════════════════════════════════════ */
interface DateTimePickerProps {
  value: string; // "YYYY-MM-DDThh:mm"
  onChange: (value: string) => void;
  label?: string;
  hint?: string;
  required?: boolean;
}

export function DateTimePicker({ value, onChange, label, hint, required }: DateTimePickerProps) {
  const parsed = parseDatetimeLocal(value);
  const today = new Date();

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth());
  const [selectedDay, setSelectedDay] = useState(parsed?.day ?? 0);
  const [hour, setHour] = useState(parsed?.hour ?? 7);
  const [minute, setMinute] = useState(parsed?.minute ?? 0);

  const containerRef = useRef<HTMLDivElement>(null);

  // Sync external value changes
  useEffect(() => {
    const p = parseDatetimeLocal(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
      setSelectedDay(p.day);
      setHour(p.hour);
      setMinute(p.minute);
    }
  }, [value]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  /* ─── Calendar grid ─── */
  const calendarGrid = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun
    const total = daysInMonth(viewYear, viewMonth);
    const rows: (number | null)[][] = [];
    let row: (number | null)[] = [];

    // Leading empty cells
    for (let i = 0; i < firstDay; i++) row.push(null);
    for (let d = 1; d <= total; d++) {
      row.push(d);
      if (row.length === 7) {
        rows.push(row);
        row = [];
      }
    }
    if (row.length > 0) {
      while (row.length < 7) row.push(null);
      rows.push(row);
    }
    return rows;
  }, [viewYear, viewMonth]);

  const isToday = useCallback(
    (day: number) => day === today.getDate() && viewMonth === today.getMonth() && viewYear === today.getFullYear(),
    [viewMonth, viewYear]
  );

  const isSelected = useCallback(
    (day: number) => day === selectedDay && viewMonth === (parsed?.month ?? -1) && viewYear === (parsed?.year ?? -1),
    [selectedDay, viewMonth, viewYear, parsed]
  );

  /* ─── Emit value ─── */
  function emitChange(day: number, h: number, m: number) {
    onChange(toDatetimeLocal(viewYear, viewMonth, day, h, m));
  }

  function handleDayClick(day: number) {
    setSelectedDay(day);
    emitChange(day, hour, minute);
  }

  function handleHourChange(h: number) {
    setHour(h);
    if (selectedDay > 0) emitChange(selectedDay, h, minute);
  }

  function handleMinuteChange(m: number) {
    setMinute(m);
    if (selectedDay > 0) emitChange(selectedDay, hour, m);
  }

  function prevMonth() {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1); }
    else setViewMonth(m => m - 1);
  }

  function nextMonth() {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1); }
    else setViewMonth(m => m + 1);
  }

  /* ─── Display value ─── */
  const displayValue = parsed
    ? `${pad2(parsed.day)}/${pad2(parsed.month + 1)}/${parsed.year}  ${pad2(parsed.hour)}:${pad2(parsed.minute)}`
    : "";

  return (
    <div className="space-y-1.5" ref={containerRef}>
      {label && (
        <label className="text-sm font-medium text-gray-700">
          {label} {required && <span className="text-red-400">*</span>}
        </label>
      )}

      {/* Trigger Input */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`
          w-full flex items-center justify-between gap-2
          rounded-xl border bg-white px-4 py-2.5 text-sm text-right
          transition-all duration-150 cursor-pointer
          ${open
            ? "border-brand-400 ring-2 ring-brand-100 shadow-sm"
            : "border-gray-200 hover:border-gray-300 shadow-soft-xs"
          }
          ${!displayValue ? "text-gray-400" : "text-gray-900"}
        `}
      >
        <div className="flex items-center gap-2.5">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={open ? "text-brand-500" : "text-gray-400"}>
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
          <span>{displayValue || "בחר תאריך ושעה"}</span>
        </div>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {hint && <p className="text-xs text-gray-500">{hint}</p>}

      {/* Dropdown Panel */}
      {open && (
        <div className="relative z-50">
          <div className="absolute top-1 left-0 right-0 bg-white rounded-2xl border border-gray-200 shadow-soft-xl p-4 space-y-4 scale-in">

            {/* ── Month Navigation ── */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={nextMonth}
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <span className="font-bold text-sm text-gray-900">
                {HE_MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={prevMonth}
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </div>

            {/* ── Day Headers ── */}
            <div className="grid grid-cols-7 gap-0.5">
              {HE_DAYS_SHORT.map((d) => (
                <div key={d} className="text-center text-[11px] font-semibold text-gray-400 py-1">
                  {d}
                </div>
              ))}
            </div>

            {/* ── Calendar Days ── */}
            <div className="grid grid-cols-7 gap-0.5">
              {calendarGrid.flat().map((day, i) => {
                if (day === null) return <div key={`e${i}`} />;
                const sel = isSelected(day);
                const tod = isToday(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => handleDayClick(day)}
                    className={`
                      w-9 h-9 rounded-lg text-sm font-medium flex items-center justify-center
                      transition-all duration-100 mx-auto
                      ${sel
                        ? "bg-brand-600 text-white shadow-sm"
                        : tod
                          ? "bg-brand-50 text-brand-700 font-bold ring-1 ring-brand-200"
                          : "text-gray-700 hover:bg-gray-100"
                      }
                    `}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            {/* ── Time Selector ── */}
            <div className="flex items-center gap-3 pt-3 border-t border-gray-100">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-gray-400 flex-shrink-0">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 6v6l4 2" />
              </svg>
              <span className="text-xs font-medium text-gray-500 flex-shrink-0">שעה:</span>

              <div className="flex items-center gap-1.5 flex-1">
                {/* Minute */}
                <select
                  value={minute}
                  onChange={(e) => handleMinuteChange(Number(e.target.value))}
                  className="
                    flex-1 rounded-lg border border-gray-200 bg-white px-2 py-2
                    text-center text-sm font-semibold text-gray-900
                    focus:border-brand-400 focus:ring-2 focus:ring-brand-100 outline-none
                    cursor-pointer appearance-none
                  "
                >
                  {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
                    <option key={m} value={m}>{pad2(m)}</option>
                  ))}
                </select>

                <span className="text-lg font-bold text-gray-400">:</span>

                {/* Hour */}
                <select
                  value={hour}
                  onChange={(e) => handleHourChange(Number(e.target.value))}
                  className="
                    flex-1 rounded-lg border border-gray-200 bg-white px-2 py-2
                    text-center text-sm font-semibold text-gray-900
                    focus:border-brand-400 focus:ring-2 focus:ring-brand-100 outline-none
                    cursor-pointer appearance-none
                  "
                >
                  {Array.from({ length: 24 }, (_, i) => i).map((h) => (
                    <option key={h} value={h}>{pad2(h)}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* ── Actions ── */}
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewYear(now.getFullYear());
                  setViewMonth(now.getMonth());
                  setSelectedDay(now.getDate());
                  setHour(now.getHours());
                  setMinute(Math.floor(now.getMinutes() / 5) * 5);
                  emitChange(now.getDate(), now.getHours(), Math.floor(now.getMinutes() / 5) * 5);
                }}
                className="text-xs font-medium text-brand-600 hover:text-brand-700 transition-colors"
              >
                עכשיו
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-primary text-xs px-4 py-1.5"
              >
                אישור
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
