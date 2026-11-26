const connEl = document.getElementById("conn");
const deskEl = document.getElementById("desk");
const periodEl = document.getElementById("period");
const syncEl = document.getElementById("sync");
const authCheck = document.getElementById("authCheck");

function render(s) {
  if (!s) return;
  connEl.textContent = s.connected ? "CONNECTED" : "DISCONNECTED";
  connEl.className = s.connected ? "ok" : "off";
  deskEl.textContent = s.deskActive ? "ACTIVE" : "STOPPED";
  periodEl.textContent = s.detectedPeriod || "—";
  syncEl.textContent = s.syncState || "STOPPED";
  authCheck.checked = Boolean(s.platformAuthorized);
}

chrome.runtime.sendMessage({ type: "GET_STATUS" }, render);

authCheck.addEventListener("change", () => {
  chrome.runtime.sendMessage(
    { type: "SET_AUTHORIZATION", authorized: authCheck.checked },
    render,
  );
});