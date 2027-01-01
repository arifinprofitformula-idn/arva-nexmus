const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const LICENSES_FILE = path.join(APP_DIR, "licenses.json");
const LICENSE_SIGNING_SECRET =
  process.env.ARVA_LICENSE_SIGNING_SECRET ||
  "arva-nexmus-v1-hmac-seal-2026-arvakreasidigital";

const FREE_TIER = "free";
const FREE_MAX_ACCOUNTS = 1;
const FREE_TRIAL_DAYS = 14;
const FREE_PLAN_NAME = `Arva Nexmus Gratis (1 akun Muse, ${FREE_TRIAL_DAYS} hari)`;

const isFreeLicense = (lic) => lic?.tier === FREE_TIER;
/** Lisensi aktif yang benar-benar dibeli; paket gratis tidak membuka Academy maupun afiliasi. */
const isActivePaidLicense = (lic) => Boolean(lic?.active) && !isFreeLicense(lic);

function licensePayload(lic) {
  return {
    key: lic.key,
    ownerName: lic.ownerName,
    maxDevices: lic.maxDevices,
    usedDevices: lic.devices.length,
    expiresAt: lic.expiresAt,
    ...(isFreeLicense(lic) ? { tier: FREE_TIER, maxAccounts: lic.maxAccounts || FREE_MAX_ACCOUNTS } : {}),
  };
}

const FREE_EXPIRED_MESSAGE = `Masa coba gratis ${FREE_TRIAL_DAYS} hari sudah berakhir. Upgrade di Member Area untuk melanjutkan; kunci dan akun Muse Anda tetap sama.`;

/** Aplikasi lama tidak mengenal batas akun, sehingga kunci gratis di sana menjadi tanpa batas. */
function rejectOutdatedClient(lic, accountLimitSupported) {
  if (!isFreeLicense(lic) || accountLimitSupported === true) return null;
  return {
    ok: false,
    status: 426,
    message: "Paket gratis memerlukan Arva Nexmus versi terbaru. Perbarui aplikasi lalu coba lagi.",
  };
}

function signLicenseProof(license, deviceId) {
  const issuedAt = Date.now();
  // Batas akun ikut ditandatangani; format lisensi berbayar tetap sama agar aplikasi lama jalan terus.
  const limit = isFreeLicense(license) ? `|${license.tier}|${license.maxAccounts}` : "";
  const canonical = `${license.key}|${deviceId}|${license.maxDevices}|${license.expiresAt || ""}|${issuedAt}${limit}`;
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
  const planLabel =
    String(planName || "").trim() ||
    (includeAndroid ? "Arva Nexmus Lifetime (Windows + Android)" : "Arva Nexmus Lifetime (Windows)");

  // Pembelian pertama menaikkan kunci gratis di tempat: kunci dan data akun pengguna tetap sama.
  const freeLic =
    cleanOrderId && cleanUnitIndex === 1 && userId
      ? store.licenses.find((l) => l.userId === userId && isFreeLicense(l) && l.active)
      : null;
  if (freeLic) {
    delete freeLic.tier;
    delete freeLic.maxAccounts;
    Object.assign(freeLic, {
      orderId: cleanOrderId,
      unitIndex: cleanUnitIndex,
      ownerName: String(ownerName || "").trim() || freeLic.ownerName,
      planName: planLabel,
      includeAndroid: Boolean(includeAndroid),
      maxDevices: max,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      notes: [String(notes || "").trim(), "Naik dari paket gratis"].filter(Boolean).join(" · "),
      upgradedFromFreeAt: new Date().toISOString(),
    });
    // Perangkat yang tidak termasuk paket dilepas agar tidak memakan slot satu-satunya.
    const isAndroid = (d) => d.platform === "android";
    if (!includeAndroid) freeLic.devices = (freeLic.devices || []).filter((d) => !isAndroid(d));
    else if (max === 1) freeLic.devices = (freeLic.devices || []).filter(isAndroid);
    saveStore(store);
    return freeLic;
  }

  let key = generateKey();
  while (store.licenses.some((l) => l.key === key)) key = generateKey();

  const entry = {
    id: uuidv4(),
    key,
    userId: userId || null,
    orderId: cleanOrderId || null,
    unitIndex: cleanUnitIndex,
    ownerName: String(ownerName || "").trim() || "Pelanggan Arva Nexmus",
    planName: planLabel,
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

/** Satu kunci gratis per member: 1 akun Muse, 1 perangkat (Windows atau Android), 14 hari sejak aktivasi pertama. */
function claimFreeLicense({ userId, ownerName }) {
  if (!userId) return { ok: false, status: 400, message: "Akun member tidak valid." };
  const store = loadStore();
  const owned = store.licenses.filter((l) => l.userId === userId);
  const current = owned.find((l) => isFreeLicense(l) && l.active);
  if (current && isExpired(current)) return { ok: false, status: 409, message: FREE_EXPIRED_MESSAGE };
  if (current) return { ok: true, existing: true, license: current };
  if (owned.length) {
    return { ok: false, status: 409, message: "Paket gratis hanya untuk member yang belum pernah memiliki lisensi." };
  }

  let key = generateKey();
  while (store.licenses.some((l) => l.key === key)) key = generateKey();
  const entry = {
    id: uuidv4(),
    key,
    userId,
    orderId: null,
    unitIndex: null,
    ownerName: String(ownerName || "").trim() || "Pengguna Arva Nexmus",
    planName: FREE_PLAN_NAME,
    tier: FREE_TIER,
    maxAccounts: FREE_MAX_ACCOUNTS,
    includeAndroid: true,
    maxDevices: 1,
    active: true,
    expiresAt: null,
    notes: "Paket gratis",
    devices: [],
    createdAt: new Date().toISOString(),
  };
  store.licenses.push(entry);
  saveStore(store);
  return { ok: true, existing: false, license: entry };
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
function activateDevice({ licenseKey, deviceId, deviceName = "Perangkat Windows", platform = "win32", accountLimitSupported = false }) {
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
    return { ok: false, status: 403, message: isFreeLicense(lic) ? FREE_EXPIRED_MESSAGE : "Masa berlaku lisensi ini telah habis." };
  }
  const outdated = rejectOutdatedClient(lic, accountLimitSupported);
  if (outdated) return outdated;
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
    const payload = licensePayload(lic);
    return {
      ok: true,
      message: "Lisensi aktif pada perangkat ini.",
      license: payload,
      proof: signLicenseProof(payload, devId),
    };
  }

  if (lic.devices.length >= lic.maxDevices) {
    return {
      ok: false,
      status: 403,
      message: `Batas aktivasi tercapai (${lic.devices.length}/${lic.maxDevices} perangkat). Lepas perangkat lama terlebih dahulu atau hubungi administrator.`,
    };
  }

  // Cegah satu perangkat memakai banyak akun member demi kuota gratis baru.
  if (isFreeLicense(lic)) {
    if (store.licenses.some((l) => l !== lic && (l.freeDeviceIds || []).includes(devId))) {
      return {
        ok: false,
        status: 403,
        message: "Perangkat ini sudah pernah memakai paket gratis dari akun member lain. Masuk ke akun tersebut atau pilih paket berbayar.",
      };
    }
    // Masa coba dihitung sejak aktivasi pertama dan tidak diulang saat pindah perangkat.
    if (!lic.expiresAt) lic.expiresAt = new Date(Date.now() + FREE_TRIAL_DAYS * 86400000).toISOString();
    lic.freeDeviceIds = [...new Set([...(lic.freeDeviceIds || []), devId])];
  }

  lic.devices.push({
    deviceId: devId,
    deviceName: String(deviceName || "Perangkat").slice(0, 80),
    platform: String(platform || "win32").slice(0, 32),
    activatedAt: now,
    lastSeenAt: now,
  });
  saveStore(store);

  const payload = licensePayload(lic);
  return {
    ok: true,
    message: `Aktivasi berhasil (${lic.devices.length}/${lic.maxDevices} perangkat).`,
    license: payload,
    proof: signLicenseProof(payload, devId),
  };
}

/** Verify existing device activation on startup. */
function verifyDevice({ licenseKey, deviceId, accountLimitSupported = false }) {
  const key = normalizeKey(licenseKey);
  const devId = String(deviceId || "").trim();
  const store = loadStore();
  const lic = store.licenses.find((l) => l.key === key);

  if (!lic) return { ok: false, message: "Lisensi tidak ditemukan." };
  if (!lic.active) return { ok: false, message: "Lisensi telah dinonaktifkan oleh administrator." };
  if (isExpired(lic)) return { ok: false, message: isFreeLicense(lic) ? FREE_EXPIRED_MESSAGE : "Masa berlaku lisensi telah berakhir." };
  const outdated = rejectOutdatedClient(lic, accountLimitSupported);
  if (outdated) return outdated;

  const dev = (lic.devices || []).find((d) => d.deviceId === devId);
  if (!dev) {
    return { ok: false, message: "Perangkat ini belum/tidak lagi terdaftar pada lisensi tersebut." };
  }

  dev.lastSeenAt = new Date().toISOString();
  saveStore(store);
  const payload = licensePayload(lic);
  return {
    ok: true,
    license: payload,
    proof: signLicenseProof(payload, devId),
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
  isFreeLicense,
  isActivePaidLicense,
  claimFreeLicense,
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
