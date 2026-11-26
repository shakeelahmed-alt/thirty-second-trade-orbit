import { useCallback, useEffect, useState } from "react";
import {
  BRIDGE_CHANNEL,
  HEARTBEAT_TIMEOUT_MS,
  deriveMonitorPrediction,
  deriveMonitorSignals,
  isExtensionStatusMessage,
  type DeskStateMessage,
  type DeskStopMessage,
  type ExtensionStatusMessage,
} from "@/lib/research/browser-bridge";
import type { PredictionEvidence } from "@/lib/research/metrics";
import { ALL_MODELS_AUTO } from "@/lib/research/paper-execution";

export type BrowserBridgeState = {
  connected: boolean;
  extensionInstalled: boolean;
  platformAuthorized: boolean;
  basantTabDetected: boolean;
  winGo30sDetected: boolean;
  detectedPeriod: string | null;
  controlsDetected: { big: boolean; small: boolean };
  syncState: ExtensionStatusMessage["syncState"];
  lastHeartbeatMs: number | null;
};

const DISCONNECTED_STATE: BrowserBridgeState = {
  connected: false,
  extensionInstalled: false,
  platformAuthorized: false,
  basantTabDetected: false,
  winGo30sDetected: false,
  detectedPeriod: null,
  controlsDetected: { big: false, small: false },
  syncState: "STOPPED",
  lastHeartbeatMs: null,
};

export function useBrowserBridge(params: {
  active: boolean;
  modelId: string | null;
  modelName: string | null;
  predictions: PredictionEvidence[];
  models: { modelId: string; modelName: string }[];
}) {
  const { active, modelId, modelName, predictions, models } = params;
  const [status, setStatus] = useState<BrowserBridgeState>(DISCONNECTED_STATE);

  const sendStopNow = useCallback(() => {
    if (typeof window === "undefined") return;
    const msg: DeskStopMessage = {
      channel: BRIDGE_CHANNEL,
      type: "DESK_STOP",
      sentAtMs: Date.now(),
    };
    window.postMessage(msg, window.location.origin);
  }, []);

  const postState = useCallback(() => {
    if (typeof window === "undefined") return;
    const nowMs = Date.now();
    const prediction = active ? deriveMonitorPrediction(predictions, modelId, nowMs) : null;
    const msg: DeskStateMessage = {
      channel: BRIDGE_CHANNEL,
      type: "DESK_STATE",
      active,
      modelId,
      modelName,
      prediction,
      modelSignals: active ? deriveMonitorSignals(
        predictions,
        modelId === ALL_MODELS_AUTO ? models : models.filter((m) => m.modelId === modelId),
        nowMs,
      ) : [],
      sentAtMs: nowMs,
    };
    window.postMessage(msg, window.location.origin);
  }, [active, modelId, modelName, predictions, models]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (!isExtensionStatusMessage(event.data)) return;
      const d = event.data;
      setStatus({
        connected: d.connected && d.basantTabDetected,
        extensionInstalled: d.extensionInstalled,
        platformAuthorized: d.platformAuthorized,
        basantTabDetected: d.basantTabDetected,
        winGo30sDetected: d.winGo30sDetected,
        detectedPeriod: d.detectedPeriod,
        controlsDetected: d.controlsDetected,
        syncState: d.syncState,
        lastHeartbeatMs: Date.now(),
      });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!active) {
      sendStopNow();
    }
    postState();
    const timer = window.setInterval(postState, 2000);
    return () => window.clearInterval(timer);
  }, [active, postState, sendStopNow]);

  useEffect(() => {
    const check = window.setInterval(() => {
      setStatus((prev) => {
        if (prev.lastHeartbeatMs === null) return prev;
        if (Date.now() - prev.lastHeartbeatMs > HEARTBEAT_TIMEOUT_MS) {
          return DISCONNECTED_STATE;
        }
        return prev;
      });
    }, 2000);
    return () => window.clearInterval(check);
  }, []);

  return { status, sendStopNow };
}