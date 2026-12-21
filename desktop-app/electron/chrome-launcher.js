/**
 * chrome-launcher.js — "Buka di Chrome": satu akun Muse = satu profil Chrome terkunci.
 * - Chrome dijalankan sebagai proses TERPISAH dengan --user-data-dir milik aplikasi (tidak menyentuh Chrome pribadi).
 * - Proxy dikunci ke tunnel VPS akun lewat flag peluncuran.
 * - Kontrol lewat CDP PIPE (tanpa port debugging terbuka).
 * - Tidak pernah attach ke chrome-extension:// (aman untuk extension resmi Muse).
 */
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const { session } = require("electron");
const cdpLib = require("./chrome-cdp");
const proxy = require("./proxy-core");

const CONFIG_FILE = path.join(proxy.APP_DIR, "chrome-launcher.json");
const PROFILES_ROOT = path.join(proxy.APP_DIR, "chrome-profiles");
const DEFAULT_CONFIG = {
  chromePath: "",
  startUrl: "https://muse.ai/",
  syncIntervalSec: 60,
  museExtensionUrl: "https://chromewebstore.google.com/search/muse",
};

const sessions = new Map();
const changeListeners = new Set();
const alertListeners = new Set();
let changeTimer = null;
let changeDirty = false;

function museWin() {
  return require("./muse-window");
}
function accStore() {
  return require("./accounts-store");
}

function loadConfig() {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}
function getConfig() {
  const cfg = loadConfig();
  return { ...cfg, detectedChromePath: cdpLib.findChrome(cfg.chromePath) };
}
function setConfig(patch = {}) {
  const cfg = loadConfig();
  if (typeof patch.chromePath === "string") cfg.chromePath = patch.chromePath.trim();
  if (typeof patch.startUrl === "string" && /^https:\/\//i.test(patch.startUrl)) cfg.startUrl = patch.startUrl;
  if (Number(patch.syncIntervalSec) >= 15) cfg.syncIntervalSec = Math.min(600, Number(patch.syncIntervalSec));
  proxy.ensureAppDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf8");
  return getConfig();
}

function onChange(fn) {
  if (typeof fn === "function") changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}
function onAlert(fn) {
  if (typeof fn === "function") alertListeners.add(fn);
  return () => alertListeners.delete(fn);
}
function emitChange() {
  changeDirty = true;
  if (changeTimer) return;
  changeTimer = setTimeout(() => {
    changeTimer = null;
    if (!changeDirty) return;
    changeDirty = false;
    for (const fn of changeListeners) {
      try { fn(); } catch {}
    }
  }, 1000);
}
function emitAlert(accountId, message, kind = "warn") {
  for (const fn of alertListeners) {
    try { fn({ accountId, message, kind }); } catch {}
  }
}

function profileDir(accountId) {
  return path.join(PROFILES_ROOT, String(accountId));
}

function isActive(accountId) {
  return sessions.has(accountId);
}
function listActiveIds() {
  return [...sessions.keys()];
}

function isMuseHost(url) {
  try {
    return /(^|\.)muse\.ai$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function pageTabs(s) {
  return [...s.tabs.values()].filter(
    (t) => t.type === "page" && !String(t.url || "").startsWith("chrome-extension://") && !String(t.url || "").startsWith("devtools://")
  );
}

function getSnapshot() {
  const out = [];
  for (const [accountId, s] of sessions) {
    out.push({
      accountId,
      label: s.label,
      running: true,
      pid: s.child?.pid || 0,
      startedAt: s.startedAt,
      chromeVersion: s.chromeVersion,
      proxyPort: s.port,
      egressIp: s.egressIp,
      ipGuard: { ...s.ipGuard },
      lastSyncAt: s.lastSyncAt,
      lastSyncError: s.lastSyncError,
      identityUnverified: s.identityUnverified,
      museStatus: s.museStatus,
      tabs: pageTabs(s).map((t) => ({ targetId: t.targetId, title: t.title, url: t.url })),
      extensionCount: s.extensionIds.size,
      profileDir: profileDir(accountId),
    });
  }
  return out;
}

function prepareProfileDir(account) {
  const dir = profileDir(account.id);
  const marker = path.join(dir, "arva-profile.json");
  let fresh = false;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(path.join(dir, "Default"), { recursive: true });
    const prefs = {
      profile: { name: `ARVA • ${account.label}`, password_manager_enabled: false, exit_type: "Normal", exited_cleanly: true },
      browser: { has_seen_welcome_page: true },
      session: { restore_on_startup: 1 },
      credentials_enable_service: false,
      intl: { accept_languages: "en-US,en" },
    };
    fs.writeFileSync(path.join(dir, "Default", "Preferences"), JSON.stringify(prefs), "utf8");
    fs.writeFileSync(marker, JSON.stringify({ accountId: account.id, label: account.label, createdAt: new Date().toISOString() }), "utf8");
    fresh = true;
  } else if (fs.existsSync(marker)) {
    try {
      const m = JSON.parse(fs.readFileSync(marker, "utf8"));
      if (m.accountId && m.accountId !== account.id) {
        return { ok: false, message: "Folder profil Chrome ini milik akun lain. Dibatalkan demi keamanan." };
      }
    } catch {
      /* ignore */
    }
  } else {
    fs.writeFileSync(marker, JSON.stringify({ accountId: account.id, label: account.label, createdAt: new Date().toISOString() }), "utf8");
  }
  const lock = path.join(dir, "lockfile");
  if (fs.existsSync(lock)) {
    try {
      fs.unlinkSync(lock);
    } catch {
      return {
        ok: false,
        code: "PROFILE_IN_USE",
        message: "Profil Chrome akun ini masih dipakai proses Chrome lain. Tutup jendela itu atau gunakan Paksa Tutup.",
      };
    }
  }
  return { ok: true, dir, fresh };
}

async function injectCookies(cdp, account) {
  const { ALLOWED_HOST_SUFFIXES } = museWin();
  const ses = session.fromPartition(account.partition || `persist:muse-${account.id}`);
  const all = await ses.cookies.get({});
  const cookies = all
    .filter((c) => cdpLib.hostMatches(c.domain, ALLOWED_HOST_SUFFIXES))
    .map(cdpLib.electronCookieToCdp)
    .filter(Boolean);
  if (!cookies.length) return 0;
  try {
    await cdp.send("Storage.setCookies", { cookies });
  } catch {
    for (const c of cookies) {
      try { await cdp.send("Storage.setCookies", { cookies: [c] }); } catch {}
    }
  }
  return cookies.length;
}

async function attachPage(accountId, s, targetId) {
  if (s.attachedTargets.has(targetId)) return;
  s.attachedTargets.add(targetId);
  try {
    const r = await s.cdp.send("Target.attachToTarget", { targetId, flatten: true });
    s.attached.set(r.sessionId, targetId);
    await s.cdp.send("Network.enable", {}, r.sessionId);
  } catch {
    s.attachedTargets.delete(targetId);
  }
}

function wireCdpEvents(accountId, s) {
  const cdp = s.cdp;
  const consider = (info) => {
    if (!info) return;
    const url = String(info.url || "");
    const m = url.match(/^chrome-extension:\/\/([a-z]{32})\//);
    if (m) s.extensionIds.add(m[1]);
    if (!["page", "service_worker", "background_page"].includes(info.type)) return;
    s.tabs.set(info.targetId, { targetId: info.targetId, type: info.type, title: info.title || "", url, openerId: info.openerId || "" });
    if (info.type === "page" && (url === "about:blank" || /^https?:/i.test(url))) {
      void attachPage(accountId, s, info.targetId);
    }
    if (info.type === "page" && isMuseHost(url)) scheduleDebouncedSync(accountId);
    emitChange();
  };
  cdp.on("Target.targetCreated", (p) => consider(p.targetInfo));
  cdp.on("Target.targetInfoChanged", (p) => consider(p.targetInfo));
  cdp.on("Target.targetDestroyed", (p) => {
    s.tabs.delete(p.targetId);
    s.attachedTargets.delete(p.targetId);
    emitChange();
  });
  cdp.on("Target.detachedFromTarget", (p) => {
    const tid = s.attached.get(p.sessionId);
    s.attached.delete(p.sessionId);
    if (tid) s.attachedTargets.delete(tid);
  });
  cdp.on("Network.responseReceived", (p) => {
    const resp = p.response;
    if (cdpLib.isLeakResponse(resp)) {
      s.ipGuard = { status: "leak", lastCheckAt: new Date().toISOString(), leakUrl: String(resp.url || "").slice(0, 200) };
      emitAlert(accountId, `BOCOR IP terdeteksi di Chrome akun "${s.label}" — Chrome ditutup otomatis.`, "leak");
      void close(accountId, { reason: "leak", sync: false });
    } else if (s.ipGuard.status !== "leak") {
      s.ipGuard = { status: "ok", lastCheckAt: new Date().toISOString(), leakUrl: "" };
    }
  });
  cdp.on("disconnected", () => {
    try { s.child.kill(); } catch {}
  });
}

const debounceTimers = new Map();
function scheduleDebouncedSync(accountId) {
  if (debounceTimers.has(accountId)) return;
  debounceTimers.set(
    accountId,
    setTimeout(() => {
      debounceTimers.delete(accountId);
      void syncNow(accountId);
    }, 8000)
  );
}

async function syncNow(accountId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  if (s.identityUnverified) {
    s.lastSyncError = "Menunggu konfirmasi identitas";
    return { ok: false, message: s.lastSyncError };
  }
  try {
    const { ALLOWED_HOST_SUFFIXES } = museWin();
    const res = await s.cdp.send("Storage.getCookies", {});
    const chromeCookies = (res.cookies || []).filter((c) => cdpLib.hostMatches(c.domain, ALLOWED_HOST_SUFFIXES));
    const core = ["muse.ai", "meta.ai", "meta.com", "facebook.com"];
    if (!chromeCookies.some((c) => cdpLib.hostMatches(c.domain, core))) {
      s.lastSyncError = "Tidak ada cookie Muse di Chrome (sinkron dilewati)";
      return { ok: false, message: s.lastSyncError };
    }
    const acc = accStore().listAccounts().find((a) => a.id === accountId);
    const ses = session.fromPartition(acc?.partition || `persist:muse-${accountId}`);
    const keep = new Set(chromeCookies.map(cdpLib.cookieKey));
    const existing = await ses.cookies.get({});
    for (const c of existing) {
      if (!cdpLib.hostMatches(c.domain, ALLOWED_HOST_SUFFIXES)) continue;
      if (keep.has(cdpLib.cookieKey(c))) continue;
      const url = "https://" + String(c.domain).replace(/^\./, "") + (c.path || "/");
      try { await ses.cookies.remove(url, c.name); } catch {}
    }
    for (const c of chromeCookies) {
      const ec = cdpLib.cdpCookieToElectron(c);
      if (!ec) continue;
      try { await ses.cookies.set(ec); } catch {}
    }
    try { await ses.cookies.flushStore(); } catch {}
    s.lastSyncAt = new Date().toISOString();
    s.lastSyncError = "";
    emitChange();
    return { ok: true, message: "Sesi Chrome disinkronkan ke aplikasi desktop." };
  } catch (e) {
    s.lastSyncError = String(e.message || e);
    return { ok: false, message: s.lastSyncError };
  }
}

async function probeStatus(accountId) {
  const s = sessions.get(accountId);
  if (!s) return;
  const { MUSE_DOM_PROBE_JS, emitAccountStatus } = museWin();
  const tab = pageTabs(s).filter((t) => isMuseHost(t.url)).pop();
  if (!tab) return;
  let sessionId = "";
  for (const [sid, tid] of s.attached) {
    if (tid === tab.targetId) sessionId = sid;
  }
  if (!sessionId) return;
  let pathname = "";
  try { pathname = new URL(tab.url).pathname.toLowerCase(); } catch {}
  let status = "";
  let reason = "";
  if (/\/(suspended|disabled|banned|blocked|checkpoint|restricted)\b/i.test(pathname)) {
    status = "blocked";
    reason = "Akun terdeteksi dibatasi atau diblokir di Muse (Chrome)";
  } else {
    try {
      const r = await s.cdp.send("Runtime.evaluate", { expression: MUSE_DOM_PROBE_JS, returnByValue: true }, sessionId);
      const res = r?.result?.value;
      if (!res) return;
      const isAuthPath = /\/(join|signup|sign-up|register|login|signin|sign-in|auth|oauth|verify|onboarding)\b/i.test(pathname);
      if (res.kind === "blocked") {
        status = "blocked";
        reason = "Akun terdeteksi dibatasi atau diblokir di Muse (Chrome)";
      } else if (res.hasComposer && !res.hasPasswordInput && !isAuthPath) {
        status = "ready";
        reason = "Terdeteksi live & siap dipakai di Muse (Chrome)";
      } else if (isAuthPath || res.hasPasswordInput || res.authBtns) {
        status = "registering";
        reason = "Belum login di Chrome / proses pendaftaran Muse";
      }
    } catch {
      return;
    }
  }
  if (!status) return;
  s.museStatus = status;
  if (status === "ready") s.wasReady = true;
  if (status === "registering" && s.wasReady && !s.identityUnverified) {
    s.identityUnverified = true;
    reason = "Sesi Chrome logout — login ulang dengan akun yang sama lalu konfirmasi di Panel Chrome";
    emitAlert(accountId, `Sesi Chrome "${s.label}" logout. Login ulang dengan akun yang SAMA lalu konfirmasi di Panel Chrome.`, "warn");
  }
  try { emitAccountStatus(accountId, { status, reason }); } catch {}
  emitChange();
}

async function healthCheck(accountId) {
  const s = sessions.get(accountId);
  if (!s) return;
  const alive = await cdpLib.isPortAlive(s.port);
  if (alive) return;
  let newPort = 0;
  try {
    const { rules } = await proxy.ensureProfileProxyRules(s.vpsProfileId || "");
    newPort = Number((String(rules).match(/127\.0\.0\.1:(\d+)/) || [])[1]) || 0;
  } catch {
    newPort = 0;
  }
  if (!newPort || newPort !== s.port) {
    emitAlert(accountId, `Tunnel VPS akun "${s.label}" terputus/berganti — Chrome ditutup; buka lagi dari aplikasi.`, "warn");
    void close(accountId, { reason: "tunnel", sync: true });
  }
}

async function launch(account, { proxyRules } = {}) {
  if (sessions.has(account.id)) {
    await focus(account.id);
    return { ok: true, reused: true, message: "Chrome akun ini sudah terbuka — difokuskan." };
  }
  const port = Number((String(proxyRules || "").match(/127\.0\.0\.1:(\d+)/) || [])[1]);
  if (!port) return { ok: false, message: "Tunnel VPS belum siap." };

  const egressIp = await cdpLib.probeEgressViaLocalSocks(port);
  if (egressIp === "—") return { ok: false, message: "Tunnel VPS tidak merespons. Periksa koneksi VPS." };
  const pcIp = await proxy.getPublicIpDirect();
  if (pcIp !== "—" && pcIp === egressIp) {
    return { ok: false, message: `BOCOR: IP tunnel (${egressIp}) sama dengan IP PC. Chrome tidak dibuka.` };
  }

  const cfg = loadConfig();
  const chrome = cdpLib.findChrome(cfg.chromePath);
  if (!chrome) return { ok: false, message: "Google Chrome tidak ditemukan. Pilih chrome.exe di Panel Chrome." };

  const prep = prepareProfileDir(account);
  if (!prep.ok) return prep;

  const args = [
    `--user-data-dir=${prep.dir}`,
    `--proxy-server=socks5://127.0.0.1:${port}`,
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost",
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--disable-quic",
    "--accept-lang=en-US,en",
    `--window-name=ARVA • ${account.label}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-pipe",
    "about:blank",
  ];
  let child;
  try {
    child = spawn(chrome, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: false, windowsHide: false });
  } catch (e) {
    return { ok: false, message: `Gagal menjalankan Chrome: ${e.message}` };
  }
  const cdp = new cdpLib.CdpPipe(child.stdio[3], child.stdio[4]);
  const s = {
    child,
    cdp,
    port,
    vpsProfileId: account.vpsProfileId || "",
    label: account.label,
    startedAt: new Date().toISOString(),
    chromeVersion: "",
    egressIp,
    ipGuard: { status: "ok", lastCheckAt: "", leakUrl: "" },
    lastSyncAt: "",
    lastSyncError: "",
    identityUnverified: false,
    wasReady: false,
    museStatus: "",
    tabs: new Map(),
    attached: new Map(),
    attachedTargets: new Set(),
    extensionIds: new Set(),
    timers: [],
    closing: false,
  };
  sessions.set(account.id, s);

  child.on("exit", () => {
    for (const t of s.timers) clearInterval(t);
    const dt = debounceTimers.get(account.id);
    if (dt) { clearTimeout(dt); debounceTimers.delete(account.id); }
    if (sessions.get(account.id) === s) sessions.delete(account.id);
    try {
      accStore().updateAccount(account.id, { sessionOwner: "chrome", chromeLastUsedAt: new Date().toISOString() });
    } catch {}
    emitChange();
  });

  try {
    const v = await cdp.send("Browser.getVersion");
    s.chromeVersion = v.product || "";
    if (prep.fresh || account.sessionOwner !== "chrome") {
      await injectCookies(cdp, account);
    }
    wireCdpEvents(account.id, s);
    await cdp.send("Target.setDiscoverTargets", { discover: true });
    const created = await cdp.send("Target.createTarget", { url: cfg.startUrl });
    // tutup tab about:blank awal
    for (const t of [...s.tabs.values()]) {
      if (t.type === "page" && t.url === "about:blank" && t.targetId !== created.targetId) {
        cdp.send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
      }
    }
  } catch (e) {
    try { child.kill(); } catch {}
    sessions.delete(account.id);
    return { ok: false, message: `Gagal menyiapkan Chrome: ${e.message}` };
  }

  s.timers.push(setInterval(() => void syncNow(account.id), Math.max(15, cfg.syncIntervalSec) * 1000));
  s.timers.push(setInterval(() => void probeStatus(account.id), 20000));
  s.timers.push(setInterval(() => void healthCheck(account.id), 15000));
  setTimeout(() => void probeStatus(account.id), 6000);

  try {
    accStore().updateAccount(account.id, {
      sessionOwner: "chrome",
      chromeLastUsedAt: new Date().toISOString(),
      ...(prep.fresh ? { chromeProfileCreatedAt: new Date().toISOString() } : {}),
    });
  } catch {}
  emitChange();
  return { ok: true, message: `Muse — ${account.label} dibuka di Chrome (profil terkunci).` };
}

async function focus(accountId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  const tab = pageTabs(s).pop();
  if (!tab) return { ok: false, message: "Tidak ada tab terbuka." };
  try {
    await s.cdp.send("Target.activateTarget", { targetId: tab.targetId });
    const w = await s.cdp.send("Browser.getWindowForTarget", { targetId: tab.targetId });
    await s.cdp.send("Browser.setWindowBounds", { windowId: w.windowId, bounds: { windowState: "normal" } });
  } catch {
    /* ignore */
  }
  for (const [sid, tid] of s.attached) {
    if (tid === tab.targetId) s.cdp.send("Page.bringToFront", {}, sid).catch(() => {});
  }
  return { ok: true, message: "Chrome difokuskan." };
}

async function close(accountId, { reason = "", sync = true } = {}) {
  const s = sessions.get(accountId);
  if (!s) return { ok: true, message: "Chrome sudah tertutup." };
  if (s.closing) return { ok: true };
  s.closing = true;
  if (sync) {
    await Promise.race([syncNow(accountId), new Promise((r) => setTimeout(r, 5000))]);
  }
  try { await Promise.race([s.cdp.send("Browser.close"), new Promise((r) => setTimeout(r, 3000))]); } catch {}
  await new Promise((resolve) => {
    if (s.child.exitCode !== null) return resolve();
    const t = setTimeout(() => {
      try { s.child.kill(); } catch {}
      resolve();
    }, 4000);
    s.child.once("exit", () => { clearTimeout(t); resolve(); });
  });
  return { ok: true, message: "Chrome ditutup.", reason };
}

async function closeAll({ reason = "" } = {}) {
  await Promise.all([...sessions.keys()].map((id) => close(id, { reason, sync: reason !== "leak" }).catch(() => {})));
  return { ok: true };
}

async function newTab(accountId, url) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  const target = url || loadConfig().startUrl;
  try {
    if (new URL(target).protocol !== "https:") return { ok: false, message: "Hanya URL https yang diizinkan." };
  } catch {
    return { ok: false, message: "URL tidak valid." };
  }
  try {
    await s.cdp.send("Target.createTarget", { url: target });
    return { ok: true, message: "Tab baru dibuka." };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}
async function activateTab(accountId, targetId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  try { await s.cdp.send("Target.activateTarget", { targetId }); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; }
}
async function closeTab(accountId, targetId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  try { await s.cdp.send("Target.closeTarget", { targetId }); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; }
}

async function confirmIdentity(accountId) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  s.identityUnverified = false;
  s.wasReady = false;
  const r = await syncNow(accountId);
  emitChange();
  return r.ok ? { ok: true, message: "Identitas dikonfirmasi dan sesi disinkronkan." } : r;
}

async function deleteProfile(accountId) {
  if (sessions.has(accountId)) return { ok: false, message: "Tutup Chrome akun ini dulu." };
  const dir = profileDir(accountId);
  if (!fs.existsSync(dir)) return { ok: true };
  for (let i = 0; i < 5; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return { ok: true, message: "Profil Chrome dihapus." };
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return { ok: false, message: "Gagal menghapus folder profil Chrome (masih dipakai)." };
}

function forceKillOrphan(accountId) {
  return new Promise((resolve) => {
    const dir = profileDir(accountId).replace(/'/g, "''");
    const ps =
      `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ` +
      `Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${dir}') } | ` +
      `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    execFile("powershell", ["-NoProfile", "-Command", ps], { windowsHide: true }, () => {
      resolve({ ok: true, message: "Proses Chrome yang menahan profil ini sudah dihentikan." });
    });
  });
}

module.exports = {
  launch,
  focus,
  close,
  closeAll,
  newTab,
  activateTab,
  closeTab,
  syncNow,
  confirmIdentity,
  deleteProfile,
  forceKillOrphan,
  isActive,
  listActiveIds,
  getSnapshot,
  getConfig,
  setConfig,
  onChange,
  onAlert,
};
