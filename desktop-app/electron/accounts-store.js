const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const uuidv4 = () => crypto.randomUUID();
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const ACCOUNTS_FILE = path.join(APP_DIR, "accounts.json");
let memAccounts = null;

function readDisk() {
  ensureAppDir();
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function saveDisk(list) {
  ensureAppDir();
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(list, null, 2), "utf8");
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

module.exports = { listAccounts, createAccount, updateAccount, deleteAccount };
