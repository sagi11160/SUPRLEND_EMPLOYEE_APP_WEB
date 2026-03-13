"use client";

import { useEffect } from "react";

export function FirebaseAnalyticsInit() {
  useEffect(() => {
    void import("@/lib/firebase-client")
      .then(({ getFirebaseAnalytics }) => getFirebaseAnalytics())
      .catch(() => null);
  }, []);

  return null;
}
