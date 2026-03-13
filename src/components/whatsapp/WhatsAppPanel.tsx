"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { API_BASE } from "@/lib/api-config";

interface WhatsAppPanelProps {
  onConnectionChange?: (connected: boolean) => void;
  canSendMessages?: boolean;
  canResetConnection?: boolean;
}

export function WhatsAppPanel({
  onConnectionChange,
  canSendMessages = true,
  canResetConnection = true,
}: WhatsAppPanelProps) {
  const [isConnected, setIsConnected] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("disconnected");
  const [loading, setLoading] = useState(false);
  const [connectedPhone, setConnectedPhone] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [testMessage, setTestMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOnline, setServerOnline] = useState(false);
  const [checkingServer, setCheckingServer] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  // Quick test state
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testResponse, setTestResponse] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  // Custom message state
  const [customPhone, setCustomPhone] = useState("");
  const [customMessage, setCustomMessage] = useState("");

  // Abort controller for polling loops
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  // Check server connection
  const checkServer = useCallback(async () => {
    setCheckingServer(true);
    try {
      const response = await fetch(`${API_BASE}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(3000)
      });
      if (response.ok) {
        setServerOnline(true);
        return true;
      }
      setServerOnline(false);
      return false;
    } catch {
      setServerOnline(false);
      return false;
    } finally {
      setCheckingServer(false);
    }
  }, []);

  // Poll for status updates with exponential backoff when server is down
  useEffect(() => {
    const ONLINE_INTERVAL = 3000;
    const MAX_OFFLINE_INTERVAL = 60_000;
    let pollInterval = ONLINE_INTERVAL;
    let timeoutId: ReturnType<typeof setTimeout>;
    let offlineLogged = false;

    const pollStatus = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/whatsapp/status`, {
          signal: AbortSignal.timeout(3000)
        });
        const data = await response.json();

        setServerOnline(true);
        setIsConnected(data.connected);
        setStatus(data.status);
        if (data.phoneNumber) setConnectedPhone(data.phoneNumber);
        pollInterval = ONLINE_INTERVAL;
        if (offlineLogged) {
          offlineLogged = false;
          console.log("WhatsApp server reconnected");
        }

        if (data.connected) {
          onConnectionChange?.(true);
          setQrCode(null);
        } else if (data.status === "qr_ready") {
          fetchQRCode();
        }
      } catch {
        setServerOnline(false);
        if (!offlineLogged) {
          offlineLogged = true;
          console.log("WhatsApp server offline, polling reduced.");
        }
        pollInterval = Math.min(pollInterval * 2, MAX_OFFLINE_INTERVAL);
      }
      timeoutId = setTimeout(pollStatus, pollInterval);
    };

    pollStatus();

    return () => clearTimeout(timeoutId);
  }, [onConnectionChange]);

  const fetchQRCode = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/qr`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Server error ${response.status}: ${text.slice(0, 200)}`);
      }
      const data = await response.json();

      if (data.qrImage) {
        setQrCode(data.qrImage);
        setStatus(data.status);
      }
    } catch (err) {
      console.error("Error fetching QR:", err);
    }
  };

  const bootstrapStatus = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/status`, {
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) return;

      const data = await response.json();
      setServerOnline(true);
      setIsConnected(Boolean(data.connected));
      setStatus(data.status || "disconnected");
      if (data.phoneNumber) setConnectedPhone(data.phoneNumber);

      if (data.connected) {
        onConnectionChange?.(true);
        setQrCode(null);
        return;
      }

      if (data.status === "qr_ready") {
        await fetchQRCode();
      }
    } catch {
      // keep existing state and let polling continue
    }
  }, [onConnectionChange]);

  useEffect(() => {
    bootstrapStatus();
  }, [bootstrapStatus]);

  const handleConnect = async () => {
    if (!canResetConnection) {
      setError("אין לך הרשאה לחיבור/איפוס WhatsApp");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      // Connect without clearing saved session
      const response = await fetch(`${API_BASE}/api/whatsapp/connect`, { method: "POST" });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Server error ${response.status}: ${text.slice(0, 200)}`);
      }
      const data = await response.json();

      if (data.qrImage) {
        setQrCode(data.qrImage);
        setStatus(data.status);
      } else if (data.status === "connected") {
        setIsConnected(true);
        setStatus("connected");
        onConnectionChange?.(true);
      } else if (data.status === "qr_ready") {
        setStatus("qr_ready");
        await fetchQRCode();
      } else if (data.status === "initializing" || data.status === "authenticated") {
        setStatus(data.status);
        // allow poller/bootstrap to complete instead of showing a false error
        await bootstrapStatus();
      } else {
        setError("לא התקבל QR Code. נסה שוב בעוד מספר שניות.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetConnection = async () => {
    if (!canResetConnection) {
      setError("אין לך הרשאה לאיפוס WhatsApp");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/reset`, { method: "POST" });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Server error ${response.status}: ${text.slice(0, 200)}`);
      }

      const data = await response.json();
      if (data.qrImage) {
        setQrCode(data.qrImage);
        setStatus(data.status);
      } else if (data.status === "connected") {
        setIsConnected(true);
        setStatus("connected");
        onConnectionChange?.(true);
      } else if (data.status === "qr_ready") {
        setStatus("qr_ready");
        await fetchQRCode();
      } else if (data.status === "initializing" || data.status === "authenticated") {
        setStatus(data.status);
        await bootstrapStatus();
      } else {
        setError("לא התקבל QR Code חדש. נסה שוב בעוד מספר שניות.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    if (!canResetConnection) {
      setError("אין לך הרשאה לניתוק WhatsApp");
      return;
    }
    if (!confirm("להתנתק מווטסאפ?")) return;

    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/disconnect`, { method: "POST" });
      if (!response.ok) {
        throw new Error("Disconnect failed");
      }
      // Only then update state
      setIsConnected(false);
      setQrCode(null);
      setStatus("disconnected");
      onConnectionChange?.(false);
    } catch (err) {
      console.error("Error disconnecting:", err);
    }
  };

  // Quick test: send message and poll for response
  const handleQuickTest = async () => {
    if (!canSendMessages) {
      setTestStatus("failed");
      setTestError("אין לך הרשאה לשליחת הודעות WhatsApp");
      return;
    }
    if (!phoneNumber.trim()) return;

    setSending(true);
    setTestStatus("sending");
    setTestResponse(null);
    setTestError(null);
    abortRef.current = new AbortController();

    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneNumber.trim(),
          operatorName: testMessage.trim() || undefined
        }),
        signal: abortRef.current?.signal
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Server error ${response.status}: ${text.slice(0, 200)}`);
      }

      const data = await response.json();

      if (data.status === "failed") {
        setTestStatus("failed");
        setTestError(data.error || "שגיאה בשליחה");
        setSending(false);
        return;
      }

      setTestStatus("waiting");

      // Poll for response (every 2s, up to 2 minutes)
      const testId = data.testId;
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 2000));
        try {
          const pollRes = await fetch(`${API_BASE}/api/whatsapp/test/${testId}`, {
            signal: abortRef.current?.signal
          });
          if (!pollRes.ok) continue;
          const pollData = await pollRes.json();

          if (pollData.status === "response_received") {
            setTestStatus("done");
            setTestResponse(pollData.response);
            setSending(false);
            return;
          }
          if (pollData.status === "failed") {
            setTestStatus("failed");
            setTestError(pollData.error || "שגיאה");
            setSending(false);
            return;
          }
        } catch {
          // ignore poll errors
        }
      }

      // Timeout
      setTestStatus("failed");
      setTestError("לא התקבלה תגובה תוך 2 דקות");
    } catch (err) {
      setTestStatus("failed");
      setTestError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  // Send custom free-text message
  const handleSendTestMessage = async () => {
    if (!canSendMessages) {
      alert("אין לך הרשאה לשליחת הודעות WhatsApp");
      return;
    }
    if (!customMessage.trim()) {
      alert("נא להזין הודעה");
      return;
    }
    if (!customPhone.trim()) {
      alert("נא להזין מספר טלפון");
      return;
    }

    setSending(true);
    try {
      const response = await fetch(`${API_BASE}/api/whatsapp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: customPhone,
          message: customMessage
        })
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Server error ${response.status}: ${text.slice(0, 200)}`);
      }

      const data = await response.json();

      if (data.success) {
        alert("ההודעה נשלחה בהצלחה!");
        setCustomMessage("");
      } else {
        alert("שגיאה: " + (data.error || "לא ידועה"));
      }
    } catch (err) {
      alert("שגיאה בשליחת ההודעה: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSending(false);
    }
  };

  const getStatusLabel = () => {
    switch (status) {
      case "connected":
        return "מחובר";
      case "qr_ready":
        return "ממתין לסריקה";
      case "authenticated":
        return "מאומת";
      case "auth_failure":
        return "שגיאת אימות";
      case "disconnected":
        return "מנותק";
      case "initializing":
        return "מאתחל...";
      case "init_failed":
        return "אתחול נכשל";
      default:
        return status;
    }
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
          <span className="text-2xl">📱</span>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">התחברות לווטסאפ</h1>
          <p className="text-slate-500">חבר את הווטסאפ שלך לשליחת הודעות אוטומטיות</p>
        </div>
      </div>

      {/* Connection Status */}
      <div className={`card ${isConnected ? "bg-green-50 border-green-200" : "bg-slate-50 border-slate-200"}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className={`w-3 h-3 rounded-full ${isConnected ? "bg-green-500" : "bg-red-500"}`}></span>
            <span className="font-medium">{getStatusLabel()}</span>
            {isConnected && connectedPhone && (
              <span className="text-slate-500">({connectedPhone})</span>
            )}
          </div>
          {isConnected && (
            <button
              className="btn-secondary text-red-600 hover:bg-red-50"
              onClick={handleDisconnect}
            >
              התנתק
            </button>
          )}
        </div>
      </div>

      {/* Server Connection */}
      <div className={`card border-2 ${serverOnline ? "bg-green-50 border-green-300" : "bg-red-50 border-red-300"}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
              serverOnline ? "bg-green-200" : "bg-red-200"
            }`}>
              <span className="text-xl">{serverOnline ? "✅" : "🖥️"}</span>
            </div>
            <div>
              <div className="font-semibold text-lg">
                {serverOnline ? "שרת מחובר" : "שרת לא מחובר"}
              </div>
              <div className="text-sm text-slate-600" dir="ltr">{API_BASE}</div>
            </div>
          </div>

          <button
            onClick={() => {
              if (!serverOnline) {
                navigator.clipboard.writeText("npm run dev:server");
                setCopiedCommand(true);
                setTimeout(() => setCopiedCommand(false), 3000);
                // Also check server in case it just came up
                checkServer();
              } else {
                checkServer();
              }
            }}
            disabled={checkingServer}
            className={`px-6 py-3 rounded-xl font-bold text-white transition-all shadow-lg ${
              serverOnline
                ? "bg-green-600 hover:bg-green-700"
                : copiedCommand
                  ? "bg-green-600"
                  : "bg-blue-600 hover:bg-blue-700 animate-pulse"
            }`}
          >
            {checkingServer ? (
              <span className="flex items-center gap-2">
                <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                בודק...
              </span>
            ) : serverOnline ? (
              <span className="flex items-center gap-2">
                <span>🔄</span>
                בדוק שוב
              </span>
            ) : copiedCommand ? (
              <span className="flex items-center gap-2">
                <span>✅</span>
                הפקודה הועתקה! הדבק בטרמינל
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span>📋</span>
                העתק פקודת הפעלה
              </span>
            )}
          </button>
        </div>

        {!serverOnline && (
          <div className="mt-4 p-4 bg-white/60 rounded-lg border border-red-200">
            <p className="font-medium text-red-800 mb-2">להפעלת השרת, העתק את הפקודה והדבק בטרמינל:</p>
            <button
              onClick={() => {
                navigator.clipboard.writeText("npm run dev:server");
                setCopiedCommand(true);
                setTimeout(() => setCopiedCommand(false), 2000);
              }}
              className="w-full bg-slate-800 hover:bg-slate-700 rounded-lg p-3 flex items-center justify-between transition-colors cursor-pointer group mb-2"
            >
              <code className="text-green-400 text-sm">npm run dev:server</code>
              <span className="text-slate-400 group-hover:text-white text-sm transition-colors">
                {copiedCommand ? "✅ הועתק!" : "📋 העתק"}
              </span>
            </button>
            <p className="text-xs text-slate-500">
              💡 טיפ: בפעם הבאה הרץ <code className="bg-slate-100 px-1 rounded">npm run dev</code> — זה מפעיל הכל יחד
            </p>
          </div>
        )}
      </div>

      {/* QR Code Display */}
      {!isConnected && (
        <div className="card space-y-6">
          <div className="space-y-4">
            <h3 className="font-semibold text-lg">סרוק את קוד ה-QR</h3>
            <p className="text-sm text-slate-500">
              1. לחץ על "חבר ווטסאפ" למטה<br />
              2. פתח את WhatsApp בטלפון שלך<br />
              3. עבור להגדרות ← מכשירים מקושרים ← קשר מכשיר<br />
              4. סרוק את קוד ה-QR המוצג למטה
            </p>

            {loading && (
              <div className="flex flex-col items-center justify-center py-8 gap-3">
                <span className="w-10 h-10 border-3 border-green-300 border-t-green-600 rounded-full animate-spin"></span>
                <p className="text-sm text-slate-500">מאתחל חיבור WhatsApp... (עד 20 שניות)</p>
              </div>
            )}

            {qrCode ? (
              <div className="flex flex-col items-center gap-4">
                <div className="bg-white p-4 rounded-lg border-2 border-green-200 shadow-lg">
                  <img src={qrCode} alt="WhatsApp QR Code" className="w-64 h-64" />
                </div>
                <p className="text-sm text-slate-500">סרוק עם הטלפון שלך</p>
                <button
                  className="btn-secondary text-sm"
                  onClick={handleResetConnection}
                  disabled={loading || !canResetConnection}
                >
                  🔄 QR חדש
                </button>
              </div>
            ) : !loading && (
              <button
                className="btn-primary mx-auto px-8 py-3 text-lg"
                onClick={handleConnect}
                disabled={loading || !serverOnline || !canResetConnection}
              >
                📱 חבר ווטסאפ
              </button>
            )}

            {error && (
              <div className="bg-red-50 text-red-700 p-4 rounded-lg text-center">
                <p>{error}</p>
                <button
                  className="btn-secondary mt-2 text-sm"
                  onClick={handleConnect}
                  disabled={loading || !canResetConnection}
                >
                  🔄 נסה שוב
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Test */}
      {isConnected && (
        <div className="card space-y-4 border-2 border-blue-200 bg-blue-50">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🧪</span>
            <div>
              <h3 className="font-semibold text-lg">בדיקה מהירה</h3>
              <p className="text-sm text-slate-500">שלח הודעת בדיקה לעובד וודא שהתגובה חוזרת</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex gap-3">
              <input
                type="tel"
                className="input flex-1"
                placeholder="מספר טלפון (לדוגמה: 972501234567)"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                dir="ltr"
              />
              <input
                type="text"
                className="input w-40"
                placeholder="שם העובד (אופציונלי)"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
              />
            </div>

            <button
              className="btn-primary w-full py-3"
              onClick={handleQuickTest}
              disabled={sending || !phoneNumber.trim() || !canSendMessages}
            >
              {sending ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                  {testStatus === 'sending' ? 'שולח...' : 'ממתין לתגובה...'}
                </span>
              ) : "🚀 שלח בדיקה"}
            </button>
          </div>

          {/* Test progress */}
          {testStatus && (
            <div className="space-y-2">
              <TestStep label="שליחת הודעה" status={
                testStatus === 'sending' ? 'active' :
                ['waiting', 'response_received', 'done'].includes(testStatus) ? 'done' :
                testStatus === 'failed' ? 'error' : 'pending'
              } />
              <TestStep label="ממתין לתגובה מהעובד" status={
                testStatus === 'waiting' ? 'active' :
                ['response_received', 'done'].includes(testStatus) ? 'done' :
                testStatus === 'failed' ? 'error' : 'pending'
              } />
              <TestStep label="תגובה התקבלה" status={
                testStatus === 'response_received' || testStatus === 'done' ? 'done' : 'pending'
              } detail={testResponse ?? undefined} />
            </div>
          )}

          {testStatus === 'failed' && testError && (
            <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{testError}</div>
          )}

          {testStatus === 'done' && (
            <div className="bg-green-50 border border-green-200 text-green-700 p-4 rounded-lg text-center">
              <span className="text-2xl">✅</span>
              <p className="font-medium mt-1">הבדיקה הצליחה! כל השלבים עובדים.</p>
              <p className="text-sm mt-1">תגובת העובד: <strong>"{testResponse}"</strong></p>
            </div>
          )}
        </div>
      )}

      {/* Send Custom Message */}
      {isConnected && (
        <details className="card">
          <summary className="font-semibold text-lg cursor-pointer">📤 שליחת הודעה חופשית</summary>
          <div className="space-y-3 mt-4">
            <input
              type="tel"
              className="input w-full"
              placeholder="מספר טלפון (לדוגמה: 972501234567)"
              value={customPhone}
              onChange={(e) => setCustomPhone(e.target.value)}
              dir="ltr"
            />
            <textarea
              className="input min-h-[100px]"
              placeholder="הקלד הודעה..."
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
            />
            <button
              className="btn-primary"
              onClick={handleSendTestMessage}
              disabled={sending || !canSendMessages}
            >
              {sending ? "שולח..." : "📤 שלח הודעה"}
            </button>
          </div>
        </details>
      )}
    </section>
  );
}

/** Step indicator for the quick test progress */
function TestStep({ label, status, detail }: { label: string; status: 'pending' | 'active' | 'done' | 'error'; detail?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      {status === 'pending' && <span className="w-6 h-6 rounded-full border-2 border-slate-300 flex-shrink-0" />}
      {status === 'active' && (
        <span className="w-6 h-6 rounded-full border-2 border-blue-500 border-t-transparent animate-spin flex-shrink-0" />
      )}
      {status === 'done' && (
        <span className="w-6 h-6 rounded-full bg-green-500 flex items-center justify-center text-white text-xs flex-shrink-0">✓</span>
      )}
      {status === 'error' && (
        <span className="w-6 h-6 rounded-full bg-red-500 flex items-center justify-center text-white text-xs flex-shrink-0">✗</span>
      )}
      <span className={status === 'active' ? 'font-medium text-blue-700' : status === 'done' ? 'text-green-700' : 'text-slate-500'}>
        {label}
        {detail && <span className="font-bold mr-1"> — "{detail}"</span>}
      </span>
    </div>
  );
}
