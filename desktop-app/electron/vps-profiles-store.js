const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const uuidv4 = () => crypto.randomUUID();
const APP_DIR =
  process.env.ARVA_NEXMUS_APP_DIR ||
  process.env.TERNAK_MUSE_APP_DIR ||
  path.join(__dirname, "..", "Arva-Nexmus-data");
const DEFAULT_LOCAL_PORT = 1080;

function ensureAppDir() {
  fs.mkdirSync(APP_DIR, { recursive: true });
  return APP_DIR;
}

const CONFIG_FILE = path.join(APP_DIR, "proxy-profile.json");

const VPS_KEYS = [
  "connectionMode",
  "vpsIp",
  "sshPort",
  "sshUser",
  "sshAuth",
  "sshPassword",
  "privateKeyPath",
  "keyPassphrase",
  "udpPort",
  "udpUser",
  "udpPassword",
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
    connectionMode: "ssh",
    vpsIp: "",
    sshPort: 22,
    sshUser: "root",
    sshAuth: "password",
    sshPassword: "",
    privateKeyPath: "",
    keyPassphrase: "",
    udpPort: 10808,
    udpUser: "arva",
    udpPassword: "",
    localPort: DEFAULT_LOCAL_PORT,
  };
}

function defaultGlobal() {
  return {
    museSimpleMode: true,
    museLightMode: false,
    museMaxWindows: 0,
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

function readConfigFile() {
  ensureAppDir();
  if (!fs.existsSync(CONFIG_FILE)) return defaultConfig();
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch {
    return defaultConfig();
  }
}

function writeConfigFile(cfg) {
  ensureAppDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf8");
}

function migrate(data) {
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

  const legacy = data && typeof data === "object" ? data : {};
  const entry = defaultVpsEntry(legacy.vpsIp ? `VPS ${legacy.vpsIp}` : "Profil utama");
  Object.assign(entry, pick(legacy, VPS_KEYS));
  return {
    ...defaultGlobal(),
    ...pick(legacy, GLOBAL_KEYS),
    activeVpsProfileId: entry.id,
    vpsProfiles: [entry],
    lastGeo: legacy.lastGeo || null,
  };
}

function loadConfig() {
  return migrate(readConfigFile());
}

function getActiveEntry(cfg) {
  const c = cfg || loadConfig();
  return c.vpsProfiles.find((p) => p.id === c.activeVpsProfileId) || c.vpsProfiles[0];
}

function loadMergedProfile() {
  const cfg = loadConfig();
  const vps = getActiveEntry(cfg);
  return {
    ...defaultGlobal(),
    ...pick(cfg, GLOBAL_KEYS),
    ...pick(vps, VPS_KEYS),
    vpsProfileId: vps.id,
    vpsProfileName: vps.name,
  };
}

function saveMergedProfile(merged) {
  const cfg = loadConfig();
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
  writeConfigFile(cfg);
}

function listProfiles() {
  return loadConfig().vpsProfiles.map((p) => ({
    id: p.id,
    name: p.name,
    vpsIp: p.vpsIp || "",
    localPort: p.localPort ?? DEFAULT_LOCAL_PORT,
  }));
}

function setActiveProfileId(id) {
  const cfg = loadConfig();
  if (!cfg.vpsProfiles.some((p) => p.id === id)) return false;
  cfg.activeVpsProfileId = id;
  writeConfigFile(cfg);
  return true;
}

function createProfile(name) {
  const cfg = loadConfig();
  const n = cfg.vpsProfiles.length;
  const usedPorts = new Set(cfg.vpsProfiles.map((p) => Number(p.localPort) || DEFAULT_LOCAL_PORT));
  let port = DEFAULT_LOCAL_PORT;
  while (usedPorts.has(port) && port < 1100) port += 1;

  const entry = defaultVpsEntry((name && String(name).trim()) || `Profil ${n + 1}`);
  entry.localPort = port;
  cfg.vpsProfiles.push(entry);
  cfg.activeVpsProfileId = entry.id;
  writeConfigFile(cfg);
  return entry;
}

function deleteProfile(id) {
  const cfg = loadConfig();
  if (cfg.vpsProfiles.length <= 1) {
    return { ok: false, message: "Minimal satu profil VPS." };
  }
  cfg.vpsProfiles = cfg.vpsProfiles.filter((p) => p.id !== id);
  if (cfg.activeVpsProfileId === id) {
    cfg.activeVpsProfileId = cfg.vpsProfiles[0].id;
  }
  writeConfigFile(cfg);
  return { ok: true };
}

function saveLastGeo(geo, viaIp) {
  const cfg = loadConfig();
  const active = getActiveEntry(cfg);
  cfg.lastGeo = {
    profileId: active.id,
    viaIp: viaIp || "",
    countryCode: geo?.countryCode || "",
    country: geo?.country || "",
    at: new Date().toISOString(),
  };
  writeConfigFile(cfg);
}

function getHeaderInfo() {
  const cfg = loadConfig();
  const active = getActiveEntry(cfg);
  const geo = cfg.lastGeo && cfg.lastGeo.profileId === active.id ? cfg.lastGeo : null;
  return {
    profileId: active.id,
    name: active.name || "Profil VPS",
    vpsIp: active.vpsIp || "—",
    countryCode: geo?.countryCode || "—",
    country: geo?.country || "",
  };
}

function getActiveProfileId() {
  return loadConfig().activeVpsProfileId;
}

module.exports = {
  loadMergedProfile,
  saveMergedProfile,
  listProfiles,
  setActiveProfileId,
  createProfile,
  deleteProfile,
  saveLastGeo,
  getHeaderInfo,
  getActiveProfileId,
  loadConfig,
};
