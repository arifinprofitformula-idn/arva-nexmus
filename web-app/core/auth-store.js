const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const AUTH_FILE = path.join(APP_DIR, "auth.json");
const SESSION_COOKIE = "nexmus_sid";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/** @type {Map<string, { username: string, expiresAt: number }>} */
const sessions = new Map();

/** Simple in-memory rate limit for login attempts per IP */
const loginAttempts = new Map();

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, keyHex] = stored.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function loadAuthConfig() {
  ensureAppDir();
  if (fs.existsSync(AUTH_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, "utf8"));
      if (parsed && parsed.username && parsed.passwordHash) {
        return parsed;
      }
    } catch {
      /* regenerate below */
    }
  }
  const username = (process.env.NEXMUS_USER || "admin").trim();
  const initialPassword = process.env.NEXMUS_PASS || "arvanexmus2026";
  const cfg = {
    username,
    passwordHash: hashPassword(initialPassword),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(AUTH_FILE, JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

function updatePassword(currentPassword, newPassword) {
  const cfg = loadAuthConfig();
  if (!verifyPassword(currentPassword, cfg.passwordHash)) {
    return { ok: false, message: "Password saat ini tidak sesuai." };
  }
  if (!newPassword || String(newPassword).length < 6) {
    return { ok: false, message: "Password baru minimal 6 karakter." };
  }
  cfg.passwordHash = hashPassword(newPassword);
  cfg.updatedAt = new Date().toISOString();
  fs.writeFileSync(AUTH_FILE, JSON.stringify(cfg, null, 2), "utf8");
  return { ok: true, message: "Password login berhasil diperbarui." };
}

function parseCookies(req) {
  const header = req.headers?.cookie || "";
  const map = {};
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  });
  return map;
}

function createSession(username) {
  const sid = crypto.randomBytes(32).toString("hex");
  sessions.set(sid, {
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return sid;
}

function getSession(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE];
  if (!sid) return null;
  const sess = sessions.get(sid);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(sid);
    return null;
  }
  return { sid, ...sess };
}

function destroySession(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE];
  if (sid) sessions.delete(sid);
}

function setSessionCookie(req, res, sid) {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(sid)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (rec.count >= 15) return false;
  rec.count += 1;
  return true;
}

function authenticate(username, password) {
  const cfg = loadAuthConfig();
  const userMatch = String(username || "").trim() === cfg.username;
  const passMatch = verifyPassword(password || "", cfg.passwordHash);
  if (userMatch && passMatch) {
    return { ok: true, username: cfg.username };
  }
  return { ok: false, message: "Username atau password tidak sesuai." };
}

module.exports = {
  loadAuthConfig,
  authenticate,
  updatePassword,
  createSession,
  getSession,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  checkRateLimit,
};
