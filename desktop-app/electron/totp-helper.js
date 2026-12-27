/**
 * totp-helper.js — Pure Node.js RFC 6238 TOTP (6-digit, 30s, SHA-1)
 * Tanpa dependensi eksternal. Digunakan secara lokal untuk menyalin kode 2FA 1-klik.
 */
const crypto = require("crypto");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function normalizeSecret(raw) {
  let s = String(raw || "").trim();
  // Dukung format otpauth://totp/... ?secret=XXXX
  if (/^otpauth:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      s = u.searchParams.get("secret") || "";
    } catch {
      /* ignore */
    }
  }
  return s.toUpperCase().replace(/[^A-Z2-7]/g, "");
}

function decodeBase32(secret) {
  const clean = normalizeSecret(secret);
  if (clean.length < 8) return null;
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotp(secret, { stepSec = 30, digits = 6, nowMs = Date.now() } = {}) {
  const key = decodeBase32(secret);
  if (!key || key.length < 5) {
    return { ok: false, message: "Secret 2FA tidak valid (harus Base32 minimal 8 karakter)." };
  }
  const epochSec = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSec / stepSec);
  const remainingSec = stepSec - (epochSec % stepSec);

  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  const code = String(binCode % mod).padStart(digits, "0");
  return { ok: true, code, remainingSec };
}

module.exports = { normalizeSecret, generateTotp };
