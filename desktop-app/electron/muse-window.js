const { BrowserWindow, net } = require("electron");
const { attachContextMenu } = require("./edit-menu");
const proxy = require("./proxy-core");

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
  "instagram.com",
  "fb.com",
  "google.com",
  "whatsapp.com",
  "oculus.com",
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

function blockDisallowedNavigation(event, url) {
  if (!url || isAllowedHttpsUrl(url) || url.startsWith("about:")) return;
  if (typeof event?.preventDefault === "function") event.preventDefault();
}

async function applyProxyToSession(sess) {
  const rules = proxy.getElectronProxyRules();
  if (!rules) throw new Error("Koneksi tampak ON tapi SOCKS belum siap — Putuskan lalu Hubungkan lagi.");
  await sess.setProxy({ mode: "fixed_servers", proxyRules: rules, proxyBypassRules: "<-loopback>" });
  if (typeof sess.closeAllConnections === "function") sess.closeAllConnections();
}

async function prepareMuseNetwork(sess) {
  if (proxy.isConnected()) {
    await applyProxyToSession(sess);
    return;
  }
  await sess.setProxy({ mode: "direct" });
}

function hardenMuseSession(ses) {
  if (hardenedSessions.has(ses)) return;
  hardenedSessions.add(ses);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    const block = ["geolocation", "media", "notifications", "midi", "pointerLock"];
    callback(!block.includes(permission));
  });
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
  if (!proxy.isConnected()) return { ok: true, museIp: "—" };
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
        const timeout = setTimeout(() => { cleanup(); reject(new Error("Timeout memuat Muse.")); }, 120000);
        const onFail = (_e, code, desc, _u, isMain) => { if (isMain) { cleanup(); reject(new Error(`${desc || "Gagal"} (${code})`)); } };
        const onFinish = () => { if (!wc.isLoadingMainFrame()) { cleanup(); resolve(); } };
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

function wireMuseNavigation(win) {
  const sessionPartition = win.webContents.session.partition;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && url !== "about:blank" && !isAllowedHttpsUrl(url)) {
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 480,
        height: 820,
        backgroundColor: "#0B1120",
        autoHideMenuBar: true,
        webPreferences: {
          partition: sessionPartition,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          autoplayPolicy: "user-gesture-required",
        },
      },
    };
  });
  win.webContents.on("did-create-window", (childWin) => {
    attachContextMenu(childWin.webContents);
    void prepareMuseSession(childWin.webContents.session);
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

async function openMuseWindow({ account, portalUrl }) {
  const partition = partitionForAccount(account);
  const existing = openWindows.get(account.id);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    try {
      await prepareMuseSession(existing.webContents.session);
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
  if (openWindows.size >= maxWin) {
    return { ok: false, message: `Maksimal ${maxWin} jendela Muse bersamaan. Tutup jendela lain terlebih dahulu.` };
  }

  // Mobile-view locked window (480x820) — strictly locked to muse.ai / Meta without address bar
  const win = new BrowserWindow({
    width: 480,
    height: 820,
    show: true,
    backgroundColor: "#0B1120",
    title: `Arva Nexmus — ${account.label}`,
    autoHideMenuBar: true,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true,
      autoplayPolicy: "user-gesture-required",
    },
  });

  const ses = win.webContents.session;
  try {
    await prepareMuseSession(ses);
  } catch (e) {
    win.close();
    return { ok: false, message: String(e.message || e) };
  }

  const egress = await verifyMuseEgress(ses);
  if (!egress.ok) {
    win.close();
    return { ok: false, message: egress.message };
  }

  win.webContents.setUserAgent(CHROME_UA);
  attachContextMenu(win.webContents);
  wireMuseNavigation(win);

  win.on("closed", () => {
    openWindows.delete(account.id);
    clearIdleTimer(account.id);
    lastActivity.delete(account.id);
  });

  openWindows.set(account.id, win);
  wireIdleAutoClose(win, account.id);

  try {
    await loadMainUrl(win, portalUrl);
    return { ok: true, museEgress: egress, message: `Muse — ${account.label} dibuka.` };
  } catch (e) {
    if (!win.isDestroyed()) win.close();
    openWindows.delete(account.id);
    return { ok: false, message: `${account.label}: ${String(e.message || e)}` };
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
