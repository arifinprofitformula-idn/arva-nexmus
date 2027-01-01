/**
 * Arva Nexmus — Affiliate & Referral Store
 *
 * Manages:
 * - Global affiliate settings (editable from Admin Dashboard)
 * - Per-user referral codes & bank/e-wallet payout info
 * - Referral click tracking
 * - Idempotent commission ledger (30% default on paid new purchases & Android upgrades)
 * - Withdrawal / payout requests & admin approval workflow
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "..", "data");
const AFFILIATE_FILE = path.join(DATA_DIR, "affiliate.json");

// Server-side locked promotional bonus catalog (non-cash, distinct from 7 Nexmus Academy modules)
const AFFILIATE_BONUSES = [
  {
    key: "caption_promo",
    target: 1,
    icon: "award",
    shortTitle: "Caption promosi",
    title: "Caption promosi siap disesuaikan",
    summary: "Template caption siap pakai untuk WhatsApp, Threads, Instagram, dan Facebook lengkap dengan keterbukaan affiliate.",
    buildContent: (referralUrl) =>
      [
        "Opsi 1 — Singkat (WhatsApp / Story)",
        "Buat yang sering kelola banyak akun kerja biar tetap rapi, terisolasi, dan tidak bentrok sesi, saya pakai Arva Nexmus di Windows & Android.",
        `Cek detail paket dan fiturnya di sini: ${referralUrl || "[link referral Anda]"}`,
        "(Catatan: link di atas adalah link affiliate — saya bisa mendapat komisi jika Anda membeli melalui link tersebut.)",
        "",
        "Opsi 2 — Edukatif (Feed / Grup)",
        "Masalah paling sering saat pegang banyak akun: lupa sesi mana yang aktif, browser berat, atau koneksi tercampur.",
        "Di Arva Nexmus, tiap akun punya ruang kerja terisolasi dengan profil koneksi tersendiri dan filter status yang rapi.",
        `Lihat demo & detail lisensi sekali bayar di sini: ${referralUrl || "[link referral Anda]"}`,
        "(Keterangan: tautan ini merupakan link affiliate.)",
      ].join("\n"),
  },
  {
    key: "video_script",
    target: 3,
    icon: "star",
    shortTitle: "Naskah video",
    title: "Naskah video promosi",
    summary: "Struktur naskah video pendek 30–45 detik (Reels / TikTok / Shorts) yang fokus pada solusi nyata tanpa klaim berlebihan.",
    buildContent: (referralUrl) =>
      [
        "Naskah Video Promosi Arva Nexmus (30–45 Detik)",
        "",
        "1. Pembuka / Hook (0–5 detik):",
        "\"Sering bingung cari akun mana yang siap dipakai, atau takut sesi browser saling tercampur?\"",
        "",
        "2. Masalah & Solusi Visual (5–20 detik):",
        "Tunjukkan tampilan daftar akun Arva Nexmus (pastikan email/data pribadi disamarkan). Perlihatkan fitur pencarian cepat, filter status, dan jendela sesi terisolasi.",
        "",
        "3. Nilai Utama (20–35 detik):",
        "\"Semua akun dan koneksi tertata dalam satu ruang kerja. Sekali bayar, tersedia versi Windows dan opsi akses Android.\"",
        "",
        "4. Penutup & CTA (35–45 detik):",
        `\"Kalau mau lihat detail paketnya, klik link di bio/deskripsi (${referralUrl || "[link referral Anda]"}). Catatan: link tersebut adalah link affiliate.\"`,
      ].join("\n"),
  },
  {
    key: "content_calendar_7d",
    target: 5,
    icon: "trophy",
    shortTitle: "Kalender konten",
    title: "Kalender konten tujuh hari",
    summary: "Rencana publikasi 7 hari berturut-turut untuk membangun kepercayaan audiens sebelum menawarkan link referral.",
    buildContent: (referralUrl) =>
      [
        "Kalender Konten Promosi 7 Hari — Arva Nexmus",
        "",
        "Hari 1 · Masalah Nyata: Ceritakan kerepotan saat mengelola banyak akun tanpa isolasi sesi.",
        "Hari 2 · Demo Pencarian & Filter: Rekam layar singkat cara mencari dan menyaring status akun (samarkan data pribadi).",
        "Hari 3 · Perbandingan Paket: Jelaskan perbedaan lisensi Windows dan paket Windows + Android secara jujur.",
        "Hari 4 · Alur Instalasi: Tunjukkan betapa cepatnya unduh dan aktivasi lisensi dari Member Area.",
        "Hari 5 · Tanya Jawab (FAQ): Jawab 3 pertanyaan paling sering (sekali bayar, pembaruan aplikasi, dukungan perangkat).",
        "Hari 6 · Pengaturan Koneksi: Tunjukkan kerapian profil koneksi & proteksi anti-bocor.",
        "Hari 7 · Ajakan Evaluasi: Ajak audiens menilai sendiri apakah Arva Nexmus cocok untuk alur kerja mereka.",
        "",
        `Link referral resmi Anda: ${referralUrl || "[link referral Anda]"}`,
        "Penting: Selalu cantumkan keterangan affiliate pada setiap unggahan promosi.",
      ].join("\n"),
  },
];

function defaultSettings() {
  return {
    enabled: true,
    requireActiveLicense: true,
    commissionType: "percent", // "percent" | "fixed"
    commissionValue: 30, // 30% default
    includeUpgrades: true, // berlaku untuk pembelian baru + upgrade Android
    minWithdrawAmount: 50000, // Rp 50.000
    cookieDays: 30,
  };
}

function defaultState() {
  return {
    settings: defaultSettings(),
    profiles: {}, // { [userId]: { userId, email, name, code, bankName, accountNumber, accountHolder, createdAt, updatedAt } }
    clicksByCode: {}, // { [CODE]: number }
    recentClicks: [], // last 500 clicks
    commissions: [], // newest first
    withdrawals: [], // newest first
  };
}

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadState() {
  ensureDir();
  if (!fs.existsSync(AFFILIATE_FILE)) {
    const initial = defaultState();
    saveState(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(AFFILIATE_FILE, "utf8"));
    return {
      settings: { ...defaultSettings(), ...(parsed.settings || {}) },
      profiles: parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {},
      clicksByCode: parsed.clicksByCode && typeof parsed.clicksByCode === "object" ? parsed.clicksByCode : {},
      recentClicks: Array.isArray(parsed.recentClicks) ? parsed.recentClicks : [],
      commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
    };
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  ensureDir();
  const tmp = `${AFFILIATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, AFFILIATE_FILE);
}

function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
}

function maskEmail(email) {
  const s = String(email || "").trim();
  const at = s.indexOf("@");
  if (at <= 1) return s ? "***" : "—";
  const local = s.slice(0, at);
  const domain = s.slice(at);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***${domain}`;
}

function maskAccountNumber(num) {
  const s = String(num || "").trim();
  if (!s) return "";
  if (s.length <= 4) return "••••";
  return `•••• ${s.slice(-4)}`;
}

function getSettings() {
  return loadState().settings;
}

function updateSettings(patch = {}) {
  const st = loadState();
  const cur = st.settings;
  const nextType = patch.commissionType === "fixed" ? "fixed" : patch.commissionType === "percent" ? "percent" : cur.commissionType;
  let nextVal = patch.commissionValue !== undefined ? Number(patch.commissionValue) : cur.commissionValue;
  if (!Number.isFinite(nextVal) || nextVal < 0) nextVal = cur.commissionValue;
  if (nextType === "percent") nextVal = Math.min(90, Math.max(0, Math.round(nextVal)));
  else nextVal = Math.min(10_000_000, Math.max(0, Math.round(nextVal)));

  let minWd = patch.minWithdrawAmount !== undefined ? Number(patch.minWithdrawAmount) : cur.minWithdrawAmount;
  if (!Number.isFinite(minWd) || minWd < 1000) minWd = cur.minWithdrawAmount;
  minWd = Math.min(10_000_000, Math.round(minWd));

  let cookieDays = patch.cookieDays !== undefined ? Number(patch.cookieDays) : cur.cookieDays;
  if (!Number.isFinite(cookieDays) || cookieDays < 1) cookieDays = cur.cookieDays;
  cookieDays = Math.min(365, Math.max(1, Math.round(cookieDays)));

  st.settings = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    requireActiveLicense:
      patch.requireActiveLicense !== undefined ? Boolean(patch.requireActiveLicense) : cur.requireActiveLicense,
    commissionType: nextType,
    commissionValue: nextVal,
    includeUpgrades: patch.includeUpgrades !== undefined ? Boolean(patch.includeUpgrades) : cur.includeUpgrades,
    minWithdrawAmount: minWd,
    cookieDays,
  };
  saveState(st);
  return st.settings;
}

function codeExists(st, code, excludeUserId = "") {
  const norm = normalizeCode(code);
  if (!norm) return false;
  return Object.values(st.profiles).some((p) => p.code === norm && p.userId !== excludeUserId);
}

function generateUniqueCode(st, user) {
  const baseName = String(user?.name || user?.email?.split("@")[0] || "NEXMUS")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6) || "NEXMUS";
  for (let i = 0; i < 12; i++) {
    const suffix = crypto.randomBytes(2).toString("hex").toUpperCase().slice(0, 3);
    const candidate = `${baseName}${suffix}`;
    if (!codeExists(st, candidate)) return candidate;
  }
  return `NX${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function ensureProfileForUser(user) {
  if (!user || !user.id) return null;
  const st = loadState();
  let prof = st.profiles[user.id];
  const now = new Date().toISOString();
  if (!prof) {
    prof = {
      userId: user.id,
      email: String(user.email || "").trim().toLowerCase(),
      name: String(user.name || "").trim() || "Member",
      code: generateUniqueCode(st, user),
      bankName: "",
      accountNumber: "",
      accountHolder: String(user.name || "").trim(),
      createdAt: now,
      updatedAt: now,
    };
    st.profiles[user.id] = prof;
    saveState(st);
  } else {
    let dirty = false;
    const email = String(user.email || "").trim().toLowerCase();
    const name = String(user.name || "").trim();
    if (email && prof.email !== email) { prof.email = email; dirty = true; }
    if (name && prof.name !== name) { prof.name = name; dirty = true; }
    if (dirty) {
      prof.updatedAt = now;
      saveState(st);
    }
  }
  return prof;
}

function findProfileByCode(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const st = loadState();
  return Object.values(st.profiles).find((p) => p.code === code) || null;
}

function updatePayoutAccount(user, { bankName = "", accountNumber = "", accountHolder = "" } = {}) {
  const prof = ensureProfileForUser(user);
  if (!prof) return { ok: false, message: "Pengguna tidak valid." };
  const st = loadState();
  const target = st.profiles[user.id];
  target.bankName = String(bankName || "").trim().slice(0, 60);
  target.accountNumber = String(accountNumber || "").trim().slice(0, 60);
  target.accountHolder = String(accountHolder || "").trim().slice(0, 80);
  target.updatedAt = new Date().toISOString();
  saveState(st);
  return { ok: true, profile: target };
}

function recordClick(rawCode, { ip = "", userAgent = "", landingPath = "/" } = {}) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, reason: "empty_code" };
  const st = loadState();
  const prof = Object.values(st.profiles).find((p) => p.code === code);
  if (!prof) return { ok: false, reason: "unknown_code" };
  st.clicksByCode[code] = (Number(st.clicksByCode[code]) || 0) + 1;
  const ipHash = ip ? crypto.createHash("sha256").update(String(ip)).digest("hex").slice(0, 12) : "";
  st.recentClicks.unshift({
    id: `clk_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    code,
    referrerUserId: prof.userId,
    ipHash,
    userAgent: String(userAgent || "").slice(0, 120),
    landingPath: String(landingPath || "/").slice(0, 120),
    createdAt: new Date().toISOString(),
  });
  if (st.recentClicks.length > 500) st.recentClicks.length = 500;
  saveState(st);
  return { ok: true, code, referrerName: prof.name };
}

function isUserEligible(user, licenseStore, settings) {
  if (!user || !user.id) return false;
  if (user.role === "admin") return true;
  if (!settings.requireActiveLicense) return true;
  if (!licenseStore || typeof licenseStore.listLicensesByUser !== "function") return false;
  const lics = licenseStore.listLicensesByUser(user.id) || [];
  return lics.some((l) => l && l.active && l.tier !== "free");
}

/**
 * Idempotently credits affiliate commission when an order becomes PAID.
 * Works for both new purchases and Android upgrades.
 */
function recordCommissionForPaidOrder(order, { licenseStore, authStore } = {}) {
  if (!order || !order.id) return { ok: false, reason: "invalid_order" };
  const st = loadState();
  const cfg = st.settings;
  if (!cfg.enabled) return { ok: false, reason: "affiliate_disabled" };

  const code = normalizeCode(order.referralCode);
  if (!code) return { ok: false, reason: "no_referral_code" };

  // Idempotency check
  const existing = st.commissions.find((c) => c.orderId === order.id);
  if (existing) return { ok: true, alreadyRecorded: true, commission: existing };

  const isUpgrade =
    order.orderType === "android_upgrade" ||
    order.orderType === "academy_vip_upgrade" ||
    order.kind === "upgrade_android";
  if (isUpgrade && !cfg.includeUpgrades) {
    return { ok: false, reason: "upgrades_excluded" };
  }

  // Kupon gratis 100% / no_payment tidak menghasilkan komisi
  const pm = String(order.paymentBank || order.paymentMethod || "").toLowerCase();
  const discAmt = Math.max(0, Math.round(Number(order.discountAmount) || 0));
  const rawTotal = Math.max(0, Math.round(Number(order.totalAmount) || 0));
  if (pm === "no_payment" || pm === "promo_free" || (discAmt > 0 && rawTotal <= discAmt)) {
    return { ok: false, reason: "free_promo_order" };
  }

  const paidAmount = Math.max(0, Math.round(Number(order.totalAmount || order.receivedAmount || 0)));
  if (paidAmount <= 0) {
    return { ok: false, reason: "zero_amount_order" };
  }

  const refProf = Object.values(st.profiles).find((p) => p.code === code);
  if (!refProf) return { ok: false, reason: "referrer_not_found" };

  // Anti-self-referral check
  const buyerEmail = String(order.userEmail || "").trim().toLowerCase();
  if (
    (order.userId && refProf.userId === order.userId) ||
    (buyerEmail && refProf.email && buyerEmail === refProf.email.toLowerCase())
  ) {
    return { ok: false, reason: "self_referral_blocked" };
  }

  // Eligibility check (must have active license unless admin or requireActiveLicense=false)
  const refUser = authStore && typeof authStore.findUserById === "function"
    ? authStore.findUserById(refProf.userId)
    : { id: refProf.userId, role: "member" };
  if (!isUserEligible(refUser || { id: refProf.userId, role: "member" }, licenseStore, cfg)) {
    return { ok: false, reason: "referrer_not_eligible" };
  }

  let commissionAmount = 0;
  if (cfg.commissionType === "fixed") {
    commissionAmount = Math.min(paidAmount, Math.round(cfg.commissionValue));
  } else {
    commissionAmount = Math.round((paidAmount * cfg.commissionValue) / 100);
  }
  if (commissionAmount <= 0) return { ok: false, reason: "zero_commission" };

  const entry = {
    id: `com_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    orderId: order.id,
    orderCode: String(order.orderCode || ""),
    orderKind: isUpgrade ? "upgrade_android" : "purchase",
    planName: String(order.planName || (isUpgrade ? "Upgrade Smartphone Android" : "Lisensi Arva Nexmus")),
    referrerUserId: refProf.userId,
    referrerCode: refProf.code,
    referrerEmail: refProf.email,
    referrerName: refProf.name,
    buyerEmailMasked: maskEmail(order.userEmail),
    buyerName: String(order.userName || "Pembeli").trim(),
    orderAmount: paidAmount,
    commissionType: cfg.commissionType,
    commissionRate: cfg.commissionValue,
    commissionAmount,
    status: "approved",
    createdAt: new Date().toISOString(),
  };

  st.commissions.unshift(entry);
  saveState(st);
  return { ok: true, alreadyRecorded: false, commission: entry };
}

function computeBalance(st, userId) {
  let totalEarned = 0;
  let totalSales = 0;
  for (const c of st.commissions) {
    if (c.referrerUserId === userId && c.status === "approved") {
      totalEarned += Number(c.commissionAmount) || 0;
      totalSales += 1;
    }
  }
  let totalPaidOut = 0;
  let pendingWithdraw = 0;
  for (const w of st.withdrawals) {
    if (w.userId !== userId) continue;
    if (w.status === "paid") totalPaidOut += Number(w.amount) || 0;
    else if (w.status === "pending") pendingWithdraw += Number(w.amount) || 0;
  }
  const availableBalance = Math.max(0, totalEarned - totalPaidOut - pendingWithdraw);
  return { totalEarned, totalSales, totalPaidOut, pendingWithdraw, availableBalance };
}

function revokeCommissionForOrder(orderId, reason = "refunded") {
  if (!orderId) return { ok: false, message: "orderId wajib diisi." };
  const st = loadState();
  const target = st.commissions.find((c) => c.orderId === orderId);
  if (!target) return { ok: false, message: "Komisi untuk order tersebut tidak ditemukan." };
  if (target.status === "revoked") return { ok: true, alreadyRevoked: true, commission: target };
  target.status = "revoked";
  target.revokedAt = new Date().toISOString();
  target.revokeReason = String(reason || "refunded").slice(0, 120);
  saveState(st);
  return { ok: true, alreadyRevoked: false, commission: target };
}

function buildBonusSummary(verifiedSales) {
  const count = Math.max(0, Number(verifiedSales) || 0);
  const items = AFFILIATE_BONUSES.map((b) => ({
    key: b.key,
    target: b.target,
    icon: b.icon,
    shortTitle: b.shortTitle,
    title: b.title,
    summary: b.summary,
    unlocked: count >= b.target,
  }));
  return {
    enabled: true,
    verifiedSales: count,
    unlockedCount: items.filter((i) => i.unlocked).length,
    totalCount: items.length,
    items,
  };
}

function getMemberBonusContent(user, bonusKey, { licenseStore, baseUrl = "https://nexmus.arvakreasidigital.tech" } = {}) {
  const st = loadState();
  const cfg = st.settings;
  if (!cfg.enabled) {
    return { ok: false, status: 403, message: "Program affiliate sedang dinonaktifkan." };
  }
  if (!isUserEligible(user, licenseStore, cfg)) {
    return { ok: false, status: 403, message: "Akses materi bonus hanya tersedia untuk peserta affiliate aktif." };
  }
  const key = String(bonusKey || "").trim();
  const bonus = AFFILIATE_BONUSES.find((b) => b.key === key);
  if (!bonus) {
    return { ok: false, status: 404, message: "Materi bonus tidak ditemukan." };
  }
  const bal = computeBalance(st, user.id);
  if (bal.totalSales < bonus.target) {
    const remain = bonus.target - bal.totalSales;
    return {
      ok: false,
      status: 403,
      message: `Materi ini masih terkunci. Diperlukan ${remain} penjualan terverifikasi lagi untuk membuka "${bonus.title}".`,
      verifiedSales: bal.totalSales,
      target: bonus.target,
    };
  }
  const profile = st.profiles[user.id] || ensureProfileForUser(user);
  const cleanBase = String(baseUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "");
  const referralUrl = profile?.code ? `${cleanBase}/?ref=${encodeURIComponent(profile.code)}` : "";
  return {
    ok: true,
    status: 200,
    verifiedSales: bal.totalSales,
    bonus: {
      key: bonus.key,
      target: bonus.target,
      icon: bonus.icon,
      shortTitle: bonus.shortTitle,
      title: bonus.title,
      summary: bonus.summary,
      content: bonus.buildContent(referralUrl),
    },
  };
}

function getMemberDashboard(user, { licenseStore, baseUrl = "https://nexmus.arvakreasidigital.tech" } = {}) {
  const st = loadState();
  const cfg = st.settings;
  const eligible = isUserEligible(user, licenseStore, cfg);
  let profile = st.profiles[user.id] || null;
  if (eligible && !profile) {
    profile = ensureProfileForUser(user);
  }
  const fresh = loadState();
  const bal = computeBalance(fresh, user.id);
  const clicks = profile ? Number(fresh.clicksByCode[profile.code]) || 0 : 0;
  const commissions = fresh.commissions
    .filter((c) => c.referrerUserId === user.id)
    .slice(0, 50)
    .map((c) => ({
      id: c.id,
      orderId: c.orderId,
      orderCode: c.orderCode || "",
      orderKind: c.orderKind || "purchase",
      planName: c.planName || "Lisensi Arva Nexmus",
      orderAmount: Number(c.orderAmount) || 0,
      commissionType: c.commissionType || cfg.commissionType,
      commissionRate: Number(c.commissionRate) || 0,
      commissionAmount: Number(c.commissionAmount) || 0,
      status: c.status || "approved",
      createdAt: c.createdAt || "",
    }));
  const withdrawals = fresh.withdrawals
    .filter((w) => w.userId === user.id)
    .slice(0, 30)
    .map((w) => ({
      id: w.id,
      code: w.code || "",
      amount: Number(w.amount) || 0,
      bankName: w.bankName || "",
      accountNumberMasked: maskAccountNumber(w.accountNumber),
      accountHolder: w.accountHolder || "",
      status: w.status || "pending",
      adminNote: w.adminNote || "",
      transferRef: w.transferRef || "",
      createdAt: w.createdAt || "",
      processedAt: w.processedAt || "",
    }));

  const cleanBase = String(baseUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "");
  return {
    settings: cfg,
    eligible,
    profile: profile
      ? {
          code: profile.code || "",
          bankName: profile.bankName || "",
          accountNumber: profile.accountNumber || "",
          accountNumberMasked: maskAccountNumber(profile.accountNumber),
          accountHolder: profile.accountHolder || "",
          createdAt: profile.createdAt || "",
          updatedAt: profile.updatedAt || "",
        }
      : null,
    referralUrl: profile ? `${cleanBase}/?ref=${encodeURIComponent(profile.code)}` : "",
    stats: {
      clicks,
      ...bal,
    },
    bonuses: buildBonusSummary(bal.totalSales),
    commissions,
    withdrawals,
  };
}

function requestWithdrawal(user, { amount, bankName, accountNumber, accountHolder } = {}, { licenseStore } = {}) {
  const st = loadState();
  const cfg = st.settings;
  if (!cfg.enabled) return { ok: false, message: "Program affiliate sedang dinonaktifkan." };
  if (!isUserEligible(user, licenseStore, cfg)) {
    return { ok: false, message: "Program affiliate hanya tersedia untuk pemilik lisensi aktif." };
  }
  const prof = ensureProfileForUser(user);
  const fresh = loadState();
  const bal = computeBalance(fresh, user.id);

  const rawAmount = Number(amount);
  if (!Number.isSafeInteger(rawAmount) || rawAmount < cfg.minWithdrawAmount) {
    return {
      ok: false,
      message: `Minimal pencairan adalah bilangan bulat Rp ${cfg.minWithdrawAmount.toLocaleString("id-ID")}.`,
    };
  }
  const reqAmount = rawAmount;
  if (reqAmount > bal.availableBalance) {
    return {
      ok: false,
      message: `Saldo tersedia Anda saat ini Rp ${bal.availableBalance.toLocaleString("id-ID")}.`,
    };
  }

  // Guard against accidental rapid double-submit (within 10 seconds for same amount)
  const nowMs = Date.now();
  const recentDup = fresh.withdrawals.find(
    (w) =>
      w.userId === user.id &&
      w.status === "pending" &&
      Number(w.amount) === reqAmount &&
      nowMs - new Date(w.createdAt || 0).getTime() < 10_000
  );
  if (recentDup) {
    return {
      ok: false,
      message: `Pengajuan ${recentDup.code} dengan nominal yang sama baru saja dikirim. Mohon tunggu sebentar.`,
    };
  }

  const bName = String(bankName || prof.bankName || "").trim();
  const bNum = String(accountNumber || prof.accountNumber || "").trim();
  const bHolder = String(accountHolder || prof.accountHolder || user.name || "").trim();
  if (!bName || !bNum || !bHolder) {
    return { ok: false, message: "Lengkapi nama bank / e-wallet, nomor rekening, dan nama pemilik rekening." };
  }

  // Save latest payout account on profile
  fresh.profiles[user.id].bankName = bName.slice(0, 60);
  fresh.profiles[user.id].accountNumber = bNum.slice(0, 60);
  fresh.profiles[user.id].accountHolder = bHolder.slice(0, 80);
  fresh.profiles[user.id].updatedAt = new Date().toISOString();

  const wd = {
    id: `wd_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    code: `WD-${Date.now().toString(36).toUpperCase().slice(-6)}`,
    userId: user.id,
    userEmail: String(user.email || "").trim().toLowerCase(),
    userName: String(user.name || "").trim() || "Member",
    referralCode: prof.code,
    amount: reqAmount,
    bankName: bName.slice(0, 60),
    accountNumber: bNum.slice(0, 60),
    accountHolder: bHolder.slice(0, 80),
    status: "pending", // pending | paid | rejected
    adminNote: "",
    transferRef: "",
    createdAt: new Date().toISOString(),
    processedAt: "",
    processedBy: "",
  };

  fresh.withdrawals.unshift(wd);
  saveState(fresh);
  return { ok: true, withdrawal: wd, message: `Pengajuan pencairan ${wd.code} berhasil dikirim ke Admin.` };
}

function processWithdrawal(id, { action, adminNote = "", transferRef = "", adminEmail = "" } = {}) {
  const st = loadState();
  const wd = st.withdrawals.find((w) => w.id === id);
  if (!wd) return { ok: false, message: "Pengajuan pencairan tidak ditemukan." };
  if (wd.status !== "pending") {
    return { ok: false, message: `Pengajuan ini sudah berstatus "${wd.status}".` };
  }
  if (action !== "paid" && action !== "rejected") {
    return { ok: false, message: "Aksi tidak valid (gunakan 'paid' atau 'rejected')." };
  }
  wd.status = action;
  wd.adminNote = String(adminNote || "").trim().slice(0, 240);
  wd.transferRef = String(transferRef || "").trim().slice(0, 120);
  wd.processedAt = new Date().toISOString();
  wd.processedBy = String(adminEmail || "admin");
  saveState(st);
  return {
    ok: true,
    withdrawal: wd,
    message: action === "paid" ? `Pencairan ${wd.code} ditandai sudah dibayar.` : `Pencairan ${wd.code} ditolak dan saldo dikembalikan.`,
  };
}

function getAdminOverview() {
  const st = loadState();
  const totalClicks = Object.values(st.clicksByCode).reduce((s, n) => s + (Number(n) || 0), 0);
  let totalCommission = 0;
  let totalSales = 0;
  for (const c of st.commissions) {
    if (c.status === "approved") {
      totalCommission += Number(c.commissionAmount) || 0;
      totalSales += 1;
    }
  }
  let totalPaidOut = 0;
  let pendingWithdrawAmount = 0;
  let pendingWithdrawCount = 0;
  for (const w of st.withdrawals) {
    if (w.status === "paid") totalPaidOut += Number(w.amount) || 0;
    else if (w.status === "pending") {
      pendingWithdrawAmount += Number(w.amount) || 0;
      pendingWithdrawCount += 1;
    }
  }
  const affiliates = Object.values(st.profiles)
    .map((p) => {
      const bal = computeBalance(st, p.userId);
      return {
        ...p,
        clicks: Number(st.clicksByCode[p.code]) || 0,
        ...bal,
      };
    })
    .sort((a, b) => b.totalEarned - a.totalEarned || b.clicks - a.clicks);

  return {
    settings: st.settings,
    summary: {
      totalAffiliates: affiliates.length,
      totalClicks,
      totalSales,
      totalCommission,
      totalPaidOut,
      pendingWithdrawAmount,
      pendingWithdrawCount,
    },
    affiliates: affiliates.slice(0, 100),
    commissions: st.commissions.slice(0, 100),
    withdrawals: st.withdrawals.slice(0, 100),
  };
}

module.exports = {
  normalizeCode,
  getSettings,
  updateSettings,
  ensureProfileForUser,
  findProfileByCode,
  updatePayoutAccount,
  recordClick,
  isUserEligible,
  recordCommissionForPaidOrder,
  revokeCommissionForOrder,
  getMemberBonusContent,
  getMemberDashboard,
  requestWithdrawal,
  processWithdrawal,
  getAdminOverview,
};
