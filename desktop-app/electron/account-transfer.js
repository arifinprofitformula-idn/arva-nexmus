/**
 * account-transfer.js — Ekspor/Impor terenkripsi untuk pindah perangkat.
 * Enkripsi: kata sandi -> scrypt -> AES-256-GCM. Tanpa dependensi eksternal.
 * Berisi akun (termasuk password & secret 2FA), profil VPS, IMAP, dan grup NexPool.
 * Tidak berisi lisensi, sesi login Chrome, maupun Media Vault.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const accounts = require("./accounts-store");
const vpsStore = require("./vps-profiles-store");
const musepoolStore = require("./musepool-store");
const imapOtp = require("./imap-otp");
const { APP_DIR } = require("./proxy-core");

const FORMAT = "arva-nexmus-transfer";
const VERSION = 1;
const MIN_PASSWORD = 8;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_KEY_BYTES = 64 * 1024;
// Parameter KDF dikunci per versi: nilai dari berkas tidak dipercaya.
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const AAD = Buffer.from(`${FORMAT}:${VERSION}`);

function deriveKey(password, salt) {
  return crypto.scryptSync(String(password).normalize("NFKC"), salt, 32, SCRYPT);
}

function encrypt(payload, password) {
  if (String(password || "").length < MIN_PASSWORD) {
    throw new Error(`Kata sandi minimal ${MIN_PASSWORD} karakter.`);
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(password, salt), iv);
  cipher.setAAD(AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  });
}

function decrypt(text, password) {
  let box = null;
  try {
    box = JSON.parse(text);
  } catch {
    /* ditangani di bawah */
  }
  if (box?.format !== FORMAT) throw new Error("Berkas ini bukan ekspor Arva Nexmus.");
  if (box.version !== VERSION) throw new Error("Versi berkas ekspor tidak didukung. Perbarui aplikasi.");
  try {
    const salt = Buffer.from(String(box.salt), "base64");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveKey(password, salt),
      Buffer.from(String(box.iv), "base64"),
      { authTagLength: 16 }
    );
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(String(box.tag), "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(String(box.data), "base64")), decipher.final()]);
    return JSON.parse(plain.toString("utf8"));
  } catch {
    throw new Error("Kata sandi salah atau berkas rusak.");
  }
}

function readKeyFile(filePath) {
  try {
    if (!filePath || fs.statSync(filePath).size > MAX_KEY_BYTES) return "";
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

function buildPayload() {
  const cfg = vpsStore.loadConfig();
  const pool = musepoolStore.exportPool();
  return {
    exportedAt: new Date().toISOString(),
    accounts: accounts.listAccounts(),
    vps: {
      ...cfg,
      lastGeo: null,
      vpsProfiles: cfg.vpsProfiles
        .filter((p) => String(p.vpsIp || "").trim())
        .map((p) => ({ ...p, privateKeyContent: readKeyFile(p.privateKeyPath) })),
    },
    imap: imapOtp.exportConfig(),
    pool,
  };
}

/** Kunci SSH ikut di dalam berkas; tulis ulang ke folder data perangkat baru. */
function restoreKeyFiles(profiles) {
  const known = new Set(vpsStore.loadConfig().vpsProfiles.map((p) => p.id));
  return profiles.map((profile) => {
    const { privateKeyContent, ...p } = profile || {};
    if (!privateKeyContent || known.has(p.id)) return p;
    const dir = path.join(APP_DIR, "imported-keys");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${crypto.randomUUID()}.pem`);
    fs.writeFileSync(file, String(privateKeyContent), { encoding: "utf8", mode: 0o600 });
    return { ...p, privateKeyPath: file };
  });
}

/** Hanya menambah data yang belum ada; data di perangkat ini tidak ditimpa. */
function applyPayload(payload) {
  if (!Array.isArray(payload?.accounts)) throw new Error("Isi berkas ekspor tidak valid.");
  const acc = accounts.importAccounts(payload.accounts);
  const vps = payload.vps || {};
  const vpsAdded = vpsStore.importProfiles({
    ...vps,
    vpsProfiles: restoreKeyFiles(Array.isArray(vps.vpsProfiles) ? vps.vpsProfiles : []),
  });
  musepoolStore.importPool(payload.pool, acc.addedIds);
  const imapApplied = imapOtp.importConfig(payload.imap);
  return { added: acc.addedIds.length, skipped: acc.skipped, vpsAdded, imapApplied };
}

module.exports = { MIN_PASSWORD, MAX_FILE_BYTES, encrypt, decrypt, buildPayload, applyPayload };
