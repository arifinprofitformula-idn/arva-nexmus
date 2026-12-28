/**
 * chrome-launcher.js — "Buka di Chrome": satu ID akun = satu profil Chrome khusus yang persisten.
 * - Proses Chrome TERPISAH dengan --user-data-dir milik aplikasi (Chrome pribadi tidak pernah dipakai).
 * - Login dilakukan resmi oleh pengguna di profil itu. TIDAK ada cookie/token/kredensial yang disalin.
 * - Proxy dikunci ke tunnel VPS akun lewat flag peluncuran; tidak ada fallback ke koneksi lain.
 * - Kontrol lewat CDP PIPE (tanpa port debugging). Yang dipantau hanya status jendela & jumlah tab.
 * - Kunci akun mengikuti proses nyata: selama Chrome memegang profil, akun dianggap aktif
 *   (juga setelah aplikasi restart atau crash).
 */
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const cdpLib = require("./chrome-cdp");
const proxy = require("./proxy-core");

const CONFIG_FILE = path.join(proxy.APP_DIR, "chrome-launcher.json");
const PROFILES_ROOT = path.join(proxy.APP_DIR, "chrome-profiles");
const DEFAULT_CONFIG = {
  chromePath: "",
  startUrl: "https://muse.ai/",
  museExtensionUrl: "https://chromewebstore.google.com/search/muse",
};
const HEALTH_MS = 10000;
const ORPHAN_WATCH_MS = 5000;

const sessions = new Map(); // accountId -> sesi yang diluncurkan proses aplikasi ini
const launching = new Map(); // accountId -> Promise peluncuran yang sedang berjalan
const changeListeners = new Set();
const alertListeners = new Set();
let changeTimer = null;
let orphanTimer = null;
let lastOrphanKey = "";
let epoch = 0; // naik setiap closeAll, membatalkan peluncuran yang masih berjalan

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
  proxy.ensureAppDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf8");
  return getConfig();
}

function onChange(fn) {
  if (typeof fn !== "function") return () => {};
  changeListeners.add(fn);
  watchOrphans();
  return () => changeListeners.delete(fn);
}
function onAlert(fn) {
  if (typeof fn === "function") alertListeners.add(fn);
  return () => alertListeners.delete(fn);
}
function emitChange() {
  if (changeTimer) return;
  changeTimer = setTimeout(() => {
    changeTimer = null;
    for (const fn of changeListeners) {
      try { fn(); } catch {}
    }
  }, 500);
}
function emitAlert(accountId, message, kind = "warn") {
  for (const fn of alertListeners) {
    try { fn({ accountId, message, kind }); } catch {}
  }
}

function isValidId(accountId) {
  return /^[A-Za-z0-9_-]+$/.test(String(accountId || ""));
}
function profileDir(accountId) {
  if (!isValidId(accountId)) throw new Error("ID akun tidak valid.");
  return path.join(PROFILES_ROOT, String(accountId));
}

/** Windows: Chrome memegang <profil>/lockfile secara eksklusif selama prosesnya hidup. */
function isProfileHeld(accountId) {
  if (!isValidId(accountId)) return false;
  let fd;
  try {
    fd = fs.openSync(path.join(profileDir(accountId), "lockfile"), "r+");
  } catch (e) {
    return e.code !== "ENOENT";
  }
  try { fs.closeSync(fd); } catch {}
  return false; // sisa lockfile dari proses yang sudah mati
}

function listOrphanIds() {
  let names = [];
  try { names = fs.readdirSync(PROFILES_ROOT); } catch {}
  return names.filter((id) => !sessions.has(id) && !launching.has(id) && isProfileHeld(id));
}

function watchOrphans() {
  if (orphanTimer) return;
  orphanTimer = setInterval(() => {
    const key = listOrphanIds().join(",");
    if (key !== lastOrphanKey) {
      lastOrphanKey = key;
      emitChange();
    }
  }, ORPHAN_WATCH_MS);
  orphanTimer.unref?.();
}

/** Cek apakah folder profil Chrome untuk akun ini sudah pernah dibuat & tersimpan. */
function hasSavedProfile(accountId) {
  if (!isValidId(accountId)) return false;
  try {
    return fs.existsSync(path.join(profileDir(accountId), "arva-profile.json"));
  } catch {
    return false;
  }
}

/** Akun terkunci untuk Chrome: sedang diluncurkan, berjalan, atau profilnya masih dipegang proses lain. */
function isActive(accountId) {
  return sessions.has(accountId) || launching.has(accountId) || isProfileHeld(accountId);
}

/** Status jendela saja. Status login tidak bisa diverifikasi secara resmi, jadi selalu "unverified". */
function getSnapshot() {
  const out = [];
  for (const [accountId, s] of sessions) {
    out.push({
      accountId,
      running: true,
      orphan: false,
      pid: s.child.pid || 0,
      startedAt: s.startedAt,
      chromeVersion: s.chromeVersion,
      proxyPort: s.port,
      egressIp: s.egressIp,
      connection: s.connection,
      auth: "unverified",
      tabCount: [...s.tabs.values()].filter((t) => t.page).length,
    });
  }
  for (const accountId of listOrphanIds()) {
    out.push({ accountId, running: true, orphan: true, connection: "unchecked", auth: "unverified", tabCount: null });
  }
  return out;
}

function prepareProfileDir(account) {
  const dir = profileDir(account.id);
  const marker = path.join(dir, "arva-profile.json");
  if (fs.existsSync(marker)) {
    try {
      const m = JSON.parse(fs.readFileSync(marker, "utf8"));
      if (m.accountId && m.accountId !== account.id) {
        return { ok: false, message: "Folder profil Chrome ini milik akun lain. Dibatalkan demi keamanan." };
      }
    } catch {
      /* marker rusak: folder tetap milik ID ini */
    }
    return { ok: true, dir };
  }
  fs.mkdirSync(path.join(dir, "Default"), { recursive: true });
  const prefsFile = path.join(dir, "Default", "Preferences");
  if (!fs.existsSync(prefsFile)) {
    const prefs = {
      profile: { name: `ARVA • ${account.label}`, password_manager_enabled: false },
      browser: { has_seen_welcome_page: true },
      session: { restore_on_startup: 1 },
      credentials_enable_service: false,
      intl: { accept_languages: "en-US,en" },
    };
    fs.writeFileSync(prefsFile, JSON.stringify(prefs), "utf8");
  }
  fs.writeFileSync(marker, JSON.stringify({ accountId: account.id, createdAt: new Date().toISOString() }), "utf8");
  return { ok: true, dir };
}

const PROFILE_IN_USE = {
  ok: false,
  code: "PROFILE_IN_USE",
  message: "Profil Chrome akun ini masih dipakai proses Chrome dari sesi sebelumnya. Tutup jendelanya, atau gunakan Paksa Tutup.",
};

/**
 * Buka (atau fokuskan) Chrome sebuah akun. `prepare` menjalankan pemeriksaan milik pemanggil
 * dan mengembalikan { ok, proxyRules }. Kunci akun aktif selama proses ini berjalan.
 * `options.initialUrl` (opsional, harus https://) membuka URL tertentu di tab Chrome akun ini.
 */
function open(account, prepare, options = {}) {
  const id = account?.id;
  if (!isValidId(id)) return Promise.resolve({ ok: false, message: "ID akun tidak valid." });
  const initialUrl = typeof options?.initialUrl === "string" && /^https:\/\//i.test(options.initialUrl.trim())
    ? options.initialUrl.trim()
    : "";
  if (launching.has(id)) return launching.get(id);
  if (sessions.has(id)) {
    return (async () => {
      if (initialUrl) {
        const tabRes = await newTab(id, initialUrl);
        if (!tabRes?.ok) return tabRes;
      }
      const r = await focus(id);
      if (!r?.ok) return r;
      return {
        ok: true,
        reused: true,
        message: initialUrl
          ? "Tautan dibuka di tab baru Chrome akun ini."
          : "Chrome akun ini sudah terbuka — difokuskan.",
      };
    })();
  }
  if (isProfileHeld(id)) return Promise.resolve({ ...PROFILE_IN_USE });
  const startEpoch = epoch;
  const job = (async () => {
    const pre = await prepare();
    if (!pre?.ok) return pre;
    return launch(account, pre.proxyRules, () => epoch !== startEpoch, initialUrl);
  })()
    .catch((e) => ({ ok: false, message: `Gagal membuka Chrome: ${e.message || e}` }))
    .finally(() => {
      launching.delete(id);
      emitChange();
    });
  launching.set(id, job);
  return job;
}

async function launch(account, proxyRules, isCancelled, initialUrl = "") {
  const cancelled = { ok: false, message: "Peluncuran dibatalkan karena koneksi berubah atau Chrome diminta ditutup." };
  const port = Number((String(proxyRules || "").match(/127\.0\.0\.1:(\d+)/) || [])[1]);
  if (!port) return { ok: false, message: "Tunnel VPS belum siap." };

  const egressIp = await cdpLib.probeEgressViaLocalSocks(port);
  if (egressIp === "—") return { ok: false, message: "Tunnel VPS tidak merespons. Periksa koneksi VPS." };
  const pcIp = await proxy.getPublicIpDirect();
  if (pcIp !== "—" && pcIp === egressIp) {
    return { ok: false, message: `BOCOR: IP tunnel (${egressIp}) sama dengan IP PC. Chrome tidak dibuka.` };
  }
  if (isCancelled()) return cancelled;

  const cfg = loadConfig();
  const chrome = cdpLib.findChrome(cfg.chromePath);
  if (!chrome) return { ok: false, message: "Google Chrome tidak ditemukan. Pilih chrome.exe di Panel Chrome." };

  const prep = prepareProfileDir(account);
  if (!prep.ok) return prep;
  if (isProfileHeld(account.id)) return { ...PROFILE_IN_USE };

  const args = [
    `--user-data-dir=${prep.dir}`,
    `--proxy-server=socks5://127.0.0.1:${port}`,
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost",
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--disable-quic",
    "--accept-lang=en-US,en",
    `--window-name=ARVA • ${account.label} #${String(account.id).slice(-4)}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-pipe",
    "about:blank",
  ];
  let child;
  try {
    child = spawn(chrome, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: false });
  } catch (e) {
    return { ok: false, message: `Gagal menjalankan Chrome: ${e.message}` };
  }
  let spawnError = "";
  child.on("error", (e) => { spawnError = e.message; });
  if (!child.pid || !child.stdio[3] || !child.stdio[4]) {
    await new Promise((r) => setImmediate(r));
    return { ok: false, message: `Gagal menjalankan Chrome: ${spawnError || "proses tidak dimulai"}` };
  }

  const cdp = new cdpLib.CdpPipe(child.stdio[3], child.stdio[4]);
  const s = {
    child,
    cdp,
    port,
    egressIp,
    connection: pcIp === "—" ? "unchecked" : "verified",
    label: account.label,
    startedAt: new Date().toISOString(),
    chromeVersion: "",
    tabs: new Map(),
    timer: null,
    closing: null,
  };
  sessions.set(account.id, s);
  child.on("exit", () => {
    clearInterval(s.timer);
    if (sessions.get(account.id) === s) sessions.delete(account.id);
    emitChange();
  });

  try {
    const v = await cdp.send("Browser.getVersion");
    s.chromeVersion = v.product || "";
    wireCdpEvents(s);
    await cdp.send("Target.setDiscoverTargets", { discover: true });
    if (initialUrl) {
      await cdp.send("Target.createTarget", { url: initialUrl });
    } else if (![...s.tabs.values()].some((t) => t.muse)) {
      await cdp.send("Target.createTarget", { url: cfg.startUrl });
    }
    for (const [targetId, t] of s.tabs) {
      if (t.blank) cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    }
  } catch (e) {
    await killAndWait(s);
    return { ok: false, message: `Gagal menyiapkan Chrome: ${spawnError || e.message}` };
  }
  if (isCancelled()) {
    await killAndWait(s);
    return cancelled;
  }

  s.timer = setInterval(() => void healthCheck(account.id), HEALTH_MS);
  s.timer.unref?.();
  emitChange();
  return {
    ok: true,
    message: `Muse — ${account.label} dibuka di Chrome. Login resmi di jendela itu bila diminta.`,
  };
}

/** Hanya menyimpan jenis tab, bukan URL atau judul. Target extension tidak pernah disentuh. */
function wireCdpEvents(s) {
  const consider = ({ targetInfo: info } = {}) => {
    if (!info || info.type !== "page") return;
    const url = String(info.url || "");
    if (/^(chrome-extension|devtools):/i.test(url)) {
      s.tabs.delete(info.targetId);
    } else {
      s.tabs.set(info.targetId, {
        page: true,
        blank: url === "about:blank",
        muse: /^https:\/\/([a-z0-9-]+\.)*muse\.ai([/:?#]|$)/i.test(url),
      });
    }
    emitChange();
  };
  s.cdp.on("Target.targetCreated", consider);
  s.cdp.on("Target.targetInfoChanged", consider);
  s.cdp.on("Target.targetDestroyed", ({ targetId }) => {
    s.tabs.delete(targetId);
    emitChange();
  });
  s.cdp.on("disconnected", () => {
    // Beri waktu Chrome keluar sendiri sebelum dipaksa.
    setTimeout(() => { if (s.child.exitCode === null) s.child.kill(); }, 3000).unref?.();
  });
}

function waitExit(child, ms) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve(true);
    const t = setTimeout(() => resolve(false), ms);
    child.once("exit", () => { clearTimeout(t); resolve(true); });
  });
}

async function killAndWait(s) {
  try { s.child.kill(); } catch {}
  await waitExit(s.child, 4000);
}

async function healthCheck(accountId) {
  const s = sessions.get(accountId);
  if (!s || s.closing) return;
  if (await cdpLib.isPortAlive(s.port)) return;
  if (sessions.get(accountId) !== s || s.closing) return;
  s.connection = "disconnected";
  emitAlert(accountId, `Tunnel VPS akun "${s.label}" terputus — Chrome akun ini ditutup. Hubungkan lagi lalu buka ulang.`);
  await close(accountId, { reason: "tunnel" });
}

async function focus(accountId) {
  const s = sessions.get(accountId);
  if (!s) return isProfileHeld(accountId) ? { ...PROFILE_IN_USE } : { ok: false, message: "Chrome akun ini tidak berjalan." };
  try {
    let targetId = [...s.tabs.keys()].pop();
    if (!targetId) ({ targetId } = await s.cdp.send("Target.createTarget", { url: loadConfig().startUrl }));
    const { windowId, bounds } = await s.cdp.send("Browser.getWindowForTarget", { targetId });
    if (bounds?.windowState === "minimized") {
      await s.cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    }
    await s.cdp.send("Target.activateTarget", { targetId });
    return { ok: true, message: "Chrome difokuskan." };
  } catch (e) {
    return { ok: false, message: `Gagal memfokuskan Chrome: ${e.message}` };
  }
}

function close(accountId, { reason = "" } = {}) {
  const s = sessions.get(accountId);
  if (!s) {
    return Promise.resolve(
      isProfileHeld(accountId) ? { ...PROFILE_IN_USE } : { ok: true, message: "Chrome sudah tertutup." }
    );
  }
  if (!s.closing) {
    s.closing = (async () => {
      s.cdp.send("Browser.close").catch(() => {});
      if (!(await waitExit(s.child, 6000))) await killAndWait(s);
      return { ok: true, message: "Chrome ditutup.", reason };
    })();
  }
  return s.closing;
}

/** Menutup hanya Chrome yang diluncurkan aplikasi ini. Proses Chrome lain tidak disentuh. */
async function closeAll({ reason = "" } = {}) {
  epoch++;
  const ids = [...sessions.keys()];
  if (ids.length && reason === "vps-change") {
    emitAlert("", `Koneksi VPS diputus atau berubah — ${ids.length} Chrome akun ditutup.`);
  }
  await Promise.all(ids.map((id) => close(id, { reason }).catch(() => {})));
  return { ok: true, message: "Chrome akun ditutup." };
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

async function deleteProfile(accountId) {
  if (!isValidId(accountId)) return { ok: false, message: "ID akun tidak valid." };
  if (isActive(accountId)) return { ok: false, message: "Tutup Chrome akun ini dulu." };
  const dir = profileDir(accountId);
  if (!fs.existsSync(dir)) return { ok: true };
  try {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
    return { ok: true, message: "Profil Chrome dihapus." };
  } catch {
    return { ok: false, message: "Gagal menghapus folder profil Chrome (masih dipakai)." };
  }
}

/** Hanya chrome.exe yang --user-data-dir-nya persis folder profil akun ini. */
async function forceKillOrphan(accountId) {
  if (!isValidId(accountId)) return { ok: false, message: "ID akun tidak valid." };
  if (sessions.has(accountId) || launching.has(accountId)) {
    return { ok: false, message: "Chrome akun ini sedang dikelola aplikasi. Gunakan Tutup Chrome." };
  }
  const ps =
    `$p = '--user-data-dir="?' + [regex]::Escape($env:ARVA_PROFILE_DIR) + '"?(\\s|$)'; ` +
    `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ` +
    `Where-Object { $_.CommandLine -match $p } | ` +
    `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  await new Promise((resolve) => {
    execFile(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      { windowsHide: true, timeout: 30000, env: { ...process.env, ARVA_PROFILE_DIR: profileDir(accountId) } },
      () => resolve()
    );
  });
  for (let i = 0; i < 10 && isProfileHeld(accountId); i++) await new Promise((r) => setTimeout(r, 300));
  emitChange();
  return isProfileHeld(accountId)
    ? { ok: false, message: "Proses Chrome belum berhasil dihentikan. Tutup jendelanya secara manual." }
    : { ok: true, message: "Proses Chrome yang menahan profil ini sudah dihentikan." };
}

/** Jalankan skrip di tab https yang host-nya cocok (mis. halaman Akun Meta). */
async function evalInTab(accountId, hostPattern, expression) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  let sessionId = "";
  try {
    const { targetInfos = [] } = await s.cdp.send("Target.getTargets");
    const target = targetInfos.filter((t) => {
      if (t.type !== "page") return false;
      try {
        const u = new URL(t.url);
        return u.protocol === "https:" && hostPattern.test(u.hostname);
      } catch {
        return false;
      }
    }).pop();
    if (!target) return { ok: false, message: "Halaman Akun Meta belum terbuka di Chrome akun ini." };
    const attached = await s.cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    sessionId = attached?.sessionId || "";
    if (!sessionId) return { ok: false, message: "Gagal menyambung ke tab Meta." };
    const out = await s.cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (out?.exceptionDetails) return { ok: false, message: "Gagal membaca halaman Meta." };
    return { ok: true, value: out?.result?.value ?? null };
  } catch (e) {
    return { ok: false, message: `Gagal memeriksa tab Chrome: ${e.message}` };
  } finally {
    if (sessionId) s.cdp.send("Target.detachFromTarget", { sessionId }).catch(() => {});
  }
}

async function evalInMuseTab(accountId, expression) {
  const s = sessions.get(accountId);
  if (!s) return { ok: false, message: "Chrome akun ini tidak berjalan." };
  const targetEntry = [...s.tabs.entries()].find(([, t]) => t.muse) || [...s.tabs.entries()].find(([, t]) => t.page && !t.blank);
  if (!targetEntry) return { ok: false, message: "Tab Muse tidak ditemukan di Chrome akun ini." };
  const [targetId] = targetEntry;
  let sessionId = "";
  try {
    const attached = await s.cdp.send("Target.attachToTarget", { targetId, flatten: true });
    sessionId = attached?.sessionId || "";
    if (!sessionId) return { ok: false, message: "Gagal menyambung ke tab Muse." };
    const evaluated = await s.cdp.send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      sessionId
    );
    if (evaluated?.exceptionDetails) {
      return { ok: false, message: evaluated.exceptionDetails.text || "Gagal membaca halaman Muse." };
    }
    return { ok: true, value: evaluated?.result?.value ?? null };
  } catch (e) {
    return { ok: false, message: `Gagal memeriksa tab Chrome: ${e.message}` };
  } finally {
    if (sessionId) {
      s.cdp.send("Target.detachFromTarget", { sessionId }).catch(() => {});
    }
  }
}

/** Susun semua jendela Chrome aktif menjadi grid rapi di layar kerja tanpa tumpang tindih. */
async function arrangeWindows(workArea = { x: 0, y: 0, width: 1280, height: 800 }) {
  const entries = [...sessions.entries()].filter(([, s]) => s && !s.closing);
  if (!entries.length) {
    return { ok: false, message: "Tidak ada jendela Chrome aktif yang bisa dirapikan." };
  }
  const n = entries.length;
  const cols = n === 1 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const baseX = Math.round(Number(workArea.x) || 0);
  const baseY = Math.round(Number(workArea.y) || 0);
  const totalW = Math.max(640, Math.round(Number(workArea.width) || 1280));
  const totalH = Math.max(480, Math.round(Number(workArea.height) || 800));
  const cellW = Math.floor(totalW / cols);
  const cellH = Math.floor(totalH / rows);

  let arranged = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const [, s] = entries[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = baseX + col * cellW;
    const top = baseY + row * cellH;
    const width = col === cols - 1 ? totalW - col * cellW : cellW;
    const height = row === rows - 1 ? totalH - row * cellH : cellH;
    try {
      const targetId = [...s.tabs.keys()].pop();
      if (!targetId) continue;
      const { windowId, bounds } = await s.cdp.send("Browser.getWindowForTarget", { targetId });
      if (bounds?.windowState && bounds.windowState !== "normal") {
        await s.cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
      }
      await s.cdp.send("Browser.setWindowBounds", {
        windowId,
        bounds: { left, top, width, height, windowState: "normal" },
      });
      await s.cdp.send("Target.activateTarget", { targetId });
      arranged += 1;
    } catch {
      /* abaikan satu jendela yang gagal */
    }
  }
  return {
    ok: arranged > 0,
    arranged,
    message: arranged > 0 ? `${arranged} jendela Chrome dirapikan dalam grid ${cols}×${rows}.` : "Gagal mengatur posisi jendela Chrome.",
  };
}

module.exports = {
  open,
  focus,
  close,
  closeAll,
  arrangeWindows,
  newTab,
  evalInTab,
  evalInMuseTab,
  deleteProfile,
  forceKillOrphan,
  healthCheck,
  hasSavedProfile,
  isActive,
  isProfileHeld,
  profileDir,
  getSnapshot,
  getConfig,
  setConfig,
  onChange,
  onAlert,
};
