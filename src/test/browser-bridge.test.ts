import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_PREDICTION_AGE_MS,
  deriveMonitorPrediction,
  deriveMonitorSignals,
  validatePeriodSync,
  type BridgePrediction,
} from "@/lib/research/browser-bridge";
import type { PredictionEvidence } from "@/lib/research/metrics";
import { ORIGINAL_EXECUTION_MODELS } from "@/lib/research/paper-execution";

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
  const rows = (): PredictionEvidence[] => ORIGINAL_EXECUTION_MODELS.map((model_id, i) => ({
    id: `model-${i}`, model_id, run_mode: "paper_auto", period_number: PERIOD,
    data_through_period: "20261126100050119",
    issued_at_utc: new Date(PERIOD_START_MS + 1000).toISOString(),
    predicted_size: i % 2 === 0 ? "big" : "small", abstained: i === 5,
    actual_number: null, actual_size: null, hit: null, resolved_at_utc: null,
  }));
  const models = ORIGINAL_EXECUTION_MODELS.map((modelId) => ({ modelId, modelName: modelId }));
  it("transmits all six independently without voting, including ABSTAIN", () => {
    const signals = deriveMonitorSignals(rows(), models, PERIOD_START_MS + 5000);
    expect(signals.map((s) => s.modelId)).toEqual([...ORIGINAL_EXECUTION_MODELS]);
    expect(signals.map((s) => s.prediction?.signal)).toEqual(["BIG", "SMALL", "BIG", "SMALL", "BIG", "ABSTAIN"]);
  });
  it("withholds OBSERVED, stale and mismatched model periods without hiding other signals", () => {
    const records = rows().map((p, i) => i === 0 ? { ...p, actual_number: 7 } :
      i === 1 ? { ...p, period_number: OTHER_PERIOD } : p);
    const signals = deriveMonitorSignals(records, models, PERIOD_START_MS + 5000);
    expect(signals[0]?.prediction).toBeNull();
    expect(signals[1]?.prediction).toBeNull();
    expect(signals[2]?.prediction?.signal).toBe("BIG");
    expect(deriveMonitorSignals(rows(), models, PERIOD_START_MS + 30000).every((m) => m.prediction === null)).toBe(true);
  });
  it("renders six independently validated overlay rows and STOP defeats in-flight background replies", () => {
    const listeners: ((msg: { type: string; deskState?: unknown }) => void)[] = [];
    const replies: ((reply: unknown) => void)[] = [];
    document.body.innerHTML = `<main>WinGo 30s <span>${PERIOD}</span><button>BIG</button><button>SMALL</button></main>`;
    Object.defineProperty(document.body, "innerText", { configurable: true, value: document.body.textContent });
    const visible = vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
    try {
      runInNewContext(readFileSync(resolve(process.cwd(), "extension/basant-overlay.js"), "utf8"), {
        document, NodeFilter, MutationObserver,
        Date: { now: () => PERIOD_START_MS + 5000, parse: Date.parse, UTC: Date.UTC },
        window: { location: { href: "https://example.invalid/wingo/30s" }, setInterval: () => 1, clearInterval: () => {}, addEventListener: () => {} },
        chrome: { runtime: { onMessage: { addListener: (fn: (msg: { type: string; deskState?: unknown }) => void) => listeners.push(fn) },
          sendMessage: (_msg: unknown, callback: (reply: unknown) => void) => replies.push(callback) } },
      });
      const receive = listeners[0];
      if (!receive) throw new Error("Expected existing extension listener");
      const deskState = { active: true, modelId: "ALL", modelName: "ALL MODELS — AUTO",
        modelSignals: deriveMonitorSignals(rows(), models, PERIOD_START_MS + 5000),
      };
      receive({ type: "UPDATE_MONITOR", deskState });
      const hud = document.getElementById("wingo-quant-readonly-hud");
      expect(hud?.querySelectorAll("strong")).toHaveLength(6);
      expect(Array.from(hud?.querySelectorAll("strong") ?? []).map((el) => el.textContent)).toEqual([
        " · BIG", " · SMALL", " · BIG", " · SMALL", " · BIG", " · ABSTAIN",
      ]);
      receive({ type: "STOP_MONITORING" });
      expect(document.getElementById("wingo-quant-readonly-hud")).toBeNull();
      replies.forEach((reply) => reply({ authorized: true, active: true, deskState }));
      expect(document.getElementById("wingo-quant-readonly-hud")).toBeNull();
    } finally {
      visible.mockRestore();
      Reflect.deleteProperty(document.body, "innerText");
      document.body.innerHTML = "";
    }
  });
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