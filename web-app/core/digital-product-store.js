const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { APP_DIR, ensureAppDir } = require("./proxy-core");
const orderStore = require("./order-store");

const FILE = path.join(APP_DIR, "digital-products.json");
const CATEGORIES = new Set(["account", "ecourse", "ebook", "license"]);
const id = () => crypto.randomUUID();
const RESERVATION_MS = 60 * 60 * 1000;
function validHttpUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname);
  } catch { return false; }
}
function validCoverImageUrl(value) {
  const url = String(value || "").trim();
  if (!url) return true;
  return /^\/uploads\/digital-products\/[a-zA-Z0-9._-]+$/.test(url) || validHttpUrl(url);
}
function validDateOnly(value) {
  const date = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function load() {
  ensureAppDir();
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const db = {
      products: Array.isArray(data.products) ? data.products.map((p) => ({ category: "account", ...p })) : [],
      orders: Array.isArray(data.orders) ? data.orders : [],
    };
    if (releaseExpired(db)) save(db);
    return db;
  } catch { return { products: [], orders: [] }; }
}
function save(db) {
  ensureAppDir();
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
function releaseUnits(db, order) {
  const p = db.products.find((x) => x.id === order.productId);
  for (const a of p?.accesses || []) if (order.accessIds.includes(a.id) && a.status === "reserved" && a.orderId === order.id) { a.status = "available"; a.orderId = ""; }
  order.status = "released";
}
/** Batalkan otomatis pesanan yang menahan stok lebih dari 1 jam tanpa pembayaran. */
function releaseExpired(db) {
  const cutoff = Date.now() - RESERVATION_MS;
  const stale = db.orders.filter((o) => o.status === "pending_payment" && o.accessIds?.length && Date.parse(o.createdAt) <= cutoff);
  for (const order of stale) releaseUnits(db, order);
  return stale.length > 0;
}
function expired(access) {
  if (access.status === "expired") return true;
  if (!access.expiresAt) return false;
  const dateOnly = String(access.expiresAt).slice(0, 10);
  const endOfDay = Date.parse(`${dateOnly}T23:59:59.999`);
  return Number.isFinite(endOfDay) && endOfDay < Date.now();
}
function availableCount(product) { return (product.accesses || []).filter((a) => a.status === "available" && !expired(a)).length; }
function slugify(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "produk";
}
function validCompareAtPrice(value) { return Number.isSafeInteger(value) && value >= 0; }
function safeProduct(p) {
  return {
    id: p.id, name: p.name, description: p.description, price: p.price, active: p.active,
    compareAtPrice: Number(p.compareAtPrice) > p.price ? Number(p.compareAtPrice) : 0,
    category: p.category || "account", stock: availableCount(p), academyModuleId: p.academyModuleId || "",
    coverImageUrl: p.coverImageUrl || "",
    createdAt: p.createdAt,
  };
}
function listPublic() {
  const all = load().products;
  return all.filter((p) => p.active).map((p) => {
    // Nama kembar: tambahkan potongan id agar setiap produk tetap punya URL sendiri.
    const base = slugify(p.name);
    const duplicate = all.some((other) => other.id !== p.id && slugify(other.name) === base);
    return { ...safeProduct(p), slug: duplicate ? `${base}-${p.id.slice(0, 6)}` : base };
  });
}
function listAdmin() {
  return load().products.map((p) => ({ ...safeProduct(p), compareAtPrice: Number(p.compareAtPrice) || 0, variantUniqueId: p.variantUniqueId, deliverableUrl: p.deliverableUrl || "", accesses: p.accesses || [] }));
}
function validateCategoryProduct(category, { deliverableUrl = "", academyModuleId = "" } = {}) {
  if (!CATEGORIES.has(category)) return "Kategori produk tidak valid.";
  if (category === "ebook" && !validHttpUrl(deliverableUrl)) return "Ebook memerlukan tautan file atau halaman akses yang valid.";
  if (category === "ecourse" && !orderStore.loadBonuses().some((m) => m.id === academyModuleId && !m.isPreparing)) return "Pilih modul Nexmus Academy yang sudah siap diakses.";
  return "";
}
function createProduct(input) {
  const name = String(input.name || "").trim().slice(0, 100);
  const description = String(input.description || "").trim().slice(0, 2000);
  const price = Math.round(Number(input.price));
  const variantUniqueId = String(input.variantUniqueId || "").trim().slice(0, 160);
  const category = String(input.category || "account").trim();
  const deliverableUrl = String(input.deliverableUrl || "").trim().slice(0, 1000);
  const academyModuleId = String(input.academyModuleId || "").trim().slice(0, 80);
  const coverImageUrl = String(input.coverImageUrl || "").trim().slice(0, 1000);
  const compareAtPrice = Math.round(Number(input.compareAtPrice || 0));
  if (!validCompareAtPrice(compareAtPrice)) return { ok: false, message: "Harga coret harus berupa angka 0 atau lebih." };
  if (!validCoverImageUrl(coverImageUrl)) return { ok: false, message: "Cover harus memakai URL HTTP/HTTPS atau gambar yang diunggah." };
  const categoryError = validateCategoryProduct(category, { deliverableUrl, academyModuleId });
  if (categoryError) return { ok: false, message: categoryError };
  if (name.length < 2 || !description || !Number.isSafeInteger(price) || price < 1 || !variantUniqueId) return { ok: false, message: "Nama, deskripsi, harga, dan Variant Unique ID Scalev wajib diisi dengan benar." };
  const db = load();
  if (db.products.some((p) => p.variantUniqueId === variantUniqueId)) return { ok: false, message: "Variant Unique ID Scalev sudah dipakai produk lain." };
  const product = { id: id(), name, description, price, compareAtPrice, variantUniqueId, category, deliverableUrl, academyModuleId, coverImageUrl, active: input.active !== false, accesses: [], createdAt: new Date().toISOString() };
  db.products.push(product); save(db); return { ok: true, product: safeProduct(product) };
}
function updateProduct(productId, input) {
  const db = load(); const p = db.products.find((x) => x.id === productId);
  if (!p) return { ok: false, message: "Produk tidak ditemukan." };
  const nextCategory = String(input.category ?? p.category ?? "account");
  if (nextCategory !== (p.category || "account") && ((p.accesses || []).length || db.orders.some((o) => o.productId === p.id))) return { ok: false, message: "Kategori produk tidak dapat diganti setelah stok atau pesanan dibuat." };
  const next = {
    ...p,
    name: input.name === undefined ? p.name : String(input.name).trim().slice(0, 100),
    description: input.description === undefined ? p.description : String(input.description).trim().slice(0, 2000),
    price: input.price === undefined ? p.price : Math.round(Number(input.price)),
    compareAtPrice: input.compareAtPrice === undefined ? Number(p.compareAtPrice) || 0 : Math.round(Number(input.compareAtPrice || 0)),
    variantUniqueId: input.variantUniqueId === undefined ? p.variantUniqueId : String(input.variantUniqueId).trim().slice(0, 160),
    category: nextCategory,
    deliverableUrl: input.deliverableUrl === undefined ? p.deliverableUrl || "" : String(input.deliverableUrl).trim().slice(0, 1000),
    academyModuleId: input.academyModuleId === undefined ? p.academyModuleId || "" : String(input.academyModuleId).trim().slice(0, 80),
    coverImageUrl: input.coverImageUrl === undefined ? p.coverImageUrl || "" : String(input.coverImageUrl).trim().slice(0, 1000),
    active: input.active === undefined ? p.active : Boolean(input.active),
  };
  const categoryError = validateCategoryProduct(next.category, next);
  if (categoryError) return { ok: false, message: categoryError };
  if (!validCompareAtPrice(next.compareAtPrice)) return { ok: false, message: "Harga coret harus berupa angka 0 atau lebih." };
  if (!validCoverImageUrl(next.coverImageUrl)) return { ok: false, message: "Cover harus memakai URL HTTP/HTTPS atau gambar yang diunggah." };
  if (!next.name || !next.description || !Number.isSafeInteger(next.price) || next.price < 1 || !next.variantUniqueId) return { ok: false, message: "Periksa kembali nama, deskripsi, harga, dan varian Scalev." };
  if (db.products.some((x) => x.id !== p.id && x.variantUniqueId === next.variantUniqueId)) return { ok: false, message: "Variant Unique ID Scalev sudah digunakan." };
  Object.assign(p, next); save(db); return { ok: true, product: safeProduct(p) };
}
function accessSignature(a, category) {
  return category === "license" ? `key:${String(a.licenseKey || "").toLowerCase()}` : `${String(a.email || "").toLowerCase()}|${String(a.url || "").toLowerCase()}`;
}
function addAccesses(productId, accesses) {
  if (!Array.isArray(accesses) || accesses.length < 1 || accesses.length > 500) return { ok: false, message: "Tambahkan 1 sampai 500 unit sekaligus." };
  const db = load(); const p = db.products.find((x) => x.id === productId);
  if (!p) return { ok: false, message: "Produk tidak ditemukan." };
  const category = p.category || "account";
  if (!["account", "license"].includes(category)) return { ok: false, message: "Kategori ini tidak menggunakan stok unit." };
  const clean = accesses.map((x) => ({
    email: String(x.email || "").trim().slice(0, 254), password: String(x.password || "").trim().slice(0, 500),
    url: String(x.url || "").trim().slice(0, 1000), licenseKey: String(x.licenseKey || "").trim().slice(0, 500),
    expiresAt: String(x.expiresAt || "").trim().slice(0, 40),
  }));
  if (category === "account" && clean.some((a) => !a.email || !a.password || !validHttpUrl(a.url))) return { ok: false, message: "Setiap akses akun harus berisi email, password, dan link http/https yang valid." };
  if (category === "license" && clean.some((a) => !a.licenseKey)) return { ok: false, message: "Setiap unit lisensi harus berisi kode lisensi." };
  if (category === "license" && clean.some((a) => a.url && !validHttpUrl(a.url))) return { ok: false, message: "Link petunjuk lisensi harus menggunakan http atau https." };
  if (clean.some((a) => a.expiresAt && !validDateOnly(a.expiresAt))) return { ok: false, message: "Tanggal kedaluwarsa harus valid." };
  const signatures = new Set(db.products.flatMap((prod) => (prod.accesses || []).map((a) => accessSignature(a, prod.category || "account"))));
  for (const access of clean) {
    const signature = accessSignature(access, category);
    if (signatures.has(signature)) return { ok: false, message: "Detail akses tersebut sudah terdaftar. Setiap unit stok harus berbeda." };
    signatures.add(signature);
  }
  p.accesses.push(...clean.map((a) => ({ id: id(), ...a, status: "available", orderId: "", userId: "", addedAt: new Date().toISOString() })));
  save(db); return { ok: true, stock: availableCount(p) };
}
function updateAccess(productId, accessId, patch) {
  const db = load(); const p = db.products.find((x) => x.id === productId); const a = p?.accesses?.find((x) => x.id === accessId);
  if (!p || !a) return { ok: false, message: "Unit akses tidak ditemukan." };
  const category = p.category || "account";
  const next = { ...a };
  if (category === "account") {
    next.email = String(patch.email ?? a.email ?? "").trim().slice(0, 254);
    if (patch.password !== undefined && String(patch.password).trim()) next.password = String(patch.password).trim().slice(0, 500);
    next.url = String(patch.url ?? a.url ?? "").trim().slice(0, 1000);
    if (!next.email || !next.password || !validHttpUrl(next.url)) return { ok: false, message: "Email, password, dan link akses harus valid." };
  } else if (category === "license") {
    next.licenseKey = String(patch.licenseKey ?? a.licenseKey ?? "").trim().slice(0, 500);
    next.url = String(patch.url ?? a.url ?? "").trim().slice(0, 1000);
    if (!next.licenseKey) return { ok: false, message: "Kode lisensi wajib diisi." };
    if (next.url && !validHttpUrl(next.url)) return { ok: false, message: "Link petunjuk lisensi harus menggunakan http atau https." };
  } else return { ok: false, message: "Kategori ini tidak menggunakan unit stok." };
  next.expiresAt = String(patch.expiresAt ?? a.expiresAt ?? "").trim().slice(0, 40);
  if (next.expiresAt && !validDateOnly(next.expiresAt)) return { ok: false, message: "Tanggal kedaluwarsa harus valid." };
  const signature = accessSignature(next, category);
  if (p.accesses.some((other) => other.id !== a.id && accessSignature(other, category) === signature)) return { ok: false, message: "Detail ini sama dengan unit akses lain." };
  Object.assign(a, next, { updatedAt: new Date().toISOString() }); save(db); return { ok: true, access: a };
}
function getProduct(productId) { return load().products.find((p) => p.id === productId) || null; }
function reserve(productId, quantity, buyer) {
  const db = load(); const p = db.products.find((x) => x.id === productId && x.active);
  const qty = Math.floor(Number(quantity));
  if (!p) return { ok: false, message: "Produk tidak tersedia." };
  const category = p.category || "account";
  const inventory = ["account", "license"].includes(category);
  if (!Number.isInteger(qty) || qty < 1 || qty > (inventory ? 20 : 1)) return { ok: false, message: inventory ? "Jumlah pembelian harus 1 sampai 20." : "Kategori ini dibeli satu unit per transaksi." };
  const available = inventory ? p.accesses.filter((a) => a.status === "available" && !expired(a)).slice(0, qty) : [];
  if (inventory && available.length !== qty) return { ok: false, message: `Stok tidak mencukupi. Tersedia ${available.length} akses.` };
  const order = { id: id(), productId: p.id, productName: p.name, category, academyModuleId: p.academyModuleId || "", quantity: qty, unitPrice: p.price, totalAmount: p.price * qty, buyerId: buyer.id, buyerEmail: buyer.email, buyerName: buyer.name, externalOrderId: "", paymentUrl: "", status: "pending_payment", accessIds: available.map((a) => a.id), createdAt: new Date().toISOString(), paidAt: "" };
  for (const a of available) { a.status = "reserved"; a.orderId = order.id; }
  db.orders.push(order); save(db); return { ok: true, order };
}
function attachPayment(orderId, { externalOrderId, paymentUrl, totalAmount }) {
  const db = load(); const order = db.orders.find((x) => x.id === orderId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  order.externalOrderId = String(externalOrderId || ""); order.paymentUrl = String(paymentUrl || "");
  if (Number(totalAmount) > 0) order.totalAmount = Math.round(Number(totalAmount));
  save(db); return { ok: true, order };
}
function release(orderId) {
  const db = load(); const order = db.orders.find((x) => x.id === orderId && x.status === "pending_payment");
  if (!order) return { ok: false, message: "Pesanan menunggu pembayaran tidak ditemukan." };
  releaseUnits(db, order); save(db); return { ok: true };
}
function findOrderByExternalId(externalOrderId) { return load().orders.find((x) => x.externalOrderId && x.externalOrderId === String(externalOrderId)) || null; }
function fulfill(externalOrderId) {
  const db = load(); const order = db.orders.find((x) => x.externalOrderId === String(externalOrderId));
  if (!order) return { ok: false, message: "Pesanan produk Scalev tidak ditemukan." };
  const p = db.products.find((x) => x.id === order.productId);
  if (!p) return { ok: false, message: "Produk pesanan tidak ditemukan." };
  const category = p.category || "account";
  let selected = (p.accesses || []).filter((a) => order.accessIds.includes(a.id));
  if (order.status === "paid") return { ok: true, alreadyFulfilled: true, order, accesses: selected };
  if (["account", "license"].includes(category)) {
    // Pembayaran masuk setelah pesanan batal: berikan unit yang masih tersedia, utamakan unit semula.
    if (order.status === "released") {
      const free = (p.accesses || []).filter((a) => a.status === "available" && !expired(a));
      free.sort((a, b) => order.accessIds.includes(b.id) - order.accessIds.includes(a.id));
      selected = free.slice(0, order.quantity);
      order.accessIds = selected.map((a) => a.id);
      for (const a of selected) { a.status = "reserved"; a.orderId = order.id; }
    }
    if (selected.length !== order.quantity || selected.some((a) => a.status !== "reserved" || a.orderId !== order.id)) return { ok: false, message: "Stok pesanan tidak lagi dapat dipastikan; perlu pemeriksaan admin." };
    for (const a of selected) { a.status = "sold"; a.userId = order.buyerId; a.orderId = order.id; a.soldAt = new Date().toISOString(); }
  }
  order.status = "paid"; order.paidAt = new Date().toISOString(); save(db); return { ok: true, alreadyFulfilled: false, order, accesses: selected };
}
function listOrders() {
  const db = load(); return db.orders.slice().reverse().map((o) => ({ ...o, accesses: (db.products.find((p) => p.id === o.productId)?.accesses || []).filter((a) => o.accessIds.includes(a.id)).map((a) => ({ id: a.id, email: a.email, status: a.status })) }));
}
function listMine(userId) {
  const db = load(); return db.orders.filter((o) => o.buyerId === userId && o.status === "paid").slice().reverse().map((o) => {
    const p = db.products.find((x) => x.id === o.productId) || {};
    return { ...o, category: p.category || o.category || "account", deliverableUrl: p.deliverableUrl || "", academyModuleId: p.academyModuleId || "", accesses: (p.accesses || []).filter((a) => o.accessIds.includes(a.id)).map((a) => ({ email: a.email, password: a.password, url: a.url, licenseKey: a.licenseKey, expiresAt: a.expiresAt, status: a.status })) };
  });
}

module.exports = { listPublic, listAdmin, createProduct, updateProduct, addAccesses, updateAccess, getProduct, reserve, attachPayment, release, findOrderByExternalId, fulfill, listOrders, listMine };
