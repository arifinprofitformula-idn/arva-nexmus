/**
 * imap-otp.js — Pembaca OTP Email IMAP-over-TLS murni Node.js (Read-Only / EXAMINE INBOX).
 * - Mendukung Zoho, Gmail App Password, Outlook, Yandex, dan Custom Domain IMAP (port 993).
 * - Tidak mengubah status baca email (memakai EXAMINE + BODY.PEEK).
 * - Kredensial disimpan lokal di Arva-Nexmus-data/imap-otp-config.json (tidak dikirim ke server luar).
 */
const fs = require("fs");
const path = require("path");
const tls = require("tls");
const proxy = require("./proxy-core");

const CONFIG_FILE = path.join(proxy.APP_DIR, "imap-otp-config.json");

const PRESETS = {
  zoho: { host: "imap.zoho.com", port: 993 },
  gmail: { host: "imap.gmail.com", port: 993 },
  outlook: { host: "outlook.office365.com", port: 993 },
  yandex: { host: "imap.yandex.com", port: 993 },
};

function loadConfigRaw() {
  try {
    const data = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return {
      host: String(data.host || "").trim(),
      port: Number(data.port) || 993,
      user: String(data.user || "").trim(),
      password: String(data.password || ""),
      catchAllDomain: String(data.catchAllDomain || "").trim().toLowerCase().replace(/^@+/, ""),
    };
  } catch {
    return { host: "", port: 993, user: "", password: "", catchAllDomain: "" };
  }
}

function getSafeConfig() {
  const cfg = loadConfigRaw();
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    catchAllDomain: cfg.catchAllDomain,
    hasPassword: Boolean(cfg.password),
    presets: PRESETS,
  };
}

function saveConfig(patch = {}) {
  proxy.ensureAppDir();
  const prev = loadConfigRaw();
  const nextDomain =
    patch.catchAllDomain !== undefined
      ? String(patch.catchAllDomain || "").trim().toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9.-]/g, "").slice(0, 120)
      : prev.catchAllDomain;
  const next = {
    host: patch.host !== undefined ? String(patch.host || "").trim().slice(0, 120) : prev.host,
    port: patch.port !== undefined ? Math.max(1, Math.min(65535, Number(patch.port) || 993)) : prev.port,
    user: patch.user !== undefined ? String(patch.user || "").trim().slice(0, 200) : prev.user,
    catchAllDomain: nextDomain,
    password:
      patch.clearPassword
        ? ""
        : patch.password !== undefined && String(patch.password).length > 0
          ? String(patch.password)
          : prev.password,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
  return { ok: true, config: getSafeConfig(), message: "Pengaturan IMAP & Catch-All disimpan lokal." };
}

function imapQuote(str) {
  return `"${String(str || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function decodeQuotedPrintable(str) {
  return String(str || "")
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripHtml(str) {
  return String(str || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) || 32))
    .replace(/\s+/g, " ")
    .trim();
}

function extractOtpCode(subject, bodyText) {
  const combined = `${subject || ""} ${bodyText || ""}`;
  // Prioritas 1: angka 6 digit dekat kata kunci verifikasi/OTP/Muse/Meta
  const kwMatch = combined.match(
    /(?:code|kode|otp|verif\w*|passcode|pin|confirm\w*|login)[^0-9A-Za-z]{0,24}(\d{6})\b/i
  );
  if (kwMatch) return kwMatch[1];
  const revKw = combined.match(
    /\b(\d{6})[^0-9A-Za-z]{0,24}(?:is your|adalah kode|verification|verifikasi|otp|code|kode)/i
  );
  if (revKw) return revKw[1];
  // Prioritas 2: angka 6 digit berdiri sendiri jika email dari Muse/Meta/Google/Account
  if (/muse|meta|facebook|verif|code|otp|kode|login|sign\s*in/i.test(combined)) {
    const any6 = combined.match(/\b(\d{6})\b/);
    if (any6) return any6[1];
    const any5to8 = combined.match(/(?:code|kode|otp)[^0-9]{0,16}(\d{5,8})\b/i);
    if (any5to8) return any5to8[1];
  }
  return "";
}

function parseHeaderField(raw, name) {
  const re = new RegExp(`^${name}:\\s*(.+)$`, "im");
  const m = raw.match(re);
  return m ? m[1].trim() : "";
}

function createImapClient(host, port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true });
    let buf = "";
    let pending = null;
    let greetingDone = false;
    let tagCounter = 1;

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Timeout koneksi IMAP ke ${host}:${port}`));
    }, timeoutMs);

    const failAll = (err) => {
      clearTimeout(timer);
      if (pending) {
        const p = pending;
        pending = null;
        p.reject(err);
      } else if (!greetingDone) {
        reject(err);
      }
    };

    socket.on("error", failAll);
    socket.on("close", () => {
      if (pending) {
        const p = pending;
        pending = null;
        p.reject(new Error("Koneksi IMAP terputus."));
      }
    });

    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (!greetingDone) {
        const idx = buf.indexOf("\r\n");
        if (idx !== -1) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          greetingDone = true;
          clearTimeout(timer);
          if (!/^\*\s+OK/i.test(line)) {
            socket.destroy();
            return reject(new Error(`Respon awal IMAP tidak valid: ${line.slice(0, 80)}`));
          }
          resolve({
            command: (cmd) =>
              new Promise((resCmd, rejCmd) => {
                const tag = `A${tagCounter++}`;
                pending = { tag, resolve: resCmd, reject: rejCmd, data: "" };
                socket.write(`${tag} ${cmd}\r\n`);
              }),
            close: () => {
              try {
                socket.write(`A${tagCounter++} LOGOUT\r\n`);
                socket.end();
              } catch {}
            },
          });
        }
        return;
      }

      if (pending) {
        pending.data += buf;
        buf = "";
        const doneRe = new RegExp(`(?:^|\\r\\n)${pending.tag}\\s+(OK|NO|BAD)([^\\r\\n]*)\\r\\n`, "i");
        const m = pending.data.match(doneRe);
        if (m) {
          const p = pending;
          pending = null;
          if (m[1].toUpperCase() === "OK") {
            p.resolve(p.data);
          } else {
            p.reject(new Error(`IMAP ${m[1]}: ${(m[2] || "").trim()}`));
          }
        }
      }
    });
  });
}

async function fetchRecentOtps({ emailFilter = "", limit = 12 } = {}) {
  const cfg = loadConfigRaw();
  if (!cfg.host || !cfg.user || !cfg.password) {
    return {
      ok: false,
      items: [],
      message: "Lengkapi Host IMAP, Email/User, dan App Password terlebih dahulu.",
    };
  }

  let client;
  try {
    client = await createImapClient(cfg.host, cfg.port, 15000);
    await client.command(`LOGIN ${imapQuote(cfg.user)} ${imapQuote(cfg.password)}`);
    const examine = await client.command("EXAMINE INBOX");
    const existsMatch = examine.match(/\*\s+(\d+)\s+EXISTS/i);
    const total = existsMatch ? Number(existsMatch[1]) : 0;
    if (!total) {
      return { ok: true, items: [], message: "INBOX kosong." };
    }
    const maxFetch = Math.max(1, Math.min(20, Number(limit) || 12));
    const start = Math.max(1, total - maxFetch + 1);
    const rawFetch = await client.command(
      `FETCH ${start}:${total} (BODY.PEEK[HEADER.FIELDS (FROM TO DELIVERED-TO X-ORIGINAL-TO SUBJECT DATE)] BODY.PEEK[TEXT]<0.60000>)`
    );

    const blocks = rawFetch.split(/\*\s+\d+\s+FETCH\s+\(/i).slice(1);
    const filterLower = String(emailFilter || "").trim().toLowerCase();
    const items = [];

    for (const blk of blocks) {
      const from = parseHeaderField(blk, "From");
      const to = parseHeaderField(blk, "To");
      const deliveredTo = parseHeaderField(blk, "Delivered-To");
      const origTo = parseHeaderField(blk, "X-Original-To");
      const allRecipients = [to, deliveredTo, origTo].filter(Boolean).join(" · ");
      const subject = decodeQuotedPrintable(parseHeaderField(blk, "Subject"));
      const date = parseHeaderField(blk, "Date");
      const textIdx = blk.search(/BODY\[TEXT\]/i);
      const rawBody = textIdx !== -1 ? blk.slice(textIdx).split(/\sBODY\[HEADER\.FIELDS/i)[0] : blk;
      const fullText = stripHtml(decodeQuotedPrintable(rawBody)).replace(/^BODY\[TEXT\](?:<\d+>)?\s*\{\d+\}\s*/i, "");
      const bodyClean = fullText.slice(0, 4000);
      const otpCode = extractOtpCode(subject, bodyClean);

      if (filterLower && !`${allRecipients} ${subject} ${bodyClean}`.toLowerCase().includes(filterLower)) {
        continue;
      }
      if (!from && !subject) continue;
      items.push({
        from: from.slice(0, 120),
        to: (origTo || to || deliveredTo).slice(0, 120),
        subject: subject.slice(0, 160) || "(Tanpa subjek)",
        date: date.slice(0, 60),
        otpCode,
        snippet: bodyClean.slice(0, 160),
        text: bodyClean.slice(0, 1500),
      });
    }

    items.reverse();
    const otpCount = items.filter((x) => x.otpCode).length;
    return {
      ok: true,
      items,
      message: otpCount
        ? `Ditemukan ${otpCount} kode OTP dari ${items.length} email terbaru.`
        : `${items.length} email terbaru diperiksa (belum ada kode OTP baru).`,
    };
  } catch (err) {
    return {
      ok: false,
      items: [],
      message: `Gagal membaca IMAP: ${String(err?.message || err)}`,
    };
  } finally {
    if (client) client.close();
  }
}

/** Hanya untuk berkas pindah perangkat terenkripsi (memuat password). */
function exportConfig() {
  return loadConfigRaw();
}

/** Terapkan hanya bila IMAP di perangkat ini belum diatur. */
function importConfig(source) {
  const cur = loadConfigRaw();
  if (cur.host || cur.user || !source?.host) return false;
  saveConfig(source);
  return true;
}

module.exports = { exportConfig, importConfig, getSafeConfig, saveConfig, fetchRecentOtps, PRESETS };
