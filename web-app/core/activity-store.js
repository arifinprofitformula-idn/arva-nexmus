const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const ACTIVITY_FILE = path.join(APP_DIR, "activity.json");
const MAX_ENTRIES = 100;

let cache = null;

function readDisk() {
  ensureAppDir();
  if (!fs.existsSync(ACTIVITY_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(ACTIVITY_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persist(list) {
  ensureAppDir();
  try {
    fs.writeFileSync(ACTIVITY_FILE, JSON.stringify(list, null, 2), "utf8");
  } catch {
    /* ignore disk write failure */
  }
}

function getAll() {
  if (!cache) cache = readDisk();
  return [...cache];
}

/**
 * Record an actual system/user action (never include secrets or passwords).
 * @param {"account"|"connection"|"backup"|"system"} category
 * @param {string} title
 * @param {string} detail
 * @param {"info"|"success"|"warning"|"error"} level
 */
function record(category, title, detail = "", level = "info") {
  if (!cache) cache = readDisk();
  const entry = {
    id: uuidv4(),
    timestamp: new Date().toISOString(),
    category,
    title,
    detail,
    level,
  };
  cache.unshift(entry);
  if (cache.length > MAX_ENTRIES) {
    cache = cache.slice(0, MAX_ENTRIES);
  }
  persist(cache);
  return entry;
}

module.exports = {
  getAll,
  record,
};
