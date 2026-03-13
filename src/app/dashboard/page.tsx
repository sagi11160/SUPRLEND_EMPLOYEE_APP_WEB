"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DashboardApp } from "@/components/DashboardApp";

export default function DashboardPage() {
  const router = useRouter();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem("authenticated") !== "true") {
      router.replace("/");
    } else {
      setChecked(true);
    }
  }, [router]);

  if (!checked) return null;

  return <DashboardApp />;
}
