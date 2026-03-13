"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function AuthGate({
  children,
  fallbackPath = "/"
}: {
  children: React.ReactNode;
  fallbackPath?: string;
}) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem("authenticated") === "true") {
      setAuthorized(true);
    } else {
      router.replace(fallbackPath as any);
    }
  }, [router, fallbackPath]);

  if (!authorized) return null;

  return <>{children}</>;
}
