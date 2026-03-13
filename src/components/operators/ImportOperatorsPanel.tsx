"use client";

import { useState } from "react";
import { callImportOperatorsFromXlsx } from "@/services/callables";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? "");
      const b64 = raw.split(",")[1] ?? raw;
      resolve(b64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ImportOperatorsPanel() {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<{
    imported: number;
    updated: number;
    rejected: number;
    rejectedRows: Array<{ rowIndex: number; reason: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File) {
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const b64 = await fileToBase64(file);
      const out = await callImportOperatorsFromXlsx(b64, file.name);
      setReport(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-purple-100 flex items-center justify-center">
          <span className="text-xl">📥</span>
        </div>
        <div>
          <h3 className="font-semibold text-lg">ייבוא עובדים מאקסל</h3>
          <p className="text-sm text-slate-500">ייבוא המוני מקובץ Excel (XLSX)</p>
        </div>
      </div>

      <div className="bg-blue-50 rounded-lg p-4 text-sm text-blue-800">
        <p className="font-medium mb-2">📋 דרישות הקובץ:</p>
        <ul className="space-y-1 list-disc pr-6">
          <li>סיומת: .xlsx או .xls</li>
          <li>שם הגיליון: "רשימת עובדים 2026" או "employees_import_for_firebase"</li>
          <li>שורת כותרות בשורה מספר 3</li>
          <li>עמודות נדרשות: "שם מלא", "מספר טלפון", "עיר"</li>
        </ul>
      </div>

      <div className="space-y-3">
        <label className="block">
          <div className="flex items-center justify-center gap-3 p-6 border-2 border-dashed border-slate-300 rounded-lg hover:border-blue-400 hover:bg-blue-50/50 transition-colors cursor-pointer">
            <input
              className="hidden"
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={loading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
              }}
              id="xlsx-import"
            />
            <label htmlFor="xlsx-import" className="cursor-pointer flex items-center gap-3">
              <span className="text-3xl">📄</span>
              <div className="text-right">
                <p className="font-medium text-slate-700">
                  {loading ? "מעבד את הקובץ..." : "בחר קובץ Excel"}
                </p>
                <p className="text-sm text-slate-500">לחץ כאן או גרור קובץ לאזור זה</p>
              </div>
            </label>
          </div>
        </label>

        {loading && (
          <div className="flex items-center justify-center gap-3 py-4 text-slate-600">
            <span className="w-5 h-5 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin"></span>
            <span>מייבא עובדים, אנא המתן...</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 bg-red-50 text-red-700 p-4 rounded-lg">
            <span className="text-xl">⚠️</span>
            <div>
              <p className="font-medium">שגיאה בייבוא</p>
              <p className="text-sm">{error}</p>
            </div>
          </div>
        )}

        {report && (
          <div className="bg-green-50 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-green-800">
              <span className="text-2xl">✅</span>
              <span className="font-semibold">הייבוא הושלם בהצלחה!</span>
            </div>

            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="bg-white rounded-lg p-3">
                <div className="text-2xl font-bold text-green-600">{report.imported}</div>
                <div className="text-sm text-slate-600">עובדים חדשים</div>
              </div>
              <div className="bg-white rounded-lg p-3">
                <div className="text-2xl font-bold text-blue-600">{report.updated}</div>
                <div className="text-sm text-slate-600">עובדים עודכנו</div>
              </div>
              <div className="bg-white rounded-lg p-3">
                <div className="text-2xl font-bold text-red-600">{report.rejected}</div>
                <div className="text-sm text-slate-600">נדחו</div>
              </div>
            </div>

            {report.rejectedRows.length > 0 && (
              <details className="bg-white rounded-lg p-3">
                <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900">
                  פירוט שגיאות ({report.rejectedRows.length} שורות)
                </summary>
                <ul className="mt-3 space-y-2 text-sm">
                  {report.rejectedRows.map((r, i) => (
                    <li key={`${r.rowIndex}-${i}`} className="flex items-start gap-2 text-red-600">
                      <span className="font-mono bg-red-50 px-2 py-0.5 rounded">שורה {r.rowIndex}</span>
                      <span className="text-slate-600">{r.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
