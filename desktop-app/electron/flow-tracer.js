/**
 * Reusable Opt-In Developer Flow Tracer for Arva Nexmus Desktop.
 *
 * - 100% dormant unless process.env.ARVA_TRACE_FLOW === "1" (run via `npm run trace`).
 * - Captures ONLY structural UI metadata (sanitized URL, headings, input attributes,
 *   button labels, CAPTCHA/human-check presence) for building guided native flows.
 * - NEVER records input values (email, OTP, password, cookies, or query tokens).
 * - Saves each session to `Arva-Nexmus-data/flow-traces/trace-<timestamp>.jsonl`
 *   and mirrors to `Arva-Nexmus-data/flow-traces/latest.jsonl`.
 */

const fs = require("fs");
const path = require("path");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const ENABLED = process.env.ARVA_TRACE_FLOW === "1";
const TRACE_DIR = path.join(APP_DIR, "flow-traces");

let sessionFile = "";
let latestFile = "";
const lastFingerprintByAccount = new Map();
const traceTimers = new Map();

function isEnabled() {
  return ENABLED;
}

function ensureSessionFiles() {
  if (!ENABLED) return;
  if (sessionFile) return;
  ensureAppDir();
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  sessionFile = path.join(TRACE_DIR, `trace-${stamp}.jsonl`);
  latestFile = path.join(TRACE_DIR, "latest.jsonl");
  // Reset latest.jsonl for this new trace session
  fs.writeFileSync(latestFile, "", "utf8");
}

function sanitizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(rawUrl || "").slice(0, 120);
  }
}

function appendRecord(rec) {
  if (!ENABLED) return;
  try {
    ensureSessionFiles();
    const line = JSON.stringify(rec) + "\n";
    fs.appendFileSync(sessionFile, line, "utf8");
    fs.appendFileSync(latestFile, line, "utf8");
  } catch {
    /* ignore */
  }
}

async function captureSnapshot(win, account, trigger = "poll") {
  if (!ENABLED || !win || win.isDestroyed()) return;
  const wc = win.webContents;
  if (!wc || wc.isDestroyed()) return;
  const rawUrl = String(wc.getURL() || "").trim();
  if (!rawUrl || rawUrl.startsWith("data:") || rawUrl.startsWith("about:")) return;

  try {
    const dom = await wc.executeJavaScript(`(() => {
      const isVisible = (el) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4;
      };

      const clean = (s, max = 100) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);

      const headings = Array.from(document.querySelectorAll("h1, h2, h3, [role='heading']"))
        .filter(isVisible)
        .map((el) => clean(el.innerText, 120))
        .filter(Boolean)
        .slice(0, 8);

      const inputs = Array.from(document.querySelectorAll("input, textarea, select, [contenteditable='true'], [role='textbox']"))
        .filter(isVisible)
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          type: clean(el.getAttribute("type"), 24),
          name: clean(el.getAttribute("name"), 40),
          id: clean(el.id, 40),
          placeholder: clean(el.getAttribute("placeholder"), 80),
          ariaLabel: clean(el.getAttribute("aria-label"), 80),
          autocomplete: clean(el.getAttribute("autocomplete"), 40),
          inputMode: clean(el.getAttribute("inputmode"), 24),
          maxLength: el.maxLength > 0 && el.maxLength < 1000 ? el.maxLength : null,
          role: clean(el.getAttribute("role"), 24),
        }))
        .slice(0, 15);

      const buttons = Array.from(document.querySelectorAll("button, a[role='button'], [role='button'], input[type='submit']"))
        .filter(isVisible)
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          type: clean(el.getAttribute("type"), 20),
          text: clean(el.innerText || el.value || el.getAttribute("aria-label"), 60),
          disabled: Boolean(el.disabled || el.getAttribute("aria-disabled") === "true"),
        }))
        .filter((b) => b.text)
        .slice(0, 20);

      const hasCaptcha = Boolean(
        document.querySelector('iframe[src*="turnstile"], iframe[src*="recaptcha"], iframe[src*="hcaptcha"], [class*="captcha" i]')
      );

      return {
        title: clean(document.title, 100),
        headings,
        inputs,
        buttons,
        hasCaptcha,
      };
    })()`, true);

    if (!dom) return;
    const cleanUrl = sanitizeUrl(rawUrl);
    const fp = JSON.stringify({ cleanUrl, ...dom });
    if (lastFingerprintByAccount.get(account.id) === fp) return;
    lastFingerprintByAccount.set(account.id, fp);

    appendRecord({
      at: new Date().toISOString(),
      accountId: account.id,
      accountLabel: account.label || "",
      trigger,
      url: cleanUrl,
      ...dom,
    });
  } catch {
    /* ignore transient navigation race */
  }
}

function detach(accountId) {
  const t = traceTimers.get(accountId);
  if (t) clearInterval(t);
  traceTimers.delete(accountId);
  lastFingerprintByAccount.delete(accountId);
}

function attachToWindow(win, account) {
  if (!ENABLED || !win || !account?.id) return;
  detach(account.id);

  let debounce = null;
  const schedule = (trigger, delayMs = 700) => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      void captureSnapshot(win, account, trigger);
    }, delayMs);
  };

  win.webContents.on("did-finish-load", () => schedule("did-finish-load", 700));
  win.webContents.on("did-navigate", () => schedule("did-navigate", 800));
  win.webContents.on("did-navigate-in-page", () => schedule("did-navigate-in-page", 700));

  const poll = setInterval(() => {
    if (win.isDestroyed()) {
      detach(account.id);
      return;
    }
    void captureSnapshot(win, account, "poll");
  }, 1500);
  traceTimers.set(account.id, poll);

  win.on("closed", () => detach(account.id));
}

function getLatestTracePath() {
  return path.join(TRACE_DIR, "latest.jsonl");
}

module.exports = {
  isEnabled,
  attachToWindow,
  detach,
  getLatestTracePath,
};
