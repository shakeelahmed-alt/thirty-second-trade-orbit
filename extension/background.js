// WinGo Quant Desk — Manifest V3 Read-Only Background Service Worker
// Strictly read-only: never accesses cookies, credentials, or triggers clicks.

const BASANT_PATTERNS = ["*://*.basant-club.com/*", "*://*.basantgame.bet/*"];
const BASANT_HEARTBEAT_TTL_MS = 6000;

let deskState = {
  active: false,
  modelId: null,
  modelName: null,
  prediction: null,
  modelSignals: [],
  sentAtMs: 0,
};

let basantReport = {
  tabId: null,
  winGo30sDetected: false,
  detectedPeriod: null,
  controlsDetected: { big: false, small: false },
  syncState: "STOPPED",
  reportedAtMs: 0,
};

async function isPlatformAuthorized() {
  const res = await chrome.storage.local.get({ platformAuthorized: false });
  return Boolean(res.platformAuthorized);
}

async function broadcastToBasantTabs(message) {
  const tabs = await chrome.tabs.query({ url: BASANT_PATTERNS });
  for (const tab of tabs) {
    if (typeof tab.id !== "number") continue;
    try {
      await chrome.tabs.sendMessage(tab.id, message);
    } catch {
      // Tab may still be loading or navigated away.
    }
  }
}

async function buildStatusSnapshot() {
  const platformAuthorized = await isPlatformAuthorized();
  const now = Date.now();
  const basantAlive =
    basantReport.tabId !== null && now - basantReport.reportedAtMs <= BASANT_HEARTBEAT_TTL_MS;

  if (!basantAlive) {
    basantReport = {
      tabId: null,
      winGo30sDetected: false,
      detectedPeriod: null,
      controlsDetected: { big: false, small: false },
      syncState: deskState.active ? (platformAuthorized ? "WAITING" : "AUTH_REQUIRED") : "STOPPED",
      reportedAtMs: 0,
    };
  }

  const syncState = !deskState.active
    ? "STOPPED"
    : !platformAuthorized
      ? "AUTH_REQUIRED"
      : basantAlive
        ? basantReport.syncState
        : "WAITING";

  return {
    extensionInstalled: true,
    connected: basantAlive && platformAuthorized,
    platformAuthorized,
    basantTabDetected: basantAlive,
    winGo30sDetected: basantAlive && basantReport.winGo30sDetected,
    detectedPeriod: basantAlive ? basantReport.detectedPeriod : null,
    controlsDetected: basantAlive
      ? basantReport.controlsDetected
      : { big: false, small: false },
    syncState,
    deskActive: deskState.active,
    modelName: deskState.modelName,
    updatedAtMs: now,
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || typeof msg !== "object") {
      sendResponse({ ok: false });
      return;
    }

    if (msg.type === "DESK_STOP") {
      deskState = { active: false, modelId: null, modelName: null, prediction: null, modelSignals: [], sentAtMs: Date.now() };
      basantReport.syncState = "STOPPED";
      await broadcastToBasantTabs({ type: "STOP_MONITORING" });
      sendResponse(await buildStatusSnapshot());
      return;
    }

    if (msg.type === "DESK_STATE") {
      const wasActive = deskState.active;
      deskState = {
        active: Boolean(msg.active),
        modelId: msg.modelId || null,
        modelName: msg.modelName || null,
        prediction: msg.prediction || null,
        modelSignals: Array.isArray(msg.modelSignals) ? msg.modelSignals.slice(0, 6) : [],
        sentAtMs: typeof msg.sentAtMs === "number" ? msg.sentAtMs : Date.now(),
      };
      const authorized = await isPlatformAuthorized();
      if (!deskState.active) {
        if (wasActive) await broadcastToBasantTabs({ type: "STOP_MONITORING" });
        basantReport.syncState = "STOPPED";
      } else if (authorized) {
        await broadcastToBasantTabs({ type: "UPDATE_MONITOR", deskState });
      } else {
        await broadcastToBasantTabs({ type: "STOP_MONITORING" });
      }
      sendResponse(await buildStatusSnapshot());
      return;
    }

    if (msg.type === "BASANT_REPORT") {
      const tabId = sender && sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : null;
      basantReport = {
        tabId,
        winGo30sDetected: Boolean(msg.winGo30sDetected),
        detectedPeriod: typeof msg.detectedPeriod === "string" ? msg.detectedPeriod : null,
        controlsDetected: {
          big: Boolean(msg.controlsDetected && msg.controlsDetected.big),
          small: Boolean(msg.controlsDetected && msg.controlsDetected.small),
        },
        syncState: typeof msg.syncState === "string" ? msg.syncState : "WAITING",
        reportedAtMs: Date.now(),
      };
      const authorized = await isPlatformAuthorized();
      sendResponse({
        authorized,
        active: deskState.active && authorized,
        deskState: deskState.active && authorized ? deskState : null,
      });
      return;
    }

    if (msg.type === "SET_AUTHORIZATION") {
      const authorized = Boolean(msg.authorized);
      await chrome.storage.local.set({ platformAuthorized: authorized });
      if (!authorized) {
        await broadcastToBasantTabs({ type: "STOP_MONITORING" });
      } else if (deskState.active) {
        await broadcastToBasantTabs({ type: "UPDATE_MONITOR", deskState });
      }
      sendResponse(await buildStatusSnapshot());
      return;
    }

    if (msg.type === "GET_STATUS") {
      sendResponse(await buildStatusSnapshot());
      return;
    }

    sendResponse({ ok: false });
  })();
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (basantReport.tabId === tabId) {
    basantReport.tabId = null;
    basantReport.reportedAtMs = 0;
  }
});