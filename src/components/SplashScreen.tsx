"use client";

import { useEffect, useState } from "react";

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const [fadeOut, setFadeOut] = useState(false);
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    const textTimer = setTimeout(() => setShowText(true), 300);
    const fadeTimer = setTimeout(() => {
      setFadeOut(true);
      setTimeout(onFinish, 600);
    }, 2200);

    return () => {
      clearTimeout(textTimer);
      clearTimeout(fadeTimer);
    };
  }, [onFinish]);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center transition-opacity duration-600 ${
        fadeOut ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      style={{
        background: "linear-gradient(135deg, #172554 0%, #1e3a8a 30%, #1d4ed8 70%, #2563eb 100%)"
      }}
    >
      {/* Background glow effect */}
      <div
        className="absolute w-[500px] h-[500px] rounded-full opacity-20"
        style={{
          background: "radial-gradient(circle, rgba(129,140,248,0.4) 0%, transparent 70%)",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)"
        }}
      />

      <div className="relative text-center space-y-8">
        {/* Logo */}
        <div className="flex justify-center">
          <div className="relative">
            <div
              className="absolute inset-0 rounded-3xl blur-2xl opacity-40"
              style={{ background: "linear-gradient(135deg, #60a5fa, #2563eb)" }}
            />
            <div className="relative w-28 h-28 rounded-3xl bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <img
                src="/Superlend_logo.png"
                alt="Superlend Logo"
                className="w-20 h-20 object-contain"
              />
            </div>
          </div>
        </div>

        {/* Text */}
        <div
          className={`space-y-3 transition-all duration-700 ${
            showText ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
          }`}
        >
          <h1 className="text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            Superlend
          </h1>
          <p className="text-lg text-blue-200 font-light">
            מערכת שיבוץ עובדים חכמה
          </p>
        </div>

        {/* Loading indicator */}
        <div className="flex justify-center gap-1.5">
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className="w-2 h-2 rounded-full bg-white/60"
              style={{
                animation: "bounce 1s ease-in-out infinite",
                animationDelay: `${i * 150}ms`
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
