const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const https = require("https");
const http = require("http");
const { execSync } = require("child_process");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const LICENSE_FILE = path.join(APP_DIR, "license.json");
const DEFAULT_SERVER = (process.env.ARVA_LICENSE_SERVER || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "");
const LICENSE_SIGNING_SECRET =
  process.env.ARVA_LICENSE_SIGNING_SECRET ||
  "arva-nexmus-v1-hmac-seal-2026-arvakreasidigital";

function computeHmacHex(canonical) {
  return crypto
    .createHmac("sha256", LICENSE_SIGNING_SECRET)
    .update(canonical)
    .digest("hex");
}

function timingSafeHexEqual(a, b) {
  try {
    const ba = Buffer.from(String(a || ""), "hex");
    const bb = Buffer.from(String(b || ""), "hex");
    if (ba.length === 0 || ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/** Batas akun paket gratis ikut ditandatangani; lisensi berbayar memakai format lama. */
function limitSuffix(license) {
  return license?.tier === "free" ? `|${license.tier}|${license.maxAccounts}` : "";
}

function verifyServerProof(license, deviceId, proof, { checkFreshness = true } = {}) {
  if (!proof || !proof.signature || !proof.issuedAt || !license?.key) return false;
  if (checkFreshness) {
    const skewMs = Math.abs(Date.now() - Number(proof.issuedAt));
    if (!Number.isFinite(skewMs) || skewMs > 15 * 60 * 1000) return false;
  }
  const canonical = `${license.key}|${deviceId}|${license.maxDevices}|${license.expiresAt || ""}|${proof.issuedAt}${limitSuffix(license)}`;
  const expected = computeHmacHex(canonical);
  return timingSafeHexEqual(proof.signature, expected);
}

function sealLocalRecord(record) {
  const canonical = `LOCAL|${record.key}|${record.deviceId}|${record.verifiedAt}|${record.license?.maxDevices || 1}|${record.license?.expiresAt || ""}${limitSuffix(record.license)}`;
  return computeHmacHex(canonical);
}

function isLocalRecordIntact(record, deviceId) {
  if (!record || !record.key || record.deviceId !== deviceId || !record.localSeal) return false;
  if (!timingSafeHexEqual(record.localSeal, sealLocalRecord(record))) return false;
  if (record.proof && !verifyServerProof(record.license, deviceId, record.proof, { checkFreshness: false })) {
    return false;
  }
  return true;
}

let cachedStatus = {
  activated: false,
  license: null,
  deviceId: null,
  deviceName: os.hostname(),
  lastError: "",
};

/**
 * Generate a stable, unique Hardware Fingerprint per Windows/Linux/macOS machine.
 * Uses Windows MachineGuid from registry so moving the portable .exe keeps the same deviceId,
 * while copying the .exe to another PC produces a completely different deviceId.
 */
function getDeviceId() {
  if (cachedStatus.deviceId) return cachedStatus.deviceId;
  let machineId = "";
  try {
    if (process.platform === "win32") {
      const out = execSync(
        'reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
        { encoding: "utf8", windowsHide: true }
      );
      const m = /MachineGuid\s+REG_SZ\s+([^\r\n]+)/i.exec(out);
      if (m) machineId = m[1].trim();
    } else if (fs.existsSync("/etc/machine-id")) {
      machineId = fs.readFileSync("/etc/machine-id", "utf8").trim();
    }
  } catch {
    /* fallback below */
  }
  const cpuModel = os.cpus()?.[0]?.model || "cpu";
  const raw = `${machineId}|${os.hostname()}|${os.platform()}|${os.arch()}|${cpuModel}`;
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24).toUpperCase();
  cachedStatus.deviceId = `DEV-${hash.slice(0, 6)}-${hash.slice(6, 12)}-${hash.slice(12, 18)}`;
  return cachedStatus.deviceId;
}

function readSavedLicense() {
  ensureAppDir();
  if (!fs.existsSync(LICENSE_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(LICENSE_FILE, "utf8"));
  } catch {
    return null;
  }
}

function saveLicense(data) {
  ensureAppDir();
  fs.writeFileSync(LICENSE_FILE, JSON.stringify(data, null, 2), "utf8");
}

function clearSavedLicense() {
  try {
    if (fs.existsSync(LICENSE_FILE)) fs.unlinkSync(LICENSE_FILE);
  } catch {
    /* ignore */
  }
}

function postJson(urlStr, payload, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const body = JSON.stringify(payload);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: "POST",
        timeout: timeoutMs,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "ArvaNexmusDesktop/1.0",
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data || "{}");
            resolve({ status: res.statusCode, data: parsed });
          } catch {
            resolve({ status: res.statusCode, data: { ok: false, message: "Respons server tidak valid." } });
          }
        });
      }
    );
    req.on("error", (err) => reject(err));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Timeout menghubungi server lisensi."));
    });
    req.write(body);
    req.end();
  });
}

async function activate(licenseKey) {
  const key = String(licenseKey || "").trim().toUpperCase();
  const deviceId = getDeviceId();
  if (!key) return { ok: false, message: "Masukkan kunci lisensi terlebih dahulu." };

  try {
    const { status, data } = await postJson(`${DEFAULT_SERVER}/api/license/activate`, {
      licenseKey: key,
      deviceId,
      deviceName: os.hostname(),
      platform: process.platform,
      accountLimitSupported: true,
    });
    if (!data.ok || status >= 400) {
      cachedStatus.activated = false;
      const msg = data.message || "Aktivasi lisensi gagal.";
      cachedStatus.lastError = msg;
      const lower = msg.toLowerCase();
      const errorType =
        status === 409 || /kuota|batas|penuh|maksimal|slot/.test(lower)
          ? "quota"
          : "invalid";
      return { ok: false, errorType, message: msg, status: getStatus() };
    }

    if (data.proof && !verifyServerProof(data.license, deviceId, data.proof, { checkFreshness: true })) {
      cachedStatus.activated = false;
      cachedStatus.lastError = "Tanda tangan verifikasi server tidak valid.";
      return { ok: false, errorType: "invalid", message: cachedStatus.lastError, status: getStatus() };
    }

    const record = {
      key,
      deviceId,
      license: data.license,
      proof: data.proof || null,
      verifiedAt: new Date().toISOString(),
    };
    record.localSeal = sealLocalRecord(record);
    saveLicense(record);
    cachedStatus.activated = true;
    cachedStatus.license = data.license;
    cachedStatus.lastError = "";
    return { ok: true, message: data.message || "Lisensi berhasil diaktifkan!", status: getStatus() };
  } catch (err) {
    return {
      ok: false,
      errorType: "network",
      message: "Layanan lisensi tidak dapat dijangkau saat ini. Periksa koneksi internet Anda lalu coba lagi.",
      status: getStatus(),
    };
  }
}

async function verifyOnStartup() {
  const deviceId = getDeviceId();
  const saved = readSavedLicense();
  if (!saved?.key || saved.deviceId !== deviceId || !isLocalRecordIntact(saved, deviceId)) {
    cachedStatus.activated = false;
    cachedStatus.license = null;
    if (saved && !isLocalRecordIntact(saved, deviceId)) {
      clearSavedLicense();
      cachedStatus.lastError = "Data lisensi lokal tidak valid. Silakan aktivasi ulang.";
    }
    return getStatus();
  }

  try {
    const { status, data } = await postJson(`${DEFAULT_SERVER}/api/license/verify`, {
      licenseKey: saved.key,
      deviceId,
      accountLimitSupported: true,
    });
    if (data.ok && status < 400) {
      if (data.proof && !verifyServerProof(data.license, deviceId, data.proof, { checkFreshness: true })) {
        cachedStatus.activated = false;
        cachedStatus.license = null;
        cachedStatus.lastError = "Tanda tangan server tidak valid. Hubungi administrator.";
        return getStatus();
      }
      saved.license = data.license;
      if (data.proof) saved.proof = data.proof;
      saved.verifiedAt = new Date().toISOString();
      saved.localSeal = sealLocalRecord(saved);
      saveLicense(saved);
      cachedStatus.activated = true;
      cachedStatus.license = data.license;
      cachedStatus.lastError = "";
    } else {
      cachedStatus.activated = false;
      cachedStatus.license = null;
      cachedStatus.lastError = data.message || "Lisensi tidak lagi aktif pada perangkat ini.";
      clearSavedLicense();
    }
  } catch {
    // Allow 48h offline grace period if previously verified on this exact deviceId
    const lastMs = saved.verifiedAt ? new Date(saved.verifiedAt).getTime() : 0;
    const withinGrace = Date.now() - lastMs < 48 * 60 * 60 * 1000;
    if (withinGrace && saved.license) {
      cachedStatus.activated = true;
      cachedStatus.license = saved.license;
      cachedStatus.lastError = "Mode offline (verifikasi terakhir valid).";
    } else {
      cachedStatus.activated = false;
      cachedStatus.lastError = "Perlu koneksi internet untuk memverifikasi lisensi.";
    }
  }
  return getStatus();
}

async function deactivate() {
  const saved = readSavedLicense();
  const deviceId = getDeviceId();
  if (saved?.key) {
    try {
      await postJson(`${DEFAULT_SERVER}/api/license/deactivate`, {
        licenseKey: saved.key,
        deviceId,
      });
    } catch {
      /* still clear locally */
    }
  }
  clearSavedLicense();
  cachedStatus.activated = false;
  cachedStatus.license = null;
  cachedStatus.lastError = "";
  return { ok: true, message: "Lisensi dilepas dari perangkat ini.", status: getStatus() };
}

/** Berlaku juga saat aplikasi dibiarkan menyala melewati tanggal berakhir. */
function isExpired() {
  const ts = Date.parse(cachedStatus.license?.expiresAt || "");
  return Number.isFinite(ts) && Date.now() > ts;
}

function getStatus() {
  return {
    activated: isActivated(),
    license: cachedStatus.license,
    deviceId: getDeviceId(),
    deviceName: os.hostname(),
    serverUrl: DEFAULT_SERVER,
    lastError:
      cachedStatus.activated && isExpired()
        ? "Masa berlaku lisensi sudah berakhir. Upgrade di Member Area untuk melanjutkan."
        : cachedStatus.lastError || "",
  };
}

function isActivated() {
  return Boolean(cachedStatus.activated) && !isExpired();
}

/** Jumlah akun Muse yang boleh dipakai; Infinity untuk lisensi berbayar. */
function getAccountLimit() {
  const lic = cachedStatus.license;
  return lic?.tier === "free" ? Math.max(1, Number(lic.maxAccounts) || 1) : Infinity;
}

module.exports = {
  getAccountLimit,
  getDeviceId,
  activate,
  verifyOnStartup,
  deactivate,
  getStatus,
  isActivated,
};
