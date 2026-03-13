"use client";

import { useState, useCallback } from "react";
import { API_BASE } from "@/lib/api-config";

const HEBREW_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

type StepStatus = "idle" | "loading" | "done" | "error";

interface StepState {
  status: StepStatus;
  data: any;
  error: string | null;
}

interface ShiftInfo {
  id: string;
  title: string;
  status: string;
  dayOfWeek: number;
  shiftType: string;
  startAt: string;
  endAt: string;
  responses?: { yes: number; no: number; pending: number };
  assignments?: { assigned: number; standby: number };
}

interface TokenInfo {
  operatorId: string;
  token: string;
  name: string;
  phone: string;
  link: string;
}

const initialStep: StepState = { status: "idle", data: null, error: null };

export function TestFlowPanel() {
  const [weeklyScheduleId, setWeeklyScheduleId] = useState<string | null>(null);
  const [step1, setStep1] = useState<StepState>(initialStep);
  const [step2, setStep2] = useState<StepState>(initialStep);
  const [step3, setStep3] = useState<StepState>(initialStep);
  const [step4, setStep4] = useState<StepState>(initialStep);
  const [step5, setStep5] = useState<StepState>(initialStep);
  const [flowStatus, setFlowStatus] = useState<any>(null);
  const [simulationMode, setSimulationMode] = useState<"all_available" | "random">("all_available");
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [showTokens, setShowTokens] = useState(false);
  const [sendWhatsApp, setSendWhatsApp] = useState(true);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [runAllStep, setRunAllStep] = useState(0);
  const [morningStart, setMorningStart] = useState("07:00");
  const [morningEnd, setMorningEnd] = useState("15:00");
  const [eveningStart, setEveningStart] = useState("15:00");
  const [eveningEnd, setEveningEnd] = useState("23:00");

  const callApi = useCallback(async (
    path: string,
    method: string,
    body?: any,
  ): Promise<any> => {
    const opts: RequestInit = {
      method,
      headers: { "Content-Type": "application/json" },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${API_BASE}${path}`, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `שגיאה ${res.status}`);
    return data;
  }, []);

  const refreshStatus = useCallback(async (wsId: string) => {
    try {
      const data = await callApi(`/api/test-flow/status/${wsId}`, "GET");
      setFlowStatus(data);
    } catch {
      // ignore
    }
  }, [callApi]);

  // Step 1: Create shifts — returns wsId on success
  const handleCreateShifts = async (): Promise<string | null> => {
    setStep1({ status: "loading", data: null, error: null });
    try {
      const data = await callApi("/api/test-flow/create-shifts", "POST", {
        morningStart, morningEnd, eveningStart, eveningEnd,
      });
      setWeeklyScheduleId(data.weeklyScheduleId);
      setStep1({ status: "done", data, error: null });
      await refreshStatus(data.weeklyScheduleId);
      return data.weeklyScheduleId;
    } catch (err: any) {
      setStep1({ status: "error", data: null, error: err.message });
      return null;
    }
  };

  // Step 2: Send availability (optionally with WhatsApp)
  const handleSendAvailability = async (wsId?: string): Promise<boolean> => {
    const id = wsId || weeklyScheduleId;
    if (!id) return false;
    setStep2({ status: "loading", data: null, error: null });
    try {
      const data = await callApi(`/api/test-flow/send-availability/${id}`, "POST", { sendWhatsApp });
      setTokens(data.tokens || []);
      setStep2({ status: "done", data, error: null });
      await refreshStatus(id);
      return true;
    } catch (err: any) {
      setStep2({ status: "error", data: null, error: err.message });
      return false;
    }
  };

  // Step 3: Simulate responses
  const handleSimulateResponses = async (wsId?: string): Promise<boolean> => {
    const id = wsId || weeklyScheduleId;
    if (!id) return false;
    setStep3({ status: "loading", data: null, error: null });
    try {
      const data = await callApi(`/api/test-flow/simulate-responses/${id}`, "POST", { mode: simulationMode });
      setStep3({ status: "done", data, error: null });
      await refreshStatus(id);
      return true;
    } catch (err: any) {
      setStep3({ status: "error", data: null, error: err.message });
      return false;
    }
  };

  // Step 4: Run assignment
  const handleRunAssignment = async (wsId?: string): Promise<boolean> => {
    const id = wsId || weeklyScheduleId;
    if (!id) return false;
    setStep4({ status: "loading", data: null, error: null });
    try {
      const data = await callApi(`/api/test-flow/run-assignment/${id}`, "POST");
      setStep4({ status: "done", data, error: null });
      await refreshStatus(id);
      return true;
    } catch (err: any) {
      setStep4({ status: "error", data: null, error: err.message });
      return false;
    }
  };

  // Step 5: Approve
  const handleApprove = async (wsId?: string): Promise<boolean> => {
    const id = wsId || weeklyScheduleId;
    if (!id) return false;
    setStep5({ status: "loading", data: null, error: null });
    try {
      const data = await callApi(`/api/test-flow/approve/${id}`, "POST");
      setStep5({ status: "done", data, error: null });
      await refreshStatus(id);
      return true;
    } catch (err: any) {
      setStep5({ status: "error", data: null, error: err.message });
      return false;
    }
  };

  // Run all steps sequentially
  const handleRunAll = async () => {
    setIsRunningAll(true);
    setStep1(initialStep);
    setStep2(initialStep);
    setStep3(initialStep);
    setStep4(initialStep);
    setStep5(initialStep);
    setFlowStatus(null);
    setTokens([]);
    setWeeklyScheduleId(null);

    try {
      setRunAllStep(1);
      const wsId = await handleCreateShifts();
      if (!wsId) return;

      setRunAllStep(2);
      if (!(await handleSendAvailability(wsId))) return;

      setRunAllStep(3);
      if (!(await handleSimulateResponses(wsId))) return;

      setRunAllStep(4);
      if (!(await handleRunAssignment(wsId))) return;

      setRunAllStep(5);
      await handleApprove(wsId);
    } finally {
      setIsRunningAll(false);
      setRunAllStep(0);
    }
  };

  // Cleanup
  const handleCleanup = async () => {
    if (!weeklyScheduleId) return;
    if (!confirm("למחוק את כל הנתונים של הטסט?")) return;
    try {
      await callApi(`/api/test-flow/cleanup/${weeklyScheduleId}`, "DELETE");
      setWeeklyScheduleId(null);
      setStep1(initialStep);
      setStep2(initialStep);
      setStep3(initialStep);
      setStep4(initialStep);
      setStep5(initialStep);
      setFlowStatus(null);
      setTokens([]);
    } catch (err: any) {
      alert(`שגיאה: ${err.message}`);
    }
  };

  const getStepIcon = (step: StepState) => {
    if (step.status === "loading") return "⏳";
    if (step.status === "done") return "✅";
    if (step.status === "error") return "❌";
    return "⬜";
  };

  const getStepColor = (step: StepState) => {
    if (step.status === "loading") return "border-blue-400 bg-blue-50";
    if (step.status === "done") return "border-green-400 bg-green-50";
    if (step.status === "error") return "border-red-400 bg-red-50";
    return "border-gray-200 bg-white";
  };

  const formatTime = (isoStr: string) => {
    if (!isoStr) return "";
    const match = isoStr.match(/T(\d{2}:\d{2})/);
    return match ? match[1] : "";
  };

  const formatDate = (isoStr: string) => {
    if (!isoStr) return "";
    const parts = isoStr.split("T")[0]?.split("-");
    if (!parts || parts.length !== 3) return isoStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="card">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-900">מסך טסט - תהליך שיבוץ מקצה לקצה</h2>
            <p className="text-sm text-gray-500 mt-1">
              בדיקת כל השלבים ללא המתנות זמן ו-WhatsApp
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleRunAll}
              disabled={isRunningAll}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-l from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isRunningAll ? `שלב ${runAllStep} מתוך 5...` : "הרץ הכל"}
            </button>
            {weeklyScheduleId && !isRunningAll && (
              <button
                onClick={handleCleanup}
                className="px-4 py-2 rounded-xl text-sm font-medium text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors"
              >
                נקה ואתחל
              </button>
            )}
          </div>
        </div>

        {isRunningAll && (
          <div className="mt-3 flex items-center gap-3 px-3 py-2 rounded-xl bg-blue-50 border border-blue-200">
            <span className="animate-spin text-blue-600">&#9696;</span>
            <span className="text-sm font-medium text-blue-700">
              מריץ תהליך מלא - שלב {runAllStep} מתוך 5
            </span>
            <div className="flex-1 bg-blue-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-blue-600 h-full rounded-full transition-all duration-500"
                style={{ width: `${(runAllStep / 5) * 100}%` }}
              />
            </div>
          </div>
        )}

        {weeklyScheduleId && (
          <div className="mt-3 flex items-center gap-3 px-3 py-2 rounded-xl bg-gray-50 border border-gray-200">
            <span className="text-xs text-gray-500">לוח שבועי:</span>
            <code className="text-xs font-mono text-gray-700">{weeklyScheduleId}</code>
            {flowStatus?.weekStartDate && (
              <span className="text-xs text-blue-600 font-medium">
                {formatDate(flowStatus.weekStartDate)} - {formatDate(flowStatus.weekEndDate)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Steps */}
      <div className="space-y-4">
        {/* Step 1: Create Shifts */}
        <div className={`card border-2 ${getStepColor(step1)} transition-colors`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{getStepIcon(step1)}</span>
              <div>
                <h3 className="font-bold text-gray-900">שלב 1: יצירת משמרות שבועיות</h3>
                <p className="text-sm text-gray-500">יוצר משמרות בוקר + ערב לכל יום (ראשון-שבת)</p>
              </div>
            </div>
            <button
              onClick={() => handleCreateShifts()}
              disabled={step1.status === "loading" || isRunningAll}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {step1.status === "loading" ? "יוצר..." : "צור משמרות"}
            </button>
          </div>

          {step1.status === "idle" && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2">
                <div className="text-xs font-medium text-yellow-700 mb-1.5">🌅 בוקר</div>
                <div className="flex items-center gap-2">
                  <input type="time" value={morningStart} onChange={e => setMorningStart(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1 bg-white w-24" />
                  <span className="text-gray-400">-</span>
                  <input type="time" value={morningEnd} onChange={e => setMorningEnd(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1 bg-white w-24" />
                </div>
              </div>
              <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                <div className="text-xs font-medium text-indigo-700 mb-1.5">🌙 ערב</div>
                <div className="flex items-center gap-2">
                  <input type="time" value={eveningStart} onChange={e => setEveningStart(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1 bg-white w-24" />
                  <span className="text-gray-400">-</span>
                  <input type="time" value={eveningEnd} onChange={e => setEveningEnd(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1 bg-white w-24" />
                </div>
              </div>
            </div>
          )}

          {step1.error && (
            <div className="mt-3 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{step1.error}</div>
          )}

          {step1.data && (
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                <div className="text-xs text-gray-500">ימים</div>
                <div className="text-lg font-bold text-gray-900">{Math.ceil((step1.data.shiftIds?.length || 0) / 2)}</div>
              </div>
              <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                <div className="text-xs text-gray-500">תחילה</div>
                <div className="text-sm font-medium text-gray-700">{formatDate(step1.data.weekStartDate)}</div>
              </div>
              <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                <div className="text-xs text-gray-500">סיום</div>
                <div className="text-sm font-medium text-gray-700">{formatDate(step1.data.weekEndDate)}</div>
              </div>
              {step1.data.skippedDays?.length > 0 && (
                <div className="col-span-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <span className="text-sm text-amber-700">
                    ימים שדולגו (כבר קיימות משמרות): {step1.data.skippedDays.map((d: number) => HEBREW_DAYS[d]).join(", ")}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Send Availability */}
        <div className={`card border-2 ${getStepColor(step2)} transition-colors`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{getStepIcon(step2)}</span>
              <div>
                <h3 className="font-bold text-gray-900">שלב 2: שליחת טפסי זמינות</h3>
                <p className="text-sm text-gray-500">יוצר טוקנים וקישורי טופס</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sendWhatsApp}
                  onChange={(e) => setSendWhatsApp(e.target.checked)}
                  disabled={isRunningAll}
                  className="w-4 h-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                />
                <span className="text-sm text-gray-700">שלח את הטופס גם ב-WhatsApp</span>
              </label>
              <button
                onClick={() => handleSendAvailability()}
                disabled={!weeklyScheduleId || step2.status === "loading" || step1.status !== "done" || isRunningAll}
                className="btn-primary text-sm disabled:opacity-50"
              >
                {step2.status === "loading" ? "שולח..." : "שלח טפסים"}
              </button>
            </div>
          </div>

          {!sendWhatsApp && (
            <div className="mt-3 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              שליחת WhatsApp כבויה כרגע — ייווצרו טוקנים וקישורים בלבד ללא הודעה לעובדים.
            </div>
          )}

          {step2.error && (
            <div className="mt-3 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{step2.error}</div>
          )}

          {step2.data && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                  <div className="text-xs text-gray-500">טוקנים</div>
                  <div className="text-lg font-bold text-gray-900">{step2.data.tokensCreated}</div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                  <div className="text-xs text-gray-500">operatorShifts</div>
                  <div className="text-lg font-bold text-gray-900">{step2.data.osCreated}</div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                  <div className="text-xs text-gray-500">משמרות הועברו</div>
                  <div className="text-lg font-bold text-gray-900">{step2.data.transitioned}</div>
                </div>
              </div>

              {/* WhatsApp stats */}
              {sendWhatsApp && (
                <div className={`${step2.data.whatsappErrors?.length ? "bg-amber-50 border-amber-200" : "bg-green-50 border-green-200"} border rounded-lg px-3 py-2`}>
                  <span className={`text-sm font-medium ${step2.data.whatsappErrors?.length ? "text-amber-700" : "text-green-700"}`}>
                    WhatsApp: {step2.data.whatsappSent || 0} נשלחו
                  </span>
                  {step2.data.whatsappErrors?.length > 0 && (
                    <span className="text-sm text-red-600 mr-2">
                      ({step2.data.whatsappErrors.length} שגיאות)
                    </span>
                  )}
                </div>
              )}

              {/* Show/hide tokens with form links */}
              {tokens.length > 0 && (
                <div>
                  <button
                    onClick={() => setShowTokens(!showTokens)}
                    className="text-sm text-blue-600 hover:text-blue-700 font-medium"
                  >
                    {showTokens ? "הסתר קישורי טפסים" : `הצג קישורי טפסים (${tokens.length})`}
                  </button>

                  {showTokens && (
                    <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100">
                      {tokens.map((t) => (
                        <div key={t.token} className="flex items-center justify-between px-3 py-2 hover:bg-gray-50">
                          <div>
                            <span className="text-sm font-medium text-gray-800">{t.name}</span>
                            <span className="text-xs text-gray-400 mr-2">{t.phone}</span>
                          </div>
                          <a
                            href={t.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:text-blue-700 underline"
                          >
                            פתח טופס
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 3: Simulate Responses */}
        <div className={`card border-2 ${getStepColor(step3)} transition-colors`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{getStepIcon(step3)}</span>
              <div>
                <h3 className="font-bold text-gray-900">שלב 3: סימולציית תשובות עובדים</h3>
                <p className="text-sm text-gray-500">מסמן אוטומטית את הזמינות של כל העובדים</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={simulationMode}
                onChange={(e) => setSimulationMode(e.target.value as "all_available" | "random")}
                className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
              >
                <option value="all_available">כולם זמינים</option>
                <option value="random">רנדומלי (70% זמינים)</option>
              </select>
              <button
                onClick={() => handleSimulateResponses()}
                disabled={!weeklyScheduleId || step3.status === "loading" || step2.status !== "done" || isRunningAll}
                className="btn-primary text-sm disabled:opacity-50"
              >
                {step3.status === "loading" ? "מסמלץ..." : "הרץ סימולציה"}
              </button>
            </div>
          </div>

          {step3.error && (
            <div className="mt-3 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{step3.error}</div>
          )}

          {step3.data && (
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="bg-white rounded-lg px-3 py-2 border border-green-200">
                <div className="text-xs text-gray-500">אישרו</div>
                <div className="text-lg font-bold text-green-600">{step3.data.yesCount}</div>
              </div>
              <div className="bg-white rounded-lg px-3 py-2 border border-red-200">
                <div className="text-xs text-gray-500">סירבו</div>
                <div className="text-lg font-bold text-red-600">{step3.data.noCount}</div>
              </div>
              <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                <div className="text-xs text-gray-500">סה"כ עודכנו</div>
                <div className="text-lg font-bold text-gray-900">{step3.data.updated}</div>
              </div>
            </div>
          )}
        </div>

        {/* Step 4: Auto-Assignment */}
        <div className={`card border-2 ${getStepColor(step4)} transition-colors`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{getStepIcon(step4)}</span>
              <div>
                <h3 className="font-bold text-gray-900">שלב 4: שיבוץ אוטומטי</h3>
                <p className="text-sm text-gray-500">מריץ את אלגוריתם השיבוץ לכל המשמרות</p>
              </div>
            </div>
            <button
              onClick={() => handleRunAssignment()}
              disabled={!weeklyScheduleId || step4.status === "loading" || step3.status !== "done" || isRunningAll}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {step4.status === "loading" ? "משבץ..." : "הרץ שיבוץ"}
            </button>
          </div>

          {step4.error && (
            <div className="mt-3 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{step4.error}</div>
          )}

          {step4.data && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-white rounded-lg px-3 py-2 border border-blue-200">
                  <div className="text-xs text-gray-500">שובצו</div>
                  <div className="text-lg font-bold text-blue-600">{step4.data.totalAssigned}</div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-amber-200">
                  <div className="text-xs text-gray-500">המתנה</div>
                  <div className="text-lg font-bold text-amber-600">{step4.data.totalStandby}</div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                  <div className="text-xs text-gray-500">משמרות</div>
                  <div className="text-lg font-bold text-gray-900">{step4.data.shiftsProcessed}</div>
                </div>
              </div>

              {/* Per-shift results */}
              {step4.data.results && step4.data.results.length > 0 && (
                <div className="rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-60 overflow-y-auto">
                  {step4.data.results.map((r: any) => (
                    <div key={r.shiftId} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="font-medium text-gray-800">{r.title}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-blue-600">{r.assigned} שובצו</span>
                        <span className="text-amber-600">{r.standby} המתנה</span>
                        {r.violations?.length > 0 && (
                          <span className="text-red-500 text-xs">{r.violations.length} הפרות</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 5: Approve */}
        <div className={`card border-2 ${getStepColor(step5)} transition-colors`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{getStepIcon(step5)}</span>
              <div>
                <h3 className="font-bold text-gray-900">שלב 5: אישור משמרות</h3>
                <p className="text-sm text-gray-500">מאשר את כל המשמרות (ללא שליחת הודעות WhatsApp)</p>
              </div>
            </div>
            <button
              onClick={() => handleApprove()}
              disabled={!weeklyScheduleId || step5.status === "loading" || step4.status !== "done" || isRunningAll}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {step5.status === "loading" ? "מאשר..." : "אשר משמרות"}
            </button>
          </div>

          {step5.error && (
            <div className="mt-3 text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{step5.error}</div>
          )}

          {step5.data && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="bg-white rounded-lg px-3 py-2 border border-green-200">
                <div className="text-xs text-gray-500">אושרו</div>
                <div className="text-lg font-bold text-green-600">{step5.data.approved}</div>
              </div>
              <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
                <div className="text-xs text-gray-500">דולגו</div>
                <div className="text-lg font-bold text-gray-500">{step5.data.skipped}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Status Overview — grouped by day */}
      {flowStatus && flowStatus.shifts?.length > 0 && (
        <div className="card">
          <h3 className="font-bold text-gray-900 mb-3">סטטוס משמרות</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right border-b border-gray-200">
                  <th className="py-2 px-3 font-medium text-gray-500">יום</th>
                  <th className="py-2 px-3 font-medium text-gray-500">שעות</th>
                  <th className="py-2 px-3 font-medium text-gray-500">סטטוס</th>
                  <th className="py-2 px-3 font-medium text-gray-500">אישרו</th>
                  <th className="py-2 px-3 font-medium text-gray-500">סירבו</th>
                  <th className="py-2 px-3 font-medium text-gray-500">ממתינים</th>
                  <th className="py-2 px-3 font-medium text-gray-500">שובצו</th>
                  <th className="py-2 px-3 font-medium text-gray-500">המתנה</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {groupShiftsByDay(flowStatus.shifts).map((day) => (
                  <tr key={day.dayOfWeek} className="hover:bg-gray-50">
                    <td className="py-2.5 px-3">
                      <span className="font-bold text-gray-900">{HEBREW_DAYS[day.dayOfWeek]}</span>
                      <span className="text-gray-400 text-xs mr-1">{day.date}</span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-gray-600">
                      <div className="flex flex-col gap-0.5">
                        {day.morning && <span>🌅 {day.morning.hours}</span>}
                        {day.evening && <span>🌙 {day.evening.hours}</span>}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={day.status} />
                    </td>
                    <td className="py-2.5 px-3 text-green-600 font-medium">{day.responses.yes}</td>
                    <td className="py-2.5 px-3 text-red-600 font-medium">{day.responses.no}</td>
                    <td className="py-2.5 px-3 text-gray-400">{day.responses.pending}</td>
                    <td className="py-2.5 px-3 text-blue-600 font-medium">{day.assignments.assigned}</td>
                    <td className="py-2.5 px-3 text-amber-600">{day.assignments.standby}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {flowStatus.tokens && (
            <div className="mt-4 flex items-center gap-4 px-3 py-2 bg-gray-50 rounded-lg">
              <span className="text-sm text-gray-500">טוקנים:</span>
              <span className="text-sm font-medium text-green-600">{flowStatus.tokens.submitted} מולאו</span>
              <span className="text-sm text-gray-400">|</span>
              <span className="text-sm font-medium text-amber-600">{flowStatus.tokens.pending} ממתינים</span>
              <span className="text-sm text-gray-400">|</span>
              <span className="text-sm text-gray-600">סה"כ {flowStatus.tokens.total}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface DayGroup {
  dayOfWeek: number;
  date: string;
  status: string;
  morning: { hours: string } | null;
  evening: { hours: string } | null;
  responses: { yes: number; no: number; pending: number };
  assignments: { assigned: number; standby: number };
}

function groupShiftsByDay(shifts: ShiftInfo[]): DayGroup[] {
  const byDay = new Map<number, ShiftInfo[]>();
  for (const s of shifts) {
    const arr = byDay.get(s.dayOfWeek) || [];
    arr.push(s);
    byDay.set(s.dayOfWeek, arr);
  }

  const formatT = (iso: string) => iso?.match(/T(\d{2}:\d{2})/)?.[1] || "";
  const formatD = (iso: string) => {
    const parts = iso?.split("T")[0]?.split("-");
    return parts?.length === 3 ? `${parts[2]}/${parts[1]}` : "";
  };

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a - b)
    .map(([dayOfWeek, dayShifts]) => {
      const morning = dayShifts.find(s => s.shiftType === "MORNING");
      const evening = dayShifts.find(s => s.shiftType === "EVENING");
      const first = morning || evening;

      // Use max responses (per-day, not sum of morning+evening since same operators)
      const maxResponses = {
        yes: Math.max(...dayShifts.map(s => s.responses?.yes || 0)),
        no: Math.max(...dayShifts.map(s => s.responses?.no || 0)),
        pending: Math.max(...dayShifts.map(s => s.responses?.pending || 0)),
      };

      // Sum assignments across morning+evening
      const totalAssignments = {
        assigned: dayShifts.reduce((sum, s) => sum + (s.assignments?.assigned || 0), 0),
        standby: dayShifts.reduce((sum, s) => sum + (s.assignments?.standby || 0), 0),
      };

      // Show worst status (DRAFT < AVAILABILITY_OPEN < PENDING_APPROVAL < PUBLISHED)
      const statusPriority: Record<string, number> = { DRAFT: 0, AVAILABILITY_OPEN: 1, PENDING_APPROVAL: 2, PUBLISHED: 3, IN_PROGRESS: 4, COMPLETED: 5 };
      const minStatus = dayShifts.reduce((min, s) => {
        return (statusPriority[s.status] ?? 0) < (statusPriority[min] ?? 0) ? s.status : min;
      }, dayShifts[0]?.status || "DRAFT");

      return {
        dayOfWeek,
        date: formatD(first?.startAt || ""),
        status: minStatus,
        morning: morning ? { hours: `${formatT(morning.startAt)}-${formatT(morning.endAt)}` } : null,
        evening: evening ? { hours: `${formatT(evening.startAt)}-${formatT(evening.endAt)}` } : null,
        responses: maxResponses,
        assignments: totalAssignments,
      };
    });
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    DRAFT: "bg-gray-100 text-gray-600",
    AVAILABILITY_OPEN: "bg-blue-100 text-blue-700",
    PENDING_APPROVAL: "bg-amber-100 text-amber-700",
    PUBLISHED: "bg-green-100 text-green-700",
    IN_PROGRESS: "bg-purple-100 text-purple-700",
    COMPLETED: "bg-emerald-100 text-emerald-700",
    CANCELED: "bg-red-100 text-red-700",
  };

  const labels: Record<string, string> = {
    DRAFT: "טיוטה",
    AVAILABILITY_OPEN: "זמינות פתוחה",
    PENDING_APPROVAL: "ממתין לאישור",
    PUBLISHED: "פורסם",
    IN_PROGRESS: "פעיל",
    COMPLETED: "הושלם",
    CANCELED: "בוטל",
  };

  return (
    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${styles[status] || "bg-gray-100 text-gray-600"}`}>
      {labels[status] || status}
    </span>
  );
}
