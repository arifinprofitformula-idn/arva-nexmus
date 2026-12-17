const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");
const licenseStore = require("./license-store");
const { TERMS_VERSION } = require("./agreement-pdf");

const ORDERS_FILE = path.join(APP_DIR, "orders.json");
const BONUSES_FILE = path.join(APP_DIR, "bonuses.json");
const LMS_PROGRESS_FILE = path.join(APP_DIR, "lms-progress.json");
const PROOFS_DIR = path.join(APP_DIR, "proofs");

const DEFAULT_BONUSES = [
  {
    id: "b1",
    number: 1,
    category: "Dasar",
    duration: "10 menit",
    title: "Panduan praktis penggunaan Arva Nexmus",
    desc: "Langkah cepat aktivasi lisensi, pengaturan koneksi VPS, hingga pembukaan sesi multi-akun terisolasi.",
    summary: "Pelajari instalasi di Windows & Android, aktivasi kunci lisensi, serta verifikasi bukti egress 3-lapis sebelum mulai bekerja.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b2",
    number: 2,
    category: "Operasional",
    duration: "12 menit",
    title: "Tips ternak akun muse mudah",
    desc: "Strategi penataan workspace, penamaan akun, dan pengelolaan sesi harian secara rapi dan konsisten.",
    summary: "Cara mengelompokkan akun berdasarkan status, menjaga sesi tetap rapi, dan memanfaatkan fitur multi-jendela secara efisien.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b3",
    number: 3,
    category: "Operasional",
    duration: "9 menit",
    title: "Tips dan trik unlimited akun email",
    desc: "Panduan pengelolaan alias dan struktur email domain pribadi agar mudah dipetakan per akun.",
    summary: "Mengatur catch-all / alias email di domain pribadi agar setiap akun memiliki alamat email unik yang mudah dipantau.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b4",
    number: 4,
    category: "Registrasi",
    duration: "11 menit",
    title: "Tips dan trik verifikasi registrasi akun",
    desc: "Checklist persiapan profil, koneksi server, dan tahapan verifikasi yang rapi saat pendaftaran.",
    summary: "Langkah pengecekan koneksi sebelum registrasi dan cara menangani tahapan konfirmasi dengan tertib.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b5",
    number: 5,
    category: "Produksi AI",
    duration: "15 menit",
    title: "Formula auto generate video",
    desc: "Kerangka workflow produksi konten video berulang dengan template dan alur kerja terstruktur.",
    summary: "Menyusun skrip, aset visual, dan proses produksi video otomatis yang cepat dan konsisten kualitasnya.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b6",
    number: 6,
    category: "Produksi AI",
    duration: "14 menit",
    title: "Formula auto generate audio + AI Voice Creator",
    desc: "Panduan pembuatan narasi audio dan pengisi suara AI untuk kebutuhan konten harian.",
    summary: "Memilih karakter suara AI yang natural, mengatur intonasi, serta sinkronisasi audio dengan konten video.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
  {
    id: "b7",
    number: 7,
    category: "Monetisasi",
    duration: "18 menit",
    title: "Mesin cuan organik otomatis 24 jam",
    desc: "Blueprint distribusi konten organik terjadwal untuk membangun aset digital jangka panjang.",
    summary: "Menyusun jadwal publikasi lintas kanal, analisis performa konten, dan sistem distribusi yang berjalan konsisten.",
    videoUrl: "",
    thumbnailUrl: "",
    resourceUrl: "",
  },
];

const CATALOG = {
  currency: "IDR",
  baseLicensePrice: 149000,
  androidAddonPrice: 50000,
  billingModel: "LIFETIME",
  planTitle: "Lisensi Arva Nexmus — Lifetime",
  planDescription:
    "Pembelian per lisensi sekali bayar (Lifetime). Sudah termasuk aplikasi Desktop Windows Portable tanpa batas jendela. Tambahkan opsi Smartphone Android (.apk) hanya +Rp 50.000.",
  bonuses: DEFAULT_BONUSES,
};

function loadStore() {
  ensureAppDir();
  if (!fs.existsSync(ORDERS_FILE)) return { orders: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
    return Array.isArray(parsed?.orders) ? parsed : { orders: [] };
  } catch {
    return { orders: [] };
  }
}

function saveStore(store) {
  ensureAppDir();
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(store, null, 2), "utf8");
}

function loadBonuses() {
  ensureAppDir();
  if (!fs.existsSync(BONUSES_FILE)) return DEFAULT_BONUSES.map((b) => ({ ...b }));
  try {
    const parsed = JSON.parse(fs.readFileSync(BONUSES_FILE, "utf8"));
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* fallback */
  }
  return DEFAULT_BONUSES.map((b) => ({ ...b }));
}

function saveBonuses(list) {
  ensureAppDir();
  fs.writeFileSync(BONUSES_FILE, JSON.stringify(list, null, 2), "utf8");
}

function updateBonusModule(id, patch = {}) {
  const list = loadBonuses();
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return { ok: false, message: "Modul bonus tidak ditemukan." };
  const cur = list[idx];
  list[idx] = {
    ...cur,
    title: typeof patch.title === "string" && patch.title.trim() ? patch.title.trim().slice(0, 140) : cur.title,
    desc: typeof patch.desc === "string" ? patch.desc.trim().slice(0, 300) : cur.desc,
    summary: typeof patch.summary === "string" ? patch.summary.trim().slice(0, 800) : cur.summary || "",
    category: typeof patch.category === "string" && patch.category.trim() ? patch.category.trim().slice(0, 40) : cur.category || "Materi",
    duration: typeof patch.duration === "string" ? patch.duration.trim().slice(0, 30) : cur.duration || "",
    videoUrl: typeof patch.videoUrl === "string" ? patch.videoUrl.trim().slice(0, 500) : cur.videoUrl || "",
    thumbnailUrl: typeof patch.thumbnailUrl === "string" ? patch.thumbnailUrl.trim().slice(0, 500) : cur.thumbnailUrl || "",
    resourceUrl: typeof patch.resourceUrl === "string" ? patch.resourceUrl.trim().slice(0, 500) : cur.resourceUrl || "",
  };
  saveBonuses(list);
  return { ok: true, bonus: list[idx], bonuses: list, message: "Video & detail modul berhasil disimpan." };
}

function loadLmsProgressMap() {
  ensureAppDir();
  if (!fs.existsSync(LMS_PROGRESS_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(LMS_PROGRESS_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getUserLmsProgress(userId) {
  if (!userId) return [];
  const map = loadLmsProgressMap();
  return Array.isArray(map[userId]) ? map[userId] : [];
}

function toggleUserLmsProgress(userId, moduleId) {
  const map = loadLmsProgressMap();
  const set = new Set(Array.isArray(map[userId]) ? map[userId] : []);
  let completed;
  if (set.has(moduleId)) {
    set.delete(moduleId);
    completed = false;
  } else {
    set.add(moduleId);
    completed = true;
  }
  map[userId] = [...set];
  ensureAppDir();
  fs.writeFileSync(LMS_PROGRESS_FILE, JSON.stringify(map, null, 2), "utf8");
  return { ok: true, completed, completedIds: map[userId] };
}

function getCatalog() {
  return {
    ...CATALOG,
    bonuses: loadBonuses(),
  };
}

function makeOrderCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let seg = "";
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) seg += chars[bytes[i] % chars.length];
  return `ANX-${seg}`;
}

function makeUniqueCode() {
  return crypto.randomInt(11, 299);
}

function findOrderByCode(codeOrId) {
  const q = String(codeOrId || "").trim();
  if (!q) return null;
  return loadStore().orders.find((o) => o.orderCode === q || o.id === q) || null;
}

function findOrderByIdempotencyKey(idempotencyKey, userId = "") {
  const key = String(idempotencyKey || "").trim();
  if (!key) return null;
  return (
    loadStore().orders.find(
      (o) => o.idempotencyKey && o.idempotencyKey === key && (!userId || o.userId === userId)
    ) || null
  );
}

function findOrderByExternalId(externalOrderId) {
  const ext = String(externalOrderId || "").trim();
  if (!ext) return null;
  return loadStore().orders.find((o) => o.externalOrderId === ext) || null;
}

function listAllOrders() {
  return loadStore().orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function listOrdersByUser(userId) {
  if (!userId) return [];
  return loadStore()
    .orders.filter((o) => o.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function createOrder({
  userId,
  userName,
  userEmail,
  userPhone = "",
  quantity = 1,
  includeAndroid = false,
  notes = "",
  buyerIp = "",
  buyerUserAgent = "",
  idempotencyKey = "",
}) {
  const idemKey = String(idempotencyKey || "").trim().slice(0, 80);
  if (idemKey) {
    const existing = findOrderByIdempotencyKey(idemKey, userId);
    if (existing) {
      return { ok: true, order: existing, deduplicated: true };
    }
  }

  const allowedQty = [1, 2, 3, 5];
  const rawQty = Math.floor(Number(quantity) || 1);
  const qty = allowedQty.includes(rawQty) ? rawQty : Math.max(1, Math.min(20, rawQty));
  const withAndroid = Boolean(includeAndroid);
  const unitPrice = CATALOG.baseLicensePrice + (withAndroid ? CATALOG.androidAddonPrice : 0);
  const totalAmount = unitPrice * qty;
  const uniqueCode = makeUniqueCode();
  const payableAmount = totalAmount + uniqueCode;
  const orderCode = makeOrderCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  const order = {
    id: uuidv4(),
    idempotencyKey: idemKey || "",
    orderCode,
    agreementRef: `AGR-${orderCode}`,
    termsVersion: TERMS_VERSION,
    agreedAt: now.toISOString(),
    buyerIp: String(buyerIp || "").slice(0, 64),
    buyerUserAgent: String(buyerUserAgent || "").slice(0, 240),
    userId,
    userName: String(userName || "Pelanggan").trim(),
    userEmail: String(userEmail || "").trim(),
    userPhone: String(userPhone || "").trim().slice(0, 30),
    planName: withAndroid
      ? "Arva Nexmus Lifetime (Windows + Smartphone Android)"
      : "Arva Nexmus Lifetime (Desktop Windows)",
    quantity: qty,
    includeAndroid: withAndroid,
    unitPrice,
    totalAmount,
    uniqueCode,
    payableAmount,
    expiresAt,
    status: "pending_payment", // pending_payment | awaiting_verification | paid | rejected
    paymentBank: "",
    paymentSender: "",
    paymentNote: String(notes || "").trim(),
    proofFile: "",
    issuedLicenseKeys: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const store = loadStore();
  store.orders.push(order);
  saveStore(store);
  return { ok: true, order };
}

function submitPaymentProof(codeOrId, userId, { bankName = "", senderName = "", paymentNote = "", proofFile = "" }) {
  const store = loadStore();
  const order = store.orders.find((o) => (o.orderCode === codeOrId || o.id === codeOrId) && o.userId === userId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  if (order.status === "paid") return { ok: false, message: "Pesanan ini sudah lunas." };

  if (bankName) order.paymentBank = String(bankName).trim().slice(0, 120);
  order.paymentSender = String(senderName || order.userName).trim().slice(0, 80);
  if (paymentNote) order.paymentNote = String(paymentNote).trim().slice(0, 300);
  if (proofFile) order.proofFile = path.basename(String(proofFile));
  order.status = "awaiting_verification";
  order.updatedAt = new Date().toISOString();
  saveStore(store);
  return {
    ok: true,
    order,
    message: "Bukti transfer berhasil dikirim. Menunggu verifikasi administrator.",
  };
}

function confirmPayment(orderId, userId, { senderName = "", paymentNote = "" }) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId && o.userId === userId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  if (order.status === "paid") return { ok: false, message: "Pesanan ini sudah lunas." };

  order.paymentSender = String(senderName || order.userName).trim().slice(0, 80);
  order.paymentNote = String(paymentNote || "").trim().slice(0, 300);
  order.status = "awaiting_verification";
  order.updatedAt = new Date().toISOString();
  saveStore(store);
  return {
    ok: true,
    order,
    message: "Konfirmasi pembayaran terkirim. Menunggu verifikasi administrator.",
  };
}

function approveOrder(orderId) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  if (order.status === "paid") return { ok: false, message: "Pesanan sudah disetujui sebelumnya." };

  const issuedKeys = [];
  const devicesPerLicense = order.includeAndroid ? 2 : 1;
  for (let i = 0; i < order.quantity; i++) {
    const lic = licenseStore.createLicense({
      ownerName: order.userName,
      userId: order.userId,
      maxDevices: devicesPerLicense,
      includeAndroid: order.includeAndroid,
      planName: order.planName,
      expiresAt: null, // LIFETIME
      notes: `Order ${order.orderCode}`,
    });
    issuedKeys.push(lic.key);
  }

  order.status = "paid";
  order.issuedLicenseKeys = issuedKeys;
  order.approvedAt = new Date().toISOString();
  order.updatedAt = new Date().toISOString();
  saveStore(store);

  return {
    ok: true,
    order,
    issuedKeys,
    message: `Pesanan ${order.orderCode} disetujui. ${issuedKeys.length} kunci lisensi Lifetime berhasil diterbitkan ke akun ${order.userName}.`,
  };
}

function rejectOrder(orderId, reason = "") {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  if (order.status === "paid") return { ok: false, message: "Pesanan yang sudah lunas tidak dapat ditolak." };

  order.status = "rejected";
  order.rejectReason = String(reason || "Pembayaran belum ditemukan / dibatalkan.").trim().slice(0, 200);
  order.updatedAt = new Date().toISOString();
  saveStore(store);
  return { ok: true, order, message: `Pesanan ${order.orderCode} ditolak.` };
}

function upsertScalevOrder({
  externalOrderId,
  userId = "",
  userName = "Pelanggan",
  userEmail = "",
  userPhone = "",
  quantity = 1,
  includeAndroid = false,
  variantUniqueId = "",
  totalAmount = 0,
  paymentMethod = "scalev",
  pgReferenceId = "",
}) {
  const extId = String(externalOrderId || "").trim();
  if (!extId) return { ok: false, message: "externalOrderId Scalev kosong." };

  const store = loadStore();
  let order = store.orders.find((o) => o.externalOrderId === extId);
  const nowIso = new Date().toISOString();
  const qty = Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1)));
  const withAndroid = Boolean(includeAndroid);
  const unitPrice = CATALOG.baseLicensePrice + (withAndroid ? CATALOG.androidAddonPrice : 0);
  const computedTotal = totalAmount > 0 ? Math.round(Number(totalAmount)) : unitPrice * qty;
  const planName = withAndroid
    ? "Arva Nexmus Lifetime (Windows + Smartphone Android)"
    : "Arva Nexmus Lifetime (Desktop Windows)";

  if (order) {
    if (userId && !order.userId) order.userId = userId;
    if (userEmail && !order.userEmail) order.userEmail = userEmail;
    if (userName && (!order.userName || order.userName === "Pelanggan")) order.userName = userName;
    if (userPhone && !order.userPhone) order.userPhone = userPhone;
    if (paymentMethod) order.paymentBank = paymentMethod;
    if (pgReferenceId) order.pgReferenceId = pgReferenceId;
    order.updatedAt = nowIso;
    saveStore(store);
    return { ok: true, order, created: false };
  }

  const orderCode = makeOrderCode();
  order = {
    id: uuidv4(),
    source: "scalev",
    externalOrderId: extId,
    variantUniqueId: String(variantUniqueId || ""),
    pgReferenceId: String(pgReferenceId || ""),
    orderCode,
    agreementRef: `AGR-${orderCode}`,
    termsVersion: TERMS_VERSION,
    agreedAt: nowIso,
    userId: userId || "",
    userName: String(userName || "Pelanggan").trim(),
    userEmail: String(userEmail || "").trim().toLowerCase(),
    userPhone: String(userPhone || "").trim().slice(0, 30),
    planName,
    quantity: qty,
    includeAndroid: withAndroid,
    unitPrice,
    totalAmount: computedTotal,
    uniqueCode: 0,
    payableAmount: computedTotal,
    status: "pending_payment",
    paymentBank: String(paymentMethod || "scalev"),
    paymentSender: String(userName || "").trim(),
    paymentNote: `Scalev Order ${extId}`,
    proofFile: "",
    issuedLicenseKeys: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.orders.push(order);
  saveStore(store);
  return { ok: true, order, created: true };
}

/**
 * Strictly idempotent fulfillment for paid Scalev webhook events.
 * Calling this multiple times for the same externalOrderId NEVER issues duplicate licenses.
 */
function fulfillScalevOrder(params) {
  const up = upsertScalevOrder(params);
  if (!up.ok) return up;

  const store = loadStore();
  const order = store.orders.find((o) => o.id === up.order.id);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan setelah upsert." };

  if (order.status === "paid" && Array.isArray(order.issuedLicenseKeys) && order.issuedLicenseKeys.length > 0) {
    return { ok: true, alreadyFulfilled: true, order, issuedKeys: order.issuedLicenseKeys };
  }

  if (params.userId) order.userId = params.userId;
  if (params.userEmail) order.userEmail = params.userEmail;
  if (params.userName) order.userName = params.userName;
  if (params.paymentMethod) order.paymentBank = params.paymentMethod;
  if (params.pgReferenceId) order.pgReferenceId = params.pgReferenceId;

  const issuedKeys = [];
  const devicesPerLicense = order.includeAndroid ? 2 : 1;
  for (let i = 0; i < order.quantity; i++) {
    const lic = licenseStore.createLicense({
      ownerName: order.userName,
      userId: order.userId,
      maxDevices: devicesPerLicense,
      includeAndroid: order.includeAndroid,
      planName: order.planName,
      expiresAt: null, // LIFETIME
      notes: `Scalev ${order.externalOrderId} (${order.orderCode})`,
    });
    issuedKeys.push(lic.key);
  }

  order.status = "paid";
  order.issuedLicenseKeys = issuedKeys;
  order.approvedAt = new Date().toISOString();
  order.updatedAt = new Date().toISOString();
  saveStore(store);

  return { ok: true, alreadyFulfilled: false, order, issuedKeys };
}

module.exports = {
  PROOFS_DIR,
  getCatalog,
  loadBonuses,
  updateBonusModule,
  getUserLmsProgress,
  toggleUserLmsProgress,
  findOrderByCode,
  findOrderByIdempotencyKey,
  findOrderByExternalId,
  listAllOrders,
  listOrdersByUser,
  createOrder,
  confirmPayment,
  submitPaymentProof,
  approveOrder,
  rejectOrder,
  upsertScalevOrder,
  fulfillScalevOrder,
};
