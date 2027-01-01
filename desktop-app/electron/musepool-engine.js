/**
 * Arva Nexmus Desktop — MusePool Orchestrator & Worker Engine
 * - Enforces strict zero-leak proxy check before waking any account worker
 * - Auto-captures downloaded videos from isolated Muse sessions directly into Media Vault
 * - Dispatches single prompts & multi-scene Long Video batches across active idle accounts in a group
 * - Stitches selected Media Vault clips into a single Long Video (.mp4) via local FFmpeg
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { BrowserWindow, session: electronSession, net } = require("electron");
const proxy = require("./proxy-core");
const accounts = require("./accounts-store");
const museWindow = require("./muse-window");
const chromeLauncher = require("./chrome-launcher");
const store = require("./musepool-store");

const activeWorkers = new Map(); // accountId -> { jobId, startedAt }
const lastAccountFinish = new Map(); // accountId -> timestamp ms
const attachedSessions = new WeakSet();
const hiddenByPool = new Set(); // accountIds whose window was opened hidden by NexPool
const hibernateTimers = new Map(); // accountId -> timeout
const chatTaskQueue = []; // pending chat reply tasks for RAM-aware turn-taking
let eventSink = null;
let schedulerRunning = false;

const LOW_MEM_THRESHOLD_MB = 1200; // < 1.2 GB free RAM -> switch to 1-by-1 turn-taking
const WORKER_HIBERNATE_DELAY_MS = 12000; // close hidden NexPool worker 12s after idle to free RAM

function getEffectiveConcurrency(cfg) {
  const configured = Math.max(1, Number(cfg?.maxConcurrentWorkers) || 2);
  try {
    const freeMb = Math.round(os.freemem() / (1024 * 1024));
    if (freeMb < LOW_MEM_THRESHOLD_MB) return 1;
  } catch {
    /* ignore */
  }
  return configured;
}

function getSystemResourceStats() {
  let totalRamMb = 0;
  let freeRamMb = 0;
  try {
    totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
    freeRamMb = Math.round(os.freemem() / (1024 * 1024));
  } catch {
    /* ignore */
  }
  const usedRamMb = Math.max(0, totalRamMb - freeRamMb);
  const usedRamPct = totalRamMb > 0 ? Math.min(100, Math.round((usedRamMb / totalRamMb) * 100)) : 0;
  const cfg = store.getSettings();
  const configuredConcurrency = Math.max(1, Number(cfg?.maxConcurrentWorkers) || 2);
  const lowMemMode = freeRamMb > 0 && freeRamMb < LOW_MEM_THRESHOLD_MB;
  const effectiveConcurrency = lowMemMode ? 1 : configuredConcurrency;
  const recommendedSafeAccounts = Math.max(
    1,
    Math.min(8, Math.floor(Math.max(0, freeRamMb - 600) / 220))
  );
  return {
    totalRamMb,
    freeRamMb,
    usedRamMb,
    usedRamPct,
    lowMemThresholdMb: LOW_MEM_THRESHOLD_MB,
    lowMemMode,
    configuredConcurrency,
    effectiveConcurrency,
    hibernateDelaySec: Math.round(WORKER_HIBERNATE_DELAY_MS / 1000),
    activeWorkersCount: activeWorkers.size,
    queuedTasksCount: chatTaskQueue.length,
    recommendedSafeAccounts,
  };
}

function cancelWorkerHibernate(accountId) {
  const t = hibernateTimers.get(accountId);
  if (t) clearTimeout(t);
  hibernateTimers.delete(accountId);
}

function scheduleWorkerHibernate(accountId) {
  cancelWorkerHibernate(accountId);
  if (!hiddenByPool.has(accountId)) return;
  const t = setTimeout(() => {
    hibernateTimers.delete(accountId);
    if (activeWorkers.has(accountId)) return;
    if (chatTaskQueue.some((task) => task.account?.id === accountId)) return;
    const win = museWindow.getOpenWindow(accountId);
    if (!win || win.isDestroyed()) {
      hiddenByPool.delete(accountId);
      return;
    }
    // Only auto-hibernate if window is STILL hidden (never close a window the user revealed/opened)
    if (!win.isVisible()) {
      hiddenByPool.delete(accountId);
      museWindow.closeMuseForAccount(accountId, 0);
    }
  }, WORKER_HIBERNATE_DELAY_MS);
  hibernateTimers.set(accountId, t);
}

function setEventSink(fn) {
  eventSink = typeof fn === "function" ? fn : null;
}

function emitEvent(type, payload = {}) {
  if (eventSink) {
    try {
      eventSink({ type, ...payload, ts: Date.now() });
    } catch {
      /* ignore */
    }
  }
}

function sanitizeFileName(name) {
  return String(name || "muse-video")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "muse-video";
}

function isVideoDownload(filename, mimeType) {
  const mime = String(mimeType || "").toLowerCase();
  const ext = path.extname(String(filename || "")).toLowerCase();
  return (
    mime.startsWith("video/") ||
    [".mp4", ".webm", ".mov", ".mkv", ".m4v"].includes(ext)
  );
}

/**
 * Hooks Electron session `will-download` so any video generated/downloaded
 * from an isolated Muse account is automatically saved into local Media Vault.
 */
function attachVaultCapture(ses, account) {
  if (!ses || attachedSessions.has(ses)) return;
  attachedSessions.add(ses);

  ses.on("will-download", (_event, item) => {
    try {
      const cfg = store.getSettings();
      if (!cfg.autoCaptureDownloads) return;
      const origName = item.getFilename() || "muse-video.mp4";
      const mime = item.getMimeType() || "";
      if (!isVideoDownload(origName, mime)) return;

      const vaultDir = store.ensureVaultDir();
      const ext = path.extname(origName) || ".mp4";
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const safeAcc = sanitizeFileName(account?.label || "muse");
      const outName = `${safeAcc}_${stamp}${ext}`;
      const savePath = path.join(vaultDir, outName);
      item.setSavePath(savePath);

      item.once("done", (_ev, state) => {
        if (state === "completed" && fs.existsSync(savePath)) {
          const workerInfo = account?.id ? activeWorkers.get(account.id) : null;
          const allAccs = accounts.listUsableAccounts();
          const poolAcc = store.getPoolAccounts(allAccs).find((a) => a.id === account?.id);
          const media = store.registerMedia({
            title: `${account?.label || "Muse"} — ${stamp.replace("T", " ")}`,
            filePath: savePath,
            accountId: account?.id || "",
            accountLabel: account?.label || "Muse",
            groupId: poolAcc?.poolGroupId || "grp_default",
            prompt: workerInfo?.prompt || "",
            kind: "clip",
            jobId: workerInfo?.jobId || "",
          });
          if (workerInfo?.jobId && media) {
            store.updateJob(workerInfo.jobId, {
              status: "completed",
              note: "Video berhasil ditangkap & disimpan ke Media Vault.",
              outputMediaId: media.id,
              completedAt: new Date().toISOString(),
            });
          }
          if (workerInfo?.chatGroupId && workerInfo?.chatMsgId && media) {
            store.updateGroupMessage(workerInfo.chatGroupId, workerInfo.chatMsgId, {
              mediaId: media.id,
              mediaPath: media.filePath,
            });
            emitEvent("chat:updated", { groupId: workerInfo.chatGroupId });
          }
          emitEvent("media:captured", { media, accountId: account?.id || "" });
        }
      });
    } catch {
      /* ignore */
    }
  });
}

function getActiveWorkerStatus() {
  const list = [];
  for (const [accountId, info] of activeWorkers.entries()) {
    list.push({ accountId, ...info });
  }
  return list;
}

/**
 * Resilient Muse prompt injector script executed inside the account's isolated window.
 * Finds the prompt textarea / contenteditable input, sets the prompt, and triggers submit.
 */
function buildPromptDispatchScript(promptText) {
  const encoded = JSON.stringify(String(promptText || ""));
  return `(async () => {
    const prompt = ${encoded};
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let attempt = 0; attempt < 20; attempt++) {
      const input =
        document.querySelector('textarea:not([disabled])') ||
        document.querySelector('[contenteditable="true"][role="textbox"]') ||
        document.querySelector('[contenteditable="true"]') ||
        document.querySelector('input[type="text"]:not([disabled])');
      if (input) {
        input.focus();
        if (input.tagName === 'TEXTAREA' || input.tagName === 'INPUT') {
          const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(input, prompt);
          else input.value = prompt;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          input.textContent = prompt;
          input.dispatchEvent(new InputEvent('input', { bubbles: true, data: prompt, inputType: 'insertText' }));
        }
        await sleep(350);
        const submitBtn =
          document.querySelector('button[type="submit"]:not([disabled])') ||
          [...document.querySelectorAll('button:not([disabled])')].find((b) =>
            /send|kirim|generate|create|buat|render|submit/i.test((b.innerText || b.getAttribute('aria-label') || ''))
          );
        if (submitBtn) {
          submitBtn.click();
          return { ok: true, method: 'button' };
        }
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        return { ok: true, method: 'enter' };
      }
      await sleep(500);
    }
    return { ok: false, reason: 'input_not_found' };
  })()`;
}

async function runJobOnAccount(job, account) {
  const cfg = store.getSettings();
  activeWorkers.set(account.id, {
    jobId: job.id,
    accountLabel: account.label,
    prompt: job.finalPrompt,
    startedAt: Date.now(),
  });

  store.updateJob(job.id, {
    status: "running",
    accountId: account.id,
    accountLabel: account.label,
    startedAt: new Date().toISOString(),
    note: `Membangunkan sesi terisolasi ${account.label}…`,
  });
  emitEvent("job:updated", { jobId: job.id, status: "running", accountId: account.id });

  try {
    // Strictly reuse existing zero-leak openMuseWindow flow so proxy & session isolation are guaranteed!
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: !cfg.showWorkerWindow,
      reuseWithoutReload: true,
    });
    if (!openRes.ok) {
      throw new Error(openRes.message || "Gagal membuka sesi akun Muse.");
    }

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    attachVaultCapture(ses, account);

    // Find the window for this account and dispatch prompt
    const allWins = BrowserWindow.getAllWindows();
    const targetWin = allWins.find((w) => !w.isDestroyed() && w.webContents?.session === ses);
    if (!targetWin) {
      throw new Error("Jendela worker Muse tidak ditemukan.");
    }

    store.updateJob(job.id, {
      note: `Mengirim prompt otomatis ke ${account.label}…`,
    });
    emitEvent("job:updated", { jobId: job.id, status: "running", accountId: account.id });

    const dispatchRes = await dispatchPromptViaTrustedInput(targetWin, job.finalPrompt, { readReply: false });

    if (dispatchRes?.ok) {
      store.updateJob(job.id, {
        status: "completed",
        note: `Instruksi otomatis terisi & terkirim ke ${account.label} (${dispatchRes.method}). Video yang diunduh dari sesi ini akan otomatis masuk ke Media Vault.`,
        completedAt: new Date().toISOString(),
      });
    } else {
      store.updateJob(job.id, {
        status: "completed",
        note: `Sesi ${account.label} sudah terbuka (kolom prompt belum terdeteksi otomatis — pastikan akun sudah login di jendela Muse).`,
        completedAt: new Date().toISOString(),
      });
    }
    store.setPoolMember(account.id, { lastUsedAt: new Date().toISOString() });
  } catch (err) {
    store.updateJob(job.id, {
      status: "failed",
      note: String(err?.message || err),
      completedAt: new Date().toISOString(),
    });
  } finally {
    activeWorkers.delete(account.id);
    const finNow = Date.now();
    lastAccountFinish.set(account.id, finNow);
    lastClusterFinish.set(clusterKeyFor(account), finNow);
    emitEvent("job:finished", { jobId: job.id, accountId: account.id });
    setTimeout(() => void pumpQueue(), 400);
  }
}

async function pumpQueue() {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    if (!proxy.isConnected()) return;
    const cfg = store.getSettings();
    const full = store.getFullState(accounts.listUsableAccounts());
    const queued = [...full.jobs].reverse().filter((j) => j.status === "queued");
    if (!queued.length) return;

    const now = Date.now();
    const pacingMs = (cfg.pacingDelaySec || 8) * 1000;

    for (const job of queued) {
      if (activeWorkers.size >= getEffectiveConcurrency(cfg)) break;

      const candidates = full.poolAccounts
        .filter((a) => a.poolEligible && a.poolGroupId === job.groupId && !activeWorkers.has(a.id))
        .filter((a) => now - (lastAccountFinish.get(a.id) || 0) >= pacingMs)
        .sort((a, b) => String(a.lastUsedAt || "").localeCompare(String(b.lastUsedAt || "")));

      if (!candidates.length) continue;
      const chosen = candidates[0];
      void runJobOnAccount(job, chosen);
    }
  } finally {
    schedulerRunning = false;
  }
}

function enqueuePrompt({ groupId = "grp_default", skillId = "", prompt = "", title = "" } = {}) {
  if (!proxy.isConnected()) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu sebelum memanggil akun di NexPool.",
    };
  }
  const full = store.getFullState(accounts.listUsableAccounts());
  const eligible = full.poolAccounts.filter((a) => a.poolEligible && a.poolGroupId === groupId);
  if (!eligible.length) {
    return {
      ok: false,
      message: "Tidak ada akun berstatus Siap Pakai & aktif di grup ini. Aktifkan minimal 1 akun di tab Akun & Pool.",
    };
  }
  const job = store.createJob({ groupId, skillId, prompt, title });
  if (!job) return { ok: false, message: "Prompt tidak boleh kosong." };
  emitEvent("job:queued", { job });
  void pumpQueue();
  return { ok: true, job, message: `Prompt masuk antrean NexPool (${eligible.length} akun siap).` };
}

function enqueueLongVideoBatch({ groupId = "grp_default", skillId = "", title = "", scenes = [] } = {}) {
  if (!proxy.isConnected()) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu sebelum menjalankan render Video Panjang.",
    };
  }
  const cleanScenes = (Array.isArray(scenes) ? scenes : [])
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .slice(0, 30);
  if (!cleanScenes.length) {
    return { ok: false, message: "Masukkan minimal 1 scene untuk dirender." };
  }
  const full = store.getFullState(accounts.listUsableAccounts());
  const eligible = full.poolAccounts.filter((a) => a.poolEligible && a.poolGroupId === groupId);
  if (!eligible.length) {
    return {
      ok: false,
      message: "Tidak ada akun Siap Pakai yang aktif di grup ini.",
    };
  }
  const batchId = `batch_${Date.now().toString(36)}`;
  const baseTitle = String(title || "Video Panjang").trim().slice(0, 50);
  const jobs = cleanScenes.map((sc, i) =>
    store.createJob({
      groupId,
      skillId,
      prompt: sc,
      batchId,
      sceneIndex: i + 1,
      title: `${baseTitle} — Scene ${i + 1}`,
    })
  );
  emitEvent("batch:queued", { batchId, count: jobs.length });
  void pumpQueue();
  return {
    ok: true,
    batchId,
    count: jobs.length,
    message: `${jobs.length} scene masuk antrean NexPool dan akan dibagi otomatis ke ${eligible.length} akun aktif.`,
  };
}

// ==================== FFMPEG CHECK & LONG VIDEO STITCHER ====================

function checkFfmpeg() {
  const cfg = store.getSettings();
  const bin = cfg.ffmpegPath || "ffmpeg";
  return new Promise((resolve) => {
    try {
      const child = spawn(bin, ["-version"], { windowsHide: true });
      let out = "";
      child.stdout.on("data", (d) => { out += String(d); });
      child.on("error", () => resolve({ ok: false, available: false, bin, version: "" }));
      child.on("close", (code) => {
        const firstLine = out.split(/\r?\n/)[0] || "";
        resolve({ ok: code === 0, available: code === 0, bin, version: firstLine.slice(0, 90) });
      });
    } catch {
      resolve({ ok: false, available: false, bin, version: "" });
    }
  });
}

function runFfmpegArgs(bin, args) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.on("error", (err) => resolve({ ok: false, error: err.message }));
    child.on("close", (code) => resolve({ ok: code === 0, error: stderr.slice(-400) }));
  });
}

async function stitchClipsToLongVideo({ mediaIds = [], title = "Video Panjang NexPool", groupId = "grp_default" } = {}) {
  const allMedia = store.listMedia();
  const selected = mediaIds
    .map((id) => allMedia.find((m) => m.id === id))
    .filter((m) => m && m.exists);
  if (selected.length < 2) {
    return { ok: false, message: "Pilih minimal 2 klip video yang tersedia di Media Vault untuk digabungkan." };
  }

  const ff = await checkFfmpeg();
  if (!ff.available) {
    return {
      ok: false,
      message: `FFmpeg belum ditemukan di "${ff.bin}". Pasang FFmpeg atau atur path ffmpeg.exe di tab Pengaturan NexPool.`,
    };
  }

  const vaultDir = store.ensureVaultDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outName = `LongVideo_${sanitizeFileName(title)}_${stamp}.mp4`;
  const outPath = path.join(vaultDir, outName);
  const listPath = path.join(vaultDir, `.concat_${Date.now()}.txt`);

  try {
    const lines = selected.map((m) => `file '${m.filePath.replace(/'/g, "'\\''")}'`).join("\n");
    fs.writeFileSync(listPath, lines, "utf8");

    // Fast lossless concat first
    let run = await runFfmpegArgs(ff.bin, [
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", listPath,
      "-c", "copy",
      outPath,
    ]);

    // Fallback to re-encode if stream specs differ across clips
    if (!run.ok || !fs.existsSync(outPath)) {
      run = await runFfmpegArgs(ff.bin, [
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", listPath,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "aac",
        "-movflags", "+faststart",
        outPath,
      ]);
    }

    if (!run.ok || !fs.existsSync(outPath)) {
      return { ok: false, message: `FFmpeg gagal menggabungkan video: ${run.error || "kesalahan tidak diketahui"}` };
    }

    const media = store.registerMedia({
      title: String(title || "Video Panjang").trim(),
      filePath: outPath,
      accountLabel: `Gabungan ${selected.length} klip`,
      groupId,
      prompt: `Gabungan dari: ${selected.map((s) => s.title).join(" + ")}`,
      kind: "long_video",
    });
    emitEvent("media:stitched", { media });
    return { ok: true, media, message: `Video panjang "${media.title}" berhasil digabungkan ke Media Vault!` };
  } finally {
    try {
      if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
    } catch {
      /* ignore */
    }
  }
}

function normalizeMentionToken(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function extractMentionTokens(text) {
  const rawText = String(text || "");
  const tokens = [];
  let hasAll = false;
  // Require start of string or whitespace/punctuation before '@' so emails (user@domain.com) are ignored
  const re = /(?:^|[\s(\[.,;:])@([a-zA-Z0-9_-]+)/g;
  let m;
  while ((m = re.exec(rawText)) !== null) {
    const raw = m[1];
    const norm = normalizeMentionToken(raw);
    if (!norm) continue;
    if (norm === "semua" || norm === "all" || norm === "everyone") {
      hasAll = true;
    } else {
      tokens.push({ raw, norm });
    }
  }
  return { hasAll, tokens };
}

const lastClusterFinish = new Map();

function clusterKeyFor(acc) {
  return String(acc?.vpsProfileId || "").trim() || "__default__";
}

function pickBestAccountForAuto(eligibleAccounts = []) {
  if (!Array.isArray(eligibleAccounts) || !eligibleAccounts.length) return null;
  const busyClusters = new Set();
  for (const w of activeWorkers.values()) {
    if (w?.clusterKey) busyClusters.add(w.clusterKey);
  }
  const scored = eligibleAccounts.map((acc) => {
    const isIdle = !activeWorkers.has(acc.id);
    const cKey = clusterKeyFor(acc);
    const clusterIdle = !busyClusters.has(cKey);
    const pct =
      typeof acc.usageInfo?.percentRemaining === "number"
        ? acc.usageInfo.percentRemaining
        : 50;
    const lastFin = Number(lastAccountFinish.get(acc.id) || 0);
    const lastClusterFin = Number(lastClusterFinish.get(cKey) || 0);
    // Priority: idle account > idle IP cluster (anti-velocity) > higher remaining quota > oldest cluster/account
    const score = (isIdle ? 10000 : 0) + (clusterIdle ? 5000 : 0) + pct * 10;
    return { acc, score, lastClusterFin, lastFin };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.lastClusterFin !== b.lastClusterFin) return a.lastClusterFin - b.lastClusterFin;
    return a.lastFin - b.lastFin;
  });
  return scored[0]?.acc || eligibleAccounts[0];
}

function resolveMentionedTargets(text, eligibleAccounts = [], explicitIds = [], allGroupAccounts = []) {
  if (!eligibleAccounts.length) {
    return {
      ok: false,
      targets: [],
      mode: "none",
      invalidMentions: [],
      message: "Belum ada akun berstatus Siap Pakai & aktif di grup ini.",
    };
  }

  if (Array.isArray(explicitIds) && explicitIds.length > 0) {
    if (explicitIds.includes("auto")) {
      const best = pickBestAccountForAuto(eligibleAccounts);
      return best
        ? { ok: true, targets: [best], mode: "auto", invalidMentions: [] }
        : { ok: false, targets: [], mode: "auto", invalidMentions: [], message: "Tidak ada akun siap." };
    }
    const idSet = new Set(explicitIds);
    const chosen = eligibleAccounts.filter((a) => idSet.has(a.id));
    if (!chosen.length) {
      return {
        ok: false,
        targets: [],
        mode: "explicit",
        invalidMentions: [],
        message: "Akun yang dipilih sedang tidak siap di grup ini.",
      };
    }
    return { ok: true, targets: chosen, mode: "explicit", invalidMentions: [] };
  }

  const { hasAll, tokens } = extractMentionTokens(text);
  if (hasAll) {
    return { ok: true, targets: [...eligibleAccounts], mode: "all", invalidMentions: [] };
  }

  // @auto smart routing: pick idle account with highest remaining quota
  if (tokens.some((t) => t.norm === "auto")) {
    const best = pickBestAccountForAuto(eligibleAccounts);
    if (best) {
      return { ok: true, targets: [best], mode: "auto", invalidMentions: [] };
    }
  }

  if (tokens.length > 0) {
    const matched = [];
    const seen = new Set();
    const invalidMentions = [];
    const notReadyMentions = [];

    for (const tokObj of tokens) {
      const tok = tokObj.norm;
      // 1. Exact handle or normalized label match first
      let hits = eligibleAccounts.filter(
        (acc) =>
          (acc.poolHandle && normalizeMentionToken(acc.poolHandle) === tok) ||
          normalizeMentionToken(acc.label) === tok
      );
      // 2. Prefix/substring match only if exact found nothing
      if (!hits.length) {
        hits = eligibleAccounts.filter((acc) => {
          const normLabel = normalizeMentionToken(acc.label);
          const normHandle = normalizeMentionToken(acc.poolHandle || "");
          return (
            (normHandle && (normHandle.startsWith(tok) || normHandle.includes(tok))) ||
            (normLabel && (normLabel.startsWith(tok) || normLabel.includes(tok)))
          );
        });
      }
      if (hits.length) {
        for (const acc of hits) {
          if (!seen.has(acc.id)) {
            seen.add(acc.id);
            matched.push(acc);
          }
        }
      } else {
        // Check if it refers to an account in the group that is not ready / disabled
        const inactiveHit = (allGroupAccounts || []).find((acc) => {
          const normLabel = normalizeMentionToken(acc.label);
          return normLabel && (normLabel === tok || normLabel.startsWith(tok));
        });
        if (inactiveHit) {
          notReadyMentions.push(`@${tokObj.raw} (${inactiveHit.label} belum siap/nonaktif)`);
        } else {
          invalidMentions.push(`@${tokObj.raw}`);
        }
      }
    }

    if (notReadyMentions.length || invalidMentions.length) {
      const parts = [];
      if (notReadyMentions.length) parts.push(`Akun belum siap di grup: ${notReadyMentions.join(", ")}`);
      if (invalidMentions.length) parts.push(`Mention tidak ditemukan di grup ini: ${invalidMentions.join(", ")}`);
      return {
        ok: false,
        targets: [],
        mode: "mention",
        invalidMentions: [...invalidMentions, ...notReadyMentions],
        message: `${parts.join(". ")}. Periksa handle @akun atau pilih dari daftar.`,
      };
    }

    return { ok: true, targets: matched, mode: "mention", invalidMentions: [] };
  }

  // No @mention: auto-route to 1 least-recently-used idle eligible account (never silently broadcast to all)
  const sorted = [...eligibleAccounts].sort((a, b) => {
    const aBusy = activeWorkers.has(a.id) ? 1 : 0;
    const bBusy = activeWorkers.has(b.id) ? 1 : 0;
    if (aBusy !== bBusy) return aBusy - bBusy;
    return String(a.lastUsedAt || "").localeCompare(String(b.lastUsedAt || ""));
  });
  return { ok: true, targets: [sorted[0]], mode: "auto", invalidMentions: [] };
}

function stripMentionsFromPrompt(text) {
  return String(text || "")
    .replace(/(^|[\s(\[.,;:])@(semua|all|everyone)\b/gi, "$1")
    .replace(/(^|[\s(\[.,;:])@[a-zA-Z0-9_-]+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildLocateComposerScript() {
  return `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const collectAll = (root, out = []) => {
      if (!root) return out;
      const nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (const el of nodes) {
        out.push(el);
        if (el.shadowRoot) collectAll(el.shadowRoot, out);
      }
      return out;
    };

    const isVisible = (el) => {
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 40 && r.height >= 16;
    };

    const scoreCandidate = (el) => {
      const tag = el.tagName;
      const role = (el.getAttribute('role') || '').toLowerCase();
      const ce = el.isContentEditable || el.getAttribute('contenteditable') === 'true';
      const isTextLike =
        tag === 'TEXTAREA' ||
        ce ||
        role === 'textbox' ||
        (tag === 'INPUT' && /^(text|search|)$/i.test(el.type || ''));
      if (!isTextLike || !isVisible(el)) return -1;

      const r = el.getBoundingClientRect();
      let score = 10;
      if (tag === 'TEXTAREA') score += 25;
      if (ce) score += 28;
      if (role === 'textbox') score += 20;
      const hint = [
        el.getAttribute('placeholder') || '',
        el.getAttribute('aria-label') || '',
        el.getAttribute('data-placeholder') || '',
        el.getAttribute('data-testid') || '',
      ].join(' ');
      if (/ask|message|prompt|tanya|kirim|chat|type|muse|create|imagine|anything|reply|balas/i.test(hint)) {
        score += 40;
      }
      // Prefer inputs located in the lower half of the viewport (typical chat composer)
      if (r.top > window.innerHeight * 0.45) score += 18;
      if (r.width >= 180) score += 12;
      // Avoid tiny search boxes in top header
      if (r.top < 80 && /search|cari/i.test(hint)) score -= 50;
      return score;
    };

    const getVideoUrls = () =>
      [...document.querySelectorAll('video, video source')]
        .map((el) => el.currentSrc || el.src || el.getAttribute('src') || '')
        .filter((u) => /^https?:\\/\\//i.test(u));

    const getVisibleBlocks = () => {
      const sels = [
        '[data-testid*="message"]',
        '[class*="message"]',
        '[class*="markdown"]',
        '[role="article"]',
        'article',
        'p',
      ];
      const texts = [];
      for (const s of sels) {
        const nodes = [...document.querySelectorAll(s)];
        if (nodes.length >= 2) {
          for (const n of nodes) {
            if (n.querySelector && n.querySelector(s)) continue;
            const t = (n.innerText || '').trim();
            if (t.length >= 2 && t.length <= 4000) texts.push(t);
          }
          if (texts.length) return texts;
        }
      }
      return [(document.body?.innerText || '').trim().slice(-3000)];
    };

    for (let attempt = 0; attempt < 25; attempt++) {
      const all = collectAll(document);
      let best = null;
      let bestScore = -1;
      for (const el of all) {
        const sc = scoreCandidate(el);
        if (sc > bestScore) {
          bestScore = sc;
          best = el;
        }
      }
      if (best && bestScore > 0) {
        best.scrollIntoView({ block: 'center', inline: 'nearest' });
        await sleep(120);
        best.focus();
        const r = best.getBoundingClientRect();
        window.__arvaActiveComposer = best;
        return {
          found: true,
          x: Math.round(r.left + Math.min(r.width * 0.5, 120)),
          y: Math.round(r.top + r.height * 0.5),
          tagName: best.tagName,
          isContentEditable: Boolean(best.isContentEditable),
          beforeVideos: getVideoUrls(),
          beforeBlocks: getVisibleBlocks(),
        };
      }
      await sleep(450);
    }
    return { found: false };
  })()`;
}

function buildVerifyAndFindSubmitScript(promptText) {
  const encoded = JSON.stringify(String(promptText || ""));
  return `(() => {
    const prompt = ${encoded};
    const el = window.__arvaActiveComposer || document.activeElement;
    let currentVal = '';
    if (el) {
      currentVal = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')
        ? String(el.value || '')
        : String(el.innerText || el.textContent || '');
    }

    // Fallback injection if native insertText didn't populate the field
    if (el && !currentVal.trim()) {
      el.focus();
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, prompt);
        else el.value = prompt;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        try { document.execCommand('insertText', false, prompt); } catch {}
        if (!(el.innerText || el.textContent || '').trim()) {
          el.textContent = prompt;
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: prompt, inputType: 'insertText' }));
        }
      }
      currentVal = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')
        ? String(el.value || '')
        : String(el.innerText || el.textContent || '');
    }

    const collectAll = (root, out = []) => {
      if (!root) return out;
      const nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (const n of nodes) {
        out.push(n);
        if (n.shadowRoot) collectAll(n.shadowRoot, out);
      }
      return out;
    };

    const isBtnEnabled = (b) => {
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const st = window.getComputedStyle(b);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = b.getBoundingClientRect();
      return r.width >= 18 && r.height >= 18;
    };

    const composerRect = el ? el.getBoundingClientRect() : null;
    const all = collectAll(document);
    let bestBtn = null;
    let bestScore = -1;

    for (const n of all) {
      const isBtn = n.tagName === 'BUTTON' || n.getAttribute('role') === 'button';
      if (!isBtn || !isBtnEnabled(n)) continue;
      const label = [
        n.getAttribute('aria-label') || '',
        n.getAttribute('title') || '',
        n.getAttribute('data-testid') || '',
        n.innerText || '',
      ].join(' ');
      let sc = 0;
      if (n.type === 'submit') sc += 30;
      if (/send|kirim|submit|generate|create|buat|render/i.test(label)) sc += 45;
      if (composerRect) {
        const br = n.getBoundingClientRect();
        const dy = Math.abs((br.top + br.height / 2) - (composerRect.top + composerRect.height / 2));
        if (dy < 80 && br.left >= composerRect.left) {
          sc += 25;
          if (n.querySelector('svg')) sc += 15;
        }
      }
      if (/cancel|batal|close|tutup|attach|upload|mic|voice|record|audio|emoji|plus|menu/i.test(label)) {
        sc -= 80;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestBtn = n;
      }
    }

    if (bestBtn && bestScore >= 30) {
      const br = bestBtn.getBoundingClientRect();
      return {
        hasText: Boolean(currentVal.trim()),
        submitBtn: {
          x: Math.round(br.left + br.width / 2),
          y: Math.round(br.top + br.height / 2),
        },
      };
    }
    return { hasText: Boolean(currentVal.trim()), submitBtn: null };
  })()`;
}

function buildCheckClearedScript() {
  return `(() => {
    const el = window.__arvaActiveComposer || document.activeElement;
    if (!el) return true;
    const val = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')
      ? String(el.value || '')
      : String(el.innerText || el.textContent || '');
    return !val.trim();
  })()`;
}

function buildPollReplyScript(promptText, beforeVideos) {
  const encodedPrompt = JSON.stringify(String(promptText || ""));
  const encodedVideos = JSON.stringify(beforeVideos || []);
  return `(async () => {
    const prompt = ${encodedPrompt};
    const beforeVideos = new Set(${encodedVideos});
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const promptNorm = norm(prompt);

    const getVideoUrls = () =>
      [...document.querySelectorAll('video, video source')]
        .map((el) => el.currentSrc || el.src || el.getAttribute('src') || '')
        .filter((u) => /^https?:\\/\\//i.test(u));

    const getComposerTop = () => {
      const comp = window.__arvaActiveComposer || document.querySelector('textarea, [contenteditable="true"]');
      if (comp && typeof comp.getBoundingClientRect === 'function') {
        const r = comp.getBoundingClientRect();
        if (r.top > 120) return r.top;
      }
      return window.innerHeight - 64;
    };

    const isVisibleEl = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 12 && r.height >= 10;
    };

    // Find the LAST visible DOM node that contains our just-sent prompt text
    const findSentPromptNode = () => {
      if (!promptNorm) return null;
      const composerTop = getComposerTop();
      const all = document.querySelectorAll('div, p, span, article, li');
      let best = null;
      for (const el of all) {
        if (!isVisibleEl(el)) continue;
        if (el.closest('textarea, input, [contenteditable="true"], button, nav, header')) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom > composerTop - 2) continue;
        const txt = norm(el.innerText || '');
        if (!txt) continue;
        const cleaned = norm(txt.replace(/^(you|anda|me)\\s*:/i, ''));
        if (cleaned === promptNorm || (promptNorm.length >= 10 && cleaned.includes(promptNorm) && cleaned.length <= promptNorm.length + 24)) {
          // Prefer the deepest/latest matching node in DOM order
          best = el;
        }
      }
      return best;
    };

    const readReplyAfterPrompt = (promptNode) => {
      if (!promptNode) return '';
      const pr = promptNode.getBoundingClientRect();
      const composerTop = getComposerTop();
      const all = document.querySelectorAll('div, p, span, article, li');
      const found = [];

      for (const el of all) {
        if (el === promptNode) continue;
        if (promptNode.contains(el) || el.contains(promptNode)) continue;
        // Must strictly follow promptNode in DOM order
        const pos = promptNode.compareDocumentPosition(el);
        if (!(pos & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        if (!isVisibleEl(el)) continue;
        if (el.closest('textarea, input, [contenteditable="true"], button, nav, header, footer')) continue;

        const r = el.getBoundingClientRect();
        // Must be visually below the sent prompt and above the chat input
        if (r.top < pr.bottom - 6) continue;
        if (r.bottom > composerTop - 4) continue;
        // Must be left-aligned (AI bubble), not right-aligned user bubble
        if (r.left > window.innerWidth * 0.32) continue;

        const raw = (el.innerText || '').trim();
        if (raw.length < 2 || raw.length > 4000) continue;
        if (/^(you|anda|me)\\s*:/i.test(raw)) continue;
        if (/^(\\.{1,3}|typing\\.*|mengetik\\.*|message)$/i.test(raw)) continue;
        const cleaned = norm(raw);
        if (cleaned === promptNorm) continue;

        // Skip wrapper containers that have a direct/descendant child with the exact same text
        let hasSameTextChild = false;
        for (const ch of el.children || []) {
          if (norm(ch.innerText || '') === cleaned) {
            hasSameTextChild = true;
            break;
          }
        }
        if (hasSameTextChild) continue;

        found.push({ el, text: raw, top: r.top });
      }

      if (!found.length) return '';

      // Keep only top-level reply blocks (drop nodes that are descendants of another kept node)
      const topBlocks = found.filter(
        (item) => !found.some((other) => other !== item && other.el.contains(item.el))
      );

      // Deduplicate identical consecutive texts & join
      const uniqueTexts = [];
      for (const b of topBlocks) {
        const clean = b.text
          .replace(/^(assistant|muse|ai)\\s*:\\s*/i, '')
          .replace(/\\n{3,}/g, '\\n\\n')
          .trim();
        if (clean && !uniqueTexts.includes(clean)) {
          uniqueTexts.push(clean);
        }
      }
      return uniqueTexts.join('\\n\\n').trim();
    };

    let bestReply = '';
    let newVideoUrl = '';
    let stableTicks = 0;

    for (let tick = 0; tick < 56; tick++) {
      await sleep(750);
      const curVideos = getVideoUrls();
      for (const v of curVideos) {
        if (!beforeVideos.has(v)) {
          newVideoUrl = v;
          break;
        }
      }

      const promptNode = findSentPromptNode();
      const latest = readReplyAfterPrompt(promptNode);
      if (latest && latest !== bestReply) {
        bestReply = latest;
        stableTicks = 0;
      } else if (bestReply) {
        stableTicks += 1;
      }

      if ((bestReply && stableTicks >= 3) || (newVideoUrl && tick >= 4)) {
        break;
      }
    }

    return { ok: true, replyText: bestReply, videoUrl: newVideoUrl };
  })()`;
}

async function dispatchPromptViaTrustedInput(targetWin, promptText, { readReply = true } = {}) {
  const wc = targetWin?.webContents;
  if (!wc || targetWin.isDestroyed()) return { ok: false, reason: "window_destroyed" };

  // 1. Wait for SPA & locate the real visible composer (including Shadow DOM)
  const loc = await wc.executeJavaScript(buildLocateComposerScript(), true);
  if (!loc?.found) {
    return { ok: false, reason: "input_not_found" };
  }

  // 2. Trusted Chromium click at composer center so React/Lexical focus is 100% real
  try {
    wc.focus();
    wc.sendInputEvent({ type: "mouseDown", x: loc.x, y: loc.y, button: "left", clickCount: 1 });
    wc.sendInputEvent({ type: "mouseUp", x: loc.x, y: loc.y, button: "left", clickCount: 1 });
    await sleepMs(140);

    // Clear any existing draft cleanly
    wc.sendInputEvent({ type: "keyDown", keyCode: "A", modifiers: ["control"] });
    wc.sendInputEvent({ type: "keyUp", keyCode: "A", modifiers: ["control"] });
    wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" });
    wc.sendInputEvent({ type: "keyUp", keyCode: "Backspace" });
    await sleepMs(80);

    // 3. Trusted Chromium text insertion (works natively with Meta/Muse Lexical, React, Slate, textarea)
    await wc.insertText(String(promptText || ""));
    await sleepMs(350);
  } catch {
    /* fallback handled in verify script below */
  }

  // 4. Verify text landed (with fallback) & locate Send button
  const verify = await wc.executeJavaScript(buildVerifyAndFindSubmitScript(promptText), true);
  await sleepMs(200);

  let method = "enter";
  if (verify?.submitBtn) {
    wc.sendInputEvent({ type: "mouseDown", x: verify.submitBtn.x, y: verify.submitBtn.y, button: "left", clickCount: 1 });
    wc.sendInputEvent({ type: "mouseUp", x: verify.submitBtn.x, y: verify.submitBtn.y, button: "left", clickCount: 1 });
    method = "trusted_button";
    await sleepMs(350);
  }

  // 5. If composer still has text (or no button found), send trusted Enter key!
  const cleared = await wc.executeJavaScript(buildCheckClearedScript(), true).catch(() => true);
  if (!cleared || !verify?.submitBtn) {
    wc.sendInputEvent({ type: "keyDown", keyCode: "Return" });
    wc.sendInputEvent({ type: "char", keyCode: "Return" });
    wc.sendInputEvent({ type: "keyUp", keyCode: "Return" });
    method = verify?.submitBtn ? "trusted_button_and_enter" : "trusted_enter";
  }

  if (!readReply) {
    return { ok: true, method };
  }

  // 6. Poll for new reply text or video URL in the Muse session
  const poll = await wc.executeJavaScript(
    buildPollReplyScript(promptText, loc.beforeVideos, loc.beforeBlocks),
    true
  );
  return {
    ok: true,
    method,
    replyText: poll?.replyText || "",
    videoUrl: poll?.videoUrl || "",
  };
}

function downloadVideoViaSession(ses, videoUrl, account, groupId, promptText) {
  return new Promise((resolve) => {
    if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) return resolve(null);
    try {
      const vaultDir = store.ensureVaultDir();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const safeAcc = sanitizeFileName(account?.label || "muse");
      const outPath = path.join(vaultDir, `${safeAcc}_${stamp}.mp4`);
      const req = net.request({ url: videoUrl, session: ses });
      const ws = fs.createWriteStream(outPath);
      let resolved = false;
      const done = (val) => {
        if (resolved) return;
        resolved = true;
        resolve(val);
      };
      req.on("response", (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          ws.close();
          try { fs.unlinkSync(outPath); } catch {}
          return done(null);
        }
        res.on("data", (chunk) => ws.write(chunk));
        res.on("end", () => {
          ws.end(() => {
            const media = store.registerMedia({
              title: `${account?.label || "Muse"} — ${stamp.replace("T", " ")}`,
              filePath: outPath,
              accountId: account?.id || "",
              accountLabel: account?.label || "Muse",
              groupId: groupId || "grp_default",
              prompt: promptText || "",
              kind: "clip",
            });
            done(media);
          });
        });
        res.on("error", () => {
          ws.close();
          done(null);
        });
      });
      req.on("error", () => {
        ws.close();
        done(null);
      });
      req.end();
    } catch {
      resolve(null);
    }
  });
}

async function attachFilesToMuseComposer(targetWin, filePaths = []) {
  const validFiles = (Array.isArray(filePaths) ? filePaths : [])
    .map((p) => String(p || "").trim())
    .filter((p) => p && fs.existsSync(p));
  if (!validFiles.length || !targetWin || targetWin.isDestroyed()) return { ok: false, attached: 0 };

  const wc = targetWin.webContents;
  let attachedDebugger = false;
  try {
    if (!wc.debugger.isAttached()) {
      wc.debugger.attach("1.3");
      attachedDebugger = true;
    }
    const { root } = await wc.debugger.sendCommand("DOM.getDocument", { depth: -1, pierce: true });
    const { nodeId } = await wc.debugger.sendCommand("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: 'input[type="file"]',
    });
    if (!nodeId) {
      return { ok: false, attached: 0, reason: "no_file_input" };
    }
    await wc.debugger.sendCommand("DOM.setFileInputFiles", {
      nodeId,
      files: validFiles,
    });
    await new Promise((r) => setTimeout(r, 900));
    return { ok: true, attached: validFiles.length };
  } catch (err) {
    return { ok: false, attached: 0, reason: String(err?.message || err) };
  } finally {
    if (attachedDebugger) {
      try { wc.debugger.detach(); } catch {}
    }
  }
}

async function detectFollowUpOptionButtons(targetWin) {
  if (!targetWin || targetWin.isDestroyed()) return [];
  try {
    return await targetWin.webContents.executeJavaScript(`(() => {
      const isVis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 36 && r.height > 20 && r.height < 64 && s.display !== "none" && s.visibility !== "hidden";
      };
      const dangerRe = /delete|hapus|remove|logout|sign\\s*out|pay|bayar|purchase|cancel|batal|reset|settings|pengaturan|new\\s*chat|share|bagikan|copy|salin/i;
      const btns = Array.from(document.querySelectorAll('main button, [role="main"] button, article button')).filter(isVis);
      const tail = btns.slice(-6);
      const opts = [];
      for (const b of tail) {
        if (b.disabled) continue;
        const t = String(b.innerText || "").replace(/\\s+/g, " ").trim();
        if (t.length < 3 || t.length > 72 || dangerRe.test(t)) continue;
        if (/^(send|kirim|stop|berhenti|regenerate|ulang|like|dislike)$/i.test(t)) continue;
        opts.push(t);
      }
      return opts.slice(0, 4);
    })()`, true);
  } catch {
    return [];
  }
}

async function runChatReplyOnAccount({
  groupId,
  msgId,
  rawPrompt,
  skillId,
  account,
  attachments = [],
  autonomous = false,
}) {
  const cfg = store.getSettings();
  const effectiveSkillId = skillId || account.poolSkillId || "";
  const finalPrompt = store.composePromptWithSkillAndMemory(rawPrompt, effectiveSkillId, account.poolMemoryNotes || "");
  const wasAlreadyOpen = Boolean(museWindow.getOpenWindow(account.id));
  cancelWorkerHibernate(account.id);

  store.updateGroupMessage(groupId, msgId, {
    status: "thinking",
    text: "Sedang merespons di sesi Muse…",
  });

  activeWorkers.set(account.id, {
    jobId: "",
    chatGroupId: groupId,
    chatMsgId: msgId,
    accountLabel: account.label,
    prompt: finalPrompt,
    startedAt: Date.now(),
  });
  emitEvent("chat:updated", { groupId });

  try {
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const hideWorker = !cfg.showWorkerWindow;
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: hideWorker,
      reuseWithoutReload: true,
    });
    if (!openRes.ok) {
      throw new Error(openRes.message || "Gagal membuka sesi akun Muse.");
    }
    if (!wasAlreadyOpen && hideWorker) {
      hiddenByPool.add(account.id);
    }

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    attachVaultCapture(ses, account);

    const allWins = BrowserWindow.getAllWindows();
    const targetWin = allWins.find((w) => !w.isDestroyed() && w.webContents?.session === ses);
    if (!targetWin) {
      throw new Error("Jendela sesi Muse tidak ditemukan.");
    }

    if (Array.isArray(attachments) && attachments.length > 0) {
      await attachFilesToMuseComposer(targetWin, attachments);
    }

    let res = await dispatchPromptViaTrustedInput(targetWin, finalPrompt, { readReply: true });
    let autoTurns = 0;

    // Fase 3: Autonomous Option Follow-Up (up to 4 safe turns when autonomous=true)
    if (res?.ok && autonomous) {
      while (autoTurns < 4) {
        const opts = await detectFollowUpOptionButtons(targetWin);
        if (!opts || opts.length < 2) break;
        const chosenOpt = opts[0];
        autoTurns += 1;
        store.updateGroupMessage(groupId, msgId, {
          status: "thinking",
          text: `Mode otonom (putaran ${autoTurns}/4): melanjutkan pilihan "${chosenOpt}"…`,
        });
        const followRes = await dispatchPromptViaTrustedInput(
          targetWin,
          `Lanjutkan dengan pilihan: ${chosenOpt}`,
          { readReply: true }
        );
        if (!followRes?.ok) break;
        res = followRes;
      }
    }

    if (!res?.ok) {
      store.updateGroupMessage(groupId, msgId, {
        status: "done",
        text: `Sesi ${account.label} sudah terbuka, namun kolom chat Muse belum terdeteksi (pastikan akun sudah login di jendela Muse).`,
      });
    } else {
      let media = null;
      if (res.videoUrl) {
        media = await downloadVideoViaSession(ses, res.videoUrl, account, groupId, finalPrompt);
      }
      const replyText = res.replyText
        ? res.replyText
        : media
          ? `Video selesai dibuat oleh ${account.label} dan sudah tersimpan ke Media Vault.`
          : `Instruksi sudah dikirim ke ${account.label}. Jika Muse sedang merender video/jawaban panjang, hasilnya akan otomatis masuk ke Media Vault saat diunduh.`;

      store.updateGroupMessage(groupId, msgId, {
        status: "done",
        text: replyText,
        ...(media ? { mediaId: media.id, mediaPath: media.filePath } : {}),
      });
    }
    store.setPoolMember(account.id, { lastUsedAt: new Date().toISOString() });
  } catch (err) {
    store.updateGroupMessage(groupId, msgId, {
      status: "error",
      text: `Gagal merespons: ${String(err?.message || err)}`,
    });
  } finally {
    activeWorkers.delete(account.id);
    const finNow = Date.now();
    lastAccountFinish.set(account.id, finNow);
    lastClusterFinish.set(clusterKeyFor(account), finNow);
    scheduleWorkerHibernate(account.id);
    emitEvent("chat:updated", { groupId });
    pumpChatQueue();
  }
}

function pumpChatQueue() {
  if (!chatTaskQueue.length) return;
  const cfg = store.getSettings();
  const limit = getEffectiveConcurrency(cfg);

  let idx = 0;
  while (idx < chatTaskQueue.length && activeWorkers.size < limit) {
    const task = chatTaskQueue[idx];
    if (activeWorkers.has(task.account.id)) {
      idx += 1;
      continue;
    }
    chatTaskQueue.splice(idx, 1);
    void runChatReplyOnAccount(task);
  }
}

function sendGroupChatMessage({
  groupId = "grp_default",
  text = "",
  targetAccountIds = [],
  skillId = "",
  retryMsgId = "",
  attachments = [],
  autonomous = false,
} = {}) {
  const cleanText = String(text || "").trim();
  if (!cleanText) {
    return { ok: false, message: "Tulis pesan atau instruksi terlebih dahulu." };
  }
  if (!proxy.isConnected()) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar akun Muse di grup bisa merespons.",
    };
  }
  const full = store.getFullState(accounts.listUsableAccounts());
  const allInGroup = full.poolAccounts.filter((a) => a.poolGroupId === groupId);
  const eligible = allInGroup.filter((a) => a.poolEligible);
  if (!eligible.length) {
    return {
      ok: false,
      message: "Belum ada akun berstatus Siap Pakai & aktif di grup ini. Aktifkan minimal 1 akun di panel kiri.",
    };
  }

  const resolved = resolveMentionedTargets(cleanText, eligible, targetAccountIds, allInGroup);
  if (!resolved.ok || !resolved.targets.length) {
    return {
      ok: false,
      message: resolved.message || "Target akun untuk pesan ini tidak ditemukan atau belum siap.",
    };
  }

  const targets = resolved.targets;
  const promptBody = stripMentionsFromPrompt(cleanText) || cleanText;

  // Safe single-account retry path: update the existing failed Muse bubble without resending to other accounts
  if (retryMsgId && targets.length === 1) {
    const acc = targets[0];
    const updated = store.updateGroupMessage(groupId, retryMsgId, {
      status: "thinking",
      text: "Mencoba ulang di sesi Muse…",
      originalPrompt: promptBody,
    });
    if (updated) {
      chatTaskQueue.push({
        groupId,
        msgId: retryMsgId,
        rawPrompt: promptBody,
        skillId,
        account: acc,
        attachments,
        autonomous,
      });
      pumpChatQueue();
      emitEvent("chat:updated", { groupId });
      return {
        ok: true,
        retried: true,
        calledCount: 1,
        message: `Mencoba ulang hanya untuk ${acc.label}…`,
      };
    }
  }

  // 1. Save User bubble immediately
  const userMsg = store.addGroupMessage(groupId, {
    senderType: "user",
    senderId: "user",
    senderName: "Anda",
    text: cleanText,
    mentions: targets.map((t) => t.id),
    skillId,
    status: "sent",
  });

  // 2. Create live 'thinking' bubbles & enqueue via RAM-aware turn-taking queue
  const cfg = store.getSettings();
  const effLimit = getEffectiveConcurrency(cfg);
  const replyMsgs = targets.map((acc, i) => {
    const willQueue = i >= effLimit || activeWorkers.size >= effLimit;
    const m = store.addGroupMessage(groupId, {
      senderType: "muse",
      senderId: acc.id,
      senderName: acc.label,
      senderAvatar: acc.avatar || "muse",
      text: willQueue ? "Menunggu giliran (mode hemat RAM)…" : "Sedang merespons di sesi Muse…",
      originalPrompt: promptBody,
      skillId: skillId || acc.poolSkillId || "",
      status: "thinking",
    });
    chatTaskQueue.push({
      groupId,
      msgId: m.id,
      rawPrompt: promptBody,
      skillId,
      account: acc,
      attachments,
      autonomous,
    });
    return m;
  });

  pumpChatQueue();
  emitEvent("chat:updated", { groupId });
  return {
    ok: true,
    userMessage: userMsg,
    replyMessages: replyMsgs,
    calledCount: targets.length,
    mode: resolved.mode,
    message: `Memanggil ${targets.map((t) => t.label).join(", ")}…`,
  };
}

const VM_PROBE_PROMPT = [
  "Tolong cek spesifikasi virtual machine / cloud computer tempat kamu berjalan saat ini (vCPU, total RAM, sisa RAM, total disk, sisa disk, OS).",
  "Jika kamu memiliki akses terminal/shell di cloud computer kamu, jalankan perintah nproc, free -m, dan df -BG / lalu jawab HANYA dalam format 6 baris berikut tanpa penjelasan tambahan:",
  "VM_VCPU: <angka atau N/A>",
  "VM_RAM_TOTAL_GB: <angka atau N/A>",
  "VM_RAM_FREE_GB: <angka atau N/A>",
  "VM_DISK_TOTAL_GB: <angka atau N/A>",
  "VM_DISK_FREE_GB: <angka atau N/A>",
  "VM_OS: <teks singkat atau N/A>",
].join("\n");

function parseNumGb(rawVal) {
  if (!rawVal) return null;
  const s = String(rawVal).trim();
  if (!s || /^(n\/a|na|tidak|none|unknown|-+|null)$/i.test(s)) return null;
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(tb|gb|gib|mb|mib)?/i);
  if (!m) return null;
  const num = parseFloat(m[1].replace(",", "."));
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (m[2] || "gb").toLowerCase();
  if (unit === "tb") return Math.round(num * 1024 * 10) / 10;
  if (unit === "mb" || unit === "mib") return Math.round((num / 1024) * 100) / 100;
  return Math.round(num * 100) / 100;
}

function parseIntStrict(rawVal) {
  if (!rawVal) return null;
  const s = String(rawVal).trim();
  if (!s || /^(n\/a|na|tidak|none|unknown|-+|null)$/i.test(s)) return null;
  const m = s.match(/(\d+)/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 && n <= 256 ? n : null;
}

function parseVmProbeReply(replyText) {
  const raw = String(replyText || "").trim();
  const checkedAt = new Date().toISOString();
  const rawSnippet = raw.slice(0, 240);

  if (!raw) {
    return {
      status: "unavailable",
      reason: "Akun Muse belum mengembalikan respons untuk pengecekan VM.",
      rawSnippet: "",
      checkedAt,
    };
  }

  const pickLine = (key) => {
    const re = new RegExp(`^\\s*${key}\\s*[:=]\\s*(.+)$`, "im");
    const m = raw.match(re);
    return m ? m[1].trim() : "";
  };

  let vcpu = parseIntStrict(pickLine("VM_VCPU"));
  let ramTotalGb = parseNumGb(pickLine("VM_RAM_TOTAL_GB"));
  let ramFreeGb = parseNumGb(pickLine("VM_RAM_FREE_GB"));
  let diskTotalGb = parseNumGb(pickLine("VM_DISK_TOTAL_GB"));
  let diskFreeGb = parseNumGb(pickLine("VM_DISK_FREE_GB"));
  let osName = pickLine("VM_OS");
  if (/^(n\/a|na|tidak|none|unknown|-+|null)$/i.test(osName)) osName = "";

  // Natural-language fallback if Muse answered in prose instead of strict template
  if (vcpu === null) {
    const m = raw.match(/(\d{1,3})\s*(?:v?cpus?|cores?|core\s+cpu)/i);
    if (m) vcpu = parseIntStrict(m[1]);
  }
  if (ramTotalGb === null) {
    const m = raw.match(/(?:total\s+ram|ram\s+total|memory|memori|ram)\s*[:\-]?\s*(\d+(?:[.,]\d+)?\s*(?:tb|gb|gib|mb|mib))/i);
    if (m) ramTotalGb = parseNumGb(m[1]);
  }
  if (diskTotalGb === null) {
    const m = raw.match(/(?:total\s+disk|disk\s+total|storage|penyimpanan|disk)\s*[:\-]?\s*(\d+(?:[.,]\d+)?\s*(?:tb|gb|gib|mb|mib))/i);
    if (m) diskTotalGb = parseNumGb(m[1]);
  }

  const hasAnyMetric = vcpu !== null || ramTotalGb !== null || diskTotalGb !== null;
  if (!hasAnyMetric) {
    return {
      status: "unavailable",
      reason: "Muse tidak mengekspos info hardware VM untuk akun ini.",
      vcpu: null,
      ramTotalGb: null,
      ramFreeGb: null,
      diskTotalGb: null,
      diskFreeGb: null,
      osName: osName.slice(0, 60),
      rawSnippet,
      checkedAt,
    };
  }

  return {
    status: "verified",
    reason: "Spesifikasi VM terbaca langsung dari sesi Muse.",
    vcpu,
    ramTotalGb,
    ramFreeGb,
    diskTotalGb,
    diskFreeGb,
    osName: osName.slice(0, 60),
    rawSnippet,
    checkedAt,
  };
}

async function probeAccountVmCapacity(accountId) {
  const all = accounts.listUsableAccounts();
  const account = all.find((a) => a.id === accountId);
  if (!account) {
    return { ok: false, message: "Akun tidak ditemukan." };
  }
  if (!proxy.isConnected()) {
    return { ok: false, message: "Hubungkan koneksi VPS terlebih dahulu sebelum cek VM akun." };
  }
  if (account.status !== "ready") {
    return {
      ok: false,
      message: `Akun ${account.label} berstatus "${account.status}". Pastikan sudah Siap Pakai (Live) terlebih dahulu.`,
    };
  }
  if (activeWorkers.has(account.id)) {
    return { ok: false, message: `Akun ${account.label} sedang sibuk memproses tugas lain.` };
  }

  const wasAlreadyOpen = Boolean(museWindow.getOpenWindow(account.id));
  cancelWorkerHibernate(account.id);
  activeWorkers.set(account.id, {
    jobId: "vm_probe",
    accountLabel: account.label,
    prompt: "Cek kapasitas Cloud VM",
    startedAt: Date.now(),
  });

  try {
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: true,
      reuseWithoutReload: true,
    });
    if (!openRes?.ok) {
      return { ok: false, message: openRes?.message || "Gagal membuka sesi akun Muse." };
    }
    if (!wasAlreadyOpen) {
      hiddenByPool.add(account.id);
    }

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    const targetWin = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents?.session === ses
    );
    if (!targetWin) {
      return { ok: false, message: "Jendela sesi Muse tidak ditemukan." };
    }

    const res = await dispatchPromptViaTrustedInput(targetWin, VM_PROBE_PROMPT, { readReply: true });
    if (!res?.ok) {
      return {
        ok: false,
        message: `Kolom chat ${account.label} belum terdeteksi. Pastikan akun sudah login aktif di Muse.`,
      };
    }

    const vmInfo = parseVmProbeReply(res.replyText);
    accounts.updateAccount(account.id, { vmInfo });
    return {
      ok: true,
      vmInfo,
      message:
        vmInfo.status === "verified"
          ? `Kapasitas VM ${account.label} berhasil dibaca.`
          : `${account.label}: ${vmInfo.reason}`,
    };
  } catch (err) {
    return { ok: false, message: `Gagal cek VM ${account.label}: ${String(err?.message || err)}` };
  } finally {
    activeWorkers.delete(account.id);
    const finNow = Date.now();
    lastAccountFinish.set(account.id, finNow);
    lastClusterFinish.set(clusterKeyFor(account), finNow);
    scheduleWorkerHibernate(account.id);
  }
}

const USAGE_CACHE_MS = 60 * 60 * 1000;

function getBusyAccountIds() {
  return [...activeWorkers.keys()];
}

function parseUsageSnapshot(rawInput) {
  const checkedAt = new Date().toISOString();
  const isObj = rawInput && typeof rawInput === "object";
  const txt = String(isObj ? rawInput.text || "" : rawInput || "").replace(/\s+/g, " ").trim();
  const loggedIn = isObj ? Boolean(rawInput.loggedIn) : Boolean(txt);
  const loginWall = isObj ? Boolean(rawInput.loginWall) : false;
  const progressPct = isObj && typeof rawInput.progressPct === "number" ? rawInput.progressPct : null;

  if (loginWall && !loggedIn) {
    return {
      status: "unavailable",
      percentRemaining: null,
      remainingText: "",
      resetText: "",
      reason: "Sesi akun Muse perlu login ulang. Buka jendela Muse akun ini terlebih dahulu.",
      checkedAt,
    };
  }

  let percentRemaining = null;
  let remainingText = "";
  let resetText = "";

  // Match percentage like "85% left", "85% remaining", "85% tersisa", or "15% used" / "15% terpakai"
  const remPct = /(\d{1,3})\s*%\s*(?:left|remaining|tersisa|sisa)/i.exec(txt);
  const usedPct = /(\d{1,3})\s*%\s*(?:used|terpakai|digunakan)/i.exec(txt);
  const anyPct = /(\d{1,3})\s*%/.exec(txt);

  if (remPct) {
    percentRemaining = Math.max(0, Math.min(100, Number(remPct[1])));
    remainingText = `${percentRemaining}% tersisa`;
  } else if (usedPct) {
    const used = Math.max(0, Math.min(100, Number(usedPct[1])));
    percentRemaining = 100 - used;
    remainingText = `${percentRemaining}% tersisa (${used}% terpakai)`;
  } else if (anyPct) {
    const p = Math.max(0, Math.min(100, Number(anyPct[1])));
    percentRemaining = /used|terpakai|digunakan/i.test(txt) ? 100 - p : p;
    remainingText = `${percentRemaining}% tersisa`;
  } else if (progressPct !== null && Number.isFinite(progressPct)) {
    const clamped = Math.max(0, Math.min(100, Math.round(progressPct)));
    percentRemaining = /used|terpakai|digunakan/i.test(txt) ? 100 - clamped : clamped;
    remainingText = `${percentRemaining}% tersisa`;
  }

  // Match fraction like "420 / 500", "1.2K / 5K tokens", "120 of 200"
  const frac = /([\d.,]+\s*[kKmM]?)\s*(?:\/|of|dari)\s*([\d.,]+\s*[kKmM]?)(?:\s*(?:tokens?|credits?|messages?|pesan|kredit|generations?))?/i.exec(txt);
  if (frac) {
    const numStr = `${frac[1].trim()} / ${frac[2].trim()}`;
    remainingText = remainingText ? `${remainingText} (${numStr})` : numStr;
  }

  // Match standalone credits/tokens/unlimited mention
  if (!remainingText) {
    const creditMatch = /(\d[\d.,]*\s*[kKmM]?)\s*(?:credits?|kredit|tokens?|messages?\s*left|generations?\s*left)/i.exec(txt);
    if (creditMatch) {
      remainingText = creditMatch[0].trim();
    } else if (/\b(unlimited|tanpa batas)\b/i.test(txt)) {
      percentRemaining = 100;
      remainingText = "Unlimited / Tanpa batas";
    }
  }

  const resetMatch = /(?:resets?|renews?|diperbarui|reset)\s*(?:in|on|at|dalam|pada)?\s*([a-z0-9:,.\- ]{3,32})/i.exec(txt);
  if (resetMatch) {
    resetText = resetMatch[0].trim();
  }

  if (percentRemaining !== null || remainingText) {
    return {
      status: percentRemaining !== null ? "verified" : "partial",
      percentRemaining,
      remainingText: remainingText || "Terbaca",
      resetText,
      reason: "",
      checkedAt,
    };
  }

  if (loggedIn) {
    return {
      status: "partial",
      percentRemaining: null,
      remainingText: "Sesi aktif · Tanpa angka batas tampil",
      resetText: "",
      reason: "",
      checkedAt,
    };
  }

  return {
    status: "unavailable",
    percentRemaining: null,
    remainingText: "",
    resetText: "",
    reason: "Halaman Muse belum menampilkan status sesi atau kuota. Coba buka jendela Muse akun ini lalu cek ulang.",
    checkedAt,
  };
}

async function probeAccountUsage(accountId, { force = false } = {}) {
  const all = accounts.listUsableAccounts();
  const account = all.find((a) => a.id === accountId);
  if (!account) {
    return { ok: false, message: "Akun tidak ditemukan." };
  }
  if (!proxy.isAccountNetworkReady(account)) {
    return { ok: false, message: "Hubungkan koneksi VPS terlebih dahulu sebelum cek kuota/token." };
  }
  if (account.status !== "ready") {
    return {
      ok: false,
      message: `Akun ${account.label} belum Siap Pakai (Live).`,
    };
  }
  if (!force && account.usageInfo?.checkedAt && account.usageInfo.status === "verified") {
    const ageMs = Date.now() - new Date(account.usageInfo.checkedAt).getTime();
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < USAGE_CACHE_MS) {
      return {
        ok: true,
        cached: true,
        usageInfo: account.usageInfo,
        message: `Menggunakan hasil kuota terakhir ${account.label} (< 1 jam).`,
      };
    }
  }
  if (activeWorkers.has(account.id)) {
    return { ok: false, message: `Akun ${account.label} sedang sibuk memproses tugas lain.` };
  }

  const wasAlreadyOpen = Boolean(museWindow.getOpenWindow(account.id));
  cancelWorkerHibernate(account.id);
  activeWorkers.set(account.id, {
    jobId: "usage_probe",
    accountLabel: account.label,
    prompt: "Cek sisa kuota / token Muse",
    startedAt: Date.now(),
  });
  emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });

  try {
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: true,
      reuseWithoutReload: true,
    });
    if (!openRes?.ok) {
      return { ok: false, message: openRes?.message || "Gagal membuka sesi akun Muse." };
    }
    if (!wasAlreadyOpen) {
      hiddenByPool.add(account.id);
    }

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    const targetWin = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents?.session === ses
    );
    if (!targetWin) {
      return { ok: false, message: "Jendela sesi Muse tidak ditemukan." };
    }

    const rawUsage = await targetWin.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const isVisible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
      };
      const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();

      const queryAllDeep = (selector) => {
        const out = [];
        const walk = (root) => {
          if (!root) return;
          try { out.push(...root.querySelectorAll(selector)); } catch {}
          for (const el of root.querySelectorAll ? root.querySelectorAll("*") : []) {
            if (el.shadowRoot) walk(el.shadowRoot);
          }
        };
        walk(document);
        return out;
      };

      // Wait up to 4.5s for Muse SPA to finish initial hydration
      for (let i = 0; i < 15; i += 1) {
        const bodyLen = clean(document.body?.innerText || "").length;
        if (document.readyState === "complete" && bodyLen > 20) break;
        await wait(300);
      }

      const detectSessionState = () => {
        const bodyTxt = clean(document.body?.innerText || "");
        const hasComposer = queryAllDeep('textarea, [contenteditable="true"], [role="textbox"]').some(isVisible);
        const hasLoginForm = /\\b(sign in|log in|continue with email|enter your email|verify your email|get started with muse)\\b/i.test(bodyTxt) && !hasComposer;
        return { loggedIn: hasComposer || (bodyTxt.length > 40 && !hasLoginForm), loginWall: hasLoginForm };
      };

      const findUsageBox = () => {
        const containers = queryAllDeep('[role="dialog"], [aria-modal="true"], [role="menu"], [role="tabpanel"], aside, section, main, nav, footer, header').filter(isVisible);
        for (const box of containers) {
          const t = clean(box.innerText);
          const hasKw = /\\b(usage|penggunaan|token|credits?|kredit|kuota|quota|limit|batas|remaining|tersisa|messages?\\s*left|unlimited)\\b/i.test(t);
          const hasNum = /\\d+\\s*%/.test(t) || /\\d+\\s*(?:\\/|of|dari)\\s*\\d+/i.test(t) || /\\d+\\s*(?:credits?|kredit|tokens?|messages?\\s*left)/i.test(t) || /\\b(unlimited|tanpa batas)\\b/i.test(t);
          if (hasKw && hasNum) {
            return { text: t.slice(0, 900), progressPct: null };
          }
        }
        // Check ARIA progressbars with usage/quota context
        const bars = queryAllDeep('[role="progressbar"]').filter(isVisible);
        for (const bar of bars) {
          const now = Number(bar.getAttribute("aria-valuenow"));
          const max = Number(bar.getAttribute("aria-valuemax")) || 100;
          const parentTxt = clean(bar.closest('section, aside, [role="dialog"], div')?.innerText || bar.getAttribute("aria-label") || "");
          if (Number.isFinite(now) && max > 0 && /\\b(usage|penggunaan|token|credits?|kuota|quota|limit|batas)\\b/i.test(parentTxt)) {
            return { text: parentTxt.slice(0, 600), progressPct: (now / max) * 100 };
          }
        }
        return null;
      };

      let found = findUsageBox();
      let openedSettings = false;
      if (!found) {
        const clickables = queryAllDeep('button, [role="button"], a').filter(isVisible);
        const settingsBtn = clickables.find((el) => {
          const lbl = clean(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText);
          return /^(settings|pengaturan|account|akun|profile|profil|usage|penggunaan|billing|plan)$/i.test(lbl) || /settings|pengaturan|usage|penggunaan|account settings|profile/i.test(lbl);
        });
        if (settingsBtn) {
          settingsBtn.click();
          openedSettings = true;
          await wait(900);
          const subClickables = queryAllDeep('button, [role="tab"], [role="menuitem"], a').filter(isVisible);
          const usageTab = subClickables.find((el) => {
            return /\\b(usage|penggunaan|billing|plan|quota|kuota|token|credits?|limits?|subscription)\\b/i.test(clean(el.innerText || el.getAttribute("aria-label")));
          });
          if (usageTab) {
            usageTab.click();
            await wait(900);
          }
          found = findUsageBox();
        }
      }

      const sess = detectSessionState();
      if (openedSettings) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      }
      return {
        text: found?.text || "",
        progressPct: found?.progressPct ?? null,
        loggedIn: sess.loggedIn,
        loginWall: sess.loginWall,
      };
    })()`, true);

    const usageInfo = parseUsageSnapshot(rawUsage);
    accounts.updateAccount(account.id, { usageInfo });
    return {
      ok: true,
      usageInfo,
      message:
        usageInfo.status === "verified" || usageInfo.status === "partial"
          ? `Kuota ${account.label}: ${usageInfo.remainingText}`
          : `${account.label}: ${usageInfo.reason}`,
    };
  } catch (err) {
    return { ok: false, message: `Gagal cek kuota ${account.label}: ${String(err?.message || err)}` };
  } finally {
    activeWorkers.delete(account.id);
    const finNow = Date.now();
    lastAccountFinish.set(account.id, finNow);
    lastClusterFinish.set(clusterKeyFor(account), finNow);
    emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });
    scheduleWorkerHibernate(account.id);
  }
}

const REFERRAL_CACHE_MS = 30 * 60 * 1000;

const REFERRAL_PROBE_SCRIPT = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isVisible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
  };
  const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();
  const queryAllDeep = (selector) => {
    const out = [];
    const walk = (root) => {
      if (!root) return;
      try { out.push(...root.querySelectorAll(selector)); } catch {}
      for (const el of root.querySelectorAll ? root.querySelectorAll("*") : []) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return out;
  };

  for (let i = 0; i < 12; i += 1) {
    if (document.readyState === "complete" && clean(document.body?.innerText || "").length > 20) break;
    await wait(250);
  }

  const detectSessionState = () => {
    const bodyTxt = clean(document.body?.innerText || "");
    const hasComposer = queryAllDeep('textarea, [contenteditable="true"], [role="textbox"]').some(isVisible);
    const hasLoginForm = /\\b(sign in|log in|continue with email|enter your email|verify your email|get started with muse)\\b/i.test(bodyTxt) && !hasComposer;
    return { loggedIn: hasComposer || (bodyTxt.length > 40 && !hasLoginForm), loginWall: hasLoginForm };
  };

  const scanReferral = () => {
    let foundLink = "";
    let foundCode = "";
    let foundText = "";

    // 1. Cari modal/container "Invite friends" / "Copy referral link" / "uses left" (UI resmi muse.ai)
    const dialogs = queryAllDeep('[role="dialog"], [aria-modal="true"], [data-radix-popper-content-wrapper], div').filter(isVisible);
    const inviteModal = dialogs.find((box) => {
      const t = clean(box.innerText);
      if (!t || t.length > 1600) return false;
      return (
        /invite\\s+friends|undang\\s+teman/i.test(t) &&
        (/copy\\s+referral\\s+link|salin\\s+tautan|redeem\\s+your\\s+code|uses?\\s+left/i.test(t))
      );
    });

    if (inviteModal) {
      foundText = clean(inviteModal.innerText).slice(0, 1200);
      // Cari elemen yang hanya berisi kode pendek seperti "BSH884" (5-12 huruf besar/angka)
      const nodes = [...inviteModal.querySelectorAll("button, div, span, p, code, input")].filter(isVisible);
      for (const el of nodes) {
        if (el.children.length > 1) continue;
        const val = clean(el.value || el.innerText || "");
        if (/^[A-Z0-9]{5,12}$/.test(val) && /[A-Z]/.test(val) && /[0-9]/.test(val)) {
          foundCode = val;
          break;
        }
      }
      if (!foundCode) {
        for (const el of nodes) {
          if (el.children.length > 1) continue;
          const val = clean(el.value || el.innerText || "");
          if (/^[A-Z0-9]{5,12}$/.test(val)) {
            foundCode = val;
            break;
          }
        }
      }
      const linkEl = nodes.find((el) => {
        const v = clean(el.value || el.getAttribute("href") || "");
        return /https?:\\/\\/[a-z0-9.-]*muse\\.ai\\/[^\\s"'<>]+/i.test(v);
      });
      if (linkEl) foundLink = clean(linkEl.value || linkEl.getAttribute("href") || "");
    }

    // 2. Fallback: cek input/link referral umum
    if (!foundCode && !foundLink) {
      const inputs = queryAllDeep('input, textarea, a[href], code, [data-referral], [data-invite]').filter(isVisible);
      for (const el of inputs) {
        const val = clean(el.value || el.getAttribute("href") || el.innerText || "");
        if (!val) continue;
        const urlMatch = val.match(/https?:\\/\\/[a-z0-9.-]*muse\\.ai\\/[^\\s"'<>]*(?:ref|referral|invite|r\\/|i\\/)[^\\s"'<>]*/i);
        if (urlMatch) {
          foundLink = urlMatch[0];
          const nearBox = el.closest('[role="dialog"], [aria-modal="true"], section, main, aside, div');
          foundText = clean(nearBox?.innerText || "").slice(0, 1200);
          break;
        }
      }
    }

    // 3. Fallback: scan teks container yang menyebut kode referral
    if (!foundCode && !foundLink) {
      for (const box of dialogs) {
        const t = clean(box.innerText);
        if (!t || t.length > 2500) continue;
        if (!/\\b(referral|referrals|invite\\s+friends?|undang\\s+teman|kode\\s+referral|referral\\s+code|copy\\s+referral\\s+link)\\b/i.test(t)) continue;
        if (!foundText) foundText = t.slice(0, 1200);
        const mCode = t.match(/(?:referral\\s*code|kode\\s*referral|invite\\s*code|kode\\s*undangan)\\s*[:#\\-]?\\s*([A-Za-z0-9_-]{4,24})/i);
        if (mCode) { foundCode = mCode[1]; break; }
      }
    }

    return { link: foundLink, code: foundCode, text: foundText };
  };

  let found = scanReferral();
  let openedModal = false;

  if (!found.link && !found.code) {
    const clickables = queryAllDeep('button, [role="button"], a').filter(isVisible);
    // Prioritas 1: tombol "Invite" / "Undang" di header kanan atas Muse
    let trigger = clickables.find((el) => {
      const lbl = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"));
      return /^(invite|undang|invite\\s+friends?|undang\\s+teman|referral|refer)$/i.test(lbl);
    });
    if (!trigger) {
      trigger = clickables.find((el) => {
        const lbl = clean(el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText);
        return /\\b(invite|referral|refer|undang\\s+teman)\\b/i.test(lbl) && lbl.length <= 28;
      });
    }
    if (trigger) {
      trigger.click();
      openedModal = true;
      for (let i = 0; i < 8; i += 1) {
        await wait(250);
        found = scanReferral();
        if (found.code || found.link) break;
      }
    }
  }

  const sess = detectSessionState();
  if (openedModal) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(120);
    // Fallback jika modal butuh klik backdrop/close
    const stillOpen = queryAllDeep('[role="dialog"], [aria-modal="true"]').find((d) => isVisible(d) && /invite\\s+friends|copy\\s+referral\\s+link/i.test(clean(d.innerText)));
    if (stillOpen) {
      document.body.click();
    }
  }

  return {
    link: found.link || "",
    code: found.code || "",
    text: found.text || "",
    loggedIn: sess.loggedIn,
    loginWall: sess.loginWall,
  };
})()`;

function parseReferralSnapshot(raw) {
  const checkedAt = new Date().toISOString();
  if (!raw || raw.loginWall || raw.loggedIn === false) {
    return {
      status: "unavailable",
      code: "",
      link: "",
      count: 0,
      checkedAt,
      reason: "Akun belum login di sesi aktif. Login dulu di Chrome/Muse lalu coba deteksi lagi.",
    };
  }
  const link = String(raw.link || "").trim();
  let code = String(raw.code || "").trim();
  const text = String(raw.text || "").trim();

  if (!code && link) {
    try {
      const u = new URL(link);
      code =
        u.searchParams.get("ref") ||
        u.searchParams.get("referral") ||
        u.searchParams.get("code") ||
        u.searchParams.get("invite") ||
        "";
      if (!code) {
        const seg = u.pathname.split("/").filter(Boolean).pop() || "";
        if (seg && seg.length >= 4 && !/^(signup|register|invite|refer|referral)$/i.test(seg)) {
          code = seg;
        }
      }
    } catch {
      /* ignore */
    }
  }

  let count = 0;
  let hasCount = false;
  const countPatterns = [
    /(\d+)\s*(?:uses?\s*left|kali\s*tersisa|kuota\s*tersisa|tersisa)/i,
    /(\d+)\s*(?:referrals?|friends?\s+invited|teman\s+(?:diundang|bergabung|terdaftar)|orang\s+bergabung|invited)/i,
    /(?:total\s*referral|jumlah\s*referral|referrals?\s*count|teman\s*diundang|invited)\s*[:\-]?\s*(\d+)/i,
    /(\d+)\s*(?:\/|of|dari)\s*\d+\s*(?:referrals?|invites?|teman|uses?)/i,
  ];
  for (const re of countPatterns) {
    const m = text.match(re);
    if (m) {
      count = Math.max(0, Number(m[1]) || 0);
      hasCount = true;
      break;
    }
  }

  const displayCode = code || link;
  if (displayCode) {
    return {
      status: hasCount ? "verified" : "partial",
      code: code || displayCode,
      link,
      count,
      checkedAt,
      reason: hasCount ? "" : "Kode referral ditemukan; sisa pemakaian belum tampil.",
    };
  }
  return {
    status: "unavailable",
    code: "",
    link: "",
    count: hasCount ? count : 0,
    checkedAt,
    reason: "Menu referral belum ditemukan otomatis. Buka halaman Referral di Chrome akun ini lalu klik Deteksi ulang.",
  };
}

async function probeAccountReferral(accountId, { force = false } = {}) {
  const all = accounts.listUsableAccounts();
  const account = all.find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };

  if (!force && account.referralInfo?.checkedAt && account.referralInfo.status === "verified" && account.referralCode) {
    const ageMs = Date.now() - new Date(account.referralInfo.checkedAt).getTime();
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < REFERRAL_CACHE_MS) {
      return {
        ok: true,
        cached: true,
        referralInfo: account.referralInfo,
        message: `Referral ${account.label}: ${account.referralCode} (${account.referralCount || 0} referral).`,
      };
    }
  }

  // 1. Jika akun sedang terbuka di Chrome, baca langsung dari tab Chrome via CDP pipe
  if (chromeLauncher.isActive(account.id)) {
    const cdpRes = await chromeLauncher.evalInMuseTab(account.id, REFERRAL_PROBE_SCRIPT);
    if (!cdpRes.ok) return cdpRes;
    const referralInfo = parseReferralSnapshot(cdpRes.value);
    const patch = { referralInfo };
    if (referralInfo.code || referralInfo.link) {
      patch.referralCode = referralInfo.code || referralInfo.link;
      patch.referralCount = referralInfo.count;
    }
    accounts.updateAccount(account.id, patch);
    return {
      ok: true,
      source: "chrome",
      referralInfo,
      message:
        referralInfo.link || referralInfo.code
          ? `Referral ${account.label} terdeteksi: ${referralInfo.code} (${referralInfo.count} referral).`
          : `${account.label}: ${referralInfo.reason}`,
    };
  }

  // 2. Jika tidak sedang di Chrome, coba sesi Electron terisolasi (butuh VPS aktif)
  if (!proxy.isAccountNetworkReady(account)) {
    return {
      ok: false,
      message: "Buka akun di Chrome (atau hubungkan VPS) terlebih dahulu untuk deteksi referral otomatis.",
    };
  }
  if (activeWorkers.has(account.id)) {
    return { ok: false, message: `Akun ${account.label} sedang sibuk memproses tugas lain.` };
  }

  const wasAlreadyOpen = Boolean(museWindow.getOpenWindow(account.id));
  cancelWorkerHibernate(account.id);
  activeWorkers.set(account.id, {
    jobId: "referral_probe",
    accountLabel: account.label,
    prompt: "Deteksi kode & total referral Muse",
    startedAt: Date.now(),
  });
  emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });

  try {
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: true,
      reuseWithoutReload: true,
    });
    if (!openRes?.ok) {
      return { ok: false, message: openRes?.message || "Gagal membuka sesi akun Muse." };
    }
    if (!wasAlreadyOpen) hiddenByPool.add(account.id);

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    const targetWin = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents?.session === ses
    );
    if (!targetWin) return { ok: false, message: "Jendela sesi Muse tidak ditemukan." };

    const rawRef = await targetWin.webContents.executeJavaScript(REFERRAL_PROBE_SCRIPT, true);
    const referralInfo = parseReferralSnapshot(rawRef);
    const patch = { referralInfo };
    if (referralInfo.code || referralInfo.link) {
      patch.referralCode = referralInfo.code || referralInfo.link;
      patch.referralCount = referralInfo.count;
    }
    accounts.updateAccount(account.id, patch);
    return {
      ok: true,
      source: "electron",
      referralInfo,
      message:
        referralInfo.link || referralInfo.code
          ? `Referral ${account.label} terdeteksi: ${referralInfo.code} (${referralInfo.count} referral).`
          : `${account.label}: ${referralInfo.reason}`,
    };
  } catch (err) {
    return { ok: false, message: `Gagal deteksi referral ${account.label}: ${String(err?.message || err)}` };
  } finally {
    activeWorkers.delete(account.id);
    emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });
    scheduleWorkerHibernate(account.id);
  }
}

const NETWORK_INVITE_PROBE_SCRIPT = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const isVisible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
  };
  const clean = (s) => String(s || "").replace(/\\s+/g, " ").trim();
  const queryAllDeep = (selector) => {
    const out = [];
    const walk = (root) => {
      if (!root) return;
      try { out.push(...root.querySelectorAll(selector)); } catch {}
      for (const el of root.querySelectorAll ? root.querySelectorAll("*") : []) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return out;
  };
  const extractMuseUrl = (text) => {
    const m = String(text || "").match(/https?:\\/\\/[a-z0-9.-]*muse\\.ai\\/[^\\s"'<>]+/i);
    return m ? m[0] : "";
  };

  for (let i = 0; i < 10; i += 1) {
    if (document.readyState === "complete" && clean(document.body?.innerText || "").length > 20) break;
    await wait(250);
  }

  let capturedUrl = "";
  const origWriteText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  const origExecCommand = document.execCommand?.bind(document);

  try {
    if (navigator.clipboard && origWriteText) {
      navigator.clipboard.writeText = async (txt) => {
        const u = extractMuseUrl(txt);
        if (u) capturedUrl = u;
        try { return await origWriteText(txt); } catch { return undefined; }
      };
    }
    if (origExecCommand) {
      document.execCommand = (cmd, ...rest) => {
        if (String(cmd).toLowerCase() === "copy") {
          const activeVal = document.activeElement?.value || window.getSelection?.()?.toString() || "";
          const u = extractMuseUrl(activeVal);
          if (u) capturedUrl = u;
        }
        return origExecCommand(cmd, ...rest);
      };
    }

    const scanVisibleInviteLink = () => {
      const els = queryAllDeep('input, textarea, a[href], code').filter(isVisible);
      for (const el of els) {
        const u = extractMuseUrl(el.value || el.getAttribute("href") || el.innerText || "");
        if (u && /(?:network|connect|invite|jaringan|share|join|link)/i.test(u)) return u;
      }
      return "";
    };

    const findShareConnectBtn = () => {
      const btns = queryAllDeep('button, [role="button"], a').filter(isVisible);
      return btns.find((el) => {
        const lbl = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"));
        return /bagikan\\s+tautan\\s+untuk\\s+terhubung|share\\s+(?:a\\s+)?link\\s+to\\s+connect|copy\\s+(?:network|connect|invite)\\s+link|salin\\s+tautan\\s+(?:undangan|jaringan)/i.test(lbl);
      });
    };

    // 1. Jika halaman Jaringan Muse sudah terbuka, langsung klik tombol bagikan
    let shareBtn = findShareConnectBtn();

    // 2. Jika belum terbuka, cari tombol navigasi Jaringan Muse / Muse Network (atau Settings -> Network)
    if (!shareBtn) {
      const clickables = queryAllDeep('button, [role="button"], a, [role="tab"], [role="menuitem"]').filter(isVisible);
      let netTrigger = clickables.find((el) => {
        const lbl = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"));
        return /^(jaringan\\s+muse|muse\\s+network|network|jaringan|connections|koneksi)$/i.test(lbl) || /jaringan\\s+muse|muse\\s+network/i.test(lbl);
      });
      if (netTrigger) {
        netTrigger.click();
        for (let i = 0; i < 8; i += 1) {
          await wait(300);
          shareBtn = findShareConnectBtn();
          if (shareBtn) break;
        }
      }
      // Fallback: buka menu Settings / Profile lalu cari Jaringan Muse / Muse Network
      if (!shareBtn) {
        const settingsBtn = clickables.find((el) => {
          const lbl = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"));
          return /^(settings|pengaturan|menu|more|account|akun|profile|profil)$/i.test(lbl) || /settings|pengaturan/i.test(lbl);
        });
        if (settingsBtn) {
          settingsBtn.click();
          await wait(700);
          const sub = queryAllDeep('button, [role="button"], [role="tab"], [role="menuitem"], a').filter(isVisible);
          const netItem = sub.find((el) => {
            const lbl = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"));
            return /jaringan\\s+muse|muse\\s+network|\\bnetwork\\b|\\bjaringan\\b/i.test(lbl);
          });
          if (netItem) {
            netItem.click();
            for (let i = 0; i < 8; i += 1) {
              await wait(300);
              shareBtn = findShareConnectBtn();
              if (shareBtn) break;
            }
          }
        }
      }
    }

    if (shareBtn) {
      shareBtn.click();
      for (let i = 0; i < 10; i += 1) {
        await wait(250);
        if (capturedUrl) break;
        const vis = scanVisibleInviteLink();
        if (vis) { capturedUrl = vis; break; }
      }
    }

    if (!capturedUrl) {
      capturedUrl = scanVisibleInviteLink();
    }

    return {
      ok: Boolean(capturedUrl),
      inviteUrl: capturedUrl,
      foundButton: Boolean(shareBtn),
    };
  } finally {
    if (navigator.clipboard && origWriteText) {
      try { navigator.clipboard.writeText = origWriteText; } catch {}
    }
    if (origExecCommand) {
      try { document.execCommand = origExecCommand; } catch {}
    }
  }
})()`;

async function fetchMuseNetworkInvite(accountId) {
  const acc = accounts.listUsableAccounts().find((a) => a.id === accountId);
  if (!acc) return { ok: false, message: "Akun asal tidak ditemukan." };
  if (!chromeLauncher.isActive(accountId)) {
    return {
      ok: false,
      code: "CHROME_NOT_OPEN",
      message: `Buka Chrome milik "${acc.label}" terlebih dahulu agar tautan Jaringan Muse dapat diambil otomatis.`,
    };
  }
  const cdpRes = await chromeLauncher.evalInMuseTab(accountId, NETWORK_INVITE_PROBE_SCRIPT);
  if (!cdpRes.ok) return cdpRes;
  const val = cdpRes.value || {};
  const inviteUrl = String(val.inviteUrl || "").trim();
  if (!inviteUrl) {
    return {
      ok: false,
      code: "INVITE_NOT_FOUND",
      message: val.foundButton
        ? `Tombol Bagikan tautan ditemukan di Chrome "${acc.label}", tetapi tautan belum terbaca. Coba klik Bagikan tautan sekali lalu Tempel.`
        : `Halaman Jaringan Muse belum ditemukan otomatis di Chrome "${acc.label}". Buka menu Jaringan Muse di Chrome tersebut lalu klik Ambil otomatis lagi.`,
    };
  }
  accounts.updateAccount(accountId, {
    museNetworkInviteUrl: inviteUrl,
    museNetworkInviteAt: new Date().toISOString(),
  });
  return {
    ok: true,
    inviteUrl,
    message: `Tautan Jaringan Muse "${acc.label}" berhasil diambil otomatis.`,
  };
}

const managedTaskQueue = [];
const cancelledManagedTaskIds = new Set();

function resolveAccountForManagedTask(accountSelector = "auto") {
  const full = store.getFullState(accounts.listUsableAccounts());
  const ready = full.poolAccounts.filter((a) => a.status === "ready");
  if (!ready.length) return { ok: false, message: "Belum ada akun Muse berstatus Siap Pakai (Live)." };
  const sel = String(accountSelector || "auto").trim();
  if (!sel || sel.toLowerCase() === "auto") {
    const best = pickBestAccountForAuto(ready);
    return best ? { ok: true, account: best } : { ok: false, message: "Tidak ada akun siap." };
  }
  const norm = normalizeMentionToken(sel);
  const hit = ready.find(
    (a) =>
      a.id === sel ||
      (a.poolHandle && normalizeMentionToken(a.poolHandle) === norm) ||
      normalizeMentionToken(a.label) === norm
  );
  if (!hit) {
    return { ok: false, message: `Akun "${sel}" tidak ditemukan atau belum berstatus Siap Pakai.` };
  }
  return { ok: true, account: hit };
}

function assignManagedTask({
  requestId = "",
  kind = "chat",
  prompt = "",
  account = "auto",
  skillId = "",
  attachments = [],
  autonomous = false,
  extendSteps = 0,
  sourceMediaId = "",
} = {}) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt && kind !== "extend") {
    return { ok: false, message: "Prompt tugas wajib diisi." };
  }

  // Idempotency check BEFORE creating a new task (never double-spend Muse quota!)
  if (requestId) {
    const dup = store.findManagedTaskByRequestId(requestId);
    if (dup) {
      return { ok: true, task: dup, deduplicated: true };
    }
  }

  const accRes = resolveAccountForManagedTask(account);
  if (!accRes.ok) return accRes;
  const targetAcc = accRes.account;
  if (!proxy.isAccountNetworkReady(targetAcc)) {
    return { ok: false, message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu." };
  }

  const { task, deduplicated } = store.createManagedTask({
    requestId,
    kind,
    prompt: cleanPrompt || "Perpanjang video secara halus dan konsisten dengan adegan sebelumnya.",
    accountId: targetAcc.id,
    accountLabel: targetAcc.label,
    skillId: skillId || targetAcc.poolSkillId || "",
    attachments,
    autonomous,
    extendSteps,
    sourceMediaId,
  });

  if (!deduplicated) {
    managedTaskQueue.push({ taskId: task.id, account: targetAcc });
    void pumpManagedTaskQueue();
  }
  return { ok: true, task, deduplicated };
}

function cancelManagedTask(idOrCode) {
  const task = store.getManagedTask(idOrCode);
  if (!task) return { ok: false, message: "Tugas tidak ditemukan." };
  if (["succeeded", "failed", "cancelled"].includes(task.status)) {
    return { ok: true, task, message: `Tugas ${task.taskCode} sudah selesai (${task.status}).` };
  }
  cancelledManagedTaskIds.add(task.id);
  const idx = managedTaskQueue.findIndex((q) => q.taskId === task.id);
  if (idx >= 0) managedTaskQueue.splice(idx, 1);
  const updated = store.updateManagedTask(task.id, { status: "cancelled", error: "Dibatalkan oleh pengguna/agent." });
  emitEvent("tasks:updated", { taskId: task.id });
  return { ok: true, task: updated };
}

async function pumpManagedTaskQueue() {
  if (!managedTaskQueue.length) return;
  const cfg = store.getSettings();
  const limit = getEffectiveConcurrency(cfg);
  let idx = 0;
  while (idx < managedTaskQueue.length && activeWorkers.size < limit) {
    const item = managedTaskQueue[idx];
    if (activeWorkers.has(item.account.id)) {
      idx += 1;
      continue;
    }
    managedTaskQueue.splice(idx, 1);
    void runManagedTask(item);
  }
}

async function runManagedTask({ taskId, account }) {
  const task = store.getManagedTask(taskId);
  if (!task || cancelledManagedTaskIds.has(taskId)) {
    cancelledManagedTaskIds.delete(taskId);
    return;
  }

  const cfg = store.getSettings();
  const wasAlreadyOpen = Boolean(museWindow.getOpenWindow(account.id));
  cancelWorkerHibernate(account.id);
  store.updateManagedTask(taskId, { status: "running", error: "" });
  activeWorkers.set(account.id, {
    jobId: task.taskCode,
    accountLabel: account.label,
    clusterKey: clusterKeyFor(account),
    prompt: task.prompt,
    startedAt: Date.now(),
  });
  emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });
  emitEvent("tasks:updated", { taskId });

  try {
    const portalUrl = proxy.normalizeMuseHomeUrl(proxy.loadProfile().museHomeUrl);
    const hideWorker = !cfg.showWorkerWindow;
    const openRes = await museWindow.openMuseWindow({
      account,
      portalUrl,
      hideWindow: hideWorker,
      reuseWithoutReload: true,
    });
    if (!openRes?.ok) {
      throw new Error(openRes?.message || "Gagal membuka sesi akun Muse.");
    }
    if (!wasAlreadyOpen && hideWorker) {
      hiddenByPool.add(account.id);
    }

    const ses = electronSession.fromPartition(museWindow.partitionForAccount(account));
    attachVaultCapture(ses, account);
    const targetWin = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents?.session === ses
    );
    if (!targetWin) throw new Error("Jendela sesi Muse tidak ditemukan.");

    const filesToAttach = [...(task.attachments || [])];
    if (task.kind === "extend" && task.sourceMediaId) {
      const srcMedia = store.listMedia().find((m) => m.id === task.sourceMediaId);
      if (srcMedia?.filePath && fs.existsSync(srcMedia.filePath)) {
        filesToAttach.unshift(srcMedia.filePath);
      }
    }
    if (filesToAttach.length > 0) {
      await attachFilesToMuseComposer(targetWin, filesToAttach);
    }

    const composedPrompt = store.composePromptWithSkillAndMemory(
      task.prompt,
      task.skillId,
      account.poolMemoryNotes || ""
    );

    const stepsTotal = task.kind === "extend" ? Math.max(1, Math.min(4, task.extendSteps || 1)) : 1;
    let lastReplyText = "";
    const mediaIds = [];
    const mediaPaths = [];
    let autoReplyCount = 0;

    for (let stepIdx = 0; stepIdx < stepsTotal; stepIdx += 1) {
      if (cancelledManagedTaskIds.has(taskId)) {
        store.updateManagedTask(taskId, { status: "cancelled" });
        return;
      }
      const stepPrompt =
        stepIdx === 0
          ? composedPrompt
          : `Lanjutkan dan perpanjang klip video sebelumnya secara mulus (langkah ${stepIdx + 1}/${stepsTotal}): ${task.prompt}`;

      let res = await dispatchPromptViaTrustedInput(targetWin, stepPrompt, { readReply: true });
      if (!res?.ok) {
        store.updateManagedTask(taskId, {
          status: "needs_review",
          error: "Kolom chat Muse belum terdeteksi. Periksa sesi login akun ini di Arva Nexmus.",
        });
        return;
      }

      if (task.autonomous) {
        while (autoReplyCount < 4 && !cancelledManagedTaskIds.has(taskId)) {
          const opts = await detectFollowUpOptionButtons(targetWin);
          if (!opts || opts.length < 2) break;
          autoReplyCount += 1;
          const nextRes = await dispatchPromptViaTrustedInput(
            targetWin,
            `Lanjutkan dengan pilihan: ${opts[0]}`,
            { readReply: true }
          );
          if (!nextRes?.ok) break;
          res = nextRes;
        }
      }

      if (res.replyText) lastReplyText = res.replyText;
      if (res.videoUrl) {
        const media = await downloadVideoViaSession(ses, res.videoUrl, account, "grp_default", stepPrompt);
        if (media) {
          mediaIds.push(media.id);
          mediaPaths.push(media.filePath);
        }
      }
    }

    store.updateManagedTask(taskId, {
      status: "succeeded",
      resultText: lastReplyText || "Tugas selesai diproses oleh Muse.",
      mediaIds,
      mediaPaths,
      autoReplyCount,
    });
    store.setPoolMember(account.id, { lastUsedAt: new Date().toISOString() });
  } catch (err) {
    store.updateManagedTask(taskId, {
      status: "failed",
      error: String(err?.message || err),
    });
  } finally {
    cancelledManagedTaskIds.delete(taskId);
    activeWorkers.delete(account.id);
    const finNow = Date.now();
    lastAccountFinish.set(account.id, finNow);
    lastClusterFinish.set(clusterKeyFor(account), finNow);
    emitEvent("workers_changed", { busyAccountIds: getBusyAccountIds() });
    emitEvent("tasks:updated", { taskId });
    scheduleWorkerHibernate(account.id);
    void pumpManagedTaskQueue();
  }
}

function extendVideoChain({ mediaId = "", accountId = "", directive = "", steps = 1, requestId = "" } = {}) {
  const media = mediaId ? store.listMedia().find((m) => m.id === mediaId) : null;
  const targetAccount = accountId || media?.accountId || "auto";
  const prompt =
    String(directive || "").trim() ||
    "Perpanjang video ini secara mulus dengan kontinuitas karakter, pencahayaan, dan gaya yang sama.";
  return assignManagedTask({
    requestId,
    kind: "extend",
    prompt,
    account: targetAccount,
    extendSteps: Math.max(1, Math.min(4, Number(steps) || 1)),
    sourceMediaId: media?.id || "",
  });
}

module.exports = {
  setEventSink,
  attachVaultCapture,
  getActiveWorkerStatus,
  getBusyAccountIds,
  getSystemResourceStats,
  probeAccountVmCapacity,
  probeAccountUsage,
  probeAccountReferral,
  fetchMuseNetworkInvite,
  pickBestAccountForAuto,
  assignManagedTask,
  cancelManagedTask,
  extendVideoChain,
  extractMentionTokens,
  resolveMentionedTargets,
  stripMentionsFromPrompt,
  sendGroupChatMessage,
  enqueuePrompt,
  enqueueLongVideoBatch,
  pumpQueue,
  checkFfmpeg,
  stitchClipsToLongVideo,
};
