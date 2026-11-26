import { useCallback, useEffect, useState } from "react";
import {
  advanceSimulation,
  emptySimulation,
  simulationSchema,
  type Simulation,
} from "@/lib/research/paper-execution";
import type { ResearchData } from "./use-research";

// Isolated virtual sessions only: never writes to research or external execution tables.
export function usePaperExecution(userId: string | undefined, data: ResearchData | undefined) {
  const [session, setSession] = useState<Simulation>(emptySimulation);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const key = userId ? `wingo-virtual-execution-v1:${userId}` : null;
  const transaction = useCallback(
    async (update: (s: Simulation) => Simulation) => {
      if (!key) return;
      try {
        if (!navigator.locks)
          throw new Error(
            "Safe browser session locking is unavailable; simulation remains disabled.",
          );
        await navigator.locks.request(key, () => {
          const raw = localStorage.getItem(key);
          const current = raw ? simulationSchema.parse(JSON.parse(raw)) : emptySimulation();
          const next = update(current);
          localStorage.setItem(key, JSON.stringify(next));
          setSession(next);
          setReady(true);
          setStorageError(null);
        });
      } catch {
        setReady(false);
        setStorageError(
          "Virtual session storage or locking unavailable/invalid. No simulated execution processed.",
        );
      }
    },
    [key],
  );
  useEffect(() => {
    setReady(false);
    setSession(emptySimulation());
    if (!key) return;
    // A fresh page never silently resumes execution.
    void transaction((s) =>
      s.status === "ACTIVE"
        ? { ...s, status: "PAUSED", stopReason: "Page reopened; admission paused" }
        : s,
    );
  }, [key, transaction]);
  useEffect(() => {
    if (!data || !ready) return;
    const advance = () =>
      void transaction((s) =>
        advanceSimulation(
          s,
          data.predictions,
          data.models.map((m) => m.model_id),
          Date.now(),
        ),
      );
    advance();
    const timer = window.setInterval(advance, 5000);
    return () => window.clearInterval(timer);
  }, [data, ready, transaction]);
  return { session, ready, storageError, transaction };
}
