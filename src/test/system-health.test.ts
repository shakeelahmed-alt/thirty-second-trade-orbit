import { describe, expect, it } from "vitest";
import { assertResearchOnlySettings, deriveSystemHealth } from "@/lib/system-health";

describe("one-minute collection health", () => {
  it("rejects all real-money settings and permits dry-run only", () => {
    expect(() => assertResearchOnlySettings({ live: false, dry_run: true })).not.toThrow();
    expect(() => assertResearchOnlySettings({ live: true, dry_run: true })).toThrow();
    expect(() => assertResearchOnlySettings({ live: false, dry_run: false })).toThrow();
    expect(() => assertResearchOnlySettings({ live: true, dry_run: false })).toThrow();
  });
  const nowMs = Date.parse("2026-11-25T22:00:00Z");
  it("does not claim an active scheduler without observed executions", () => {
    expect(deriveSystemHealth({ nowMs, latestDrawnAt: null, lastScheduledAt: null, recentFailureCount: 0 }).schedulerHeartbeat).toBe("unverified");
  });
  it("reports recent scheduled collection and stale or overdue collection", () => {
    expect(deriveSystemHealth({ nowMs, latestDrawnAt: "2026-11-25T21:59:30Z", lastScheduledAt: "2026-11-25T21:59:00Z", recentFailureCount: 0 }).schedulerHeartbeat).toBe("receiving");
    const stale = deriveSystemHealth({ nowMs, latestDrawnAt: "2026-11-25T21:55:00Z", lastScheduledAt: "2026-11-25T21:55:00Z", recentFailureCount: 2 });
    expect(stale.dataFreshness).toBe("stale");
    expect(stale.schedulerHeartbeat).toBe("overdue");
    expect(stale.recentFailureCount).toBe(2);
  });
});