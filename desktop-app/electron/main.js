const path = require("path");
const fs = require("fs");
const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

const { app, BrowserWindow, ipcMain, dialog, session, clipboard, shell, screen } = require("electron");
const https = require("https");
const http = require("http");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");

/**
 * Direktori data permanen Arva Nexmus (`Arva-Nexmus-data`):
 * - Versi Portable (.exe): di sebelah file portable .exe
 * - Versi Installer (NSIS): di `%APPDATA%\Arva-Nexmus-data` agar akun, profil Chrome,
 *   pengaturan IMAP OTP, dan lisensi tetap aman saat update atau reinstall
 * - Mode development: di folder repo `desktop-app/Arva-Nexmus-data`
 */
function resolveWritableAppDir() {
  let targetDir = process.env.ARVA_NEXMUS_APP_DIR;
  if (!targetDir) {
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
      targetDir = path.join(process.env.PORTABLE_EXECUTABLE_DIR, "Arva-Nexmus-data");
    } else if (app.isPackaged) {
      targetDir = path.join(app.getPath("appData"), "Arva-Nexmus-data");
    } else {
      targetDir = path.join(__dirname, "..", "Arva-Nexmus-data");
    }
  }
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    return targetDir;
  } catch {
    const fallback = path.join(app.getPath("appData"), "Arva-Nexmus-data");
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

process.env.ARVA_NEXMUS_APP_DIR = resolveWritableAppDir();
process.env.TERNAK_MUSE_APP_DIR = process.env.ARVA_NEXMUS_APP_DIR;
app.setPath("userData", process.env.ARVA_NEXMUS_APP_DIR);

process.on("uncaughtException", (err) => {
  try {
    if (app.isReady()) {
      dialog.showErrorBox("Arva Nexmus — Error", String(err?.stack || err?.message || err));
    }
  } catch {
    /* ignore */
  }
});

const proxy = require("./proxy-core");
const licenseClient = require("./license-client");
const accountAutomation = require("./account-automation");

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
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("disable-default-apps");
app.commandLine.appendSwitch("disable-sync");
app.commandLine.appendSwitch("no-first-run");
app.commandLine.appendSwitch("disk-cache-size", "67108864");
app.commandLine.appendSwitch("media-cache-size", "33554432");
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=384");

const accounts = require("./accounts-store");
const museWindow = require("./muse-window");
const chromeLauncher = require("./chrome-launcher");
const totpHelper = require("./totp-helper");
const accountTransfer = require("./account-transfer");
const adbEmulator = require("./adb-emulator");
const imapOtp = require("./imap-otp");
const emailChange = require("./email-change");
const emailChangeAuto = require("./email-change-auto");
const signupWizard = require("./muse-signup-wizard");
const localApiServer = require("./local-api-server");
const musepoolStore = require("./musepool-store");
const musepoolEngine = require("./musepool-engine");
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

// Tanpa lisensi aktif tidak ada akun yang bisa dijalankan, termasuk lewat API lokal.
accounts.setLimitProvider(() => (licenseClient.isActivated() ? licenseClient.getAccountLimit() : 0));

function accountLimitError() {
  const text = accounts.limitMessage();
  return { ok: false, code: "ACCOUNT_LIMIT", message: text.charAt(0).toUpperCase() + text.slice(1) };
}

/** Lisensi aktif dan akun termasuk dalam kuota paket. */
function requireAccount(accountId) {
  return requireLicense() || (accounts.isLocked(accountId) ? accountLimitError() : null);
}

function resolveAppIconPath() {
  const candidates = [
    path.join(__dirname, "..", "build", "arva-nexmus.ico"),
    path.join(process.resourcesPath || "", "app", "build", "arva-nexmus.ico"),
    path.join(__dirname, "..", "renderer", "assets", "arva-nexmus-512.png"),
  ];
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

function createMainWindow() {
  const activated = licenseClient.isActivated();
  const appIcon = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1160,
    height: 760,
    minWidth: 820,
    minHeight: 540,
    title: activated ? "Arva Nexmus — Workspace" : "Arva Nexmus — Aktivasi Lisensi",
    icon: appIcon,
    backgroundColor: "#0B1120",
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#0B1120",
      symbolColor: "#CBD5E1",
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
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
      detail: chromeLauncher.getSnapshot().some((s) => !s.orphan)
        ? "Semua jendela Muse dan Chrome akun yang dibuka dari aplikasi akan ditutup. Profil Chrome, koneksi & daftar akun tetap tersimpan."
        : "Semua jendela Muse yang terbuka akan ditutup. Profil koneksi & daftar akun tetap tersimpan.",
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

// ==================== UI CHROME & CLIPBOARD IPC ====================

ipcMain.handle("ui:setWindowChrome", (_e, opts = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  if (typeof opts.title === "string" && opts.title.trim()) {
    mainWindow.setTitle(opts.title.trim());
  }
  if (typeof mainWindow.setMenuBarVisibility === "function") {
    mainWindow.setMenuBarVisibility(false);
  }
  if (typeof mainWindow.setTitleBarOverlay === "function") {
    const isLight = opts.theme === "light";
    mainWindow.setTitleBarOverlay({
      color: isLight ? "#F8FAFC" : "#0B1120",
      symbolColor: isLight ? "#0F172A" : "#CBD5E1",
      height: 38,
    });
  }
  return { ok: true };
});

ipcMain.handle("clipboard:readText", () => {
  try {
    return { ok: true, text: clipboard.readText() || "" };
  } catch {
    return { ok: false, text: "" };
  }
});

ipcMain.handle("clipboard:writeText", (_e, text) => {
  try {
    clipboard.writeText(String(text || ""));
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

function compareSemver(a, b) {
  const pa = String(a || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function getJson(urlStr, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        timeout: timeoutMs,
        headers: { "User-Agent": `ArvaNexmusDesktop/${app.getVersion()}` },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(data || "{}") });
          } catch {
            resolve({ status: res.statusCode, data: {} });
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Timeout menghubungi server pembaruan."));
    });
  });
}

function sendUpdateProgress(payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:updateProgress", payload);
    }
  } catch {
    /* ignore */
  }
}

function downloadFileWithProgress(urlStr, destPath, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error("Terlalu banyak redirect saat mengunduh pembaruan."));
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        timeout: 30000,
        headers: { "User-Agent": `ArvaNexmus-Desktop/${app.getVersion()}` },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          return resolve(downloadFileWithProgress(nextUrl, destPath, onProgress, redirects + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Server mengembalikan HTTP ${res.statusCode} saat mengunduh.`));
        }
        const total = Number(res.headers["content-length"] || 0);
        let received = 0;
        let lastEmit = 0;
        const hash = crypto.createHash("sha256");
        const out = fs.createWriteStream(destPath);
        res.on("data", (chunk) => {
          received += chunk.length;
          hash.update(chunk);
          const now = Date.now();
          if (now - lastEmit >= 120 || (total > 0 && received >= total)) {
            lastEmit = now;
            const percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
            onProgress({ received, total, percent });
          }
        });
        res.pipe(out);
        out.on("finish", () => {
          out.close(() => resolve({ bytes: received, sha256: hash.digest("hex") }));
        });
        out.on("error", (err) => {
          try { fs.unlinkSync(destPath); } catch {}
          reject(err);
        });
        res.on("error", (err) => {
          try { out.destroy(); fs.unlinkSync(destPath); } catch {}
          reject(err);
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Koneksi timeout saat mengunduh pembaruan."));
    });
  });
}

let updateInstallRunning = false;

ipcMain.handle("app:checkUpdate", async () => {
  const currentVersion = app.getVersion();
  const baseUrl = (process.env.ARVA_LICENSE_SERVER || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "");
  try {
    const { status, data } = await getJson(`${baseUrl}/api/desktop/releases`);
    if (status >= 400 || !data?.ok) {
      return { ok: false, currentVersion, message: "Belum dapat memuat informasi pembaruan." };
    }
    const releases = Array.isArray(data.releases) ? data.releases : [];
    const desktopReleases = releases.filter((r) => /\.exe$/i.test(r.fileName || r.downloadUrl || ""));
    const latestDesk =
      data.desktop ||
      desktopReleases.find((r) => r.version === data.latest) ||
      desktopReleases[0] ||
      null;
    const latestVersion = latestDesk?.version || data.latest || currentVersion;
    const latestRelease =
      desktopReleases.find((r) => r.version === latestVersion) ||
      latestDesk ||
      null;
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    return {
      ok: true,
      currentVersion,
      latestVersion,
      updateAvailable,
      latestRelease,
      releases: desktopReleases.length ? desktopReleases : releases,
      canSelfReplace: Boolean(process.env.PORTABLE_EXECUTABLE_FILE || app.isPackaged),
    };
  } catch {
    return { ok: false, currentVersion, message: "Server pembaruan tidak dapat dijangkau." };
  }
});

ipcMain.handle("app:installUpdate", async (_e, payload = {}) => {
  if (updateInstallRunning) {
    return { ok: false, message: "Proses pembaruan sedang berjalan…" };
  }
  const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
  const isPortableRuntime = Boolean(portableExe && fs.existsSync(portableExe));

  const version = String(payload.version || "latest").replace(/[^a-zA-Z0-9._-]/g, "");
  const allowedPrefix = (process.env.ARVA_LICENSE_SERVER || "https://nexmus.arvakreasidigital.tech").replace(/\/$/, "") + "/downloads/";

  const usePortableArtifact =
    isPortableRuntime &&
    String(payload.portableDownloadUrl || "").trim().startsWith(allowedPrefix);

  const downloadUrl = usePortableArtifact
    ? String(payload.portableDownloadUrl || "").trim()
    : String(payload.downloadUrl || "").trim();
  const expectedSha256 = (usePortableArtifact ? String(payload.portableSha256 || "") : String(payload.sha256 || ""))
    .trim()
    .toLowerCase();
  const fileName = String(
    (usePortableArtifact ? payload.portableFileName : payload.fileName) ||
      (isPortableRuntime ? `Arva-Nexmus-${version}-portable.exe` : `Arva-Nexmus-Setup-${version}.exe`)
  ).replace(/[^a-zA-Z0-9._-]/g, "");

  if (!downloadUrl.startsWith(allowedPrefix)) {
    return { ok: false, message: "Sumber unduhan pembaruan tidak valid." };
  }

  updateInstallRunning = true;
  const tmpExe = path.join(os.tmpdir(), `arva-nexmus-update-${version}-${Date.now()}.exe`);

  try {
    sendUpdateProgress({ stage: "downloading", percent: 0, message: `Mengunduh v${version}…` });
    const dl = await downloadFileWithProgress(downloadUrl, tmpExe, ({ received, total, percent }) => {
      const recMb = (received / (1024 * 1024)).toFixed(1);
      const totMb = total > 0 ? (total / (1024 * 1024)).toFixed(1) : "?";
      sendUpdateProgress({
        stage: "downloading",
        percent,
        message: `Mengunduh v${version}… ${percent}% (${recMb} / ${totMb} MB)`,
      });
    });

    if (expectedSha256 && dl.sha256 !== expectedSha256) {
      try { fs.unlinkSync(tmpExe); } catch {}
      sendUpdateProgress({ stage: "error", percent: 0, message: "Verifikasi SHA-256 gagal." });
      return { ok: false, message: "Verifikasi integritas file (SHA-256) gagal. Coba ulangi beberapa saat lagi." };
    }

    sendUpdateProgress({ stage: "installing", percent: 100, message: "Memasang pembaruan & memulai ulang aplikasi…" });

    const isInstallerExe = /setup/i.test(fileName) && !/portable/i.test(fileName);

    if (isPortableRuntime && !isInstallerExe) {
      const targetDir = path.dirname(portableExe);
      const targetExe = path.join(targetDir, fileName);
      const vbsPath = path.join(os.tmpdir(), `arva-nexmus-swap-${Date.now()}.vbs`);
      const escVbs = (s) => String(s).replace(/"/g, '""');

      // Jalankan swap lewat wscript.exe (GUI subsystem) agar 100% senyap tanpa jendela hitam Windows Terminal/CMD
      const vbsLines = [
        'Option Explicit',
        'Dim fso, sh, src, oldExe, newExe, i, copied',
        'Set fso = CreateObject("Scripting.FileSystemObject")',
        'Set sh = CreateObject("WScript.Shell")',
        `src = "${escVbs(tmpExe)}"`,
        `oldExe = "${escVbs(portableExe)}"`,
        `newExe = "${escVbs(targetExe)}"`,
        'copied = False',
        'WScript.Sleep 1200',
        'For i = 1 To 40',
        '  On Error Resume Next',
        '  Err.Clear',
        '  fso.CopyFile src, newExe, True',
        '  If Err.Number = 0 Then',
        '    copied = True',
        '    Exit For',
        '  End If',
        '  On Error GoTo 0',
        '  WScript.Sleep 700',
        'Next',
        'On Error Resume Next',
        'If copied Then',
        '  If LCase(oldExe) <> LCase(newExe) And fso.FileExists(oldExe) Then fso.DeleteFile oldExe, True',
        '  If fso.FileExists(src) Then fso.DeleteFile src, True',
        '  sh.Run Chr(34) & newExe & Chr(34), 1, False',
        'Else',
        '  sh.Run Chr(34) & src & Chr(34), 1, False',
        'End If',
        'If fso.FileExists(WScript.ScriptFullName) Then fso.DeleteFile WScript.ScriptFullName, True',
      ];
      fs.writeFileSync(vbsPath, vbsLines.join("\r\n"), "utf8");

      const child = spawn("wscript.exe", ["//B", "//Nologo", vbsPath], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();

      setTimeout(async () => {
        try {
          museWindow.closeAllMuseWindows();
          void chromeLauncher.closeAll({ reason: "vps-change" });
          await Promise.race([proxy.disconnect({ waitMs: 1000 }), sleep(1200)]);
        } catch {}
        shutdownFinished = true;
        quitConfirmed = true;
        app.quit();
      }, 450);

      return { ok: true, restarting: true, message: `Pembaruan v${version} siap. Aplikasi akan dimulai ulang otomatis…` };
    }

    if (app.isPackaged && isInstallerExe) {
      const vbsPath = path.join(os.tmpdir(), `arva-nexmus-setup-${Date.now()}.vbs`);
      const escVbs = (s) => String(s).replace(/"/g, '""');
      const vbsLines = [
        'Option Explicit',
        'Dim fso, sh, setupExe',
        'Set fso = CreateObject("Scripting.FileSystemObject")',
        'Set sh = CreateObject("WScript.Shell")',
        `setupExe = "${escVbs(tmpExe)}"`,
        'WScript.Sleep 1200',
        'On Error Resume Next',
        'sh.Run Chr(34) & setupExe & Chr(34), 1, False',
        'If fso.FileExists(WScript.ScriptFullName) Then fso.DeleteFile WScript.ScriptFullName, True',
      ];
      fs.writeFileSync(vbsPath, vbsLines.join("\r\n"), "utf8");

      const child = spawn("wscript.exe", ["//B", "//Nologo", vbsPath], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();

      setTimeout(async () => {
        try {
          museWindow.closeAllMuseWindows();
          void chromeLauncher.closeAll({ reason: "vps-change" });
          await Promise.race([proxy.disconnect({ waitMs: 1000 }), sleep(1200)]);
        } catch {}
        shutdownFinished = true;
        quitConfirmed = true;
        app.quit();
      }, 450);

      return { ok: true, restarting: true, message: `Installer v${version} siap. Aplikasi akan tertutup dan memasang pembaruan otomatis…` };
    }

    // Fallback (mode development / win-unpacked): simpan ke folder Downloads dan tampilkan
    const dlDir = app.getPath("downloads");
    const savedPath = path.join(dlDir, fileName);
    fs.copyFileSync(tmpExe, savedPath);
    try { fs.unlinkSync(tmpExe); } catch {}
    shell.showItemInFolder(savedPath);
    sendUpdateProgress({ stage: "done", percent: 100, message: `Tersimpan di Downloads: ${fileName}` });
    return {
      ok: true,
      restarting: false,
      message: `File pembaruan v${version} berhasil diunduh ke folder Downloads (${fileName}). Jalankan file tersebut untuk memperbarui.`,
    };
  } catch (e) {
    try { if (fs.existsSync(tmpExe)) fs.unlinkSync(tmpExe); } catch {}
    const msg = String(e?.message || e || "Gagal mengunduh pembaruan.");
    sendUpdateProgress({ stage: "error", percent: 0, message: msg });
    return { ok: false, message: msg };
  } finally {
    updateInstallRunning = false;
  }
});

ipcMain.handle("app:openExternalUrl", async (_e, urlStr) => {
  try {
    const u = new URL(String(urlStr || ""));
    if (u.protocol !== "https:") return { ok: false, message: "URL harus HTTPS." };
    await shell.openExternal(u.toString());
    return { ok: true };
  } catch {
    return { ok: false, message: "URL tidak valid." };
  }
});

// ==================== LICENSE IPC ====================

ipcMain.handle("license:getStatus", async () => licenseClient.verifyOnStartup());
ipcMain.handle("license:activate", async (_e, key) => licenseClient.activate(key));
ipcMain.handle("license:deactivate", async () => {
  museWindow.closeAllMuseWindows();
  void chromeLauncher.closeAll({ reason: "vps-change" });
  await proxy.disconnect({ waitMs: 1500 });
  return licenseClient.deactivate();
});

// ==================== APP & PROXY IPC ====================

function listAccountsWithChromeMeta() {
  return accounts.listAccounts().map((a) => {
    const { totpSecret, accountPassword, ...safe } = a;
    return {
      ...safe,
      hasTotp: Boolean(totpSecret),
      hasPassword: Boolean(accountPassword),
      chromeProfileSaved: chromeLauncher.hasSavedProfile(a.id),
    };
  });
}

ipcMain.handle("app:getState", async () => {
  const profile = proxy.loadProfile();
  return {
    license: licenseClient.getStatus(),
    profile,
    proxyOn: proxy.isConnected(),
    proxyError: proxy.getLastError(),
    accounts: listAccountsWithChromeMeta(),
    museWindowsOpen: museWindow.listOpenAccountIds(),
    busyAccountIds: musepoolEngine.getBusyAccountIds(),
    chromeSessions: chromeLauncher.getSnapshot(),
    museRuntime: museWindow.getRuntimeStats(),
    systemResources: musepoolEngine.getSystemResourceStats(),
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
    void chromeLauncher.closeAll({ reason: "vps-change" });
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
  void chromeLauncher.closeAll({ reason: "vps-change" });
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
    void chromeLauncher.closeAll({ reason: "vps-change" });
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
    void chromeLauncher.closeAll({ reason: "vps-change" });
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

ipcMain.handle("proxy:bulkImportVpsProfiles", async (_e, payload) => {
  const res = proxy.bulkImportVpsProfiles(payload?.rawText || "", { prefix: payload?.prefix || "IP-Klaster" });
  if (!res?.ok) return res;
  return {
    ...res,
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

ipcMain.handle("accounts:list", () => listAccountsWithChromeMeta());

ipcMain.handle("accounts:create", (_e, label) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  if (accounts.isLimitReached()) return accountLimitError();
  const acc = accounts.createAccount(label);
  return { ok: true, account: acc, accounts: accounts.listAccounts(), museWindowsOpen: museWindow.listOpenAccountIds() };
});

ipcMain.handle("accounts:update", (_e, id, patch) => {
  const safePatch = { ...(patch || {}) };
  if (safePatch.clearTotp) {
    safePatch.totpSecret = "";
    delete safePatch.clearTotp;
  } else if (typeof safePatch.totpSecret === "string") {
    const norm = totpHelper.normalizeSecret(safePatch.totpSecret);
    if (norm) safePatch.totpSecret = norm;
    else delete safePatch.totpSecret;
  }
  if (safePatch.clearPassword) {
    safePatch.accountPassword = "";
    delete safePatch.clearPassword;
  } else if (typeof safePatch.accountPassword === "string") {
    const pw = safePatch.accountPassword.trim();
    if (pw) safePatch.accountPassword = pw;
    else delete safePatch.accountPassword;
  }
  const updated = accounts.updateAccount(id, safePatch);
  if (!updated) return { ok: false, message: "Akun tidak ditemukan." };
  broadcastAccountsChanged({ accountId: id, updated: true });
  return { ok: true, account: listAccountsWithChromeMeta().find((x) => x.id === id) || updated, accounts: listAccountsWithChromeMeta() };
});

ipcMain.handle("accounts:getTotpCode", (_e, accountId) => {
  const acc = accounts.listAccounts().find((a) => a.id === accountId);
  if (!acc) return { ok: false, message: "Akun tidak ditemukan." };
  if (!acc.totpSecret) return { ok: false, message: "Secret 2FA belum diatur untuk akun ini." };
  return totpHelper.generateTotp(acc.totpSecret);
});

ipcMain.handle("transfer:export", async (_e, password) => {
  try {
    const content = accountTransfer.encrypt(accountTransfer.buildPayload(), password);
    const pick = await dialog.showSaveDialog(mainWindow, {
      title: "Simpan File Pindah Perangkat",
      defaultPath: path.join(app.getPath("documents"), `arva-nexmus-pindah-${new Date().toISOString().slice(0, 10)}.nexmus`),
      filters: [{ name: "Ekspor Arva Nexmus", extensions: ["nexmus"] }],
    });
    if (pick.canceled || !pick.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(pick.filePath, content, { encoding: "utf8", mode: 0o600 });
    return { ok: true, message: `File terenkripsi disimpan: ${path.basename(pick.filePath)}` };
  } catch (e) {
    return { ok: false, message: e.message };
  }
});

ipcMain.handle("transfer:import", async (_e, password) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  if (proxy.isConnected()) return { ok: false, message: "Putuskan koneksi VPS dulu sebelum impor." };
  try {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: "Pilih File Pindah Perangkat",
      properties: ["openFile"],
      filters: [{ name: "Ekspor Arva Nexmus", extensions: ["nexmus"] }],
    });
    if (pick.canceled || !pick.filePaths?.[0]) return { ok: false, canceled: true };
    const file = pick.filePaths[0];
    if (fs.statSync(file).size > accountTransfer.MAX_FILE_BYTES) return { ok: false, message: "Berkas terlalu besar." };
    const res = accountTransfer.applyPayload(accountTransfer.decrypt(fs.readFileSync(file, "utf8"), password));
    broadcastAccountsChanged({ restored: true });
    const parts = [`${res.added} akun ditambahkan`];
    if (res.skipped) parts.push(`${res.skipped} dilewati`);
    if (accounts.isLimitReached()) parts.push(`batas paket gratis ${licenseClient.getAccountLimit()} akun`);
    if (res.vpsAdded) parts.push(`${res.vpsAdded} profil VPS`);
    if (res.imapApplied) parts.push("pengaturan IMAP");
    return { ok: true, ...res, message: `Impor selesai: ${parts.join(", ")}.` };
  } catch (e) {
    return { ok: false, message: e.message };
  }
});

ipcMain.handle("accounts:listBackups", () => {
  return { ok: true, backups: accounts.listBackups() };
});

ipcMain.handle("accounts:restoreBackup", (_e, fileName) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const res = accounts.restoreBackup(fileName);
  if (res.ok) {
    broadcastAccountsChanged({ restored: true });
  }
  return { ...res, accounts: listAccountsWithChromeMeta() };
});

ipcMain.handle("app:getAnnouncement", async () => {
  const baseUrl = String(licenseClient.getStatus()?.serverUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/+$/, "");
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${baseUrl}/api/releases`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, announcement: null };
    const data = await res.json();
    const ann = data?.announcement || null;
    if (ann && ann.active && ann.message) {
      return { ok: true, announcement: ann };
    }
    return { ok: true, announcement: null };
  } catch {
    return { ok: false, announcement: null };
  }
});

ipcMain.handle("emulator:status", async () => {
  return adbEmulator.listOnlineEmulators();
});

ipcMain.handle("emulator:openSignup", async (_e, accountId, serial) => {
  const blocked = requireAccount(accountId);
  if (blocked) return blocked;
  const acc = accountId ? accounts.listAccounts().find((a) => a.id === accountId) : null;
  const signupUrl = proxy.loadProfile()?.museSignupUrl || "https://muse.ai/join";
  const res = await adbEmulator.openSignupOnSingleEmulator(signupUrl, serial || "");
  if (res.ok && acc && acc.status === "draft") {
    accounts.updateAccount(acc.id, { status: "registering" });
    broadcastAccountsChanged({ accountId: acc.id, updated: true });
  }
  return res;
});

ipcMain.handle("imap:getConfig", () => ({ ok: true, config: imapOtp.getSafeConfig() }));
ipcMain.handle("imap:saveConfig", (_e, patch) => imapOtp.saveConfig(patch || {}));
ipcMain.handle("imap:fetchOtps", async (_e, opts) => imapOtp.fetchRecentOtps(opts || {}));

ipcMain.handle("accounts:delete", async (_e, id) => {
  const removed = accounts.deleteAccount(id);
  if (!removed) return { ok: false, message: "Akun tidak ditemukan." };
  setTimeout(() => museWindow.closeMuseForAccount(id, 3000), 0);
  try { await chromeLauncher.close(id); } catch {}
  setTimeout(() => { void chromeLauncher.deleteProfile(id); }, 3000);
  if (removed.partition) cleanup.scheduleRemovePartitionData(removed.partition, 10000);
  return { ok: true, accounts: accounts.listAccounts(), museWindowsOpen: museWindow.listOpenAccountIds() };
});

ipcMain.handle("accounts:probeVm", async (_e, accountId) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const res = await musepoolEngine.probeAccountVmCapacity(accountId);
  if (res?.ok) {
    broadcastAccountsChanged({ accountId, vmProbed: true });
  }
  return {
    ...res,
    accounts: accounts.listAccounts(),
    systemResources: musepoolEngine.getSystemResourceStats(),
  };
});

ipcMain.handle("accounts:probeUsage", async (_e, accountId, opts = {}) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const res = await musepoolEngine.probeAccountUsage(accountId, opts);
  if (res?.ok) {
    broadcastAccountsChanged({ accountId, usageProbed: true });
  }
  return {
    ...res,
    accounts: listAccountsWithChromeMeta(),
  };
});

ipcMain.handle("accounts:probeReferral", async (_e, accountId, opts = {}) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const res = await musepoolEngine.probeAccountReferral(accountId, opts);
  if (res?.ok) {
    broadcastAccountsChanged({ accountId, referralProbed: true });
  }
  return {
    ...res,
    accounts: listAccountsWithChromeMeta(),
  };
});

ipcMain.handle("system:getResources", () => musepoolEngine.getSystemResourceStats());

function broadcastAccountsChanged(extra = {}) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("accounts:changed", {
        ...extra,
        accounts: accounts.listAccounts(),
        museWindowsOpen: museWindow.listOpenAccountIds(),
        busyAccountIds: musepoolEngine.getBusyAccountIds(),
        chromeSessions: chromeLauncher.getSnapshot(),
        museRuntime: museWindow.getRuntimeStats(),
      });
      mainWindow.webContents.send("musepool:event", {
        type: "accounts_updated",
        ...extra,
      });
    }
  } catch {
    /* ignore */
  }
}

museWindow.onAccountStatusDetected(({ accountId, status, reason }) => {
  const acc = accounts.listAccounts().find((a) => a.id === accountId);
  if (!acc) return;
  const changed = acc.status !== status || acc.statusSource !== "auto" || acc.statusReason !== reason;
  if (!changed) return;
  accounts.updateAccount(accountId, {
    status,
    statusSource: "auto",
    statusReason: reason || "",
    statusVerifiedAt: new Date().toISOString(),
  });
  broadcastAccountsChanged({ accountId, status, reason, statusChanged: acc.status !== status });
});

museWindow.onOpenWindowsChange(() => {
  broadcastAccountsChanged({ windowsChanged: true });
});

async function openMuseForAccount(accountId, mode) {
  const blocked = requireAccount(accountId);
  if (blocked) return blocked;
  if (chromeLauncher.isActive(accountId)) {
    return { ok: false, inChrome: true, message: "Akun ini sedang aktif di Chrome. Tutup Chrome akun ini dulu." };
  }

  if (!proxy.isConnected()) {
    return {
      ok: false,
      message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu sebelum membuka Muse agar IP tidak bocor.",
    };
  }

  const relayMsg = await proxy.verifyRelayReady();
  if (relayMsg) return { ok: false, message: relayMsg };
  const leakMsg = await proxy.assertMuseLeakGuard();
  if (leakMsg) return { ok: false, message: leakMsg };

  const account = accounts.listAccounts().find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };

  if (mode === "signup" && account.status === "draft") {
    accounts.updateAccount(accountId, {
      status: "registering",
      statusSource: "auto",
      statusReason: "Proses pendaftaran Muse dibuka",
      statusVerifiedAt: new Date().toISOString(),
    });
    broadcastAccountsChanged({ accountId, status: "registering" });
  }

  const profile = proxy.loadProfile();
  const portalUrl =
    mode === "home"
      ? proxy.normalizeMuseHomeUrl(profile.museHomeUrl)
      : proxy.normalizeMusePortalUrl(profile.museSignupUrl);

  const opened = await museWindow.openMuseWindow({
    account,
    portalUrl,
    reuseWithoutReload: mode === "home",
  });
  if (!opened.ok) return opened;
  return { ...opened, museWindowsOpen: museWindow.listOpenAccountIds(), museRuntime: museWindow.getRuntimeStats() };
}

ipcMain.handle("muse:openSignup", async (_e, id) => openMuseForAccount(id, "signup"));
ipcMain.handle("muse:openAccount", async (_e, id) => openMuseForAccount(id, "home"));

// ==================== CHROME LAUNCHER (profil Chrome terkunci per akun) ====================
async function openChromeForAccount(accountId, options = {}) {
  const blocked = requireAccount(accountId);
  if (blocked) return blocked;
  const account = accounts.listAccounts().find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };
  const res = await chromeLauncher.open(account, () => prepareChromeLaunch(account), options);
  broadcastAccountsChanged({ chromeChanged: true, accountId });
  if (res?.ok && !options?.initialUrl && !account.referralCode) {
    // Deteksi referral otomatis ringan setelah halaman Muse selesai termuat di Chrome
    setTimeout(() => {
      if (!chromeLauncher.isActive(accountId)) return;
      void musepoolEngine.probeAccountReferral(accountId, { force: false }).then((r) => {
        if (r?.ok && (r.referralInfo?.code || r.referralInfo?.link)) {
          broadcastAccountsChanged({ accountId, referralProbed: true });
        }
      }).catch(() => {});
    }, 6500);
  }
  return res;
}

function resolveAccountVpsKey(account, vpsProfiles, activeGlobalId, globalProfile) {
  const profId = account?.vpsProfileId || "";
  if (profId) {
    const prof = (vpsProfiles || []).find((p) => p.id === profId);
    return {
      key: prof?.vpsIp ? `ip:${prof.vpsIp}` : `prof:${profId}`,
      label: prof ? `${prof.name} (${prof.vpsIp || "tanpa IP"})` : `Profil VPS ${profId}`,
    };
  }
  const activeProf = (vpsProfiles || []).find((p) => p.id === activeGlobalId);
  const ip = activeProf?.vpsIp || globalProfile?.vpsIp || "";
  return {
    key: ip ? `ip:${ip}` : "global-default",
    label: activeProf ? `${activeProf.name} (${ip || "default"})` : (ip ? `VPS Utama (${ip})` : "VPS Utama"),
  };
}

async function openMuseInviteInChrome(payload = {}) {
  const blocked = requireLicense();
  if (blocked) return blocked;

  const targetAccountId = String(payload.targetAccountId || "").trim();
  const sourceAccountId = String(payload.sourceAccountId || "").trim();
  const externalLabel = String(payload.externalLabel || "").trim().slice(0, 60);
  let rawUrl = String(payload.inviteUrl || "").trim();
  const ignoreSameIpWarning = Boolean(payload.ignoreSameIpWarning);

  if (!targetAccountId) return { ok: false, message: "Pilih akun tujuan terlebih dahulu." };
  if (sourceAccountId && sourceAccountId === targetAccountId) {
    return { ok: false, message: "Akun asal dan akun tujuan tidak boleh sama." };
  }

  const allAccounts = accounts.listAccounts();
  const targetAcc = allAccounts.find((a) => a.id === targetAccountId);
  if (!targetAcc) return { ok: false, message: "Akun tujuan tidak ditemukan." };
  const sourceAcc = sourceAccountId ? allAccounts.find((a) => a.id === sourceAccountId) : null;

  // Cek apakah kedua akun sudah tercatat saling terhubung di Jaringan Muse
  if (sourceAcc) {
    const targetHasSource = (Array.isArray(targetAcc.museConnections) ? targetAcc.museConnections : []).some(
      (c) => c.peerAccountId === sourceAcc.id
    );
    const sourceHasTarget = (Array.isArray(sourceAcc.museConnections) ? sourceAcc.museConnections : []).some(
      (c) => c.peerAccountId === targetAcc.id
    );
    if (targetHasSource || sourceHasTarget) {
      return {
        ok: false,
        code: "ALREADY_CONNECTED",
        message: `"${sourceAcc.label}" dan "${targetAcc.label}" sudah saling terhubung di Jaringan Muse. Putuskan catatan koneksi dulu jika jaringan di Muse sudah terputus.`,
      };
    }
  }

  // Pre-flight check: deteksi apakah akun asal dan tujuan memakai server/IP VPS yang sama
  if (sourceAcc && !ignoreSameIpWarning) {
    const vpsProfiles = proxy.listVpsProfiles();
    const activeGlobalId = proxy.getActiveVpsProfileId();
    const globalProfile = proxy.loadProfile();
    const srcVps = resolveAccountVpsKey(sourceAcc, vpsProfiles, activeGlobalId, globalProfile);
    const dstVps = resolveAccountVpsKey(targetAcc, vpsProfiles, activeGlobalId, globalProfile);
    const snaps = chromeLauncher.getSnapshot();
    const srcSnap = snaps.find((s) => s.accountId === sourceAcc.id);
    const dstSnap = snaps.find((s) => s.accountId === targetAcc.id);
    const sameLiveIp = Boolean(srcSnap?.egressIp && dstSnap?.egressIp && srcSnap.egressIp !== "—" && srcSnap.egressIp === dstSnap.egressIp);

    if (sameLiveIp || srcVps.key === dstVps.key) {
      return {
        ok: false,
        code: "SAME_IP_WARNING",
        message: `Peringatan keamanan: "${sourceAcc.label}" dan "${targetAcc.label}" memakai server VPS yang sama (${dstVps.label}). Ganti profil VPS salah satu akun agar tidak terdeteksi satu klaster.`,
      };
    }
  }

  // Jika tautan belum diisi manual dan berasal dari akun lokal, ambil otomatis dari Chrome akun asal (atau cache tersimpan)
  if (!rawUrl && sourceAcc) {
    if (chromeLauncher.isActive(sourceAcc.id)) {
      const fetched = await musepoolEngine.fetchMuseNetworkInvite(sourceAcc.id);
      if (fetched?.ok && fetched.inviteUrl) {
        rawUrl = fetched.inviteUrl;
      } else if (sourceAcc.museNetworkInviteUrl) {
        rawUrl = sourceAcc.museNetworkInviteUrl;
      } else {
        return fetched || { ok: false, message: `Gagal mengambil tautan otomatis dari Chrome "${sourceAcc.label}".` };
      }
    } else if (sourceAcc.museNetworkInviteUrl) {
      rawUrl = sourceAcc.museNetworkInviteUrl;
    } else {
      return {
        ok: false,
        code: "CHROME_NOT_OPEN",
        message: `Buka Chrome milik "${sourceAcc.label}" terlebih dahulu agar tautan Jaringan Muse bisa diambil otomatis.`,
      };
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return { ok: false, message: "Tautan undangan belum tersedia atau tidak valid. Pastikan akun asal terbuka di Chrome atau tempel link https://." };
  }
  if (parsedUrl.protocol !== "https:") {
    return { ok: false, message: "Hanya tautan HTTPS yang diizinkan untuk keamanan." };
  }

  const res = await openChromeForAccount(targetAccountId, { initialUrl: parsedUrl.toString() });
  if (!res?.ok) return res;

  // Catat relasi Jaringan Muse secara lokal di metadata akun untuk audit
  const now = new Date().toISOString();
  const peerLabel = sourceAcc ? sourceAcc.label : (externalLabel || "Partner Eksternal");
  const peerId = sourceAcc ? sourceAcc.id : "";
  const appendConn = (acc, entry) => {
    const prev = Array.isArray(acc.museConnections) ? acc.museConnections : [];
    const exists = prev.some((c) => (entry.peerAccountId ? c.peerAccountId === entry.peerAccountId : c.peerLabel === entry.peerLabel));
    if (exists) return;
    accounts.updateAccount(acc.id, { museConnections: [...prev, entry] });
  };
  appendConn(targetAcc, {
    id: `mc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    peerAccountId: peerId,
    peerLabel,
    kind: sourceAcc ? "internal" : "external",
    createdAt: now,
  });
  if (sourceAcc) {
    appendConn(sourceAcc, {
      id: `mc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      peerAccountId: targetAcc.id,
      peerLabel: targetAcc.label,
      kind: "internal",
      createdAt: now,
    });
  }
  broadcastAccountsChanged({ chromeChanged: true, accountId: targetAccountId });
  return {
    ok: true,
    reused: Boolean(res.reused),
    message: `Tautan Jaringan Muse dibuka aman di Chrome "${targetAcc.label}".`,
  };
}

/** Pemeriksaan sebelum peluncuran. Kunci akun sudah aktif selama fungsi ini berjalan. */
async function prepareChromeLaunch(account) {
  const busy = () =>
    musepoolEngine.getBusyAccountIds().includes(account.id)
      ? { ok: false, message: "Akun sedang mengerjakan tugas NexPool. Tunggu selesai dulu." }
      : null;
  if (busy()) return busy();
  if (!proxy.isConnected() && !proxy.isAccountNetworkReady(account)) {
    return { ok: false, message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar IP tidak bocor." };
  }
  if (proxy.isConnected()) {
    const relayMsg = await proxy.verifyRelayReady();
    if (relayMsg) return { ok: false, message: relayMsg };
    const leakMsg = await proxy.assertMuseLeakGuard();
    if (leakMsg) return { ok: false, message: leakMsg };
  }
  if (museWindow.listOpenAccountIds().includes(account.id)) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "question",
      buttons: ["Batal", "Tutup & buka di Chrome"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: "Jendela Muse masih terbuka",
      message: `Jendela Muse "${account.label}" di aplikasi masih terbuka.`,
      detail: "Pekerjaan yang belum selesai di jendela itu akan terputus jika ditutup.",
    });
    if (response !== 1) return { ok: false, message: "Dibatalkan. Jendela Muse tetap terbuka." };
  }
  let proxyInfo;
  try {
    proxyInfo = await proxy.ensureProfileProxyRules(account.vpsProfileId || "");
  } catch (e) {
    return { ok: false, message: String(e.message || e) };
  }
  if (account.vpsProfileId && proxyInfo.profileId !== account.vpsProfileId) {
    return { ok: false, message: "Profil VPS yang diikat ke akun ini tidak tersedia. Chrome tidak dibuka lewat koneksi lain." };
  }
  if (busy()) return busy();
  museWindow.closeMuseForAccount(account.id, 0);
  return { ok: true, proxyRules: proxyInfo.rules };
}

function chromeSafe(fn) {
  return async (_e, ...args) => {
    try {
      const r = await fn(...args);
      broadcastAccountsChanged({ chromeChanged: true });
      return r;
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  };
}

ipcMain.handle("chrome:open", chromeSafe((id) => openChromeForAccount(id)));
ipcMain.handle("chrome:focus", chromeSafe((id) => chromeLauncher.focus(id)));
ipcMain.handle("chrome:close", chromeSafe((id) => chromeLauncher.close(id, { reason: "user" })));
ipcMain.handle("chrome:closeAll", chromeSafe(() => chromeLauncher.closeAll({ reason: "user" })));
ipcMain.handle("chrome:arrangeAll", chromeSafe(() => {
  const workArea = screen.getPrimaryDisplay()?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
  return chromeLauncher.arrangeWindows(workArea);
}));
ipcMain.handle("chrome:newTab", chromeSafe((id, url) => chromeLauncher.newTab(id, url)));
ipcMain.handle("chrome:resetProfile", chromeSafe(async (id) => {
  if (chromeLauncher.isActive(id)) return { ok: false, message: "Tutup Chrome akun ini dulu." };
  const r = await chromeLauncher.deleteProfile(id);
  return r.ok ? { ok: true, message: "Profil Chrome akun ini direset. Login ulang saat dibuka lagi." } : r;
}));
ipcMain.handle("chrome:forceKillOrphan", chromeSafe((id) => chromeLauncher.forceKillOrphan(id)));
ipcMain.handle("chrome:getState", () => chromeLauncher.getSnapshot());
ipcMain.handle("chrome:getConfig", () => chromeLauncher.getConfig());
ipcMain.handle("chrome:setConfig", (_e, patch) => chromeLauncher.setConfig(patch || {}));
ipcMain.handle("chrome:pickChromePath", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Pilih chrome.exe",
    properties: ["openFile"],
    filters: [{ name: "Chrome", extensions: ["exe"] }],
  });
  if (res.canceled || !res.filePaths[0]) return { ok: false, message: "Dibatalkan." };
  return { ok: true, config: chromeLauncher.setConfig({ chromePath: res.filePaths[0] }) };
});
ipcMain.handle("chrome:openExtensionStore", chromeSafe((id) => chromeLauncher.newTab(id, chromeLauncher.getConfig().museExtensionUrl)));
ipcMain.handle("chrome:openInvite", chromeSafe((payload) => openMuseInviteInChrome(payload)));
ipcMain.handle("chrome:fetchNetworkInvite", chromeSafe((accountId) => musepoolEngine.fetchMuseNetworkInvite(accountId)));
ipcMain.handle("chrome:restoreLogin", chromeSafe(async (accountId) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = accounts.listAccounts().find((a) => a.id === accountId);
  if (!acc) return { ok: false, message: "Akun tidak ditemukan." };
  const res = await accountAutomation.restoreAccountLogin(acc, {
    openChromeForAccount,
    chromeLauncher,
    totpHelper,
    imapOtp,
    accounts,
  });
  return { ...res, accounts: listAccountsWithChromeMeta() };
}));
ipcMain.handle("chrome:redeemInviteCode", chromeSafe(async (payload = {}) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = accounts.listAccounts().find((a) => a.id === payload.accountId);
  if (!acc) return { ok: false, message: "Akun tidak ditemukan." };
  const res = await accountAutomation.redeemInviteCodeForAccount(acc, payload.code, {
    openChromeForAccount,
    chromeLauncher,
    accounts,
    skipIfAlready1B: payload.skipIfAlready1B !== false,
    skipIfExpired48h: payload.skipIfExpired48h !== false,
  });
  return { ...res, accounts: listAccountsWithChromeMeta() };
}));
ipcMain.handle("chrome:removeMuseConnection", chromeSafe((accountId, connId) => {
  const all = accounts.listAccounts();
  const acc = all.find((a) => a.id === accountId);
  if (!acc) return { ok: false, message: "Akun tidak ditemukan." };
  const prev = Array.isArray(acc.museConnections) ? acc.museConnections : [];
  const removed = prev.find((c) => c.id === connId);
  const next = prev.filter((c) => c.id !== connId);
  accounts.updateAccount(accountId, { museConnections: next });
  // Hapus juga catatan koneksi balik pada akun lokal pasangannya agar kedua sisi sinkron
  if (removed?.peerAccountId) {
    const peer = all.find((a) => a.id === removed.peerAccountId);
    if (peer) {
      const peerNext = (Array.isArray(peer.museConnections) ? peer.museConnections : []).filter(
        (c) => c.peerAccountId !== accountId
      );
      accounts.updateAccount(peer.id, { museConnections: peerNext });
    }
  }
  return { ok: true, message: "Koneksi ditandai terputus. Anda bisa menghubungkan ulang kapan saja." };
}));

chromeLauncher.onChange(() => broadcastAccountsChanged({ chromeChanged: true }));
chromeLauncher.onAlert(({ accountId, message, kind }) => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("musepool:event", { type: "chrome_alert", accountId, message, kind });
    }
  } catch {
    /* ignore */
  }
});

// ==================== NATIVE GUIDED SIGNUP WIZARD IPCs ====================
signupWizard.setStateEmitter((payload) => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("signupWizard:state", payload);
    }
  } catch {
    /* ignore */
  }
});

ipcMain.handle("signupWizard:start", async (_e, accountId) => {
  const blocked = requireAccount(accountId);
  if (blocked) return blocked;
  return signupWizard.startWizard(accountId, {
    onAccountUpdated: (info) => broadcastAccountsChanged(info),
  });
});
ipcMain.handle("signupWizard:submitEmail", async (_e, payload) => signupWizard.submitEmail(payload || {}));
ipcMain.handle("signupWizard:submitOtp", async (_e, payload) => signupWizard.submitOtp(payload || {}));
ipcMain.handle("signupWizard:submitIdentity", async (_e, payload) => signupWizard.submitIdentity(payload || {}));
ipcMain.handle("signupWizard:chooseMetaAccount", async (_e, payload) => signupWizard.chooseMetaAccount(payload || {}));
ipcMain.handle("signupWizard:dismissError", async (_e, accountId) => signupWizard.dismissError(accountId));

ipcMain.handle("signupWizard:toggleBrowser", async (_e, payload) => signupWizard.toggleBrowser(payload || {}));
ipcMain.handle("signupWizard:cancel", async (_e, accountId) => signupWizard.cancelWizard(accountId));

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
  accounts.updateAccount(accountId, {
    status: "draft",
    statusSource: "auto",
    statusReason: "Session direset — perlu login ulang",
    statusVerifiedAt: new Date().toISOString(),
  });
  broadcastAccountsChanged({ accountId, status: "draft" });
  return { ok: true, message: `Session & cookie "${account.label}" dibersihkan. Status akun direset ke Draft.` };
});

// ==================== GANTI EMAIL AKUN ====================
const META_HOSTS = /(^|\.)(meta\.com|meta\.ai|facebook\.com|muse\.ai)$/i;
const findAccount = (id) => accounts.listAccounts().find((a) => a.id === id);

ipcMain.handle("emailChange:start", chromeSafe(async (accountId, newEmail) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = findAccount(accountId);
  if (!acc) return { ok: false, message: "Akun tidak ditemukan." };
  const problem = emailChange.validateNewEmail(acc, newEmail, accounts.listAccounts());
  if (problem) return { ok: false, message: problem };
  const opened = await openChromeForAccount(accountId);
  if (!opened?.ok) return opened;
  accounts.updateAccount(accountId, {
    pendingEmail: String(newEmail).trim().toLowerCase(),
    emailChangeStartedAt: new Date().toISOString(),
  });
  broadcastAccountsChanged({ accountId });
  return { ok: true, message: "Chrome akun dibuka. Tambahkan email baru di Akun Meta." };
}));

ipcMain.handle("emailChange:removeOld", chromeSafe(async (accountId) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = findAccount(accountId);
  if (!acc?.pendingEmail) return { ok: false, message: "Belum ada penggantian email yang berjalan." };
  return emailChange.removeOldEmail({
    oldEmail: acc.email,
    newEmail: acc.pendingEmail,
    evaluate: (js) => chromeLauncher.evalInTab(accountId, META_HOSTS, js),
  });
}));

async function finishEmailChange(accountId) {
  const acc = findAccount(accountId);
  if (!acc?.pendingEmail) return { ok: false, message: "Belum ada penggantian email yang berjalan." };
  // Sesi browser bawaan dibersihkan agar login ulang memakai email baru.
  // Profil Chrome sengaja dipertahankan sebagai jalan pulih bila login baru gagal.
  museWindow.closeMuseForAccount(accountId, 0);
  const ses = session.fromPartition(museWindow.partitionForAccount(acc));
  await ses.clearStorageData();
  await ses.clearCache();
  accounts.updateAccount(accountId, emailChange.finishPatch(acc));
  broadcastAccountsChanged({ accountId, status: "draft" });
  return { ok: true, message: "Email akun diperbarui. Silakan masuk ulang." };
}

ipcMain.handle("emailChange:finish", async (_e, accountId) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  emailJobs.get(accountId)?.stop();
  return finishEmailChange(accountId);
});

/** Proses otomatis per akun; tetap berjalan walau panel ditutup. */
const emailJobs = new Map();
const jobStatus = (job) =>
  job
    ? { ok: true, running: job.running, done: job.done, removed: job.removed, message: job.message }
    : { ok: true, running: false, done: false, message: "" };

ipcMain.handle("emailChange:auto", chromeSafe(async (accountId, options) => {
  const blocked = requireLicense();
  if (blocked) return blocked;
  const acc = findAccount(accountId);
  if (!acc?.pendingEmail) return { ok: false, message: "Belum ada penggantian email yang berjalan." };
  if (emailJobs.get(accountId)?.running) return jobStatus(emailJobs.get(accountId));
  const opened = await openChromeForAccount(accountId);
  if (!opened?.ok) return opened;

  let stopped = false;
  const job = { running: true, done: false, removed: false, message: "Mengamati Chrome akun…", stop: () => { stopped = true; } };
  emailJobs.set(accountId, job);
  const imapCfg = imapOtp.getSafeConfig();
  const startedMs = Date.parse(acc.emailChangeStartedAt || "");

  emailChangeAuto
    .runEmailChange(
      {
        oldEmail: acc.email,
        newEmail: acc.pendingEmail,
        autoDelete: Boolean(options?.autoDelete),
        // Data dari versi lama belum punya waktu mulai; batasi 7 hari.
        since: Number.isFinite(startedMs) ? startedMs - 120_000 : Date.now() - 7 * 86_400_000,
      },
      {
        evaluate: (js) => chromeLauncher.evalInTab(accountId, META_HOSTS, js),
        isAlive: () => chromeLauncher.isActive(accountId),
        fetchMail: async (address) => (await imapOtp.fetchRecentOtps({ emailFilter: address, limit: 10 })).items || [],
        inboxReady: Boolean(imapCfg.host && imapCfg.user && imapCfg.hasPassword),
        onStatus: (text) => { job.message = text; },
        isStopped: () => stopped,
      }
    )
    .then(async (out) => {
      if (out.done && !stopped) {
        const res = await finishEmailChange(accountId);
        job.done = Boolean(res.ok);
        job.removed = Boolean(out.removed);
        job.message = res.ok ? `${out.message} ${res.message}` : res.message;
      } else {
        job.message = out.message;
      }
    })
    .catch((e) => { job.message = `Proses otomatis berhenti: ${e.message}`; })
    .finally(() => { job.running = false; });

  return jobStatus(job);
}));

ipcMain.handle("emailChange:status", (_e, accountId) => jobStatus(emailJobs.get(accountId)));
ipcMain.handle("emailChange:stop", (_e, accountId) => {
  emailJobs.get(accountId)?.stop();
  return { ok: true };
});

ipcMain.handle("emailChange:cancel", (_e, accountId) => {
  emailJobs.get(accountId)?.stop();
  emailJobs.delete(accountId);
  accounts.updateAccount(accountId, { pendingEmail: "" });
  broadcastAccountsChanged({ accountId });
  return { ok: true };
});

// ==================== MUSEPOOL ORCHESTRATOR & MEDIA VAULT IPCs ====================

ipcMain.handle("musepool:getState", async () => {
  const guard = requireLicense();
  if (guard) return guard;
  const state = musepoolStore.getFullState(accounts.listAccounts());
  return {
    ok: true,
    ...state,
    activeWorkers: musepoolEngine.getActiveWorkerStatus(),
    proxyConnected: proxy.isConnected(),
  };
});

ipcMain.handle("musepool:createGroup", async (_e, { name, description } = {}) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.createGroup(name, description);
});

ipcMain.handle("musepool:deleteGroup", async (_e, groupId) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.deleteGroup(groupId);
});

ipcMain.handle("musepool:setPoolMember", async (_e, { accountId, patch } = {}) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.setPoolMember(accountId, patch || {});
});

ipcMain.handle("musepool:saveSkill", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.saveSkill(payload || {});
});

ipcMain.handle("musepool:deleteSkill", async (_e, skillId) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.deleteSkill(skillId);
});

ipcMain.handle("musepool:enqueuePrompt", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.enqueuePrompt(payload || {});
});

ipcMain.handle("musepool:sendChat", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.sendGroupChatMessage(payload || {});
});

ipcMain.handle("musepool:pickReferenceImage", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Pilih Foto / File Referensi untuk Muse",
    properties: ["openFile"],
    filters: [
      { name: "Gambar & Video Referensi", extensions: ["png", "jpg", "jpeg", "webp", "gif", "mp4"] },
      { name: "Semua File", extensions: ["*"] },
    ],
  });
  if (res.canceled || !res.filePaths?.length) return { ok: false, canceled: true };
  return { ok: true, filePath: res.filePaths[0], fileName: path.basename(res.filePaths[0]) };
});

ipcMain.handle("musepool:extendVideo", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.extendVideoChain(payload || {});
});

ipcMain.handle("musepool:listTasks", (_e, opts) => ({
  ok: true,
  tasks: musepoolStore.listManagedTasks(opts || {}),
}));

ipcMain.handle("musepool:cancelTask", (_e, idOrCode) => musepoolEngine.cancelManagedTask(idOrCode));

ipcMain.handle("musepool:clearChat", async (_e, groupId) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.clearGroupMessages(groupId || "grp_default");
});

ipcMain.handle("musepool:enqueueLongVideo", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.enqueueLongVideoBatch(payload || {});
});

ipcMain.handle("musepool:clearFinishedJobs", async () => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.clearFinishedJobs();
});

ipcMain.handle("musepool:stitchClips", async (_e, payload) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.stitchClipsToLongVideo(payload || {});
});

ipcMain.handle("musepool:importMedia", async (_e, { groupId = "grp_default" } = {}) => {
  const guard = requireLicense();
  if (guard) return guard;
  const pick = await dialog.showOpenDialog(mainWindow, {
    title: "Impor Video ke Media Vault",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Video", extensions: ["mp4", "webm", "mov", "mkv"] }],
  });
  if (pick.canceled || !pick.filePaths?.length) return { ok: false, canceled: true };
  const vaultDir = musepoolStore.ensureVaultDir();
  const added = [];
  for (const src of pick.filePaths) {
    try {
      const base = path.basename(src);
      const dest = path.join(vaultDir, `${Date.now().toString(36)}_${base}`);
      fs.copyFileSync(src, dest);
      const item = musepoolStore.registerMedia({
        title: base.replace(/\.[^.]+$/, ""),
        filePath: dest,
        accountLabel: "Impor Lokal",
        groupId,
        kind: "imported",
      });
      if (item) added.push(item);
    } catch {
      /* ignore individual file error */
    }
  }
  return { ok: true, count: added.length, message: `${added.length} video ditambahkan ke Media Vault.` };
});

ipcMain.handle("musepool:deleteMedia", async (_e, mediaId) => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolStore.deleteMedia(mediaId, true);
});

ipcMain.handle("musepool:revealMedia", async (_e, filePath) => {
  const guard = requireLicense();
  if (guard) return guard;
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return { ok: true };
  }
  const vaultDir = musepoolStore.ensureVaultDir();
  await shell.openPath(vaultDir);
  return { ok: true };
});

ipcMain.handle("musepool:openVaultFolder", async () => {
  const guard = requireLicense();
  if (guard) return guard;
  const vaultDir = musepoolStore.ensureVaultDir();
  await shell.openPath(vaultDir);
  return { ok: true, vaultDir };
});

ipcMain.handle("musepool:pickVaultFolder", async () => {
  const guard = requireLicense();
  if (guard) return guard;
  const pick = await dialog.showOpenDialog(mainWindow, {
    title: "Pilih Folder Penyimpanan Media Vault",
    properties: ["openDirectory", "createDirectory"],
  });
  if (pick.canceled || !pick.filePaths?.[0]) return { ok: false, canceled: true };
  const updated = musepoolStore.updateSettings({ vaultDir: pick.filePaths[0] });
  return { ok: true, settings: updated };
});

ipcMain.handle("musepool:updateSettings", async (_e, patch) => {
  const guard = requireLicense();
  if (guard) return guard;
  const updated = musepoolStore.updateSettings(patch || {});
  return { ok: true, settings: updated, message: "Pengaturan NexPool disimpan." };
});

ipcMain.handle("musepool:checkFfmpeg", async () => {
  const guard = requireLicense();
  if (guard) return guard;
  return musepoolEngine.checkFfmpeg();
});

app.on("browser-window-created", (_event, win) => {
  try {
    const icon = resolveAppIconPath();
    if (icon && win && !win.isDestroyed()) {
      win.setIcon(icon);
    }
  } catch {
    /* ignore */
  }
});

app.whenReady().then(async () => {
  installEditSupport();
  // Kill-switch: tutup semua jendela Muse seketika jika tunnel VPS putus mendadak
  proxy.onTunnelDrop(() => {
    museWindow.closeAllMuseWindows();
    void chromeLauncher.closeAll({ reason: "vps-change" });
  });
  // Forward MusePool live worker/vault events to renderer
  musepoolEngine.setEventSink((ev) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("musepool:event", ev);
      }
    } catch {
      /* ignore */
    }
  });
  try {
    await licenseClient.verifyOnStartup();
  } catch {
    /* Tetap buka jendela aplikasi agar pengguna bisa melihat status/aktivasi lisensi */
  }
  try {
    await localApiServer.initOnBoot();
  } catch {
    /* ignore local api boot error */
  }
  createMainWindow();
});

async function shutdown() {
  museWindow.closeAllMuseWindows();
  await Promise.race([chromeLauncher.closeAll({ reason: "shutdown" }), sleep(6000)]);
  await Promise.race([localApiServer.stop(), sleep(2000)]);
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
