const fs = require("fs");
const path = require("path");
const { BrowserWindow, net } = require("electron");
const { attachContextMenu } = require("./edit-menu");
const proxy = require("./proxy-core");
const flowTracer = require("./flow-tracer");

function resolveMuseIconPath() {
  const candidates = [
    path.join(__dirname, "..", "build", "arva-nexmus.ico"),
    path.join(process.resourcesPath || "", "app", "build", "arva-nexmus.ico"),
  ];
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

const openWindows = new Map();
const idleTimers = new Map();
const lastActivity = new Map();
const hardenedSessions = new WeakSet();
let loadChain = Promise.resolve();

function runExclusiveLoad(task) {
  const job = loadChain.then(() => task());
  loadChain = job.catch(() => {});
  return job;
}

const ALLOWED_HOST_SUFFIXES = [
  "muse.ai",
  "meta.ai",
  "meta.com",
  "facebook.com",
  "facebook.net",
  "fbcdn.net",
  "instagram.com",
  "cdninstagram.com",
  "fb.com",
  "google.com",
  "gstatic.com",
  "whatsapp.com",
  "oculus.com",
  // Domain pembayaran & verifikasi usia resmi yang dipanggil oleh alur registrasi Meta/Muse
  "stripe.com",
  "stripecdn.com",
  "paypal.com",
  "braintreegateway.com",
  "adyen.com",
  "yoti.com",
  "withpersona.com",
  "veriff.com",
  "apple.com",
];

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function partitionForAccount(account) {
  if (account.partition?.startsWith("persist:muse-")) return account.partition;
  return `persist:muse-${account.id}`;
}

function isAllowedHttpsUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

const BLOCKED_STORE_HOSTS = ["play.google.com", "apps.apple.com", "itunes.apple.com"];

function isNavigableHttpsUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return !BLOCKED_STORE_HOSTS.some((b) => host === b || host.endsWith(`.${b}`));
  } catch {
    return false;
  }
}

function blockDisallowedNavigation(event, url) {
  if (!url || isNavigableHttpsUrl(url) || url.startsWith("about:")) return;
  if (typeof event?.preventDefault === "function") event.preventDefault();
}

async function applyProxyToSession(sess, account = null) {
  const { rules } = await proxy.ensureProfileProxyRules(account?.vpsProfileId || "");
  if (!rules) throw new Error("Koneksi tampak ON tapi SOCKS belum siap — Putuskan lalu Hubungkan lagi.");
  await sess.setProxy({ mode: "fixed_servers", proxyRules: rules, proxyBypassRules: "<-loopback>" });
  if (typeof sess.closeAllConnections === "function") sess.closeAllConnections();
}

async function prepareMuseNetwork(sess, account = null) {
  if (!proxy.isAccountNetworkReady(account)) {
    throw new Error("Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu (Mode Anti-Bocor Ketat).");
  }
  await applyProxyToSession(sess, account);
}

function hardenMuseSession(ses) {
  if (hardenedSessions.has(ses)) return;
  hardenedSessions.add(ses);
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    const url = wc?.getURL?.() || "";
    const isMuseOrigin = !url || url === "about:blank" || isAllowedHttpsUrl(url);
    // Izinkan mikrofon & speaker pada domain Muse/Meta untuk panggilan suara 2 arah
    if (
      permission === "media" ||
      permission === "audioCapture" ||
      permission === "speaker-selection" ||
      permission === "mediaKeySystem"
    ) {
      return callback(isMuseOrigin);
    }
    const block = ["geolocation", "notifications", "midi", "pointerLock"];
    callback(!block.includes(permission));
  });
  if (typeof ses.setPermissionCheckHandler === "function") {
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      if (
        permission === "media" ||
        permission === "audioCapture" ||
        permission === "speaker-selection" ||
        permission === "mediaKeySystem"
      ) {
        return !requestingOrigin || isAllowedHttpsUrl(requestingOrigin);
      }
      return true;
    });
  }
  ses.webRequest.onBeforeSendHeaders({ urls: ["https://*/*"] }, (details, callback) => {
    details.requestHeaders["Accept-Language"] = "en-US,en;q=0.9";
    callback({ requestHeaders: details.requestHeaders });
  });
}

async function prepareMuseSession(ses, account = null) {
  ses.setUserAgent(CHROME_UA);
  await prepareMuseNetwork(ses, account);
  hardenMuseSession(ses);
}

function getPublicIpFromSession(sess, timeoutMs = 12000) {
  const urls = ["https://api.ipify.org?format=text", "https://icanhazip.com/"];
  const tryUrl = (idx) => {
    if (idx >= urls.length) return Promise.resolve("—");
    return new Promise((resolve) => {
      let data = "";
      let finished = false;
      const finish = (next) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve(next);
      };
      let req;
      try {
        req = net.request({ method: "GET", url: urls[idx], session: sess });
      } catch {
        finish(tryUrl(idx + 1));
        return;
      }
      const timer = setTimeout(() => { try { req.abort(); } catch {} finish(tryUrl(idx + 1)); }, timeoutMs);
      req.on("response", (res) => {
        res.on("data", (c) => (data += c.toString()));
        res.on("end", () => {
          const ip = data.trim().split(/\s+/)[0];
          if (ip && /^[\d.:a-fA-F]+$/.test(ip)) finish(ip);
          else finish(tryUrl(idx + 1));
        });
      });
      req.on("error", () => finish(tryUrl(idx + 1)));
      req.end();
    });
  };
  return tryUrl(0);
}

async function verifyMuseEgress(sess) {
  if (!proxy.isConnected()) {
    return { ok: false, museIp: "—", message: "Koneksi VPS tidak aktif. Hubungkan VPS terlebih dahulu." };
  }
  let resolved = "—";
  try { resolved = await sess.resolveProxy("https://www.muse.ai"); } catch {}
  const museIp = await getPublicIpFromSession(sess);
  const pcIp = await proxy.getPublicIpDirect();
  const viaIp = await proxy.getPublicIpViaProxy();
  if (!/SOCKS|PROXY/i.test(resolved || "")) {
    return { ok: false, museIp, message: `Jendela Muse diarahkan ${resolved || "DIRECT"}, bukan SOCKS. Putuskan → Hubungkan lagi.` };
  }
  if (museIp !== "—" && pcIp !== "—" && museIp === pcIp) {
    return { ok: false, museIp, message: `Bocor IP: jendela Muse = ${museIp} (sama dengan IP PC).` };
  }
  return { ok: true, museIp, pcIp, viaIp, resolved };
}

async function probeAnyOpenMuseEgress() {
  for (const win of openWindows.values()) {
    if (!win || win.isDestroyed()) continue;
    await prepareMuseNetwork(win.webContents.session);
    return verifyMuseEgress(win.webContents.session);
  }
  return null;
}

function loadMainUrl(win, url) {
  return new Promise((resolve, reject) => {
    const wc = win.webContents;
    if (win.isDestroyed()) return reject(new Error("Jendela sudah ditutup."));
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timeout memuat halaman Muse."));
    }, 45000);
    const onClosed = () => {
      cleanup();
      reject(new Error("Jendela ditutup saat memuat halaman."));
    };
    const onFail = (_e, code, desc, failedUrl, isMain) => {
      if (!isMain) return;
      // -3 (ERR_ABORTED) sering terjadi saat redirect normal (mis. muse.ai/join -> muse.ai)
      if (code === -3) return;
      // Abaikan error data: loading screen
      if (String(failedUrl || "").startsWith("data:")) return;
      cleanup();
      reject(new Error(`${desc || "Gagal memuat halaman"} (${code})`));
    };
    const onReady = () => {
      if (win.isDestroyed()) return;
      const cur = wc.getURL() || "";
      if (!cur || cur.startsWith("data:") || cur.startsWith("about:")) return;
      cleanup();
      resolve();
    };
    function cleanup() {
      clearTimeout(timeout);
      win.removeListener("closed", onClosed);
      wc.removeListener("did-fail-load", onFail);
      wc.removeListener("dom-ready", onReady);
      wc.removeListener("did-finish-load", onReady);
      wc.removeListener("did-stop-loading", onReady);
    }
    win.once("closed", onClosed);
    wc.on("did-fail-load", onFail);
    wc.on("dom-ready", onReady);
    wc.on("did-finish-load", onReady);
    wc.on("did-stop-loading", onReady);
    void wc.loadURL(url);
  });
}

function buildLoadingHtml(label, targetUrl, viaProxy) {
  const safeLabel = String(label || "Muse").replace(/[<>&"]/g, "");
  const safeUrl = String(targetUrl || "https://muse.ai/join").replace(/[<>&"]/g, "");
  const routeText = viaProxy ? "Melalui koneksi VPS terisolasi…" : "Membuka koneksi langsung…";
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><style>
body{margin:0;height:100vh;display:grid;place-items:center;background:#0B1120;color:#F8FAFC;font-family:"Segoe UI",system-ui,sans-serif;text-align:center;padding:24px;}
.box{display:flex;flex-direction:column;align-items:center;gap:14px;max-width:320px;}
.spin{width:34px;height:34px;border:3px solid rgba(0,223,176,.22);border-top-color:#00DFB0;border-radius:50%;animation:s .8s linear infinite;}
h3{margin:0;font-size:16px;font-weight:700;}
p{margin:0;font-size:12.5px;color:#94A3B8;line-height:1.5;}
code{font-size:11px;color:#00DFB0;background:rgba(255,255,255,.06);padding:4px 8px;border-radius:6px;}
@keyframes s{to{transform:rotate(360deg)}}
</style></head><body><div class="box"><div class="spin"></div><h3>Memuat ${safeLabel}</h3><p>${routeText}</p><code>${safeUrl}</code></div></body></html>`)}`;
}

function wireMuseNavigation(win) {
  const sessionPartition = win.webContents.session.partition;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && url !== "about:blank") {
      try {
        const proto = new URL(url).protocol;
        if (proto !== "https:" && proto !== "http:") return { action: "deny" };
      } catch {
        return { action: "deny" };
      }
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 480,
        height: 820,
        icon: resolveMuseIconPath(),
        backgroundColor: "#0B1120",
        autoHideMenuBar: true,
        webPreferences: {
          partition: sessionPartition,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          autoplayPolicy: "no-user-gesture-required",
        },
      },
    };
  });
  win.webContents.on("did-create-window", (childWin) => {
    if (!proxy.isConnected()) {
      try { childWin.destroy(); } catch {}
      return;
    }
    try {
      const icon = resolveMuseIconPath();
      if (icon && !childWin.isDestroyed()) childWin.setIcon(icon);
    } catch {}
    attachContextMenu(childWin.webContents);
    void prepareMuseSession(childWin.webContents.session).catch(() => {
      try { if (!childWin.isDestroyed()) childWin.destroy(); } catch {}
    });
    wireMuseNavigation(childWin);
    childWin.webContents.on("will-navigate", (event, url) => blockDisallowedNavigation(event, url));
  });
  win.webContents.on("will-navigate", (event, url) => blockDisallowedNavigation(event, url));
}

function clearIdleTimer(accountId) {
  const t = idleTimers.get(accountId);
  if (t) clearTimeout(t);
  idleTimers.delete(accountId);
}

const statusListeners = new Set();
const windowChangeListeners = new Set();
const statusPollTimers = new Map();
const lastDetectedStatus = new Map();
const blankRecoveryState = new Map(); // accountId -> { consecutiveBlank, retries, lastRetryAt }
const lastAutoApproveAt = new Map(); // accountId -> timestamp

function onAccountStatusDetected(listener) {
  if (typeof listener === "function") statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

function onOpenWindowsChange(listener) {
  if (typeof listener === "function") windowChangeListeners.add(listener);
  return () => windowChangeListeners.delete(listener);
}

function emitOpenWindowsChange() {
  for (const fn of windowChangeListeners) {
    try { fn(); } catch {}
  }
}

function emitAccountStatus(accountId, payload) {
  if (!accountId || !payload?.status) return;
  const prev = lastDetectedStatus.get(accountId);
  if (prev && prev.status === payload.status && prev.reason === payload.reason) return;
  lastDetectedStatus.set(accountId, payload);
  for (const fn of statusListeners) {
    try { fn({ accountId, ...payload }); } catch {}
  }
}

function clearStatusMonitor(accountId) {
  const t = statusPollTimers.get(accountId);
  if (t) clearTimeout(t);
  statusPollTimers.delete(accountId);
}

const MUSE_DOM_PROBE_JS = `(() => {
      const bodyText = String(document.body?.innerText || "").slice(0, 3500);
      const lower = bodyText.toLowerCase();
      const blockedRe = /(account\\s+(has\\s+been\\s+)?(suspended|disabled|banned|locked)|akun\\s+(anda\\s+)?(ditangguhkan|diblokir|dinonaktifkan)|temporarily\\s+locked|access\\s+denied)/i;
      if (blockedRe.test(lower)) return { kind: "blocked" };

      const isVisible = (el) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 24 && r.height > 14;
      };

      // Live chat composer detection (text box / contenteditable / Message input, NOT login email/password)
      const composerCandidates = Array.from(document.querySelectorAll(
        'textarea, [contenteditable="true"], [role="textbox"], input[type="text"], input:not([type])'
      ));
      const hasComposer = composerCandidates.some((el) => {
        if (!isVisible(el)) return false;
        const tag = el.tagName.toLowerCase();
        const type = String(el.getAttribute("type") || "").toLowerCase();
        if (type === "password" || type === "email" || type === "search" || type === "tel") return false;
        const ph = String(el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").toLowerCase();
        if (/email|password|kata sandi|phone|nomor|otp|code|kode|search|cari/i.test(ph)) return false;
        if (tag === "textarea" || el.getAttribute("contenteditable") === "true" || el.getAttribute("role") === "textbox") return true;
        return /message|pesan|ketik|type|chat|ask|tanya|prompt/i.test(ph);
      });

      const hasPasswordInput = Array.from(document.querySelectorAll('input[type="password"]')).some(isVisible);
      const authBtns = Array.from(document.querySelectorAll("button, a")).some((el) => {
        if (!isVisible(el)) return false;
        const t = String(el.innerText || "").trim().toLowerCase();
        return /^(log\\s*in|sign\\s*in|sign\\s*up|create\\s+account|continue\\s+with|masuk|daftar|get\\s+started)$/.test(t);
      });

      const bodyTextLen = String(document.body?.innerText || "").trim().length;
      const interactiveCount = Array.from(document.querySelectorAll("input, textarea, button, a, [contenteditable='true']")).filter(isVisible).length;
      const mediaCount = Array.from(document.querySelectorAll("img, svg, canvas, video")).filter(isVisible).length;
      const isBlankPage = bodyTextLen < 8 && interactiveCount === 0 && mediaCount === 0;

      return { kind: "ok", hasComposer, hasPasswordInput, authBtns, isBlankPage };
    })()`;

async function probeMuseWindowStatus(win, accountId) {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents;
  if (!wc || wc.isDestroyed()) return;
  const url = String(wc.getURL() || "").trim();
  if (!url || url.startsWith("data:") || url.startsWith("about:")) return;

  let host = "";
  let pathname = "";
  try {
    const u = new URL(url);
    host = u.hostname.toLowerCase();
    pathname = u.pathname.toLowerCase();
  } catch {
    return;
  }

  // OAuth / login provider pages -> clearly still registering/logging in
  if (/(^|\.)(facebook\.com|meta\.com|accounts\.google\.com|appleid\.apple\.com)$/.test(host)) {
    emitAccountStatus(accountId, {
      status: "registering",
      reason: "Menunggu proses login / otorisasi akun",
    });
    return;
  }

  if (!/(^|\.)muse\.ai$/.test(host)) return;

  // URL-level block detection
  if (/\/(suspended|disabled|banned|blocked|checkpoint|restricted)\b/i.test(pathname)) {
    emitAccountStatus(accountId, {
      status: "blocked",
      reason: "Akun terdeteksi dibatasi atau diblokir di Muse",
    });
    return;
  }

  // Lightweight DOM probe inside muse.ai (zero network requests)
  try {
    const res = await wc.executeJavaScript(MUSE_DOM_PROBE_JS, true);

    if (!res) return;

    // #3 Auto-Recovery Blank Page (max 2 retries per window session)
    if (res.isBlankPage) {
      const rec = blankRecoveryState.get(accountId) || { consecutiveBlank: 0, retries: 0, lastRetryAt: 0 };
      rec.consecutiveBlank += 1;
      const now = Date.now();
      if (rec.consecutiveBlank >= 2 && rec.retries < 2 && now - rec.lastRetryAt > 8000) {
        rec.retries += 1;
        rec.consecutiveBlank = 0;
        rec.lastRetryAt = now;
        blankRecoveryState.set(accountId, rec);
        try {
          win.webContents.reloadIgnoringCache();
        } catch {}
        return;
      }
      blankRecoveryState.set(accountId, rec);
      return;
    } else if (blankRecoveryState.has(accountId)) {
      const rec = blankRecoveryState.get(accountId);
      rec.consecutiveBlank = 0;
      blankRecoveryState.set(accountId, rec);
    }

    // #2 Mode Auto-Approve (only when enabled per account, strictly safe non-destructive prompts)
    try {
      const accStore = require("./accounts-store");
      const accObj = accStore.listAccounts().find((a) => a.id === accountId);
      if (accObj?.autoApprove && res.hasComposer) {
        const lastAt = lastAutoApproveAt.get(accountId) || 0;
        if (Date.now() - lastAt > 2500) {
          const clicked = await win.webContents.executeJavaScript(`(() => {
            const isVisible = (el) => {
              if (!el) return false;
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return r.width > 24 && r.height > 18 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
            };
            const dangerRe = /delete|hapus|remove|logout|log\\s*out|sign\\s*out|keluar|pay|bayar|purchase|beli|cancel|batal|reset|disconnect/i;
            const approveRe = /^(approve|allow|allow\\s+once|allow\\s+always|confirm\\s+action|run\\s+tool|setujui|izinkan)$/i;
            const btns = Array.from(document.querySelectorAll("button, [role='button']")).filter(isVisible);
            for (const btn of btns) {
              if (btn.disabled) continue;
              const t = String(btn.innerText || btn.textContent || "").replace(/\\s+/g, " ").trim();
              if (!approveRe.test(t)) continue;
              const containerTxt = String(btn.closest("[role='dialog'], article, section, div")?.innerText || "").slice(0, 260);
              if (dangerRe.test(containerTxt)) continue;
              btn.click();
              return t;
            }
            return "";
          })()`, true);
          if (clicked) {
            lastAutoApproveAt.set(accountId, Date.now());
          }
        }
      }
    } catch {
      /* ignore auto-approve race */
    }
    if (res.kind === "blocked") {
      emitAccountStatus(accountId, {
        status: "blocked",
        reason: "Akun terdeteksi dibatasi atau diblokir di Muse",
      });
      return;
    }

    const isAuthPath = /\/(join|signup|sign-up|register|login|signin|sign-in|auth|oauth|verify|onboarding)\b/i.test(pathname);
    if (res.hasComposer && !res.hasPasswordInput && !isAuthPath) {
      emitAccountStatus(accountId, {
        status: "ready",
        reason: "Terdeteksi live & siap dipakai di Muse",
      });
      return;
    }

    if (isAuthPath || res.hasPasswordInput || res.authBtns) {
      emitAccountStatus(accountId, {
        status: "registering",
        reason: "Belum login / sedang dalam proses pendaftaran Muse",
      });
    }
  } catch {
    /* ignore transient navigation race */
  }
}

function wireAccountStatusMonitor(win, accountId) {
  clearStatusMonitor(accountId);
  let debounceTimer = null;
  const scheduleProbe = (delayMs = 900) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      void probeMuseWindowStatus(win, accountId);
    }, delayMs);
  };
  win.webContents.on("did-finish-load", () => scheduleProbe(900));
  win.webContents.on("did-navigate", () => scheduleProbe(1000));
  win.webContents.on("did-navigate-in-page", () => scheduleProbe(900));

  // Adaptive lightweight loop: 4.5s while logging in, slows to 15s once live/ready, skips when minimized
  const scheduleNextTick = () => {
    if (win.isDestroyed()) {
      clearStatusMonitor(accountId);
      return;
    }
    const isAlreadyReady = lastDetectedStatus.get(accountId)?.status === "ready";
    let autoApproveOn = false;
    try {
      const accStore = require("./accounts-store");
      autoApproveOn = Boolean(accStore.listAccounts().find((a) => a.id === accountId)?.autoApprove);
    } catch {}
    const intervalMs = autoApproveOn ? 3500 : isAlreadyReady ? 15000 : 4500;
    const t = setTimeout(async () => {
      if (win.isDestroyed()) {
        clearStatusMonitor(accountId);
        return;
      }
      if (!win.isMinimized()) {
        await probeMuseWindowStatus(win, accountId);
      }
      scheduleNextTick();
    }, intervalMs);
    statusPollTimers.set(accountId, t);
  };
  scheduleNextTick();
}

function scheduleIdleAutoClose(win, accountId) {
  clearIdleTimer(accountId);
  const minutes = proxy.getMuseIdleMinutes();
  if (!minutes || !win || win.isDestroyed()) return;
  const ms = minutes * 60 * 1000;
  lastActivity.set(accountId, Date.now());
  const timer = setTimeout(() => {
    const w = openWindows.get(accountId);
    if (!w || w.isDestroyed()) return;
    if (Date.now() - (lastActivity.get(accountId) || 0) < ms - 800) {
      scheduleIdleAutoClose(w, accountId);
      return;
    }
    openWindows.delete(accountId);
    clearIdleTimer(accountId);
    lastActivity.delete(accountId);
    tearDownWindow(w, 0);
  }, ms);
  idleTimers.set(accountId, timer);
}

function wireIdleAutoClose(win, accountId) {
  const bump = () => { lastActivity.set(accountId, Date.now()); scheduleIdleAutoClose(win, accountId); };
  bump();
  win.on("focus", bump);
  win.webContents.on("before-input-event", bump);
  win.webContents.on("did-finish-load", bump);
}

function tearDownWindow(win, delayMs = 2000) {
  if (!win || win.isDestroyed()) return;
  try { win.hide(); } catch {}
  setTimeout(() => {
    if (win.isDestroyed()) return;
    try { win.destroy(); } catch { try { win.close(); } catch {} }
  }, delayMs);
}

function markDesktopOwner(account) {
  if (account?.sessionOwner !== "chrome") return;
  try {
    require("./accounts-store").updateAccount(account.id, { sessionOwner: "desktop" });
  } catch {
    /* ignore */
  }
}

async function openMuseWindow({ account, portalUrl, hideWindow = false, reuseWithoutReload = false } = {}) {
  if (!account || !account.id) {
    return { ok: false, message: "Data akun Muse tidak valid." };
  }
  try {
    if (require("./chrome-launcher").isActive(account.id)) {
      return {
        ok: false,
        inChrome: true,
        message: "Akun ini sedang aktif di Chrome. Gunakan \"Fokuskan Chrome\" atau tutup Chrome akun ini dulu.",
      };
    }
  } catch {
    /* launcher tidak tersedia */
  }
  if (!proxy.isAccountNetworkReady(account)) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar IP lokal tidak bocor.",
    };
  }
  const partition = partitionForAccount(account);
  const existing = openWindows.get(account.id);
  if (existing && !existing.isDestroyed()) {
    if (!hideWindow) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
    }
    try {
      markDesktopOwner(account);
      await prepareMuseSession(existing.webContents.session, account);
      const curUrl = existing.webContents.getURL() || "";
      if (reuseWithoutReload && curUrl && isAllowedHttpsUrl(curUrl)) {
        return { ok: true, reused: true, message: `Sesi ${account.label} siap digunakan.` };
      }
      const resolved = await existing.webContents.session.resolveProxy("https://www.muse.ai").catch(() => "");
      if (!/SOCKS|PROXY/i.test(resolved || "")) {
        return { ok: false, message: `Jendela Muse diarahkan ${resolved || "DIRECT"}, bukan SOCKS. Putuskan → Hubungkan lagi.` };
      }
      await loadMainUrl(existing, portalUrl);
      return { ok: true, message: `Muse — ${account.label} dimuat ulang.` };
    } catch {
      if (!existing.isDestroyed()) existing.close();
      openWindows.delete(account.id);
    }
  }

  if (!isAllowedHttpsUrl(portalUrl)) {
    return { ok: false, message: "URL harus https://muse.ai atau domain Meta." };
  }

  const maxWin = proxy.getMuseMaxWindows();
  if (maxWin > 0 && openWindows.size >= maxWin) {
    return { ok: false, message: `Maksimal ${maxWin} jendela Muse bersamaan. Tutup jendela lain atau ubah batas ke 0 (tanpa batas).` };
  }

  // Mobile-view locked window (480x820) — strictly locked to muse.ai / Meta without address bar
  const win = new BrowserWindow({
    width: 480,
    height: 820,
    show: !hideWindow,
    icon: resolveMuseIconPath(),
    backgroundColor: "#0B1120",
    title: `Arva Nexmus — ${account.label}`,
    autoHideMenuBar: true,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      paintWhenInitiallyHidden: true,
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  const ses = win.webContents.session;
  win.webContents.setUserAgent(CHROME_UA);
  try { win.webContents.setAudioMuted(false); } catch {}
  // Safeguard: never let non-visual <head>/<title>/<script>/<style> tags leak as visible text if Muse CSS glitches
  const injectHeadGuardCss = () => {
    if (win.isDestroyed()) return;
    const u = String(win.webContents.getURL() || "");
    if (!/^https:\/\//i.test(u)) return;
    void win.webContents
      .insertCSS("head, title, style, script, noscript, meta, link { display: none !important; }")
      .catch(() => {});
  };
  win.webContents.on("dom-ready", injectHeadGuardCss);
  win.webContents.on("did-finish-load", injectHeadGuardCss);
  attachContextMenu(win.webContents);
  wireMuseNavigation(win);
  try {
    const musepoolEngine = require("./musepool-engine");
    musepoolEngine.attachVaultCapture(ses, account);
  } catch {
    /* ignore */
  }

  // Tampilkan indikator loading segera agar jendela tidak pernah kosong gelap
  void win.webContents.loadURL(buildLoadingHtml(account.label, portalUrl, proxy.isAccountNetworkReady(account))).catch(() => {});

  try {
    await prepareMuseSession(ses, account);
    const resolved = await ses.resolveProxy("https://www.muse.ai").catch(() => "");
    if (!/SOCKS|PROXY/i.test(resolved || "")) {
      win.close();
      return {
        ok: false,
        message: `Jendela Muse diarahkan ${resolved || "DIRECT"}, bukan SOCKS. Putuskan → Hubungkan lagi.`,
      };
    }
  } catch (e) {
    win.close();
    return { ok: false, message: String(e.message || e) };
  }

  win.on("closed", () => {
    openWindows.delete(account.id);
    clearIdleTimer(account.id);
    clearStatusMonitor(account.id);
    blankRecoveryState.delete(account.id);
    lastAutoApproveAt.delete(account.id);
    lastActivity.delete(account.id);
    emitOpenWindowsChange();
  });

  markDesktopOwner(account);
  openWindows.set(account.id, win);
  wireIdleAutoClose(win, account.id);
  wireAccountStatusMonitor(win, account.id);
  if (flowTracer.isEnabled()) flowTracer.attachToWindow(win, account);
  emitOpenWindowsChange();

  try {
    await loadMainUrl(win, portalUrl);
    return { ok: true, message: `Muse — ${account.label} dibuka.` };
  } catch (e) {
    const errMsg = String(e.message || e);
    if (!win.isDestroyed()) {
      const safeErr = errMsg.replace(/[<>&"]/g, "");
      const safeUrl = portalUrl.replace(/[<>&"]/g, "");
      void win.webContents
        .loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0B1120;color:#F8FAFC;font-family:"Segoe UI",system-ui,sans-serif;text-align:center;padding:24px;}h3{margin:0 0 8px;color:#FCA5A5;}p{margin:0 0 14px;font-size:13px;color:#CBD5E1;line-height:1.5;}a{display:inline-block;padding:10px 18px;border-radius:10px;background:#2563EB;color:#fff;text-decoration:none;font-weight:600;font-size:13px;}</style></head><body><div><h3>Gagal Memuat Muse</h3><p>${safeErr}</p><a href="${safeUrl}">Coba Muat Ulang</a></div></body></html>`)}`
        )
        .catch(() => {});
    }
    return { ok: false, message: `${account.label}: ${errMsg}` };
  }
}

function closeMuseForAccount(accountId, delayMs = 2000) {
  const win = openWindows.get(accountId);
  openWindows.delete(accountId);
  clearIdleTimer(accountId);
  clearStatusMonitor(accountId);
  lastDetectedStatus.delete(accountId);
  lastActivity.delete(accountId);
  tearDownWindow(win, delayMs);
  emitOpenWindowsChange();
}

function closeAllMuseWindows() {
  const wins = [...openWindows.values()];
  const ids = [...openWindows.keys()];
  openWindows.clear();
  for (const id of ids) {
    clearIdleTimer(id);
    clearStatusMonitor(id);
    lastActivity.delete(id);
  }
  for (const win of wins) tearDownWindow(win, 800);
  emitOpenWindowsChange();
}

function listOpenAccountIds() {
  return [...openWindows.keys()];
}

function getOpenWindow(accountId) {
  const win = openWindows.get(accountId);
  return win && !win.isDestroyed() ? win : null;
}

function getRuntimeStats() {
  return {
    openCount: openWindows.size,
    maxWindows: proxy.getMuseMaxWindows(),
    idleMinutes: proxy.getMuseIdleMinutes(),
    ramMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  };
}

module.exports = {
  openMuseWindow,
  closeMuseForAccount,
  closeAllMuseWindows,
  listOpenAccountIds,
  getOpenWindow,
  getRuntimeStats,
  probeAnyOpenMuseEgress,
  partitionForAccount,
  onAccountStatusDetected,
  onOpenWindowsChange,
  MUSE_DOM_PROBE_JS,
  ALLOWED_HOST_SUFFIXES,
  emitAccountStatus,
};
