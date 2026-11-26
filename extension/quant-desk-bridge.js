// Content script on WinGo Quant Desk pages: bridges START/STOP & read-only status
// Strictly same-origin window.postMessage; never inspects auth tokens or cookies.

(() => {
  const CHANNEL = "WINGO_QUANT_BRIDGE_V1";

  function postStatusToPage(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    window.postMessage(
      {
        channel: CHANNEL,
        type: "EXT_STATUS",
        extensionInstalled: true,
        connected: Boolean(snapshot.connected),
        platformAuthorized: Boolean(snapshot.platformAuthorized),
        basantTabDetected: Boolean(snapshot.basantTabDetected),
        winGo30sDetected: Boolean(snapshot.winGo30sDetected),
        detectedPeriod: snapshot.detectedPeriod || null,
        controlsDetected: snapshot.controlsDetected || { big: false, small: false },
        syncState: snapshot.syncState || "STOPPED",
        updatedAtMs: Date.now(),
      },
      window.location.origin,
    );
  }

  function pollStatus() {
    try {
      chrome.runtime.sendMessage({ type: "GET_STATUS" }, (response) => {
        if (chrome.runtime.lastError || !response) return;
        postStatusToPage(response);
      });
    } catch {
      // Extension context invalidated on reload.
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.channel !== CHANNEL) return;

    if (data.type === "DESK_STOP") {
      try {
        chrome.runtime.sendMessage({ type: "DESK_STOP" }, (response) => {
          if (!chrome.runtime.lastError && response) postStatusToPage(response);
        });
      } catch {
        // Ignore if worker reloading.
      }
      return;
    }

    if (data.type === "DESK_STATE") {
      try {
        chrome.runtime.sendMessage(
          {
            type: "DESK_STATE",
            active: Boolean(data.active),
            modelId: data.modelId || null,
            modelName: data.modelName || null,
            prediction: data.prediction || null,
            modelSignals: Array.isArray(data.modelSignals) ? data.modelSignals : [],
            sentAtMs: data.sentAtMs || Date.now(),
          },
          (response) => {
            if (!chrome.runtime.lastError && response) postStatusToPage(response);
          },
        );
      } catch {
        // Ignore if worker reloading.
      }
    }
  });

  pollStatus();
  window.setInterval(pollStatus, 2000);
})();