/** SSH VPS → SOCKS5 lokal (sama konsep VPS-Proxy). */

const fs = require("fs");
const net = require("net");
const path = require("path");
const tls = require("tls");
const { Client } = require("ssh2");
const { SocksClient } = require("socks");

const APP_DIR =
  process.env.TERNAK_MUSE_APP_DIR ||
  path.join(__dirname, "..", "data");
const CONFIG_FILE = path.join(APP_DIR, "proxy-profile.json");
const DEFAULT_LOCAL_PORT = 1080;

let tunnelClient = null;
let tunnelServer = null;
let tunnelRunning = false;
let tunnelError = "";
let lastDialError = "";
let stopRequested = false;
let activeProfile = null;

function ensureAppDir() {
  fs.mkdirSync(APP_DIR, { recursive: true });
  return APP_DIR;
}

function normalizeMusePortalUrl(url) {
  const fallback = "https://muse.ai/join";
  if (!url || typeof url !== "string") return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (/muse\.ai\/signup/i.test(trimmed) || /www\.muse\.ai/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function normalizeMuseHomeUrl(url) {
  const fallback = "https://muse.ai/";
  if (!url || typeof url !== "string") return fallback;
  const trimmed = url.trim();
  return trimmed || fallback;
}

function defaultProfile() {
  return {
    vpsIp: "",
    sshPort: 22,
    sshUser: "root",
    sshAuth: "password",
    sshPassword: "",
    privateKeyPath: "",
    keyPassphrase: "",
    localPort: DEFAULT_LOCAL_PORT,
    museSignupUrl: "https://muse.ai/join",
    museHomeUrl: "https://muse.ai/",
    /** Blok video/audio di jendela Muse — lebih ringan, kurangi log ffmpeg. */
    /** Seperti dulu: tanpa leak guard / mode ringan; proxy opsional (RDP). */
    museSimpleMode: true,
    museLightMode: false,
    /** Preferensi jendela Muse (tersimpan bebas; saat jalan dibatasi di getMuseMaxWindows). */
    museMaxWindows: 4,
    /** Auto-tutup jendela setelah idle (menit); 0 = mati. */
    museIdleMinutes: 10,
    /** Blok buka Muse jika IP bocor / bukan VPS. */
    museLeakGuard: false,
  };
}

function museSimpleModeEnabled() {
  return true;
}

function museLightModeEnabled() {
  return false;
}

/** Batas hanya saat membuka Muse — profil boleh simpan angka apa pun. */
function getMuseMaxWindows() {
  const RUNTIME_CAP = 4;
  const n = Number(loadProfile().museMaxWindows);
  const pref = Number.isFinite(n) && n >= 1 ? Math.floor(n) : 4;
  return Math.min(RUNTIME_CAP, pref);
}

function getMuseIdleMinutes() {
  const n = Number(loadProfile().museIdleMinutes);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(120, Math.max(1, Math.floor(n)));
}

async function assertMuseLeakGuard() {
  if (!isConnected()) return null;
  const local = await getPublicIpDirect();
  const via = await getPublicIpViaProxy();
  if (via === "—") {
    return (
      "Tunnel ON tapi cek IP via SOCKS gagal. STOP → START, tombol Cek IP, baru buka Muse lagi."
    );
  }
  if (local !== "—" && via === local) {
    return (
      `Bocor IP: keluar ${via} sama dengan IP PC/Wi‑Fi — Muse tidak lewat proxy. ` +
      "Tutup Muse, STOP proxy, START lagi."
    );
  }
  return null;
}

/** Ringkasan egress saat proxy ON (bukan blokir; dipakai pesan Buka Muse). */
async function getEgressSummary() {
  if (!isConnected()) return { proxyOn: false };
  const local = await getPublicIpDirect();
  const via = await getPublicIpViaProxy();
  const geo = await getGeoViaProxy();
  const profile = loadProfile();
  const tunnel = getActiveProfile();
  const sameAsPc = local !== "—" && via !== "—" && local === via;
  const formVps = (profile.vpsIp || "").trim();
  const tunnelMismatch =
    formVps &&
    via !== "—" &&
    via !== formVps &&
    (tunnel.vpsIp || "").trim() !== formVps;
  return {
    proxyOn: true,
    local,
    via,
    geo,
    socksPort: Number(tunnel.localPort) || DEFAULT_LOCAL_PORT,
    formVpsIp: formVps,
    tunnelVpsIp: (tunnel.vpsIp || "").trim(),
    sameAsPc,
    tunnelMismatch,
    waitlistNote: geo ? museWaitlistHint(geo) : "",
  };
}

const vpsProfiles = require("./vps-profiles-store");

function loadProfile() {
  const profile = { ...defaultProfile(), ...vpsProfiles.loadMergedProfile() };
  profile.museSignupUrl = normalizeMusePortalUrl(profile.museSignupUrl);
  profile.museHomeUrl = normalizeMuseHomeUrl(profile.museHomeUrl);
  return profile;
}

function saveProfile(profile) {
  vpsProfiles.saveMergedProfile(profile);
}

function profileTunnelKey(p) {
  if (!p) return "";
  return [
    p.vpsIp || "",
    String(p.sshPort ?? 22),
    p.sshUser || "",
    p.sshAuth || "password",
    p.privateKeyPath || "",
    String(p.localPort ?? DEFAULT_LOCAL_PORT),
  ].join("|");
}

function tunnelTargetChanged(before, after) {
  return profileTunnelKey(before) !== profileTunnelKey(after);
}

function buildSshConnectConfig(profile) {
  const base = {
    host: profile.vpsIp,
    port: profile.sshPort || 22,
    username: profile.sshUser,
    readyTimeout: 20000,
    tryKeyboard: false,
    keepaliveInterval: 12000,
    keepaliveCountMax: 4,
  };

  const auth = profile.sshAuth === "privateKey" ? "privateKey" : "password";
  if (auth === "privateKey") {
    const keyPath = profile.privateKeyPath?.trim();
    if (!keyPath) throw new Error("Pilih file private key (.pem).");
    if (!fs.existsSync(keyPath)) {
      throw new Error(`Private key tidak ditemukan: ${keyPath}`);
    }
    base.privateKey = fs.readFileSync(keyPath);
    const pass = profile.keyPassphrase?.trim();
    if (pass) base.passphrase = pass;
  } else {
    if (!profile.sshPassword) throw new Error("Isi password SSH VPS.");
    base.password = profile.sshPassword;
  }
  return base;
}

function validateProfileForConnect(profile) {
  if (!profile.vpsIp) return "Isi IP VPS.";
  if (!profile.sshUser) return "Isi username SSH.";
  try {
    buildSshConnectConfig(profile);
    return "";
  } catch (e) {
    return String(e.message || e);
  }
}

function getSocksProxyOptions(profile) {
  return {
    host: "127.0.0.1",
    port: Number(profile?.localPort) || DEFAULT_LOCAL_PORT,
    type: 5,
  };
}

function getElectronProxyRules(profile) {
  if (!tunnelRunning) return null;
  const p = profile || activeProfile || loadProfile();
  const port = Number(p.localPort) || DEFAULT_LOCAL_PORT;
  return `socks5://127.0.0.1:${port}`;
}

function getActiveProfile() {
  return activeProfile || loadProfile();
}

function isConnected() {
  return tunnelRunning;
}

function getLastDialError() {
  return lastDialError || tunnelError || "";
}

function getLastError() {
  return tunnelError || lastDialError || "";
}

async function verifyRelayReady() {
  if (!tunnelRunning) return "Proxy belum aktif — klik START Proxy.";
  const port = Number(getActiveProfile().localPort) || DEFAULT_LOCAL_PORT;
  if (!(await socks5Ready("127.0.0.1", port))) {
    return (
      `SOCKS lokal 127.0.0.1:${port} tidak merespons. ` +
      "STOP Proxy, restart aplikasi, lalu START lagi."
    );
  }
  return "";
}

function portOpen(host, port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port, timeout: 1500 }, () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.on("timeout", () => {
      s.destroy();
      resolve(false);
    });
  });
}

function socks5Ready(host, port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port, timeout: 4000 });
    let buf = Buffer.alloc(0);
    const done = (ok) => {
      try {
        s.destroy();
      } catch {
        /* ignore */
      }
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 4000);
    s.on("connect", () => s.write(Buffer.from([0x05, 0x01, 0x00])));
    s.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length < 2) return;
      clearTimeout(timer);
      done(buf[0] === 0x05 && buf[1] === 0x00);
    });
    s.on("error", () => {
      clearTimeout(timer);
      done(false);
    });
    s.on("timeout", () => {
      clearTimeout(timer);
      done(false);
    });
  });
}

function parseSocksConnectRequest(req) {
  if (req.length < 4 || req[0] !== 0x05 || req[1] !== 0x01) return null;
  const atyp = req[3];
  if (atyp === 0x01) {
    if (req.length < 10) return null;
    const addr = `${req[4]}.${req[5]}.${req[6]}.${req[7]}`;
    const port = req.readUInt16BE(8);
    return { addr, port };
  }
  if (atyp === 0x03) {
    if (req.length < 5) return null;
    const n = req[4];
    if (req.length < 7 + n) return null;
    const addr = req.slice(5, 5 + n).toString();
    const port = req.readUInt16BE(5 + n);
    return { addr, port };
  }
  return null;
}

function connectRequestLength(buf) {
  if (buf.length < 4) return 0;
  const atyp = buf[3];
  if (atyp === 0x01) return buf.length >= 10 ? 10 : 0;
  if (atyp === 0x03) {
    if (buf.length < 5) return 0;
    const need = 7 + buf[4];
    return buf.length >= need ? need : 0;
  }
  return -1;
}

function handleSocksClient(clientSock, dial) {
  let stream = null;
  let buffer = Buffer.alloc(0);
  let phase = 0;

  const fail = (rep) => {
    if (rep) {
      try {
        clientSock.write(rep);
      } catch {
        /* ignore */
      }
    }
    cleanup();
  };

  const cleanup = () => {
    try {
      clientSock.destroy();
    } catch {
      /* ignore */
    }
    if (stream) {
      try {
        if (typeof stream.close === "function") stream.close();
        else stream.destroy();
      } catch {
        /* ignore */
      }
    }
  };

  clientSock.setTimeout(30000);

  const onData = (chunk) => {
    if (phase >= 2) return;
    buffer = Buffer.concat([buffer, chunk]);

    if (phase === 0) {
      if (buffer.length < 2 || buffer[0] !== 0x05) {
        fail();
        return;
      }
      const greetLen = 2 + buffer[1];
      if (buffer.length < greetLen) return;
      clientSock.write(Buffer.from([0x05, 0x00]));
      buffer = buffer.slice(greetLen);
      phase = 1;
    }

    if (phase === 1) {
      const reqLen = connectRequestLength(buffer);
      if (reqLen === 0) return;
      if (reqLen < 0) {
        fail(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        return;
      }
      const req = buffer.slice(0, reqLen);
      buffer = buffer.slice(reqLen);
      const dest = parseSocksConnectRequest(req);
      if (!dest) {
        fail();
        return;
      }
      phase = 2;
      clientSock.off("data", onData);

      Promise.resolve()
        .then(() => dial(dest))
        .then((fwd) => {
          if (!fwd) throw new Error("dial kosong");
          stream = fwd;
          const reply = Buffer.alloc(10);
          reply[0] = 0x05;
          reply[1] = 0x00;
          reply[2] = 0x00;
          reply[3] = 0x01;
          clientSock.write(reply);

          if (buffer.length) fwd.write(buffer);
          buffer = Buffer.alloc(0);

          clientSock.setTimeout(0);
          clientSock.setNoDelay(true);
          if (typeof fwd.setNoDelay === "function") fwd.setNoDelay(true);
          clientSock.resume();
          if (typeof fwd.resume === "function") fwd.resume();
          clientSock.pipe(fwd);
          fwd.pipe(clientSock);

          const onEnd = () => cleanup();
          clientSock.on("close", onEnd);
          clientSock.on("error", onEnd);
          fwd.on("close", onEnd);
          fwd.on("error", onEnd);
        })
        .catch((err) => {
          lastDialError = String(err?.message || err || "dial gagal").slice(0, 180);
          fail(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        });
    }
  };

  clientSock.on("data", onData);
  clientSock.on("error", cleanup);
  clientSock.on("timeout", cleanup);
}

function dialViaSsh(sshConn, dest) {
  return new Promise((resolve, reject) => {
    sshConn.forwardOut("127.0.0.1", 0, dest.addr, dest.port, (err, fwd) => {
      if (err || !fwd) reject(err || new Error("SSH forward gagal"));
      else resolve(fwd);
    });
  });
}

function startSocksServer(dial, port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((sock) => {
      handleSocksClient(sock, dial);
    });
    server.on("error", (err) => {
      if (err?.code === "EADDRINUSE") {
        reject(
          new Error(
            `Port SOCKS lokal ${port} sudah dipakai (VPS-Proxy lain / instance lama). ` +
              "Matikan proxy di app lain, atau ubah Port lokal SOCKS — jangan dua jalur sekaligus."
          )
        );
        return;
      }
      reject(err);
    });
    server.listen(port, "127.0.0.1", () => {
      tunnelServer = server;
      tunnelRunning = true;
      tunnelError = "";
      resolve();
    });
  });
}

async function waitLocalSocks(port) {
  for (let i = 0; i < 30; i++) {
    if (stopRequested) return "Dibatalkan.";
    if (await socks5Ready("127.0.0.1", port)) return "";
    await sleep(200);
  }
  return tunnelError || "Timeout proxy.";
}

async function connect(profile) {
  const validation = validateProfileForConnect(profile);
  if (validation) return { ok: false, message: validation };

  await disconnect({ waitMs: 1800 });

  let connectConfig;
  try {
    connectConfig = buildSshConnectConfig(profile);
  } catch (e) {
    return { ok: false, message: String(e.message || e) };
  }

  stopRequested = false;
  tunnelError = "";

  const conn = new Client();

  return new Promise((resolve) => {
    const port = profile.localPort || DEFAULT_LOCAL_PORT;

    conn
      .on("ready", async () => {
        tunnelClient = conn;
        try {
          await startSocksServer((dest) => dialViaSsh(conn, dest), port);
          const waitMsg = await waitLocalSocks(port);
          if (waitMsg) {
            resolve({ ok: false, message: waitMsg });
            return;
          }
          activeProfile = { ...profile };
          resolve({
            ok: true,
            message: `Proxy aktif → socks5://127.0.0.1:${port}`,
          });
        } catch (e) {
          tunnelError = String(e.message || e);
          resolve({ ok: false, message: tunnelError });
        }
      })
      .on("error", (err) => {
        tunnelError = String(err.message || err);
        tunnelRunning = false;
        resolve({ ok: false, message: tunnelError });
      })
      .on("close", () => {
        tunnelRunning = false;
      });

    conn.connect(connectConfig);
  });
}

function closeSshClient(client, waitMs = 2500) {
  return new Promise((resolve) => {
    if (!client) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(() => {
      try {
        client.destroy();
      } catch {
        /* ignore */
      }
      done();
    }, waitMs);
    try {
      client.once("close", () => {
        clearTimeout(timer);
        done();
      });
      client.end();
    } catch {
      clearTimeout(timer);
      try {
        client.destroy();
      } catch {
        /* ignore */
      }
      done();
    }
  });
}

async function disconnect(options = {}) {
  const waitMs = options.waitMs ?? 2500;
  stopRequested = true;
  const was = tunnelRunning;
  const server = tunnelServer;
  const client = tunnelClient;
  tunnelServer = null;
  tunnelClient = null;
  tunnelRunning = false;
  activeProfile = null;

  if (server) {
    try {
      server.close();
    } catch {
      /* ignore */
    }
  }
  if (client) {
    await closeSshClient(client, waitMs);
  }
  return {
    ok: true,
    message: was ? "Proxy dimatikan." : "Proxy sudah off.",
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function wrapSocketTls(socket, servername) {
  return new Promise((resolve, reject) => {
    const tlsSock = tls.connect({ socket, servername });
    tlsSock.once("secureConnect", () => resolve(tlsSock));
    tlsSock.once("error", reject);
  });
}

function httpGetOverSocket(socket, host, path) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const done = (err, body) => {
      socket.removeAllListeners();
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      if (err) reject(err);
      else resolve(body);
    };

    socket.setTimeout(12000, () => done(new Error("timeout")));

    socket.on("data", (buf) => chunks.push(buf));
    socket.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const splitAt = raw.indexOf("\r\n\r\n");
      const header = splitAt === -1 ? "" : raw.slice(0, splitAt);
      let body = splitAt === -1 ? raw : raw.slice(splitAt + 4);
      if (/transfer-encoding:\s*chunked/i.test(header)) {
        const m = body.match(/^[0-9a-fA-F]+\r?\n([\s\S]*?)\r?\n/);
        if (m) body = m[1];
      }
      done(null, body.trim());
    });
    socket.on("error", (e) => done(e));

    socket.write(
      `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\nUser-Agent: TernakMuse/0.1\r\n\r\n`
    );
  });
}

async function socksConnectDest(profile, destHost, destPort) {
  const { socket } = await SocksClient.createConnection({
    proxy: getSocksProxyOptions(profile),
    command: "connect",
    destination: { host: destHost, port: destPort },
    timeout: 20000,
  });
  return socket;
}

async function httpGetViaSocks(profile, host, path) {
  const attempts = [
    { port: 443, tls: true },
    { port: 80, tls: false },
  ];
  let lastErr;
  for (const { port, tls: useTls } of attempts) {
    try {
      let sock = await socksConnectDest(profile, host, port);
      if (useTls) sock = await wrapSocketTls(sock, host);
      return await httpGetOverSocket(sock, host, path);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Gagal lewat proxy.");
}

async function getGeoViaProfile(profile) {
  const parsers = [
    async () => {
      const body = await httpGetViaSocks(profile, "ipapi.co", "/json/");
      const data = JSON.parse(body);
      if (!data.ip) return null;
      return {
        ip: data.ip,
        country: data.country_name || data.country,
        countryCode: data.country_code || data.country,
        isp: data.org || data.asn || "",
      };
    },
    async () => {
      const body = await httpGetViaSocks(
        profile,
        "ip-api.com",
        "/json/?fields=status,country,countryCode,query,isp"
      );
      const data = JSON.parse(body);
      if (data.status !== "success") return null;
      return {
        ip: data.query,
        country: data.country,
        countryCode: data.countryCode,
        isp: data.isp,
      };
    },
  ];

  for (const parse of parsers) {
    try {
      const geo = await parse();
      if (geo) return geo;
    } catch {
      /* endpoint berikutnya */
    }
  }
  return null;
}

function museWaitlistHint(geo) {
  if (!geo) return "";
  const base = `IP keluar Meta: ${geo.ip} (${geo.countryCode}) — ${geo.isp || "—"}.`;
  if (geo.countryCode === "ID") {
    return (
      `${base} Muse waitlist: VPS di Indonesia. Bukan bocor Wi‑Fi — ganti VPS (mis. US) atau tunggu dukungan wilayah.`
    );
  }
  return (
    `${base} Halaman waitlist ≠ selalu bocor IP. IP cloud (Tencent/AWS/dll.) sering kena waitlist ` +
    "meski SG/US. Coba VPS lain, akun Muse baru (session bersih), hindari nomor/HP Indonesia di form."
  );
}

async function getPublicIpViaProfile(profile) {
  const targets = [
    { host: "api.ipify.org", path: "/?format=text" },
    { host: "icanhazip.com", path: "/" },
    { host: "ifconfig.me", path: "/ip" },
  ];

  for (const t of targets) {
    try {
      const body = await httpGetViaSocks(profile, t.host, t.path);
      const ip = body.split(/\s+/)[0]?.trim();
      if (ip && /^[\d.:a-fA-F]+$/.test(ip)) return ip;
    } catch {
      /* coba endpoint berikutnya */
    }
  }
  return "—";
}

async function getPublicIpViaProxy() {
  if (!tunnelRunning) return "—";
  return getPublicIpViaProfile(getActiveProfile());
}

async function getGeoViaProxy() {
  if (!tunnelRunning) return null;
  return getGeoViaProfile(getActiveProfile());
}

function getPublicIpDirect() {
  return new Promise((resolve) => {
    const https = require("https");
    const req = https.get("https://api.ipify.org", { timeout: 8000 }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data.trim() || "—"));
    });
    req.on("error", () => resolve("—"));
    req.on("timeout", () => {
      req.destroy();
      resolve("—");
    });
  });
}

module.exports = {
  APP_DIR,
  ensureAppDir,
  loadProfile,
  saveProfile,
  profileTunnelKey,
  tunnelTargetChanged,
  connect,
  disconnect,
  isConnected,
  getLastError,
  getLastDialError,
  getPublicIpViaProxy,
  getPublicIpDirect,
  normalizeMusePortalUrl,
  normalizeMuseHomeUrl,
  getGeoViaProxy,
  getGeoViaProfile,
  getPublicIpViaProfile,
  getElectronProxyRules,
  getActiveProfile,
  museWaitlistHint,
  validateProfileForConnect,
  verifyRelayReady,
  socks5Ready,
  museSimpleModeEnabled,
  museLightModeEnabled,
  getMuseMaxWindows,
  getMuseIdleMinutes,
  assertMuseLeakGuard,
  getEgressSummary,
  listVpsProfiles: () => vpsProfiles.listProfiles(),
  setActiveVpsProfileId: (id) => vpsProfiles.setActiveProfileId(id),
  createVpsProfile: (name) => vpsProfiles.createProfile(name),
  deleteVpsProfile: (id) => vpsProfiles.deleteProfile(id),
  saveLastGeo: (geo, viaIp) => vpsProfiles.saveLastGeo(geo, viaIp),
  getVpsHeaderInfo: () => vpsProfiles.getHeaderInfo(),
  getActiveVpsProfileId: () => vpsProfiles.getActiveProfileId(),
  DEFAULT_LOCAL_PORT,
};