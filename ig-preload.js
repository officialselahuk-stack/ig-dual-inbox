const { ipcRenderer } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--account-id='));
const id = arg ? arg.split('=')[1] : 'ig-1';

let lastCount = -1;

function checkUnread() {
  const match = document.title.match(/^\((\d+)\)/);
  const count = match ? Number(match[1]) : 0;
  if (count !== lastCount) {
    lastCount = count;
    ipcRenderer.send('unread-update', { id, count });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  checkUnread();
  const titleEl = document.querySelector('title');
  if (titleEl) {
    new MutationObserver(checkUnread).observe(titleEl, { childList: true });
  }
  setInterval(checkUnread, 5000);
});

const SUGGESTED_LABELS = new Set([
  "suggested for you",
  "suggested posts",
  "suggested accounts",
]);

function hideSuggested() {
  const buttons = document.querySelectorAll("button");
  for (const btn of buttons) {
    if ((btn.textContent || "").trim().toLowerCase() !== "follow") continue;
    let row = btn.parentElement;
    for (let d = 0; d < 4 && row && row !== document.body; d++) {
      if (row.tagName === "MAIN" || row.querySelectorAll("button").length > 2) break;
      const txt = (row.innerText || "").toLowerCase();
      if (txt.includes("followed by") || txt.includes("suggested for you")) {
        row.style.display = "none";
        break;
      }
      row = row.parentElement;
    }
  }

  for (const el of document.querySelectorAll("h1, h2, h3, h4, span, div")) {
    if (el.childElementCount > 0) continue;
    const t = (el.textContent || "").trim().toLowerCase();
    if (SUGGESTED_LABELS.has(t)) {
      el.style.display = "none";
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  hideSuggested();
  new MutationObserver(hideSuggested).observe(document.body, {
    childList: true,
    subtree: true,
  });
});

setInterval(() => {
  for (const el of document.querySelectorAll("div, span")) {
    if (el.childElementCount > 1) continue;
    const t = (el.textContent || "").trim().toLowerCase();
    if (t.includes("rotate your device")) {
      const overlay = el.closest("[role=dialog]") || el.parentElement;
      if (overlay && overlay !== document.body) overlay.style.display = "none";
    }
  }
}, 500);
