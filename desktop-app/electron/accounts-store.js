const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const uuidv4 = () => crypto.randomUUID();
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const ACCOUNTS_FILE = path.join(APP_DIR, "accounts.json");
const BACKUPS_DIR = path.join(APP_DIR, "backups");
const MAX_BACKUPS = 5;
let memAccounts = null;
let getLimit = () => Infinity;
let lastBackupAt = 0;
let lastBackupCount = -1;

function readDisk() {
  ensureAppDir();
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function writeBackupSnapshot(jsonStr, count, { force = false } = {}) {
  try {
    const now = Date.now();
    if (!force && count === lastBackupCount && now - lastBackupAt < 30000) return;
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `accounts-${stamp}.json`;
    fs.writeFileSync(path.join(BACKUPS_DIR, fileName), jsonStr, "utf8");
    lastBackupAt = now;
    lastBackupCount = count;

    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => /^accounts-[0-9T-]+\.json$/.test(f))
      .sort()
      .reverse();
    for (const stale of files.slice(MAX_BACKUPS)) {
      try { fs.unlinkSync(path.join(BACKUPS_DIR, stale)); } catch {}
    }
  } catch {
    /* backup gagal tidak boleh mengganggu penyimpanan utama */
  }
}

function saveDisk(list) {
  ensureAppDir();
  const payload = JSON.stringify(list, null, 2);
  const tmpFile = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, payload, "utf8");
  fs.renameSync(tmpFile, ACCOUNTS_FILE);
  writeBackupSnapshot(payload, Array.isArray(list) ? list.length : 0);
}

function listBackups() {
  ensureAppDir();
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  try {
    return fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => /^accounts-[0-9T-]+\.json$/.test(f))
      .sort()
      .reverse()
      .map((fileName) => {
        const full = path.join(BACKUPS_DIR, fileName);
        let count = 0;
        let mtime = "";
        try {
          const st = fs.statSync(full);
          mtime = st.mtime.toISOString();
          const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
          count = Array.isArray(parsed) ? parsed.length : 0;
        } catch {}
        return { fileName, count, mtime };
      });
  } catch {
    return [];
  }
}

function restoreBackup(fileName) {
  const clean = String(fileName || "").trim();
  if (!/^accounts-[0-9T-]+\.json$/.test(clean)) {
    return { ok: false, message: "Nama berkas backup tidak valid." };
  }
  const src = path.join(BACKUPS_DIR, clean);
  if (!fs.existsSync(src)) {
    return { ok: false, message: "Berkas backup tidak ditemukan." };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(src, "utf8"));
    if (!Array.isArray(parsed)) {
      return { ok: false, message: "Isi berkas backup tidak valid." };
    }
    if (parsed.length > getLimit()) {
      return { ok: false, message: `Backup berisi ${parsed.length} akun, sedangkan ${limitMessage()}` };
    }
    if (fs.existsSync(ACCOUNTS_FILE)) {
      writeBackupSnapshot(fs.readFileSync(ACCOUNTS_FILE, "utf8"), getMem().length, { force: true });
    }
    memAccounts = parsed;
    const payload = JSON.stringify(parsed, null, 2);
    const tmpFile = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, payload, "utf8");
    fs.renameSync(tmpFile, ACCOUNTS_FILE);
    return { ok: true, count: parsed.length, message: `Backup ${clean} dipulihkan (${parsed.length} akun).` };
  } catch (e) {
    return { ok: false, message: `Gagal memulihkan backup: ${e.message}` };
  }
}

function getMem() {
  if (!memAccounts) memAccounts = readDisk();
  return memAccounts;
}

function listAccounts() {
  const raw = getMem();
  return [...raw]
    .map((a) => ({
      ...a,
      partition: a.partition?.startsWith("persist:muse-") ? a.partition : `persist:muse-${a.id}`,
    }))
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

function setLimitProvider(fn) {
  getLimit = fn;
}

function limitMessage() {
  return `paket gratis hanya untuk ${getLimit()} akun Muse. Upgrade ke paket berbayar untuk menambah akun.`;
}

function isLimitReached() {
  return getMem().length >= getLimit();
}

/** Akun yang boleh dijalankan; saat melebihi batas, hanya akun tertua yang tetap terbuka. */
function listUsableAccounts() {
  const all = listAccounts();
  const limit = getLimit();
  return all.length > limit ? all.slice(all.length - limit) : all;
}

function isLocked(id) {
  return getMem().some((a) => a.id === id) && !listUsableAccounts().some((a) => a.id === id);
}

function createAccount(label) {
  const mem = getMem();
  const id = uuidv4();
  const acc = {
    id,
    label: String(label || "").trim() || `Akun ${mem.length + 1}`,
    email: "",
    status: "draft",
    partition: `persist:muse-${id}`,
    notes: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  mem.push(acc);
  saveDisk(mem);
  return acc;
}

function updateAccount(id, patch) {
  const mem = getMem();
  const idx = mem.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  mem[idx] = { ...mem[idx], ...patch, updatedAt: new Date().toISOString() };
  if (patch?.status === "ready") mem[idx].needsRelogin = false;
  // Email yang diganti manual lewat Edit akun menutup proses ganti email yang tertunda.
  if (mem[idx].pendingEmail && String(mem[idx].email || "").trim().toLowerCase() === mem[idx].pendingEmail) {
    mem[idx].pendingEmail = "";
  }
  saveDisk(mem);
  return mem[idx];
}

function deleteAccount(id) {
  const mem = getMem();
  const idx = mem.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = mem.splice(idx, 1);
  saveDisk(mem);
  return removed;
}

/** Tambah akun dari berkas pindah perangkat; id yang sudah ada dilewati. */
function importAccounts(list) {
  const mem = getMem();
  const known = new Set(mem.map((a) => a.id));
  const addedIds = [];
  let skipped = 0;
  for (const item of Array.isArray(list) ? list : []) {
    // id dipakai sebagai nama folder profil, jadi karakternya dibatasi.
    const id = String(item?.id || "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(id) || known.has(id) || isLimitReached()) {
      skipped += 1;
      continue;
    }
    known.add(id);
    mem.push({ ...item, id, partition: `persist:muse-${id}` });
    addedIds.push(id);
  }
  if (addedIds.length) saveDisk(mem);
  return { addedIds, skipped };
}

module.exports = { setLimitProvider, limitMessage, isLimitReached, isLocked, listUsableAccounts, importAccounts, listAccounts, createAccount, updateAccount, deleteAccount, listBackups, restoreBackup };
