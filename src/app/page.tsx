"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { SplashScreen } from "@/components/SplashScreen";
import { API_BASE } from "@/lib/api-config";

export default function HomePage() {
  const [showSplash, setShowSplash] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  if (showSplash) {
    return <SplashScreen onFinish={handleSplashFinish} />;
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "אימייל או סיסמה שגויים");
        return;
      }

      const userSession = {
        uid: data.uid,
        fullName: data.fullName,
        email: data.email,
        role: data.role,
        permissions: data.permissions,
      };
      sessionStorage.setItem("authenticated", "true");
      sessionStorage.setItem("currentUser", JSON.stringify(userSession));
      sessionStorage.setItem("authToken", data.token);
      router.push("/dashboard");
    } catch {
      setError("שגיאה בהתחברות. ודא שהשרת פעיל.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6" style={{ background: "linear-gradient(135deg, var(--brand-900) 0%, var(--brand-700) 55%, var(--brand-950) 100%)" }}>
      <section className="max-w-sm w-full space-y-6">
        {/* Logo */}
        <div className="text-center space-y-4">
          <div className="flex justify-center">
            <div className="relative">
              <div
                className="absolute inset-0 rounded-2xl blur-xl opacity-30"
                style={{ background: "radial-gradient(circle, rgb(147 197 253 / 0.5) 0%, transparent 70%)" }}
              />
              <div className="relative w-20 h-20 rounded-2xl bg-white flex items-center justify-center shadow-2xl">
                <img
                  src="/Superlend_logo.png"
                  alt="Superlend Logo"
                  className="w-14 h-14 object-contain"
                />
              </div>
            </div>
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              מערכת שיבוץ עובדים
            </h1>
            <p className="text-blue-100 text-sm mt-1">כניסה מאובטחת למערכת הניהול</p>
          </div>
        </div>

        {/* Login Form */}
        <form onSubmit={handleLogin} className="card space-y-4 border-blue-100/80">

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">שם משתמש / אימייל</label>
            <input
              type="text"
              className="input w-full"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="הזן שם משתמש או אימייל"
              autoComplete="username"
              dir="ltr"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">סיסמה</label>
            <input
              type="password"
              className="input w-full"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="הזן סיסמה"
              autoComplete="current-password"
              dir="ltr"
            />
          </div>

          {error && (
            <div className="text-sm text-red-600 text-center">{error}</div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl font-bold text-white transition-all duration-200 hover:opacity-90 hover:scale-[1.02] active:scale-[0.99] disabled:opacity-60"
            style={{
              background: "var(--brand-700)",
              boxShadow: "0 4px 20px rgb(29 78 216 / 0.35)"
            }}
          >
            {loading ? "מתחבר..." : "כניסה למערכת"}
          </button>
        </form>

        <div className="text-center">
          <p className="text-xs text-blue-300">
            © 2026 Superlend — מערכת ניהול שיבוץ עובדים
          </p>
        </div>
      </section>
    </main>
  );
}
