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
    connectionMode: p.connectionMode || "ssh",
    vpsIp: p.vpsIp || "",
    udpPort: p.udpPort || 10808,
    localPort: p.localPort ?? DEFAULT_LOCAL_PORT,
  }));
}

function getProfileById(id) {
  const target = String(id || "").trim();
  if (!target) return null;
  const cfg = loadConfig();
  return cfg.vpsProfiles.find((p) => p.id === target) || null;
}

function bulkImportSocksProfiles(rawText, { prefix = "IP-Klaster" } = {}) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (!lines.length) {
    return { ok: false, imported: 0, message: "Daftar proxy kosong. Masukkan minimal 1 baris." };
  }

  const cfg = loadConfig();
  const usedPorts = new Set(cfg.vpsProfiles.map((p) => Number(p.localPort) || DEFAULT_LOCAL_PORT));
  const nextLocalPort = () => {
    let port = DEFAULT_LOCAL_PORT + 1;
    while (usedPorts.has(port) && port < 1900) port += 1;
    usedPorts.add(port);
    return port;
  };

  const created = [];
  const skipped = [];
  let seq = cfg.vpsProfiles.length;

  for (const line of lines) {
    let name = "";
    let ip = "";
    let port = 0;
    let user = "";
    let pass = "";

    if (/^socks5?:\/\//i.test(line)) {
      try {
        const u = new URL(line);
        ip = u.hostname;
        port = Number(u.port) || 1080;
        user = decodeURIComponent(u.username || "");
        pass = decodeURIComponent(u.password || "");
      } catch {
        skipped.push(line);
        continue;
      }
    } else if (line.includes("|")) {
      const parts = line.split("|").map((s) => s.trim());
      if (parts.length >= 2) {
        name = parts[0];
        const hp = parts[1].split(":");
        ip = (hp[0] || "").trim();
        port = Number(hp[1]) || 1080;
        user = parts[2] || "";
        pass = parts[3] || "";
      }
    } else {
      const parts = line.split(":");
      if (parts.length >= 2) {
        ip = (parts[0] || "").trim();
        port = Number(parts[1]) || 0;
        user = (parts[2] || "").trim();
        pass = parts.slice(3).join(":").trim();
      }
    }

    if (!ip || !port || port < 1 || port > 65535) {
      skipped.push(line);
      continue;
    }

    seq += 1;
    const cleanPrefix = String(prefix || "IP-Klaster").trim() || "IP-Klaster";
    const entry = defaultVpsEntry(name || `${cleanPrefix} ${String(seq).padStart(2, "0")}`);
    entry.connectionMode = "socks5udp";
    entry.vpsIp = ip;
    entry.udpPort = port;
    entry.udpUser = user;
    entry.udpPassword = pass;
    entry.localPort = nextLocalPort();
    cfg.vpsProfiles.push(entry);
    created.push({ id: entry.id, name: entry.name, vpsIp: entry.vpsIp, udpPort: entry.udpPort });
  }

  if (!created.length) {
    return {
      ok: false,
      imported: 0,
      message: "Tidak ada baris proxy yang valid. Gunakan format IP:Port:User:Pass (1 baris per IP).",
    };
  }

  // Pengguna baru belum punya server: langsung pakai proxy pertama yang diimpor.
  const active = cfg.vpsProfiles.find((p) => p.id === cfg.activeVpsProfileId);
  if (!active?.vpsIp) cfg.activeVpsProfileId = created[0].id;

  writeConfigFile(cfg);
  return {
    ok: true,
    imported: created.length,
    skipped: skipped.length,
    profiles: created,
    message: `${created.length} profil IP klaster berhasil diimpor${skipped.length ? ` (${skipped.length} baris dilewati)` : ""}.`,
  };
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

/** Tambah profil VPS dari berkas pindah perangkat tanpa menimpa yang ada. */
function importProfiles(source) {
  const cfg = loadConfig();
  const known = new Set(cfg.vpsProfiles.map((p) => p.id));
  const added = (Array.isArray(source?.vpsProfiles) ? source.vpsProfiles : [])
    .filter((p) => p?.id && !known.has(p.id))
    .map((p) => ({ ...defaultVpsEntry(p.name || "Profil"), ...pick(p, VPS_KEYS), id: String(p.id) }));
  if (!added.length) return 0;

  // Perangkat baru hanya punya profil kosong bawaan: ganti dengan profil lama.
  const fresh = !cfg.vpsProfiles.some((p) => String(p.vpsIp || "").trim());
  if (fresh) {
    Object.assign(cfg, pick(source, GLOBAL_KEYS));
    cfg.vpsProfiles = added;
    const wanted = added.find((p) => p.id === source.activeVpsProfileId);
    cfg.activeVpsProfileId = (wanted || added[0]).id;
  } else {
    cfg.vpsProfiles.push(...added);
  }
  writeConfigFile(cfg);
  return added.length;
}

module.exports = {
  importProfiles,
  loadMergedProfile,
  saveMergedProfile,
  listProfiles,
  getProfileById,
  bulkImportSocksProfiles,
  setActiveProfileId,
  createProfile,
  deleteProfile,
  saveLastGeo,
  getHeaderInfo,
  getActiveProfileId,
  loadConfig,
};
