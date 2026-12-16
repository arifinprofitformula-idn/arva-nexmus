const path = require("path");

/** Build portable: data disimpan di `Arva-Nexmus-data` sebelah file .exe */
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  process.env.ARVA_NEXMUS_APP_DIR = path.join(
    process.env.PORTABLE_EXECUTABLE_DIR,
    "Arva-Nexmus-data"
  );
} else if (!process.env.ARVA_NEXMUS_APP_DIR) {
  process.env.ARVA_NEXMUS_APP_DIR = path.join(__dirname, "..", "Arva-Nexmus-data");
}
process.env.TERNAK_MUSE_APP_DIR = process.env.ARVA_NEXMUS_APP_DIR;

const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

const fs = require("fs");
const { app, BrowserWindow, ipcMain, dialog, session } = require("electron");
app.setPath("userData", process.env.ARVA_NEXMUS_APP_DIR);

const proxy = require("./proxy-core");
const licenseClient = require("./license-client");

app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-gpu");
app.commandLine.appendSwitch("disable-ipv6");
app.commandLine.appendSwitch("dns-result-order", "ipv4first");
app.commandLine.appendSwitch("disable-quic");
app.commandLine.appendSwitch("lang", "en-US");
app.commandLine.appendSwitch("force-webrtc-ip-handling-policy", "disable_non_proxied_udp");
app.commandLine.appendSwitch("disable-accelerated-video-decode");
app.commandLine.appendSwitch("disable-accelerated-video-encode");
app.commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling,MediaSessionService");

const accounts = require("./accounts-store");
const museWindow = require("./muse-window");
const { installEditSupport, attachContextMenu } = require("./edit-menu");
const cleanup = require("./cleanup");

let mainWindow = null;
let shutdownFinished = false;
let quitConfirmed = false;

function requireLicense() {
  if (!licenseClient.isActivated()) {
    return {
      ok: false,
      message: "Lisensi perangkat belum aktif. Aktivasi kunci lisensi Arva Nexmus terlebih dahulu.",
    };
  }
  return null;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    title: "Arva Nexmus — by Arva Kreasi Digital",
    backgroundColor: "#0B1120",
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  attachContextMenu(mainWindow.webContents);
  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));

  mainWindow.on("close", async (event) => {
    if (quitConfirmed || shutdownFinished) return;
    event.preventDefault();
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      buttons: ["Batal", "Tutup Aplikasi"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: "Tutup Arva Nexmus?",
      message: "Yakin ingin menutup Arva Nexmus?",
      detail: "Semua jendela Muse yang terbuka akan ditutup. Profil koneksi & daftar akun tetap tersimpan.",
    });
    if (response === 1) {
      quitConfirmed = true;
      app.quit();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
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
        `IP PC saat ini: ${local || "—"}`,
        "Klik Hubungkan, lalu klik Periksa Koneksi untuk bukti egress 3-lapis.",
      ],
      local,
      viaProxy: "—",
      museWindowIp: "—",
      tunnelVpsIp: tunnelVpsIp || "—",
      formVpsIp: formVpsIp || "—",
      formTunnelWarn: false,
    };
  }

  const viaProxy = await proxy.getPublicIpViaProxy();
  const geo = await proxy.getGeoViaProxy();
  const museProbe = await museWindow.probeAnyOpenMuseEgress();
  const museWindowIp = museProbe?.museIp || "—";
  const formTunnelWarn = !!(formVpsIp && tunnelVpsIp && formVpsIp !== tunnelVpsIp);

  let verdict = "ok";
  let title = "AMAN — Keluar lewat VPS (bukan IP PC)";

  if (viaProxy === "—") {
    verdict = "error";
    title = "Pemeriksaan gagal — IP via koneksi kosong";
  } else if (local !== "—" && viaProxy === local) {
    verdict = "leak";
    title = "BOCOR — IP koneksi sama dengan IP PC";
  } else if (museProbe && !museProbe.ok) {
    verdict = "leak";
    title = museProbe.message?.includes("Bocor") ? "BOCOR — Jendela Muse" : "Koneksi Muse bermasalah";
  } else if (museWindowIp !== "—" && local !== "—" && museWindowIp === local) {
    verdict = "leak";
    title = "BOCOR — IP jendela Muse sama dengan IP PC";
  } else if (museWindowIp !== "—" && viaProxy !== "—" && museWindowIp !== viaProxy) {
    verdict = "warn";
    title = "IP jendela Muse berbeda dengan tunnel";
  } else if (formTunnelWarn) {
    verdict = "warn";
    title = "Alamat server di formulir berbeda dengan koneksi aktif";
  }

  const cc = geo?.countryCode ? ` (${geo.countryCode})` : "";
  const lines = [
    `IP PC (Lokal): ${local || "—"}`,
    `IP Tunnel SOCKS5: ${viaProxy || "—"}${cc}`,
    `Server Tujuan: ${tunnelVpsIp || "—"}`,
    `IP Jendela Muse: ${museWindowIp}${museWindowIp === "—" ? " (buka jendela Muse lalu Periksa Koneksi lagi)" : ""}`,
  ];

  return {
    proxyOn: true,
    verdict,
    title,
    lines,
    local,
    viaProxy,
    museWindowIp,
    geo,
    tunnelVpsIp: tunnelVpsIp || "—",
    formVpsIp: formVpsIp || "—",
    formTunnelWarn,
  };
}

// ==================== LICENSE IPC ====================

ipcMain.handle("license:getStatus", async () => licenseClient.verifyOnStartup());
ipcMain.handle("license:activate", async (_e, key) => licenseClient.activate(key));
ipcMain.handle("license:deactivate", async () => {
  museWindow.closeAllMuseWindows();
  await proxy.disconnect({ waitMs: 1500 });
  return licenseClient.deactivate();
});

// ==================== APP & PROXY IPC ====================

ipcMain.handle("app:getState", async () => {
  const profile = proxy.loadProfile();
  return {
    license: licenseClient.getStatus(),
    profile,
    proxyOn: proxy.isConnected(),
    proxyError: proxy.getLastError(),
    accounts: accounts.listAccounts(),
    museWindowsOpen: museWindow.listOpenAccountIds(),
    museRuntime: museWindow.getRuntimeStats(),
    vpsProfiles: proxy.listVpsProfiles(),
    activeVpsProfileId: proxy.getActiveVpsProfileId(),
    vpsHeader: proxy.getVpsHeaderInfo(),
  };
});

ipcMain.handle("proxy:saveProfile", async (_e, profile) => {
  const current = proxy.loadProfile();
  const merged = { ...current, ...profile };
  let message = "Pengaturan koneksi disimpan.";
  if (proxy.isConnected() && proxy.tunnelTargetChanged(current, merged)) {
    museWindow.closeAllMuseWindows();
    await proxy.disconnect();
    message = "Server berubah — koneksi diputus. Klik Hubungkan lagi.";
  }
  proxy.saveProfile(merged);
  return { ok: true, message };
});

ipcMain.handle("proxy:start", async () => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const profile = proxy.loadProfile();
  proxy.saveProfile(profile);
  return proxy.connect(profile);
});

ipcMain.handle("proxy:stop", async () => {
  museWindow.closeAllMuseWindows();
  return Promise.race([
    proxy.disconnect({ waitMs: 2000 }),
    sleep(2200).then(() => ({ ok: true, message: "Koneksi diputuskan." })),
  ]);
});

ipcMain.handle("proxy:checkIp", async () => {
  const proof = await buildEgressProof();
  if (proof.proxyOn && proof.viaProxy !== "—" && proof.geo) {
    proxy.saveLastGeo(proof.geo, proof.viaProxy);
  }
  return {
    local: proof.local,
    viaProxy: proof.viaProxy,
    proxyOn: proof.proxyOn,
    geo: proof.geo,
    museWindowIp: proof.museWindowIp,
    egressProof: proof,
    vpsHeader: proxy.getVpsHeaderInfo(),
  };
});

ipcMain.handle("proxy:egressProof", async () => buildEgressProof());

ipcMain.handle("proxy:setActiveVpsProfile", async (_e, id, formPatch) => {
  if (formPatch && typeof formPatch === "object") {
    const current = proxy.loadProfile();
    proxy.saveProfile({ ...current, ...formPatch });
  }
  let message = "Profil diganti.";
  if (proxy.isConnected()) {
    museWindow.closeAllMuseWindows();
    await proxy.disconnect({ waitMs: 2000 });
    message = "Profil diganti — klik Hubungkan untuk server ini.";
  }
  if (!proxy.setActiveVpsProfileId(id)) return { ok: false, message: "Profil tidak ditemukan." };
  return {
    ok: true,
    message,
    profile: proxy.loadProfile(),
    vpsHeader: proxy.getVpsHeaderInfo(),
    vpsProfiles: proxy.listVpsProfiles(),
    activeVpsProfileId: id,
  };
});

ipcMain.handle("proxy:createVpsProfile", async (_e, name) => {
  if (proxy.isConnected()) {
    museWindow.closeAllMuseWindows();
    await proxy.disconnect({ waitMs: 2000 });
  }
  const entry = proxy.createVpsProfile(name);
  return {
    ok: true,
    message: `Profil "${entry.name}" dibuat.`,
    profile: proxy.loadProfile(),
    vpsProfiles: proxy.listVpsProfiles(),
    activeVpsProfileId: entry.id,
    vpsHeader: proxy.getVpsHeaderInfo(),
  };
});

ipcMain.handle("proxy:deleteVpsProfile", async (_e, id) => {
  if (proxy.isConnected()) return { ok: false, message: "Putuskan koneksi dulu sebelum hapus profil." };
  const res = proxy.deleteVpsProfile(id);
  if (!res.ok) return res;
  return {
    ok: true,
    message: "Profil dihapus.",
    profile: proxy.loadProfile(),
    vpsProfiles: proxy.listVpsProfiles(),
    activeVpsProfileId: proxy.getActiveVpsProfileId(),
    vpsHeader: proxy.getVpsHeaderInfo(),
  };
});

ipcMain.handle("proxy:pickPrivateKey", async () => {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const result = await dialog.showOpenDialog(win, {
    title: "Pilih Private Key SSH",
    properties: ["openFile"],
    filters: [
      { name: "SSH private key", extensions: ["pem", "key"] },
      { name: "Semua file", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePaths?.[0]) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

ipcMain.handle("cleanup:prune", async () => {
  if (proxy.isConnected()) {
    return { ok: false, message: "Putuskan koneksi dulu, tutup jendela Muse, lalu bersihkan cache." };
  }
  museWindow.closeAllMuseWindows();
  void cleanup.runBackgroundPrune();
  return { ok: true, message: "Membersihkan cache Chromium di latar belakang. Login akun tetap aman." };
});

// ==================== ACCOUNTS & ISOLATED MUSE WINDOWS ====================

ipcMain.handle("accounts:list", () => accounts.listAccounts());

ipcMain.handle("accounts:create", (_e, label) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = accounts.createAccount(label);
  return { ok: true, account: acc, accounts: accounts.listAccounts(), museWindowsOpen: museWindow.listOpenAccountIds() };
});

ipcMain.handle("accounts:update", (_e, id, patch) => {
  const updated = accounts.updateAccount(id, patch);
  if (!updated) return { ok: false, message: "Akun tidak ditemukan." };
  return { ok: true, account: updated, accounts: accounts.listAccounts() };
});

ipcMain.handle("accounts:delete", (_e, id) => {
  const removed = accounts.deleteAccount(id);
  if (!removed) return { ok: false, message: "Akun tidak ditemukan." };
  setTimeout(() => museWindow.closeMuseForAccount(id, 3000), 0);
  if (removed.partition) cleanup.scheduleRemovePartitionData(removed.partition, 10000);
  return { ok: true, accounts: accounts.listAccounts(), museWindowsOpen: museWindow.listOpenAccountIds() };
});

async function openMuseForAccount(accountId, mode) {
  const blocked = requireLicense();
  if (blocked) return blocked;

  if (proxy.isConnected()) {
    const relayMsg = await proxy.verifyRelayReady();
    if (relayMsg) return { ok: false, message: relayMsg };
    const leakMsg = await proxy.assertMuseLeakGuard();
    if (leakMsg) return { ok: false, message: leakMsg };
  }

  const account = accounts.listAccounts().find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };

  const profile = proxy.loadProfile();
  const portalUrl =
    mode === "home"
      ? proxy.normalizeMuseHomeUrl(profile.museHomeUrl)
      : proxy.normalizeMusePortalUrl(profile.museSignupUrl);

  const opened = await museWindow.openMuseWindow({ account, portalUrl });
  if (!opened.ok) return opened;
  return { ...opened, museWindowsOpen: museWindow.listOpenAccountIds(), museRuntime: museWindow.getRuntimeStats() };
}

ipcMain.handle("muse:openSignup", async (_e, id) => openMuseForAccount(id, "signup"));
ipcMain.handle("muse:openAccount", async (_e, id) => openMuseForAccount(id, "home"));

ipcMain.handle("muse:closeAll", async () => {
  museWindow.closeAllMuseWindows();
  return { ok: true, message: "Semua jendela Muse ditutup.", museWindowsOpen: [], museRuntime: museWindow.getRuntimeStats() };
});

ipcMain.handle("muse:resetSession", async (_e, accountId) => {
  const account = accounts.listAccounts().find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };
  museWindow.closeMuseForAccount(accountId, 0);
  const part = museWindow.partitionForAccount(account);
  const ses = session.fromPartition(part);
  await ses.clearStorageData();
  await ses.clearCache();
  if (typeof ses.closeAllConnections === "function") ses.closeAllConnections();
  return { ok: true, message: `Session & cookie "${account.label}" dibersihkan.` };
});

app.whenReady().then(async () => {
  installEditSupport();
  await licenseClient.verifyOnStartup();
  createMainWindow();
});

async function shutdown() {
  museWindow.closeAllMuseWindows();
  await Promise.race([proxy.disconnect(), sleep(6000)]);
  await Promise.race([cleanup.cleanupOnQuit(), sleep(8000)]);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", (event) => {
  if (shutdownFinished) return;
  if (!quitConfirmed) {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
    else {
      quitConfirmed = true;
      app.quit();
    }
    return;
  }
  event.preventDefault();
  void shutdown()
    .catch(() => {})
    .finally(() => {
      shutdownFinished = true;
      app.quit();
    });
});
