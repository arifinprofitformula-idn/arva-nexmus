/**
 * Arva Nexmus Desktop — MusePool Orchestrator & Worker Engine
 * - Enforces strict zero-leak proxy check before waking any account worker
 * - Auto-captures downloaded videos from isolated Muse sessions directly into Media Vault
 * - Dispatches single prompts & multi-scene Long Video batches across active idle accounts in a group
 * - Stitches selected Media Vault clips into a single Long Video (.mp4) via local FFmpeg
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { BrowserWindow, session: electronSession, net } = require("electron");
const proxy = require("./proxy-core");
const accounts = require("./accounts-store");
const museWindow = require("./muse-window");
const store = require("./musepool-store");

const activeWorkers = new Map(); // accountId -> { jobId, startedAt }
const lastAccountFinish = new Map(); // accountId -> timestamp ms
const attachedSessions = new WeakSet();
let eventSink = null;
let schedulerRunning = false;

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
          const allAccs = accounts.listAccounts();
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
      note: `Mengirim prompt ke ${account.label}…`,
    });
    emitEvent("job:updated", { jobId: job.id, status: "running", accountId: account.id });

    const dispatchRes = await targetWin.webContents.executeJavaScript(
      buildPromptDispatchScript(job.finalPrompt),
      true
    );

    if (dispatchRes?.ok) {
      store.updateJob(job.id, {
        status: "completed",
        note: `Instruksi terkirim ke ${account.label} (${dispatchRes.method}). Video yang diunduh dari sesi ini akan otomatis masuk ke Media Vault.`,
        completedAt: new Date().toISOString(),
      });
    } else {
      store.updateJob(job.id, {
        status: "completed",
        note: `Sesi ${account.label} sudah terbuka (input prompt belum terdeteksi otomatis — pastikan akun sudah login, lalu tekan Generate; hasil unduhan otomatis masuk Media Vault).`,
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
    lastAccountFinish.set(account.id, Date.now());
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
    const full = store.getFullState(accounts.listAccounts());
    const queued = [...full.jobs].reverse().filter((j) => j.status === "queued");
    if (!queued.length) return;

    const now = Date.now();
    const pacingMs = (cfg.pacingDelaySec || 8) * 1000;

    for (const job of queued) {
      if (activeWorkers.size >= (cfg.maxConcurrentWorkers || 2)) break;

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
  const full = store.getFullState(accounts.listAccounts());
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
  const full = store.getFullState(accounts.listAccounts());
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

  if (tokens.length > 0) {
    const matched = [];
    const seen = new Set();
    const invalidMentions = [];
    const notReadyMentions = [];

    for (const tokObj of tokens) {
      const tok = tokObj.norm;
      // 1. Exact normalized match first
      let hits = eligibleAccounts.filter((acc) => normalizeMentionToken(acc.label) === tok);
      // 2. Prefix/substring match only if exact found nothing
      if (!hits.length) {
        hits = eligibleAccounts.filter((acc) => {
          const normLabel = normalizeMentionToken(acc.label);
          return normLabel && (normLabel.startsWith(tok) || normLabel.includes(tok));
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

function buildChatAndReadResponseScript(promptText) {
  const encoded = JSON.stringify(String(promptText || ""));
  return `(async () => {
    const prompt = ${encoded};
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
            const t = (n.innerText || '').trim();
            if (t.length >= 4 && t.length <= 4000) texts.push(t);
          }
          if (texts.length) return texts;
        }
      }
      return [(document.body?.innerText || '').trim().slice(-3000)];
    };

    const beforeVideos = new Set(getVideoUrls());
    const beforeBlocks = getVisibleBlocks();
    const beforeSig = beforeBlocks.slice(-4).join('\\n||\\n');

    let sentMethod = '';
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
        await sleep(300);
        const submitBtn =
          document.querySelector('button[type="submit"]:not([disabled])') ||
          [...document.querySelectorAll('button:not([disabled])')].find((b) =>
            /send|kirim|generate|create|buat|render|submit/i.test((b.innerText || b.getAttribute('aria-label') || ''))
          );
        if (submitBtn) {
          submitBtn.click();
          sentMethod = 'button';
        } else {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
          sentMethod = 'enter';
        }
        break;
      }
      await sleep(500);
    }

    if (!sentMethod) return { ok: false, reason: 'input_not_found' };

    // Poll up to 42s for new reply text or new video URL to appear and stabilize
    let bestReply = '';
    let newVideoUrl = '';
    let stableTicks = 0;
    const promptNorm = prompt.trim().toLowerCase();

    for (let tick = 0; tick < 56; tick++) {
      await sleep(750);
      const curVideos = getVideoUrls();
      for (const v of curVideos) {
        if (!beforeVideos.has(v)) {
          newVideoUrl = v;
          break;
        }
      }

      const curBlocks = getVisibleBlocks();
      const curSig = curBlocks.slice(-4).join('\\n||\\n');
      if (curSig !== beforeSig) {
        const candidates = curBlocks.filter((t) => {
          const low = t.toLowerCase();
          if (low === promptNorm) return false;
          if (beforeBlocks.includes(t)) return false;
          return t.length >= 2;
        });
        const latest = candidates.length ? candidates[candidates.length - 1] : '';
        if (latest && latest !== bestReply) {
          bestReply = latest;
          stableTicks = 0;
        } else if (bestReply) {
          stableTicks += 1;
        }
      }
      if ((bestReply && stableTicks >= 3) || (newVideoUrl && tick >= 4)) {
        break;
      }
    }

    return { ok: true, method: sentMethod, replyText: bestReply, videoUrl: newVideoUrl };
  })()`;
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

async function runChatReplyOnAccount({ groupId, msgId, rawPrompt, skillId, account }) {
  const cfg = store.getSettings();
  const effectiveSkillId = skillId || account.poolSkillId || "";
  const finalPrompt = store.composePromptWithSkill(rawPrompt, effectiveSkillId);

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

    const allWins = BrowserWindow.getAllWindows();
    const targetWin = allWins.find((w) => !w.isDestroyed() && w.webContents?.session === ses);
    if (!targetWin) {
      throw new Error("Jendela sesi Muse tidak ditemukan.");
    }

    const res = await targetWin.webContents.executeJavaScript(
      buildChatAndReadResponseScript(finalPrompt),
      true
    );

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
    lastAccountFinish.set(account.id, Date.now());
    emitEvent("chat:updated", { groupId });
  }
}

function sendGroupChatMessage({
  groupId = "grp_default",
  text = "",
  targetAccountIds = [],
  skillId = "",
  retryMsgId = "",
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
  const full = store.getFullState(accounts.listAccounts());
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
      void runChatReplyOnAccount({
        groupId,
        msgId: retryMsgId,
        rawPrompt: promptBody,
        skillId,
        account: acc,
      });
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

  // 2. Create live 'thinking' bubbles for every called Muse account & dispatch in parallel
  const replyMsgs = targets.map((acc) => {
    const m = store.addGroupMessage(groupId, {
      senderType: "muse",
      senderId: acc.id,
      senderName: acc.label,
      senderAvatar: acc.avatar || "muse",
      text: "Sedang merespons di sesi Muse…",
      originalPrompt: promptBody,
      skillId: skillId || acc.poolSkillId || "",
      status: "thinking",
    });
    void runChatReplyOnAccount({
      groupId,
      msgId: m.id,
      rawPrompt: promptBody,
      skillId,
      account: acc,
    });
    return m;
  });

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

module.exports = {
  setEventSink,
  attachVaultCapture,
  getActiveWorkerStatus,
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
