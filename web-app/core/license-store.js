const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const LICENSES_FILE = path.join(APP_DIR, "licenses.json");
const LICENSE_SIGNING_SECRET =
  process.env.ARVA_LICENSE_SIGNING_SECRET ||
  "arva-nexmus-v1-hmac-seal-2026-arvakreasidigital";

function signLicenseProof(license, deviceId) {
  const issuedAt = Date.now();
  const canonical = `${license.key}|${deviceId}|${license.maxDevices}|${license.expiresAt || ""}|${issuedAt}`;
  const signature = crypto
    .createHmac("sha256", LICENSE_SIGNING_SECRET)
    .update(canonical)
    .digest("hex");
  return { alg: "HMAC-SHA256", issuedAt, signature };
}

function loadStore() {
  ensureAppDir();
  if (!fs.existsSync(LICENSES_FILE)) return { licenses: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(LICENSES_FILE, "utf8"));
    return Array.isArray(parsed?.licenses) ? parsed : { licenses: [] };
  } catch {
    return { licenses: [] };
  }
}

function saveStore(store) {
  ensureAppDir();
  fs.writeFileSync(LICENSES_FILE, JSON.stringify(store, null, 2), "utf8");
}

function generateKey() {
  const seg = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `ARVA-${seg()}-${seg()}-${seg()}`;
}

function normalizeKey(raw) {
  return String(raw || "").trim().toUpperCase();
}

function isExpired(lic) {
  if (!lic.expiresAt) return false;
  const ts = new Date(lic.expiresAt).getTime();
  return Number.isFinite(ts) && Date.now() > ts;
}

function listLicenses() {
  return loadStore().licenses.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function listLicensesByUser(userId) {
  if (!userId) return [];
  return loadStore()
    .licenses.filter((l) => l.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function findLicenseById(id) {
  const cleanId = String(id || "").trim();
  if (!cleanId) return null;
  return loadStore().licenses.find((l) => l.id === cleanId) || null;
}

/**
 * Strictly idempotent upgrade of an existing Windows-only license to include Smartphone Android.
 * - Preserves the same license key and all currently bound Windows devices.
 * - Sets includeAndroid = true, increments maxDevices by +1 ONLY ONCE (tracked via upgradedAndroidOrderId),
 *   and updates planName.
 */
function upgradeLicenseToAndroid(licenseId, { orderId = "", orderCode = "" } = {}) {
  const cleanId = String(licenseId || "").trim();
  if (!cleanId) return { ok: false, message: "ID lisensi target tidak valid." };

  const store = loadStore();
  const lic = store.licenses.find((l) => l.id === cleanId);
  if (!lic) return { ok: false, message: "Lisensi target tidak ditemukan." };

  if (lic.includeAndroid === true) {
    return { ok: true, alreadyUpgraded: true, license: lic };
  }

  const prevMax = Math.max(1, Math.floor(Number(lic.maxDevices) || 1));
  lic.includeAndroid = true;
  lic.maxDevices = Math.min(50, prevMax + 1);
  lic.planName = "Arva Nexmus Lifetime (Windows + Smartphone Android)";
  lic.upgradedToAndroidAt = new Date().toISOString();
  if (orderId) lic.upgradedAndroidOrderId = String(orderId).trim();
  if (orderCode) {
    const suffix = `Upgrade Android (${orderCode})`;
    lic.notes = lic.notes ? `${lic.notes} · ${suffix}` : suffix;
  }

  saveStore(store);
  return { ok: true, alreadyUpgraded: false, license: lic };
}

function listLicensesByOrder(orderId) {
  const cleanOrderId = String(orderId || "").trim();
  if (!cleanOrderId) return [];
  return loadStore()
    .licenses.filter((l) => l.orderId === cleanOrderId)
    .sort((a, b) => (Number(a.unitIndex) || 0) - (Number(b.unitIndex) || 0));
}

function createLicense({
  ownerName,
  userId = null,
  maxDevices = 1,
  includeAndroid = false,
  planName = "",
  expiresAt = null,
  notes = "",
  orderId = "",
  unitIndex = null,
}) {
  const store = loadStore();
  const cleanOrderId = String(orderId || "").trim();
  const cleanUnitIndex =
    unitIndex === null || unitIndex === undefined
      ? null
      : Math.max(1, Math.floor(Number(unitIndex) || 1));

  // Idempotent per-order unit issuance: never issue duplicate keys for the same order unit
  if (cleanOrderId && cleanUnitIndex !== null) {
    const existing = store.licenses.find(
      (l) => l.orderId === cleanOrderId && Number(l.unitIndex) === cleanUnitIndex
    );
    if (existing) {
      return { ...existing, _existing: true };
    }
  }

  const max = Math.max(1, Math.min(50, Math.floor(Number(maxDevices) || 1)));
  let key = generateKey();
  while (store.licenses.some((l) => l.key === key)) key = generateKey();

  const resolvedPlan =
    String(planName || "").trim() ||
    (includeAndroid ? "Arva Nexmus Lifetime (Windows + Android)" : "Arva Nexmus Lifetime (Windows)");

  const entry = {
    id: uuidv4(),
    key,
    userId: userId || null,
    orderId: cleanOrderId || null,
    unitIndex: cleanUnitIndex,
    ownerName: String(ownerName || "").trim() || "Pelanggan Arva Nexmus",
    planName: resolvedPlan,
    includeAndroid: Boolean(includeAndroid),
    maxDevices: max,
    active: true,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    notes: String(notes || "").trim(),
    devices: [],
    createdAt: new Date().toISOString(),
  };

  store.licenses.push(entry);
  saveStore(store);
  return entry;
}

function toggleLicense(id, active) {
  const store = loadStore();
  const lic = store.licenses.find((l) => l.id === id);
  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };
  lic.active = Boolean(active);
  saveStore(store);
  return { ok: true, license: lic };
}

function resetLicenseDevices(id) {
  const store = loadStore();
  const lic = store.licenses.find((l) => l.id === id);
  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };
  lic.devices = [];
  saveStore(store);
  return { ok: true, license: lic, message: "Semua perangkat pada lisensi ini telah dilepas." };
}

function unbindDevice(id, deviceId) {
  const store = loadStore();
  const lic = store.licenses.find((l) => l.id === id);
  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };
  lic.devices = (lic.devices || []).filter((d) => d.deviceId !== deviceId);
  saveStore(store);
  return { ok: true, license: lic };
}

function unbindDeviceByOwner(id, userId, deviceId) {
  const store = loadStore();
  const lic = store.licenses.find((l) => l.id === id && l.userId === userId);
  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan pada akun Anda." };
  lic.devices = (lic.devices || []).filter((d) => d.deviceId !== deviceId);
  saveStore(store);
  return { ok: true, license: lic, message: "Perangkat berhasil dilepas dari lisensi Anda." };
}

function deleteLicense(id) {
  const store = loadStore();
  const idx = store.licenses.findIndex((l) => l.id === id);
  if (idx === -1) return { ok: false, message: "Lisensi tidak ditemukan." };
  const [removed] = store.licenses.splice(idx, 1);
  saveStore(store);
  return { ok: true, removed };
}

/**
 * Activate a license key on a specific hardware deviceId.
 * Strictly enforces maxDevices limit.
 */
function activateDevice({ licenseKey, deviceId, deviceName = "Perangkat Windows", platform = "win32" }) {
  const key = normalizeKey(licenseKey);
  const devId = String(deviceId || "").trim();
  if (!key || !devId) {
    return { ok: false, status: 400, message: "Kunci lisensi dan ID perangkat wajib diisi." };
  }

  const store = loadStore();
  const lic = store.licenses.find((l) => l.key === key);
  if (!lic) {
    return { ok: false, status: 404, message: "Kunci lisensi tidak valid atau tidak ditemukan." };
  }
  if (!lic.active) {
    return { ok: false, status: 403, message: "Lisensi ini telah dinonaktifkan oleh administrator." };
  }
  if (isExpired(lic)) {
    return { ok: false, status: 403, message: "Masa berlaku lisensi ini telah habis." };
  }
  // Enforce Android add-on if explicitly marked false on user-purchased licenses
  if (
    String(platform || "").toLowerCase() === "android" &&
    lic.userId &&
    lic.includeAndroid === false
  ) {
    return {
      ok: false,
      status: 403,
      message:
        "Lisensi ini hanya untuk Desktop Windows. Tambahkan opsi Smartphone Android (+Rp 50.000) di dasbor member Anda.",
    };
  }

  if (!Array.isArray(lic.devices)) lic.devices = [];
  const existing = lic.devices.find((d) => d.deviceId === devId);
  const now = new Date().toISOString();

  if (existing) {
    existing.lastSeenAt = now;
    if (deviceName) existing.deviceName = String(deviceName).slice(0, 80);
    saveStore(store);
    const licensePayload = {
      key: lic.key,
      ownerName: lic.ownerName,
      maxDevices: lic.maxDevices,
      usedDevices: lic.devices.length,
      expiresAt: lic.expiresAt,
    };
    return {
      ok: true,
      message: "Lisensi aktif pada perangkat ini.",
      license: licensePayload,
      proof: signLicenseProof(licensePayload, devId),
    };
  }

  if (lic.devices.length >= lic.maxDevices) {
    return {
      ok: false,
      status: 403,
      message: `Batas aktivasi tercapai (${lic.devices.length}/${lic.maxDevices} perangkat). Lepas perangkat lama terlebih dahulu atau hubungi administrator.`,
    };
  }

  lic.devices.push({
    deviceId: devId,
    deviceName: String(deviceName || "Perangkat").slice(0, 80),
    platform: String(platform || "win32").slice(0, 32),
    activatedAt: now,
    lastSeenAt: now,
  });
  saveStore(store);

  const licensePayload = {
    key: lic.key,
    ownerName: lic.ownerName,
    maxDevices: lic.maxDevices,
    usedDevices: lic.devices.length,
    expiresAt: lic.expiresAt,
  };
  return {
    ok: true,
    message: `Aktivasi berhasil (${lic.devices.length}/${lic.maxDevices} perangkat).`,
    license: licensePayload,
    proof: signLicenseProof(licensePayload, devId),
  };
}

/** Verify existing device activation on startup. */
function verifyDevice({ licenseKey, deviceId }) {
  const key = normalizeKey(licenseKey);
  const devId = String(deviceId || "").trim();
  const store = loadStore();
  const lic = store.licenses.find((l) => l.key === key);

  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };
  if (!lic.active) return { ok: false, message: "Lisensi telah dinonaktifkan oleh administrator." };
  if (isExpired(lic)) return { ok: false, message: "Masa berlaku lisensi telah berakhir." };

  const dev = (lic.devices || []).find((d) => d.deviceId === devId);
  if (!dev) {
    return { ok: false, message: "Perangkat ini belum/tidak lagi terdaftar pada lisensi tersebut." };
  }

  dev.lastSeenAt = new Date().toISOString();
  saveStore(store);
  const licensePayload = {
    key: lic.key,
    ownerName: lic.ownerName,
    maxDevices: lic.maxDevices,
    usedDevices: lic.devices.length,
    expiresAt: lic.expiresAt,
  };
  return {
    ok: true,
    license: licensePayload,
    proof: signLicenseProof(licensePayload, devId),
  };
}

/** Self-deactivate a device so user can move to another PC. */
function deactivateDevice({ licenseKey, deviceId }) {
  const key = normalizeKey(licenseKey);
  const devId = String(deviceId || "").trim();
  const store = loadStore();
  const lic = store.licenses.find((l) => l.key === key);
  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };

  const before = (lic.devices || []).length;
  lic.devices = (lic.devices || []).filter((d) => d.deviceId !== devId);
  saveStore(store);
  return {
    ok: true,
    removed: lic.devices.length < before,
    message: "Perangkat berhasil dilepas dari lisensi.",
  };
}

module.exports = {
  listLicenses,
  listLicensesByUser,
  listLicensesByOrder,
  findLicenseById,
  upgradeLicenseToAndroid,
  createLicense,
  toggleLicense,
  resetLicenseDevices,
  unbindDevice,
  unbindDeviceByOwner,
  deleteLicense,
  activateDevice,
  verifyDevice,
  deactivateDevice,
};
