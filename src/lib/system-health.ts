export function assertResearchOnlySettings(settings: { live: boolean; dry_run: boolean }) {
  if (settings.live || !settings.dry_run) {
    throw new Error("Real-money execution is permanently disabled in research-only mode.");
  }
}

export function deriveSystemHealth(input: {
  nowMs: number;
  latestDrawnAt: string | null;
  lastScheduledAt: string | null;
  recentFailureCount: number;
}) {
  const age = (value: string | null) => {
    const timestamp = value ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) ? Math.max(0, input.nowMs - timestamp) : null;
  };
  const dataAgeMs = age(input.latestDrawnAt);
  const schedulerAgeMs = age(input.lastScheduledAt);
  return {
    dataAgeMs,
    dataFreshness: dataAgeMs === null ? "unknown" : dataAgeMs <= 120_000 ? "fresh" : "stale",
    schedulerHeartbeat: schedulerAgeMs === null ? "unverified" : schedulerAgeMs <= 150_000 ? "receiving" : "overdue",
    recentFailureCount: input.recentFailureCount,
  };
}