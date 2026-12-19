/**
 * Cardly.digital REST API v1 Client for Arva Nexmus Desktop.
 *
 * Security:
 * - Stores user's personal Cardly API key (`cdl_live_...`) locally using Electron
 *   `safeStorage` (Windows DPAPI encryption). Never sent to Arva Nexmus servers.
 * - Full PAN and CVV returned by POST /cards/:id/reveal are kept strictly in RAM
 *   during form fill and NEVER written to disk, logs, or returned to renderer UI.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { safeStorage } = require("electron");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const CARDLY_BASE_URL = "https://cardly.digital/api/v1";
const CONFIG_FILE = path.join(APP_DIR, "cardly-config.json");

function encryptSecret(plain) {
  const text = String(plain || "").trim();
  if (!text) return "";
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return "enc:" + safeStorage.encryptString(text).toString("base64");
    }
  } catch {
    /* fallback below */
  }
  return "b64:" + Buffer.from(text, "utf8").toString("base64");
}

function decryptSecret(stored) {
  const s = String(stored || "").trim();
  if (!s) return "";
  try {
    if (s.startsWith("enc:")) {
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(s.slice(4), "base64"));
      }
      return "";
    }
    if (s.startsWith("b64:")) {
      return Buffer.from(s.slice(4), "base64").toString("utf8");
    }
  } catch {
    return "";
  }
  return s;
}

function maskApiKey(key) {
  const k = String(key || "").trim();
  if (!k) return "";
  if (k.length <= 14) return k.slice(0, 4) + "••••" + k.slice(-3);
  return k.slice(0, 10) + "••••••" + k.slice(-4);
}

function loadRawConfig() {
  ensureAppDir();
  if (!fs.existsSync(CONFIG_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveRawConfig(cfg) {
  ensureAppDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf8");
}

function getApiKey() {
  const raw = loadRawConfig();
  return decryptSecret(raw.apiKeyEnc || "");
}

function getPublicConfig() {
  const raw = loadRawConfig();
  const key = decryptSecret(raw.apiKeyEnc || "");
  return {
    configured: Boolean(key),
    maskedKey: maskApiKey(key),
    defaultCategory: String(raw.defaultCategory || "General").trim(),
    defaultCardholderName: String(raw.defaultCardholderName || "").trim(),
    defaultZipCode: String(raw.defaultZipCode || "10001").trim(),
    autoMode: raw.autoMode === "reuse_active" ? "reuse_active" : "create_new",
    updatedAt: raw.updatedAt || "",
  };
}

function saveConfig({ apiKey, defaultCategory, defaultCardholderName, defaultZipCode, autoMode } = {}) {
  const raw = loadRawConfig();
  const next = {
    ...raw,
    defaultCategory: String(defaultCategory ?? raw.defaultCategory ?? "General").trim() || "General",
    defaultCardholderName: String(defaultCardholderName ?? raw.defaultCardholderName ?? "").trim().slice(0, 80),
    defaultZipCode: String(defaultZipCode ?? raw.defaultZipCode ?? "10001").trim().slice(0, 20) || "10001",
    autoMode: autoMode === "reuse_active" ? "reuse_active" : autoMode === "create_new" ? "create_new" : raw.autoMode || "create_new",
    updatedAt: new Date().toISOString(),
  };

  if (typeof apiKey === "string" && apiKey.trim()) {
    const cleanKey = apiKey.trim();
    if (cleanKey.length < 10) {
      return { ok: false, message: "Format API Key Cardly terlalu pendek. Salin kunci lengkap (cdl_live_...) dari dashboard Cardly." };
    }
    next.apiKeyEnc = encryptSecret(cleanKey);
  }

  saveRawConfig(next);
  return { ok: true, config: getPublicConfig() };
}

function clearApiKey() {
  const raw = loadRawConfig();
  delete raw.apiKeyEnc;
  raw.updatedAt = new Date().toISOString();
  saveRawConfig(raw);
  return { ok: true, config: getPublicConfig() };
}

function extractCardlyError(json, status) {
  if (json && typeof json === "object") {
    if (json.error && typeof json.error === "object" && json.error.message) {
      return String(json.error.message);
    }
    if (typeof json.message === "string" && json.message.trim()) {
      return json.message.trim();
    }
    if (typeof json.error === "string" && json.error.trim()) {
      return json.error.trim();
    }
  }
  if (status === 401 || status === 403) return "API Key Cardly tidak valid atau tidak memiliki izin.";
  if (status === 402) return "Saldo sewa Cardly tidak mencukupi. Silakan isi saldo di dashboard cardly.digital.";
  if (status === 429) return "Terlalu banyak permintaan ke Cardly. Tunggu sebentar lalu coba lagi.";
  return `Permintaan ke Cardly gagal (HTTP ${status || "network"}).`;
}

async function cardlyRequest(endpoint, { method = "GET", body = null, headers = {}, apiKeyOverride = "", timeoutMs = 25000 } = {}) {
  const key = String(apiKeyOverride || getApiKey() || "").trim();
  if (!key) {
    return { ok: false, status: 401, message: "API Key Cardly belum diatur. Simpan API Key di menu Lisensi & Pengaturan." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const reqHeaders = {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      ...headers,
    };
    const opts = { method, headers: reqHeaders, signal: controller.signal };
    if (body !== null) {
      reqHeaders["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(`${CARDLY_BASE_URL}${endpoint}`, opts);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, message: extractCardlyError(json, res.status), raw: json };
    }
    return { ok: true, status: res.status, data: json };
  } catch (err) {
    const msg = err?.name === "AbortError"
      ? "Koneksi ke cardly.digital timeout. Periksa koneksi internet Anda."
      : `Gagal terhubung ke cardly.digital: ${err?.message || "network error"}`;
    return { ok: false, status: 0, message: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function getBalance(apiKeyOverride = "") {
  const r = await cardlyRequest("/balance", { apiKeyOverride });
  if (!r.ok) return r;
  const d = r.data || {};
  return {
    ok: true,
    balance: Number(d.balance || 0),
    currency: String(d.currency || "IDR"),
    cardPrice: Number(d.card_price || 500),
  };
}

async function listActiveCards(apiKeyOverride = "") {
  const r = await cardlyRequest("/cards?status=active&limit=20", { apiKeyOverride });
  if (!r.ok) return r;
  const items = Array.isArray(r.data?.items) ? r.data.items : [];
  return {
    ok: true,
    items: items.map((c) => ({
      id: String(c.id || ""),
      status: String(c.status || ""),
      title: String(c.title || ""),
      last4: String(c.last4 || ""),
      brand: String(c.brand || "visa"),
      currency: String(c.currency || "USD"),
      category: String(c.category || ""),
      balanceCents: Number(c.balance || 0),
      capCents: Number(c.cap || 0),
      spentCents: Number(c.spent || 0),
      createdAt: Number(c.created_at || 0),
      expiresAt: Number(c.expires_at || 0),
    })),
  };
}

async function getCardById(cardId) {
  const id = String(cardId || "").trim();
  if (!id) return { ok: false, message: "ID kartu Cardly kosong." };
  const r = await cardlyRequest(`/cards/${encodeURIComponent(id)}`);
  if (!r.ok) return r;
  return { ok: true, card: r.data || {} };
}

async function createCard({ title, category, idempotencyKey }) {
  const cfg = getPublicConfig();
  const idem = String(idempotencyKey || `nexmus-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`).slice(0, 80);
  const r = await cardlyRequest("/cards", {
    method: "POST",
    headers: { "Idempotency-Key": idem },
    body: {
      title: String(title || "arva-nexmus").trim().slice(0, 60),
      category: String(category || cfg.defaultCategory || "Advertising & Marketing").trim(),
    },
  });
  if (!r.ok) return r;
  return { ok: true, card: r.data || {} };
}

async function waitUntilCardActive(cardId, { timeoutMs = 45000, intervalMs = 1500, onProgress } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = await getCardById(cardId);
    if (!r.ok) return r;
    const st = String(r.card?.status || "").toLowerCase();
    if (st === "active") {
      return { ok: true, card: r.card };
    }
    if (st === "failed" || st === "terminated" || st === "cancelled" || st === "rejected") {
      return { ok: false, message: `Penerbitan kartu Cardly gagal (status: ${st}).` };
    }
    if (typeof onProgress === "function") {
      onProgress(`Menunggu kartu Cardly aktif (status: ${st || "pending"})…`);
    }
    await new Promise((res) => setTimeout(res, intervalMs));
  }
  return { ok: false, message: "Kartu Cardly masih berstatus pending setelah 45 detik. Cek dashboard cardly.digital lalu coba pilih kartu aktif." };
}

async function revealCard(cardId, { maxAttempts = 3, onProgress } = {}) {
  const id = String(cardId || "").trim();
  if (!id) return { ok: false, message: "ID kartu Cardly kosong." };

  let lastErr = "Gagal mengambil data kartu Cardly.";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1 && typeof onProgress === "function") {
      onProgress(`Penerbit kartu sibuk — mencoba ulang ambil data kartu (${attempt}/${maxAttempts})…`);
    }
    const r = await cardlyRequest(`/cards/${encodeURIComponent(id)}/reveal`, {
      method: "POST",
      timeoutMs: 25000,
    });
    if (r.ok) {
      const d = r.data || {};
      const pan = String(d.pan || "").replace(/\s+/g, "");
      const expiry = String(d.expiry || "").trim();
      const cvv = String(d.cvv || "").trim();
      if (pan && expiry && cvv) {
        return { ok: true, pan, expiry, cvv };
      }
      lastErr = "Respon reveal kartu Cardly tidak lengkap (PAN/Expiry/CVV kosong).";
    } else {
      lastErr = r.message || lastErr;
      // Do not retry auth/not-found/deleted errors
      if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 410) {
        break;
      }
    }
    if (attempt < maxAttempts) {
      await new Promise((res) => setTimeout(res, 2500));
    }
  }
  return { ok: false, message: lastErr };
}

/**
 * Provision (or reuse) an active Cardly virtual Visa card and reveal its sensitive details
 * strictly in memory for automated form fill.
 * Always returns cardId & last4 even if reveal fails so caller can reuse the paid card
 * without charging the user Rp500 twice!
 */
async function provisionAndRevealCard({ accountLabel = "Muse", cardId = "", onProgress } = {}) {
  let targetCardId = String(cardId || "").trim();
  let last4 = "";
  let newlyCreated = false;

  if (!targetCardId) {
    if (typeof onProgress === "function") onProgress("Memeriksa saldo sewa Cardly…");
    const bal = await getBalance();
    if (!bal.ok) return bal;
    if (bal.balance < bal.cardPrice) {
      return {
        ok: false,
        message: `Saldo sewa Cardly (Rp ${bal.balance.toLocaleString("id-ID")}) tidak mencukupi biaya terbit kartu (Rp ${bal.cardPrice.toLocaleString("id-ID")}). Isi saldo di cardly.digital terlebih dahulu.`,
      };
    }

    const safeTitle = `nexmus-${String(accountLabel || "akun").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "akun"}-${Date.now().toString(36).slice(-4)}`;
    if (typeof onProgress === "function") onProgress("Menerbitkan kartu virtual Visa di Cardly…");
    const created = await createCard({ title: safeTitle });
    if (!created.ok) return created;

    targetCardId = String(created.card?.id || "").trim();
    if (!targetCardId) return { ok: false, message: "Cardly tidak mengembalikan ID kartu baru." };
    newlyCreated = true;

    if (String(created.card?.status || "").toLowerCase() !== "active") {
      const ready = await waitUntilCardActive(targetCardId, { onProgress });
      if (!ready.ok) return { ...ready, cardId: targetCardId, last4, newlyCreated };
      last4 = String(ready.card?.last4 || "");
    } else {
      last4 = String(created.card?.last4 || "");
    }
  } else {
    if (typeof onProgress === "function") onProgress("Memverifikasi kartu aktif Cardly…");
    const existing = await getCardById(targetCardId);
    if (!existing.ok) return existing;
    if (String(existing.card?.status || "").toLowerCase() !== "active") {
      return { ok: false, message: `Kartu Cardly terpilih sudah tidak aktif (status: ${existing.card?.status || "expired"}).` };
    }
    last4 = String(existing.card?.last4 || "");
  }

  if (typeof onProgress === "function") onProgress(`Mengambil data kartu Visa •••• ${last4 || "baru"}…`);
  const revealed = await revealCard(targetCardId, { maxAttempts: 3, onProgress });
  if (!revealed.ok) {
    return {
      ok: false,
      cardId: targetCardId,
      last4,
      newlyCreated,
      message: `${revealed.message} Kartu Visa •••• ${last4 || targetCardId} sudah dipilih otomatis — klik Coba Lagi tanpa memotong saldo ulang.`,
    };
  }

  return {
    ok: true,
    cardId: targetCardId,
    last4: last4 || revealed.pan.slice(-4),
    newlyCreated,
    pan: revealed.pan,
    expiry: revealed.expiry,
    cvv: revealed.cvv,
  };
}

module.exports = {
  getPublicConfig,
  saveConfig,
  clearApiKey,
  getBalance,
  listActiveCards,
  getCardById,
  createCard,
  waitUntilCardActive,
  revealCard,
  provisionAndRevealCard,
};
