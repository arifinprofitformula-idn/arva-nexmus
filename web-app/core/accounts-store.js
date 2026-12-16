const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const ACCOUNTS_FILE = path.join(APP_DIR, "accounts.json");

/** Cache RAM — hapus/buat akun tidak baca-tulis disk berkali-kali di main thread. */
let memAccounts = null;
let persistQueued = false;

function readDisk() {
  const dir = ensureAppDir();
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function saveAccountsToDisk(list) {
  ensureAppDir();
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(list, null, 2), "utf8");
}

function getMem() {
  if (!memAccounts) memAccounts = readDisk();
  return memAccounts;
}

function queuePersist() {
  if (persistQueued) return;
  persistQueued = true;
  setImmediate(() => {
    persistQueued = false;
    if (!memAccounts) return;
    try {
      saveAccountsToDisk(memAccounts);
    } catch {
      /* ignore */
    }
  });
}

function loadAccounts() {
  return [...getMem()];
}

function normalizeAccount(acc) {
  if (!acc?.id) return acc;
  const partition =
    acc.partition && String(acc.partition).startsWith("persist:muse-")
      ? acc.partition
      : `persist:muse-${acc.id}`;
  return partition === acc.partition ? acc : { ...acc, partition };
}

function listAccounts() {
  const raw = getMem();
  let changed = false;
  for (let i = 0; i < raw.length; i++) {
    const next = normalizeAccount(raw[i]);
    if (next !== raw[i]) {
      raw[i] = next;
      changed = true;
    }
  }
  if (changed) queuePersist();
  return [...raw].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function createAccount(label) {
  const mem = getMem();
  const id = uuidv4();
  const account = {
    id,
    label: label || `Akun ${mem.length + 1}`,
    email: "",
    status: "draft",
    partition: `persist:muse-${id}`,
    notes: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  mem.push(account);
  queuePersist();
  return account;
}

function updateAccount(id, patch) {
  const mem = getMem();
  const idx = mem.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  mem[idx] = {
    ...mem[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  queuePersist();
  return mem[idx];
}

/** @returns {object|null} akun yang dihapus */
function deleteAccount(id) {
  const mem = getMem();
  const idx = mem.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = mem.splice(idx, 1);
  queuePersist();
  return removed;
}

function findAccount(id) {
  return getMem().find((a) => a.id === id) || null;
}

module.exports = {
  loadAccounts,
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  findAccount,
};