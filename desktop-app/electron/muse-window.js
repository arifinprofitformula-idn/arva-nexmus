const fs = require("fs");
const path = require("path");
const { BrowserWindow, net } = require("electron");
const { attachContextMenu } = require("./edit-menu");
const proxy = require("./proxy-core");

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

async function applyProxyToSession(sess) {
  const rules = proxy.getElectronProxyRules();
  if (!rules) throw new Error("Koneksi tampak ON tapi SOCKS belum siap — Putuskan lalu Hubungkan lagi.");
  await sess.setProxy({ mode: "fixed_servers", proxyRules: rules, proxyBypassRules: "<-loopback>" });
  if (typeof sess.closeAllConnections === "function") sess.closeAllConnections();
}

async function prepareMuseNetwork(sess) {
  if (!proxy.isConnected()) {
    throw new Error("Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu (Mode Anti-Bocor Ketat).");
  }
  await applyProxyToSession(sess);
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

async function prepareMuseSession(ses) {
  ses.setUserAgent(CHROME_UA);
  await prepareMuseNetwork(ses);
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
  return runExclusiveLoad(
    () =>
      new Promise((resolve, reject) => {
        const wc = win.webContents;
        if (win.isDestroyed()) return reject(new Error("Jendela sudah ditutup."));
        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error("Timeout memuat halaman Muse."));
        }, 90000);
        const onFail = (_e, code, desc, failedUrl, isMain) => {
          if (!isMain) return;
          // -3 (ERR_ABORTED) sering terjadi saat redirect normal (mis. muse.ai/join -> muse.ai)
          if (code === -3) return;
          // Abaikan error data: loading screen
          if (String(failedUrl || "").startsWith("data:")) return;
          cleanup();
          reject(new Error(`${desc || "Gagal memuat halaman"} (${code})`));
        };
        const onFinish = () => {
          const cur = wc.getURL() || "";
          if (cur.startsWith("data:") || wc.isLoadingMainFrame()) return;
          cleanup();
          resolve();
        };
        function cleanup() {
          clearTimeout(timeout);
          wc.removeListener("did-fail-load", onFail);
          wc.removeListener("did-finish-load", onFinish);
          wc.removeListener("did-stop-loading", onFinish);
        }
        wc.on("did-fail-load", onFail);
        wc.on("did-finish-load", onFinish);
        wc.on("did-stop-loading", onFinish);
        void wc.loadURL(url);
      })
  );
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

async function openMuseWindow({ account, portalUrl, hideWindow = false, reuseWithoutReload = false } = {}) {
  if (!account || !account.id) {
    return { ok: false, message: "Data akun Muse tidak valid." };
  }
  if (!proxy.isConnected()) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar IP lokal tidak bocor.",
    };
  }
  const partition = partitionForAccount(account);
  const existing = openWindows.get(account.id);
  if (existing && !existing.isDestroyed()) {
    if (!hideWindow) existing.focus();
    try {
      await prepareMuseSession(existing.webContents.session);
      const curUrl = existing.webContents.getURL() || "";
      if (reuseWithoutReload && curUrl && isAllowedHttpsUrl(curUrl)) {
        return { ok: true, reused: true, message: `Sesi ${account.label} siap digunakan.` };
      }
      const egress = await verifyMuseEgress(existing.webContents.session);
      if (!egress.ok) return { ok: false, message: egress.message };
      await loadMainUrl(existing, portalUrl);
      return { ok: true, museEgress: egress, message: `Muse — ${account.label} dimuat ulang.` };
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
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  const ses = win.webContents.session;
  win.webContents.setUserAgent(CHROME_UA);
  try { win.webContents.setAudioMuted(false); } catch {}
  attachContextMenu(win.webContents);
  wireMuseNavigation(win);
  try {
    const musepoolEngine = require("./musepool-engine");
    musepoolEngine.attachVaultCapture(ses, account);
  } catch {
    /* ignore */
  }

  // Tampilkan indikator loading segera agar jendela tidak pernah kosong gelap
  void win.webContents.loadURL(buildLoadingHtml(account.label, portalUrl, proxy.isConnected())).catch(() => {});

  try {
    await prepareMuseSession(ses);
    if (proxy.isConnected()) {
      const resolved = await ses.resolveProxy("https://www.muse.ai").catch(() => "");
      if (!/SOCKS|PROXY/i.test(resolved || "")) {
        win.close();
        return {
          ok: false,
          message: `Jendela Muse diarahkan ${resolved || "DIRECT"}, bukan SOCKS. Putuskan lalu Hubungkan lagi.`,
        };
      }
    }
  } catch (e) {
    win.close();
    return { ok: false, message: String(e.message || e) };
  }

  win.on("closed", () => {
    openWindows.delete(account.id);
    clearIdleTimer(account.id);
    lastActivity.delete(account.id);
  });

  openWindows.set(account.id, win);
  wireIdleAutoClose(win, account.id);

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
  lastActivity.delete(accountId);
  tearDownWindow(win, delayMs);
}

function closeAllMuseWindows() {
  const wins = [...openWindows.values()];
  const ids = [...openWindows.keys()];
  openWindows.clear();
  for (const id of ids) { clearIdleTimer(id); lastActivity.delete(id); }
  for (const win of wins) tearDownWindow(win, 800);
}

function listOpenAccountIds() {
  return [...openWindows.keys()];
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
  getRuntimeStats,
  probeAnyOpenMuseEgress,
  partitionForAccount,
};
