const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { spawn } = require("child_process");
const { app, session } = require("electron");
const accounts = require("./accounts-store");

const JUNK_UNDER_PROFILE = [
  "Cache",
  "Code Cache",
  "GPUCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "ShaderCache",
  "GrShaderCache",
  "GraphiteDawnCache",
  "blob_storage",
  "Service Worker/CacheStorage",
  "Service Worker/ScriptCache",
  "Crashpad",
  "Default/Cache",
  "Default/Code Cache",
  "Default/GPUCache",
];

function yieldMain() {
  return new Promise((r) => setImmediate(r));
}

function rimrafDetached(folder) {
  if (!folder || !fs.existsSync(folder)) return;
  if (process.platform === "win32") {
    const quoted = `"${folder.replace(/"/g, "")}"`;
    const child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `rd /s /q ${quoted}`], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    return;
  }
  void fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
}

function partitionFolder(partitionKey) {
  const name = String(partitionKey || "").replace(/^persist:/, "");
  if (!name) return null;
  return path.join(app.getPath("userData"), "Partitions", name);
}

function scheduleRemovePartitionData(partitionKey, delayMs = 8000) {
  const folder = partitionFolder(partitionKey);
  if (!folder) return;
  setTimeout(() => rimrafDetached(folder), delayMs);
}

async function clearSessionCaches() {
  const keys = new Set([null]);
  for (const acc of accounts.listAccounts()) {
    if (acc.partition) keys.add(acc.partition);
  }
  for (const key of keys) {
    const ses = key ? session.fromPartition(key) : session.defaultSession;
    try {
      await ses.clearCache();
    } catch {
      /* ignore */
    }
    await yieldMain();
  }
}

async function runBackgroundPrune() {
  await clearSessionCaches();
  for (const acc of accounts.listAccounts()) {
    const root = partitionFolder(acc.partition);
    if (!root || !fs.existsSync(root)) continue;
    for (const rel of JUNK_UNDER_PROFILE) {
      rimrafDetached(path.join(root, rel));
    }
    await yieldMain();
  }
  return { ok: true };
}

async function cleanupOnQuit() {
  await clearSessionCaches();
  return { ok: true };
}

module.exports = {
  scheduleRemovePartitionData,
  runBackgroundPrune,
  cleanupOnQuit,
};
