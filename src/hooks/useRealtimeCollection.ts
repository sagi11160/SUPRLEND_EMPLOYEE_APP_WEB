"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
  type QueryConstraint
} from "firebase/firestore";
import { firestore } from "@/lib/firebase-client";

export function useRealtimeCollection<T extends { id: string }>(
  collectionName: string,
  options?: {
    whereField?: string;
    whereOperator?: "==" | "!=" | ">" | ">=" | "<" | "<=";
    whereValue?: string | number | boolean;
    orderByField?: string;
    orderDirection?: "asc" | "desc";
    skip?: boolean;
  }
) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const whereField = options?.whereField;
  const whereOperator = options?.whereOperator;
  const whereValue = options?.whereValue;
  const orderByField = options?.orderByField;
  const orderDirection = options?.orderDirection ?? "asc";

  const constraints = useMemo(() => {
    const c: QueryConstraint[] = [];
    if (whereField && whereOperator && whereValue !== undefined) {
      c.push(where(whereField, whereOperator, whereValue));
    }
    if (orderByField) {
      c.push(orderBy(orderByField, orderDirection));
    }
    return c;
  }, [whereField, whereOperator, whereValue, orderByField, orderDirection]);

  const skip = options?.skip;

  useEffect(() => {
    if (skip) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ref = collection(firestore, collectionName);
    const q = constraints.length > 0 ? query(ref, ...constraints) : ref;
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, "id">) })) as T[];
        setRows(data);
        setLoading(false);
      },
      (err) => {
        setRows([]);
        setError(err.message);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [collectionName, constraints, skip]);

  return {
    rows,
    loading,
    error
  };
}
