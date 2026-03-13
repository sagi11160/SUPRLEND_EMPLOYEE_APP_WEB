"use client";

import { useState } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useAuthSession } from "@/hooks/useAuthSession";
import { createFacility, updateFacility, deleteFacility } from "@/services/client-facilities";

type FacilityRow = {
  id: string;
  name: string;
  active: boolean;
  defaultCapacity: number;
  defaultMinCertified: number;
  defaultMaxNonCertified: number | null;
  isAchmashFacility?: boolean;
};

export function FacilitiesPanel({
  canCreate = true,
  canEdit = true,
  canDelete = true
}: {
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const facilities = useRealtimeCollection<FacilityRow>("facilities", {
    orderByField: "name",
    orderDirection: "asc"
  });

  const [form, setForm] = useState({
    name: "",
    active: true,
    defaultCapacity: 5,
    defaultMinCertified: 1,
    isAchmashFacility: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Edit modal state
  const [editingFacility, setEditingFacility] = useState<FacilityRow | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    defaultCapacity: 5,
    defaultMinCertified: 1,
    isAchmashFacility: false,
  });
  const [editSaving, setEditSaving] = useState(false);

  // Total capacity
  const totalCapacity = facilities.rows
    .filter(f => f.active)
    .reduce((sum, f) => sum + f.defaultCapacity, 0);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await createFacility({
        name: form.name,
        active: form.active,
        defaultCapacity: form.defaultCapacity,
        defaultMinCertified: form.defaultMinCertified,
        defaultMaxNonCertified: null,
        isAchmashFacility: form.isAchmashFacility,
      });
      setForm((s) => ({ ...s, name: "" }));
      setSuccess("המתקן נוסף בהצלחה");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(f: FacilityRow) {
    setEditingFacility(f);
    setEditForm({
      name: f.name,
      defaultCapacity: f.defaultCapacity,
      defaultMinCertified: f.defaultMinCertified,
      isAchmashFacility: Boolean(f.isAchmashFacility),
    });
  }

  async function saveEdit() {
    if (!editingFacility) return;
    setEditSaving(true);
    setError(null);
    try {
      await updateFacility(editingFacility.id, {
        name: editForm.name.trim(),
        defaultCapacity: editForm.defaultCapacity,
        defaultMinCertified: editForm.defaultMinCertified,
        isAchmashFacility: editForm.isAchmashFacility,
      });
      setSuccess(`המתקן "${editForm.name}" עודכן בהצלחה`);
      setEditingFacility(null);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEditSaving(false);
    }
  }

  async function handleDeleteFacility(facilityId: string, facilityName: string) {
    if (!confirm(`למחוק את המתקן "${facilityName}"?`)) return;

    try {
      await deleteFacility(facilityId);
      setSuccess(`המתקן "${facilityName}" נמחק`);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
          <span className="text-2xl">🏢</span>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">ניהול מתקנים</h1>
          <p className="text-slate-500">נהל מתקנים והגדרות קיבולת</p>
        </div>
      </div>

      {/* Total Capacity Summary */}
      <div className="card bg-blue-50 border-blue-200">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-blue-800">סה&quot;כ קיבולת (מתקנים פעילים)</span>
          <span className="text-2xl font-bold text-blue-700">{totalCapacity} עובדים</span>
        </div>
      </div>

      {/* Add Facility Form */}        {canCreate && (      <div className="card space-y-3">
        <h3 className="font-semibold text-lg">הוספת מתקן חדש</h3>
        <form className="grid gap-3 md:grid-cols-4" onSubmit={add}>
          <input
            className="input"
            placeholder="שם מתקן"
            value={form.name}
            onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
            required
          />
          <div className="space-y-1">
            <label className="text-xs text-slate-500">קיבולת</label>
            <input
              className="input"
              type="number"
              min="1"
              value={form.defaultCapacity}
              onChange={(e) => setForm((s) => ({ ...s, defaultCapacity: Number(e.target.value) }))}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">מינימום מוסמכים</label>
            <input
              className="input"
              type="number"
              min="0"
              value={form.defaultMinCertified}
              onChange={(e) => setForm((s) => ({ ...s, defaultMinCertified: Number(e.target.value) }))}
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <input
                type="checkbox"
                className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                checked={form.isAchmashFacility}
                onChange={(e) => setForm((s) => ({ ...s, isAchmashFacility: e.target.checked }))}
              />
              <span>{`מתקן אחמ"שים`}</span>
            </label>
          </div>
          <button className="btn-primary" disabled={loading}>
            {loading ? "שומר..." : "הוסף מתקן"}
          </button>
        </form>
        {error && <div className="text-red-700 text-sm bg-red-50 px-3 py-2 rounded">{error}</div>}
        {success && <div className="text-green-700 text-sm bg-green-50 px-3 py-2 rounded">{success}</div>}
      </div>
      )}

      {/* Facilities List */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <h3 className="font-semibold text-lg">מתקנים קיימים</h3>
          <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-full text-sm">
            {facilities.rows.length} מתקנים
          </span>
        </div>

        {facilities.loading && (
          <div className="flex items-center justify-center py-8 text-slate-500">
            <span className="w-5 h-5 border-2 border-slate-300 border-t-green-600 rounded-full animate-spin mr-2"></span>
            טוען מתקנים...
          </div>
        )}

        {!facilities.loading && facilities.rows.length === 0 && (
          <div className="py-12 text-center text-slate-500">
            <span className="text-4xl">🏢</span>
            <p className="mt-2">אין מתקנים עדיין</p>
          </div>
        )}

        {!facilities.loading && facilities.rows.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="text-right py-3 px-4 font-semibold">מתקן</th>
                <th className="text-right py-3 px-4 font-semibold">פעיל</th>
                <th className="text-right py-3 px-4 font-semibold">קיבולת</th>
                <th className="text-right py-3 px-4 font-semibold">מינ&apos; מוסמכים</th>
                <th className="text-right py-3 px-4 font-semibold">{`אחמ"ש`}</th>
                <th className="text-right py-3 px-4 font-semibold">פעולות</th>
              </tr>
            </thead>
            <tbody>
              {facilities.rows.map((f) => (
                <tr key={f.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-3 px-4 font-medium">{f.name}</td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${f.active ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                      {f.active ? "פעיל" : "מושבת"}
                    </span>
                  </td>
                  <td className="py-3 px-4">{f.defaultCapacity}</td>
                  <td className="py-3 px-4">{f.defaultMinCertified}</td>
                  <td className="py-3 px-4">
                    {f.isAchmashFacility ? (
                      <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-700">✓</span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex gap-2">
                      {canEdit && (
                        <>
                          <button
                            className="btn-secondary text-xs px-3 py-1"
                            onClick={() => openEditModal(f)}
                          >
                            ערוך
                          </button>
                          <button
                            className="btn-secondary text-xs px-3 py-1"
                            onClick={async () => {
                              try {
                                await updateFacility(f.id, { active: !f.active });
                              } catch (err) {
                                setError(err instanceof Error ? err.message : String(err));
                              }
                            }}
                          >
                            {f.active ? "השבת" : "הפעל"}
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button
                          className="text-xs px-3 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200 transition-colors"
                          onClick={() => handleDeleteFacility(f.id, f.name)}
                        >
                          מחק
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Edit Facility Modal */}
      {editingFacility && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4 space-y-4" dir="rtl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">עריכת מתקן</h3>
              <button
                className="text-slate-400 hover:text-slate-600 text-xl"
                onClick={() => setEditingFacility(null)}
              >
                &times;
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">שם מתקן</label>
                <input
                  className="input"
                  value={editForm.name}
                  onChange={(e) => setEditForm((s) => ({ ...s, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">קיבולת</label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  value={editForm.defaultCapacity}
                  onChange={(e) => setEditForm((s) => ({ ...s, defaultCapacity: Number(e.target.value) }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-slate-700">מינימום מוסמכים</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  value={editForm.defaultMinCertified}
                  onChange={(e) => setEditForm((s) => ({ ...s, defaultMinCertified: Number(e.target.value) }))}
                />
              </div>
              <div className="pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-sm">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    checked={editForm.isAchmashFacility}
                    onChange={(e) => setEditForm((s) => ({ ...s, isAchmashFacility: e.target.checked }))}
                  />
                  <span className="font-medium text-slate-700">{`מתקן אחמ"שים`}</span>
                </label>
                <p className="text-xs text-slate-400 mt-1">{`רק אחמ"שים ישובצו למתקן זה`}</p>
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
                onClick={() => setEditingFacility(null)}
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
