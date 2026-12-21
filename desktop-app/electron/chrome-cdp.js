/**
 * chrome-cdp.js — Helper murni Node (tanpa electron) untuk Launcher "Buka di Chrome".
 * - Mencari chrome.exe
 * - Klien Chrome DevTools Protocol lewat PIPE (--remote-debugging-pipe)
 * - Probe egress via SOCKS5 lokal
 * Sengaja TIDAK ada fungsi cookie: sesi tidak pernah dipindahkan antarprofil.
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
  probeEgressViaLocalSocks,
  isPortAlive,
};
