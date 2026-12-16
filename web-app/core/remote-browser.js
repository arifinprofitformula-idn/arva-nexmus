const fs = require("fs");
const path = require("path");
const net = require("net");
const { spawn, execSync } = require("child_process");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const MAX_GLOBAL_SESSIONS = Math.max(1, Math.min(6, Number(process.env.MAX_BROWSER_SESSIONS) || 2));
const IDLE_TIMEOUT_MS = Math.max(2, Number(process.env.BROWSER_IDLE_MINUTES) || 15) * 60 * 1000;
const BASE_DISPLAY = 50;
const BASE_VNC_PORT = 5950;

const CACHE_SUBDIRS = [
  "Default/Cache",
  "Default/Code Cache",
  "Default/GPUCache",
  "Default/Service Worker/CacheStorage",
  "Default/Service Worker/ScriptCache",
  "ShaderCache",
  "GrShaderCache",
  "GraphiteDawnCache",
  "Crashpad",
];

/**
 * Active sessions keyed by `${userId}:${accountId}`
 * @type {Map<string, {
 *   key: string,
 *   userId: string,
 *   accountId: string,
 *   accountLabel: string,
 *   slot: number,
 *   display: number,
 *   vncPort: number,
 *   url: string,
 *   proxyRules: string,
 *   startedAt: string,
 *   lastActiveAt: number,
 *   procs: import("child_process").ChildProcess[],
 *   idleTimer: NodeJS.Timeout | null
 * }>}
 */
const activeSessions = new Map();
const usedSlots = new Set();

function safeId(val) {
  return String(val || "").replace(/[^a-zA-Z0-9_-]/g, "");
}

function profileDirFor(userId, accountId) {
  ensureAppDir();
  const dir = path.join(APP_DIR, "users", safeId(userId), "browser-profiles", safeId(accountId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function findBinary(candidates) {
  for (const bin of candidates) {
    try {
      const out = execSync(`which ${bin} 2>/dev/null`, { encoding: "utf8" }).trim();
      if (out) return out;
    } catch {
      /* not found */
    }
  }
  return null;
}

function checkEnvironment() {
  if (process.platform !== "linux") {
    return {
      supported: false,
      platform: process.platform,
      reason:
        "Cloud Remote Browser (Xvfb + Chromium + x11vnc) berjalan di VPS Linux/Ubuntu. Di Windows lokal, jalankan di VPS untuk memakai fitur ini.",
    };
  }
  const chromium = findBinary(["google-chrome", "google-chrome-stable", "chromium-browser", "chromium"]);
  const xvfb = findBinary(["Xvfb"]);
  const x11vnc = findBinary(["x11vnc"]);
  const missing = [];
  if (!chromium) missing.push("chromium / google-chrome");
  if (!xvfb) missing.push("xvfb");
  if (!x11vnc) missing.push("x11vnc");

  if (missing.length) {
    return {
      supported: false,
      platform: "linux",
      missing,
      reason: `Komponen VPS belum terpasang: ${missing.join(", ")}. Jalankan script setup-remote-browser.sh di VPS.`,
    };
  }
  return { supported: true, platform: "linux", chromium, xvfb, x11vnc };
}

function allocateSlot() {
  for (let i = 0; i < MAX_GLOBAL_SESSIONS; i++) {
    if (!usedSlots.has(i)) {
      usedSlots.add(i);
      return i;
    }
  }
  return -1;
}

function waitForPort(port, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const sock = net.createConnection({ host: "127.0.0.1", port });
      sock.once("connect", () => {
        sock.destroy();
        resolve();
      });
      sock.once("error", () => {
        sock.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Layanan VNC lokal (port ${port}) tidak merespons tepat waktu.`));
        } else {
          setTimeout(attempt, 250);
        }
      });
    };
    attempt();
  });
}

function touchSession(userId, accountId) {
  const key = `${safeId(userId)}:${safeId(accountId)}`;
  const sess = activeSessions.get(key);
  if (!sess) return null;
  sess.lastActiveAt = Date.now();
  if (sess.idleTimer) clearTimeout(sess.idleTimer);
  sess.idleTimer = setTimeout(() => {
    closeSession(userId, accountId);
  }, IDLE_TIMEOUT_MS);
  return sess;
}

function getSession(userId, accountId) {
  const key = `${safeId(userId)}:${safeId(accountId)}`;
  return activeSessions.get(key) || null;
}

function listOpenAccountIds(userId) {
  const uid = safeId(userId);
  const ids = [];
  for (const sess of activeSessions.values()) {
    if (sess.userId === uid) ids.push(sess.accountId);
  }
  return ids;
}

function getRuntimeStats(userId) {
  const env = checkEnvironment();
  return {
    supported: env.supported,
    reason: env.reason || "",
    openAccountIds: listOpenAccountIds(userId),
    activeCount: activeSessions.size,
    maxSessions: MAX_GLOBAL_SESSIONS,
    idleMinutes: Math.round(IDLE_TIMEOUT_MS / 60000),
  };
}

function closeSession(userId, accountId) {
  const key = `${safeId(userId)}:${safeId(accountId)}`;
  const sess = activeSessions.get(key);
  if (!sess) return false;

  activeSessions.delete(key);
  if (sess.idleTimer) clearTimeout(sess.idleTimer);
  usedSlots.delete(sess.slot);

  for (const proc of sess.procs) {
    try {
      if (proc && !proc.killed) proc.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => {
    for (const proc of sess.procs) {
      try {
        if (proc && !proc.killed) proc.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }
  }, 1500);
  return true;
}

function closeAllForUser(userId) {
  const uid = safeId(userId);
  let count = 0;
  for (const sess of [...activeSessions.values()]) {
    if (sess.userId === uid) {
      closeSession(uid, sess.accountId);
      count++;
    }
  }
  return count;
}

function closeAllSessions() {
  for (const sess of [...activeSessions.values()]) {
    closeSession(sess.userId, sess.accountId);
  }
}

const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Launch an isolated Chromium instance inside Xvfb + x11vnc for a specific user & account.
 */
async function openSession({ userId, accountId, accountLabel, url, socksPort = null, viewport = "mobile" }) {
  const isDesktop = viewport === "desktop";
  const width = isDesktop ? 1280 : 412;
  const height = isDesktop ? 800 : 860;
  const userAgent = isDesktop ? DESKTOP_UA : MOBILE_UA;
  const uid = safeId(userId);
  const aid = safeId(accountId);
  const key = `${uid}:${aid}`;

  const existing = activeSessions.get(key);
  if (existing) {
    if (existing.viewport === (isDesktop ? "desktop" : "mobile")) {
      touchSession(uid, aid);
      return { ok: true, reused: true, session: serializeSession(existing) };
    }
    // Viewport changed (mobile <-> desktop): restart session with new screen size
    closeSession(uid, aid);
    await new Promise((r) => setTimeout(r, 350));
  }

  const envCheck = checkEnvironment();
  if (!envCheck.supported) {
    return { ok: false, message: envCheck.reason };
  }

  const slot = allocateSlot();
  if (slot === -1) {
    return {
      ok: false,
      message: `Batas maksimal ${MAX_GLOBAL_SESSIONS} sesi browser aktif bersamaan tercapai. Tutup sesi browser lain terlebih dahulu.`,
    };
  }

  const display = BASE_DISPLAY + slot;
  const vncPort = BASE_VNC_PORT + slot;
  const profileDir = profileDirFor(uid, aid);
  const targetUrl = String(url || "https://muse.ai/").trim();
  const displayStr = `:${display}`;
  const procs = [];

  try {
    // 1. Start Xvfb virtual screen
    const xvfb = spawn(
      envCheck.xvfb,
      [displayStr, "-screen", "0", `${width}x${height}x24`, "-ac", "-nolisten", "tcp"],
      { stdio: "ignore" }
    );
    procs.push(xvfb);

    // Wait briefly for X display socket
    await new Promise((r) => setTimeout(r, 450));

    // 2. Optional lightweight window manager (openbox) so Chromium fills viewport cleanly
    const openboxBin = findBinary(["openbox"]);
    if (openboxBin) {
      const wm = spawn(openboxBin, [], {
        env: { ...process.env, DISPLAY: displayStr },
        stdio: "ignore",
      });
      procs.push(wm);
    }

    // 3. Start x11vnc bound STRICTLY to 127.0.0.1 (never exposed publicly!)
    const vnc = spawn(
      envCheck.x11vnc,
      [
        "-display", displayStr,
        "-localhost",
        "-rfbport", String(vncPort),
        "-nopw",
        "-forever",
        "-shared",
        "-noxdamage",
        "-quiet",
      ],
      { stdio: "ignore" }
    );
    procs.push(vnc);

    // 4. Launch isolated Chromium with per-account user-data-dir & anti-leak flags (matching portable app)
    const chromeArgs = [
      `--user-data-dir=${profileDir}`,
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-ipv6",
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--lang=en-US",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-translate",
      "--disable-features=TranslateUI",
      "--start-maximized",
      `--window-size=${width},${height}`,
      "--window-position=0,0",
      `--user-agent=${userAgent}`,
    ];

    let proxyRules = "direct";
    if (socksPort) {
      proxyRules = `socks5://127.0.0.1:${socksPort}`;
      chromeArgs.push(
        `--proxy-server=${proxyRules}`,
        "--proxy-bypass-list=<-loopback>",
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"
      );
    }
    // Launch in clean app-window mode (like Electron BrowserWindow, without Chrome tabs/welcome bar)
    chromeArgs.push(`--app=${targetUrl}`);

    const chrome = spawn(envCheck.chromium, chromeArgs, {
      env: { ...process.env, DISPLAY: displayStr, LANG: "en_US.UTF-8" },
      stdio: "ignore",
    });
    procs.push(chrome);

    // Wait for local VNC port to accept connections
    await waitForPort(vncPort, 10000);

    const sess = {
      key,
      userId: uid,
      accountId: aid,
      accountLabel: accountLabel || "Akun",
      slot,
      display,
      vncPort,
      url: targetUrl,
      proxyRules,
      viewport: isDesktop ? "desktop" : "mobile",
      startedAt: new Date().toISOString(),
      lastActiveAt: Date.now(),
      procs,
      idleTimer: null,
    };

    activeSessions.set(key, sess);
    touchSession(uid, aid);

    chrome.on("exit", () => {
      if (activeSessions.get(key) === sess) {
        closeSession(uid, aid);
      }
    });

    return { ok: true, reused: false, session: serializeSession(sess) };
  } catch (err) {
    usedSlots.delete(slot);
    for (const p of procs) {
      try {
        if (p && !p.killed) p.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }
    return { ok: false, message: `Gagal membuka browser terisolasi: ${err.message || err}` };
  }
}

function serializeSession(s) {
  return {
    accountId: s.accountId,
    accountLabel: s.accountLabel,
    url: s.url,
    proxyRules: s.proxyRules,
    viewport: s.viewport || "mobile",
    startedAt: s.startedAt,
    viewerUrl: `/browser/${encodeURIComponent(s.accountId)}`,
  };
}

/** Delete isolated cookie/storage/profile folder for one account (Reset Session). */
function resetAccountSession(userId, accountId) {
  closeSession(userId, accountId);
  const dir = path.join(APP_DIR, "users", safeId(userId), "browser-profiles", safeId(accountId));
  try {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return { ok: true, message: "Session & cookie akun berhasil direset bersih." };
  } catch (err) {
    return { ok: false, message: `Gagal mereset session: ${err.message || err}` };
  }
}

/** Prune Chromium caches across all profiles of a user while preserving Cookies/Login. */
function pruneUserCaches(userId) {
  const root = path.join(APP_DIR, "users", safeId(userId), "browser-profiles");
  if (!fs.existsSync(root)) return { ok: true, removedCount: 0, message: "Belum ada cache browser untuk dibersihkan." };

  let removedCount = 0;
  try {
    for (const entry of fs.readdirSync(root)) {
      const profDir = path.join(root, entry);
      for (const rel of CACHE_SUBDIRS) {
        const target = path.join(profDir, rel);
        if (fs.existsSync(target)) {
          fs.rmSync(target, { recursive: true, force: true });
          removedCount++;
        }
      }
    }
    return {
      ok: true,
      removedCount,
      message:
        removedCount > 0
          ? `Cache browser dibersihkan (${removedCount} folder). Login & cookie akun tetap aman.`
          : "Cache sudah bersih. Login & cookie akun tetap aman.",
    };
  } catch (err) {
    return { ok: false, message: `Gagal membersihkan cache: ${err.message || err}` };
  }
}

module.exports = {
  checkEnvironment,
  getRuntimeStats,
  listOpenAccountIds,
  getSession,
  touchSession,
  openSession,
  closeSession,
  closeAllForUser,
  closeAllSessions,
  resetAccountSession,
  pruneUserCaches,
};
