"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { getIdTokenResult, onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestore } from "@/lib/firebase-client";
import { normalizeRole, type AppRole } from "@/domain/rbac/permissions";

export interface AuthSessionState {
  loading: boolean;
  user: User | null;
  role: AppRole;
  email: string;
}

const INITIAL_STATE: AuthSessionState = {
  loading: true,
  user: null,
  role: "ANON",
  email: ""
};

const BOOTSTRAP_ADMIN_EMAILS = new Set(
  (process.env.NEXT_PUBLIC_BOOTSTRAP_ADMIN_EMAILS || "")
    .split(",")
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

export function useAuthSession(): AuthSessionState {
  const [state, setState] = useState<AuthSessionState>(INITIAL_STATE);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(firebaseAuth, async (user) => {
      if (!active) return;
      if (!user) {
        setState({
          loading: false,
          user: null,
          role: "ANON",
          email: ""
        });
        return;
      }

      try {
        const tokenResult = await getIdTokenResult(user, true);
        const normalizedRole = normalizeRole(tokenResult.claims.role);
        let resolvedRole: AppRole = normalizedRole;
        const email = String(user.email ?? "").toLowerCase();

        if (BOOTSTRAP_ADMIN_EMAILS.has(email)) {
          resolvedRole = "ADMIN";
        }

        if (resolvedRole === "ANON") {
          const userDoc = await getDoc(doc(firestore, "users", user.uid)).catch(() => null);
          const userDocRole = userDoc?.exists() ? normalizeRole(userDoc.data().role) : "ANON";
          resolvedRole = userDocRole === "ANON" ? "VIEWER" : userDocRole;
        }

        if (!active) return;
        setState({
          loading: false,
          user,
          role: resolvedRole,
          email: user.email ?? ""
        });
      } catch {
        if (!active) return;
        setState({
          loading: false,
          user,
          role: "VIEWER",
          email: user.email ?? ""
        });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}
