/**
 * adb-emulator.js — Pendamping opsional 1 Emulator Android (ADB) untuk Guided Signup 1-per-1.
 * - Strictly 1 emulator aktif per sesi (bukan parallel farming / bukan abuse tool).
 * - Tidak melakukan rotasi Device ID, spoofing, atau bypass CAPTCHA.
 * - Mendukung AVD standar (emulator-5554) maupun MuMu Player lokal (127.0.0.1:16384 / 7555).
 */
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

function findAdbExe() {
  const candidates = [];
  if (process.env.ANDROID_HOME) {
    candidates.push(path.join(process.env.ANDROID_HOME, "platform-tools", "adb.exe"));
  }
  if (process.env.ANDROID_SDK_ROOT) {
    candidates.push(path.join(process.env.ANDROID_SDK_ROOT, "platform-tools", "adb.exe"));
  }
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, "Android", "Sdk", "platform-tools", "adb.exe"));
  }
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return "adb";
}

function runAdb(args, timeoutMs = 8000) {
  const adb = findAdbExe();
  return new Promise((resolve) => {
    execFile(adb, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        return resolve({
          ok: false,
          stdout: String(stdout || ""),
          stderr: String(stderr || err.message || ""),
        });
      }
      resolve({ ok: true, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

// MuMu tidak otomatis muncul di `adb devices`; port: instance 0-2 (MuMu 12) dan versi lama.
const MUMU_PORTS = [16384, 16416, 16448, 7555];

async function listDevicesConnectingMumu() {
  const first = await runAdb(["devices", "-l"], 6000);
  if (!first.ok || /^\S+\s+device\b/m.test(first.stdout)) return first;
  await Promise.all(MUMU_PORTS.map((port) => runAdb(["connect", `127.0.0.1:${port}`], 4000)));
  return runAdb(["devices", "-l"], 6000);
}

async function listOnlineEmulators() {
  const res = await listDevicesConnectingMumu();
  if (!res.ok) {
    return {
      ok: false,
      adbFound: false,
      devices: [],
      message: "ADB tidak ditemukan. Pastikan Android SDK / Emulator (atau MuMu Player) terpasang.",
    };
  }
  const lines = res.stdout.split(/\r?\n/).slice(1);
  const devices = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const serial = parts[0] || "";
    const state = parts[1] || "";
    if (!serial || state !== "device") continue;
    const modelMatch = line.match(/model:([^\s]+)/);
    const isEmu = /^emulator-/i.test(serial) || /^127\.0\.0\.1:/i.test(serial) || /localhost:/i.test(serial);
    devices.push({
      serial,
      model: modelMatch ? modelMatch[1].replace(/_/g, " ") : serial,
      isEmulator: isEmu,
    });
  }
  // Batasi tampilkan 1 emulator utama (atau perangkat pertama yang online)
  const primary = devices.find((d) => d.isEmulator) || devices[0] || null;
  return {
    ok: true,
    adbFound: true,
    device: primary,
    devices: primary ? [primary] : [],
    message: primary
      ? `1 emulator siap: ${primary.model} (${primary.serial})`
      : "Belum ada emulator Android yang menyala. Nyalakan 1 emulator (AVD / MuMu Player) terlebih dahulu.",
  };
}

async function openSignupOnSingleEmulator(targetUrl = "https://muse.ai/join", preferredSerial = "") {
  const status = await listOnlineEmulators();
  if (!status.ok) return status;
  const dev = preferredSerial
    ? status.devices.find((d) => d.serial === preferredSerial) || status.device
    : status.device;
  if (!dev) {
    return {
      ok: false,
      message: "Tidak ada emulator Android aktif. Nyalakan 1 emulator (AVD / MuMu) dulu, lalu coba lagi.",
    };
  }
  const requested = /^https:\/\//i.test(String(targetUrl || "").trim())
    ? String(targetUrl).trim()
    : "https://muse.ai/";
  // Di HP, muse.ai/join selalu dialihkan ke Play Store; halaman utama menampilkan form daftar web.
  const safeUrl = requested.replace(/^https:\/\/(?:www\.)?muse\.ai\/join\/?(?=$|\?|#)/i, "https://muse.ai/");
  const openRes = await runAdb(
    ["-s", dev.serial, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", safeUrl],
    10000
  );
  if (!openRes.ok) {
    return {
      ok: false,
      message: `Gagal membuka halaman pendaftaran di ${dev.serial}: ${openRes.stderr || "ADB error"}`,
    };
  }
  return {
    ok: true,
    serial: dev.serial,
    model: dev.model,
    message: `Halaman pendaftaran dibuka di 1 emulator (${dev.model} · ${dev.serial}). Selesaikan verifikasi secara manual di emulator.`,
  };
}

module.exports = { listOnlineEmulators, openSignupOnSingleEmulator };
