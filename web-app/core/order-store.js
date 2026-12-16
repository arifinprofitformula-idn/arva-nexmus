const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");
const licenseStore = require("./license-store");

const ORDERS_FILE = path.join(APP_DIR, "orders.json");

const CATALOG = {
  currency: "IDR",
  baseLicensePrice: 149000,
  androidAddonPrice: 50000,
  billingModel: "LIFETIME",
  planTitle: "Lisensi Arva Nexmus — Lifetime",
  planDescription:
    "Pembelian per lisensi sekali bayar (Lifetime). Sudah termasuk aplikasi Desktop Windows Portable tanpa batas jendela. Tambahkan opsi Smartphone Android (.apk) hanya +Rp 50.000.",
  bonuses: [
    {
      id: "b1",
      number: 1,
      title: "Panduan praktis penggunaan Arva Nexmus",
      desc: "Langkah cepat aktivasi lisensi, pengaturan koneksi VPS, hingga pembukaan sesi multi-akun terisolasi.",
    },
    {
      id: "b2",
      number: 2,
      title: "Tips ternak akun muse mudah",
      desc: "Strategi penataan workspace, penamaan akun, dan pengelolaan sesi harian secara rapi dan konsisten.",
    },
    {
      id: "b3",
      number: 3,
      title: "Tips dan trik unlimited akun email",
      desc: "Panduan pengelolaan alias dan struktur email domain pribadi agar mudah dipetakan per akun.",
    },
    {
      id: "b4",
      number: 4,
      title: "Tips dan trik verifikasi registrasi akun",
      desc: "Checklist persiapan profil, koneksi server, dan tahapan verifikasi yang rapi saat pendaftaran.",
    },
    {
      id: "b5",
      number: 5,
      title: "Formula auto generate video",
      desc: "Kerangka workflow produksi konten video berulang dengan template dan alur kerja terstruktur.",
    },
    {
      id: "b6",
      number: 6,
      title: "Formula auto generate audio + AI Voice Creator",
      desc: "Panduan pembuatan narasi audio dan pengisi suara AI untuk kebutuhan konten harian.",
    },
    {
      id: "b7",
      number: 7,
      title: "Mesin cuan organik otomatis 24 jam",
      desc: "Blueprint distribusi konten organik terjadwal untuk membangun aset digital jangka panjang.",
    },
  ],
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

function getCatalog() {
  return CATALOG;
}

function makeOrderCode() {
  const dt = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `INV-NX-${dt}-${rand}`;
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

function createOrder({ userId, userName, userEmail, quantity = 1, includeAndroid = false, notes = "" }) {
  const qty = Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1)));
  const withAndroid = Boolean(includeAndroid);
  const unitPrice = CATALOG.baseLicensePrice + (withAndroid ? CATALOG.androidAddonPrice : 0);
  const totalAmount = unitPrice * qty;

  const order = {
    id: uuidv4(),
    orderCode: makeOrderCode(),
    userId,
    userName: String(userName || "Pelanggan").trim(),
    userEmail: String(userEmail || "").trim(),
    planName: withAndroid
      ? "Arva Nexmus Lifetime (Windows + Smartphone Android)"
      : "Arva Nexmus Lifetime (Desktop Windows)",
    quantity: qty,
    includeAndroid: withAndroid,
    unitPrice,
    totalAmount,
    status: "pending_payment", // pending_payment | awaiting_verification | paid | rejected
    paymentSender: "",
    paymentNote: String(notes || "").trim(),
    issuedLicenseKeys: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const store = loadStore();
  store.orders.push(order);
  saveStore(store);
  return { ok: true, order };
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

module.exports = {
  getCatalog,
  listAllOrders,
  listOrdersByUser,
  createOrder,
  confirmPayment,
  approveOrder,
  rejectOrder,
};
