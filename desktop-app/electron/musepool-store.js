/**
 * Arva Nexmus Desktop — MusePool Local Store
 * Manages:
 * - Muse Groups & Account Pool enrollment
 * - Soul Skills (reusable prompt & style presets)
 * - Render Job Queue history
 * - Media Vault index (local videos produced by pool accounts or stitched long videos)
 * - MusePool Settings (local Vault directory, worker concurrency, pacing, FFmpeg path)
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function getAppDir() {
  return (
    process.env.ARVA_NEXMUS_APP_DIR ||
    process.env.TERNAK_MUSE_APP_DIR ||
    path.join(__dirname, "..", "Arva-Nexmus-data")
  );
}

function getStoreFile() {
  return path.join(getAppDir(), "musepool.json");
}

function getDefaultVaultDir() {
  return path.join(getAppDir(), "MediaVault");
}

function defaultSettings() {
  return {
    vaultDir: getDefaultVaultDir(),
    maxConcurrentWorkers: 2,
    pacingDelaySec: 8,
    showWorkerWindow: false,
    silentWorkerDefaultMigrated: true,
    autoCaptureDownloads: true,
    ffmpegPath: "ffmpeg",
  };
}

function defaultSkills() {
  const now = new Date().toISOString();
  return [
    {
      id: "skill_cinematic_showcase",
      name: "Cinematic Product Showcase",
      category: "Produk & Iklan",
      description: "Visual sinematik 4K dengan pencahayaan studio lembut dan gerakan kamera halus.",
      prefix: "Cinematic commercial video, soft studio lighting, smooth slow-motion camera glide, ultra sharp focus:",
      suffix: "High production value, clean modern aesthetic, no watermarks, natural color grading.",
      createdAt: now,
    },
    {
      id: "skill_viral_story",
      name: "Viral Short-Form Storyteller",
      category: "Reels / TikTok",
      description: "Gaya dinamis vertikal/horizontal dengan hook visual kuat di 2 detik pertama.",
      prefix: "Engaging dynamic short-form video, expressive motion, vivid natural colors, strong opening frame:",
      suffix: "Smooth transitions, crisp detail, realistic lighting, high retention visual pacing.",
      createdAt: now,
    },
    {
      id: "skill_clean_explainer",
      name: "Clean Visual Explainer",
      category: "Edukasi",
      description: "Visual bersih, terang, mudah dipahami untuk narasi edukasi dan konten informatif.",
      prefix: "Clean modern visual storytelling, bright balanced lighting, clear focal subject:",
      suffix: "Minimalist background, steady camera movement, professional clarity.",
      createdAt: now,
    },
  ];
}

function defaultState() {
  const now = new Date().toISOString();
  return {
    settings: defaultSettings(),
    groups: [
      {
        id: "grp_default",
        name: "Muse Group Utama",
        description: "Grup utama untuk akun Muse aktif yang siap merender video.",
        createdAt: now,
      },
    ],
    // { [accountId]: { groupId, enabled, skillId, memoryNotes, handle, totalRenders, lastUsedAt } }
    poolMembers: {},
    skills: defaultSkills(),
    // { [groupId]: [ { id, groupId, senderType, senderId, senderName, senderAvatar, text, mentions, skillId, mediaId, mediaPath, status, createdAt, updatedAt } ] }
    messagesByGroup: {},
    // Managed Tasks (NX-0001, ...) for NexPool, MCP & REST API with requestId deduplication
    managedTasks: [],
    managedTaskSeq: 0,
    // newest first
    jobs: [],
    // newest first
    media: [],
  };
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

function loadState() {
  const file = getStoreFile();
  ensureDir(path.dirname(file));
  if (!fs.existsSync(file)) {
    const init = defaultState();
    saveState(init);
    return init;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const rawSettings = parsed.settings || {};
    const needsSilentMigration = !rawSettings.silentWorkerDefaultMigrated;
    const mergedSettings = { ...defaultSettings(), ...rawSettings };
    if (needsSilentMigration) {
      mergedSettings.showWorkerWindow = false;
      mergedSettings.silentWorkerDefaultMigrated = true;
    }
    if (!mergedSettings.vaultDir) mergedSettings.vaultDir = getDefaultVaultDir();
    const groups = Array.isArray(parsed.groups) && parsed.groups.length
      ? parsed.groups
      : defaultState().groups;
    const hydrated = {
      settings: mergedSettings,
      groups,
      poolMembers: parsed.poolMembers && typeof parsed.poolMembers === "object" ? parsed.poolMembers : {},
      skills: Array.isArray(parsed.skills) && parsed.skills.length ? parsed.skills : defaultSkills(),
      messagesByGroup: parsed.messagesByGroup && typeof parsed.messagesByGroup === "object" ? parsed.messagesByGroup : {},
      managedTasks: Array.isArray(parsed.managedTasks) ? parsed.managedTasks : [],
      managedTaskSeq: Number(parsed.managedTaskSeq) || 0,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      media: Array.isArray(parsed.media) ? parsed.media : [],
    };
    if (needsSilentMigration) {
      saveState(hydrated);
    }
    return hydrated;
  } catch {
    const init = defaultState();
    saveState(init);
    return init;
  }
}

function saveState(state) {
  const file = getStoreFile();
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

function ensureVaultDir(customDir) {
  const st = loadState();
  const dir = customDir || st.settings.vaultDir || getDefaultVaultDir();
  return ensureDir(dir);
}

function getSettings() {
  return loadState().settings;
}

function updateSettings(patch = {}) {
  const st = loadState();
  const cur = st.settings;
  const maxConc = patch.maxConcurrentWorkers !== undefined
    ? Math.min(4, Math.max(1, Math.round(Number(patch.maxConcurrentWorkers) || 2)))
    : cur.maxConcurrentWorkers;
  const pacing = patch.pacingDelaySec !== undefined
    ? Math.min(120, Math.max(2, Math.round(Number(patch.pacingDelaySec) || 8)))
    : cur.pacingDelaySec;
  const nextVault = patch.vaultDir && String(patch.vaultDir).trim()
    ? String(patch.vaultDir).trim()
    : cur.vaultDir;

  st.settings = {
    vaultDir: nextVault,
    maxConcurrentWorkers: maxConc,
    pacingDelaySec: pacing,
    showWorkerWindow: patch.showWorkerWindow !== undefined ? Boolean(patch.showWorkerWindow) : cur.showWorkerWindow,
    silentWorkerDefaultMigrated: true,
    autoCaptureDownloads: patch.autoCaptureDownloads !== undefined ? Boolean(patch.autoCaptureDownloads) : cur.autoCaptureDownloads,
    ffmpegPath: patch.ffmpegPath !== undefined && String(patch.ffmpegPath).trim()
      ? String(patch.ffmpegPath).trim()
      : cur.ffmpegPath || "ffmpeg",
  };
  ensureDir(st.settings.vaultDir);
  saveState(st);
  return st.settings;
}

// ==================== GROUPS & POOL MEMBERS ====================

function createGroup(name, description = "") {
  const cleanName = String(name || "").trim().slice(0, 60);
  if (!cleanName) return { ok: false, message: "Nama grup wajib diisi." };
  const st = loadState();
  const grp = {
    id: `grp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    name: cleanName,
    description: String(description || "").trim().slice(0, 160),
    createdAt: new Date().toISOString(),
  };
  st.groups.push(grp);
  saveState(st);
  return { ok: true, group: grp };
}

function deleteGroup(groupId) {
  if (groupId === "grp_default") {
    return { ok: false, message: "Muse Group Utama tidak dapat dihapus." };
  }
  const st = loadState();
  const before = st.groups.length;
  st.groups = st.groups.filter((g) => g.id !== groupId);
  if (st.groups.length === before) return { ok: false, message: "Grup tidak ditemukan." };
  for (const accId of Object.keys(st.poolMembers)) {
    if (st.poolMembers[accId].groupId === groupId) {
      st.poolMembers[accId].groupId = "grp_default";
    }
  }
  saveState(st);
  return { ok: true };
}

function setPoolMember(accountId, patch = {}) {
  if (!accountId) return { ok: false, message: "accountId wajib diisi." };
  const st = loadState();
  const cur = st.poolMembers[accountId] || {
    groupId: "grp_default",
    enabled: true,
    skillId: "",
    memoryNotes: "",
    handle: "",
    totalRenders: 0,
    lastUsedAt: "",
  };
  st.poolMembers[accountId] = {
    groupId: patch.groupId ? String(patch.groupId) : cur.groupId,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    skillId: patch.skillId !== undefined ? String(patch.skillId) : (cur.skillId || ""),
    memoryNotes:
      patch.memoryNotes !== undefined
        ? String(patch.memoryNotes || "").trim().slice(0, 2000)
        : (cur.memoryNotes || ""),
    handle:
      patch.handle !== undefined
        ? String(patch.handle || "").trim().replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32)
        : (cur.handle || ""),
    totalRenders: patch.totalRenders !== undefined ? Number(patch.totalRenders) || 0 : cur.totalRenders,
    lastUsedAt: patch.lastUsedAt !== undefined ? String(patch.lastUsedAt) : cur.lastUsedAt,
  };
  saveState(st);
  return { ok: true, member: st.poolMembers[accountId] };
}

function getPoolAccounts(allAccounts = []) {
  const st = loadState();
  return allAccounts.map((acc) => {
    const pm = st.poolMembers[acc.id] || {
      groupId: "grp_default",
      enabled: acc.status === "ready",
      totalRenders: 0,
      lastUsedAt: "",
    };
    let inChrome = false;
    try {
      inChrome = require("./chrome-launcher").isActive(acc.id);
    } catch {
      inChrome = false;
    }
    const eligible = acc.status === "ready" && Boolean(pm.enabled) && !inChrome;
    return {
      ...acc,
      poolGroupId: pm.groupId || "grp_default",
      poolEnabled: Boolean(pm.enabled),
      poolSkillId: pm.skillId || "",
      poolMemoryNotes: pm.memoryNotes || "",
      poolHandle: pm.handle || "",
      poolEligible: eligible,
      poolInChrome: inChrome,
      totalRenders: Number(pm.totalRenders) || 0,
      lastUsedAt: pm.lastUsedAt || "",
    };
  });
}

// ==================== SOUL SKILLS ====================

function saveSkill(payload = {}) {
  const name = String(payload.name || "").trim().slice(0, 70);
  if (!name) return { ok: false, message: "Nama Soul Skill wajib diisi." };
  const st = loadState();
  const now = new Date().toISOString();
  if (payload.id) {
    const idx = st.skills.findIndex((s) => s.id === payload.id);
    if (idx >= 0) {
      st.skills[idx] = {
        ...st.skills[idx],
        name,
        category: String(payload.category || "Umum").trim().slice(0, 40),
        description: String(payload.description || "").trim().slice(0, 200),
        prefix: String(payload.prefix || "").trim().slice(0, 600),
        suffix: String(payload.suffix || "").trim().slice(0, 600),
        updatedAt: now,
      };
      saveState(st);
      return { ok: true, skill: st.skills[idx] };
    }
  }
  const skill = {
    id: `skill_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    name,
    category: String(payload.category || "Umum").trim().slice(0, 40),
    description: String(payload.description || "").trim().slice(0, 200),
    prefix: String(payload.prefix || "").trim().slice(0, 600),
    suffix: String(payload.suffix || "").trim().slice(0, 600),
    createdAt: now,
  };
  st.skills.unshift(skill);
  saveState(st);
  return { ok: true, skill };
}

function deleteSkill(skillId) {
  const st = loadState();
  const before = st.skills.length;
  st.skills = st.skills.filter((s) => s.id !== skillId);
  if (st.skills.length === before) return { ok: false, message: "Soul Skill tidak ditemukan." };
  saveState(st);
  return { ok: true };
}

function composePromptWithSkill(rawPrompt, skillId) {
  const base = String(rawPrompt || "").trim();
  if (!skillId) return base;
  const st = loadState();
  const sk = st.skills.find((s) => s.id === skillId);
  if (!sk) return base;
  return [sk.prefix, base, sk.suffix].filter(Boolean).join(" ").trim();
}

// ==================== JOBS ====================

function createJob({ groupId = "grp_default", skillId = "", prompt = "", batchId = "", sceneIndex = 0, title = "" } = {}) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) return null;
  const st = loadState();
  const finalPrompt = composePromptWithSkill(cleanPrompt, skillId);
  const job = {
    id: `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    batchId: String(batchId || ""),
    sceneIndex: Number(sceneIndex) || 0,
    title: String(title || cleanPrompt.slice(0, 48)).trim(),
    groupId: String(groupId || "grp_default"),
    skillId: String(skillId || ""),
    rawPrompt: cleanPrompt,
    finalPrompt,
    accountId: "",
    accountLabel: "",
    status: "queued", // queued | running | completed | failed | cancelled
    note: "Menunggu giliran akun aktif di pool",
    outputMediaId: "",
    createdAt: new Date().toISOString(),
    startedAt: "",
    completedAt: "",
  };
  st.jobs.unshift(job);
  if (st.jobs.length > 200) st.jobs.length = 200;
  saveState(st);
  return job;
}

function updateJob(jobId, patch = {}) {
  const st = loadState();
  const job = st.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  Object.assign(job, patch);
  saveState(st);
  return job;
}

function clearFinishedJobs() {
  const st = loadState();
  st.jobs = st.jobs.filter((j) => j.status === "queued" || j.status === "running");
  saveState(st);
  return { ok: true };
}

// ==================== MEDIA VAULT ====================

function registerMedia({
  title = "",
  filePath = "",
  accountId = "",
  accountLabel = "",
  groupId = "grp_default",
  prompt = "",
  kind = "clip",
  jobId = "",
} = {}) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const st = loadState();
  const stat = fs.statSync(filePath);
  const fileName = path.basename(filePath);
  const item = {
    id: `med_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    title: String(title || fileName.replace(/\.[^.]+$/, "")).trim().slice(0, 90),
    fileName,
    filePath,
    accountId: String(accountId || ""),
    accountLabel: String(accountLabel || "Lokal"),
    groupId: String(groupId || "grp_default"),
    prompt: String(prompt || "").slice(0, 500),
    kind: kind === "long_video" ? "long_video" : kind === "imported" ? "imported" : "clip",
    jobId: String(jobId || ""),
    sizeBytes: stat.size || 0,
    createdAt: new Date().toISOString(),
  };
  st.media.unshift(item);
  if (st.media.length > 500) st.media.length = 500;
  if (accountId && st.poolMembers[accountId]) {
    st.poolMembers[accountId].totalRenders = (Number(st.poolMembers[accountId].totalRenders) || 0) + 1;
    st.poolMembers[accountId].lastUsedAt = item.createdAt;
  }
  saveState(st);
  return item;
}

function listMedia() {
  const st = loadState();
  return st.media.map((m) => ({
    ...m,
    exists: Boolean(m.filePath && fs.existsSync(m.filePath)),
  }));
}

function deleteMedia(mediaId, removeFile = true) {
  const st = loadState();
  const item = st.media.find((m) => m.id === mediaId);
  if (!item) return { ok: false, message: "Video tidak ditemukan di Media Vault." };
  st.media = st.media.filter((m) => m.id !== mediaId);
  saveState(st);
  if (removeFile && item.filePath && fs.existsSync(item.filePath)) {
    try {
      fs.unlinkSync(item.filePath);
    } catch {
      /* ignore */
    }
  }
  return { ok: true };
}

// ==================== GROUP CHAT MESSAGES ====================

function listGroupMessages(groupId = "grp_default") {
  const st = loadState();
  const list = st.messagesByGroup[groupId];
  return Array.isArray(list) ? list : [];
}

function addGroupMessage(groupId = "grp_default", msg = {}) {
  const st = loadState();
  if (!Array.isArray(st.messagesByGroup[groupId])) {
    st.messagesByGroup[groupId] = [];
  }
  const now = new Date().toISOString();
  const entry = {
    id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    groupId,
    senderType: msg.senderType || "user", // user | muse | system
    senderId: String(msg.senderId || ""),
    senderName: String(msg.senderName || (msg.senderType === "user" ? "Anda" : "Muse")),
    senderAvatar: String(msg.senderAvatar || ""),
    text: String(msg.text || ""),
    originalPrompt: String(msg.originalPrompt || ""),
    mentions: Array.isArray(msg.mentions) ? msg.mentions : [],
    skillId: String(msg.skillId || ""),
    mediaId: String(msg.mediaId || ""),
    mediaPath: String(msg.mediaPath || ""),
    status: msg.status || "done", // sent | thinking | done | error
    createdAt: now,
    updatedAt: now,
  };
  st.messagesByGroup[groupId].push(entry);
  if (st.messagesByGroup[groupId].length > 250) {
    st.messagesByGroup[groupId] = st.messagesByGroup[groupId].slice(-250);
  }
  saveState(st);
  return entry;
}

function updateGroupMessage(groupId, msgId, patch = {}) {
  const st = loadState();
  const list = st.messagesByGroup[groupId];
  if (!Array.isArray(list)) return null;
  const target = list.find((m) => m.id === msgId);
  if (!target) return null;
  Object.assign(target, patch, { updatedAt: new Date().toISOString() });
  saveState(st);
  return target;
}

function clearGroupMessages(groupId = "grp_default") {
  const st = loadState();
  st.messagesByGroup[groupId] = [];
  saveState(st);
  return { ok: true };
}

function composePromptWithSkillAndMemory(rawPrompt, skillId, memoryNotes = "") {
  const base = composePromptWithSkill(rawPrompt, skillId);
  const mem = String(memoryNotes || "").trim();
  if (!mem) return base;
  return `[Konteks & Memori Tetap]: ${mem}\n\n${base}`;
}

// ==================== MANAGED TASKS (NX-0001 + REQUEST_ID DEDUP) ====================

function findManagedTaskByRequestId(requestId) {
  const key = String(requestId || "").trim();
  if (!key) return null;
  const st = loadState();
  const list = Array.isArray(st.managedTasks) ? st.managedTasks : [];
  return list.find((t) => t.requestId && t.requestId === key) || null;
}

function createManagedTask({
  requestId = "",
  kind = "chat",
  prompt = "",
  accountId = "",
  accountLabel = "",
  skillId = "",
  attachments = [],
  autonomous = false,
  extendSteps = 0,
  sourceMediaId = "",
} = {}) {
  const st = loadState();
  if (!Array.isArray(st.managedTasks)) st.managedTasks = [];
  const cleanReqId = String(requestId || "").trim().slice(0, 80);
  if (cleanReqId) {
    const existing = st.managedTasks.find((t) => t.requestId === cleanReqId);
    if (existing) return { task: existing, deduplicated: true };
  }
  const nextSeq = (Number(st.managedTaskSeq) || 0) + 1;
  st.managedTaskSeq = nextSeq;
  const taskCode = `NX-${String(nextSeq).padStart(4, "0")}`;
  const now = new Date().toISOString();
  const task = {
    id: `tsk_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    taskCode,
    requestId: cleanReqId,
    kind: String(kind || "chat"),
    prompt: String(prompt || "").trim(),
    accountId: String(accountId || ""),
    accountLabel: String(accountLabel || ""),
    skillId: String(skillId || ""),
    attachments: Array.isArray(attachments) ? attachments.filter(Boolean).slice(0, 4) : [],
    autonomous: Boolean(autonomous),
    autoReplyCount: 0,
    extendSteps: Math.max(0, Math.min(4, Number(extendSteps) || 0)),
    sourceMediaId: String(sourceMediaId || ""),
    status: "queued", // queued | running | succeeded | failed | cancelled | needs_review
    resultText: "",
    mediaIds: [],
    mediaPaths: [],
    error: "",
    createdAt: now,
    updatedAt: now,
  };
  st.managedTasks.unshift(task);
  if (st.managedTasks.length > 120) st.managedTasks = st.managedTasks.slice(0, 120);
  saveState(st);
  return { task, deduplicated: false };
}

function getManagedTask(idOrCode) {
  const q = String(idOrCode || "").trim();
  if (!q) return null;
  const st = loadState();
  const list = Array.isArray(st.managedTasks) ? st.managedTasks : [];
  return list.find((t) => t.id === q || t.taskCode === q || (t.requestId && t.requestId === q)) || null;
}

function listManagedTasks({ status = "", limit = 30 } = {}) {
  const st = loadState();
  const list = Array.isArray(st.managedTasks) ? st.managedTasks : [];
  const filtered = status ? list.filter((t) => t.status === status) : list;
  return filtered.slice(0, Math.max(1, Math.min(100, Number(limit) || 30)));
}

function updateManagedTask(idOrCode, patch = {}) {
  const st = loadState();
  if (!Array.isArray(st.managedTasks)) return null;
  const target = st.managedTasks.find((t) => t.id === idOrCode || t.taskCode === idOrCode);
  if (!target) return null;
  Object.assign(target, patch, { updatedAt: new Date().toISOString() });
  saveState(st);
  return target;
}

function getFullState(allAccounts = []) {
  const st = loadState();
  return {
    settings: st.settings,
    groups: st.groups,
    poolAccounts: getPoolAccounts(allAccounts),
    skills: st.skills,
    messagesByGroup: st.messagesByGroup,
    managedTasks: (st.managedTasks || []).slice(0, 40),
    jobs: st.jobs.slice(0, 80),
    media: listMedia(),
  };
}

function exportPool() {
  const st = loadState();
  return { groups: st.groups, skills: st.skills, poolMembers: st.poolMembers };
}

function importPool(source, accountIds = []) {
  const st = loadState();
  for (const key of ["groups", "skills"]) {
    const known = new Set(st[key].map((x) => x.id));
    for (const item of Array.isArray(source?.[key]) ? source[key] : []) {
      if (item?.id && !known.has(item.id)) st[key].push(item);
    }
  }
  for (const id of accountIds) {
    if (source?.poolMembers?.[id]) st.poolMembers[id] = source.poolMembers[id];
  }
  saveState(st);
}

module.exports = {
  exportPool,
  importPool,
  getDefaultVaultDir,
  ensureVaultDir,
  getSettings,
  updateSettings,
  createGroup,
  deleteGroup,
  setPoolMember,
  getPoolAccounts,
  saveSkill,
  deleteSkill,
  composePromptWithSkill,
  composePromptWithSkillAndMemory,
  findManagedTaskByRequestId,
  createManagedTask,
  getManagedTask,
  listManagedTasks,
  updateManagedTask,
  createJob,
  updateJob,
  clearFinishedJobs,
  registerMedia,
  listMedia,
  deleteMedia,
  listGroupMessages,
  addGroupMessage,
  updateGroupMessage,
  clearGroupMessages,
  getFullState,
};
