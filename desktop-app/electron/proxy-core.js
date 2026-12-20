/** SSH VPS -> SOCKS5 lokal untuk Arva Nexmus Desktop */

const dgram = require("dgram");
const fs = require("fs");
const net = require("net");
const path = require("path");
const tls = require("tls");
const { Client } = require("ssh2");
const { SocksClient } = require("socks");

const APP_DIR =
  process.env.ARVA_NEXMUS_APP_DIR ||
  process.env.TERNAK_MUSE_APP_DIR ||
  path.join(__dirname, "..", "Arva-Nexmus-data");
const DEFAULT_LOCAL_PORT = 1080;

let tunnelClient = null;
let tunnelServer = null;
let tunnelRunning = false;
let tunnelError = "";
let lastDialError = "";
let stopRequested = false;
let activeProfile = null;
let lastLeakCheckOkAt = 0;
let lastLeakCheckKey = "";
const tunnelDropListeners = new Set();
// On-demand per-profile cluster tunnels: profileId -> { server, sshClient, localPort, running, lastUsedAt, profileName, mode }
const clusterTunnels = new Map();
const clusterConnecting = new Map();

function onTunnelDrop(listener) {
  if (typeof listener === "function") tunnelDropListeners.add(listener);
  return () => tunnelDropListeners.delete(listener);
}

function clearLeakCheckCache() {
  lastLeakCheckOkAt = 0;
  lastLeakCheckKey = "";
}

function emitTunnelDrop(reason) {
  clearLeakCheckCache();
  for (const fn of tunnelDropListeners) {
    try { fn(reason); } catch { /* ignore */ }
  }
}

function ensureAppDir() {
  fs.mkdirSync(APP_DIR, { recursive: true });
  return APP_DIR;
}

function normalizeMusePortalUrl(url) {
  const fallback = "https://muse.ai/join";
  if (!url || typeof url !== "string") return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (/muse\.ai\/signup/i.test(trimmed) || /www\.muse\.ai/i.test(trimmed)) return fallback;
  return trimmed;
}

function normalizeMuseHomeUrl(url) {
  const fallback = "https://muse.ai/";
  if (!url || typeof url !== "string") return fallback;
  return url.trim() || fallback;
}

function defaultProfile() {
  return {
    connectionMode: "ssh",
    vpsIp: "",
    sshPort: 22,
    sshUser: "root",
    sshAuth: "password",
    sshPassword: "",
    privateKeyPath: "",
    keyPassphrase: "",
    udpPort: 10808,
    udpUser: "arva",
    udpPassword: "",
    localPort: DEFAULT_LOCAL_PORT,
    museSignupUrl: "https://muse.ai/join",
    museHomeUrl: "https://muse.ai/",
    museSimpleMode: true,
    museLightMode: false,
    museMaxWindows: 0,
    museIdleMinutes: 10,
    museLeakGuard: false,
  };
}

function museSimpleModeEnabled() {
  return true;
}

function museLightModeEnabled() {
  return false;
}

function getMuseMaxWindows() {
  const raw = loadProfile().museMaxWindows;
  if (raw === undefined || raw === null || raw === "") return 0; // 0 = tanpa batas
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function getMuseIdleMinutes() {
  const n = Number(loadProfile().museIdleMinutes);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(120, Math.max(1, Math.floor(n)));
}

async function assertMuseLeakGuard(force = false) {
  if (!isConnected()) {
    return "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu sebelum membuka Muse.";
  }
  const key = profileTunnelKey(activeProfile);
  if (!force && key && key === lastLeakCheckKey && Date.now() - lastLeakCheckOkAt < 90000) {
    return null;
  }
  const local = await getPublicIpDirect();
  const via = await getPublicIpViaProxy();
  if (via === "—") {
    clearLeakCheckCache();
    return "Tunnel ON tapi pemeriksaan IP gagal. Putuskan lalu Hubungkan kembali.";
  }
  if (local !== "—" && via === local) {
    clearLeakCheckCache();
    return `Bocor IP: keluar ${via} sama dengan IP PC. Tutup Muse, Putuskan koneksi, lalu Hubungkan lagi.`;
  }
  lastLeakCheckKey = key;
  lastLeakCheckOkAt = Date.now();
  return null;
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
    p.connectionMode || "ssh",
    p.vpsIp || "",
    String(p.sshPort ?? 22),
    p.sshUser || "",
    p.sshAuth || "password",
    p.privateKeyPath || "",
    String(p.udpPort ?? 10808),
    p.udpUser || "",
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
  if (profile.sshAuth === "privateKey") {
    const keyPath = profile.privateKeyPath?.trim();
    if (!keyPath) throw new Error("Pilih file private key (.pem/.key).");
    if (!fs.existsSync(keyPath)) throw new Error(`Private key tidak ditemukan: ${keyPath}`);
    base.privateKey = fs.readFileSync(keyPath);
    if (profile.keyPassphrase?.trim()) base.passphrase = profile.keyPassphrase.trim();
  } else {
    if (!profile.sshPassword) throw new Error("Isi password SSH server.");
    base.password = profile.sshPassword;
  }
  return base;
}

function validateProfileForConnect(profile) {
  if (!profile.vpsIp) return "Isi Alamat Server VPS.";
  if (!profile.sshUser) return "Isi Nama Pengguna Server.";
  try {
    buildSshConnectConfig(profile);
    return "";
  } catch (e) {
    return String(e.message || e);
  }
}

function getSocksProxyOptions(profile) {
  return { host: "127.0.0.1", port: Number(profile?.localPort) || DEFAULT_LOCAL_PORT, type: 5 };
}

function disconnectClusterTunnel(profileId) {
  const entry = clusterTunnels.get(profileId);
  if (!entry) return;
  clusterTunnels.delete(profileId);
  entry.running = false;
  try { entry.server?.close(); } catch {}
  try { entry.sshClient?.end(); } catch {}
}

function disconnectAllClusterTunnels() {
  for (const pid of [...clusterTunnels.keys()]) {
    disconnectClusterTunnel(pid);
  }
}

function getClusterTunnelsStatus() {
  const out = [];
  for (const [profileId, entry] of clusterTunnels.entries()) {
    if (entry.running) {
      out.push({
        profileId,
        profileName: entry.profileName,
        localPort: entry.localPort,
        mode: entry.mode,
        lastUsedAt: entry.lastUsedAt,
      });
    }
  }
  return out;
}

function isAccountNetworkReady(account) {
  if (tunnelRunning) return true;
  const pid = String(account?.vpsProfileId || "").trim();
  if (!pid) return false;
  const prof = vpsProfiles.getProfileById(pid);
  return Boolean(prof && prof.vpsIp && prof.vpsIp.trim());
}

async function startClusterTunnelForProfile(profile) {
  const pid = profile.id;
  const existing = clusterTunnels.get(pid);
  if (existing && existing.running && existing.localPort) {
    existing.lastUsedAt = Date.now();
    return `socks5://127.0.0.1:${existing.localPort}`;
  }
  if (clusterConnecting.has(pid)) {
    return clusterConnecting.get(pid);
  }

  const job = (async () => {
    const mode = profile.connectionMode === "socks5udp" ? "socks5udp" : "ssh";
    if (!profile.vpsIp?.trim()) {
      throw new Error(`Profil klaster "${profile.name}" belum memiliki alamat IP.`);
    }

    if (mode === "socks5udp") {
      // Verify upstream SOCKS5 auth before binding local loopback port
      const testSock = await dialViaUpstreamSocks5(profile, { addr: "api.ipify.org", port: 80 });
      try { testSock.destroy(); } catch {}

      const server = net.createServer((sock) =>
        handleSocksClient(
          sock,
          (dest) => dialViaUpstreamSocks5(profile, dest),
          () => createUpstreamUdpAssociate(profile)
        )
      );
      const boundPort = await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve(server.address().port));
      });
      clusterTunnels.set(pid, {
        server,
        sshClient: null,
        localPort: boundPort,
        running: true,
        lastUsedAt: Date.now(),
        profileName: profile.name || profile.vpsIp,
        mode,
      });
      return `socks5://127.0.0.1:${boundPort}`;
    }

    // SSH mode cluster tunnel
    const validation = validateProfileForConnect(profile);
    if (validation) throw new Error(`Profil klaster "${profile.name}": ${validation}`);
    const connectConfig = buildSshConnectConfig(profile);
    const conn = new Client();

    const boundPort = await new Promise((resolve, reject) => {
      conn
        .on("ready", () => {
          const server = net.createServer((sock) => handleSocksClient(sock, (dest) => dialViaSsh(conn, dest)));
          server.once("error", (err) => {
            try { conn.end(); } catch {}
            reject(err);
          });
          server.listen(0, "127.0.0.1", () => {
            const port = server.address().port;
            clusterTunnels.set(pid, {
              server,
              sshClient: conn,
              localPort: port,
              running: true,
              lastUsedAt: Date.now(),
              profileName: profile.name || profile.vpsIp,
              mode,
            });
            resolve(port);
          });
        })
        .on("error", (err) => {
          disconnectClusterTunnel(pid);
          reject(new Error(`Klaster "${profile.name}": ${String(err?.message || err)}`));
        })
        .on("close", () => {
          disconnectClusterTunnel(pid);
        });
      conn.connect(connectConfig);
    });

    return `socks5://127.0.0.1:${boundPort}`;
  })();

  clusterConnecting.set(pid, job);
  try {
    return await job;
  } finally {
    clusterConnecting.delete(pid);
  }
}

async function ensureProfileProxyRules(vpsProfileId) {
  const pid = String(vpsProfileId || "").trim();
  const activeId = vpsProfiles.getActiveProfileId();

  // Default behavior (no custom profile bound, or matches currently connected active profile)
  if (!pid || (pid === activeId && tunnelRunning)) {
    const rules = getElectronProxyRules();
    if (!rules) {
      throw new Error("Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu (Mode Anti-Bocor Ketat).");
    }
    return { rules, profileId: activeId, isCluster: false };
  }

  const profile = vpsProfiles.getProfileById(pid);
  if (!profile) {
    // Fallback gracefully to active tunnel if bound profile was deleted
    const rules = getElectronProxyRules();
    if (!rules) {
      throw new Error("Profil VPS yang diikat ke akun ini tidak ditemukan dan VPS utama belum aktif.");
    }
    return { rules, profileId: activeId, isCluster: false };
  }

  const rules = await startClusterTunnelForProfile(profile);
  return { rules, profileId: profile.id, profileName: profile.name, isCluster: true };
}

function getElectronProxyRules(profile) {
  if (!tunnelRunning) return null;
  const p = profile || activeProfile || loadProfile();
  return `socks5://127.0.0.1:${Number(p.localPort) || DEFAULT_LOCAL_PORT}`;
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
  if (!tunnelRunning) return "Koneksi belum aktif — klik Hubungkan.";
  const port = Number(getActiveProfile().localPort) || DEFAULT_LOCAL_PORT;
  if (!(await socks5Ready("127.0.0.1", port))) {
    return `SOCKS lokal 127.0.0.1:${port} tidak merespons. Putuskan lalu Hubungkan lagi.`;
  }
  return "";
}

function socks5Ready(host, port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port, timeout: 4000 });
    let buf = Buffer.alloc(0);
    const done = (ok) => {
      try { s.destroy(); } catch {}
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
    s.on("error", () => { clearTimeout(timer); done(false); });
    s.on("timeout", () => { clearTimeout(timer); done(false); });
  });
}

function parseSocksRequest(req) {
  if (req.length < 4 || req[0] !== 0x05) return null;
  const cmd = req[1];
  if (cmd !== 0x01 && cmd !== 0x03) return null;
  const atyp = req[3];
  if (atyp === 0x01) {
    if (req.length < 10) return null;
    return { cmd, addr: `${req[4]}.${req[5]}.${req[6]}.${req[7]}`, port: req.readUInt16BE(8) };
  }
  if (atyp === 0x03) {
    if (req.length < 5) return null;
    const n = req[4];
    if (req.length < 7 + n) return null;
    return { cmd, addr: req.slice(5, 5 + n).toString(), port: req.readUInt16BE(5 + n) };
  }
  if (atyp === 0x04) {
    if (req.length < 22) return null;
    return { cmd, addr: "::", port: req.readUInt16BE(20) };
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
  if (atyp === 0x04) return buf.length >= 22 ? 22 : 0;
  return -1;
}

function handleSocksClient(clientSock, dial, udpAssociate) {
  let stream = null;
  let udpCleanup = null;
  let buffer = Buffer.alloc(0);
  let phase = 0;
  const cleanup = () => {
    try { clientSock.destroy(); } catch {}
    if (udpCleanup) {
      const fn = udpCleanup;
      udpCleanup = null;
      try { fn(); } catch {}
    }
    if (stream) {
      try { if (typeof stream.close === "function") stream.close(); else stream.destroy(); } catch {}
    }
  };
  const fail = (rep) => {
    if (rep) { try { clientSock.write(rep); } catch {} }
    cleanup();
  };
  clientSock.setTimeout(30000);
  const onData = (chunk) => {
    if (phase >= 2) return;
    buffer = Buffer.concat([buffer, chunk]);
    if (phase === 0) {
      if (buffer.length < 2 || buffer[0] !== 0x05) { fail(); return; }
      const greetLen = 2 + buffer[1];
      if (buffer.length < greetLen) return;
      clientSock.write(Buffer.from([0x05, 0x00]));
      buffer = buffer.slice(greetLen);
      phase = 1;
    }
    if (phase === 1) {
      const reqLen = connectRequestLength(buffer);
      if (reqLen === 0) return;
      if (reqLen < 0) { fail(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0])); return; }
      const req = buffer.slice(0, reqLen);
      buffer = buffer.slice(reqLen);
      const dest = parseSocksRequest(req);
      if (!dest) { fail(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0])); return; }
      phase = 2;
      clientSock.off("data", onData);

      // CMD 0x03: UDP ASSOCIATE (WebRTC 2-Way Voice over VPS!)
      if (dest.cmd === 0x03) {
        if (typeof udpAssociate !== "function") {
          fail(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }
        Promise.resolve()
          .then(() => udpAssociate())
          .then(({ localPort, close }) => {
            udpCleanup = close;
            const reply = Buffer.alloc(10);
            reply[0] = 0x05;
            reply[1] = 0x00;
            reply[2] = 0x00;
            reply[3] = 0x01;
            reply[4] = 127; reply[5] = 0; reply[6] = 0; reply[7] = 1;
            reply.writeUInt16BE(localPort, 8);
            clientSock.write(reply);
            clientSock.setTimeout(0);
            clientSock.on("close", cleanup);
            clientSock.on("error", cleanup);
          })
          .catch((err) => {
            lastDialError = String(err?.message || err || "UDP associate gagal").slice(0, 180);
            fail(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          });
        return;
      }

      // CMD 0x01: TCP CONNECT
      Promise.resolve()
        .then(() => dial(dest))
        .then((fwd) => {
          stream = fwd;
          const reply = Buffer.alloc(10);
          reply[0] = 0x05; reply[3] = 0x01;
          clientSock.write(reply);
          if (buffer.length) fwd.write(buffer);
          buffer = Buffer.alloc(0);
          clientSock.setTimeout(0);
          clientSock.setNoDelay(true);
          if (typeof fwd.setNoDelay === "function") fwd.setNoDelay(true);
          clientSock.pipe(fwd);
          fwd.pipe(clientSock);
          clientSock.on("close", cleanup);
          clientSock.on("error", cleanup);
          fwd.on("close", cleanup);
          fwd.on("error", cleanup);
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

async function dialViaUpstreamSocks5(profile, dest) {
  const { socket } = await SocksClient.createConnection({
    proxy: {
      host: profile.vpsIp.trim(),
      port: Number(profile.udpPort) || 10808,
      type: 5,
      userId: (profile.udpUser || "").trim() || undefined,
      password: profile.udpPassword || undefined,
    },
    command: "connect",
    destination: { host: dest.addr, port: dest.port },
    timeout: 15000,
  });
  return socket;
}

async function createUpstreamUdpAssociate(profile) {
  const vpsHost = profile.vpsIp.trim();
  const { socket: controlSock, remoteHost } = await SocksClient.createConnection({
    proxy: {
      host: vpsHost,
      port: Number(profile.udpPort) || 10808,
      type: 5,
      userId: (profile.udpUser || "").trim() || undefined,
      password: profile.udpPassword || undefined,
    },
    command: "associate",
    destination: { host: "0.0.0.0", port: 0 },
    timeout: 12000,
  });

  const relayHost =
    !remoteHost?.host || remoteHost.host === "0.0.0.0" || remoteHost.host === "::"
      ? vpsHost
      : remoteHost.host;
  const relayPort = remoteHost?.port || Number(profile.udpPort) || 10808;

  const localUdp = dgram.createSocket("udp4");
  const upstreamUdp = dgram.createSocket("udp4");
  let clientAddr = null;
  let clientPort = 0;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try { localUdp.close(); } catch {}
    try { upstreamUdp.close(); } catch {}
    try { controlSock.destroy(); } catch {}
  };

  localUdp.on("message", (msg, rinfo) => {
    clientAddr = rinfo.address;
    clientPort = rinfo.port;
    try { upstreamUdp.send(msg, relayPort, relayHost); } catch {}
  });
  upstreamUdp.on("message", (msg) => {
    if (clientAddr && clientPort) {
      try { localUdp.send(msg, clientPort, clientAddr); } catch {}
    }
  });
  localUdp.on("error", close);
  upstreamUdp.on("error", close);
  controlSock.on("close", close);
  controlSock.on("error", close);

  await new Promise((resolve, reject) => {
    localUdp.once("error", reject);
    localUdp.bind(0, "127.0.0.1", () => resolve());
  });
  await new Promise((resolve, reject) => {
    upstreamUdp.once("error", reject);
    upstreamUdp.bind(0, "0.0.0.0", () => resolve());
  });

  return { localPort: localUdp.address().port, close };
}

function startSocksServer(dial, port, udpAssociate = null) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((sock) => handleSocksClient(sock, dial, udpAssociate));
    server.on("error", (err) => {
      if (err?.code === "EADDRINUSE") {
        reject(new Error(`Port SOCKS lokal ${port} sudah digunakan. Ubah Port Lokal SOCKS5 di Pengaturan Lanjutan.`));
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
  return tunnelError || "Timeout koneksi SOCKS.";
}

async function connect(profile) {
  const mode = profile.connectionMode === "socks5udp" ? "socks5udp" : "ssh";
  if (mode === "socks5udp") {
    if (!profile.vpsIp?.trim()) return { ok: false, message: "Isi Alamat Server (IP VPS)." };
    const udpPort = Number(profile.udpPort) || 10808;
    const localPort = Number(profile.localPort) || DEFAULT_LOCAL_PORT;
    await disconnect({ waitMs: 1200, includeClusters: false });
    stopRequested = false;
    tunnelError = "";
    try {
      // Uji autentikasi & konektivitas ke relay SOCKS5 TCP+UDP di VPS
      const testSock = await dialViaUpstreamSocks5(profile, { addr: "api.ipify.org", port: 80 });
      try { testSock.destroy(); } catch {}
      await startSocksServer(
        (dest) => dialViaUpstreamSocks5(profile, dest),
        localPort,
        () => createUpstreamUdpAssociate(profile)
      );
      const waitMsg = await waitLocalSocks(localPort);
      if (waitMsg) return { ok: false, message: waitMsg };
      activeProfile = { ...profile, connectionMode: "socks5udp" };
      return {
        ok: true,
        message: `Terhubung (TCP + UDP Suara 2-Arah) ke ${profile.vpsIp}:${udpPort} via socks5://127.0.0.1:${localPort}`,
      };
    } catch (e) {
      tunnelError = String(e.message || e);
      return {
        ok: false,
        message: `Gagal terhubung ke Relay UDP VPS (${profile.vpsIp}:${udpPort}): ${tunnelError}`,
      };
    }
  }

  const validation = validateProfileForConnect(profile);
  if (validation) return { ok: false, message: validation };
  await disconnect({ waitMs: 1800, includeClusters: false });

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
          if (waitMsg) { resolve({ ok: false, message: waitMsg }); return; }
          activeProfile = { ...profile };
          resolve({ ok: true, message: `Terhubung melalui socks5://127.0.0.1:${port}` });
        } catch (e) {
          tunnelError = String(e.message || e);
          resolve({ ok: false, message: tunnelError });
        }
      })
      .on("error", (err) => {
        const wasRunning = tunnelRunning;
        tunnelError = String(err.message || err);
        tunnelRunning = false;
        if (wasRunning && !stopRequested) {
          const srv = tunnelServer;
          tunnelServer = null;
          if (srv) { try { srv.close(); } catch {} }
          emitTunnelDrop(tunnelError);
        }
        resolve({ ok: false, message: tunnelError });
      })
      .on("close", () => {
        const wasRunning = tunnelRunning;
        tunnelRunning = false;
        if (wasRunning && !stopRequested) {
          const srv = tunnelServer;
          tunnelServer = null;
          if (srv) { try { srv.close(); } catch {} }
          emitTunnelDrop("Koneksi SSH VPS terputus mendadak.");
        }
      });
    conn.connect(connectConfig);
  });
}

function closeSshClient(client, waitMs = 2500) {
  return new Promise((resolve) => {
    if (!client) return resolve();
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    const timer = setTimeout(() => { try { client.destroy(); } catch {} done(); }, waitMs);
    try {
      client.once("close", () => { clearTimeout(timer); done(); });
      client.end();
    } catch {
      clearTimeout(timer);
      try { client.destroy(); } catch {}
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
  clearLeakCheckCache();
  if (options.includeClusters !== false) {
    disconnectAllClusterTunnels();
  }
  if (server) { try { server.close(); } catch {} }
  if (client) await closeSshClient(client, waitMs);
  return { ok: true, message: was ? "Koneksi diputuskan." : "Koneksi sudah nonaktif." };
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

function httpGetOverSocket(socket, host, pathStr) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const done = (err, body) => {
      socket.removeAllListeners();
      try { socket.destroy(); } catch {}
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
    socket.write(`GET ${pathStr} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\nUser-Agent: ArvaNexmus/1.0\r\n\r\n`);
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

async function httpGetViaSocks(profile, host, pathStr) {
  let lastErr;
  for (const { port, tls: useTls } of [{ port: 443, tls: true }, { port: 80, tls: false }]) {
    try {
      let sock = await socksConnectDest(profile, host, port);
      if (useTls) sock = await wrapSocketTls(sock, host);
      return await httpGetOverSocket(sock, host, pathStr);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Gagal lewat proxy.");
}

async function getGeoViaProfile(profile) {
  const parsers = [
    async () => {
      const data = JSON.parse(await httpGetViaSocks(profile, "ipapi.co", "/json/"));
      if (!data.ip) return null;
      return { ip: data.ip, country: data.country_name || data.country, countryCode: data.country_code || data.country, isp: data.org || "" };
    },
    async () => {
      const data = JSON.parse(await httpGetViaSocks(profile, "ip-api.com", "/json/?fields=status,country,countryCode,query,isp"));
      if (data.status !== "success") return null;
      return { ip: data.query, country: data.country, countryCode: data.countryCode, isp: data.isp };
    },
  ];
  for (const parse of parsers) {
    try { const geo = await parse(); if (geo) return geo; } catch {}
  }
  return null;
}

async function getPublicIpViaProfile(profile) {
  for (const t of [{ host: "api.ipify.org", path: "/?format=text" }, { host: "icanhazip.com", path: "/" }]) {
    try {
      const ip = (await httpGetViaSocks(profile, t.host, t.path)).split(/\s+/)[0]?.trim();
      if (ip && /^[\d.:a-fA-F]+$/.test(ip)) return ip;
    } catch {}
  }
  return "—";
}

async function getPublicIpViaProxy() {
  return tunnelRunning ? getPublicIpViaProfile(getActiveProfile()) : "—";
}

async function getGeoViaProxy() {
  return tunnelRunning ? getGeoViaProfile(getActiveProfile()) : null;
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
    req.on("timeout", () => { req.destroy(); resolve("—"); });
  });
}

module.exports = {
  APP_DIR,
  ensureAppDir,
  loadProfile,
  saveProfile,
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
  getElectronProxyRules,
  ensureProfileProxyRules,
  isAccountNetworkReady,
  disconnectAllClusterTunnels,
  getClusterTunnelsStatus,
  getActiveProfile,
  verifyRelayReady,
  museSimpleModeEnabled,
  museLightModeEnabled,
  getMuseMaxWindows,
  getMuseIdleMinutes,
  assertMuseLeakGuard,
  onTunnelDrop,
  listVpsProfiles: () => vpsProfiles.listProfiles(),
  getVpsProfileById: (id) => vpsProfiles.getProfileById(id),
  bulkImportVpsProfiles: (rawText, opts) => vpsProfiles.bulkImportSocksProfiles(rawText, opts),
  setActiveVpsProfileId: (id) => vpsProfiles.setActiveProfileId(id),
  createVpsProfile: (name) => vpsProfiles.createProfile(name),
  deleteVpsProfile: (id) => vpsProfiles.deleteProfile(id),
  saveLastGeo: (geo, viaIp) => vpsProfiles.saveLastGeo(geo, viaIp),
  getVpsHeaderInfo: () => vpsProfiles.getHeaderInfo(),
  getActiveVpsProfileId: () => vpsProfiles.getActiveProfileId(),
  DEFAULT_LOCAL_PORT,
};
