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
    });
    if (!data.ok || status >= 400) {
      cachedStatus.activated = false;
      cachedStatus.lastError = data.message || "Aktivasi lisensi gagal.";
      return { ok: false, message: cachedStatus.lastError, status: getStatus() };
    }

    const record = {
      key,
      deviceId,
      license: data.license,
      verifiedAt: new Date().toISOString(),
    };
    saveLicense(record);
    cachedStatus.activated = true;
    cachedStatus.license = data.license;
    cachedStatus.lastError = "";
    return { ok: true, message: data.message || "Lisensi berhasil diaktifkan!", status: getStatus() };
  } catch (err) {
    return {
      ok: false,
      message: `Tidak dapat menghubungi server lisensi (${DEFAULT_SERVER}): ${err.message || err}`,
      status: getStatus(),
    };
  }
}

async function verifyOnStartup() {
  const deviceId = getDeviceId();
  const saved = readSavedLicense();
  if (!saved?.key || saved.deviceId !== deviceId) {
    cachedStatus.activated = false;
    cachedStatus.license = null;
    return getStatus();
  }

  try {
    const { status, data } = await postJson(`${DEFAULT_SERVER}/api/license/verify`, {
      licenseKey: saved.key,
      deviceId,
    });
    if (data.ok && status < 400) {
      saved.license = data.license;
      saved.verifiedAt = new Date().toISOString();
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

function getStatus() {
  return {
    activated: Boolean(cachedStatus.activated),
    license: cachedStatus.license,
    deviceId: getDeviceId(),
    deviceName: os.hostname(),
    serverUrl: DEFAULT_SERVER,
    lastError: cachedStatus.lastError || "",
  };
}

function isActivated() {
  return Boolean(cachedStatus.activated);
}

module.exports = {
  getDeviceId,
  activate,
  verifyOnStartup,
  deactivate,
  getStatus,
  isActivated,
};
