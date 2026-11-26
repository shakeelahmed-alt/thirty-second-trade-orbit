// Read-only WinGo 30s monitor overlay for Basant Club.
// Strictly passive: zero credential access, zero automated clicks, zero wagering.

(() => {
  const PERIOD_RE = /\b20\d{6}10005\d{4}\b/;
  const MAX_PREDICTION_AGE_MS = 45_000;
  const MAX_FUTURE_DRIFT_MS = 5_000;
  const HUD_ID = "wingo-quant-readonly-hud";

  let activeDeskState = null;
  let observer = null;
  let heartbeatTimer = null;
  let lastDetectedPeriod = null;
  let monitoringGeneration = 0;

  function isWinGo30sPage() {
    const href = (window.location.href || "").toLowerCase();
    const text = (document.body ? document.body.innerText : "").slice(0, 2500).toLowerCase();
    if (href.includes("wingo") && (href.includes("30s") || text.includes("30s") || text.includes("30 sec"))) {
      return true;
    }
    return text.includes("win go 30s") || text.includes("wingo 30s") || text.includes("wingo_30s");
  }

  function detectPeriodNumber() {
    if (!document.body) return null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (parent && parent.id !== HUD_ID && !parent.closest(`#${HUD_ID}`)) {
        const match = (node.nodeValue || "").match(PERIOD_RE);
        if (match && parent.offsetParent !== null) {
          return match[0];
        }
      }
      node = walker.nextNode();
    }
    return null;
  }

  // Read-only visibility detection of BIG and SMALL buttons (never attaches click handlers or triggers clicks).
  function detectVisibleBigSmallControls() {
    let big = false;
    let small = false;
    const candidates = document.querySelectorAll("button, [role='button'], div, span");
    for (let i = 0; i < candidates.length && (!big || !small); i++) {
      const el = candidates[i];
      if (el.id === HUD_ID || el.closest(`#${HUD_ID}`)) continue;
      if (el.children.length > 1) continue;
      const label = (el.textContent || "").trim();
      if (!label || label.length > 10) continue;
      if (el.offsetParent === null) continue;
      if (/^big$/i.test(label)) big = true;
      if (/^small$/i.test(label)) small = true;
    }
    return { big, small };
  }

  function evaluateSync(detectedPeriod, deskState) {
    if (!deskState || !deskState.active) {
      return { syncState: "STOPPED", badge: "STOPPED", detail: "Monitoring stopped." };
    }
    if (!detectedPeriod) {
      return { syncState: "WAITING", badge: "WAITING", detail: "Open WinGo 30s to sync period." };
    }
    if (Array.isArray(deskState.modelSignals) && deskState.modelSignals.length) {
      const results = deskState.modelSignals.map((m) => evaluateSync(detectedPeriod, {
        active: deskState.active, prediction: m.prediction,
      }));
      // Connection health only, never a combined prediction or majority vote.
      return results.find((r) => r.syncState === "MATCHED") || results[0];
    }
    const pred = deskState.prediction;
    if (!pred || !pred.periodNumber) {
      return { syncState: "WAITING", badge: "WAITING", detail: "Waiting for next paper_auto signal." };
    }
    if (pred.periodNumber !== detectedPeriod) {
      return {
        syncState: "MISMATCH",
        badge: "MISMATCH",
        detail: `Rejected: signal ${pred.periodNumber.slice(-4)} ≠ game ${detectedPeriod.slice(-4)}`,
      };
    }
    const issuedMs = Date.parse(pred.issuedAtUtc);
    const ageMs = Date.now() - issuedMs;
    const parts = detectedPeriod.match(/^(20\d{2})(\d{2})(\d{2})10005(\d{4})$/);
    const endMs = parts ? Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) + Number(parts[4]) * 30000 : NaN;
    if (!Number.isFinite(issuedMs) || !Number.isFinite(endMs) ||
        Date.now() >= endMs || Date.now() < endMs - 30000 ||
        issuedMs < endMs - 30000 || issuedMs >= endMs ||
        ageMs > MAX_PREDICTION_AGE_MS || ageMs < -MAX_FUTURE_DRIFT_MS ||
        !["BIG", "SMALL", "ABSTAIN"].includes(pred.signal)) {
      return {
        syncState: "STALE",
        badge: "STALE",
        detail: "Rejected: prediction exceeded freshness window.",
      };
    }
    return {
      syncState: "MATCHED",
      badge: pred.signal,
      detail:
        typeof pred.edge === "number"
          ? `Matched period · Edge ${(pred.edge * 100).toFixed(2)}%`
          : "Matched period · Read-only signal",
    };
  }

  function removeOverlay() {
    const existing = document.getElementById(HUD_ID);
    if (existing) existing.remove();
  }

  function renderOverlay(detectedPeriod, controls, evalResult, deskState) {
    let hud = document.getElementById(HUD_ID);
    if (!hud) {
      hud = document.createElement("aside");
      hud.id = HUD_ID;
      hud.setAttribute("aria-label", "WinGo Quant Desk read-only overlay");
      document.body.appendChild(hud);
    }

    const signalClass =
      evalResult.syncState === "MATCHED"
        ? evalResult.badge === "BIG"
          ? "wq-sig-big"
          : evalResult.badge === "SMALL"
            ? "wq-sig-small"
            : "wq-sig-abstain"
        : "wq-sig-warn";

    const controlText =
      controls.big && controls.small
        ? "BIG & SMALL visible (read-only)"
        : "Waiting for BIG / SMALL controls";

    hud.textContent = "";

    const header = document.createElement("div");
    header.className = "wq-header";
    const title = document.createElement("span");
    title.className = "wq-title";
    title.textContent = "WinGo Quant Desk";
    const statusPill = document.createElement("span");
    statusPill.className = "wq-pill";
    statusPill.textContent = "READ-ONLY";
    header.append(title, statusPill);

    const meta = document.createElement("div");
    meta.className = "wq-meta";
    meta.textContent = `${deskState.modelName || deskState.modelId || "No model"} · #${detectedPeriod ? detectedPeriod.slice(-4) : "----"}`;

    const sigBox = document.createElement("div");
    sigBox.className = `wq-signal ${signalClass}`;
    sigBox.textContent = evalResult.badge;

    const detail = document.createElement("div");
    detail.className = "wq-detail";
    detail.textContent = evalResult.detail;

    const footer = document.createElement("div");
    footer.className = "wq-footer";
    footer.textContent = `${controlText} · Manual play only`;

    hud.append(header, meta);
    if (Array.isArray(deskState.modelSignals) && deskState.modelSignals.length) {
      for (const model of deskState.modelSignals) {
        const result = evaluateSync(detectedPeriod, { active: deskState.active, prediction: model.prediction });
        const row = document.createElement("div");
        row.className = "wq-meta";
        const label = document.createElement("span");
        label.textContent = model.modelName || model.modelId;
        const signal = document.createElement("strong");
        signal.className = result.syncState === "MATCHED"
          ? result.badge === "BIG" ? "wq-sig-big" : result.badge === "SMALL" ? "wq-sig-small" : "wq-sig-abstain"
          : "wq-sig-warn";
        signal.textContent = ` · ${result.badge}`;
        row.append(label, signal);
        hud.append(row);
      }
    } else {
      hud.append(sigBox, detail);
    }
    hud.append(footer);
  }

  function stopMonitoringImmediately() {
    monitoringGeneration += 1;
    activeDeskState = null;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    removeOverlay();
  }

  function scanAndSync() {
    const generation = monitoringGeneration;
    const winGo = isWinGo30sPage();
    const controls = detectVisibleBigSmallControls();
    const detectedPeriod = winGo && controls.big && controls.small ? detectPeriodNumber() : null;
    lastDetectedPeriod = detectedPeriod;

    const evalResult = evaluateSync(detectedPeriod, activeDeskState);
    if (activeDeskState && activeDeskState.active) {
      renderOverlay(detectedPeriod, controls, evalResult, activeDeskState);
    } else {
      removeOverlay();
    }

    try {
      chrome.runtime.sendMessage(
        {
          type: "BASANT_REPORT",
          winGo30sDetected: winGo,
          detectedPeriod,
          controlsDetected: controls,
          syncState: evalResult.syncState,
        },
        (reply) => {
          if (generation !== monitoringGeneration) return;
          if (chrome.runtime.lastError || !reply) return;
          if (!reply.authorized || !reply.active || !reply.deskState) {
            stopMonitoringImmediately();
            return;
          }
          activeDeskState = reply.deskState;
          ensureObserver();
          const updated = evaluateSync(lastDetectedPeriod, activeDeskState);
          renderOverlay(lastDetectedPeriod, controls, updated, activeDeskState);
        },
      );
    } catch {
      stopMonitoringImmediately();
    }
  }

  function ensureObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(() => {
      if (!activeDeskState || !activeDeskState.active) return;
      const period = detectPeriodNumber();
      if (period !== lastDetectedPeriod) {
        scanAndSync();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "STOP_MONITORING") {
      stopMonitoringImmediately();
      return;
    }
    if (msg.type === "UPDATE_MONITOR") {
      if (!msg.deskState || !msg.deskState.active) {
        stopMonitoringImmediately();
        return;
      }
      activeDeskState = msg.deskState;
      ensureObserver();
      scanAndSync();
    }
  });

  heartbeatTimer = window.setInterval(scanAndSync, 2000);
  window.addEventListener("beforeunload", () => {
    stopMonitoringImmediately();
    if (heartbeatTimer) window.clearInterval(heartbeatTimer);
  });
  scanAndSync();
})();