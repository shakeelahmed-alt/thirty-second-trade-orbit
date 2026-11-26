import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_PREDICTION_AGE_MS,
  deriveMonitorPrediction,
  validatePeriodSync,
  type BridgePrediction,
} from "@/lib/research/browser-bridge";
import type { PredictionEvidence } from "@/lib/research/metrics";

const PERIOD = "20261126100050120";
const OTHER_PERIOD = "20261126100050121";
// 2026-11-26 slot 120 ends at 01:00:00Z, starts at 00:59:30Z
const PERIOD_START_MS = Date.UTC(2026, 10, 26, 0, 59, 30);

function makePred(overrides: Partial<BridgePrediction> = {}): BridgePrediction {
  return {
    periodNumber: PERIOD,
    signal: "BIG",
    issuedAtUtc: new Date(PERIOD_START_MS + 2000).toISOString(),
    ...overrides,
  };
}

describe("Read-only Chrome extension browser bridge", () => {
  it("accepts matching fresh period signals (BIG, SMALL, ABSTAIN)", () => {
    for (const signal of ["BIG", "SMALL", "ABSTAIN"] as const) {
      const res = validatePeriodSync(true, PERIOD, makePred({ signal }), PERIOD_START_MS + 10_000);
      expect(res).toEqual({ ok: true, signal, periodNumber: PERIOD });
    }
  });

  it("immediately rejects when STOP is active", () => {
    const res = validatePeriodSync(false, PERIOD, makePred(), PERIOD_START_MS + 10_000);
    expect(res).toEqual({ ok: false, reason: "STOPPED" });
  });

  it("rejects mismatched game periods", () => {
    const res = validatePeriodSync(true, OTHER_PERIOD, makePred(), PERIOD_START_MS + 10_000);
    expect(res).toEqual({ ok: false, reason: "MISMATCH" });
  });

  it("rejects stale predictions older than 45 seconds and future-dated predictions", () => {
    const staleRes = validatePeriodSync(
      true,
      PERIOD,
      makePred(),
      PERIOD_START_MS + 2000 + MAX_PREDICTION_AGE_MS + 1000,
    );
    expect(staleRes).toEqual({ ok: false, reason: "STALE" });

    const futureRes = validatePeriodSync(
      true,
      PERIOD,
      makePred({ issuedAtUtc: new Date(PERIOD_START_MS + 60_000).toISOString() }),
      PERIOD_START_MS + 10_000,
    );
    expect(futureRes).toEqual({ ok: false, reason: "STALE" });
  });

  it("derives fresh paper_auto monitor signal and drops closed periods", () => {
    const row: PredictionEvidence = {
      id: "p1",
      model_id: "wingo_30s_size_bayesian_order_mixture_v0",
      run_mode: "paper_auto",
      period_number: PERIOD,
      issued_at_utc: new Date(PERIOD_START_MS + 1000).toISOString(),
      data_through_period: "20261126100050119",
      predicted_size: "small",
      abstained: false,
      actual_number: null,
      actual_size: null,
      hit: null,
      resolved_at_utc: null,
    };
    const live = deriveMonitorPrediction([row], row.model_id, PERIOD_START_MS + 15_000);
    expect(live?.signal).toBe("SMALL");
    expect(live?.periodNumber).toBe(PERIOD);

    const closed = deriveMonitorPrediction([row], row.model_id, PERIOD_START_MS + 35_000);
    expect(closed).toBeNull();
  });

  it("ships a Manifest V3 read-only extension with zero cookies, credentials, or click automation", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), "extension/manifest.json"), "utf8"),
    ) as { manifest_version: number; permissions: string[] };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(["storage"]);
    expect(manifest.permissions).not.toContain("cookies");
    expect(manifest.permissions).not.toContain("webRequest");

    const overlay = readFileSync(resolve(process.cwd(), "extension/basant-overlay.js"), "utf8");
    expect(overlay).not.toMatch(/\.click\s*\(/);
    expect(overlay).not.toMatch(/document\.cookie/);
    expect(overlay).not.toMatch(/localStorage|sessionStorage/);
  });
});