const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const https = require("https");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const USERS_FILE = path.join(APP_DIR, "users.json");
const LEGACY_AUTH_FILE = path.join(APP_DIR, "auth.json");
const RESET_TOKENS_FILE = path.join(APP_DIR, "password-resets.json");
const SESSION_COOKIE = "nexmus_sid";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes

/** @type {Map<string, { userId: string, username: string, email: string, name: string, role: string, expiresAt: number }>} */
const sessions = new Map();

/** Simple in-memory rate limit for login/register/reset attempts per IP */
const rateLimits = new Map();

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, keyHex] = stored.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function sha256Hex(raw) {
  return crypto.createHash("sha256").update(String(raw)).digest("hex");
}

const PLACEHOLDER_ACCOUNT_RE = /hubungi\s*admin|lengkapi\s*di\s*pengaturan|belum\s*diatur/i;

function isPlaceholderAccountNumber(val) {
  const s = String(val || "").trim();
  return !s || PLACEHOLDER_ACCOUNT_RE.test(s);
}

function sanitizeAccountNumber(val) {
  const s = String(val || "").trim();
  return PLACEHOLDER_ACCOUNT_RE.test(s) ? "" : s;
}

function defaultPortalConfig() {
  return {
    configVersion: 1,
    updatedAt: null,
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    demoVideos: {
      desktopUrl: "",
      mobileUrl: "",
    },
    paymentInfo: {
      bankName: "",
      accountNumber: "",
      accountHolder: "Arva Kreasi Digital",
      qrisImageUrl: "",
      whatsappNumber: "",
      instructions:
        "Transfer sesuai total tagihan akhir, lalu kirim bukti pembayaran melalui Member Area agar Admin segera memverifikasi.",
    },
    emailConfig: {
      resendApiKey: process.env.RESEND_API_KEY || "",
      fromEmail: process.env.MAIL_FROM || "Arva Nexmus <noreply@arvakreasidigital.tech>",
    },
    auditLog: [],
  };
}

function saveStore(store) {
  ensureAppDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(store, null, 2), "utf8");
}

function loadStore() {
  ensureAppDir();
  if (fs.existsSync(USERS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        if (typeof parsed.allowSelfRegister !== "boolean") {
          parsed.allowSelfRegister = true;
        }
        if (!parsed.portalConfig) {
          parsed.portalConfig = defaultPortalConfig();
        }
        return parsed;
      }
    } catch {
      /* fallback to migration/default */
    }
  }

  let adminUsername = (process.env.NEXMUS_USER || "admin").trim();
  let adminHash = hashPassword(process.env.NEXMUS_PASS || "arvanexmus2026");

  if (fs.existsSync(LEGACY_AUTH_FILE)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_AUTH_FILE, "utf8"));
      if (legacy?.username && legacy?.passwordHash) {
        adminUsername = String(legacy.username).trim();
        adminHash = legacy.passwordHash;
      }
    } catch {
      /* ignore */
    }
  }

  const adminUser = {
    id: uuidv4(),
    username: adminUsername,
    email: process.env.ADMIN_EMAIL || "",
    name: "Administrator",
    role: "admin",
    passwordHash: adminHash,
    createdAt: new Date().toISOString(),
  };

  const store = {
    allowSelfRegister: true,
    portalConfig: defaultPortalConfig(),
    users: [adminUser],
  };
  saveStore(store);
  return store;
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email || "",
    name: u.name || u.username,
    role: u.role || "user",
    googleLinked: Boolean(u.googleSub),
    avatarUrl: u.avatarUrl || "",
    createdAt: u.createdAt,
  };
}

function getPrimaryAdmin() {
  const store = loadStore();
  return store.users.find((u) => u.role === "admin") || store.users[0];
}

function getEffectiveGoogleClientId(store = loadStore()) {
  return String(process.env.GOOGLE_CLIENT_ID || store.portalConfig?.googleClientId || "").trim();
}

function getAuthSettings() {
  const store = loadStore();
  const googleClientId = getEffectiveGoogleClientId(store);
  const resendConfigured = Boolean(
    process.env.RESEND_API_KEY || store.portalConfig?.emailConfig?.resendApiKey
  );
  return {
    allowSelfRegister: Boolean(store.allowSelfRegister),
    googleClientId,
    googleSignInEnabled: Boolean(googleClientId),
    emailResetConfigured: resendConfigured,
  };
}

function getPaymentInfo() {
  const store = loadStore();
  const raw = {
    ...defaultPortalConfig().paymentInfo,
    ...(store.portalConfig?.paymentInfo || {}),
  };
  const accountNumber = sanitizeAccountNumber(raw.accountNumber);
  const bankName = String(raw.bankName || "").trim();
  const accountHolder = String(raw.accountHolder || "").trim();
  const isComplete = Boolean(bankName && accountNumber && accountHolder);
  return {
    bankName,
    accountNumber,
    accountHolder,
    qrisImageUrl: String(raw.qrisImageUrl || "").trim(),
    whatsappNumber: String(raw.whatsappNumber || "").trim(),
    instructions: String(raw.instructions || "").trim(),
    isComplete,
  };
}

function getDemoVideos() {
  const store = loadStore();
  return {
    desktopUrl: String(store.portalConfig?.demoVideos?.desktopUrl || "").trim(),
    mobileUrl: String(store.portalConfig?.demoVideos?.mobileUrl || "").trim(),
  };
}

function getAdminPortalConfig() {
  const store = loadStore();
  const cfg = store.portalConfig || defaultPortalConfig();
  const googleClientId = getEffectiveGoogleClientId(store);
  const hasEnvGoogle = Boolean(String(process.env.GOOGLE_CLIENT_ID || "").trim());
  const hasEnvResend = Boolean(String(process.env.RESEND_API_KEY || "").trim());
  const hasStoredResend = Boolean(String(cfg.emailConfig?.resendApiKey || "").trim());
  const paymentInfo = getPaymentInfo();

  return {
    configVersion: Number(cfg.configVersion) || 1,
    updatedAt: cfg.updatedAt || null,
    googleClientId,
    googleStatus: googleClientId ? "configured" : "unconfigured",
    googleSource: hasEnvGoogle ? "env" : googleClientId ? "portal" : "none",
    demoVideos: {
      desktopUrl: String(cfg.demoVideos?.desktopUrl || "").trim(),
      mobileUrl: String(cfg.demoVideos?.mobileUrl || "").trim(),
    },
    paymentInfo,
    emailConfig: {
      hasResendApiKey: hasEnvResend || hasStoredResend,
      source: hasEnvResend ? "env" : hasStoredResend ? "portal" : "none",
      fromEmail:
        process.env.MAIL_FROM ||
        cfg.emailConfig?.fromEmail ||
        defaultPortalConfig().emailConfig.fromEmail,
    },
    recentAudit: Array.isArray(cfg.auditLog) ? cfg.auditLog.slice(0, 12) : [],
  };
}

function isPaymentDestinationChanging(currentPay, nextPay) {
  if (!nextPay || typeof nextPay !== "object") return false;
  const curBank = String(currentPay?.bankName || "").trim();
  const curAcc = sanitizeAccountNumber(currentPay?.accountNumber);
  const curHolder = String(currentPay?.accountHolder || "").trim();
  const curQris = String(currentPay?.qrisImageUrl || "").trim();

  const nextBank = nextPay.bankName !== undefined ? String(nextPay.bankName || "").trim() : curBank;
  const nextAcc = nextPay.accountNumber !== undefined ? String(nextPay.accountNumber || "").trim() : curAcc;
  const nextHolder = nextPay.accountHolder !== undefined ? String(nextPay.accountHolder || "").trim() : curHolder;
  const nextQris = nextPay.qrisImageUrl !== undefined ? String(nextPay.qrisImageUrl || "").trim() : curQris;

  return nextBank !== curBank || nextAcc !== curAcc || nextHolder !== curHolder || nextQris !== curQris;
}

function verifyUserPasswordById(userId, password) {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, message: "Pengguna tidak ditemukan." };
  if (!user.passwordHash) {
    return {
      ok: false,
      code: "NO_LOCAL_PASSWORD",
      message: "Akun admin belum memiliki kata sandi lokal. Atur kata sandi di Pengaturan > Keamanan terlebih dahulu.",
    };
  }
  if (!password || !verifyPassword(password, user.passwordHash)) {
    return { ok: false, code: "INVALID_PASSWORD", message: "Kata sandi konfirmasi tidak sesuai." };
  }
  return { ok: true };
}

function updateAdminPortalConfig(patch = {}, options = {}) {
  const store = loadStore();
  const cur = {
    ...defaultPortalConfig(),
    ...(store.portalConfig || {}),
  };
  const currentVersion = Number(cur.configVersion) || 1;

  if (options.expectedVersion !== undefined && options.expectedVersion !== null && options.expectedVersion !== "") {
    if (Number(options.expectedVersion) !== currentVersion) {
      return {
        ok: false,
        code: "CONFLICT",
        status: 409,
        message: "Pengaturan portal telah diubah di sesi lain. Muat ulang halaman sebelum menyimpan perubahan.",
        config: getAdminPortalConfig(),
      };
    }
  }

  const section = options.section || "";
  const changedSections = [];

  if ((!section || section === "google") && typeof patch.googleClientId === "string") {
    const cleanGoogle = patch.googleClientId.trim().slice(0, 220);
    if (cleanGoogle && !/^[a-zA-Z0-9._-]+$/.test(cleanGoogle)) {
      return {
        ok: false,
        status: 400,
        message: "Format Client ID Google tidak valid. Pastikan tidak mengandung spasi atau karakter khusus.",
      };
    }
    cur.googleClientId = cleanGoogle;
    changedSections.push("Login Google");
  }

  if ((!section || section === "demo") && patch.demoVideos && typeof patch.demoVideos === "object") {
    const desktopUrl = String(patch.demoVideos.desktopUrl ?? cur.demoVideos?.desktopUrl ?? "").trim().slice(0, 500);
    const mobileUrl = String(patch.demoVideos.mobileUrl ?? cur.demoVideos?.mobileUrl ?? "").trim().slice(0, 500);
    if (desktopUrl && !/^https:\/\/[^\s]+$/i.test(desktopUrl)) {
      return { ok: false, status: 400, message: "Tautan video desktop harus menggunakan alamat HTTPS yang valid." };
    }
    if (mobileUrl && !/^https:\/\/[^\s]+$/i.test(mobileUrl)) {
      return { ok: false, status: 400, message: "Tautan video ponsel harus menggunakan alamat HTTPS yang valid." };
    }
    cur.demoVideos = { desktopUrl, mobileUrl };
    changedSections.push("Video demo");
  }

  if ((!section || section === "payment") && patch.paymentInfo && typeof patch.paymentInfo === "object") {
    const currentPay = getPaymentInfo();
    const bankName = String(patch.paymentInfo.bankName ?? currentPay.bankName ?? "").trim().slice(0, 120);
    const rawAcc = String(patch.paymentInfo.accountNumber ?? currentPay.accountNumber ?? "").trim().slice(0, 120);
    const accountHolder = String(patch.paymentInfo.accountHolder ?? currentPay.accountHolder ?? "").trim().slice(0, 120);
    const qrisImageUrl = String(patch.paymentInfo.qrisImageUrl ?? currentPay.qrisImageUrl ?? "").trim().slice(0, 500);
    const whatsappNumber = String(patch.paymentInfo.whatsappNumber ?? currentPay.whatsappNumber ?? "").trim().slice(0, 32);
    const instructions = String(patch.paymentInfo.instructions ?? currentPay.instructions ?? "").trim().slice(0, 600);

    if (PLACEHOLDER_ACCOUNT_RE.test(rawAcc)) {
      return {
        ok: false,
        status: 400,
        message: "Nomor rekening atau e-wallet tidak boleh berisi teks placeholder. Masukkan nomor tujuan resmi.",
      };
    }
    if (section === "payment" && (!bankName || !rawAcc || !accountHolder)) {
      return {
        ok: false,
        status: 400,
        message: "Lengkapi metode pembayaran, nomor rekening/e-wallet, dan nama penerima.",
      };
    }
    if (qrisImageUrl && !/^https:\/\/[^\s]+$/i.test(qrisImageUrl)) {
      return {
        ok: false,
        status: 400,
        message: "Tautan gambar QRIS harus menggunakan alamat HTTPS yang valid.",
      };
    }

    const destChanged = isPaymentDestinationChanging(currentPay, {
      bankName,
      accountNumber: rawAcc,
      accountHolder,
      qrisImageUrl,
    });
    if (destChanged && options.requireReauthForPayment && !options.reauthVerified) {
      return {
        ok: false,
        code: "REAUTH_REQUIRED",
        status: 403,
        message: "Perubahan tujuan pembayaran memerlukan verifikasi kata sandi administrator.",
      };
    }

    cur.paymentInfo = {
      bankName,
      accountNumber: rawAcc,
      accountHolder,
      qrisImageUrl,
      whatsappNumber,
      instructions,
    };
    changedSections.push(destChanged ? "Pembayaran (tujuan transfer diperbarui)" : "Pembayaran");
  }

  if ((!section || section === "email") && patch.emailConfig && typeof patch.emailConfig === "object") {
    cur.emailConfig = { ...(cur.emailConfig || {}) };
    if (patch.emailConfig.clearResendApiKey === true) {
      cur.emailConfig.resendApiKey = "";
      changedSections.push("Email pemulihan (kunci API dihapus)");
    } else if (typeof patch.emailConfig.resendApiKey === "string" && patch.emailConfig.resendApiKey.trim()) {
      cur.emailConfig.resendApiKey = patch.emailConfig.resendApiKey.trim();
      changedSections.push("Email pemulihan (kunci API diganti)");
    }
    if (typeof patch.emailConfig.fromEmail === "string" && patch.emailConfig.fromEmail.trim()) {
      cur.emailConfig.fromEmail = patch.emailConfig.fromEmail.trim().slice(0, 160);
      if (!changedSections.some((s) => s.startsWith("Email"))) {
        changedSections.push("Email pemulihan");
      }
    }
  }

  cur.configVersion = currentVersion + 1;
  cur.updatedAt = new Date().toISOString();
  if (!Array.isArray(cur.auditLog)) cur.auditLog = [];
  if (changedSections.length) {
    cur.auditLog.unshift({
      at: cur.updatedAt,
      actorId: options.actor?.userId || "",
      actorName: options.actor?.name || options.actor?.username || "Administrator",
      section: section || "all",
      summary: `Memperbarui ${changedSections.join(", ")}`,
    });
    cur.auditLog = cur.auditLog.slice(0, 50);
  }

  store.portalConfig = cur;
  saveStore(store);
  return {
    ok: true,
    message: "Perubahan pengaturan portal berhasil disimpan.",
    config: getAdminPortalConfig(),
  };
}

function setAllowSelfRegister(allowed) {
  const store = loadStore();
  store.allowSelfRegister = Boolean(allowed);
  saveStore(store);
  return { ok: true, allowSelfRegister: store.allowSelfRegister };
}

function listUsers() {
  return loadStore().users.map(publicUser);
}

function findUserById(id) {
  return loadStore().users.find((u) => u.id === id) || null;
}

function findUserByEmail(email) {
  const clean = normalizeEmail(email);
  if (!clean) return null;
  return loadStore().users.find((u) => u.email && normalizeEmail(u.email) === clean) || null;
}

/**
 * Ensure a Member Area account exists for a paid Scalev buyer.
 * If newly created, generates a 24-hour password-setup link via the existing reset-password flow.
 */
function ensurePaidBuyerAccount({ name, email }) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, message: "Email pembeli tidak valid." };
  }
  const existing = findUserByEmail(cleanEmail);
  if (existing) {
    return { ok: true, user: publicUser(existing), isNewUser: false, setupToken: "" };
  }

  const store = loadStore();
  const baseUser =
    cleanEmail.split("@")[0].replace(/[^a-z0-9._-]/g, "").slice(0, 20) || "member";
  let candidate = baseUser.length >= 3 ? baseUser : `usr${baseUser}`;
  while (store.users.some((u) => normalizeUsername(u.username) === candidate)) {
    candidate = `${baseUser.slice(0, 16)}_${crypto.randomBytes(2).toString("hex")}`;
  }

  const randomPlaceholderPassword = crypto.randomBytes(24).toString("hex");
  const newUser = {
    id: uuidv4(),
    username: candidate,
    email: cleanEmail,
    name: String(name || "").trim() || candidate,
    role: "user",
    passwordHash: hashPassword(randomPlaceholderPassword),
    createdAt: new Date().toISOString(),
    provisionedBy: "scalev",
  };
  store.users.push(newUser);
  saveStore(store);

  // Create 24-hour single-use password setup token
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const tokens = loadResetTokens().filter((t) => t.userId !== newUser.id);
  tokens.push({
    userId: newUser.id,
    email: newUser.email,
    tokenHash,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  saveResetTokens(tokens);

  return { ok: true, user: publicUser(newUser), isNewUser: true, setupToken: rawToken };
}

async function sendScalevAccessEmail({ user, isNewUser, setupToken, orderCode, planName, issuedKeys = [], originUrl }) {
  if (!user?.email) return { ok: false, skipped: true };
  const store = loadStore();
  const resendKey = process.env.RESEND_API_KEY || store.portalConfig?.emailConfig?.resendApiKey || "";
  if (!resendKey) return { ok: false, skipped: true, reason: "RESEND_API_KEY belum diatur" };

  const fromEmail =
    process.env.MAIL_FROM ||
    store.portalConfig?.emailConfig?.fromEmail ||
    "Arva Nexmus <noreply@arvakreasidigital.tech>";
  const base = String(originUrl || process.env.APP_BASE_URL || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "");
  const ctaUrl = isNewUser && setupToken ? `${base}/reset-password?token=${setupToken}` : `${base}/login`;
  const ctaLabel = isNewUser && setupToken ? "Buat Kata Sandi & Masuk" : "Masuk ke Member Area";
  const keysHtml = issuedKeys.length
    ? `<div style="margin:16px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
        <div style="font-size:12px;color:#475569;margin-bottom:4px;">Kunci Lisensi Lifetime Anda:</div>
        <div style="font-family:Consolas,monospace;font-size:15px;font-weight:700;color:#2563EB;">${issuedKeys.join("<br/>")}</div>
      </div>`
    : "";

  try {
    await postResendEmail({
      apiKey: resendKey,
      from: fromEmail,
      to: user.email,
      subject: isNewUser
        ? `Akses Arva Nexmus Aktif — Buat Kata Sandi (${orderCode})`
        : `Lisensi Arva Nexmus Anda Sudah Aktif (${orderCode})`,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0F172A;">
        <h2 style="margin:0 0 10px;">Pembayaran Lunas · Akses Aktif</h2>
        <p>Halo <strong>${user.name || user.username}</strong>,</p>
        <p>Terima kasih atas pembelian <strong>${planName}</strong> (Pesanan <strong>${orderCode}</strong>). Lisensi Lifetime Anda sudah aktif di Member Area.</p>
        ${keysHtml}
        <p>${
          isNewUser
            ? "Klik tombol di bawah ini untuk membuat kata sandi akun Member Area Anda (tautan berlaku 24 jam):"
            : "Silakan masuk ke Member Area untuk mengunduh aplikasi dan melihat kunci lisensi Anda:"
        }</p>
        <p style="margin:22px 0;"><a href="${ctaUrl}" style="background:#2563EB;color:#FFFFFF;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">${ctaLabel}</a></p>
        <p style="font-size:12px;color:#64748B;">Jika tautan kedaluwarsa, Anda dapat menggunakan menu Lupa Kata Sandi di halaman login dengan email ini.</p>
      </div>`,
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}

function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}

function validateUsername(username) {
  if (!username || username.length < 3 || username.length > 30) {
    return "Username harus 3–30 karakter.";
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return "Username hanya boleh huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).";
  }
  return null;
}

function registerUser({ name, username, email = "", password, role = "user" }) {
  const store = loadStore();
  const cleanEmail = normalizeEmail(email);
  let cleanUser = normalizeUsername(username);
  if (!cleanUser && cleanEmail) {
    // Username otomatis harus selalu valid dan unik (mis. budi@gmail.com vs budi@yahoo.com).
    let base = cleanEmail.split("@")[0].replace(/[^a-z0-9._-]/g, "").slice(0, 24);
    if (base.length < 3) base = `user${base}`;
    cleanUser = base;
    while (store.users.some((u) => normalizeUsername(u.username) === cleanUser)) {
      cleanUser = `${base}_${crypto.randomBytes(2).toString("hex")}`;
    }
  }
  const errUser = validateUsername(cleanUser);
  if (errUser) return { ok: false, message: errUser };

  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, message: "Format email tidak valid." };
  }

  if (!password || String(password).length < 6) {
    return { ok: false, message: "Password minimal 6 karakter." };
  }

  if (store.users.some((u) => normalizeUsername(u.username) === cleanUser)) {
    return { ok: false, message: "Username sudah digunakan. Pilih username lain." };
  }
  if (cleanEmail && store.users.some((u) => normalizeEmail(u.email) === cleanEmail)) {
    return { ok: false, message: "Email sudah terdaftar. Silakan masuk atau gunakan Lupa Password." };
  }

  const safeRole = role === "admin" ? "admin" : "user";
  const newUser = {
    id: uuidv4(),
    username: cleanUser,
    email: cleanEmail,
    name: String(name || "").trim() || cleanUser,
    role: safeRole,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  store.users.push(newUser);
  saveStore(store);
  return { ok: true, user: publicUser(newUser) };
}

function deleteUser(targetId, actorUserId) {
  if (targetId === actorUserId) {
    return { ok: false, message: "Anda tidak dapat menghapus akun yang sedang digunakan." };
  }
  const store = loadStore();
  const idx = store.users.findIndex((u) => u.id === targetId);
  if (idx === -1) return { ok: false, message: "Pengguna tidak ditemukan." };

  const target = store.users[idx];
  if (target.role === "admin") {
    const adminCount = store.users.filter((u) => u.role === "admin").length;
    if (adminCount <= 1) {
      return { ok: false, message: "Minimal harus ada satu akun Administrator." };
    }
  }

  store.users.splice(idx, 1);
  saveStore(store);

  for (const [sid, sess] of sessions.entries()) {
    if (sess.userId === targetId) sessions.delete(sid);
  }
  return { ok: true, removed: publicUser(target) };
}

function authenticate(identifier, password) {
  const store = loadStore();
  const q = normalizeUsername(identifier);
  const user = store.users.find(
    (u) => normalizeUsername(u.username) === q || (u.email && normalizeEmail(u.email) === q)
  );
  if (!user || !user.passwordHash || !verifyPassword(password || "", user.passwordHash)) {
    return { ok: false, message: "Username/email atau password tidak sesuai." };
  }
  return { ok: true, user: publicUser(user) };
}

function updatePassword(userId, currentPassword, newPassword) {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, message: "Pengguna tidak ditemukan." };
  // Allow Google-only user without password yet to set one if currentPassword is empty
  if (user.passwordHash && !verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, message: "Password saat ini tidak sesuai." };
  }
  if (!newPassword || String(newPassword).length < 6) {
    return { ok: false, message: "Password baru minimal 6 karakter." };
  }
  user.passwordHash = hashPassword(newPassword);
  user.updatedAt = new Date().toISOString();
  saveStore(store);
  return { ok: true, message: "Password login berhasil diperbarui." };
}

function updateProfileEmail(userId, email, name) {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, message: "Pengguna tidak ditemukan." };
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, message: "Format email tidak valid." };
  }
  if (cleanEmail && store.users.some((u) => u.id !== userId && normalizeEmail(u.email) === cleanEmail)) {
    return { ok: false, message: "Email sudah digunakan akun lain." };
  }
  if (cleanEmail) user.email = cleanEmail;
  if (typeof name === "string" && name.trim()) user.name = name.trim().slice(0, 80);
  user.updatedAt = new Date().toISOString();
  saveStore(store);
  return { ok: true, user: publicUser(user) };
}

// ==================== GOOGLE SIGN-IN (ID TOKEN VERIFICATION) ====================

function httpsGetJson(urlStr, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, { timeout: timeoutMs }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(data || "{}") });
        } catch {
          resolve({ status: res.statusCode, data: {} });
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Timeout menghubungi Google."));
    });
  });
}

async function authenticateWithGoogle(credential) {
  const store = loadStore();
  const clientId = getEffectiveGoogleClientId(store);
  if (!clientId) {
    return { ok: false, message: "Google Sign-In belum dikonfigurasi oleh administrator." };
  }
  if (!credential || typeof credential !== "string") {
    return { ok: false, message: "Token Google tidak ditemukan." };
  }

  try {
    const { status, data } = await httpsGetJson(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (status !== 200 || !data?.sub || !data?.email) {
      return { ok: false, message: "Verifikasi akun Google gagal. Silakan coba lagi." };
    }
    if (data.aud !== clientId) {
      return { ok: false, message: "Token Google tidak cocok dengan aplikasi ini." };
    }
    if (String(data.email_verified) !== "true") {
      return { ok: false, message: "Email Google Anda belum terverifikasi." };
    }

    const email = normalizeEmail(data.email);
    const googleSub = String(data.sub);
    const fullName = String(data.name || email.split("@")[0]).trim().slice(0, 80);
    const picture = String(data.picture || "");

    let user = store.users.find(
      (u) => u.googleSub === googleSub || (u.email && normalizeEmail(u.email) === email)
    );

    if (user) {
      user.googleSub = googleSub;
      if (!user.email) user.email = email;
      if (picture) user.avatarUrl = picture;
      user.updatedAt = new Date().toISOString();
      saveStore(store);
      return { ok: true, user: publicUser(user) };
    }

    if (!store.allowSelfRegister) {
      return { ok: false, message: "Pendaftaran akun baru saat ini ditutup oleh administrator." };
    }

    const baseUsername = email
      .split("@")[0]
      .replace(/[^a-z0-9._-]/g, "")
      .slice(0, 22) || "member";
    let username = baseUsername.length >= 3 ? baseUsername : `${baseUsername}123`;
    let suffix = 1;
    while (store.users.some((u) => normalizeUsername(u.username) === username)) {
      username = `${baseUsername.slice(0, 18)}${suffix++}`;
    }

    user = {
      id: uuidv4(),
      username,
      email,
      name: fullName,
      role: "user",
      googleSub,
      avatarUrl: picture,
      passwordHash: "", // User can set password later in Pengaturan
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    saveStore(store);
    return { ok: true, user: publicUser(user) };
  } catch {
    return { ok: false, message: "Tidak dapat menghubungi layanan Google saat ini." };
  }
}

// ==================== PASSWORD RESET VIA EMAIL ====================

function loadResetTokens() {
  ensureAppDir();
  if (!fs.existsSync(RESET_TOKENS_FILE)) return [];
  try {
    const arr = JSON.parse(fs.readFileSync(RESET_TOKENS_FILE, "utf8"));
    return Array.isArray(arr) ? arr.filter((t) => t.expiresAt > Date.now()) : [];
  } catch {
    return [];
  }
}

function saveResetTokens(tokens) {
  ensureAppDir();
  fs.writeFileSync(RESET_TOKENS_FILE, JSON.stringify(tokens, null, 2), "utf8");
}

function postResendEmail({ apiKey, from, to, subject, html }) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ from, to: [to], subject, html });
    const req = https.request(
      {
        hostname: "api.resend.com",
        path: "/emails",
        method: "POST",
        timeout: 12000,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve({ ok: true });
          else reject(new Error(`Resend HTTP ${res.statusCode}: ${data}`));
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Email timeout"));
    });
    req.write(body);
    req.end();
  });
}

async function requestPasswordReset(emailOrUsername, originUrl) {
  const store = loadStore();
  const q = normalizeUsername(emailOrUsername);
  if (!q) return { ok: false, message: "Masukkan email atau username akun Anda." };

  const user = store.users.find(
    (u) => (u.email && normalizeEmail(u.email) === q) || normalizeUsername(u.username) === q
  );

  // Always return generic success message to prevent user enumeration
  const genericOk = {
    ok: true,
    message:
      "Jika akun dengan email tersebut terdaftar, tautan reset password (berlaku 15 menit) telah dikirim ke email Anda.",
  };

  if (!user || !user.email) {
    return genericOk;
  }

  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const tokens = loadResetTokens().filter((t) => t.userId !== user.id);
  tokens.push({
    userId: user.id,
    email: user.email,
    tokenHash,
    expiresAt: Date.now() + RESET_TTL_MS,
  });
  saveResetTokens(tokens);

  const resetUrl = `${String(originUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "")}/reset-password?token=${rawToken}`;
  const resendKey = process.env.RESEND_API_KEY || store.portalConfig?.emailConfig?.resendApiKey || "";
  const fromEmail =
    process.env.MAIL_FROM ||
    store.portalConfig?.emailConfig?.fromEmail ||
    "Arva Nexmus <noreply@arvakreasidigital.tech>";

  if (resendKey) {
    try {
      await postResendEmail({
        apiKey: resendKey,
        from: fromEmail,
        to: user.email,
        subject: "Reset Password Akun Arva Nexmus",
        html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0F172A;">
          <h2 style="margin:0 0 12px;">Reset Password Arva Nexmus</h2>
          <p>Halo <strong>${user.name || user.username}</strong>,</p>
          <p>Kami menerima permintaan untuk mengatur ulang password akun Arva Nexmus Anda. Klik tombol di bawah ini (berlaku 15 menit):</p>
          <p style="margin:24px 0;"><a href="${resetUrl}" style="background:#2563EB;color:#FFFFFF;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block;">Atur Password Baru</a></p>
          <p style="font-size:12px;color:#64748B;">Jika Anda tidak meminta reset password, abaikan email ini.</p>
        </div>`,
      });
    } catch {
      /* do not leak email transport error to public */
    }
  }

  return genericOk;
}

function resetPasswordWithToken(rawToken, newPassword) {
  const token = String(rawToken || "").trim();
  if (!token) return { ok: false, message: "Token reset tidak ditemukan." };
  if (!newPassword || String(newPassword).length < 6) {
    return { ok: false, message: "Password baru minimal 6 karakter." };
  }

  const tokenHash = sha256Hex(token);
  const tokens = loadResetTokens();
  const entry = tokens.find((t) => t.tokenHash === tokenHash && t.expiresAt > Date.now());
  if (!entry) {
    return { ok: false, message: "Tautan reset tidak valid atau sudah kedaluwarsa (15 menit)." };
  }

  const store = loadStore();
  const user = store.users.find((u) => u.id === entry.userId);
  if (!user) return { ok: false, message: "Akun tidak ditemukan." };

  user.passwordHash = hashPassword(newPassword);
  user.updatedAt = new Date().toISOString();
  saveStore(store);

  // Single-use: consume token & invalidate old sessions
  saveResetTokens(tokens.filter((t) => t.tokenHash !== tokenHash));
  for (const [sid, sess] of sessions.entries()) {
    if (sess.userId === user.id) sessions.delete(sid);
  }

  return { ok: true, message: "Password berhasil diperbarui. Silakan masuk dengan password baru Anda." };
}

// ==================== SESSIONS & RATE LIMITING ====================

function parseCookies(req) {
  const header = req.headers?.cookie || "";
  const map = {};
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  });
  return map;
}

function createSession(user) {
  const sid = crypto.randomBytes(32).toString("hex");
  sessions.set(sid, {
    userId: user.id,
    username: user.username,
    email: user.email || "",
    name: user.name || user.username,
    role: user.role || "user",
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return sid;
}

function getSession(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE];
  if (!sid) return null;
  const sess = sessions.get(sid);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(sid);
    return null;
  }
  const freshUser = findUserById(sess.userId);
  if (!freshUser) {
    sessions.delete(sid);
    return null;
  }
  return {
    sid,
    userId: freshUser.id,
    username: freshUser.username,
    email: freshUser.email || "",
    name: freshUser.name || freshUser.username,
    role: freshUser.role || "user",
    googleLinked: Boolean(freshUser.googleSub),
    avatarUrl: freshUser.avatarUrl || "",
  };
}

function destroySession(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE];
  if (sid) sessions.delete(sid);
}

function setSessionCookie(req, res, sid) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(sid)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function checkRateLimit(key, maxCount = 20) {
  const now = Date.now();
  const rec = rateLimits.get(key);
  if (!rec || now > rec.resetAt) {
    rateLimits.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (rec.count >= maxCount) return false;
  rec.count += 1;
  return true;
}

module.exports = {
  loadStore,
  getPrimaryAdmin,
  getAuthSettings,
  getPaymentInfo,
  getDemoVideos,
  getAdminPortalConfig,
  updateAdminPortalConfig,
  isPaymentDestinationChanging,
  verifyUserPasswordById,
  setAllowSelfRegister,
  listUsers,
  findUserById,
  findUserByEmail,
  ensurePaidBuyerAccount,
  sendScalevAccessEmail,
  registerUser,
  deleteUser,
  authenticate,
  authenticateWithGoogle,
  requestPasswordReset,
  resetPasswordWithToken,
  updatePassword,
  updateProfileEmail,
  createSession,
  getSession,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  checkRateLimit,
};
