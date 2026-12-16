const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const USERS_FILE = path.join(APP_DIR, "users.json");
const LEGACY_AUTH_FILE = path.join(APP_DIR, "auth.json");
const SESSION_COOKIE = "nexmus_sid";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/** @type {Map<string, { userId: string, username: string, name: string, role: string, expiresAt: number }>} */
const sessions = new Map();

/** Simple in-memory rate limit for login/register attempts per IP */
const rateLimits = new Map();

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

function saveStore(store) {
  ensureAppDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(store, null, 2), "utf8");
}

function loadStore() {
  ensureAppDir();
  if (fs.existsSync(USERS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        if (typeof parsed.allowSelfRegister !== "boolean") {
          parsed.allowSelfRegister = true;
        }
        return parsed;
      }
    } catch {
      /* fallback to migration/default */
    }
  }

  // Migrate legacy single-user auth.json if present
  let adminUsername = (process.env.NEXMUS_USER || "admin").trim();
  let adminHash = hashPassword(process.env.NEXMUS_PASS || "arvanexmus2026");

  if (fs.existsSync(LEGACY_AUTH_FILE)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_AUTH_FILE, "utf8"));
      if (legacy?.username && legacy?.passwordHash) {
        adminUsername = String(legacy.username).trim();
        adminHash = legacy.passwordHash;
      }
    } catch {
      /* ignore */
    }
  }

  const adminUser = {
    id: uuidv4(),
    username: adminUsername,
    name: "Administrator",
    role: "admin",
    passwordHash: adminHash,
    createdAt: new Date().toISOString(),
  };

  const store = {
    allowSelfRegister: true,
    users: [adminUser],
  };
  saveStore(store);
  return store;
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    name: u.name || u.username,
    role: u.role || "user",
    createdAt: u.createdAt,
  };
}

function getPrimaryAdmin() {
  const store = loadStore();
  return store.users.find((u) => u.role === "admin") || store.users[0];
}

function getAuthSettings() {
  const store = loadStore();
  return { allowSelfRegister: Boolean(store.allowSelfRegister) };
}

function setAllowSelfRegister(allowed) {
  const store = loadStore();
  store.allowSelfRegister = Boolean(allowed);
  saveStore(store);
  return { ok: true, allowSelfRegister: store.allowSelfRegister };
}

function listUsers() {
  return loadStore().users.map(publicUser);
}

function findUserById(id) {
  return loadStore().users.find((u) => u.id === id) || null;
}

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}

function validateUsername(username) {
  if (!username || username.length < 3 || username.length > 30) {
    return "Username harus 3–30 karakter.";
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return "Username hanya boleh huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).";
  }
  return null;
}

function registerUser({ name, username, password, role = "user" }) {
  const store = loadStore();
  const cleanUser = normalizeUsername(username);
  const errUser = validateUsername(cleanUser);
  if (errUser) return { ok: false, message: errUser };

  if (!password || String(password).length < 6) {
    return { ok: false, message: "Password minimal 6 karakter." };
  }

  const exists = store.users.some((u) => normalizeUsername(u.username) === cleanUser);
  if (exists) {
    return { ok: false, message: "Username sudah digunakan. Pilih username lain." };
  }

  const safeRole = role === "admin" ? "admin" : "user";
  const newUser = {
    id: uuidv4(),
    username: cleanUser,
    name: String(name || "").trim() || cleanUser,
    role: safeRole,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  store.users.push(newUser);
  saveStore(store);
  return { ok: true, user: publicUser(newUser) };
}

function deleteUser(targetId, actorUserId) {
  if (targetId === actorUserId) {
    return { ok: false, message: "Anda tidak dapat menghapus akun yang sedang digunakan." };
  }
  const store = loadStore();
  const idx = store.users.findIndex((u) => u.id === targetId);
  if (idx === -1) return { ok: false, message: "Pengguna tidak ditemukan." };

  const target = store.users[idx];
  if (target.role === "admin") {
    const adminCount = store.users.filter((u) => u.role === "admin").length;
    if (adminCount <= 1) {
      return { ok: false, message: "Minimal harus ada satu akun Administrator." };
    }
  }

  store.users.splice(idx, 1);
  saveStore(store);

  // Invalidate any active sessions of the deleted user
  for (const [sid, sess] of sessions.entries()) {
    if (sess.userId === targetId) sessions.delete(sid);
  }
  return { ok: true, removed: publicUser(target) };
}

function authenticate(username, password) {
  const store = loadStore();
  const cleanUser = normalizeUsername(username);
  const user = store.users.find((u) => normalizeUsername(u.username) === cleanUser);
  if (!user || !verifyPassword(password || "", user.passwordHash)) {
    return { ok: false, message: "Username atau password tidak sesuai." };
  }
  return { ok: true, user: publicUser(user) };
}

function updatePassword(userId, currentPassword, newPassword) {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, message: "Pengguna tidak ditemukan." };
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, message: "Password saat ini tidak sesuai." };
  }
  if (!newPassword || String(newPassword).length < 6) {
    return { ok: false, message: "Password baru minimal 6 karakter." };
  }
  user.passwordHash = hashPassword(newPassword);
  user.updatedAt = new Date().toISOString();
  saveStore(store);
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

function createSession(user) {
  const sid = crypto.randomBytes(32).toString("hex");
  sessions.set(sid, {
    userId: user.id,
    username: user.username,
    name: user.name || user.username,
    role: user.role || "user",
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
  // Ensure user still exists
  if (!findUserById(sess.userId)) {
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
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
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

function checkRateLimit(key, maxCount = 20) {
  const now = Date.now();
  const rec = rateLimits.get(key);
  if (!rec || now > rec.resetAt) {
    rateLimits.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (rec.count >= maxCount) return false;
  rec.count += 1;
  return true;
}

module.exports = {
  loadStore,
  getPrimaryAdmin,
  getAuthSettings,
  setAllowSelfRegister,
  listUsers,
  findUserById,
  registerUser,
  deleteUser,
  authenticate,
  updatePassword,
  createSession,
  getSession,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  checkRateLimit,
};
