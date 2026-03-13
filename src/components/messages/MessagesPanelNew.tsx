"use client";

import { useState, useEffect, useMemo } from "react";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { collection, doc, setDoc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase-client";
import { MESSAGE_TEMPLATES } from "@/services/whatsapp-service";

type MessageRow = {
  id: string;
  shiftId: string;
  employeeId: string;
  employeeName: string;
  employeePhone: string;
  type: "initial" | "reminder" | "assignment" | "manager_alert" | "custom";
  content: string;
  status: "queued" | "scheduled" | "sent" | "delivered" | "failed";
  scheduledAt: string;
  sentAt: string | null;
  createdAt: string;
};

type MessageTemplate = {
  name: string;
  type: string;
  content: string;
};

const STATUS_LABELS: Record<string, string> = {
  queued: "בתור",
  scheduled: "מתוזמן",
  sent: "נשלח",
  delivered: "נמסר",
  failed: "נכשל"
};

const STATUS_COLORS: Record<string, string> = {
  queued: "bg-yellow-100 text-yellow-700",
  scheduled: "bg-blue-100 text-blue-700",
  sent: "bg-green-100 text-green-700",
  delivered: "bg-green-100 text-green-700",
  failed: "bg-red-100 text-red-700"
};

const TYPE_LABELS: Record<string, string> = {
  initial: "הודעה ראשונית",
  reminder: "תזכורת",
  assignment: "שיבוץ",
  manager_alert: "התראת מנהל",
  custom: "הודעה מותאמת"
};

export function MessagesPanelNew() {
  const messages = useRealtimeCollection<MessageRow>("messages", {
    orderByField: "createdAt",
    orderDirection: "desc"
  });

  const [showNewMessage, setShowNewMessage] = useState(false);
  const [newMessage, setNewMessage] = useState({
    employeePhone: "",
    content: ""
  });
  const [sending, setSending] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");

  // Templates state
  const [templates, setTemplates] = useState<MessageTemplate[]>([
    { name: "אישור הגעה למשמרת", type: "initial", content: MESSAGE_TEMPLATES.initial.content },
    { name: "תזכורת", type: "reminder", content: MESSAGE_TEMPLATES.reminder.content },
    { name: "שיבוץ", type: "assignment", content: MESSAGE_TEMPLATES.assignment.content },
    { name: "התראת מנהל", type: "manager_alert", content: MESSAGE_TEMPLATES.manager_alert.content }
  ]);

  const filteredMessages = useMemo(() =>
    messages.rows.filter(msg => {
      if (filterStatus !== "all" && msg.status !== filterStatus) return false;
      if (filterType !== "all" && msg.type !== filterType) return false;
      return true;
    }),
    [messages.rows, filterStatus, filterType]
  );

  const handleSendMessage = async () => {
    if (!newMessage.employeePhone.trim() || !newMessage.content.trim()) {
      alert("נא למלא את כל השדות");
      return;
    }

    setSending(true);
    try {
      const id = doc(collection(db, "messages")).id;
      const ref = doc(db, "messages", id);

      await setDoc(ref, {
        id,
        shiftId: "manual",
        employeeId: "manual",
        employeeName: "שליחה ידנית",
        employeePhone: newMessage.employeePhone,
        type: "custom",
        content: newMessage.content,
        status: "sent",
        scheduledAt: new Date().toISOString(),
        sentAt: new Date().toISOString(),
        createdAt: new Date().toISOString()
      });

      setNewMessage({ employeePhone: "", content: "" });
      setShowNewMessage(false);
      alert("ההודעה נשמרה!");
    } catch (err) {
      alert(`שגיאה בשליחת ההודעה: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSending(false);
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      return new Date(dateStr).toLocaleString("he-IL");
    } catch {
      return dateStr;
    }
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center">
            <span className="text-2xl">💬</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">הודעות</h1>
            <p className="text-slate-500">צפה ושלח הודעות WhatsApp</p>
          </div>
        </div>
        <button
          className="btn-primary"
          onClick={() => setShowNewMessage(!showNewMessage)}
        >
          {showNewMessage ? "✕ סגור" : "➕ הודעה חדשה"}
        </button>
      </div>

      {/* New Message Form */}
      {showNewMessage && (
        <div className="card space-y-4 bg-purple-50 border-purple-200">
          <h3 className="font-semibold text-lg">הודעה חדשה</h3>

          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium text-slate-700">מספר טלפון</label>
              <input
                type="tel"
                className="input w-full"
                placeholder="972501234567"
                value={newMessage.employeePhone}
                onChange={(e) => setNewMessage(s => ({ ...s, employeePhone: e.target.value }))}
                dir="ltr"
              />
            </div>

            <div>
              <label className="text-sm font-medium text-slate-700">תבניות הודעה</label>
              <select
                className="input w-full"
                onChange={(e) => {
                  const template = templates.find(t => t.name === e.target.value);
                  if (template) {
                    setNewMessage(s => ({ ...s, content: template.content }));
                  }
                }}
              >
                <option value="">בחר תבנית...</option>
                {templates.map(t => (
                  <option key={t.name} value={t.name}>{t.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm font-medium text-slate-700">תוכן ההודעה</label>
              <textarea
                className="input w-full min-h-[150px]"
                placeholder="הקלד את תוכן ההודעה..."
                value={newMessage.content}
                onChange={(e) => setNewMessage(s => ({ ...s, content: e.target.value }))}
              />
            </div>

            <div className="flex gap-3">
              <button
                className="btn-primary"
                onClick={handleSendMessage}
                disabled={sending}
              >
                {sending ? "שולח..." : "📤 שלח הודעה"}
              </button>
              <button
                className="btn-secondary"
                onClick={() => setShowNewMessage(false)}
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="card text-center">
          <div className="text-2xl font-bold text-slate-800">{messages.rows.length}</div>
          <div className="text-sm text-slate-500">סה״כ הודעות</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-yellow-600">
            {messages.rows.filter(m => m.status === "queued").length}
          </div>
          <div className="text-sm text-slate-500">בתור</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-blue-600">
            {messages.rows.filter(m => m.status === "scheduled").length}
          </div>
          <div className="text-sm text-slate-500">מתוזמנות</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-green-600">
            {messages.rows.filter(m => m.status === "sent" || m.status === "delivered").length}
          </div>
          <div className="text-sm text-slate-500">נשלחו</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-red-600">
            {messages.rows.filter(m => m.status === "failed").length}
          </div>
          <div className="text-sm text-slate-500">נכשלו</div>
        </div>
      </div>

      {/* Filters */}
      <div className="card flex flex-wrap gap-4 items-center">
        <span className="font-medium">סינון:</span>
        <select
          className="input !w-auto"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="all">כל הסטטוסים</option>
          <option value="queued">בתור</option>
          <option value="scheduled">מתוזמן</option>
          <option value="sent">נשלח</option>
          <option value="delivered">נמסר</option>
          <option value="failed">נכשל</option>
        </select>
        <select
          className="input !w-auto"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
        >
          <option value="all">כל הסוגים</option>
          <option value="initial">הודעה ראשונית</option>
          <option value="reminder">תזכורת</option>
          <option value="assignment">שיבוץ</option>
          <option value="manager_alert">התראת מנהל</option>
          <option value="custom">הודעה מותאמת</option>
        </select>
      </div>

      {/* Messages Table */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <h3 className="font-semibold text-lg">היסטוריית הודעות</h3>
          <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-full text-sm">
            {filteredMessages.length} הודעות
          </span>
        </div>

        {messages.loading && (
          <div className="flex items-center justify-center py-12 text-slate-500">
            <span className="w-5 h-5 border-2 border-slate-300 border-t-purple-600 rounded-full animate-spin ml-2"></span>
            טוען הודעות...
          </div>
        )}

        {!messages.loading && filteredMessages.length === 0 && (
          <div className="py-12 text-center text-slate-500">
            <span className="text-4xl">💬</span>
            <p className="mt-2">אין הודעות להצגה</p>
          </div>
        )}

        {!messages.loading && filteredMessages.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="text-right py-3 px-4 font-semibold">עובד</th>
                  <th className="text-right py-3 px-4 font-semibold">טלפון</th>
                  <th className="text-right py-3 px-4 font-semibold">סוג</th>
                  <th className="text-right py-3 px-4 font-semibold">סטטוס</th>
                  <th className="text-right py-3 px-4 font-semibold">מתוזמן ל</th>
                  <th className="text-right py-3 px-4 font-semibold">נשלח ב</th>
                </tr>
              </thead>
              <tbody>
                {filteredMessages.map((msg) => (
                  <tr key={msg.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium">{msg.employeeName}</td>
                    <td className="py-3 px-4 font-mono text-slate-600" dir="ltr">{msg.employeePhone}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-1 rounded-full text-xs bg-slate-100">
                        {TYPE_LABELS[msg.type] || msg.type}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[msg.status]}`}>
                        {STATUS_LABELS[msg.status] || msg.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{formatDate(msg.scheduledAt)}</td>
                    <td className="py-3 px-4 text-slate-600">{msg.sentAt ? formatDate(msg.sentAt) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Message Templates */}
      <div className="card space-y-4">
        <h3 className="font-semibold text-lg">תבניות הודעה</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {templates.map((template) => (
            <div key={template.name} className="bg-slate-50 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium">{template.name}</span>
                <span className="text-xs text-slate-500">{TYPE_LABELS[template.type]}</span>
              </div>
              <p className="text-sm text-slate-600 whitespace-pre-line">{template.content}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
