import "./globals.css";
import type { Metadata } from "next";
import { FirebaseAnalyticsInit } from "@/components/analytics/FirebaseAnalyticsInit";

export const metadata: Metadata = {
  title: "Superlend | מערכת שיבוץ עובדים",
  description: "שיבוץ עובדים אוטומטי בזמן אמת (Firebase + Twilio WhatsApp)"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-heebo antialiased">
        <FirebaseAnalyticsInit />
        {children}
      </body>
    </html>
  );
}
