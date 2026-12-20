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
const ACADEMY_SETTINGS_FILE = path.join(APP_DIR, "academy-settings.json");
const ACADEMY_ENTITLEMENTS_FILE = path.join(APP_DIR, "academy-entitlements.json");
const ACADEMY_MEMBER_STATE_FILE = path.join(APP_DIR, "academy-member-state.json");
const PROOFS_DIR = path.join(APP_DIR, "proofs");

const DEFAULT_ACADEMY_SETTINGS = {
  vipTitle: "Upgrade VIP Premium — NEXMUS Academy",
  vipPrice: 199000,
  vipDescription:
    "Buka akses penuh seluruh modul VIP Premium NEXMUS Academy (multi-video panduan, teks langkah-langkah, dan menu download pelengkap) sekali bayar seumur hidup.",
};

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
  androidOnlyPrice: 97000,
  androidStrikePrice: 149000,
  baseLicensePrice: 149000,
  desktopStrikePrice: 199000,
  bundlePrice: 199000,
  bundleStrikePrice: 348000,
  androidAddonPrice: 50000,
  billingModel: "LIFETIME",
  planTitle: "Lisensi Arva Nexmus — Lifetime",
  planDescription:
    "Pembelian per lisensi sekali bayar (Lifetime). Pilih paket sesuai perangkat Anda: Android (Rp 97.000), Windows Desktop (Rp 149.000), atau Android + Windows Desktop (Rp 199.000).",
  bonuses: DEFAULT_BONUSES,
};

function resolvePlan({ plan = "", includeAndroid = false } = {}) {
  const p = String(plan || "").trim().toLowerCase();
  if (p === "android") {
    return {
      plan: "android",
      unitPrice: CATALOG.androidOnlyPrice,
      strikePrice: CATALOG.androidStrikePrice,
      includeAndroid: true,
      includeDesktop: false,
      devicesPerLicense: 1,
      planName: "Arva Nexmus Lifetime (Android)",
    };
  }
  if (p === "bundle" || p === "duo" || (!p && Boolean(includeAndroid))) {
    return {
      plan: "bundle",
      unitPrice: CATALOG.bundlePrice,
      strikePrice: CATALOG.bundleStrikePrice,
      includeAndroid: true,
      includeDesktop: true,
      devicesPerLicense: 2,
      planName: "Arva Nexmus Lifetime (Android + Windows Desktop)",
    };
  }
  return {
    plan: "desktop",
    unitPrice: CATALOG.baseLicensePrice,
    strikePrice: CATALOG.desktopStrikePrice,
    includeAndroid: false,
    includeDesktop: true,
    devicesPerLicense: 1,
    planName: "Arva Nexmus Lifetime (Windows Desktop)",
  };
}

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

function loadAcademySettings() {
  ensureAppDir();
  if (!fs.existsSync(ACADEMY_SETTINGS_FILE)) return { ...DEFAULT_ACADEMY_SETTINGS };
  try {
    const parsed = JSON.parse(fs.readFileSync(ACADEMY_SETTINGS_FILE, "utf8"));
    return {
      vipTitle: String(parsed?.vipTitle || DEFAULT_ACADEMY_SETTINGS.vipTitle).trim().slice(0, 120),
      vipPrice: Math.max(10000, Math.round(Number(parsed?.vipPrice) || DEFAULT_ACADEMY_SETTINGS.vipPrice)),
      vipDescription: String(parsed?.vipDescription || DEFAULT_ACADEMY_SETTINGS.vipDescription)
        .trim()
        .slice(0, 400),
    };
  } catch {
    return { ...DEFAULT_ACADEMY_SETTINGS };
  }
}

function updateAcademySettings(patch = {}) {
  const cur = loadAcademySettings();
  const next = {
    vipTitle:
      typeof patch.vipTitle === "string" && patch.vipTitle.trim()
        ? patch.vipTitle.trim().slice(0, 120)
        : cur.vipTitle,
    vipPrice:
      patch.vipPrice !== undefined && Number.isFinite(Number(patch.vipPrice))
        ? Math.max(10000, Math.round(Number(patch.vipPrice)))
        : cur.vipPrice,
    vipDescription:
      typeof patch.vipDescription === "string" && patch.vipDescription.trim()
        ? patch.vipDescription.trim().slice(0, 400)
        : cur.vipDescription,
  };
  ensureAppDir();
  fs.writeFileSync(ACADEMY_SETTINGS_FILE, JSON.stringify(next, null, 2), "utf8");
  return { ok: true, settings: next, message: "Pengaturan VIP Premium Academy disimpan." };
}

function loadAcademyEntitlements() {
  ensureAppDir();
  if (!fs.existsSync(ACADEMY_ENTITLEMENTS_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(ACADEMY_ENTITLEMENTS_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveAcademyEntitlements(map) {
  ensureAppDir();
  fs.writeFileSync(ACADEMY_ENTITLEMENTS_FILE, JSON.stringify(map, null, 2), "utf8");
}

function getUserAcademyTier(userId) {
  if (!userId) return "basic";
  const map = loadAcademyEntitlements();
  return map[userId]?.tier === "vip" ? "vip" : "basic";
}

function getUserAcademyModuleIds(userId) {
  if (!userId) return [];
  const modules = loadAcademyEntitlements()[userId]?.modules;
  return modules && typeof modules === "object" ? Object.keys(modules) : [];
}

function hasUserAcademyModule(userId, moduleId) {
  if (!userId || !moduleId) return false;
  return Boolean(loadAcademyEntitlements()[userId]?.modules?.[moduleId]);
}

function grantUserAcademyModule(userId, moduleId, meta = {}) {
  if (!userId || !moduleId) return { ok: false, message: "Pembeli atau modul Academy tidak valid." };
  if (!loadBonuses().some((mod) => mod.id === moduleId)) return { ok: false, message: "Modul Nexmus Academy tidak ditemukan." };
  const map = loadAcademyEntitlements();
  const current = map[userId] && typeof map[userId] === "object" ? map[userId] : {};
  const modules = current.modules && typeof current.modules === "object" ? current.modules : {};
  const existing = modules[moduleId];
  modules[moduleId] = {
    unlockedAt: existing?.unlockedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    orderId: meta.orderId || existing?.orderId || "",
    orderCode: meta.orderCode || existing?.orderCode || "",
    grantedBy: meta.grantedBy || "digital_product_payment",
  };
  map[userId] = { ...current, modules };
  saveAcademyEntitlements(map);
  return { ok: true, alreadyGranted: Boolean(existing), entitlement: modules[moduleId] };
}

function grantUserAcademyVip(userId, meta = {}) {
  if (!userId) return { ok: false, message: "User ID tidak valid." };
  const map = loadAcademyEntitlements();
  const current = map[userId] && typeof map[userId] === "object" ? map[userId] : {};
  const alreadyVip = current.tier === "vip";
  map[userId] = {
    ...current,
    tier: "vip",
    unlockedAt: current.unlockedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    orderId: meta.orderId || current.orderId || "",
    orderCode: meta.orderCode || current.orderCode || "",
    grantedBy: meta.grantedBy || "payment",
  };
  saveAcademyEntitlements(map);
  return { ok: true, alreadyVip, entitlement: map[userId] };
}

function normalizeLessonItem(raw, idx = 0) {
  const videoUrl = String(raw?.videoUrl || "").trim().slice(0, 500);
  const contentText = String(raw?.contentText || "").trim().slice(0, 12000);
  const rawDownloads = Array.isArray(raw?.downloads) ? raw.downloads : [];
  const downloads = rawDownloads
    .map((d) => ({
      label: String(d?.label || "").trim().slice(0, 100) || "Unduh Materi",
      url: String(d?.url || "").trim().slice(0, 600),
      fileType: String(d?.fileType || "").trim().slice(0, 24),
    }))
    .filter((d) => d.url);
  let type = String(raw?.type || "").trim().toLowerCase();
  if (!["video", "text", "download", "hybrid"].includes(type)) {
    if (videoUrl && contentText) type = "hybrid";
    else if (videoUrl) type = "video";
    else if (downloads.length && !contentText) type = "download";
    else type = "text";
  }
  return {
    id: String(raw?.id || `lsn_${idx + 1}_${crypto.randomBytes(3).toString("hex")}`).trim().slice(0, 48),
    title: String(raw?.title || "").trim().slice(0, 140) || `Materi ${idx + 1}`,
    type,
    duration: String(raw?.duration || "").trim().slice(0, 30),
    videoUrl,
    contentText,
    downloads,
  };
}

const DEFAULT_TOPIC_ICONS = ["book", "users", "mail", "check", "film", "audio", "chart"];

function normalizeBonusModule(b, idx = 0) {
  const defaultTier = idx < 2 ? "basic" : "vip";
  const accessTier = b?.accessTier === "vip" || b?.accessTier === "basic" ? b.accessTier : defaultTier;
  const status = ["ready", "preparing", "auto"].includes(b?.status) ? b.status : "auto";
  const icon = DEFAULT_TOPIC_ICONS.includes(b?.icon) ? b.icon : DEFAULT_TOPIC_ICONS[idx % DEFAULT_TOPIC_ICONS.length];

  let lessons = [];
  if (Array.isArray(b?.lessons)) {
    lessons = b.lessons.map((l, i) => normalizeLessonItem(l, i));
  } else if (String(b?.videoUrl || "").trim() || String(b?.resourceUrl || "").trim()) {
    lessons = [
      normalizeLessonItem(
        {
          id: `${b.id || "mod"}_l1`,
          title: b.title || `Materi ${idx + 1}`,
          type: b.videoUrl && b.summary ? "hybrid" : b.videoUrl ? "video" : "text",
          duration: b.duration || "",
          videoUrl: b.videoUrl || "",
          contentText: b.summary || "",
          downloads: b.resourceUrl
            ? [{ label: "Materi Pendukung / Download", url: b.resourceUrl, fileType: "LINK" }]
            : [],
        },
        0
      ),
    ];
  }

  const firstVideo = lessons.find((l) => l.videoUrl)?.videoUrl || String(b?.videoUrl || "").trim();
  const hasContent = lessons.some((l) => l.videoUrl || l.contentText || (l.downloads && l.downloads.length > 0));
  const isPreparing = status === "preparing" || (status === "auto" && !hasContent);

  return {
    id: String(b?.id || `b${idx + 1}`),
    number: Number(b?.number) || idx + 1,
    icon,
    category: String(b?.category || "Materi").trim().slice(0, 40),
    duration: String(b?.duration || "").trim().slice(0, 30),
    title: String(b?.title || `Modul ${idx + 1}`).trim().slice(0, 140),
    desc: String(b?.desc || "").trim().slice(0, 300),
    summary: String(b?.summary || "").trim().slice(0, 800),
    videoUrl: firstVideo,
    thumbnailUrl: String(b?.thumbnailUrl || "").trim().slice(0, 500),
    resourceUrl: String(b?.resourceUrl || "").trim().slice(0, 500),
    accessTier,
    status,
    isPreparing,
    lessons,
  };
}

function loadBonuses() {
  ensureAppDir();
  if (!fs.existsSync(BONUSES_FILE)) return DEFAULT_BONUSES.map((b, i) => normalizeBonusModule(b, i));
  try {
    const parsed = JSON.parse(fs.readFileSync(BONUSES_FILE, "utf8"));
    if (Array.isArray(parsed) && parsed.length) return parsed.map((b, i) => normalizeBonusModule(b, i));
  } catch {
    /* fallback */
  }
  return DEFAULT_BONUSES.map((b, i) => normalizeBonusModule(b, i));
}

function saveBonuses(list) {
  ensureAppDir();
  fs.writeFileSync(BONUSES_FILE, JSON.stringify(list, null, 2), "utf8");
}

function createBonusModule(payload = {}) {
  const list = loadBonuses();
  const nextNum = list.length + 1;
  const id = `b_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;
  const mod = normalizeBonusModule(
    {
      id,
      number: nextNum,
      title: String(payload.title || "").trim() || `Modul ${nextNum}`,
      desc: String(payload.desc || "").trim(),
      summary: String(payload.summary || "").trim(),
      category: String(payload.category || "Materi").trim(),
      duration: String(payload.duration || "").trim(),
      thumbnailUrl: String(payload.thumbnailUrl || "").trim(),
      accessTier: payload.accessTier === "vip" ? "vip" : "basic",
      status: ["ready", "preparing", "auto"].includes(payload.status) ? payload.status : "auto",
      lessons: Array.isArray(payload.lessons) ? payload.lessons : [],
    },
    list.length
  );
  list.push(mod);
  saveBonuses(list);
  return { ok: true, bonus: mod, bonuses: list, message: "Modul baru berhasil ditambahkan." };
}

function deleteBonusModule(id) {
  const list = loadBonuses();
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return { ok: false, message: "Modul tidak ditemukan." };
  list.splice(idx, 1);
  const reindexed = list.map((b, i) => ({ ...b, number: i + 1 }));
  saveBonuses(reindexed);
  return { ok: true, bonuses: reindexed, message: "Modul berhasil dihapus." };
}

function updateBonusModule(id, patch = {}) {
  const list = loadBonuses();
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return { ok: false, message: "Modul bonus tidak ditemukan." };
  const cur = list[idx];
  const nextLessons = Array.isArray(patch.lessons)
    ? patch.lessons.map((l, i) => normalizeLessonItem(l, i))
    : cur.lessons || [];
  const merged = {
    ...cur,
    title: typeof patch.title === "string" && patch.title.trim() ? patch.title.trim().slice(0, 140) : cur.title,
    desc: typeof patch.desc === "string" ? patch.desc.trim().slice(0, 300) : cur.desc,
    summary: typeof patch.summary === "string" ? patch.summary.trim().slice(0, 800) : cur.summary || "",
    category: typeof patch.category === "string" && patch.category.trim() ? patch.category.trim().slice(0, 40) : cur.category || "Materi",
    duration: typeof patch.duration === "string" ? patch.duration.trim().slice(0, 30) : cur.duration || "",
    videoUrl: typeof patch.videoUrl === "string" ? patch.videoUrl.trim().slice(0, 500) : cur.videoUrl || "",
    thumbnailUrl: typeof patch.thumbnailUrl === "string" ? patch.thumbnailUrl.trim().slice(0, 500) : cur.thumbnailUrl || "",
    resourceUrl: typeof patch.resourceUrl === "string" ? patch.resourceUrl.trim().slice(0, 500) : cur.resourceUrl || "",
    accessTier: patch.accessTier === "vip" || patch.accessTier === "basic" ? patch.accessTier : cur.accessTier,
    status: ["ready", "preparing", "auto"].includes(patch.status) ? patch.status : cur.status,
    lessons: nextLessons,
  };
  list[idx] = normalizeBonusModule(merged, idx);
  saveBonuses(list);
  return { ok: true, bonus: list[idx], bonuses: list, message: "Modul & daftar materi berhasil disimpan." };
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

function loadAcademyMemberStateMap() {
  ensureAppDir();
  if (!fs.existsSync(ACADEMY_MEMBER_STATE_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(ACADEMY_MEMBER_STATE_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveAcademyMemberStateMap(map) {
  ensureAppDir();
  fs.writeFileSync(ACADEMY_MEMBER_STATE_FILE, JSON.stringify(map, null, 2), "utf8");
}

function getUserAcademyState(userId) {
  const empty = { lastOpened: null, positions: {}, notes: {} };
  if (!userId) return empty;
  const map = loadAcademyMemberStateMap();
  const entry = map[userId];
  if (!entry || typeof entry !== "object") return empty;
  return {
    lastOpened: entry.lastOpened && typeof entry.lastOpened === "object" ? entry.lastOpened : null,
    positions: entry.positions && typeof entry.positions === "object" ? entry.positions : {},
    notes: entry.notes && typeof entry.notes === "object" ? entry.notes : {},
  };
}

function saveUserPlaybackPosition(userId, { moduleId, lessonId, seconds = 0, duration = 0, videoHash = "" } = {}) {
  if (!userId || !moduleId || !lessonId) return { ok: false, message: "Parameter tidak lengkap." };
  const map = loadAcademyMemberStateMap();
  const cur = getUserAcademyState(userId);
  const key = `${moduleId}::${lessonId}`;
  const sec = Number.isFinite(Number(seconds)) && Number(seconds) > 0 ? Math.round(Number(seconds) * 10) / 10 : 0;
  const dur = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Math.round(Number(duration) * 10) / 10 : 0;
  const effectiveSec = dur > 0 && sec >= dur - 0.5 ? 0 : sec;
  const now = new Date().toISOString();

  cur.lastOpened = { moduleId, lessonId, updatedAt: now };
  cur.positions[key] = {
    seconds: effectiveSec,
    duration: dur,
    videoHash: String(videoHash || "").slice(0, 64),
    updatedAt: now,
  };
  map[userId] = cur;
  saveAcademyMemberStateMap(map);
  return { ok: true, lastOpened: cur.lastOpened, position: cur.positions[key] };
}

function addUserAcademyNote(userId, { moduleId, lessonId, text, timestampSec = null } = {}) {
  if (!userId || !moduleId || !lessonId) return { ok: false, message: "Parameter tidak lengkap." };
  const clean = String(text || "").trim().slice(0, 2000);
  if (!clean) return { ok: false, message: "Isi catatan tidak boleh kosong." };
  const map = loadAcademyMemberStateMap();
  const cur = getUserAcademyState(userId);
  const key = `${moduleId}::${lessonId}`;
  const list = Array.isArray(cur.notes[key]) ? cur.notes[key] : [];
  const tsVal =
    timestampSec !== null && timestampSec !== undefined && Number.isFinite(Number(timestampSec)) && Number(timestampSec) >= 0
      ? Math.floor(Number(timestampSec))
      : null;
  const note = {
    id: `note_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    text: clean,
    timestampSec: tsVal,
    createdAt: new Date().toISOString(),
  };
  list.unshift(note);
  cur.notes[key] = list.slice(0, 100);
  map[userId] = cur;
  saveAcademyMemberStateMap(map);
  return { ok: true, note, notes: cur.notes[key] };
}

function deleteUserAcademyNote(userId, { moduleId, lessonId, noteId } = {}) {
  if (!userId || !moduleId || !lessonId || !noteId) return { ok: false, message: "Parameter tidak lengkap." };
  const map = loadAcademyMemberStateMap();
  const cur = getUserAcademyState(userId);
  const key = `${moduleId}::${lessonId}`;
  const list = Array.isArray(cur.notes[key]) ? cur.notes[key] : [];
  const next = list.filter((n) => n.id !== noteId);
  cur.notes[key] = next;
  map[userId] = cur;
  saveAcademyMemberStateMap(map);
  return { ok: true, notes: next };
}

function getCatalog() {
  return {
    ...CATALOG,
    academySettings: loadAcademySettings(),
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

const inFlightOrderIds = new Set();

function maskEmail(email) {
  const s = String(email || "").trim();
  if (!s || !s.includes("@")) return "";
  const [local, domain] = s.split("@");
  if (!local) return `•••@${domain}`;
  const keep = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${keep}•••@${domain}`;
}

function maskPhone(phone) {
  const digits = String(phone || "").replace(/[^0-9+]/g, "");
  if (!digits) return "";
  if (digits.length <= 4) return "••••";
  return `${digits.slice(0, 3)}•••${digits.slice(-3)}`;
}

function maskLicenseKey(key) {
  const s = String(key || "").trim();
  if (!s) return "";
  const parts = s.split("-");
  if (parts.length >= 4) {
    return `${parts[0]}-••••-••••-${parts[parts.length - 1]}`;
  }
  if (s.length <= 6) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function normalizeOrder(o) {
  if (!o) return null;
  const qty = Math.max(1, Math.floor(Number(o.quantity) || 1));
  const issuedArr = Array.isArray(o.issuedLicenseKeys) ? o.issuedLicenseKeys.filter(Boolean) : [];
  const issuedCount = issuedArr.length;

  let paymentStatus = o.paymentStatus;
  if (!paymentStatus) {
    if (o.status === "paid") paymentStatus = "verified";
    else if (o.status === "awaiting_verification") paymentStatus = "submitted";
    else if (o.status === "needs_followup") paymentStatus = "needs_followup";
    else if (o.status === "rejected") paymentStatus = "rejected";
    else paymentStatus = "unpaid";
  }

  let issuanceStatus = o.issuanceStatus;
  if (!issuanceStatus) {
    if (paymentStatus === "verified") {
      if (issuedCount >= qty) issuanceStatus = "issued";
      else if (issuedCount > 0) issuanceStatus = "partial";
      else issuanceStatus = "failed";
    } else {
      issuanceStatus = "pending";
    }
  }

  const storedPayable = Number(o.payableAmount ?? o.totalAmount ?? 0);
  const storedBase = Number(o.totalAmount ?? storedPayable);
  const storedUnique = o.uniqueCode !== undefined && o.uniqueCode !== null ? Number(o.uniqueCode) : null;

  return {
    ...o,
    quantity: qty,
    paymentStatus,
    issuanceStatus,
    issuedCount,
    baseAmount: storedBase,
    uniqueCode: storedUnique,
    payableAmount: storedPayable,
    receivedAmount: o.receivedAmount !== undefined && o.receivedAmount !== null ? Number(o.receivedAmount) : null,
    bankReference: String(o.bankReference || "").trim(),
    internalNote: String(o.internalNote || "").trim(),
    customerMessage: String(o.customerMessage || "").trim(),
    activityLog: Array.isArray(o.activityLog) ? o.activityLog : [],
    paymentDestination: o.paymentDestination || null,
  };
}

function getOrderGroup(norm) {
  if (norm.paymentStatus === "needs_followup") return "follow";
  if (norm.paymentStatus === "verified" && (norm.issuanceStatus === "partial" || norm.issuanceStatus === "failed")) {
    return "follow";
  }
  if (norm.paymentStatus === "submitted") return "review";
  if (norm.paymentStatus === "unpaid") return "wait";
  if (norm.paymentStatus === "verified" && norm.issuanceStatus === "issued") return "issued";
  if (norm.paymentStatus === "rejected") return "rejected";
  return "wait";
}

function appendActivity(order, { actor, action, fromStatus, toStatus, result = "ok", reason = "" }) {
  if (!Array.isArray(order.activityLog)) order.activityLog = [];
  order.activityLog.unshift({
    at: new Date().toISOString(),
    actorId: actor?.userId || "system",
    actorName: actor?.name || actor?.username || "Sistem",
    action: String(action || "").slice(0, 80),
    fromStatus: String(fromStatus || "").slice(0, 40),
    toStatus: String(toStatus || "").slice(0, 40),
    result: String(result || "ok").slice(0, 32),
    reason: String(reason || "").trim().slice(0, 240),
  });
  order.activityLog = order.activityLog.slice(0, 50);
}

function findDuplicateRefOrders(targetOrder, allOrders) {
  const refs = new Set();
  if (targetOrder.bankReference) refs.add(targetOrder.bankReference.toLowerCase());
  if (targetOrder.pgReferenceId) refs.add(String(targetOrder.pgReferenceId).trim().toLowerCase());
  if (targetOrder.externalOrderId) refs.add(String(targetOrder.externalOrderId).trim().toLowerCase());
  if (refs.size === 0) return [];
  return allOrders
    .filter((other) => {
      if (other.id === targetOrder.id) return false;
      const otherRefs = [other.bankReference, other.pgReferenceId, other.externalOrderId]
        .map((v) => String(v || "").trim().toLowerCase())
        .filter(Boolean);
      return otherRefs.some((r) => refs.has(r));
    })
    .map((o) => o.orderCode);
}

function toAdminListRow(rawOrder, allOrders) {
  const o = normalizeOrder(rawOrder);
  const group = getOrderGroup(o);
  const duplicateRefs = findDuplicateRefOrders(o, allOrders);
  return {
    id: o.id,
    orderCode: o.orderCode,
    orderType: o.orderType || "license",
    targetLicenseId: o.targetLicenseId || "",
    targetLicenseKeyMasked: o.targetLicenseKeyMasked || "",
    source: o.source || "manual",
    externalOrderId: o.externalOrderId || "",
    bankReference: o.bankReference || "",
    pgReferenceId: o.pgReferenceId || "",
    customerName: o.userName || "Pelanggan",
    customerEmailMasked: maskEmail(o.userEmail),
    customerPhoneMasked: maskPhone(o.userPhone),
    paymentSender: o.paymentSender || "",
    planName: o.planName,
    includeAndroid: Boolean(o.includeAndroid),
    quantity: o.quantity,
    baseAmount: o.baseAmount,
    uniqueCode: o.uniqueCode,
    payableAmount: o.payableAmount,
    receivedAmount: o.receivedAmount,
    status: o.status,
    paymentStatus: o.paymentStatus,
    issuanceStatus: o.issuanceStatus,
    group,
    issuedCount: o.issuedCount,
    hasProof: Boolean(o.proofFile),
    duplicateRefCount: duplicateRefs.length,
    createdAt: o.createdAt,
    submittedAt: o.submittedAt || null,
    updatedAt: o.updatedAt,
    verifiedAt: o.verifiedAt || o.approvedAt || null,
  };
}

function toAdminOrderDetail(rawOrder, allOrders) {
  const o = normalizeOrder(rawOrder);
  const group = getOrderGroup(o);
  const duplicateRefs = findDuplicateRefOrders(o, allOrders);
  const devicesPerLicense = o.includeAndroid ? 2 : 1;
  const linkedLicenses =
    o.orderType === "android_upgrade" && o.targetLicenseId
      ? [licenseStore.findLicenseById(o.targetLicenseId)].filter(Boolean)
      : licenseStore.listLicensesByOrder(o.id);
  const issuedSummary =
    linkedLicenses.length > 0
      ? linkedLicenses.map((l, idx) => ({
          id: l.id,
          unitIndex: l.unitIndex || idx + 1,
          keyMasked: maskLicenseKey(l.key),
          active: Boolean(l.active),
          maxDevices: l.maxDevices,
          devicesUsed: Array.isArray(l.devices) ? l.devices.length : 0,
          createdAt: l.createdAt,
        }))
      : (o.issuedLicenseKeys || []).map((k, idx) => ({
          id: "",
          unitIndex: idx + 1,
          keyMasked: maskLicenseKey(k),
          active: true,
          maxDevices: devicesPerLicense,
          devicesUsed: 0,
          createdAt: o.approvedAt || o.updatedAt,
        }));

  const canVerifySubmitted = o.paymentStatus === "submitted" || o.paymentStatus === "needs_followup";
  const canManualReconcile = o.paymentStatus === "unpaid";
  const canRetryIssuance =
    o.paymentStatus === "verified" &&
    (o.issuanceStatus === "partial" || o.issuanceStatus === "failed") &&
    o.issuedCount < o.quantity;
  const canRequestFollowup =
    o.paymentStatus === "submitted" || o.paymentStatus === "unpaid" || o.paymentStatus === "needs_followup";
  const canReject = o.paymentStatus !== "verified" && o.status !== "paid" && o.paymentStatus !== "rejected";

  return {
    id: o.id,
    orderCode: o.orderCode,
    orderType: o.orderType || "license",
    targetLicenseId: o.targetLicenseId || "",
    targetLicenseKeyMasked: o.targetLicenseKeyMasked || "",
    agreementRef: o.agreementRef || `AGR-${o.orderCode}`,
    termsVersion: o.termsVersion || TERMS_VERSION,
    agreedAt: o.agreedAt || o.createdAt,
    source: o.source || "manual",
    externalOrderId: o.externalOrderId || "",
    pgReferenceId: o.pgReferenceId || "",
    bankReference: o.bankReference || "",
    customer: {
      userId: o.userId || "",
      name: o.userName || "Pelanggan",
      email: o.userEmail || "",
      emailMasked: maskEmail(o.userEmail),
      phone: o.userPhone || "",
      phoneMasked: maskPhone(o.userPhone),
    },
    product: {
      planName: o.planName,
      includeAndroid: Boolean(o.includeAndroid),
      quantity: o.quantity,
      devicesPerLicense,
      totalDeviceSlots: devicesPerLicense * o.quantity,
      unitPrice: Number(o.unitPrice || 0),
    },
    amounts: {
      baseAmount: o.baseAmount,
      uniqueCode: o.uniqueCode,
      payableAmount: o.payableAmount,
      receivedAmount: o.receivedAmount,
    },
    payment: {
      method: o.paymentBank || (o.source === "scalev" ? "Scalev Payment" : "Transfer Bank"),
      senderName: o.paymentSender || "",
      note: o.paymentNote || "",
      submittedAt: o.submittedAt || null,
      hasProof: Boolean(o.proofFile),
      proofUrl: o.proofFile ? `/api/orders/${encodeURIComponent(o.orderCode)}/proof-image` : "",
      destination: o.paymentDestination || null,
    },
    documents: {
      agreementPdfUrl: `/api/orders/${encodeURIComponent(o.orderCode)}/agreement.pdf?view=1`,
      agreementPdfDownloadUrl: `/api/orders/${encodeURIComponent(o.orderCode)}/agreement.pdf`,
    },
    status: o.status,
    paymentStatus: o.paymentStatus,
    issuanceStatus: o.issuanceStatus,
    group,
    issuedCount: o.issuedCount,
    remainingUnits: Math.max(0, o.quantity - o.issuedCount),
    issuedLicenses: issuedSummary,
    duplicateRefs,
    internalNote: o.internalNote || "",
    customerMessage: o.customerMessage || "",
    rejectReason: o.rejectReason || "",
    verifiedAt: o.verifiedAt || o.approvedAt || null,
    verifiedBy: o.verifiedBy || null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    expiresAt: o.expiresAt || null,
    activityLog: o.activityLog,
    allowedActions: {
      canVerifySubmitted,
      canManualReconcile,
      canRetryIssuance,
      canRequestFollowup,
      canReject,
    },
  };
}

function listAllOrders() {
  return loadStore().orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function listAdminOrders({ status = "all", q = "", product = "all", period = "all" } = {}) {
  const rawOrders = loadStore().orders;
  const rows = rawOrders.map((o) => toAdminListRow(o, rawOrders));

  const query = String(q || "").trim().toLowerCase();
  const now = Date.now();

  const matchesNonStatus = (r) => {
    if (product === "windows" && r.includeAndroid) return false;
    if (product === "bundle" && !r.includeAndroid) return false;
    if (period === "today") {
      const d = new Date(r.createdAt);
      const t = new Date();
      if (d.toDateString() !== t.toDateString()) return false;
    } else if (period === "7d") {
      if (now - new Date(r.createdAt).getTime() > 7 * 24 * 60 * 60 * 1000) return false;
    } else if (period === "30d") {
      if (now - new Date(r.createdAt).getTime() > 30 * 24 * 60 * 60 * 1000) return false;
    }
    if (query) {
      const hay = `${r.orderCode} ${r.customerName} ${r.paymentSender} ${r.externalOrderId} ${r.bankReference} ${r.pgReferenceId}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  };

  // Global counts for sidebar badge (unique orders awaiting admin payment review ONLY)
  const pendingReviewBadge = rows.filter((r) => r.group === "review").length;

  // Pool matching search/product/period so KPI cards reflect active scope
  const pool = rows.filter(matchesNonStatus);
  const summary = {
    review: pool.filter((r) => r.group === "review").length,
    wait: pool.filter((r) => r.group === "wait").length,
    issued: pool.filter((r) => r.group === "issued").length,
    follow: pool.filter((r) => r.group === "follow").length,
    rejected: pool.filter((r) => r.group === "rejected").length,
    total: pool.length,
    pendingReviewBadge,
  };

  let filtered = status === "all" ? pool : pool.filter((r) => r.group === status);

  // Priority queue: pending review / follow-up sorted oldest-waiting first; others newest first
  if (status === "review" || status === "follow") {
    filtered = [...filtered].sort(
      (a, b) => new Date(a.submittedAt || a.createdAt) - new Date(b.submittedAt || b.createdAt)
    );
  } else {
    filtered = [...filtered].sort((a, b) => {
      const prio = { review: 0, follow: 1, wait: 2, issued: 3, rejected: 4 };
      const pa = prio[a.group] ?? 5;
      const pb = prio[b.group] ?? 5;
      if (status === "all" && pa !== pb && (pa <= 1 || pb <= 1)) {
        return pa - pb;
      }
      if (pa <= 1 && pb <= 1) {
        return new Date(a.submittedAt || a.createdAt) - new Date(b.submittedAt || b.createdAt);
      }
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }

  return {
    orders: filtered,
    summary,
    syncedAt: new Date().toISOString(),
    timezone: "Asia/Jakarta",
  };
}

function getAdminOrderDetail(idOrCode) {
  const q = String(idOrCode || "").trim();
  if (!q) return null;
  const allOrders = loadStore().orders;
  const found = allOrders.find((o) => o.id === q || o.orderCode === q);
  if (!found) return null;
  return toAdminOrderDetail(found, allOrders);
}

function listOrdersByUser(userId) {
  if (!userId) return [];
  return loadStore()
    .orders.filter((o) => o.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function countDiscountCodeUsage(code, userId = "", userEmail = "") {
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode) {
    return { usedOrders: 0, usedLicenses: 0, userUsedOrders: 0, userUsedLicenses: 0 };
  }
  const cleanUid = String(userId || "").trim();
  const cleanEmail = String(userEmail || "").trim().toLowerCase();
  const now = Date.now();
  const PENDING_HOLD_MS = 2 * 60 * 60 * 1000; // 2 hours hold for unpaid pending orders
  const IGNORED_STATUSES = new Set(["rejected", "cancelled", "canceled", "expired", "failed"]);

  let usedOrders = 0;
  let usedLicenses = 0;
  let userUsedOrders = 0;
  let userUsedLicenses = 0;

  for (const o of loadStore().orders || []) {
    const oCode = String(o.discountCode || "").trim().toUpperCase();
    if (oCode !== cleanCode) continue;
    const st = String(o.status || "").toLowerCase();
    if (IGNORED_STATUSES.has(st)) continue;
    if (st === "pending_payment") {
      const createdMs = new Date(o.createdAt || 0).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > PENDING_HOLD_MS) {
        continue;
      }
    }
    const qty = Math.max(1, Math.floor(Number(o.quantity) || 1));
    usedOrders += 1;
    usedLicenses += qty;

    const sameUser =
      (cleanUid && o.userId && o.userId === cleanUid) ||
      (cleanEmail && o.userEmail && String(o.userEmail).trim().toLowerCase() === cleanEmail);
    if (sameUser) {
      userUsedOrders += 1;
      userUsedLicenses += qty;
    }
  }

  return { usedOrders, usedLicenses, userUsedOrders, userUsedLicenses };
}

function createOrder({
  userId,
  userName,
  userEmail,
  userPhone = "",
  quantity = 1,
  plan = "",
  includeAndroid = false,
  notes = "",
  buyerIp = "",
  buyerUserAgent = "",
  idempotencyKey = "",
  paymentDestination = null,
  referralCode = "",
}) {
  const idemKey = String(idempotencyKey || "").trim().slice(0, 80);
  if (idemKey) {
    const existing = findOrderByIdempotencyKey(idemKey, userId);
    if (existing) {
      return { ok: true, order: existing, deduplicated: true };
    }
  }

  const rawQty = Math.floor(Number(quantity) || 1);
  const qty = Math.max(1, Math.min(50, rawQty));
  const resolved = resolvePlan({ plan, includeAndroid });
  const withAndroid = resolved.includeAndroid;
  const unitPrice = resolved.unitPrice;
  const totalAmount = unitPrice * qty;
  const uniqueCode = makeUniqueCode();
  const payableAmount = totalAmount + uniqueCode;
  const orderCode = makeOrderCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  const destSnapshot =
    paymentDestination && typeof paymentDestination === "object"
      ? {
          bankName: String(paymentDestination.bankName || "").trim(),
          accountNumber: String(paymentDestination.accountNumber || "").trim(),
          accountHolder: String(paymentDestination.accountHolder || "").trim(),
          capturedAt: now.toISOString(),
        }
      : null;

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
    plan: resolved.plan,
    planName: resolved.planName,
    quantity: qty,
    includeAndroid: withAndroid,
    devicesPerLicense: resolved.devicesPerLicense,
    unitPrice,
    totalAmount,
    uniqueCode,
    payableAmount,
    receivedAmount: null,
    expiresAt,
    status: "pending_payment", // pending_payment | awaiting_verification | needs_followup | paid | rejected
    paymentStatus: "unpaid", // unpaid | submitted | needs_followup | verified | rejected
    issuanceStatus: "pending", // pending | partial | issued | failed
    paymentDestination: destSnapshot,
    paymentBank: "",
    paymentSender: "",
    paymentNote: String(notes || "").trim(),
    referralCode: String(referralCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24),
    bankReference: "",
    proofFile: "",
    internalNote: "",
    customerMessage: "",
    issuedLicenseKeys: [],
    activityLog: [
      {
        at: now.toISOString(),
        actorId: userId || "customer",
        actorName: String(userName || "Pelanggan").trim(),
        action: "order_created",
        fromStatus: "",
        toStatus: "unpaid",
        result: "ok",
        reason: `Pesanan dibuat (${qty} lisensi)`,
      },
    ],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const store = loadStore();
  store.orders.push(order);
  saveStore(store);
  return { ok: true, order };
}

/**
 * Create an Android Add-on Upgrade order (+Rp 50.000 Lifetime) bound to an existing
 * Windows-only active license owned by the user.
 * Prevents duplicate open upgrade orders for the same targetLicenseId.
 */
function createAndroidUpgradeOrder({
  userId,
  userName,
  userEmail,
  userPhone = "",
  licenseId,
  buyerIp = "",
  buyerUserAgent = "",
  paymentDestination = null,
  referralCode = "",
}) {
  const cleanLicId = String(licenseId || "").trim();
  if (!cleanLicId) return { ok: false, status: 400, message: "Lisensi target wajib dipilih." };

  const targetLic = licenseStore.findLicenseById(cleanLicId);
  if (!targetLic || targetLic.userId !== userId) {
    return { ok: false, status: 404, message: "Lisensi tidak ditemukan pada akun Anda." };
  }
  if (!targetLic.active) {
    return { ok: false, status: 400, message: "Lisensi ini sedang nonaktif dan tidak dapat di-upgrade." };
  }
  if (targetLic.includeAndroid === true) {
    return { ok: false, status: 409, message: "Lisensi ini sudah mendukung Smartphone Android." };
  }

  const store = loadStore();
  const existingOpen = store.orders.find((o) => {
    const n = normalizeOrder(o);
    return (
      n.orderType === "android_upgrade" &&
      n.targetLicenseId === targetLic.id &&
      ["unpaid", "submitted", "needs_followup"].includes(n.paymentStatus)
    );
  });
  if (existingOpen) {
    return { ok: true, existing: true, order: existingOpen };
  }

  const unitPrice = CATALOG.androidAddonPrice;
  const totalAmount = unitPrice;
  const uniqueCode = makeUniqueCode();
  const payableAmount = totalAmount + uniqueCode;
  const orderCode = makeOrderCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const maskedKey = maskLicenseKey(targetLic.key);

  const destSnapshot =
    paymentDestination && typeof paymentDestination === "object"
      ? {
          bankName: String(paymentDestination.bankName || "").trim(),
          accountNumber: String(paymentDestination.accountNumber || "").trim(),
          accountHolder: String(paymentDestination.accountHolder || "").trim(),
          capturedAt: now.toISOString(),
        }
      : null;

  const order = {
    id: uuidv4(),
    orderType: "android_upgrade",
    targetLicenseId: targetLic.id,
    targetLicenseKeyMasked: maskedKey,
    idempotencyKey: "",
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
    planName: `Upgrade Smartphone Android — Add-on Lifetime (${maskedKey})`,
    quantity: 1,
    includeAndroid: true,
    unitPrice,
    totalAmount,
    uniqueCode,
    payableAmount,
    receivedAmount: null,
    expiresAt,
    status: "pending_payment",
    paymentStatus: "unpaid",
    issuanceStatus: "pending",
    paymentDestination: destSnapshot,
    paymentBank: "",
    paymentSender: "",
    paymentNote: `Upgrade Android untuk lisensi ${maskedKey}`,
    referralCode: String(referralCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24),
    bankReference: "",
    proofFile: "",
    internalNote: "",
    customerMessage: "",
    issuedLicenseKeys: [],
    activityLog: [
      {
        at: now.toISOString(),
        actorId: userId || "customer",
        actorName: String(userName || "Pelanggan").trim(),
        action: "order_created",
        fromStatus: "",
        toStatus: "unpaid",
        result: "ok",
        reason: `Pesanan upgrade Smartphone Android dibuat untuk lisensi ${maskedKey}`,
      },
    ],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  store.orders.push(order);
  saveStore(store);
  return { ok: true, existing: false, order };
}

function createAcademyVipUpgradeOrder({
  userId,
  userName,
  userEmail,
  userPhone = "",
  buyerIp = "",
  buyerUserAgent = "",
  referralCode = "",
  paymentDestination = null,
}) {
  if (!userId) {
    return { ok: false, status: 401, message: "Silakan login terlebih dahulu." };
  }
  if (getUserAcademyTier(userId) === "vip") {
    return { ok: false, status: 409, message: "Akun Anda sudah memiliki akses VIP Premium NEXMUS Academy." };
  }

  const store = loadStore();
  const existingOpen = store.orders.find((o) => {
    const n = normalizeOrder(o);
    return (
      n.orderType === "academy_vip_upgrade" &&
      n.userId === userId &&
      ["unpaid", "submitted", "needs_followup"].includes(n.paymentStatus)
    );
  });
  if (existingOpen) {
    return { ok: true, existing: true, order: existingOpen };
  }

  const acCfg = loadAcademySettings();
  const unitPrice = acCfg.vipPrice;
  const totalAmount = unitPrice;
  const uniqueCode = makeUniqueCode();
  const payableAmount = totalAmount + uniqueCode;
  const orderCode = makeOrderCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  const destSnapshot =
    paymentDestination && typeof paymentDestination === "object"
      ? {
          bankName: String(paymentDestination.bankName || "").trim(),
          accountNumber: String(paymentDestination.accountNumber || "").trim(),
          accountHolder: String(paymentDestination.accountHolder || "").trim(),
          capturedAt: now.toISOString(),
        }
      : null;

  const order = {
    id: uuidv4(),
    orderType: "academy_vip_upgrade",
    targetAcademyTier: "vip",
    idempotencyKey: "",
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
    planName: acCfg.vipTitle,
    quantity: 1,
    includeAndroid: false,
    unitPrice,
    totalAmount,
    uniqueCode,
    payableAmount,
    receivedAmount: null,
    expiresAt,
    status: "pending_payment",
    paymentStatus: "unpaid",
    issuanceStatus: "pending",
    paymentDestination: destSnapshot,
    paymentBank: "",
    paymentSender: "",
    paymentNote: "Upgrade VIP Premium NEXMUS Academy (Lifetime)",
    referralCode: String(referralCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24),
    bankReference: "",
    proofFile: "",
    internalNote: "",
    customerMessage: "",
    issuedLicenseKeys: [],
    activityLog: [
      {
        at: now.toISOString(),
        actorId: userId || "customer",
        actorName: String(userName || "Pelanggan").trim(),
        action: "order_created",
        fromStatus: "",
        toStatus: "unpaid",
        result: "ok",
        reason: "Pesanan Upgrade VIP Premium NEXMUS Academy dibuat",
      },
    ],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  store.orders.push(order);
  saveStore(store);
  return { ok: true, existing: false, order };
}

function submitPaymentProof(codeOrId, userId, { bankName = "", senderName = "", paymentNote = "", proofFile = "" }) {
  const store = loadStore();
  const order = store.orders.find((o) => (o.orderCode === codeOrId || o.id === codeOrId) && o.userId === userId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  if (order.status === "paid" || order.paymentStatus === "verified") {
    return { ok: false, message: "Pesanan ini sudah lunas." };
  }

  const prevStatus = order.paymentStatus || order.status;
  if (bankName) order.paymentBank = String(bankName).trim().slice(0, 120);
  order.paymentSender = String(senderName || order.userName).trim().slice(0, 80);
  if (paymentNote) order.paymentNote = String(paymentNote).trim().slice(0, 300);
  if (proofFile) order.proofFile = path.basename(String(proofFile));
  order.status = "awaiting_verification";
  order.paymentStatus = "submitted";
  order.submittedAt = new Date().toISOString();
  order.updatedAt = order.submittedAt;
  appendActivity(order, {
    actor: { userId, name: order.userName },
    action: "proof_submitted",
    fromStatus: prevStatus,
    toStatus: "submitted",
    result: "ok",
    reason: proofFile ? "Bukti transfer diunggah pelanggan" : "Konfirmasi pembayaran dikirim pelanggan",
  });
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
  if (order.status === "paid" || order.paymentStatus === "verified") {
    return { ok: false, message: "Pesanan ini sudah lunas." };
  }

  const prevStatus = order.paymentStatus || order.status;
  order.paymentSender = String(senderName || order.userName).trim().slice(0, 80);
  order.paymentNote = String(paymentNote || "").trim().slice(0, 300);
  order.status = "awaiting_verification";
  order.paymentStatus = "submitted";
  order.submittedAt = new Date().toISOString();
  order.updatedAt = order.submittedAt;
  appendActivity(order, {
    actor: { userId, name: order.userName },
    action: "payment_confirmed_by_customer",
    fromStatus: prevStatus,
    toStatus: "submitted",
    result: "ok",
    reason: "Konfirmasi transfer dikirim pelanggan",
  });
  saveStore(store);
  return {
    ok: true,
    order,
    message: "Konfirmasi pembayaran terkirim. Menunggu verifikasi administrator.",
  };
}

function issueMissingLicensesForOrder(order, { simulateFailAfter = null } = {}) {
  // Special idempotent path for NEXMUS Academy VIP Premium Upgrade orders
  if (order.orderType === "academy_vip_upgrade") {
    const gr = grantUserAcademyVip(order.userId, {
      orderId: order.id,
      orderCode: order.orderCode,
      grantedBy: "payment",
    });
    if (!gr.ok) {
      order.issuanceStatus = "failed";
      return {
        allKeys: [],
        newlyIssued: 0,
        issuedCount: 0,
        quantity: 1,
        issuanceStatus: "failed",
        errorMsg: gr.message || "Gagal membuka akses VIP Premium Academy.",
      };
    }
    order.issuedLicenseKeys = ["ACADEMY-VIP-ACTIVE"];
    order.issuanceStatus = "issued";
    return {
      allKeys: ["ACADEMY-VIP-ACTIVE"],
      newlyIssued: gr.alreadyVip ? 0 : 1,
      issuedCount: 1,
      quantity: 1,
      issuanceStatus: "issued",
      errorMsg: "",
    };
  }

  // Special idempotent path for Android Add-on Upgrade orders: upgrade existing license key in place
  if (order.orderType === "android_upgrade" && order.targetLicenseId) {
    const up = licenseStore.upgradeLicenseToAndroid(order.targetLicenseId, {
      orderId: order.id,
      orderCode: order.orderCode,
    });
    if (!up.ok) {
      order.issuanceStatus = "failed";
      return {
        allKeys: Array.isArray(order.issuedLicenseKeys) ? order.issuedLicenseKeys : [],
        newlyIssued: 0,
        issuedCount: 0,
        quantity: 1,
        issuanceStatus: "failed",
        errorMsg: up.message || "Gagal meng-upgrade lisensi target.",
      };
    }
    order.issuedLicenseKeys = [up.license.key];
    order.issuanceStatus = "issued";
    return {
      allKeys: [up.license.key],
      newlyIssued: up.alreadyUpgraded ? 0 : 1,
      issuedCount: 1,
      quantity: 1,
      issuanceStatus: "issued",
      errorMsg: "",
    };
  }

  const qty = Math.max(1, Math.floor(Number(order.quantity) || 1));
  const devicesPerLicense = order.devicesPerLicense || (order.plan === "android" ? 1 : order.includeAndroid ? 2 : 1);
  const existingLicenses = licenseStore.listLicensesByOrder(order.id);
  const existingKeys = new Set(Array.isArray(order.issuedLicenseKeys) ? order.issuedLicenseKeys : []);
  for (const lic of existingLicenses) {
    existingKeys.add(lic.key);
  }

  let newlyIssued = 0;
  let errorMsg = "";

  for (let i = 1; i <= qty; i++) {
    if (simulateFailAfter !== null && i > Number(simulateFailAfter)) {
      errorMsg = "Simulasi kegagalan parsial saat menerbitkan unit lisensi.";
      break;
    }
    try {
      const lic = licenseStore.createLicense({
        ownerName: order.userName,
        userId: order.userId,
        maxDevices: devicesPerLicense,
        includeAndroid: order.includeAndroid,
        planName: order.planName,
        expiresAt: null, // LIFETIME
        notes: `Order ${order.orderCode} (#${i}/${qty})`,
        orderId: order.id,
        unitIndex: i,
      });
      if (!lic._existing) newlyIssued += 1;
      existingKeys.add(lic.key);
    } catch (err) {
      errorMsg = err?.message || "Gagal menerbitkan sebagian lisensi.";
      break;
    }
  }

  const allKeys = Array.from(existingKeys);
  order.issuedLicenseKeys = allKeys;
  if (allKeys.length >= qty) {
    order.issuanceStatus = "issued";
  } else if (allKeys.length > 0) {
    order.issuanceStatus = "partial";
  } else {
    order.issuanceStatus = "failed";
  }

  return {
    allKeys,
    newlyIssued,
    issuedCount: allKeys.length,
    quantity: qty,
    issuanceStatus: order.issuanceStatus,
    errorMsg,
  };
}

function verifyAndIssueOrder(
  orderId,
  {
    actor = null,
    receivedAmount = null,
    bankReference = "",
    manualReconcile = false,
    internalNote = "",
    simulateFailAfter = null,
  } = {}
) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId || o.orderCode === orderId);
  if (!order) return { ok: false, status: 404, message: "Pesanan tidak ditemukan." };

  if (inFlightOrderIds.has(order.id)) {
    return {
      ok: false,
      status: 409,
      code: "LOCKED",
      message: "Pesanan sedang diproses oleh permintaan lain. Muat ulang sebentar lagi.",
    };
  }

  const norm = normalizeOrder(order);
  if (norm.paymentStatus === "verified" && norm.issuanceStatus === "issued") {
    return {
      ok: true,
      alreadyIssued: true,
      order: toAdminOrderDetail(order, store.orders),
      message: `Pesanan ${order.orderCode} sudah terverifikasi dan seluruh ${norm.quantity} lisensi telah terbit.`,
    };
  }
  if (norm.paymentStatus === "verified" && (norm.issuanceStatus === "partial" || norm.issuanceStatus === "failed")) {
    return {
      ok: false,
      status: 409,
      code: "USE_RETRY_ISSUANCE",
      message: "Pembayaran pesanan ini sudah terverifikasi. Gunakan tombol 'Terbitkan sisa lisensi' untuk menyelesaikan penerbitan.",
    };
  }
  if (norm.paymentStatus === "rejected") {
    return {
      ok: false,
      status: 400,
      code: "INVALID_STATE",
      message: "Pesanan yang sudah ditolak tidak dapat langsung diverifikasi.",
    };
  }

  const cleanRef = String(bankReference || order.bankReference || "").trim().slice(0, 120);
  if (norm.paymentStatus === "unpaid") {
    if (!manualReconcile || (!cleanRef && !order.proofFile)) {
      return {
        ok: false,
        status: 400,
        code: "PROOF_OR_REF_REQUIRED",
        message: "Pesanan belum memiliki bukti pembayaran. Gunakan rekonsiliasi manual dengan menyertakan referensi mutasi bank yang cocok.",
      };
    }
  }

  const expectedAmount = norm.payableAmount;
  const parsedReceived =
    receivedAmount !== null && receivedAmount !== undefined && receivedAmount !== ""
      ? Math.round(Number(receivedAmount))
      : expectedAmount;

  if (!Number.isFinite(parsedReceived) || parsedReceived <= 0) {
    return { ok: false, status: 400, message: "Nominal dana masuk tidak valid." };
  }
  if (parsedReceived !== expectedAmount) {
    return {
      ok: false,
      status: 400,
      code: "AMOUNT_MISMATCH",
      message: `Nominal dana masuk (Rp ${parsedReceived.toLocaleString("id-ID")}) tidak cocok dengan tagihan akhir (Rp ${expectedAmount.toLocaleString("id-ID")}). Gunakan alur Perlu tindak lanjut.`,
    };
  }

  inFlightOrderIds.add(order.id);
  try {
    const prevStatus = norm.paymentStatus;
    const nowIso = new Date().toISOString();

    // Persist payment verification FIRST so payment state is never lost if issuance partially fails
    order.paymentStatus = "verified";
    order.status = "paid";
    order.receivedAmount = parsedReceived;
    if (cleanRef) order.bankReference = cleanRef;
    if (internalNote) order.internalNote = String(internalNote).trim().slice(0, 400);
    order.verifiedAt = nowIso;
    order.approvedAt = nowIso;
    order.verifiedBy = actor?.name || actor?.username || "Administrator";
    order.updatedAt = nowIso;

    appendActivity(order, {
      actor,
      action: manualReconcile ? "payment_reconciled_manual" : "payment_verified",
      fromStatus: prevStatus,
      toStatus: "verified",
      result: "ok",
      reason: cleanRef ? `Ref mutasi: ${cleanRef}` : "Nominal cocok dengan tagihan akhir",
    });
    saveStore(store);

    const issueRes = issueMissingLicensesForOrder(order, { simulateFailAfter });
    order.updatedAt = new Date().toISOString();
    appendActivity(order, {
      actor,
      action: "licenses_issued",
      fromStatus: "pending",
      toStatus: issueRes.issuanceStatus,
      result: issueRes.issuanceStatus === "issued" ? "ok" : "partial_or_failed",
      reason:
        issueRes.issuanceStatus === "issued"
          ? `${issueRes.issuedCount} dari ${issueRes.quantity} lisensi berhasil diterbitkan`
          : `Terbit ${issueRes.issuedCount}/${issueRes.quantity} lisensi (${issueRes.errorMsg || "perlu lanjutan"})`,
    });
    saveStore(store);

    const detail = toAdminOrderDetail(order, store.orders);
    return {
      ok: true,
      order: detail,
      issuedCount: issueRes.issuedCount,
      issuanceStatus: issueRes.issuanceStatus,
      message:
        issueRes.issuanceStatus === "issued"
          ? `Pembayaran ${order.orderCode} terverifikasi dan ${issueRes.issuedCount} lisensi berhasil diterbitkan.`
          : `Pembayaran terverifikasi, namun baru ${issueRes.issuedCount} dari ${issueRes.quantity} lisensi yang terbit. Gunakan 'Periksa sisa lisensi' untuk melanjutkan.`,
    };
  } finally {
    inFlightOrderIds.delete(order.id);
  }
}

function retryLicenseIssuance(orderId, { actor = null } = {}) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId || o.orderCode === orderId);
  if (!order) return { ok: false, status: 404, message: "Pesanan tidak ditemukan." };

  const norm = normalizeOrder(order);
  if (norm.paymentStatus !== "verified") {
    return {
      ok: false,
      status: 400,
      message: "Penerbitan lanjutan hanya dapat dijalankan untuk pesanan yang pembayarannya sudah terverifikasi.",
    };
  }
  if (norm.issuanceStatus === "issued" && norm.issuedCount >= norm.quantity) {
    return {
      ok: true,
      alreadyIssued: true,
      order: toAdminOrderDetail(order, store.orders),
      message: `Seluruh ${norm.quantity} lisensi untuk ${order.orderCode} sudah terbit.`,
    };
  }
  if (inFlightOrderIds.has(order.id)) {
    return {
      ok: false,
      status: 409,
      code: "LOCKED",
      message: "Penerbitan lisensi sedang berlangsung di sesi lain.",
    };
  }

  inFlightOrderIds.add(order.id);
  try {
    const prevIssuance = norm.issuanceStatus;
    const issueRes = issueMissingLicensesForOrder(order);
    order.updatedAt = new Date().toISOString();
    appendActivity(order, {
      actor,
      action: "licenses_retry_issued",
      fromStatus: prevIssuance,
      toStatus: issueRes.issuanceStatus,
      result: issueRes.issuanceStatus === "issued" ? "ok" : "partial_or_failed",
      reason: `Menerbitkan ${issueRes.newlyIssued} lisensi tambahan (total ${issueRes.issuedCount}/${issueRes.quantity})`,
    });
    saveStore(store);

    return {
      ok: true,
      order: toAdminOrderDetail(order, store.orders),
      newlyIssued: issueRes.newlyIssued,
      issuedCount: issueRes.issuedCount,
      issuanceStatus: issueRes.issuanceStatus,
      message:
        issueRes.issuanceStatus === "issued"
          ? `${issueRes.newlyIssued} sisa lisensi berhasil diterbitkan (total ${issueRes.issuedCount}/${issueRes.quantity}).`
          : `Baru ${issueRes.issuedCount}/${issueRes.quantity} lisensi terbit. Coba lagi atau periksa log server.`,
    };
  } finally {
    inFlightOrderIds.delete(order.id);
  }
}

function markNeedsFollowup(
  orderId,
  { actor = null, reason = "", internalNote = "", customerMessage = "", receivedAmount = null, bankReference = "" } = {}
) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId || o.orderCode === orderId);
  if (!order) return { ok: false, status: 404, message: "Pesanan tidak ditemukan." };

  const norm = normalizeOrder(order);
  if (norm.paymentStatus === "verified") {
    return {
      ok: false,
      status: 400,
      message: "Pembayaran pesanan ini sudah terverifikasi.",
    };
  }
  if (norm.paymentStatus === "rejected") {
    return { ok: false, status: 400, message: "Pesanan yang sudah ditolak tidak dapat dipindahkan ke tindak lanjut." };
  }

  const cleanCustomerMsg = String(customerMessage || reason || "").trim().slice(0, 260);
  const cleanInternal = String(internalNote || "").trim().slice(0, 400);
  if (!cleanCustomerMsg && !cleanInternal) {
    return { ok: false, status: 400, message: "Tuliskan alasan atau pesan tindak lanjut terlebih dahulu." };
  }

  const prevStatus = norm.paymentStatus;
  order.paymentStatus = "needs_followup";
  order.status = "needs_followup";
  order.customerMessage = cleanCustomerMsg;
  if (cleanInternal) order.internalNote = cleanInternal;
  if (receivedAmount !== null && receivedAmount !== undefined && receivedAmount !== "") {
    const num = Math.round(Number(receivedAmount));
    if (Number.isFinite(num) && num >= 0) order.receivedAmount = num;
  }
  if (bankReference) order.bankReference = String(bankReference).trim().slice(0, 120);
  order.updatedAt = new Date().toISOString();

  appendActivity(order, {
    actor,
    action: "marked_needs_followup",
    fromStatus: prevStatus,
    toStatus: "needs_followup",
    result: "ok",
    reason: cleanCustomerMsg || cleanInternal,
  });
  saveStore(store);

  return {
    ok: true,
    order: toAdminOrderDetail(order, store.orders),
    message: `Pesanan ${order.orderCode} ditandai perlu tindak lanjut.`,
  };
}

function approveOrder(orderId, actor = null) {
  return verifyAndIssueOrder(orderId, { actor, manualReconcile: false });
}

function rejectOrder(orderId, reasonOrOpts = "") {
  const opts =
    typeof reasonOrOpts === "string"
      ? { reason: reasonOrOpts }
      : reasonOrOpts && typeof reasonOrOpts === "object"
        ? reasonOrOpts
        : {};

  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId || o.orderCode === orderId);
  if (!order) return { ok: false, status: 404, message: "Pesanan tidak ditemukan." };

  const norm = normalizeOrder(order);
  if (norm.paymentStatus === "verified" || order.status === "paid") {
    return {
      ok: false,
      status: 409,
      code: "CANNOT_REJECT_VERIFIED",
      message: "Pesanan yang pembayarannya sudah terverifikasi tidak boleh ditolak. Jika lisensi belum lengkap, gunakan alur penerbitan lanjutan.",
    };
  }
  if (norm.paymentStatus === "rejected") {
    return { ok: false, status: 400, message: "Pesanan sudah ditolak sebelumnya." };
  }

  const cleanReason = String(opts.customerMessage || opts.reason || "").trim().slice(0, 260);
  if (cleanReason.length < 4) {
    return { ok: false, status: 400, message: "Alasan penolakan wajib diisi (minimal 4 karakter)." };
  }

  const prevStatus = norm.paymentStatus;
  order.status = "rejected";
  order.paymentStatus = "rejected";
  order.rejectReason = cleanReason;
  order.customerMessage = cleanReason;
  if (opts.internalNote) order.internalNote = String(opts.internalNote).trim().slice(0, 400);
  order.updatedAt = new Date().toISOString();

  appendActivity(order, {
    actor: opts.actor || null,
    action: "order_rejected",
    fromStatus: prevStatus,
    toStatus: "rejected",
    result: "ok",
    reason: cleanReason,
  });
  saveStore(store);

  return {
    ok: true,
    order: toAdminOrderDetail(order, store.orders),
    message: `Pesanan ${order.orderCode} ditolak.`,
  };
}

function upsertScalevOrder({
  externalOrderId,
  userId = "",
  userName = "Pelanggan",
  userEmail = "",
  userPhone = "",
  quantity = 1,
  plan = "",
  includeAndroid = false,
  orderType = "new_license",
  targetLicenseId = "",
  targetLicenseKeyMasked = "",
  paylinkUrl = "",
  discountCode = "",
  discountAmount = 0,
  referralCode = "",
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
  const isUpgrade = orderType === "android_upgrade";
  const qty = isUpgrade ? 1 : Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1)));
  const resolved = resolvePlan({ plan, includeAndroid });
  const withAndroid = isUpgrade ? true : resolved.includeAndroid;
  const unitPrice = isUpgrade ? CATALOG.androidAddonPrice : resolved.unitPrice;
  const computedTotal = totalAmount > 0 ? Math.round(Number(totalAmount)) : unitPrice * qty;
  const planName = isUpgrade
    ? `Upgrade Smartphone Android — Add-on Lifetime${targetLicenseKeyMasked ? ` (${targetLicenseKeyMasked})` : ""}`
    : resolved.planName;

  if (order) {
    if (userId && !order.userId) order.userId = userId;
    if (userEmail && !order.userEmail) order.userEmail = userEmail;
    if (userName && (!order.userName || order.userName === "Pelanggan")) order.userName = userName;
    if (userPhone && !order.userPhone) order.userPhone = userPhone;
    if (paymentMethod) order.paymentBank = paymentMethod;
    if (pgReferenceId) order.pgReferenceId = pgReferenceId;
    if (paylinkUrl && !order.paylinkUrl) order.paylinkUrl = paylinkUrl;
    if (isUpgrade && !order.orderType) order.orderType = "android_upgrade";
    if (targetLicenseId && !order.targetLicenseId) order.targetLicenseId = targetLicenseId;
    if (targetLicenseKeyMasked && !order.targetLicenseKeyMasked) order.targetLicenseKeyMasked = targetLicenseKeyMasked;
    const cleanRef = String(referralCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
    if (cleanRef && !order.referralCode) order.referralCode = cleanRef;
    order.updatedAt = nowIso;
    saveStore(store);
    return { ok: true, order, created: false };
  }

  const orderCode = makeOrderCode();
  order = {
    id: uuidv4(),
    source: "scalev",
    orderType: isUpgrade ? "android_upgrade" : "new_license",
    targetLicenseId: isUpgrade ? String(targetLicenseId || "") : "",
    targetLicenseKeyMasked: isUpgrade ? String(targetLicenseKeyMasked || "") : "",
    paylinkUrl: String(paylinkUrl || ""),
    discountCode: String(discountCode || "").trim().toUpperCase(),
    discountAmount: Math.max(0, Math.round(Number(discountAmount) || 0)),
    referralCode: String(referralCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24),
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
    paymentNote: isUpgrade
      ? `Scalev Upgrade Android ${extId}`
      : `Scalev Order ${extId}`,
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

  const issueRes = issueMissingLicensesForOrder(order);
  const nowIso = new Date().toISOString();
  order.status = "paid";
  order.paymentStatus = "verified";
  order.receivedAmount = order.payableAmount;
  order.verifiedAt = nowIso;
  order.approvedAt = nowIso;
  order.verifiedBy = "Scalev Webhook";
  order.updatedAt = nowIso;
  appendActivity(order, {
    actor: { userId: "scalev_webhook", name: "Scalev Webhook" },
    action: "scalev_fulfilled",
    fromStatus: "unpaid",
    toStatus: issueRes.issuanceStatus,
    result: issueRes.issuanceStatus === "issued" ? "ok" : "partial_or_failed",
    reason: `Webhook Scalev ${order.externalOrderId} (${issueRes.issuedCount}/${issueRes.quantity} lisensi)`,
  });
  saveStore(store);

  return { ok: true, alreadyFulfilled: false, order, issuedKeys: issueRes.allKeys };
}

function attachScalevPaylinkToOrder(orderId, { externalOrderId, paylinkUrl, variantUniqueId, totalAmount }) {
  const store = loadStore();
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, message: "Pesanan tidak ditemukan." };
  order.source = "scalev";
  order.externalOrderId = String(externalOrderId || "").trim();
  order.paylinkUrl = String(paylinkUrl || "").trim();
  order.variantUniqueId = String(variantUniqueId || "").trim();
  order.uniqueCode = 0;
  if (totalAmount > 0) {
    order.totalAmount = Math.round(Number(totalAmount));
    order.payableAmount = Math.round(Number(totalAmount));
  } else {
    order.payableAmount = order.totalAmount;
  }
  order.paymentBank = "payment_link";
  order.updatedAt = new Date().toISOString();
  saveStore(store);
  return { ok: true, order };
}

module.exports = {
  PROOFS_DIR,
  resolvePlan,
  getCatalog,
  loadAcademySettings,
  updateAcademySettings,
  getUserAcademyTier,
  getUserAcademyModuleIds,
  hasUserAcademyModule,
  grantUserAcademyModule,
  grantUserAcademyVip,
  loadBonuses,
  createBonusModule,
  deleteBonusModule,
  updateBonusModule,
  getUserLmsProgress,
  toggleUserLmsProgress,
  getUserAcademyState,
  saveUserPlaybackPosition,
  addUserAcademyNote,
  deleteUserAcademyNote,
  findOrderByCode,
  findOrderByIdempotencyKey,
  findOrderByExternalId,
  listAllOrders,
  listAdminOrders,
  getAdminOrderDetail,
  listOrdersByUser,
  countDiscountCodeUsage,
  createOrder,
  createAndroidUpgradeOrder,
  createAcademyVipUpgradeOrder,
  confirmPayment,
  submitPaymentProof,
  approveOrder,
  verifyAndIssueOrder,
  retryLicenseIssuance,
  markNeedsFollowup,
  rejectOrder,
  maskEmail,
  maskPhone,
  maskLicenseKey,
  upsertScalevOrder,
  fulfillScalevOrder,
  attachScalevPaylinkToOrder,
};
