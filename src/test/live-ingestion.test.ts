import { describe, expect, it } from "vitest";
import { detectPeriodGap, nextPeriodNumber } from "@/lib/models/engine";
import {
  ARCHIVE_LAST_PERIOD,
  computeMissingPeriods,
  detectOutcomeConflict,
  parseWinGoPeriod,
  validateOutcomeRecord,
  type RawOutcomeItem,
} from "@/lib/live-ingestion";

describe("Public WinGo 30s outcome ingestion & timestamp validation", () => {
  it("derives exact individual UTC timestamps from WinGo 30s period numbers (zero-ms drift)", () => {
    const p = parseWinGoPeriod("20261125100052405");
    expect(p).not.toBeNull();
    expect(p!.endTimeMs).toBe(1795636950000);
    expect(p!.endTimeIso).toBe("2026-11-25T20:02:30.000Z");
    expect(p!.startTimeMs).toBe(1795636920000);

    const firstOfDay = parseWinGoPeriod("20261125100050001");
    expect(firstOfDay!.endTimeIso).toBe("2026-11-25T00:00:30.000Z");

    const lastOfDay = parseWinGoPeriod("20261125100052880");
    expect(lastOfDay!.endTimeIso).toBe("2026-11-26T00:00:00.000Z");

    expect(parseWinGoPeriod("20260230100050001")).toBeNull(); // invalid calendar date
    expect(parseWinGoPeriod("20261125100052881")).toBeNull(); // > 2880 slots/day
    expect(parseWinGoPeriod("20261125100050000")).toBeNull(); // 0 slot invalid
    expect(nextPeriodNumber("20261125100052880")).toBe("20261126100050001");
  });

  it("assigns distinct 30-second timestamps to each draw instead of copying response serviceTime", () => {
    const serviceTimeMs = Date.UTC(2026, 10, 25, 20, 2, 27, 415);
    const batch: RawOutcomeItem[] = [
      { issueNumber: "20261125100052405", number: "9", color: "green" },
      { issueNumber: "20261125100052404", number: "5", color: "green,violet" },
      { issueNumber: "20261125100052403", number: "0", color: "red,violet" },
      { issueNumber: "20261125100052402", number: "4", color: "red" },
    ];

    const records = batch.map((item) => {
      const res = validateOutcomeRecord(item, serviceTimeMs);
      expect(res.ok).toBe(true);
      return res.ok ? res.record : null;
    });

    const uniqueTimestamps = new Set(records.map((r) => r!.drawn_at));
    expect(uniqueTimestamps.size).toBe(4);
    expect(records[0]!.drawn_at).toBe("2026-11-25T20:02:30.000Z");
    expect(records[1]!.drawn_at).toBe("2026-11-25T20:02:00.000Z");
    expect(records[2]!.drawn_at).toBe("2026-11-25T20:01:30.000Z");
    expect(records[3]!.drawn_at).toBe("2026-11-25T20:01:00.000Z");
    expect(records[0]!.drawn_at).not.toBe(new Date(serviceTimeMs).toISOString());
    expect(records[1]!.size).toBe("big");
    expect(records[2]!.size).toBe("small");
  });

  it("rejects mismatched colors, out-of-range digits, and out-of-window timestamps", () => {
    const serviceTimeMs = Date.UTC(2026, 10, 25, 20, 2, 30, 0);
    expect(
      validateOutcomeRecord({ issueNumber: "20261125100052405", number: "9", color: "red" }, serviceTimeMs).ok,
    ).toBe(false);
    expect(
      validateOutcomeRecord({ issueNumber: "20261125100052405", number: "10", color: "red" }, serviceTimeMs).ok,
    ).toBe(false);
    // Future period 2 minutes ahead of serviceTime
    expect(
      validateOutcomeRecord({ issueNumber: "20261125100052409", number: "8", color: "red" }, serviceTimeMs).ok,
    ).toBe(false);
    // Stale period 30 minutes behind serviceTime
    expect(
      validateOutcomeRecord({ issueNumber: "20261125100052340", number: "8", color: "red" }, serviceTimeMs).ok,
    ).toBe(false);
  });

  it("distinguishes identical duplicates from conflicting period outcomes", () => {
    const serviceTimeMs = Date.UTC(2026, 10, 25, 20, 2, 30, 0);
    const incoming = validateOutcomeRecord(
      { issueNumber: "20261125100052405", number: "9", color: "green" },
      serviceTimeMs,
    );
    expect(incoming.ok).toBe(true);
    if (!incoming.ok) return;

    expect(
      detectOutcomeConflict(
        { period_number: "20261125100052405", result_number: 9, size: "big", color: "green" },
        incoming.record,
      ).isConflict,
    ).toBe(false);

    const conflict = detectOutcomeConflict(
      { period_number: "20261125100052405", result_number: 2, size: "small", color: "red" },
      incoming.record,
    );
    expect(conflict.isConflict).toBe(true);
    expect(conflict.reason).toContain("digit conflict");
  });

  it("computes exact multi-day missing periods while treating true midnight rollovers as contiguous", () => {
    expect(computeMissingPeriods("20261117100052880", "20261118100050001")).toBe(0);
    expect(detectPeriodGap("20261117100052880", "20261118100050001")).toEqual({
      hasGap: false,
      missingCount: 0,
      isDailyRollover: true,
    });

    // Multi-day historical break after archive end 20261117100052448 -> 20261125100052385
    expect(computeMissingPeriods(ARCHIVE_LAST_PERIOD, "20261125100052385")).toBe(22976);
    expect(detectPeriodGap(ARCHIVE_LAST_PERIOD, "20261125100052385")).toEqual({
      hasGap: true,
      missingCount: 22976,
      isDailyRollover: false,
    });
  });
});