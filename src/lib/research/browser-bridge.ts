import { parseWinGoPeriod } from "@/lib/live-ingestion";
import type { PredictionEvidence } from "./metrics";
import { ORIGINAL_EXECUTION_MODELS } from "./paper-execution";

export const BRIDGE_CHANNEL = "WINGO_QUANT_BRIDGE_V1" as const;
export const MAX_PREDICTION_AGE_MS = 45_000;
export const MAX_FUTURE_DRIFT_MS = 5_000;
export const HEARTBEAT_TIMEOUT_MS = 6_000;

export type MonitorSignalKind = "BIG" | "SMALL" | "ABSTAIN";

export type BridgePrediction = {
  periodNumber: string;
  signal: MonitorSignalKind;
  issuedAtUtc: string;
};

export type DeskStateMessage = {
  channel: typeof BRIDGE_CHANNEL;
  type: "DESK_STATE";
  active: boolean;
  modelId: string | null;
  modelName: string | null;
  prediction: BridgePrediction | null;
  modelSignals: ModelMonitorSignal[];
  sentAtMs: number;
};

export type ModelMonitorSignal = {
  modelId: string;
  modelName: string;
  prediction: BridgePrediction | null;
};

export function deriveMonitorSignals(
  predictions: PredictionEvidence[],
  models: { modelId: string; modelName: string }[],
  nowMs: number,
): ModelMonitorSignal[] {
  return models.filter((m) => ORIGINAL_EXECUTION_MODELS.some((id) => id === m.modelId))
    .map((m) => ({ ...m, prediction: deriveMonitorPrediction(predictions, m.modelId, nowMs) }));
}

export type DeskStopMessage = {
  channel: typeof BRIDGE_CHANNEL;
  type: "DESK_STOP";
  sentAtMs: number;
};

export type ExtensionSyncState =
  | "MATCHED"
  | "MISMATCH"
  | "STALE"
  | "WAITING"
  | "STOPPED"
  | "AUTH_REQUIRED";

export type ExtensionStatusMessage = {
  channel: typeof BRIDGE_CHANNEL;
  type: "EXT_STATUS";
  extensionInstalled: boolean;
  connected: boolean;
  platformAuthorized: boolean;
  basantTabDetected: boolean;
  winGo30sDetected: boolean;
  detectedPeriod: string | null;
  controlsDetected: { big: boolean; small: boolean };
  syncState: ExtensionSyncState;
  updatedAtMs: number;
};

export type SyncValidationResult =
  | { ok: true; signal: MonitorSignalKind; periodNumber: string }
  | { ok: false; reason: "STOPPED" | "INVALID_PERIOD" | "MISMATCH" | "STALE" | "NO_PREDICTION" };

export function validatePeriodSync(
  active: boolean,
  gamePeriod: string | null,
  prediction: BridgePrediction | null,
  nowMs: number,
): SyncValidationResult {
  if (!active) return { ok: false, reason: "STOPPED" };
  const period = gamePeriod ? parseWinGoPeriod(gamePeriod) : null;
  if (!period) {
    return { ok: false, reason: "INVALID_PERIOD" };
  }
  if (!prediction || !parseWinGoPeriod(prediction.periodNumber)) {
    return { ok: false, reason: "NO_PREDICTION" };
  }
  if (prediction.periodNumber !== gamePeriod) {
    return { ok: false, reason: "MISMATCH" };
  }
  const issuedMs = Date.parse(prediction.issuedAtUtc);
  if (!Number.isFinite(issuedMs)) return { ok: false, reason: "STALE" };
  const ageMs = nowMs - issuedMs;
  if (ageMs > MAX_PREDICTION_AGE_MS || ageMs < -MAX_FUTURE_DRIFT_MS ||
      nowMs < period.startTimeMs || nowMs >= period.endTimeMs ||
      issuedMs < period.startTimeMs || issuedMs >= period.endTimeMs) {
    return { ok: false, reason: "STALE" };
  }
  return { ok: true, signal: prediction.signal, periodNumber: prediction.periodNumber };
}

export function deriveMonitorPrediction(
  predictions: PredictionEvidence[],
  modelId: string | null,
  nowMs: number,
): BridgePrediction | null {
  if (!modelId) return null;
  const candidates = predictions
    .filter((p) => p.run_mode === "paper_auto" && p.model_id === modelId)
    .sort((a, b) => b.period_number.localeCompare(a.period_number));
  const latest = candidates[0];
  if (!latest) return null;
  const parsed = parseWinGoPeriod(latest.period_number);
  const through = latest.data_through_period ? parseWinGoPeriod(latest.data_through_period) : null;
  const issuedMs = Date.parse(latest.issued_at_utc);
  if (!parsed || !Number.isFinite(issuedMs)) return null;
  // Reject predictions whose period has already closed or whose issuance is stale.
  if (nowMs >= parsed.endTimeMs || nowMs < parsed.startTimeMs ||
      nowMs - issuedMs > MAX_PREDICTION_AGE_MS || issuedMs > nowMs ||
      issuedMs < parsed.startTimeMs || issuedMs >= parsed.endTimeMs ||
      !through || through.endTimeMs !== parsed.startTimeMs ||
      latest.resolved_at_utc || latest.actual_number != null || latest.actual_size != null ||
      latest.hit !== null) return null;

  const signal: MonitorSignalKind = latest.abstained
    ? "ABSTAIN"
    : latest.predicted_size === "big"
      ? "BIG"
      : latest.predicted_size === "small"
        ? "SMALL"
        : "ABSTAIN";

  return {
    periodNumber: latest.period_number,
    signal,
    issuedAtUtc: latest.issued_at_utc,
  };
}

export function isExtensionStatusMessage(raw: unknown): raw is ExtensionStatusMessage {
  if (!raw || typeof raw !== "object") return false;
  const msg = raw as Record<string, unknown>;
  if (msg["channel"] !== BRIDGE_CHANNEL || msg["type"] !== "EXT_STATUS") return false;
  const controls = msg["controlsDetected"] as Record<string, unknown> | undefined;
  return (
    typeof msg["extensionInstalled"] === "boolean" &&
    typeof msg["connected"] === "boolean" &&
    typeof msg["platformAuthorized"] === "boolean" &&
    typeof msg["basantTabDetected"] === "boolean" &&
    typeof msg["winGo30sDetected"] === "boolean" &&
    typeof msg["syncState"] === "string" &&
    typeof msg["updatedAtMs"] === "number" &&
    Boolean(controls && typeof controls["big"] === "boolean" && typeof controls["small"] === "boolean")
  );
}