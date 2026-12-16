const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, DEFAULT_LOCAL_PORT, ensureAppDir } = require("./proxy-core");

const USERS_DATA_ROOT = path.join(APP_DIR, "users");
const MAX_ACTIVITY = 100;

const VPS_KEYS = [
  "vpsIp",
  "sshPort",
  "sshUser",
  "sshAuth",
  "sshPassword",
  "privateKeyPath",
  "keyPassphrase",
  "localPort",
];

const GLOBAL_KEYS = [
  "museSimpleMode",
  "museLightMode",
  "museMaxWindows",
  "museIdleMinutes",
  "museLeakGuard",
  "museSignupUrl",
  "museHomeUrl",
];

function safeUserId(userId) {
  const clean = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!clean) throw new Error("User ID tidak valid.");
  return clean;
}

function userDir(userId) {
  ensureAppDir();
  const dir = path.join(USERS_DATA_ROOT, safeUserId(userId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function removeUserData(userId) {
  try {
    const dir = path.join(USERS_DATA_ROOT, safeUserId(userId));
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    /* ignore */
  }
}

/** One-time migration: copy legacy root data files into the primary admin's isolated folder. */
function migrateLegacyDataToAdmin(adminUserId) {
  if (!adminUserId) return;
  const destDir = userDir(adminUserId);
  const files = ["accounts.json", "activity.json", "proxy-profile.json"];
  for (const name of files) {
    const src = path.join(APP_DIR, name);
    const dst = path.join(destDir, name);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try {
        fs.copyFileSync(src, dst);
      } catch {
        /* ignore */
      }
    }
  }
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

// ==================== ACCOUNTS (PER USER) ====================

function accountsPath(userId) {
  return path.join(userDir(userId), "accounts.json");
}

function listAccounts(userId) {
  const raw = readJson(accountsPath(userId), []);
  const arr = Array.isArray(raw) ? raw : [];
  return [...arr].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

function createAccount(userId, label) {
  const list = readJson(accountsPath(userId), []);
  const arr = Array.isArray(list) ? list : [];
  const id = uuidv4();
  const account = {
    id,
    label: String(label || "").trim() || `Akun ${arr.length + 1}`,
    email: "",
    status: "draft",
    notes: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  arr.push(account);
  writeJson(accountsPath(userId), arr);
  return account;
}

function updateAccount(userId, id, patch) {
  const list = readJson(accountsPath(userId), []);
  const arr = Array.isArray(list) ? list : [];
  const idx = arr.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  arr[idx] = {
    ...arr[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeJson(accountsPath(userId), arr);
  return arr[idx];
}

function deleteAccount(userId, id) {
  const list = readJson(accountsPath(userId), []);
  const arr = Array.isArray(list) ? list : [];
  const idx = arr.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = arr.splice(idx, 1);
  writeJson(accountsPath(userId), arr);
  return removed;
}

function findAccount(userId, id) {
  const list = readJson(accountsPath(userId), []);
  return Array.isArray(list) ? list.find((a) => a.id === id) || null : null;
}

// ==================== ACTIVITY (PER USER) ====================

function activityPath(userId) {
  return path.join(userDir(userId), "activity.json");
}

function getActivities(userId) {
  const raw = readJson(activityPath(userId), []);
  return Array.isArray(raw) ? raw : [];
}

function recordActivity(userId, category, title, detail = "", level = "info") {
  const list = getActivities(userId);
  const entry = {
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    category,
    title,
    detail,
    level,
  };
  list.unshift(entry);
  writeJson(activityPath(userId), list.slice(0, MAX_ACTIVITY));
  return entry;
}

// ==================== VPS PROFILES (PER USER) ====================

function profilePath(userId) {
  return path.join(userDir(userId), "proxy-profile.json");
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
  }
  return out;
}

function defaultVpsEntry(name = "Profil utama") {
  return {
    id: uuidv4(),
    name,
    vpsIp: "",
    sshPort: 22,
    sshUser: "root",
    sshAuth: "password",
    sshPassword: "",
    privateKeyPath: "",
    keyPassphrase: "",
    localPort: DEFAULT_LOCAL_PORT,
  };
}

function defaultGlobal() {
  return {
    museSimpleMode: true,
    museLightMode: false,
    museMaxWindows: 4,
    museIdleMinutes: 10,
    museLeakGuard: false,
    museSignupUrl: "https://muse.ai/join",
    museHomeUrl: "https://muse.ai/",
  };
}

function defaultConfig() {
  const entry = defaultVpsEntry();
  return {
    activeVpsProfileId: entry.id,
    vpsProfiles: [entry],
    lastGeo: null,
    ...defaultGlobal(),
  };
}

function loadVpsConfig(userId) {
  const data = readJson(profilePath(userId), null);
  if (data && Array.isArray(data.vpsProfiles) && data.vpsProfiles.length) {
    const cfg = { ...defaultConfig(), ...data };
    cfg.vpsProfiles = data.vpsProfiles.map((p) => ({
      ...defaultVpsEntry(p.name || "Profil"),
      ...p,
      id: p.id || uuidv4(),
    }));
    if (!cfg.vpsProfiles.some((p) => p.id === cfg.activeVpsProfileId)) {
      cfg.activeVpsProfileId = cfg.vpsProfiles[0].id;
    }
    return cfg;
  }
  const fresh = defaultConfig();
  writeJson(profilePath(userId), fresh);
  return fresh;
}

function getActiveEntry(cfg) {
  return cfg.vpsProfiles.find((p) => p.id === cfg.activeVpsProfileId) || cfg.vpsProfiles[0];
}

function loadMergedProfile(userId) {
  const cfg = loadVpsConfig(userId);
  const vps = getActiveEntry(cfg);
  return {
    ...defaultGlobal(),
    ...pick(cfg, GLOBAL_KEYS),
    ...pick(vps, VPS_KEYS),
    vpsProfileId: vps.id,
    vpsProfileName: vps.name,
  };
}

function saveMergedProfile(userId, merged) {
  const cfg = loadVpsConfig(userId);
  const active = getActiveEntry(cfg);
  const idx = cfg.vpsProfiles.findIndex((p) => p.id === active.id);
  if (idx === -1) return;

  for (const k of GLOBAL_KEYS) {
    if (merged && k in merged) cfg[k] = merged[k];
  }
  const next = { ...cfg.vpsProfiles[idx], ...pick(merged, VPS_KEYS) };
  if (merged?.vpsProfileName?.trim()) {
    next.name = merged.vpsProfileName.trim();
  }
  cfg.vpsProfiles[idx] = next;
  writeJson(profilePath(userId), cfg);
}

function listVpsProfiles(userId) {
  return loadVpsConfig(userId).vpsProfiles.map((p) => ({
    id: p.id,
    name: p.name,
    vpsIp: p.vpsIp || "",
    localPort: p.localPort ?? DEFAULT_LOCAL_PORT,
  }));
}

function setActiveVpsProfileId(userId, id) {
  const cfg = loadVpsConfig(userId);
  if (!cfg.vpsProfiles.some((p) => p.id === id)) return false;
  cfg.activeVpsProfileId = id;
  writeJson(profilePath(userId), cfg);
  return true;
}

function createVpsProfile(userId, name) {
  const cfg = loadVpsConfig(userId);
  const n = cfg.vpsProfiles.length;
  const usedPorts = new Set(cfg.vpsProfiles.map((p) => Number(p.localPort) || DEFAULT_LOCAL_PORT));
  let port = DEFAULT_LOCAL_PORT;
  while (usedPorts.has(port) && port < 1100) port += 1;

  const entry = defaultVpsEntry((name && String(name).trim()) || `Profil ${n + 1}`);
  entry.localPort = port;
  cfg.vpsProfiles.push(entry);
  cfg.activeVpsProfileId = entry.id;
  writeJson(profilePath(userId), cfg);
  return entry;
}

function deleteVpsProfile(userId, id) {
  const cfg = loadVpsConfig(userId);
  if (cfg.vpsProfiles.length <= 1) {
    return { ok: false, message: "Minimal satu profil koneksi." };
  }
  cfg.vpsProfiles = cfg.vpsProfiles.filter((p) => p.id !== id);
  if (cfg.activeVpsProfileId === id) {
    cfg.activeVpsProfileId = cfg.vpsProfiles[0].id;
  }
  writeJson(profilePath(userId), cfg);
  return { ok: true };
}

function saveLastGeo(userId, geo, viaIp) {
  const cfg = loadVpsConfig(userId);
  const active = getActiveEntry(cfg);
  cfg.lastGeo = {
    profileId: active.id,
    viaIp: viaIp || "",
    countryCode: geo?.countryCode || "",
    country: geo?.country || "",
    at: new Date().toISOString(),
  };
  writeJson(profilePath(userId), cfg);
}

function getVpsHeaderInfo(userId) {
  const cfg = loadVpsConfig(userId);
  const active = getActiveEntry(cfg);
  const geo = cfg.lastGeo && cfg.lastGeo.profileId === active.id ? cfg.lastGeo : null;
  return {
    profileId: active.id,
    name: active.name || "Profil utama",
    vpsIp: active.vpsIp || "—",
    countryCode: geo?.countryCode || "—",
    country: geo?.country || "",
  };
}

function getActiveVpsProfileId(userId) {
  return loadVpsConfig(userId).activeVpsProfileId;
}

module.exports = {
  migrateLegacyDataToAdmin,
  removeUserData,
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  findAccount,
  getActivities,
  recordActivity,
  loadMergedProfile,
  saveMergedProfile,
  listVpsProfiles,
  setActiveVpsProfileId,
  createVpsProfile,
  deleteVpsProfile,
  saveLastGeo,
  getVpsHeaderInfo,
  getActiveVpsProfileId,
};
