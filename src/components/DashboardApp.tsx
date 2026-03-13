"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase-client";
import type { Assignment, CertLevel, Facility, Operator, OperatorShift, Shift } from "@/types/domain";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { OperatorsPanel } from "./operators/OperatorsPanel";
import { SchedulingBoardPanel } from "./scheduling/SchedulingBoardPanel";
import { AttendancePanel } from "./attendance/AttendancePanel";
import { SettingsPanel } from "./settings/SettingsPanel";
import { WorkOrderPanel } from "./work-order/WorkOrderPanel";
import { KpiPanel } from "./kpi/KpiPanel";
import { ShiftsPanel } from "./shifts/ShiftsPanel";
import { FacilitiesPanel } from "./facilities/FacilitiesPanel";
import { MessagesPanelNew } from "./messages/MessagesPanelNew";
import { WhatsAppPanel } from "./whatsapp/WhatsAppPanel";
import { UsersPanel } from "./users/UsersPanel";
import { MessageTrackingPanel } from "./message-tracking/MessageTrackingPanel";
import { TestFlowPanel } from "./test-flow/TestFlowPanel";
import { API_BASE } from "@/lib/api-config";
import { useSystemCustomization } from "@/hooks/useSystemCustomization";

type TabKey =
  | "shifts"
  | "operators"
  | "facilities"
  | "board"
  | "attendance"
  | "settings"
  | "messages"
  | "messageTracking"
  | "whatsapp"
  | "workorder"
  | "kpi"
  | "users"
  | "testFlow";

// Static tab metadata (icons, groups) — labels come from systemCustomization
const TAB_META: Array<{ id: TabKey; icon: string; group: string }> = [
  { id: "shifts", icon: "📅", group: "ניהול" },
  { id: "operators", icon: "👥", group: "ניהול" },
  { id: "facilities", icon: "🏢", group: "ניהול" },
  { id: "board", icon: "📋", group: "שיבוץ" },    { id: "attendance", icon: "✅", group: "שיבוץ" },  { id: "workorder", icon: "📄", group: "שיבוץ" },
  { id: "whatsapp", icon: "📱", group: "תקשורת" },
  { id: "messages", icon: "💬", group: "תקשורת" },
  { id: "messageTracking", icon: "📨", group: "תקשורת" },
  { id: "kpi", icon: "📊", group: "ניתוח" },
  { id: "users", icon: "👤", group: "מערכת" },
  { id: "settings", icon: "⚙️", group: "מערכת" },
  { id: "testFlow", icon: "🧪", group: "מערכת" }
];

const TAB_GROUPS = ["ניהול", "שיבוץ", "תקשורת", "ניתוח", "מערכת"];

// Fallback label for tabs not in menuLabels (e.g. responseStatus)
const FALLBACK_LABELS: Record<string, string> = { testFlow: "טסט תהליך" };

const PROCESS_STAGES: Array<{ id: string; label: string; tabs: TabKey[] }> = [
  { id: "data", label: "הגדרת נתונים", tabs: ["operators", "facilities", "settings", "users"] },
  { id: "planning", label: "תכנון משמרות", tabs: ["shifts"] },
  { id: "assignment", label: "שיבוץ ואישור", tabs: ["board", "workorder"] },
  { id: "communication", label: "תקשורת ובקרה", tabs: ["whatsapp", "messages", "messageTracking", "kpi", "testFlow"] },
];

const ROLE_DEFAULT_PERMISSIONS: Record<string, { screens: string[]; functions: string[] }> = {
  ADMIN: {
    screens: TAB_META.map((tab) => tab.id),
    functions: [
      "create_shift",
      "delete_shift",
      "start_process",
      "edit_shift",
      "create_operator",
      "edit_operator",
      "delete_operator",
      "import_operators",
      "create_facility",
      "edit_facility",
      "delete_facility",
      "manual_move",
      "run_assignment",
      "mark_attendance",
      "export_workorder",
      "send_message",
      "reset_whatsapp",
      "retry_messages",
      "manage_users",
      "manage_settings"
    ]
  },
  MANAGER: {
    screens: TAB_META
      .filter((tab) => tab.id !== "users" && tab.id !== "settings")
      .map((tab) => tab.id),
    functions: [
      "create_shift",
      "delete_shift",
      "start_process",
      "edit_shift",
      "create_operator",
      "edit_operator",
      "import_operators",
      "create_facility",
      "edit_facility",
      "manual_move",
      "run_assignment",
      "mark_attendance",
      "export_workorder",
      "send_message",
      "reset_whatsapp",
      "retry_messages"
    ]
  },
  VIEWER: {
    screens: ["board", "kpi", "workorder", "messageTracking"],
    functions: ["export_workorder"]
  }
};

type LegacyEmployee = {
  id: string;
  name?: string;
  fullName?: string;
  phone?: string;
  phoneRaw?: string;
  phoneE164?: string;
  nationalId?: string;
  city?: string;
  active?: boolean;
  status?: string;
  certLevel?: number;
  certificationStatus?: string;
  skills?: unknown;
  reliabilityScore?: number;
  canBeAchmash?: boolean;
  certifiedFacilityIds?: string[];
  createdAt?: string;
  updatedAt?: string;
};

function normalizeCertLevel(input: unknown): CertLevel {
  if (input === 0 || input === 1 || input === 2) return input;
  const value = String(input ?? "").trim().toLowerCase();
  if (value === "2" || value === "advanced" || value === "expert") return 2;
  if (value === "1" || value === "regular" || value === "certified") return 1;
  return 0;
}

function toOperator(employee: LegacyEmployee): Operator {
  const fullName = String(employee.fullName ?? employee.name ?? "").trim() || `employee-${employee.id}`;
  const phoneRaw = String(employee.phoneRaw ?? employee.phone ?? "").trim();
  const status = String(employee.status ?? "").toLowerCase();
  const active = employee.active ?? (status ? status !== "inactive" : true);
  const rawSkills = Array.isArray(employee.skills) ? employee.skills : [];
  const skills = rawSkills.filter((v): v is string => typeof v === "string");
  return {
    id: employee.id,
    fullName,
    phoneRaw,
    phoneE164: String(employee.phoneE164 ?? ""),
    nationalId: String(employee.nationalId ?? ""),
    city: String(employee.city ?? ""),
    active,
    certLevel: normalizeCertLevel(employee.certLevel ?? employee.certificationStatus),
    skills,
    reliabilityScore: Number(employee.reliabilityScore ?? 50),
    canBeAchmash: Boolean(employee.canBeAchmash ?? false),
    certifiedFacilityIds: Array.isArray(employee.certifiedFacilityIds) ? employee.certifiedFacilityIds : [],
    createdAt: String(employee.createdAt ?? "1970-01-01T00:00:00.000Z"),
    updatedAt: String(employee.updatedAt ?? "1970-01-01T00:00:00.000Z")
  };
}

type SessionUser = {
  uid?: string;
  fullName: string;
  email: string;
  role: string;
  permissions: { screens: string[]; functions: string[] } | null;
};

function getSessionUser(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem("currentUser");
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return null;
}

export function DashboardApp() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(getSessionUser);
  const { menuLabels, systemTexts } = useSystemCustomization();

  // Redirect to login if no valid session
  useEffect(() => {
    if (!currentUser) {
      sessionStorage.removeItem("authenticated");
      router.replace("/");
    }
  }, [currentUser, router]);

  // Real-time listener: sync role + permissions from Firestore `users` collection
  useEffect(() => {
    if (!currentUser?.uid && !currentUser?.email) return;

    const applyUserData = (docId: string, matched: Record<string, unknown>) => {
      const perms = (matched.permissions as { screens: string[]; functions: string[] } | null) ?? null;
      setCurrentUser((prev) => {
        if (!prev) return prev;
        const updated: SessionUser = {
          ...prev,
          uid: prev.uid ?? docId,
          fullName: String(matched.fullName ?? prev.fullName),
          email: String(matched.email ?? prev.email),
          role: String(matched.role ?? prev.role),
          permissions: perms,
        };
        if (JSON.stringify(prev) === JSON.stringify(updated)) return prev;
        sessionStorage.setItem("currentUser", JSON.stringify(updated));
        return updated;
      });
    };

    if (currentUser.uid) {
      const unsubByUid = onSnapshot(doc(db, "users", currentUser.uid), (snap) => {
        if (!snap.exists()) return;
        applyUserData(snap.id, snap.data() as Record<string, unknown>);
      });
      return unsubByUid;
    }

    const emailLower = currentUser.email.toLowerCase();
    const q = query(collection(db, "users"), where("email", "==", emailLower));
    const unsubByEmail = onSnapshot(q, (snap) => {
      if (snap.empty) return;
      const first = snap.docs[0];
      applyUserData(first.id, first.data() as Record<string, unknown>);
    });
    return unsubByEmail;
  }, [currentUser?.uid, currentUser?.email]);

  const effectivePermissions = useMemo(() => {
    if (!currentUser) {
      return { screens: [] as string[], functions: [] as string[] };
    }
    const normalizedRole = String(currentUser.role || "VIEWER").toUpperCase();
    const roleDefaults = ROLE_DEFAULT_PERMISSIONS[normalizedRole] ?? ROLE_DEFAULT_PERMISSIONS.VIEWER;

    const screens =
      currentUser.permissions?.screens && currentUser.permissions.screens.length > 0
        ? currentUser.permissions.screens
        : roleDefaults.screens;

    const functions =
      currentUser.permissions?.functions && currentUser.permissions.functions.length > 0
        ? currentUser.permissions.functions
        : roleDefaults.functions;

    return {
      screens: screens.filter(Boolean),
      functions: functions.filter(Boolean),
    };
  }, [currentUser]);

  // Build TABS with live labels from systemCustomization
  const TABS = useMemo(() =>
    TAB_META.map((t) => ({
      ...t,
      label: menuLabels[t.id] ?? FALLBACK_LABELS[t.id] ?? t.id
    })),
    [menuLabels]
  );

  // Filter tabs by effective screen permissions
  const visibleTabs = useMemo(() => {
    if (!currentUser) return [];
    const allowed = new Set(effectivePermissions.screens);
    return TABS.filter(tab => allowed.has(tab.id));
  }, [currentUser, effectivePermissions.screens, TABS]);

  const [activeTab, setActiveTab] = useState<TabKey>("shifts");
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [whatsappConnected, setWhatsappConnected] = useState(false);
  const [serverOnline, setServerOnline] = useState(false);
  const [showServerModal, setShowServerModal] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const operatorsState = useRealtimeCollection<Operator>("operators", { orderByField: "fullName" });
  const legacyEmployeesState = useRealtimeCollection<LegacyEmployee>("employees", { orderByField: "name" });
  const facilitiesState = useRealtimeCollection<Facility>("facilities", { orderByField: "name" });
  const shiftsState = useRealtimeCollection<Shift>("shifts", { orderByField: "startAt", orderDirection: "desc" });
  const assignmentsState = useRealtimeCollection<Assignment>("assignments", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "updatedAt",
    orderDirection: "desc",
    skip: !selectedShiftId
  });
  const operatorShiftsState = useRealtimeCollection<OperatorShift>("operatorShifts", {
    whereField: "shiftId",
    whereOperator: "==",
    whereValue: selectedShiftId ?? "",
    orderByField: "updatedAt",
    orderDirection: "desc",
    skip: !selectedShiftId
  });

  const operatorsRows = useMemo(() => {
    const out = new Map<string, Operator>();
    for (const employeeOperator of legacyEmployeesState.rows.map(toOperator)) {
      out.set(employeeOperator.id, employeeOperator);
    }
    for (const operator of operatorsState.rows) {
      out.set(operator.id, operator);
    }
    return [...out.values()];
  }, [operatorsState.rows, legacyEmployeesState.rows]);
  const usingLegacyEmployeesAsOperators = operatorsState.rows.length === 0 && legacyEmployeesState.rows.length > 0;

  const selectedShift = useMemo(() => {
    if (!selectedShiftId) return null;
    return shiftsState.rows.find((s) => s.id === selectedShiftId) ?? null;
  }, [selectedShiftId, shiftsState.rows]);

  const canManualMoveByPermission = useMemo(() => {
    return effectivePermissions.functions.includes("manual_move");
  }, [effectivePermissions.functions]);

  const canSendWhatsappMessages = useMemo(() => {
    return effectivePermissions.functions.includes("send_message");
  }, [effectivePermissions.functions]);

  const canResetWhatsappConnection = useMemo(() => {
    return effectivePermissions.functions.includes("reset_whatsapp");
  }, [effectivePermissions.functions]);

  const isShiftApprovedAndLocked = Boolean(
    selectedShift && selectedShift.status === "PUBLISHED" && selectedShift.approvedAt
  );

  const canEditBoard = Boolean(selectedShift) && canManualMoveByPermission && !isShiftApprovedAndLocked;

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [activeTab, visibleTabs]);

  useEffect(() => {
    const ONLINE_INTERVAL = 10_000;
    const MAX_OFFLINE_INTERVAL = 60_000;
    let pollInterval = ONLINE_INTERVAL;
    let timeoutId: ReturnType<typeof setTimeout>;
    let offlineLogged = false;

    const checkServerStatus = async () => {
      try {
        const response = await fetch(`${API_BASE}/health`, {
          method: 'GET',
          signal: AbortSignal.timeout(3000)
        });
        if (response.ok) {
          const data = await response.json();
          setServerOnline(true);
          setWhatsappConnected(data.whatsappConnected || false);
          pollInterval = ONLINE_INTERVAL;
          if (offlineLogged) {
            offlineLogged = false;
            console.log("Server reconnected");
          }
        } else {
          setServerOnline(false);
          pollInterval = Math.min(pollInterval * 2, MAX_OFFLINE_INTERVAL);
        }
      } catch {
        if (!offlineLogged) {
          offlineLogged = true;
          console.log(`Server offline (${API_BASE}). Polling every ${MAX_OFFLINE_INTERVAL / 1000}s until it comes back.`);
        }
        setServerOnline(false);
        pollInterval = Math.min(pollInterval * 2, MAX_OFFLINE_INTERVAL);
      }
      timeoutId = setTimeout(checkServerStatus, pollInterval);
    };

    checkServerStatus();
    return () => clearTimeout(timeoutId);
  }, []);

  const resolvedActiveTab: TabKey = useMemo(() => {
    if (visibleTabs.length === 0) return "shifts" as TabKey;
    return visibleTabs.some((tab) => tab.id === activeTab) ? activeTab : visibleTabs[0].id;
  }, [activeTab, visibleTabs]);

  const totalCapacity = useMemo(() => {
    return facilitiesState.rows
      .filter(f => f.active)
      .reduce((sum, f) => sum + (f.defaultCapacity || 0), 0);
  }, [facilitiesState.rows]);

  const activeTabData = visibleTabs.find(t => t.id === resolvedActiveTab);

  const activeProcessStageIndex = useMemo(() => {
    const index = PROCESS_STAGES.findIndex((stage) => stage.tabs.includes(resolvedActiveTab));
    return index >= 0 ? index : 0;
  }, [resolvedActiveTab]);

  // Show nothing while redirecting to login
  if (!currentUser) return null;

  return (
    <div className="min-h-screen" style={{ background: "var(--surface-bg)" }}>
      {/* ===== Sidebar ===== */}
      <aside className={`sidebar ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${mobileMenuOpen ? "sidebar-open" : ""}`}>
        {/* Logo Area */}
        <div className="flex items-center gap-3 px-5 py-5 border-b border-gray-100">
          <div className="w-10 h-10 rounded-xl bg-blue-700 flex items-center justify-center flex-shrink-0 shadow-md">
            <img
              src="/Superlend_logo.png"
              alt="Logo"
              className="w-8 h-8 object-contain"
            />
          </div>
          {!sidebarCollapsed && (
            <div className="overflow-hidden">
              <h1 className="text-gray-800 font-bold text-base leading-tight truncate">{systemTexts.appTitle}</h1>
              <p className="text-blue-600 text-xs truncate">{systemTexts.appSubtitle}</p>
            </div>
          )}
        </div>

        {/* Status Indicators */}
        <div className={`px-4 py-3 flex ${sidebarCollapsed ? "flex-col items-center" : "items-center"} gap-2`}>
          <button
            onClick={() => setShowServerModal(true)}
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
              serverOnline
                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                : "bg-red-50 text-red-600 hover:bg-red-100"
            }`}
          >
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${serverOnline ? "bg-emerald-500" : "bg-red-500 animate-pulse"}`} />
            {!sidebarCollapsed && <span>{serverOnline ? "שרת" : "מנותק"}</span>}
          </button>

          <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs ${
            whatsappConnected ? "bg-emerald-50 text-emerald-700" : "bg-gray-50 text-gray-400"
          }`}>
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${whatsappConnected ? "bg-emerald-500" : "bg-gray-300"}`} />
            {!sidebarCollapsed && <span>WA</span>}
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-2 space-y-1">
          {TAB_GROUPS.map(group => {
            const groupTabs = visibleTabs.filter(t => t.group === group);
            if (groupTabs.length === 0) return null;
            return (
              <div key={group}>
                {!sidebarCollapsed && (
                  <div className="px-5 py-2 text-[11px] font-semibold uppercase tracking-widest text-gray-400">
                    {group}
                  </div>
                )}
                {groupTabs.map(tab => (
                  <button
                    key={tab.id}
                    className={`sidebar-nav-item w-full ${resolvedActiveTab === tab.id ? "sidebar-nav-item-active" : ""}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setMobileMenuOpen(false);
                    }}
                    title={sidebarCollapsed ? tab.label : undefined}
                  >
                    <span className="text-lg flex-shrink-0 w-6 text-center">{tab.icon}</span>
                    {!sidebarCollapsed && <span className="truncate">{tab.label}</span>}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="border-t border-gray-100 p-3">
          <button
            onClick={() => setSidebarCollapsed(prev => !prev)}
            className="hidden md:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-xl text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-all text-sm"
          >
            <span className="text-lg">{sidebarCollapsed ? "◀" : "▶"}</span>
            {!sidebarCollapsed && <span>כווץ תפריט</span>}
          </button>

          {!sidebarCollapsed && (
            <div className="flex items-center gap-3 px-3 py-2 mt-1 bg-blue-50 rounded-xl">
              <div className="w-8 h-8 rounded-full bg-blue-700 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
                {currentUser.fullName.charAt(0)}
              </div>
              <div className="overflow-hidden">
                <div className="text-gray-800 text-sm font-semibold truncate">{currentUser.fullName}</div>
                <div className="text-blue-600 text-xs">{currentUser.role}</div>
              </div>
            </div>
          )}

          <button
            onClick={() => {
              sessionStorage.removeItem("authenticated");
              router.push("/");
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 mt-1 rounded-xl text-red-600 hover:text-red-700 hover:bg-red-50 transition-all text-sm"
          >
            <span className="text-lg">🚪</span>
            {!sidebarCollapsed && <span>התנתק</span>}
          </button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          className="mobile-overlay md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* ===== Main Content ===== */}
      <main className={`main-content ${sidebarCollapsed ? "main-content-collapsed" : ""}`}>
        {/* Top Bar */}
        <header className="sticky top-0 z-20 px-4 md:px-6 pt-4">
          <div className="topbar-panel px-4 md:px-6 py-3.5">
            <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <button
                className="md:hidden p-2 rounded-xl hover:bg-gray-100 transition-colors"
                onClick={() => setMobileMenuOpen(true)}
              >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </button>

              <div>
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <span>{activeTabData?.icon}</span>
                  <span>{activeTabData?.label}</span>
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden md:flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-2 border" style={{ borderColor: "var(--border-light)" }}>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-600" />
                  <span className="text-xs font-medium text-gray-500">משמרת:</span>
                </div>
                <select
                  className="bg-transparent border-none outline-none text-sm font-medium text-gray-800 cursor-pointer min-w-[200px]"
                  value={selectedShiftId ?? ""}
                  onChange={(e) => setSelectedShiftId(e.target.value || null)}
                >
                  <option value="">{systemTexts.shiftSelectPlaceholder}</option>
                  {shiftsState.rows.map((shift) => (
                    <option key={shift.id} value={shift.id}>
                      {shift.title} | {new Date(shift.startAt).toLocaleDateString("he-IL")}
                    </option>
                  ))}
                </select>
              </div>

              {totalCapacity > 0 && (
                <div className="hidden lg:flex items-center gap-2 text-sm">
                  <span className="text-gray-400">תקן:</span>
                  <span className="font-bold text-gray-800">{totalCapacity}</span>
                </div>
              )}
            </div>

            </div>

            <div className="mt-3 pt-3 border-t" style={{ borderColor: "var(--border-light)" }}>
              <div className="process-rail">
                {PROCESS_STAGES.map((stage, index) => {
                  const stateClass =
                    index < activeProcessStageIndex
                      ? "process-step process-step-done"
                      : index === activeProcessStageIndex
                        ? "process-step process-step-active"
                        : "process-step";

                  return (
                    <div key={stage.id} className={stateClass}>
                      <span className="font-black">{index + 1}</span>
                      <span>{stage.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="p-4 md:p-6 space-y-6">
          {/* Mobile shift selector */}
          <div className="md:hidden">
            <div className="card">
              <div className="flex items-center gap-3 mb-3">
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                <span className="text-sm font-semibold text-gray-700">משמרת פעילה</span>
                {totalCapacity > 0 && (
                  <span className="text-xs text-gray-400 mr-auto">תקן: {totalCapacity}</span>
                )}
              </div>
              <select
                className="input"
                value={selectedShiftId ?? ""}
                onChange={(e) => setSelectedShiftId(e.target.value || null)}
              >
                <option value="">{systemTexts.shiftSelectPlaceholder}</option>
                {shiftsState.rows.map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.title} | {new Date(shift.startAt).toLocaleDateString("he-IL")}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {usingLegacyEmployeesAsOperators && (
            <div className="flex items-center gap-3 bg-amber-50 border border-amber-200/60 rounded-xl px-5 py-3.5 text-sm text-amber-800">
              <span className="text-lg">⚠️</span>
              <div>
                <span className="font-semibold">מקור עובדים זמני:</span>{" "}
                <span className="text-amber-700">employees. מומלץ להעביר נתונים ל-operators.</span>
              </div>
            </div>
          )}

          <div className="fade-in">
            {resolvedActiveTab === "shifts" && <ShiftsPanel onShiftSelected={(shiftId) => setSelectedShiftId(shiftId)} />}
            {resolvedActiveTab === "operators" && (
              <OperatorsPanel
                operatorsState={{
                  rows: operatorsRows,
                  loading: operatorsState.loading && legacyEmployeesState.loading,
                  error:
                    operatorsState.error ??
                    (operatorsState.rows.length === 0 ? legacyEmployeesState.error : null)
                }}
              />
            )}
            {resolvedActiveTab === "facilities" && (
              <FacilitiesPanel 
                canCreate={effectivePermissions.functions.includes("create_facility")}
                canEdit={effectivePermissions.functions.includes("edit_facility")}
                canDelete={effectivePermissions.functions.includes("delete_facility")}
              />
            )}
            {resolvedActiveTab === "board" && (
              <SchedulingBoardPanel
                selectedShift={selectedShift}
                operators={operatorsRows}
                facilities={facilitiesState.rows}
                assignments={assignmentsState.rows}
                canEdit={canEditBoard}
              />
            )}
            <div className={resolvedActiveTab === "whatsapp" ? "" : "hidden"}>
              <WhatsAppPanel
                onConnectionChange={setWhatsappConnected}
                canSendMessages={canSendWhatsappMessages}
                canResetConnection={canResetWhatsappConnection}
              />
            </div>
            {resolvedActiveTab === "messages" && <MessagesPanelNew />}
            {resolvedActiveTab === "settings" && (
              <SettingsPanel selectedShiftId={selectedShiftId} facilities={facilitiesState.rows} totalCapacity={totalCapacity} />
            )}
            {resolvedActiveTab === "workorder" && (
              <WorkOrderPanel
                selectedShift={selectedShift}
                operators={operatorsRows}
                facilities={facilitiesState.rows}
                assignments={assignmentsState.rows}
              />
            )}
            {resolvedActiveTab === "kpi" && (
              <KpiPanel selectedShiftId={selectedShiftId} assignments={assignmentsState.rows} operators={operatorsRows} />
            )}
            {resolvedActiveTab === "messageTracking" && (
              <MessageTrackingPanel
                selectedShiftId={selectedShiftId}
                operators={operatorsRows}
                operatorShifts={operatorShiftsState.rows}
                facilities={facilitiesState.rows}
              />
            )}
            {resolvedActiveTab === "users" && <UsersPanel />}
            {resolvedActiveTab === "testFlow" && <TestFlowPanel />}
          </div>
        </div>
      </main>

      {/* ===== Server Status Modal ===== */}
      {showServerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgb(0 0 0 / 0.4)", backdropFilter: "blur(4px)" }}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-5 scale-in">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                  serverOnline ? "bg-emerald-50" : "bg-red-50"
                }`}>
                  <span className="text-xl">{serverOnline ? "✅" : "🖥️"}</span>
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900">סטטוס שרת</h2>
                  <p className={`text-sm font-medium ${serverOnline ? "text-emerald-600" : "text-red-500"}`}>
                    {serverOnline ? "השרת פועל" : "השרת אינו מחובר"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowServerModal(false)}
                className="p-2 rounded-xl hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            <div className="space-y-3">
              <div className="bg-gray-50 rounded-xl p-4">
                <div className="text-xs font-medium text-gray-500 mb-1.5">כתובת השרת</div>
                <div className="flex items-center gap-2">
                  <code className="bg-white border border-gray-200 px-3 py-1.5 rounded-lg text-sm flex-1 text-gray-700">{API_BASE}</code>
                  <button
                    onClick={() => window.open(API_BASE, '_blank')}
                    className="btn-secondary text-xs px-3 py-1.5"
                  >
                    פתח
                  </button>
                </div>
              </div>

              {serverOnline ? (
                <div className="bg-emerald-50 border border-emerald-200/60 rounded-xl p-4">
                  <div className="flex items-center gap-2 text-emerald-700">
                    <span className="text-lg">✅</span>
                    <span className="font-semibold">השרת פועל!</span>
                  </div>
                  <p className="text-sm text-emerald-600 mt-2">
                    המערכת מחוברת לשרת ומוכנה לשליחת הודעות WhatsApp.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => { setShowServerModal(false); setActiveTab("whatsapp"); }}
                      className="btn-primary text-sm"
                    >
                      עבור לווטסאפ
                    </button>
                    <button
                      onClick={() => window.open(`${API_BASE}/health`, '_blank')}
                      className="btn-secondary text-sm"
                    >
                      בדוק בריאות
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-red-50 border border-red-200/60 rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-red-700">
                    <span className="text-lg">⚠️</span>
                    <span className="font-semibold">השרת אינו פועל</span>
                  </div>
                  <p className="text-sm text-red-600 font-medium">להפעלת השרת, העתק את הפקודה והדבק בטרמינל:</p>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText("npm run dev:server");
                      setCopiedCommand(true);
                      setTimeout(() => setCopiedCommand(false), 2000);
                    }}
                    className="w-full rounded-xl p-3 flex items-center justify-between transition-all cursor-pointer group"
                    style={{ background: "var(--brand-950)" }}
                  >
                    <code className="text-emerald-400 text-sm">npm run dev:server</code>
                    <span className="text-white/40 group-hover:text-white/70 text-sm transition-colors">
                      {copiedCommand ? "✅ הועתק!" : "📋 העתק"}
                    </span>
                  </button>
                  <p className="text-xs text-gray-500">
                    💡 טיפ: בפעם הבאה הרץ <code className="bg-white border border-gray-200 px-1.5 rounded text-xs">npm run dev</code> — זה מפעיל את הפרונטנד והשרת יחד
                  </p>
                </div>
              )}
            </div>

            <div className="border-t pt-4" style={{ borderColor: "var(--border-light)" }}>
              <button onClick={() => setShowServerModal(false)} className="btn-secondary w-full">
                סגור
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
