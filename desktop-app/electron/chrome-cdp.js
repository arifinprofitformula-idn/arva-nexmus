/**
 * chrome-cdp.js — Helper murni Node (tanpa electron) untuk Launcher "Buka di Chrome".
 * - Mencari chrome.exe
 * - Klien Chrome DevTools Protocol lewat PIPE (--remote-debugging-pipe)
 * - Konversi cookie Electron <-> CDP
 * - Deteksi kebocoran IP & probe egress via SOCKS5 lokal
 */
const fs = require("fs");
const net = require("net");
const path = require("path");
const { EventEmitter } = require("events");
const { execFileSync } = require("child_process");

function findChrome(overridePath = "") {
  const candidates = [];
  if (overridePath) candidates.push(overridePath);
  const pf = process.env.ProgramFiles;
  const pf86 = process.env["ProgramFiles(x86)"];
  const local = process.env.LOCALAPPDATA;
  if (pf) candidates.push(path.join(pf, "Google", "Chrome", "Application", "chrome.exe"));
  if (pf86) candidates.push(path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"));
  if (local) candidates.push(path.join(local, "Google", "Chrome", "Application", "chrome.exe"));
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  for (const hive of ["HKLM", "HKCU"]) {
    try {
      const out = execFileSync(
        "reg",
        ["query", `${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe`, "/ve"],
        { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }
      );
      const m = out.match(/REG_SZ\s+(.+)/);
      const p = m && m[1].trim();
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return "";
}

class CdpPipe extends EventEmitter {
  constructor(writable, readable) {
    super();
    this.writable = writable;
    this.readable = readable;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
    this.closed = false;
    readable.on("data", (chunk) => this._onData(chunk));
    const onEnd = () => this._onClosed();
    readable.on("close", onEnd);
    readable.on("end", onEnd);
    readable.on("error", onEnd);
    writable.on("error", () => {});
  }

  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    let idx;
    while ((idx = this.buf.indexOf(0)) !== -1) {
      const raw = this.buf.subarray(0, idx);
      this.buf = this.buf.subarray(idx + 1);
      if (!raw.length) continue;
      let msg;
      try {
        msg = JSON.parse(raw.toString("utf8"));
      } catch {
        continue;
      }
      this._dispatch(msg);
    }
  }

  _dispatch(msg) {
    if (msg.id != null && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || "CDP error"));
      else p.resolve(msg.result || {});
      return;
    }
    if (msg.method) {
      this.emit("event", msg);
      this.emit(msg.method, msg.params || {}, msg.sessionId);
    }
  }

  _onClosed() {
    if (this.closed) return;
    this.closed = true;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Koneksi CDP terputus"));
    }
    this.pending.clear();
    this.emit("disconnected");
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error("Koneksi CDP sudah tertutup"));
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
      this.pending.set(id, { resolve, reject, timer });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      try {
        this.writable.write(JSON.stringify(payload) + "\0");
      } catch (e) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(e);
      }
    });
  }
}

const SAMESITE_TO_CDP = { no_restriction: "None", lax: "Lax", strict: "Strict" };
const SAMESITE_FROM_CDP = { None: "no_restriction", Lax: "lax", Strict: "strict" };

function stripDot(d) {
  return String(d || "").replace(/^\./, "");
}

function electronCookieToCdp(c) {
  if (!c || !c.name) return null;
  if (!c.session && c.expirationDate && c.expirationDate * 1000 < Date.now()) return null;
  const p = c.path || "/";
  const out = {
    name: c.name,
    value: c.value == null ? "" : String(c.value),
    path: p,
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
  };
  if (c.hostOnly) {
    out.url = "https://" + stripDot(c.domain) + p;
  } else {
    const d = String(c.domain || "");
    out.domain = d.startsWith(".") ? d : "." + d;
  }
  const ss = SAMESITE_TO_CDP[c.sameSite];
  if (ss && !(ss === "None" && !out.secure)) out.sameSite = ss;
  if (!c.session && c.expirationDate) out.expires = c.expirationDate;
  return out;
}

function cdpCookieToElectron(c) {
  if (!c || !c.name || c.partitionKey) return null;
  const p = c.path || "/";
  const out = {
    url: "https://" + stripDot(c.domain) + p,
    name: c.name,
    value: c.value == null ? "" : String(c.value),
    path: p,
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: SAMESITE_FROM_CDP[c.sameSite] || "unspecified",
  };
  if (!c.session && c.expires > 0) out.expirationDate = c.expires;
  if (String(c.domain || "").startsWith(".")) out.domain = c.domain;
  return out;
}

function cookieKey(c) {
  return `${c.name}|${stripDot(c.domain)}|${c.path || "/"}`;
}

function hostMatches(domain, suffixes) {
  const h = stripDot(domain).toLowerCase();
  return suffixes.some((s) => h === s || h.endsWith("." + s));
}

function isLeakResponse(response) {
  if (!response) return false;
  const ip = String(response.remoteIPAddress || "").trim();
  if (!ip) return false;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "[::1]") return false;
  if (response.fromDiskCache || response.fromServiceWorker || response.fromPrefetchCache) return false;
  return /^https?:/i.test(String(response.url || ""));
}

async function probeEgressViaLocalSocks(port, timeoutMs = 12000) {
  const { SocksClient } = require("socks");
  let sock;
  try {
    const info = await SocksClient.createConnection({
      proxy: { host: "127.0.0.1", port: Number(port), type: 5 },
      destination: { host: "api.ipify.org", port: 80 },
      command: "connect",
      timeout: timeoutMs,
    });
    sock = info.socket;
    return await new Promise((resolve) => {
      let data = "";
      const t = setTimeout(() => {
        try { sock.destroy(); } catch {}
        resolve("—");
      }, timeoutMs);
      sock.on("data", (d) => (data += d.toString()));
      sock.on("error", () => { clearTimeout(t); resolve("—"); });
      sock.on("close", () => {
        clearTimeout(t);
        const body = data.split("\r\n\r\n")[1] || "";
        const ip = body.trim().split(/\s+/).pop();
        resolve(ip && /^[\d.:a-fA-F]+$/.test(ip) ? ip : "—");
      });
      sock.write("GET /?format=text HTTP/1.1\r\nHost: api.ipify.org\r\nConnection: close\r\n\r\n");
    });
  } catch {
    try { sock?.destroy(); } catch {}
    return "—";
  }
}

function isPortAlive(port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port: Number(port) });
    const done = (ok) => {
      try { s.destroy(); } catch {}
      resolve(ok);
    };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

module.exports = {
  findChrome,
  CdpPipe,
  electronCookieToCdp,
  cdpCookieToElectron,
  cookieKey,
  hostMatches,
  isLeakResponse,
  probeEgressViaLocalSocks,
  isPortAlive,
};
