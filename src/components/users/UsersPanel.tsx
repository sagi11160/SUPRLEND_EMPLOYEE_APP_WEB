"use client";

import { useState } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { callSetUserRole, callDeleteUser } from "@/services/callables";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase-client";
import { API_BASE } from "@/lib/api-config";

// All available screen IDs
const ALL_SCREENS = [
  { id: "shifts", label: "משמרות", icon: "📅" },
  { id: "operators", label: "עובדים", icon: "👥" },
  { id: "facilities", label: "מתקנים", icon: "🏢" },
  { id: "board", label: "לוח שיבוץ", icon: "📋" },
  { id: "attendance", label: "נוכחות", icon: "✅" },
  { id: "workorder", label: "סידור עבודה", icon: "📄" },
  { id: "whatsapp", label: "ווטסאפ", icon: "📱" },
  { id: "messages", label: "הודעות", icon: "💬" },
  { id: "messageTracking", label: "מעקב הודעות", icon: "📨" },
  { id: "kpi", label: "דשבורדים", icon: "📊" },
  { id: "users", label: "משתמשים", icon: "👤" },
  { id: "settings", label: "הגדרות", icon: "⚙️" },
  { id: "testFlow", label: "טסט תהליך", icon: "🧪" }
];

// All available functions within screens
const ALL_FUNCTIONS = [
  { id: "create_shift", label: "יצירת משמרת", screen: "shifts" },
  { id: "delete_shift", label: "מחיקת משמרת", screen: "shifts" },
  { id: "start_process", label: "התחלת תהליך שיבוץ", screen: "shifts" },
  { id: "edit_shift", label: "עריכת משמרת", screen: "shifts" },
  { id: "create_operator", label: "הוספת עובד", screen: "operators" },
  { id: "edit_operator", label: "עריכת עובד", screen: "operators" },
  { id: "delete_operator", label: "מחיקת עובד", screen: "operators" },
  { id: "import_operators", label: "ייבוא עובדים מאקסל", screen: "operators" },
  { id: "create_facility", label: "הוספת מתקן", screen: "facilities" },
  { id: "edit_facility", label: "עריכת מתקן", screen: "facilities" },
  { id: "delete_facility", label: "מחיקת מתקן", screen: "facilities" },
  { id: "manual_move", label: "העברה ידנית", screen: "board" },
  { id: "run_assignment", label: "הרצת שיבוץ", screen: "board" },
  { id: "mark_attendance", label: "סימון נוכחות", screen: "attendance" },
  { id: "export_workorder", label: "ייצוא סידור עבודה", screen: "workorder" },
  { id: "send_message", label: "שליחת הודעה", screen: "whatsapp" },
  { id: "reset_whatsapp", label: "איפוס ווטסאפ", screen: "whatsapp" },
  { id: "retry_messages", label: "שליחה חוזרת", screen: "messages" },
  { id: "manage_users", label: "ניהול משתמשים", screen: "users" },
  { id: "manage_settings", label: "שינוי הגדרות", screen: "settings" }
];

const VALID_SCREEN_IDS = new Set(ALL_SCREENS.map((screen) => screen.id));
const VALID_FUNCTION_IDS = new Set(ALL_FUNCTIONS.map((func) => func.id));
const FUNCTION_TO_SCREEN = new Map(ALL_FUNCTIONS.map((func) => [func.id, func.screen]));

function sanitizePermissions(input: { screens?: string[]; functions?: string[] } | null | undefined): { screens: string[]; functions: string[] } {
  const screens = Array.from(new Set((input?.screens ?? []).filter((screenId) => VALID_SCREEN_IDS.has(screenId))));
  const allowedScreens = new Set(screens);

  const functions = Array.from(
    new Set(
      (input?.functions ?? []).filter((funcId) => {
        if (!VALID_FUNCTION_IDS.has(funcId)) return false;
        const screenId = FUNCTION_TO_SCREEN.get(funcId);
        return !!screenId && allowedScreens.has(screenId);
      })
    )
  );

  return { screens, functions };
}

// Preset permissions by role
const ROLE_PRESETS: Record<string, { screens: string[]; functions: string[] }> = {
  ADMIN: {
    screens: ALL_SCREENS.map(s => s.id),
    functions: ALL_FUNCTIONS.map(f => f.id)
  },
  MANAGER: {
    screens: ALL_SCREENS.filter(s => s.id !== "users" && s.id !== "settings").map(s => s.id),
    functions: ALL_FUNCTIONS.filter(f => f.id !== "manage_users" && f.id !== "manage_settings" && f.id !== "delete_operator" && f.id !== "delete_facility").map(f => f.id)
  },
  VIEWER: {
    screens: ["board", "kpi", "workorder", "messageTracking"],
    functions: ["export_workorder"]
  }
};

type UserRow = {
  id: string;
  email?: string;
  fullName?: string;
  password?: string;
  role?: "ADMIN" | "MANAGER" | "VIEWER";
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
  permissions?: {
    screens: string[];
    functions: string[];
  };
};

export function UsersPanel() {
  const users = useRealtimeCollection<UserRow>("users", { orderByField: "updatedAt", orderDirection: "desc" });
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add user form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUser, setNewUser] = useState({ email: "", fullName: "", password: "", role: "VIEWER" as "ADMIN" | "MANAGER" | "VIEWER" });
  const [creating, setCreating] = useState(false);

  // Password editor
  const [editingPasswordUid, setEditingPasswordUid] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  // Permissions editor
  const [editingPermissionsUid, setEditingPermissionsUid] = useState<string | null>(null);
  const [permScreens, setPermScreens] = useState<string[]>([]);
  const [permFunctions, setPermFunctions] = useState<string[]>([]);
  const [savingPermissions, setSavingPermissions] = useState(false);

  async function setRole(uid: string, role: "ADMIN" | "MANAGER" | "VIEWER") {
    setError(null);
    setSavingUid(uid);
    try {
      await callSetUserRole(uid, role);
      // Auto-apply preset permissions for this role
      const preset = ROLE_PRESETS[role];
      const userRef = doc(db, "users", uid);
      await setDoc(userRef, {
        permissions: { screens: preset.screens, functions: preset.functions },
        updatedAt: new Date().toISOString()
      }, { merge: true });
      setSuccess(`תפקיד + הרשאות עודכנו ל-${role}`);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingUid(null);
    }
  }

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUser.email.trim() || !newUser.fullName.trim() || !newUser.password.trim()) {
      setError("יש למלא שם, אימייל וסיסמה");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const uid = `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const preset = ROLE_PRESETS[newUser.role];
      const userRef = doc(db, "users", uid);
      await setDoc(userRef, {
        email: newUser.email.trim().toLowerCase(),
        fullName: newUser.fullName.trim(),
        password: newUser.password,
        role: newUser.role,
        active: true,
        permissions: { screens: preset.screens, functions: preset.functions },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      setSuccess("המשתמש נוסף בהצלחה");
      setNewUser({ email: "", fullName: "", password: "", role: "VIEWER" });
      setShowAddForm(false);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteUser(user: UserRow) {
    if (!confirm(`למחוק את המשתמש "${user.fullName || user.email || user.id}"?`)) return;
    setError(null);
    try {
      await callDeleteUser(user.id);
      setSuccess("המשתמש נמחק");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSavePassword() {
    if (!editingPasswordUid || !newPassword.trim()) {
      setError("יש להזין סיסמה");
      return;
    }
    setSavingPassword(true);
    setError(null);
    try {
      const token = sessionStorage.getItem("authToken");
      let success = false;

      if (token) {
        const res = await fetch(`${API_BASE}/api/auth/update-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
          body: JSON.stringify({ uid: editingPasswordUid, password: newPassword })
        });
        if (res.ok) {
          success = true;
        } else if (res.status === 401 || res.status === 403) {
          // Token expired, fall through to Firestore fallback
        } else {
          const data = await res.json();
          throw new Error(data.error || "שגיאה בעדכון סיסמה");
        }
      }

      if (!success) {
        // Fallback: update password directly in Firestore (will be hashed on next login)
        const userRef = doc(db, "users", editingPasswordUid);
        await setDoc(userRef, {
          password: newPassword,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      setSuccess("הסיסמה עודכנה בהצלחה");
      setEditingPasswordUid(null);
      setNewPassword("");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPassword(false);
    }
  }

  function openPermissionsEditor(user: UserRow) {
    const preset = ROLE_PRESETS[user.role || "VIEWER"];
    const sanitized = sanitizePermissions(user.permissions ?? preset);
    setEditingPermissionsUid(user.id);
    setPermScreens(sanitized.screens);
    setPermFunctions(sanitized.functions);
  }

  async function savePermissions() {
    if (!editingPermissionsUid) return;
    setSavingPermissions(true);
    setError(null);
    try {
      const sanitized = sanitizePermissions({ screens: permScreens, functions: permFunctions });
      const userRef = doc(db, "users", editingPermissionsUid);
      await setDoc(userRef, {
        permissions: sanitized,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      setPermScreens(sanitized.screens);
      setPermFunctions(sanitized.functions);
      setSuccess("הרשאות נשמרו בהצלחה");
      setEditingPermissionsUid(null);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPermissions(false);
    }
  }

  function toggleScreen(screenId: string) {
    setPermScreens(prev => {
      if (prev.includes(screenId)) {
        // Remove screen and all its functions
        const screenFunctions = ALL_FUNCTIONS.filter(f => f.screen === screenId).map(f => f.id);
        setPermFunctions(pf => pf.filter(f => !screenFunctions.includes(f)));
        return prev.filter(s => s !== screenId);
      } else {
        return [...prev, screenId];
      }
    });
  }

  function toggleFunction(funcId: string) {
    setPermFunctions(prev =>
      prev.includes(funcId) ? prev.filter(f => f !== funcId) : [...prev, funcId]
    );
  }

  function applyPreset(role: string) {
    const preset = ROLE_PRESETS[role];
    if (preset) {
      setPermScreens([...preset.screens]);
      setPermFunctions([...preset.functions]);
    }
  }

  const editingUser = editingPermissionsUid
    ? users.rows.find(u => u.id === editingPermissionsUid)
    : null;

  return (
    <section className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center">
          <span className="text-2xl">👤</span>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">ניהול משתמשים והרשאות</h1>
          <p className="text-slate-500">הגדר משתמשים, תפקידים, ובקר לאילו מסכים ופונקציות יש להם גישה</p>
        </div>
      </div>

      <div className="card">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-lg">משתמשים</h2>
          <button
            className="btn-primary text-sm"
            onClick={() => setShowAddForm(!showAddForm)}
          >
            {showAddForm ? "ביטול" : "הוסף משתמש"}
          </button>
        </div>
        {error && <p className="text-red-700 text-sm mt-2 bg-red-50 px-3 py-2 rounded">{error}</p>}
        {success && <p className="text-green-700 text-sm mt-2 bg-green-50 px-3 py-2 rounded">{success}</p>}
      </div>

      {/* Add User Form */}
      {showAddForm && (
        <div className="card space-y-3 border-2 border-blue-200 bg-blue-50">
          <h3 className="font-semibold">הוספת משתמש חדש</h3>
          <form className="grid gap-3 md:grid-cols-5" onSubmit={handleAddUser}>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">שם מלא *</label>
              <input
                className="input"
                placeholder="שם מלא"
                value={newUser.fullName}
                onChange={(e) => setNewUser(s => ({ ...s, fullName: e.target.value }))}
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">אימייל *</label>
              <input
                className="input"
                type="email"
                placeholder="email@example.com"
                value={newUser.email}
                onChange={(e) => setNewUser(s => ({ ...s, email: e.target.value }))}
                required
                dir="ltr"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">סיסמה *</label>
              <input
                className="input"
                type="password"
                placeholder="סיסמה"
                value={newUser.password}
                onChange={(e) => setNewUser(s => ({ ...s, password: e.target.value }))}
                required
                dir="ltr"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">תפקיד</label>
              <select
                className="input"
                value={newUser.role}
                onChange={(e) => setNewUser(s => ({ ...s, role: e.target.value as "ADMIN" | "MANAGER" | "VIEWER" }))}
              >
                <option value="VIEWER">VIEWER - צפייה בלבד</option>
                <option value="MANAGER">MANAGER - מנהל</option>
                <option value="ADMIN">ADMIN - מנהל מערכת</option>
              </select>
            </div>
            <div className="flex items-end">
              <button className="btn-primary w-full" disabled={creating} type="submit">
                {creating ? "שומר..." : "הוסף משתמש"}
              </button>
            </div>
          </form>
          <p className="text-xs text-slate-500">הרשאות ברירת מחדל ייקבעו לפי התפקיד שנבחר. ניתן לשנות הרשאות בנפרד אחר כך.</p>
        </div>
      )}

      {/* Users Table */}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="text-right py-3 px-3 font-semibold text-slate-700">שם</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">אימייל</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">תפקיד</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">מסכים</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">פעיל</th>
              <th className="text-right py-3 px-3 font-semibold text-slate-700">פעולות</th>
            </tr>
          </thead>
          <tbody>
            {users.rows.map((u) => {
              const normalized = sanitizePermissions(u.permissions);
              const screenCount = normalized.screens.length;
              const funcCount = normalized.functions.length;

              return (
                <tr key={u.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-3 px-3 font-medium">{u.fullName ?? "-"}</td>
                  <td className="py-3 px-3 text-slate-600" dir="ltr">{u.email ?? "-"}</td>
                  <td className="py-3 px-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                      u.role === "ADMIN" ? "bg-red-100 text-red-700" :
                      u.role === "MANAGER" ? "bg-blue-100 text-blue-700" :
                      "bg-slate-100 text-slate-700"
                    }`}>
                      {u.role === "ADMIN" ? "מנהל מערכת" : u.role === "MANAGER" ? "מנהל" : "צופה"}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <span className="text-xs text-slate-500">
                      {screenCount} מסכים | {funcCount} פונקציות
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                      u.active === false ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"
                    }`}>
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      {u.active === false ? "לא" : "כן"}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex gap-1 flex-wrap">
                      <button
                        className={`text-xs px-2 py-1 rounded transition-colors ${u.role === "ADMIN" ? "bg-red-200 text-red-800" : "bg-slate-100 text-slate-600 hover:bg-red-100"}`}
                        disabled={savingUid === u.id}
                        onClick={() => setRole(u.id, "ADMIN")}
                        title="הגדר כמנהל מערכת"
                      >
                        ADMIN
                      </button>
                      <button
                        className={`text-xs px-2 py-1 rounded transition-colors ${u.role === "MANAGER" ? "bg-blue-200 text-blue-800" : "bg-slate-100 text-slate-600 hover:bg-blue-100"}`}
                        disabled={savingUid === u.id}
                        onClick={() => setRole(u.id, "MANAGER")}
                        title="הגדר כמנהל"
                      >
                        MANAGER
                      </button>
                      <button
                        className={`text-xs px-2 py-1 rounded transition-colors ${u.role === "VIEWER" ? "bg-slate-200 text-slate-800" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                        disabled={savingUid === u.id}
                        onClick={() => setRole(u.id, "VIEWER")}
                        title="הגדר כצופה"
                      >
                        VIEWER
                      </button>
                      <button
                        className="text-xs px-2 py-1 bg-amber-100 text-amber-700 rounded hover:bg-amber-200 transition-colors font-medium"
                        onClick={() => { setEditingPasswordUid(u.id); setNewPassword(""); }}
                        title="הגדר סיסמה"
                      >
                        סיסמה
                      </button>
                      <button
                        className="text-xs px-2 py-1 bg-purple-100 text-purple-700 rounded hover:bg-purple-200 transition-colors font-medium"
                        onClick={() => openPermissionsEditor(u)}
                        title="הגדר הרשאות מפורטות"
                      >
                        הרשאות
                      </button>
                      <button
                        className="text-xs px-2 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200 transition-colors"
                        onClick={() => handleDeleteUser(u)}
                        title="מחק משתמש"
                      >
                        מחק
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {users.rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500">
                  <span className="text-4xl block mb-3">👤</span>
                  <p className="text-lg font-medium">אין משתמשים להצגה</p>
                  <p className="text-sm mt-1">הוסף משתמש חדש כדי להתחיל</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Password Editor Modal */}
      {editingPasswordUid && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgb(0 0 0 / 0.4)", backdropFilter: "blur(4px)" }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 scale-in">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">הגדרת סיסמה</h2>
              <button
                onClick={() => setEditingPasswordUid(null)}
                className="p-2 rounded-xl hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <p className="text-sm text-slate-500">
              {users.rows.find(u => u.id === editingPasswordUid)?.fullName || users.rows.find(u => u.id === editingPasswordUid)?.email}
            </p>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">סיסמה חדשה</label>
              <input
                type="password"
                className="input w-full"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="הזן סיסמה חדשה"
                dir="ltr"
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <button
                className="btn-primary flex-1"
                disabled={savingPassword || !newPassword.trim()}
                onClick={handleSavePassword}
              >
                {savingPassword ? "שומר..." : "שמור סיסמה"}
              </button>
              <button
                className="btn-secondary flex-1"
                onClick={() => setEditingPasswordUid(null)}
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permissions Editor Modal */}
      {editingPermissionsUid && editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgb(0 0 0 / 0.4)", backdropFilter: "blur(4px)" }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden scale-in">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-purple-50">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  הרשאות: {editingUser.fullName || editingUser.email}
                </h2>
                <p className="text-sm text-slate-500">
                  תפקיד: {editingUser.role === "ADMIN" ? "מנהל מערכת" : editingUser.role === "MANAGER" ? "מנהל" : "צופה"}
                </p>
              </div>
              <button
                onClick={() => setEditingPermissionsUid(null)}
                className="p-2 rounded-xl hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto max-h-[calc(90vh-140px)] p-6 space-y-6">
              {/* Quick Presets */}
              <div>
                <h3 className="font-semibold text-sm text-slate-700 mb-2">הגדרה מהירה לפי תפקיד:</h3>
                <div className="flex gap-2">
                  <button className="btn-secondary text-xs" onClick={() => applyPreset("ADMIN")}>
                    הכל (ADMIN)
                  </button>
                  <button className="btn-secondary text-xs" onClick={() => applyPreset("MANAGER")}>
                    מנהל (MANAGER)
                  </button>
                  <button className="btn-secondary text-xs" onClick={() => applyPreset("VIEWER")}>
                    צופה (VIEWER)
                  </button>
                  <button
                    className="btn-secondary text-xs text-red-600 hover:bg-red-50"
                    onClick={() => { setPermScreens([]); setPermFunctions([]); }}
                  >
                    נקה הכל
                  </button>
                </div>
              </div>

              {/* Screen Access */}
              <div>
                <h3 className="font-semibold text-sm text-slate-700 mb-3">מסכים שהמשתמש יכול לראות:</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                  {ALL_SCREENS.map((screen) => {
                    const isEnabled = permScreens.includes(screen.id);
                    return (
                      <button
                        key={screen.id}
                        onClick={() => toggleScreen(screen.id)}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all border ${
                          isEnabled
                            ? "bg-purple-50 border-purple-300 text-purple-700"
                            : "bg-slate-50 border-slate-200 text-slate-400"
                        }`}
                      >
                        <span>{screen.icon}</span>
                        <span className="truncate">{screen.label}</span>
                        <span className={`mr-auto w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                          isEnabled ? "border-purple-500 bg-purple-500" : "border-slate-300"
                        }`}>
                          {isEnabled && (
                            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                              <path d="M2 5l2.5 2.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Function Access */}
              <div>
                <h3 className="font-semibold text-sm text-slate-700 mb-3">פונקציות שהמשתמש יכול להשתמש:</h3>
                {ALL_SCREENS.filter(s => permScreens.includes(s.id)).map((screen) => {
                  const screenFunctions = ALL_FUNCTIONS.filter(f => f.screen === screen.id);
                  if (screenFunctions.length === 0) return null;

                  return (
                    <div key={screen.id} className="mb-4">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-sm">{screen.icon}</span>
                        <h4 className="text-sm font-semibold text-slate-600">{screen.label}</h4>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 pr-6">
                        {screenFunctions.map((func) => {
                          const isEnabled = permFunctions.includes(func.id);
                          return (
                            <button
                              key={func.id}
                              onClick={() => toggleFunction(func.id)}
                              className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium transition-all ${
                                isEnabled
                                  ? "bg-green-50 text-green-700 border border-green-200"
                                  : "bg-slate-50 text-slate-400 border border-slate-100"
                              }`}
                            >
                              <span className={`w-3 h-3 rounded border flex items-center justify-center ${
                                isEnabled ? "border-green-500 bg-green-500" : "border-slate-300"
                              }`}>
                                {isEnabled && (
                                  <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                                    <path d="M1.5 4l1.5 1.5L6.5 2" stroke="white" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                )}
                              </span>
                              <span>{func.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {permScreens.length === 0 && (
                  <p className="text-sm text-slate-400 text-center py-4">
                    בחר מסכים קודם כדי לראות את הפונקציות הזמינות
                  </p>
                )}
              </div>

              {/* Summary */}
              <div className="bg-slate-50 rounded-lg p-4">
                <h4 className="text-sm font-semibold text-slate-700 mb-2">סיכום:</h4>
                <div className="flex gap-4 text-sm">
                  <span className="text-purple-700 font-medium">
                    {permScreens.length} / {ALL_SCREENS.length} מסכים
                  </span>
                  <span className="text-green-700 font-medium">
                    {permFunctions.length} / {ALL_FUNCTIONS.length} פונקציות
                  </span>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                className="btn-primary px-6 py-2.5"
                disabled={savingPermissions}
                onClick={savePermissions}
              >
                {savingPermissions ? "שומר..." : "שמור הרשאות"}
              </button>
              <button
                className="btn-secondary px-6 py-2.5"
                onClick={() => setEditingPermissionsUid(null)}
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
