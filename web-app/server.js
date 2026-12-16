const path = require("path");
const os = require("os");
const dns = require("dns");
const express = require("express");

dns.setDefaultResultOrder("ipv4first");

const proxy = require("./core/proxy-core");
const accounts = require("./core/accounts-store");
const activity = require("./core/activity-store");
const auth = require("./core/auth-store");

const app = express();
const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || "0.0.0.0";

app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

// Ensure auth config exists on startup
auth.loadAuthConfig();

// Static PWA & frontend assets (index disabled so "/" serves landing.html)
const PUBLIC_DIR = path.join(__dirname, "public");
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.webmanifest")) {
        res.setHeader("Cache-Control", "no-cache");
      }
      if (filePath.endsWith("manifest.webmanifest")) {
        res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      }
    },
  })
);

function requireAuth(req, res, next) {
  const session = auth.getSession(req);
  if (!session) {
    return res.status(401).json({ ok: false, message: "Sesi berakhir. Silakan login kembali." });
  }
  req.user = session;
  next();
}

function getLanUrls(port) {
  const ifaces = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === "IPv4" && !info.internal && !info.address.startsWith("169.254.")) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Never expose raw passwords or passphrases to the frontend client. */
function sanitizeProfile(profile) {
  if (!profile) return null;
  const { sshPassword, keyPassphrase, ...safe } = profile;
  return {
    ...safe,
    hasSshPassword: Boolean(sshPassword && String(sshPassword).length > 0),
    hasKeyPassphrase: Boolean(keyPassphrase && String(keyPassphrase).length > 0),
  };
}

/** Avoid leaking sensitive stack traces or credential strings in error responses. */
function safeErrorMessage(err, fallback = "Terjadi kesalahan pada server.") {
  const raw = String(err?.message || err || "").trim();
  if (!raw) return fallback;
  if (/password|passphrase|privatekey|begin.*private key/i.test(raw)) {
    return "Autentikasi gagal. Periksa kembali kredensial server Anda.";
  }
  return raw.slice(0, 220);
}

async function buildEgressProof() {
  const profile = proxy.loadProfile();
  const local = await proxy.getPublicIpDirect();
  const formVpsIp = (profile.vpsIp || "").trim();
  const tunnel = proxy.getActiveProfile();
  const tunnelVpsIp = (tunnel.vpsIp || "").trim();

  if (!proxy.isConnected()) {
    return {
      proxyOn: false,
      verdict: "off",
      title: "Tidak Terhubung",
      lines: [
        `IP Perangkat / Server saat ini: ${local || "—"}`,
        "Klik Hubungkan untuk mengaktifkan koneksi server, lalu klik Periksa Koneksi.",
      ],
      local,
      viaProxy: "—",
      tunnelVpsIp: tunnelVpsIp || "—",
      formVpsIp: formVpsIp || "—",
      formTunnelWarn: false,
    };
  }

  const viaProxy = await proxy.getPublicIpViaProxy();
  const geo = await proxy.getGeoViaProxy();
  const formTunnelWarn = !!(formVpsIp && tunnelVpsIp && formVpsIp !== tunnelVpsIp);

  let verdict = "ok";
  let title = "Terhubung — Trafik keluar melalui server";

  if (viaProxy === "—") {
    verdict = "error";
    title = "Pemeriksaan gagal — IP koneksi tidak terbaca";
  } else if (local !== "—" && viaProxy === local) {
    verdict = "leak";
    title = "Peringatan — IP koneksi sama dengan IP lokal";
  } else if (formTunnelWarn) {
    verdict = "warn";
    title = "Alamat server di formulir berbeda dengan koneksi aktif";
  }

  const cc = geo?.countryCode ? ` (${geo.countryCode})` : "";
  const lines = [
    `IP Lokal / Server: ${local || "—"}`,
    `IP Koneksi Aktif: ${viaProxy || "—"}${cc}`,
    `Server Tujuan: ${tunnelVpsIp || "—"}`,
    `Port Lokal: 127.0.0.1:${tunnel.localPort || proxy.DEFAULT_LOCAL_PORT}`,
  ];

  if (viaProxy === "—") {
    const why = proxy.getLastDialError();
    lines.push(
      why
        ? `Keterangan: ${safeErrorMessage(why)}`
        : "Keterangan: Gagal memeriksa IP melalui server. Coba Putuskan lalu Hubungkan kembali."
    );
  }

  if (verdict === "ok") {
    lines.push("Kesimpulan: Koneksi aktif dan diarahkan melalui server tujuan dengan baik.");
  } else if (verdict === "leak") {
    lines.push("Kesimpulan: Putuskan koneksi lalu klik Hubungkan kembali.");
  } else if (formTunnelWarn) {
    lines.push(`Konfigurasi berubah. Simpan lalu Putuskan & Hubungkan ulang (aktif: ${tunnelVpsIp}).`);
  }

  return {
    proxyOn: true,
    verdict,
    title,
    lines,
    local,
    viaProxy,
    geo,
    tunnelVpsIp: tunnelVpsIp || "—",
    formVpsIp: formVpsIp || "—",
    formTunnelWarn,
  };
}

function getFullState() {
  const profile = proxy.loadProfile();
  return {
    profile: sanitizeProfile(profile),
    proxyOn: proxy.isConnected(),
    proxyError: proxy.getLastError() ? safeErrorMessage(proxy.getLastError()) : "",
    accounts: accounts.listAccounts(),
    vpsProfiles: proxy.listVpsProfiles(),
    activeVpsProfileId: proxy.getActiveVpsProfileId(),
    vpsHeader: proxy.getVpsHeaderInfo(),
    activityCount: activity.getAll().length,
    serverInfo: {
      port: PORT,
      lanUrls: getLanUrls(PORT),
      hostname: os.hostname(),
      platform: process.platform,
    },
  };
}

// --- Public & Auth Routes ---

app.get("/", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "landing.html"));
});

app.get("/login", (req, res) => {
  if (auth.getSession(req)) {
    return res.redirect("/app");
  }
  res.sendFile(path.join(PUBLIC_DIR, "login.html"));
});

app.get(["/app", "/app/*"], (req, res) => {
  if (!auth.getSession(req)) {
    return res.redirect("/login");
  }
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, status: "running", proxyOn: proxy.isConnected() });
});

app.get("/api/auth/me", (req, res) => {
  const sess = auth.getSession(req);
  res.json({ ok: true, authenticated: Boolean(sess), username: sess?.username || null });
});

app.post("/api/auth/login", (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(ip)) {
    return res.status(429).json({
      ok: false,
      message: "Terlalu banyak percobaan login. Silakan coba lagi beberapa menit lagi.",
    });
  }
  const { username, password } = req.body || {};
  const result = auth.authenticate(username, password);
  if (!result.ok) {
    return res.status(401).json(result);
  }
  const sid = auth.createSession(result.username);
  auth.setSessionCookie(req, res, sid);
  activity.record("system", "Login berhasil", `Pengguna: ${result.username}`, "success");
  res.json({ ok: true, username: result.username, redirect: "/app" });
});

app.post("/api/auth/logout", (req, res) => {
  const sess = auth.getSession(req);
  auth.destroySession(req);
  auth.clearSessionCookie(res);
  if (sess) {
    activity.record("system", "Logout", `Pengguna: ${sess.username}`, "info");
  }
  res.json({ ok: true, redirect: "/login" });
});

app.post("/api/auth/password", requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const result = auth.updatePassword(currentPassword, newPassword);
  if (!result.ok) return res.status(400).json(result);
  activity.record("system", "Password login diperbarui", `Pengguna: ${req.user.username}`, "success");
  res.json(result);
});

// Protect all workspace APIs below
app.use("/api", requireAuth);

app.get("/api/state", (_req, res) => {
  res.json(getFullState());
});

app.get("/api/activity", (_req, res) => {
  res.json({ ok: true, items: activity.getAll() });
});

app.post("/api/proxy/profile", async (req, res) => {
  try {
    const current = proxy.loadProfile();
    const body = req.body || {};

    // Preserve existing credentials unless a new non-empty value or explicit clear flag is sent
    const nextPassword =
      body.clearSshPassword === true
        ? ""
        : typeof body.sshPassword === "string" && body.sshPassword.length > 0
          ? body.sshPassword
          : current.sshPassword;

    const nextPassphrase =
      body.clearKeyPassphrase === true
        ? ""
        : typeof body.keyPassphrase === "string" && body.keyPassphrase.length > 0
          ? body.keyPassphrase
          : current.keyPassphrase;

    const merged = {
      ...current,
      ...body,
      sshPassword: nextPassword,
      keyPassphrase: nextPassphrase,
    };
    delete merged.clearSshPassword;
    delete merged.clearKeyPassphrase;
    delete merged.hasSshPassword;
    delete merged.hasKeyPassphrase;

    let message = "Konfigurasi koneksi berhasil disimpan.";
    if (proxy.isConnected() && proxy.tunnelTargetChanged(current, merged)) {
      await proxy.disconnect({ waitMs: 2000 });
      message = "Alamat server berubah sehingga koneksi diputus. Klik Hubungkan untuk menyambung ulang.";
    }
    proxy.saveProfile(merged);
    activity.record(
      "connection",
      "Konfigurasi koneksi disimpan",
      `Profil: ${merged.vpsProfileName || "Profil utama"} (${merged.vpsIp || "Belum diisi"})`,
      "info"
    );
    res.json({ ok: true, message, state: getFullState() });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/proxy/start", async (_req, res) => {
  try {
    const profile = proxy.loadProfile();
    proxy.saveProfile(profile);
    const result = await proxy.connect(profile);
    activity.record(
      "connection",
      result.ok ? "Koneksi berhasil terhubung" : "Gagal menghubungkan ke server",
      result.ok
        ? `Terhubung ke ${profile.vpsIp || "server"}`
        : safeErrorMessage(result.message),
      result.ok ? "success" : "error"
    );
    res.json({
      ...result,
      message: result.ok
        ? "Berhasil terhubung ke server."
        : safeErrorMessage(result.message, "Gagal terhubung ke server."),
      state: getFullState(),
    });
  } catch (e) {
    const msg = safeErrorMessage(e, "Gagal terhubung ke server.");
    activity.record("connection", "Gagal menghubungkan ke server", msg, "error");
    res.status(500).json({ ok: false, message: msg, state: getFullState() });
  }
});

app.post("/api/proxy/stop", async (_req, res) => {
  try {
    const result = await Promise.race([
      proxy.disconnect({ waitMs: 2000 }),
      sleep(2200).then(() => ({ ok: true, message: "Koneksi diputuskan." })),
    ]);
    activity.record("connection", "Koneksi diputuskan", "Tunnel server dihentikan oleh pengguna.", "info");
    res.json({ ...result, message: "Koneksi berhasil diputuskan.", state: getFullState() });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e), state: getFullState() });
  }
});

app.get("/api/proxy/check-ip", async (_req, res) => {
  try {
    const proof = await buildEgressProof();
    if (proof.proxyOn && proof.viaProxy !== "—" && proof.geo) {
      proxy.saveLastGeo(proof.geo, proof.viaProxy);
    }
    let hint = "";
    if (proof.proxyOn && proof.geo) {
      hint = proxy.museWaitlistHint(proof.geo);
    }
    if (proof.verdict === "leak") {
      hint = proof.title;
    } else if (proof.formTunnelWarn) {
      hint = proof.lines[proof.lines.length - 1] || hint;
    }
    activity.record(
      "connection",
      "Pemeriksaan koneksi dijalankan",
      proof.proxyOn
        ? `IP keluar: ${proof.viaProxy}${proof.geo?.countryCode ? ` (${proof.geo.countryCode})` : ""}`
        : `Tidak terhubung (IP lokal: ${proof.local})`,
      proof.verdict === "ok" ? "success" : proof.verdict === "leak" ? "warning" : "info"
    );
    res.json({
      ok: true,
      local: proof.local,
      viaProxy: proof.viaProxy,
      proxyOn: proof.proxyOn,
      hint,
      geo: proof.geo,
      egressProof: proof,
      vpsHeader: proxy.getVpsHeaderInfo(),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/vps-profiles", async (req, res) => {
  try {
    if (proxy.isConnected()) {
      await proxy.disconnect({ waitMs: 2000 });
    }
    const entry = proxy.createVpsProfile(req.body?.name);
    activity.record("connection", "Profil koneksi dibuat", `Nama profil: ${entry.name}`, "success");
    res.json({
      ok: true,
      message: `Profil "${entry.name}" berhasil dibuat.`,
      entry,
      state: getFullState(),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/vps-profiles/active", async (req, res) => {
  try {
    const { id, formPatch } = req.body || {};
    if (formPatch && typeof formPatch === "object") {
      const current = proxy.loadProfile();
      const nextPassword =
        typeof formPatch.sshPassword === "string" && formPatch.sshPassword.length > 0
          ? formPatch.sshPassword
          : current.sshPassword;
      const nextPassphrase =
        typeof formPatch.keyPassphrase === "string" && formPatch.keyPassphrase.length > 0
          ? formPatch.keyPassphrase
          : current.keyPassphrase;
      proxy.saveProfile({
        ...current,
        ...formPatch,
        sshPassword: nextPassword,
        keyPassphrase: nextPassphrase,
      });
    }
    let message = "Profil koneksi aktif diperbarui.";
    if (proxy.isConnected()) {
      await proxy.disconnect({ waitMs: 2000 });
      message = "Profil diganti. Klik Hubungkan untuk menyambung ke server ini.";
    }
    if (!proxy.setActiveVpsProfileId(id)) {
      return res.status(404).json({ ok: false, message: "Profil tidak ditemukan." });
    }
    const info = proxy.getVpsHeaderInfo();
    activity.record("connection", "Profil koneksi diganti", `Aktif: ${info.name}`, "info");
    res.json({ ok: true, message, state: getFullState() });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.delete("/api/vps-profiles/:id", (req, res) => {
  if (proxy.isConnected()) {
    return res.status(400).json({ ok: false, message: "Putuskan koneksi terlebih dahulu sebelum menghapus profil." });
  }
  const result = proxy.deleteVpsProfile(req.params.id);
  if (!result.ok) return res.status(400).json(result);
  activity.record("connection", "Profil koneksi dihapus", "Satu profil server telah dihapus.", "warning");
  res.json({ ok: true, message: "Profil koneksi berhasil dihapus.", state: getFullState() });
});

// --- Accounts CRUD ---

app.get("/api/accounts", (_req, res) => {
  res.json({ ok: true, accounts: accounts.listAccounts() });
});

app.post("/api/accounts", (req, res) => {
  try {
    const { label, email, status, notes } = req.body || {};
    const acc = accounts.createAccount(label);
    if (email !== undefined || status !== undefined || notes !== undefined) {
      accounts.updateAccount(acc.id, {
        ...(email !== undefined ? { email: String(email).trim() } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(notes !== undefined ? { notes: String(notes).trim() } : {}),
      });
    }
    const finalAcc = accounts.findAccount(acc.id);
    activity.record("account", "Akun ditambahkan", `Label: ${finalAcc.label}`, "success");
    res.json({
      ok: true,
      account: finalAcc,
      accounts: accounts.listAccounts(),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.patch("/api/accounts/:id", (req, res) => {
  const { label, email, status, notes } = req.body || {};
  const patch = {};
  if (label !== undefined && String(label).trim()) patch.label = String(label).trim();
  if (email !== undefined) patch.email = String(email).trim();
  if (status !== undefined) patch.status = status;
  if (notes !== undefined) patch.notes = String(notes).trim();

  const updated = accounts.updateAccount(req.params.id, patch);
  if (!updated) {
    return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
  }
  activity.record("account", "Data akun diperbarui", `Label: ${updated.label} (${updated.status})`, "info");
  res.json({ ok: true, account: updated, accounts: accounts.listAccounts() });
});

app.delete("/api/accounts/:id", (req, res) => {
  const removed = accounts.deleteAccount(req.params.id);
  if (!removed) {
    return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
  }
  activity.record("account", "Akun dihapus", `Label: ${removed.label}`, "warning");
  res.json({ ok: true, accounts: accounts.listAccounts() });
});

// --- Backup Export & Restore (Non-sensitive only by default) ---

app.get("/api/backup", (_req, res) => {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: "arva-nexmus",
    version: "1.0",
    includesCredentials: false,
    accounts: accounts.listAccounts().map((a) => ({
      label: a.label,
      email: a.email || "",
      status: a.status || "draft",
      notes: a.notes || "",
    })),
    vpsProfiles: proxy.listVpsProfiles().map((p) => ({
      name: p.name,
      vpsIp: p.vpsIp || "",
      localPort: p.localPort,
    })),
  };
  activity.record(
    "backup",
    "Backup data diekspor",
    `${payload.accounts.length} akun & ${payload.vpsProfiles.length} profil (tanpa kredensial sensitif).`,
    "success"
  );
  res.json(payload);
});

app.post("/api/backup/restore", (req, res) => {
  try {
    const incoming = req.body;
    if (!incoming || !Array.isArray(incoming.accounts)) {
      return res.status(400).json({
        ok: false,
        message: "Format file cadangan tidak valid. Pastikan file berasal dari ekspor Arva Nexmus.",
      });
    }

    const existing = accounts.listAccounts();
    const existingKeys = new Set(
      existing.map((a) => `${(a.label || "").toLowerCase()}|${(a.email || "").toLowerCase()}`)
    );

    const allowedStatuses = new Set(["draft", "registering", "ready", "blocked"]);
    let importedCount = 0;

    for (const item of incoming.accounts) {
      if (!item || typeof item !== "object") continue;
      const label = String(item.label || "").trim() || `Akun Impor ${importedCount + 1}`;
      const email = String(item.email || "").trim();
      const status = allowedStatuses.has(item.status) ? item.status : "draft";
      const notes = String(item.notes || "").trim();
      const key = `${label.toLowerCase()}|${email.toLowerCase()}`;
      if (existingKeys.has(key)) continue;

      const created = accounts.createAccount(label);
      accounts.updateAccount(created.id, { email, status, notes });
      existingKeys.add(key);
      importedCount += 1;
    }

    activity.record(
      "backup",
      "Pemulihan data selesai",
      `${importedCount} akun baru berhasil dipulihkan dari file backup.`,
      "success"
    );

    res.json({
      ok: true,
      importedCount,
      message:
        importedCount > 0
          ? `${importedCount} akun baru berhasil dipulihkan.`
          : "Tidak ada akun baru untuk ditambahkan (semua data sudah ada).",
      state: getFullState(),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e, "Gagal memulihkan data backup.") });
  }
});

// Fallback: unknown pages redirect to landing
app.get("*", (_req, res) => {
  res.redirect("/");
});

const server = app.listen(PORT, HOST, () => {
  console.log("\n==================================================");
  console.log("  ARVA NEXMUS — by Arva Kreasi Digital");
  console.log("==================================================");
  console.log(`  Lokal (PC) : http://localhost:${PORT}`);
  const lanUrls = getLanUrls(PORT);
  if (lanUrls.length) {
    lanUrls.forEach((u) => console.log(`  HP / LAN   : ${u}`));
  }
  console.log("  Data       :", proxy.APP_DIR);
  console.log("==================================================\n");
});

process.on("SIGINT", async () => {
  console.log("\nMenutup server & memutus koneksi...");
  await Promise.race([proxy.disconnect({ waitMs: 1500 }), sleep(2000)]);
  server.close(() => process.exit(0));
});
