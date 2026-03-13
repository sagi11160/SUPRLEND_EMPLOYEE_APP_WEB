"use client";

import { useEffect, useMemo, useState } from "react";
import type { Operator } from "@/types/domain";
import {
  createOperator,
  setOperatorActive,
  updateOperatorCertLevel,
  deleteOperator,
  bulkSetOperatorsActive,
  bulkDeleteOperators,
  setAllOperatorsActive,
  deleteAllOperators,
  updateOperator
} from "@/services/client-operators";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { ImportOperatorsPanel } from "./ImportOperatorsPanel";

type FacilityRow = { id: string; name: string; active: boolean };

interface OperatorsPanelProps {
  operatorsState: {
    rows: Operator[];
    loading: boolean;
    error: string | null;
  };
}


export function OperatorsPanel({ operatorsState }: OperatorsPanelProps) {
  const facilitiesState = useRealtimeCollection<FacilityRow>("facilities", { orderByField: "name" });
  const activeFacilities = useMemo(() => facilitiesState.rows.filter(f => f.active), [facilitiesState.rows]);

  // Cert facility selector popup
  const [certFacilityOpId, setCertFacilityOpId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [form, setForm] = useState({
    fullName: "",
    phoneRaw: "",
    city: ""
  });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Multi-select state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);

  // Edit modal state
  const [editingOperator, setEditingOperator] = useState<Operator | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: "",
    phoneRaw: "",
    city: ""
  });
  const [editSaving, setEditSaving] = useState(false);

  // Bulk actions dropdown
  const [showBulkDropdown, setShowBulkDropdown] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return operatorsState.rows;
    return operatorsState.rows.filter(
      (o) =>
        o.fullName.toLowerCase().includes(q) ||
        o.phoneRaw.includes(q)
    );
  }, [operatorsState.rows, search]);

  // Selection handlers
  const isAllSelected = filtered.length > 0 && filtered.every(op => selectedIds.has(op.id));
  const isSomeSelected = selectedIds.size > 0;
  const selectedCount = selectedIds.size;

  function toggleSelectAll() {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map(op => op.id)));
    }
  }

  function toggleSelect(operatorId: string) {
    const newSet = new Set(selectedIds);
    if (newSet.has(operatorId)) {
      newSet.delete(operatorId);
    } else {
      newSet.add(operatorId);
    }
    setSelectedIds(newSet);
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  // Edit modal handlers
  function openEditModal(op: Operator) {
    setEditingOperator(op);
    setEditForm({
      fullName: op.fullName,
      phoneRaw: op.phoneRaw,
      city: op.city
    });
  }

  async function saveEdit() {
    if (!editingOperator) return;
    setEditSaving(true);
    setError(null);
    try {
      await updateOperator(editingOperator.id, {
        fullName: editForm.fullName,
        phoneRaw: editForm.phoneRaw,
        city: editForm.city
      });
      setSuccess(`העובד "${editForm.fullName}" עודכן בהצלחה`);
      setEditingOperator(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEditSaving(false);
    }
  }

  // Bulk actions
  async function handleBulkActivate() {
    if (!confirm(`להפעיל את ${selectedCount} העובדים שנבחרו?`)) return;

    setBulkLoading(true);
    setError(null);
    try {
      await bulkSetOperatorsActive(Array.from(selectedIds), true);
      setSuccess(`הופעלו ${selectedCount} עובדים`);
      clearSelection();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
    }
  }

  async function handleBulkDeactivate() {
    if (!confirm(`להשבית את ${selectedCount} העובדים שנבחרו?`)) return;

    setBulkLoading(true);
    setError(null);
    try {
      await bulkSetOperatorsActive(Array.from(selectedIds), false);
      setSuccess(`הושבתו ${selectedCount} עובדים`);
      clearSelection();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
    }
  }

  async function handleBulkDelete() {
    if (!confirm(`למחוק את ${selectedCount} העובדים שנבחרו? פעולה זו בלתי הפיכה!`)) return;

    setBulkLoading(true);
    setError(null);
    try {
      await bulkDeleteOperators(Array.from(selectedIds));
      setSuccess(`נמחקו ${selectedCount} עובדים`);
      clearSelection();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
    }
  }

  // All operators actions
  async function handleActivateAll() {
    if (!confirm("להפעיל את כל העובדים?")) return;
    setBulkLoading(true);
    setError(null);
    try {
      const result = await setAllOperatorsActive(true);
      setSuccess(`הופעלו ${result.count} עובדים`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
      setShowBulkDropdown(false);
    }
  }

  async function handleDeactivateAll() {
    if (!confirm("להשבית את כל העובדים?")) return;
    setBulkLoading(true);
    setError(null);
    try {
      const result = await setAllOperatorsActive(false);
      setSuccess(`הושבתו ${result.count} עובדים`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
      setShowBulkDropdown(false);
    }
  }

  async function handleDeleteAll() {
    const count = operatorsState.rows.length;
    if (!confirm(`למחוק את כל העובדים (${count})? פעולה זו בלתי הפיכה!`)) return;
    if (!confirm(`אתה בטוח? יימחקו ${count} עובדים לצמיתות!`)) return;
    setBulkLoading(true);
    setError(null);
    try {
      const result = await deleteAllOperators();
      setSuccess(`נמחקו ${result.count} עובדים`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkLoading(false);
      setShowBulkDropdown(false);
    }
  }

  // Individual actions
  async function handleDeleteOperator(op: Operator) {
    if (!confirm(`למחוק את העובד "${op.fullName}"?`)) return;
    try {
      setError(null);
      await deleteOperator(op.id);
      setSuccess(`העובד "${op.fullName}" נמחק`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createOperator(form);
      setForm({ fullName: "", phoneRaw: "", city: "" });
      setSuccess("העובד נוסף בהצלחה");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function runRowAction(action: () => Promise<void>) {
    try {
      setError(null);
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  // Clear success message after 3 seconds
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  return (
    <section className="space-y-6">
      {/* Import Section */}
      <ImportOperatorsPanel />

      {/* Create New Operator */}
      <div className="card space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
            <span className="text-xl">+</span>
          </div>
          <div>
            <h2 className="font-semibold text-lg">הוספת עובד חדש</h2>
            <p className="text-sm text-slate-500">מלא את הפרטים כדי להוסיף עובד למערכת</p>
          </div>
        </div>

        <form className="grid gap-4 md:grid-cols-4" onSubmit={onSubmit}>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700">שם מלא *</label>
            <input
              className="input"
              placeholder="לדוגמה: ישראל ישראלי"
              value={form.fullName}
              onChange={(e) => setForm((s) => ({ ...s, fullName: e.target.value }))}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700">מספר טלפון *</label>
            <input
              className="input"
              placeholder="לדוגמה: 0501234567"
              value={form.phoneRaw}
              onChange={(e) => setForm((s) => ({ ...s, phoneRaw: e.target.value }))}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700">עיר *</label>
            <input
              className="input"
              placeholder="לדוגמה: תל אביב"
              value={form.city}
              onChange={(e) => setForm((s) => ({ ...s, city: e.target.value }))}
              required
            />
          </div>
          <div className="md:col-span-4 flex gap-3">
            <button className="btn-primary" disabled={creating} type="submit">
              {creating ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                  שומר...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  הוסף עובד
                </span>
              )}
            </button>
            {error && (
              <div className="flex items-center gap-2 text-red-600 bg-red-50 px-4 py-2 rounded-lg">
                <span className="text-sm">{error}</span>
              </div>
            )}
            {success && (
              <div className="flex items-center gap-2 text-green-600 bg-green-50 px-4 py-2 rounded-lg">
                <span className="text-sm">{success}</span>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Operators Table */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
              <span className="text-xl">👥</span>
            </div>
            <div>
              <h2 className="font-semibold text-lg">מאגר עובדים</h2>
              <p className="text-sm text-slate-500">
                {filtered.length} עובדים {filtered.length !== operatorsState.rows.length && `(מתוך ${operatorsState.rows.length})`}
                {isSomeSelected && ` | ${selectedCount} נבחרו`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {/* Bulk actions dropdown */}
            <div className="relative">
              <button
                className="btn-secondary text-xs px-3 py-1.5"
                onClick={() => setShowBulkDropdown(v => !v)}
              >
                פעולות מרובות ▼
              </button>
              {showBulkDropdown && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowBulkDropdown(false)} />
                  <div className="absolute left-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-20 min-w-[160px]">
                    <button
                      className="w-full text-right px-4 py-2 text-sm hover:bg-slate-50 transition-colors"
                      onClick={handleActivateAll}
                      disabled={bulkLoading}
                    >
                      הפעל הכל
                    </button>
                    <button
                      className="w-full text-right px-4 py-2 text-sm hover:bg-slate-50 transition-colors"
                      onClick={handleDeactivateAll}
                      disabled={bulkLoading}
                    >
                      השבת הכל
                    </button>
                    <button
                      className="w-full text-right px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                      onClick={handleDeleteAll}
                      disabled={bulkLoading}
                    >
                      מחק הכל
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="relative">
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">🔍</span>
              <input
                className="input !pr-10 max-w-xs"
                placeholder="חיפוש לפי שם או טלפון..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Bulk Actions Bar */}
        {isSomeSelected && (
          <div className="flex items-center gap-3 bg-blue-50 px-4 py-3 rounded-lg border border-blue-200">
            <span className="text-sm font-medium text-blue-800">
              נבחרו {selectedCount} עובדים:
            </span>
            <button
              className="btn-secondary text-xs px-3 py-1.5"
              onClick={handleBulkActivate}
              disabled={bulkLoading}
            >
              הפעל בחירה
            </button>
            <button
              className="btn-secondary text-xs px-3 py-1.5"
              onClick={handleBulkDeactivate}
              disabled={bulkLoading}
            >
              השבת בחירה
            </button>
            <button
              className="text-xs px-3 py-1.5 bg-red-100 text-red-700 rounded hover:bg-red-200 transition-colors"
              onClick={handleBulkDelete}
              disabled={bulkLoading}
            >
              מחק בחירה
            </button>
            <button
              className="text-xs text-slate-500 hover:text-slate-700"
              onClick={clearSelection}
            >
              בטל בחירה
            </button>
          </div>
        )}

        {bulkLoading && (
          <div className="flex items-center justify-center gap-3 py-4 text-blue-600">
            <span className="w-5 h-5 border-2 border-blue-300 border-t-blue-600 rounded-full animate-spin"></span>
            <span>מבצע פעולה...</span>
          </div>
        )}

        {operatorsState.loading && (
          <div className="flex items-center justify-center py-12 text-slate-500">
            <div className="flex items-center gap-3">
              <span className="w-5 h-5 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin"></span>
              <span>טוען עובדים...</span>
            </div>
          </div>
        )}

        {operatorsState.error && (
          <div className="bg-red-50 text-red-700 p-4 rounded-lg text-center">
            {operatorsState.error}
          </div>
        )}

        {!operatorsState.loading && !operatorsState.error && (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded border-slate-300"
                    />
                  </th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">שם מלא</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">טלפון</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">עיר</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">הסמכה</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">מתקנים מוסמכים</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">אחמ&quot;ש</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">סטטוס</th>
                  <th className="text-right py-3 px-4 font-semibold text-slate-700">פעולות</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((op) => (
                  <tr
                    key={op.id}
                    className={`border-b border-slate-100 transition-colors ${
                      selectedIds.has(op.id) ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(op.id)}
                        onChange={() => toggleSelect(op.id)}
                        className="w-4 h-4 rounded border-slate-300"
                      />
                    </td>
                    <td className="py-3 px-4 font-medium">{op.fullName}</td>
                    <td className="py-3 px-4" dir="ltr">
                      <span className="font-mono">{op.phoneRaw}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{op.city}</td>
                    <td className="py-3 px-4">
                      <button
                        className={`px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                          op.certLevel >= 1
                            ? "bg-green-100 text-green-700 hover:bg-green-200"
                            : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        }`}
                        onClick={() =>
                          runRowAction(() =>
                            updateOperatorCertLevel(op.id, op.certLevel >= 1 ? 0 : 1)
                          )
                        }
                        title={op.certLevel >= 1 ? "הסר הסמכה" : "הגדר כמוסמך"}
                      >
                        {op.certLevel >= 1 ? "מוסמך" : "לא מוסמך"}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      {op.canBeAchmash ? (
                        <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-700">
                          כל המתקנים
                        </span>
                      ) : op.certLevel >= 1 ? (
                        <div className="relative">
                          <button
                            className="text-xs px-2 py-1 bg-green-50 text-green-700 border border-green-200 rounded hover:bg-green-100 transition-colors"
                            onClick={() => setCertFacilityOpId(certFacilityOpId === op.id ? null : op.id)}
                          >
                            {(op.certifiedFacilityIds?.length || 0) === 0
                              ? "בחר מתקנים"
                              : `${op.certifiedFacilityIds.length} מתקנים`}
                          </button>
                          {certFacilityOpId === op.id && (
                            <div className="absolute z-20 top-full mt-1 right-0 bg-white border border-slate-200 rounded-lg shadow-lg p-2 min-w-[180px]">
                              {activeFacilities.map(f => {
                                const checked = op.certifiedFacilityIds?.includes(f.id) ?? false;
                                return (
                                  <label key={f.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer text-sm">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        const current = op.certifiedFacilityIds || [];
                                        const next = checked
                                          ? current.filter(id => id !== f.id)
                                          : [...current, f.id];
                                        updateOperator(op.id, { certifiedFacilityIds: next });
                                      }}
                                      className="w-3.5 h-3.5 rounded border-slate-300"
                                    />
                                    <span>{f.name}</span>
                                  </label>
                                );
                              })}
                              {activeFacilities.length === 0 && (
                                <p className="text-xs text-slate-400 px-2 py-1">אין מתקנים פעילים</p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        className={`px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                          op.canBeAchmash
                            ? "bg-orange-100 text-orange-700 hover:bg-orange-200"
                            : "bg-slate-100 text-slate-400 hover:bg-slate-200"
                        }`}
                        onClick={() => runRowAction(() => updateOperator(op.id, { canBeAchmash: !op.canBeAchmash }))}
                        title={op.canBeAchmash ? "הסר כשירות אחמ\"ש" : "הגדר ככשיר לאחמ\"ש"}
                      >
                        {op.canBeAchmash ? "כשיר" : "לא"}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                        op.active ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                      }`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
                        {op.active ? "פעיל" : "מושבת"}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex gap-2">
                        <button
                          className="btn-secondary text-xs px-3 py-1.5"
                          onClick={() => openEditModal(op)}
                          title="ערוך עובד"
                        >
                          עריכה
                        </button>
                        <button
                          className={`btn-secondary text-xs px-3 py-1.5 ${
                            op.active ? "hover:bg-red-100" : "hover:bg-green-100"
                          }`}
                          onClick={() => runRowAction(() => setOperatorActive(op.id, !op.active))}
                          title={op.active ? "השבת עובד" : "הפעל עובד"}
                        >
                          {op.active ? "השבת" : "הפעל"}
                        </button>
                        <button
                          className="text-xs px-3 py-1.5 bg-red-100 text-red-700 rounded hover:bg-red-200 transition-colors"
                          onClick={() => handleDeleteOperator(op)}
                          title="מחק עובד"
                        >
                          מחק
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-500">
                      <div className="flex flex-col items-center gap-3">
                        <p>לא נמצאו עובדים</p>
                        {search && (
                          <button
                            className="text-blue-600 hover:text-blue-700 underline text-sm"
                            onClick={() => setSearch("")}
                          >
                            נקה חיפוש
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Operator Modal */}
      {editingOperator && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg mx-4 space-y-4" dir="rtl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">עריכת עובד</h3>
              <button
                className="text-slate-400 hover:text-slate-600 text-xl"
                onClick={() => setEditingOperator(null)}
              >
                &times;
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">שם מלא</label>
                <input
                  className="input"
                  value={editForm.fullName}
                  onChange={(e) => setEditForm((s) => ({ ...s, fullName: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">מספר טלפון</label>
                <input
                  className="input"
                  value={editForm.phoneRaw}
                  onChange={(e) => setEditForm((s) => ({ ...s, phoneRaw: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">עיר</label>
                <input
                  className="input"
                  value={editForm.city}
                  onChange={(e) => setEditForm((s) => ({ ...s, city: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                className="btn-primary flex-1"
                onClick={saveEdit}
                disabled={editSaving}
              >
                {editSaving ? "שומר..." : "שמור שינויים"}
              </button>
              <button
                className="btn-secondary flex-1"
                onClick={() => setEditingOperator(null)}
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
