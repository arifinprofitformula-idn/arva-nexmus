const fs = require("fs");
const path = require("path");
const os = require("os");
const dns = require("dns");
const net = require("net");
const express = require("express");
const { WebSocketServer } = require("ws");

// Load local .env file if present (zero-dependency; never overwrites existing shell env vars)
(function loadDotEnv() {
  try {
    const envPath = path.join(__dirname, ".env");
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) {
        process.env[key] = val;
      }
    }
  } catch {
    /* ignore */
  }
})();

dns.setDefaultResultOrder("ipv4first");

const proxy = require("./core/proxy-core");
const auth = require("./core/auth-store");
const userData = require("./core/user-data");
const remoteBrowser = require("./core/remote-browser");
const licenseStore = require("./core/license-store");
const orderStore = require("./core/order-store");
const scalevWebhook = require("./core/scalev-webhook");
const scalevApi = require("./core/scalev-api");
const digitalProducts = require("./core/digital-product-store");
const affiliateStore = require("./core/affiliate-store");
const { generateAgreementPdf } = require("./core/agreement-pdf");

function getReferralCodeFromReq(req) {
  const fromBody = affiliateStore.normalizeCode(req.body?.referralCode || req.query?.ref || "");
  if (fromBody) return fromBody;
  const cookieHeader = String(req.headers?.cookie || "");
  const m = /(?:^|;\s*)arva_ref=([^;]+)/i.exec(cookieHeader);
  if (!m) return "";
  try {
    return affiliateStore.normalizeCode(decodeURIComponent(m[1]));
  } catch {
    return affiliateStore.normalizeCode(m[1]);
  }
}

const app = express();
const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || "0.0.0.0";

app.set("trust proxy", 1);

// ==================== SCALEV WEBHOOK (RAW BODY FOR HMAC-SHA256) ====================
app.post("/api/webhooks/scalev", express.raw({ type: "*/*", limit: "2mb" }), (req, res) => {
  const signingSecret = String(process.env.SCALEV_WEBHOOK_SECRET || "").trim();
  const signature = req.get("x-scalev-hmac-sha256") || "";
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ""), "utf8");

  if (!signingSecret) {
    return res.status(503).json({ ok: false, message: "Scalev webhook belum dikonfigurasi di server." });
  }
  if (!scalevWebhook.verifyScalevSignature(rawBody, signature, signingSecret)) {
    return res.status(401).json({ ok: false, message: "Tanda tangan webhook tidak valid." });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ ok: false, message: "Payload JSON tidak valid." });
  }

  const parsed = scalevWebhook.parseScalevWebhookPayload(payload);
  if (!parsed.scalevOrderId) {
    return res.status(200).json({ ok: true, ignored: true, reason: "order_id kosong" });
  }

  // Deduplicate exact webhook deliveries
  if (scalevWebhook.hasProcessedEvent(parsed.eventKey)) {
    return res.status(200).json({ ok: true, deduplicated: true });
  }

  // Validate purchased plan strictly via Scalev variant_unique_id (or existing saved order)
  const existingOrder = orderStore.findOrderByExternalId(parsed.scalevOrderId);
  const digitalOrder = digitalProducts.findOrderByExternalId(parsed.scalevOrderId);
  if (digitalOrder) {
    if (parsed.isPaidEvent) {
      const fulfilledProduct = digitalProducts.fulfill(parsed.scalevOrderId);
      if (!fulfilledProduct.ok) return res.status(500).json({ ok: false, message: fulfilledProduct.message });
      if (fulfilledProduct.order.category === "ecourse" && fulfilledProduct.order.academyModuleId) {
        const entitlement = orderStore.grantUserAcademyModule(fulfilledProduct.order.buyerId, fulfilledProduct.order.academyModuleId, {
          orderId: fulfilledProduct.order.id,
          grantedBy: "scalev_webhook",
        });
        if (!entitlement.ok) return res.status(500).json({ ok: false, message: entitlement.message });
      }
      scalevWebhook.markEventProcessed(parsed.eventKey, { status: "digital_product_fulfilled", orderId: digitalOrder.id });
      return res.status(200).json({ ok: true, fulfilled: true, productOrderId: digitalOrder.id, alreadyFulfilled: Boolean(fulfilledProduct.alreadyFulfilled) });
    }
    scalevWebhook.markEventProcessed(parsed.eventKey, { status: "digital_product_payment_pending", orderId: digitalOrder.id });
    return res.status(200).json({ ok: true, recorded: true, productOrderId: digitalOrder.id });
  }
  let planInfo = scalevWebhook.resolvePlanFromScalevItems(parsed.items, process.env);
  if (!planInfo.ok && existingOrder) {
    planInfo = {
      ok: true,
      variantUniqueId: existingOrder.variantUniqueId || "",
      includeAndroid: Boolean(existingOrder.includeAndroid),
      orderType: existingOrder.orderType || "new_license",
      quantity: existingOrder.quantity || 1,
    };
  }

  if (!planInfo.ok) {
    scalevWebhook.markEventProcessed(parsed.eventKey, { status: "ignored_variant", orderId: parsed.scalevOrderId });
    return res.status(200).json({ ok: true, ignored: true, reason: planInfo.reason });
  }

  // Handle order.created (record unpaid order without unlocking access)
  if (parsed.isOrderCreated && !parsed.isPaidEvent) {
    const existingUser = parsed.customerEmail ? auth.findUserByEmail(parsed.customerEmail) : null;
    const up = orderStore.upsertScalevOrder({
      externalOrderId: parsed.scalevOrderId,
      userId: existingOrder?.userId || (existingUser ? existingUser.id : ""),
      userName: parsed.customerName,
      userEmail: parsed.customerEmail,
      userPhone: parsed.customerPhone,
      quantity: planInfo.quantity,
      plan: existingOrder?.plan || planInfo.plan || "",
      includeAndroid: planInfo.includeAndroid,
      orderType: existingOrder?.orderType || planInfo.orderType || "new_license",
      targetLicenseId: existingOrder?.targetLicenseId || "",
      targetLicenseKeyMasked: existingOrder?.targetLicenseKeyMasked || "",
      variantUniqueId: planInfo.variantUniqueId,
      totalAmount: parsed.totalAmount,
      paymentMethod: parsed.paymentMethod,
      pgReferenceId: parsed.pgReferenceId,
    });
    scalevWebhook.markEventProcessed(parsed.eventKey, { status: "recorded", orderCode: up.order?.orderCode || "" });
    return res.status(200).json({ ok: true, recorded: true, orderCode: up.order?.orderCode || "" });
  }

  // Handle payment.received / order.payment_status_changed (paid / settled) — ONLY place access is unlocked!
  if (parsed.isPaidEvent) {
    const buyerEmail = parsed.customerEmail || existingOrder?.userEmail || "";
    const buyerName = parsed.customerName || existingOrder?.userName || "Pelanggan Nexmus";
    const acct = auth.ensurePaidBuyerAccount({ name: buyerName, email: buyerEmail });
    if (!acct.ok) {
      return res.status(200).json({ ok: true, ignored: true, reason: acct.message });
    }

    const effectiveOrderType = existingOrder?.orderType || planInfo.orderType || "new_license";
    let targetLicenseId = existingOrder?.targetLicenseId || "";
    let targetLicenseKeyMasked = existingOrder?.targetLicenseKeyMasked || "";
    if (effectiveOrderType === "android_upgrade" && !targetLicenseId) {
      // Fallback: find the buyer's active Windows-only license if webhook arrived directly from Scalev
      const userLics = licenseStore.listLicensesByUser(acct.user.id);
      const desktopOnly = userLics.find((l) => l.active && l.includeAndroid === false);
      if (desktopOnly) {
        targetLicenseId = desktopOnly.id;
        targetLicenseKeyMasked = orderStore.maskLicenseKey(desktopOnly.key);
      }
    }

    const fulfilled = orderStore.fulfillScalevOrder({
      externalOrderId: parsed.scalevOrderId,
      userId: existingOrder?.userId || acct.user.id,
      userName: acct.user.name,
      userEmail: acct.user.email,
      userPhone: parsed.customerPhone || existingOrder?.userPhone || "",
      quantity: planInfo.quantity,
      plan: existingOrder?.plan || planInfo.plan || "",
      includeAndroid: planInfo.includeAndroid,
      orderType: effectiveOrderType,
      targetLicenseId,
      targetLicenseKeyMasked,
      referralCode: existingOrder?.referralCode || "",
      variantUniqueId: planInfo.variantUniqueId,
      totalAmount: parsed.totalAmount,
      paymentMethod: parsed.paymentMethod,
      pgReferenceId: parsed.pgReferenceId,
    });

    if (fulfilled.ok && fulfilled.order) {
      try {
        affiliateStore.recordCommissionForPaidOrder(fulfilled.order, {
          licenseStore,
          authStore: auth,
        });
      } catch {
        /* never fail webhook due to affiliate logging */
      }
    }

    scalevWebhook.markEventProcessed(parsed.eventKey, {
      status: fulfilled.alreadyFulfilled ? "already_fulfilled" : "fulfilled",
      orderCode: fulfilled.order?.orderCode || "",
    });

    // Respond 200 immediately so Scalev does not time out or retry
    res.status(200).json({
      ok: true,
      fulfilled: true,
      alreadyFulfilled: Boolean(fulfilled.alreadyFulfilled),
      orderCode: fulfilled.order?.orderCode || "",
    });

    // Send onboarding / password-setup email asynchronously after 200 response
    if (fulfilled.ok && !fulfilled.alreadyFulfilled) {
      const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
      const origin = process.env.APP_BASE_URL || `${proto}://${req.get("host")}`;
      void auth.sendScalevAccessEmail({
        user: acct.user,
        isNewUser: acct.isNewUser,
        setupToken: acct.setupToken,
        orderCode: fulfilled.order.orderCode,
        planName: fulfilled.order.planName,
        issuedKeys: fulfilled.issuedKeys || [],
        originUrl: origin,
      });
    }
    return;
  }

  // Acknowledge other Scalev events cleanly
  scalevWebhook.markEventProcessed(parsed.eventKey, { status: "ignored_event", event: parsed.event });
  return res.status(200).json({ ok: true, ignored: true });
});

app.use(express.json({ limit: "6mb" }));

// Initialize multi-user store & migrate legacy single-user data to primary admin
auth.loadStore();
const primaryAdmin = auth.getPrimaryAdmin();
if (primaryAdmin) {
  userData.migrateLegacyDataToAdmin(primaryAdmin.id);
}

/** Track which user owns the currently active SSH tunnel (prevents cross-user exposure). */
let activeTunnelOwnerId = null;

// Static PWA & frontend assets (index disabled so "/" serves landing.html)
const PUBLIC_DIR = path.join(__dirname, "public");
const DOWNLOADS_DIR = path.join(PUBLIC_DIR, "downloads");

function findLatestBinaryInDownloads(ext, filterFn = null) {
  try {
    if (!fs.existsSync(DOWNLOADS_DIR)) return null;
    const files = fs
      .readdirSync(DOWNLOADS_DIR)
      .filter((f) => f.toLowerCase().endsWith(ext) && /^[a-zA-Z0-9._-]+$/.test(f))
      .filter((f) => (typeof filterFn === "function" ? filterFn(f) : true))
      .map((f) => {
        const full = path.join(DOWNLOADS_DIR, f);
        const stat = fs.statSync(full);
        return { name: f, full, size: stat.size, mtimeMs: stat.mtimeMs };
      })
      .filter((f) => f.size > 0)
      .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }) || b.mtimeMs - a.mtimeMs);
    return files[0] || null;
  } catch {
    return null;
  }
}

function resolveDownloadAsset(preferredFileName, ext, opts = {}) {
  const safePreferred = preferredFileName ? path.basename(String(preferredFileName).trim()) : "";
  if (safePreferred && /^[a-zA-Z0-9._-]+$/.test(safePreferred)) {
    const exactPath = path.join(DOWNLOADS_DIR, safePreferred);
    if (fs.existsSync(exactPath)) {
      const stat = fs.statSync(exactPath);
      if (stat.size > 0) {
        return {
          available: true,
          fileName: safePreferred,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
          url: `/downloads/${encodeURIComponent(safePreferred)}`,
        };
      }
    }
  }
  const fallback = opts.allowFallback === false ? null : findLatestBinaryInDownloads(ext, opts.filterFn);
  if (fallback) {
    return {
      available: true,
      fileName: fallback.name,
      sizeBytes: fallback.size,
      updatedAt: fallback.mtimeMs ? new Date(fallback.mtimeMs).toISOString() : "",
      url: `/downloads/${encodeURIComponent(fallback.name)}`,
    };
  }
  return {
    available: false,
    fileName: safePreferred || "",
    sizeBytes: 0,
    updatedAt: "",
    url: safePreferred ? `/downloads/${encodeURIComponent(safePreferred)}` : "",
  };
}

// Serve /downloads/:filename BEFORE express.static so MIME types, attachment headers, and fallbacks always apply
app.get("/downloads/:filename", (req, res) => {
  const safeName = path.basename(req.params.filename || "");
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return res.status(400).send("Nama file tidak valid.");
  }
  let filePath = path.join(DOWNLOADS_DIR, safeName);
  let actualName = safeName;

  if (!fs.existsSync(filePath)) {
    const ext = safeName.toLowerCase().endsWith(".apk")
      ? ".apk"
      : safeName.toLowerCase().endsWith(".exe")
        ? ".exe"
        : "";
    const fallback = ext ? findLatestBinaryInDownloads(ext) : null;
    if (fallback) {
      filePath = fallback.full;
      actualName = fallback.name;
    } else {
      return res.status(404).send("File unduhan belum tersedia di server.");
    }
  }

  res.setHeader("Cache-Control", "no-store");
  if (actualName.toLowerCase().endsWith(".apk")) {
    res.setHeader("Content-Type", "application/vnd.android.package-archive");
  } else if (actualName.toLowerCase().endsWith(".exe")) {
    res.setHeader("Content-Type", "application/octet-stream");
  }
  res.download(filePath, actualName);
});

app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (
        filePath.endsWith(".js") ||
        filePath.endsWith(".css") ||
        filePath.endsWith(".html") ||
        filePath.endsWith("manifest.webmanifest")
      ) {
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

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ ok: false, message: "Akses ditolak. Khusus Administrator." });
  }
  next();
}

function isTunnelOwnedBy(userId) {
  return proxy.isConnected() && activeTunnelOwnerId === userId;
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

function sanitizeProfile(profile) {
  if (!profile) return null;
  const { sshPassword, keyPassphrase, ...safe } = profile;
  return {
    ...safe,
    hasSshPassword: Boolean(sshPassword && String(sshPassword).length > 0),
    hasKeyPassphrase: Boolean(keyPassphrase && String(keyPassphrase).length > 0),
  };
}

function safeErrorMessage(err, fallback = "Terjadi kesalahan pada server.") {
  const raw = String(err?.message || err || "").trim();
  if (!raw) return fallback;
  if (/password|passphrase|privatekey|begin.*private key/i.test(raw)) {
    return "Autentikasi gagal. Periksa kembali kredensial server Anda.";
  }
  return raw.slice(0, 220);
}

async function buildEgressProof(userId) {
  const profile = userData.loadMergedProfile(userId);
  const local = await proxy.getPublicIpDirect();
  const formVpsIp = (profile.vpsIp || "").trim();
  const ownedOn = isTunnelOwnedBy(userId);

  if (!ownedOn) {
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
      tunnelVpsIp: "—",
      formVpsIp: formVpsIp || "—",
      formTunnelWarn: false,
    };
  }

  const tunnel = proxy.getActiveProfile();
  const tunnelVpsIp = (tunnel.vpsIp || "").trim();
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
        : "Keterangan: Gagal memeriksa IP melalui server. Coba Putuskan Koneksi lalu Hubungkan kembali."
    );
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

function getFullState(session) {
  const userId = session.userId;
  const isAdmin = session.role === "admin";
  const profile = userData.loadMergedProfile(userId);
  return {
    currentUser: {
      id: session.userId,
      username: session.username,
      name: session.name,
      role: session.role,
    },
    profile: sanitizeProfile(profile),
    proxyOn: isTunnelOwnedBy(userId),
    proxyError: isTunnelOwnedBy(userId) && proxy.getLastError() ? safeErrorMessage(proxy.getLastError()) : "",
    accounts: userData.listAccounts(userId),
    vpsProfiles: userData.listVpsProfiles(userId),
    activeVpsProfileId: userData.getActiveVpsProfileId(userId),
    vpsHeader: userData.getVpsHeaderInfo(userId),
    activityCount: userData.getActivities(userId).length,
    browserRuntime: remoteBrowser.getRuntimeStats(userId),
    serverInfo: isAdmin
      ? {
          port: PORT,
          hostname: os.hostname(),
          platform: process.platform,
        }
      : null,
  };
}

// ==================== PUBLIC & AUTH ROUTES ====================

app.get("/", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "landing.html"));
});

app.get("/kontak", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "kontak.html"));
});

app.get("/kebijakan-refund", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "kebijakan-refund.html"));
});

app.get("/kebijakan-privasi", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "kebijakan-privasi.html"));
});

app.get("/panduan-proxy", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "panduan-proxy.html"));
});

app.get("/panduan-email-otp", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "panduan-email-otp.html"));
});

app.get("/login", (req, res) => {
  if (auth.getSession(req)) return res.redirect("/app");
  res.sendFile(path.join(PUBLIC_DIR, "login.html"));
});

app.get("/register", (req, res) => {
  if (auth.getSession(req)) return res.redirect("/app");
  res.sendFile(path.join(PUBLIC_DIR, "register.html"));
});

app.get("/forgot-password", (req, res) => {
  if (auth.getSession(req)) return res.redirect("/app");
  res.sendFile(path.join(PUBLIC_DIR, "forgot-password.html"));
});

app.get("/reset-password", (req, res) => {
  if (auth.getSession(req)) return res.redirect("/app");
  res.sendFile(path.join(PUBLIC_DIR, "reset-password.html"));
});

app.get("/checkout", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "checkout.html"));
});

app.get("/payment/:orderCode", (req, res) => {
  if (!auth.getSession(req)) {
    return res.redirect(`/login?next=${encodeURIComponent(`/payment/${req.params.orderCode}`)}`);
  }
  res.sendFile(path.join(PUBLIC_DIR, "payment.html"));
});

app.get(["/app", "/app/*"], (req, res) => {
  if (!auth.getSession(req)) return res.redirect("/login");
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/browser/:accountId", (req, res) => {
  const sess = auth.getSession(req);
  if (!sess) return res.redirect("/login");
  const acc = userData.findAccount(sess.userId, req.params.accountId);
  if (!acc) return res.redirect("/app#accounts");
  res.sendFile(path.join(PUBLIC_DIR, "browser.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, status: "running" });
});

app.get("/api/auth/public-config", (_req, res) => {
  res.json({ ok: true, ...auth.getAuthSettings() });
});

// ==================== PUBLIC DESKTOP LICENSE APIs ====================

app.post("/api/license/activate", (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`lic:${ip}`, 30)) {
    return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan aktivasi. Coba beberapa menit lagi." });
  }
  const result = licenseStore.activateDevice(req.body || {});
  if (!result.ok) return res.status(result.status || 400).json(result);
  res.json(result);
});

app.post("/api/license/verify", (req, res) => {
  const result = licenseStore.verifyDevice(req.body || {});
  if (!result.ok) return res.status(403).json(result);
  res.json(result);
});

app.post("/api/license/deactivate", (req, res) => {
  const result = licenseStore.deactivateDevice(req.body || {});
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ==================== DESKTOP RELEASES & CHANGELOG API ====================

const RELEASES_FILE = path.join(__dirname, "releases.json");

function loadDesktopReleases() {
  try {
    const parsed = fs.existsSync(RELEASES_FILE)
      ? JSON.parse(fs.readFileSync(RELEASES_FILE, "utf8"))
      : {};
    const releases = Array.isArray(parsed.releases) ? parsed.releases : [];
    const latestDeskMeta =
      releases.find((r) => /\.exe$/i.test(r.fileName || r.downloadUrl || "")) ||
      releases.find((r) => r.version === parsed.latest) ||
      { version: parsed.latest || "1.0.0", fileName: "Arva-Nexmus-1.0.0-portable.exe" };

    const deskAsset = resolveDownloadAsset(latestDeskMeta.fileName || "Arva-Nexmus-Setup-1.0.0.exe", ".exe");
    const portablePreferred =
      latestDeskMeta.portableFileName ||
      (/portable/i.test(latestDeskMeta.fileName || "") ? latestDeskMeta.fileName : "");
    const portableAsset = resolveDownloadAsset(portablePreferred, ".exe", {
      filterFn: (f) => /portable/i.test(f),
    });
    const androidMeta = parsed.android || { version: "1.1.0", fileName: "Arva-Nexmus-Android-1.1.0.apk" };
    const androidAsset = resolveDownloadAsset(androidMeta.fileName || "Arva-Nexmus-Android-1.1.0.apk", ".apk");

    const extractVer = (fn) => {
      const m = /(\d+\.\d+\.\d+)/.exec(String(fn || ""));
      return m ? m[1] : "";
    };
    const deskFile = deskAsset.fileName || latestDeskMeta.fileName || "Arva-Nexmus-Setup-1.0.0.exe";
    const deskVer = (deskAsset.available && extractVer(deskFile)) || latestDeskMeta.version || parsed.latest || "1.0.0";
    const portableFile = portableAsset.fileName || portablePreferred || "";
    const portableVer = (portableAsset.available && extractVer(portableFile)) || deskVer;
    const apkFile = androidAsset.fileName || androidMeta.fileName || "Arva-Nexmus-Android-1.1.0.apk";
    const apkVer = (androidAsset.available && extractVer(apkFile)) || androidMeta.version || "1.1.0";

    return {
      product: parsed.product || "Arva Nexmus Desktop",
      latest: deskVer,
      desktop: {
        ...latestDeskMeta,
        version: deskVer,
        fileName: deskFile,
        downloadUrl: deskAsset.url || `/downloads/${encodeURIComponent(deskFile)}`,
        available: deskAsset.available,
        sizeBytes: deskAsset.sizeBytes,
        updatedAt: deskAsset.updatedAt || latestDeskMeta.releaseDate || "",
        isInstaller: /setup/i.test(deskFile) && !/portable/i.test(deskFile),
      },
      desktopPortable: {
        version: portableVer,
        fileName: portableFile,
        downloadUrl: portableAsset.url || (portableFile ? `/downloads/${encodeURIComponent(portableFile)}` : ""),
        available: Boolean(portableAsset.available && portableFile && portableFile !== deskFile),
        sizeBytes: portableAsset.sizeBytes,
        updatedAt: portableAsset.updatedAt || latestDeskMeta.releaseDate || "",
        sha256: latestDeskMeta.portableSha256 || "",
      },
      android: {
        ...androidMeta,
        version: apkVer,
        fileName: apkFile,
        downloadUrl: androidAsset.url || `/downloads/${encodeURIComponent(apkFile)}`,
        available: androidAsset.available,
        sizeBytes: androidAsset.sizeBytes,
        updatedAt: androidAsset.updatedAt || androidMeta.releaseDate || "",
      },
      releases,
    };
  } catch {
    const deskAsset = resolveDownloadAsset("Arva-Nexmus-1.0.0-portable.exe", ".exe");
    const androidAsset = resolveDownloadAsset("Arva-Nexmus-Android-1.1.0.apk", ".apk");
    return {
      product: "Arva Nexmus Desktop",
      latest: "1.0.0",
      desktop: { version: "1.0.0", ...deskAsset, downloadUrl: deskAsset.url },
      android: { version: "1.1.0", ...androidAsset, downloadUrl: androidAsset.url },
      releases: [],
    };
  }
}

app.get("/api/desktop/latest", (_req, res) => {
  const data = loadDesktopReleases();
  const latestRelease =
    data.releases.find((r) => r.version === data.latest) || data.releases[0] || null;
  res.json({ ok: true, latest: data.latest, release: latestRelease });
});

app.get("/api/desktop/releases", (_req, res) => {
  const data = loadDesktopReleases();
  res.json({ ok: true, ...data });
});

app.get("/api/catalog", (_req, res) => {
  res.json({
    ok: true,
    catalog: orderStore.getCatalog(),
    paymentInfo: auth.getPaymentInfo(),
    demoVideos: auth.getDemoVideos(),
    scalevDirectPaylink: scalevApi.isDirectPaylinkConfigured(process.env),
  });
});

app.get("/payment-success", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "payment-success.html"));
});

// ==================== KATALOG PRODUK PUBLIK ====================

app.get(["/products", "/products/:slug", "/order/:slug"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "shop.html"));
});

app.get("/api/public/products", (_req, res) => {
  res.json({ ok: true, products: digitalProducts.listPublic() });
});

/** Validasi produk, stok, dan nomor WhatsApp sebelum akun dibuat atau stok dicadangkan. */
function checkDigitalOrder(body = {}) {
  const product = digitalProducts.listPublic().find((p) => p.id === String(body.productId || ""));
  if (!product) return { ok: false, status: 404, message: "Produk tidak tersedia." };
  if (!scalevApi.isApiPaylinkReady(process.env)) return { ok: false, status: 503, message: "Integrasi Scalev belum siap. Hubungi administrator." };
  const phone = String(body.phone || "").trim();
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 9 || digits.length > 15) return { ok: false, status: 400, message: "Masukkan nomor WhatsApp aktif yang valid (9–15 digit)." };
  const inventory = ["account", "license"].includes(product.category);
  const quantity = Math.floor(Number(body.quantity || 1));
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > (inventory ? 20 : 1)) return { ok: false, status: 400, message: inventory ? "Jumlah pembelian harus 1 sampai 20." : "Kategori ini dibeli satu unit per transaksi." };
  if (inventory && product.stock < quantity) return { ok: false, status: 409, message: `Stok tidak mencukupi. Tersedia ${product.stock} akses.` };
  return { ok: true, product: digitalProducts.getProduct(product.id), phone, quantity };
}

async function createDigitalPayment(res, { product, phone, quantity }, buyer) {
  const reserved = digitalProducts.reserve(product.id, quantity, buyer);
  if (!reserved.ok) return res.status(409).json(reserved);
  try {
    const paid = await scalevApi.createScalevPaylinkOrder({
      customerName: buyer.name,
      customerEmail: buyer.email,
      customerPhone: phone,
      quantity: reserved.order.quantity,
      variantUniqueId: product.variantUniqueId,
    }, process.env);
    if (!paid.ok) {
      digitalProducts.release(reserved.order.id);
      return res.status(502).json({ ok: false, message: paid.message || "Gagal membuat pembayaran Scalev." });
    }
    const scalevAmount = Number(paid.totalAmount);
    if (Number.isFinite(scalevAmount) && scalevAmount > 0 && scalevAmount !== reserved.order.totalAmount) {
      digitalProducts.release(reserved.order.id);
      return res.status(409).json({ ok: false, message: "Harga varian Scalev tidak sama dengan harga produk. Admin perlu menyamakan harga katalog sebelum checkout dapat dilanjutkan." });
    }
    const attached = digitalProducts.attachPayment(reserved.order.id, { externalOrderId: paid.externalOrderId, paymentUrl: paid.redirectUrl, totalAmount: paid.totalAmount });
    if (!attached.ok) return res.status(500).json(attached);
    return res.json({ ok: true, order: { id: reserved.order.id, productName: product.name, quantity: reserved.order.quantity, totalAmount: paid.totalAmount || reserved.order.totalAmount }, paymentUrl: paid.redirectUrl });
  } catch (err) {
    digitalProducts.release(reserved.order.id);
    console.error("[Digital products] Scalev checkout failed:", err?.message || err);
    return res.status(502).json({ ok: false, message: "Koneksi ke Scalev gagal. Coba lagi." });
  }
}

/** Checkout dari halaman publik: pengunjung yang belum login sekaligus mendaftar akun. */
app.post("/api/public/checkout", async (req, res) => {
  if (!auth.checkRateLimit(`public-checkout:${req.ip}`, 12)) return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan checkout. Coba beberapa saat lagi." });
  const body = req.body || {};
  const checked = checkDigitalOrder(body);
  if (!checked.ok) return res.status(checked.status).json({ ok: false, message: checked.message });

  const sess = auth.getSession(req);
  if (sess) return createDigitalPayment(res, checked, { id: sess.userId, email: sess.email, name: sess.name || sess.username });

  const name = String(body.name || "").trim().slice(0, 100);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
  if (name.length < 2) return res.status(400).json({ ok: false, field: "name", message: "Nama lengkap wajib diisi (min. 2 karakter)." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, field: "email", message: "Masukkan alamat email aktif yang valid." });
  if (auth.findUserByEmail(email)) return res.status(409).json({ ok: false, code: "EMAIL_EXISTS", field: "email", message: "Email ini sudah terdaftar. Silakan masuk untuk melanjutkan pembelian." });

  const reg = auth.registerUser({ name, email, password: String(body.password || ""), role: "user" });
  if (!reg.ok) return res.status(400).json({ ok: false, message: reg.message });
  auth.setSessionCookie(req, res, auth.createSession(reg.user));
  userData.recordActivity(reg.user.id, "system", "Akun member dibuat", `Lewat pembelian produk: ${checked.product.name}`, "success");
  return createDigitalPayment(res, checked, { id: reg.user.id, email: reg.user.email, name: reg.user.name });
});

// ==================== PUBLIC / AUTHENTICATED CHECKOUT API ====================

function extractClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "—";
}

// Per-code async mutex so concurrent checkouts cannot race past the last promo slot
const discountCodeLocks = new Map();
function withDiscountLock(code, fn) {
  const key = String(code || "").trim().toUpperCase();
  if (!key) return fn();
  const prev = discountCodeLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => next);
  discountCodeLocks.set(key, chained);
  return prev.then(fn).finally(() => {
    release();
    if (discountCodeLocks.get(key) === chained) {
      discountCodeLocks.delete(key);
    }
  });
}

function validateDiscountQuotaLocally(discCheck, { code, qty = 1, userId = "", userEmail = "" }) {
  const cleanCode = String(discCheck?.code || code || "").trim().toUpperCase();
  if (!cleanCode) return { ok: true };
  const local = orderStore.countDiscountCodeUsage(cleanCode, userId, userEmail);

  const usageLimit = Math.max(0, Math.floor(Number(discCheck?.usageLimit || 0)));
  const isUsageLimit = Boolean(discCheck?.isUsageLimit && usageLimit > 0);
  if (isUsageLimit) {
    const scalevUsed = Math.max(0, Math.floor(Number(discCheck?.currentUsage || 0)));
    const effectiveUsed = Math.max(scalevUsed, local.usedOrders, local.usedLicenses);
    const remaining = Math.max(0, usageLimit - effectiveUsed);
    if (remaining <= 0) {
      return { ok: false, message: "Kuota pemakaian kode promo sudah habis." };
    }
    if (qty > remaining) {
      return {
        ok: false,
        message: `Sisa kuota kode promo hanya ${remaining} lisensi. Kurangi jumlah pesanan Anda.`,
      };
    }
  }

  const limitPerCustomer = Math.max(0, Math.floor(Number(discCheck?.limitPerCustomer || 0)));
  const isLimitPerCustomer = Boolean(discCheck?.isLimitPerCustomer && limitPerCustomer > 0);
  if (isLimitPerCustomer && (userId || userEmail)) {
    const userUsed = Math.max(local.userUsedOrders, local.userUsedLicenses);
    if (userUsed >= limitPerCustomer) {
      return { ok: false, message: "Anda sudah pernah menggunakan kode promo ini." };
    }
    if (userUsed + qty > limitPerCustomer) {
      return {
        ok: false,
        message: `Kode promo ini maksimal ${limitPerCustomer} lisensi per akun.`,
      };
    }
  }

  return { ok: true };
}

app.post("/api/checkout/check-discount", async (req, res) => {
  try {
    const ip = extractClientIp(req);
    if (!auth.checkRateLimit(`disc:${ip}`, 30)) {
      return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan. Coba sebentar lagi." });
    }
    const body = req.body || {};
    const code = String(body.code || "").trim().toUpperCase().slice(0, 40);
    if (!code) {
      return res.status(400).json({ ok: false, message: "Masukkan kode promo terlebih dahulu." });
    }
    const rawQty = Math.floor(Number(body.quantity) || 1);
    const qty = Math.max(1, Math.min(50, rawQty));
    const resolvedPlan = orderStore.resolvePlan({ plan: body.plan, includeAndroid: body.includeAndroid });
    const includeAndroid = resolvedPlan.includeAndroid;
    const subtotal = resolvedPlan.unitPrice * qty;

    if (!scalevApi.isDirectPaylinkConfigured(process.env)) {
      return res.status(400).json({ ok: false, message: "Kode promo Scalev belum aktif di server." });
    }

    const check = await scalevApi.checkScalevDiscountCode(
      { code, plan: resolvedPlan.plan, includeAndroid, quantity: qty, subtotal },
      process.env
    );
    if (!check.ok) {
      return res.status(400).json({ ok: false, message: check.message || "Kode promo tidak valid." });
    }

    const sess = auth.getSession(req);
    const quotaCheck = validateDiscountQuotaLocally(check, {
      code: check.code || code,
      qty,
      userId: sess?.userId || "",
      userEmail: sess?.email || String(body.email || "").trim().toLowerCase(),
    });
    if (!quotaCheck.ok) {
      return res.status(400).json({ ok: false, message: quotaCheck.message });
    }

    let discountAmount = Number(check.discountAmount || 0);
    if (discountAmount <= 0 && check.discountPercent > 0) {
      discountAmount = Math.round((subtotal * check.discountPercent) / 100);
    }
    discountAmount = Math.min(subtotal, Math.max(0, discountAmount));
    const finalTotal = Math.max(0, subtotal - discountAmount);

    return res.json({
      ok: true,
      code: check.code,
      subtotal,
      discountAmount,
      finalTotal,
      message: check.message || `Kode ${check.code} berhasil diterapkan.`,
    });
  } catch (err) {
    console.error("[Checkout] /api/checkout/check-discount error:", err?.message || err);
    return res.status(500).json({ ok: false, message: "Terjadi gangguan saat memeriksa kode promo. Coba lagi." });
  }
});

app.post("/api/checkout/order", async (req, res) => {
  const ip = extractClientIp(req);
  if (!auth.checkRateLimit(`chk:${ip}`, 20)) {
    return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan checkout. Coba sebentar lagi." });
  }

  const body = req.body || {};
  if (!body.agreed) {
    return res.status(400).json({
      ok: false,
      field: "agreed",
      message: "Centang persetujuan Syarat & Ketentuan serta Kebijakan Penggunaan untuk melanjutkan.",
    });
  }

  const qty = Math.floor(Number(body.quantity));
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    return res.status(400).json({
      ok: false,
      field: "quantity",
      message: "Masukkan jumlah lisensi antara 1 sampai 50.",
    });
  }

  const resolvedPlan = orderStore.resolvePlan({ plan: body.plan, includeAndroid: body.includeAndroid });
  const includeAndroid = resolvedPlan.includeAndroid;
  const catalog = orderStore.getCatalog();
  const serverUnitPrice = resolvedPlan.unitPrice;
  if (body.expectedUnitPrice !== undefined && body.expectedUnitPrice !== null) {
    const expected = Number(body.expectedUnitPrice);
    if (Number.isFinite(expected) && expected !== serverUnitPrice) {
      return res.status(409).json({
        ok: false,
        code: "PRICE_CHANGED",
        catalog,
        message: "Harga paket telah diperbarui. Silakan tinjau ulang ringkasan sebelum membuat pesanan.",
      });
    }
  }

  const idempotencyKey = String(body.idempotencyKey || "").trim().slice(0, 80);

  let sess = auth.getSession(req);
  if (sess && idempotencyKey) {
    const existing = orderStore.findOrderByIdempotencyKey(idempotencyKey, sess.userId);
    if (existing) {
      return res.json({
        ok: true,
        deduplicated: true,
        order: existing,
        pdfUrl: `/api/orders/${encodeURIComponent(existing.orderCode)}/agreement.pdf`,
        paymentUrl: `/payment/${encodeURIComponent(existing.orderCode)}`,
      });
    }
  }

  const phone = String(body.phone || "").trim();
  const phoneDigits = phone.replace(/[^0-9]/g, "");
  if (phoneDigits.length < 9 || phoneDigits.length > 15) {
    return res.status(400).json({
      ok: false,
      field: "phone",
      message: "Masukkan nomor WhatsApp aktif yang valid (9–15 digit).",
    });
  }

  if (!sess) {
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!name || name.length < 2) {
      return res.status(400).json({ ok: false, field: "name", message: "Nama lengkap wajib diisi (min. 2 karakter)." });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, field: "email", message: "Masukkan alamat email aktif yang valid." });
    }
    if (password.length < 6) {
      return res.status(400).json({
        ok: false,
        field: "password",
        message: "Kata sandi akun baru minimal 6 karakter.",
      });
    }
    const reg = auth.registerUser({ name, email, password, role: "user" });
    if (!reg.ok) {
      const isDuplicate = /sudah terdaftar|sudah digunakan|already/i.test(String(reg.message || ""));
      return res.status(isDuplicate ? 409 : 400).json({
        ok: false,
        code: isDuplicate ? "EMAIL_EXISTS" : "REGISTER_FAILED",
        field: isDuplicate ? "email" : undefined,
        message: isDuplicate
          ? "Email ini sudah terdaftar. Silakan masuk ke akun Anda atau gunakan lupa kata sandi."
          : reg.message || "Gagal membuat akun Member Area. Periksa kembali data Anda.",
      });
    }
    const sid = auth.createSession(reg.user);
    auth.setSessionCookie(req, res, sid);
    sess = {
      userId: reg.user.id,
      username: reg.user.username,
      name: reg.user.name,
      email: reg.user.email,
      role: reg.user.role,
    };
  }

  const buyerName = String(body.name || sess.name || sess.username).trim();
  const buyerEmail = String(body.email || sess.email || "").trim().toLowerCase();
  const discountCode = String(body.discountCode || "").trim().toUpperCase().slice(0, 40);

  // Mode 1: Direct Scalev API v3 PayLink (1-button seamless flow -> straight to QRIS / VA, or instant free claim on 100% promo!)
  const hasScalevForPlan =
    scalevApi.isDirectPaylinkConfigured(process.env) &&
    (resolvedPlan.plan !== "android" || Boolean(String(process.env.SCALEV_VARIANT_ANDROID_ID || "").trim()));
  if (hasScalevForPlan) {
    try {
      return await withDiscountLock(discountCode, async () => {
        const subtotalBase = serverUnitPrice * qty;
        let isFreePromo = false;

        // Server-side verification for discount codes (NEVER trust browser total!)
        let verifiedDiscountAmt = 0;
        if (discountCode) {
          const discCheck = await scalevApi.checkScalevDiscountCode(
            { code: discountCode, plan: resolvedPlan.plan, includeAndroid, quantity: qty, subtotal: subtotalBase },
            process.env
          );
          if (!discCheck.ok) {
            return res.status(400).json({ ok: false, message: discCheck.message || "Kode promo tidak valid." });
          }
          const quotaCheck = validateDiscountQuotaLocally(discCheck, {
            code: discCheck.code || discountCode,
            qty,
            userId: sess.userId,
            userEmail: buyerEmail,
          });
          if (!quotaCheck.ok) {
            return res.status(400).json({ ok: false, message: quotaCheck.message });
          }
          verifiedDiscountAmt = Number(discCheck.discountAmount || 0);
          if (verifiedDiscountAmt <= 0 && discCheck.discountPercent > 0) {
            verifiedDiscountAmt = Math.round((subtotalBase * discCheck.discountPercent) / 100);
          }
          verifiedDiscountAmt = Math.min(subtotalBase, Math.max(0, verifiedDiscountAmt));
          if (verifiedDiscountAmt >= subtotalBase && subtotalBase > 0) {
            isFreePromo = true;
          }
        }

        const scRes = await scalevApi.createScalevPaylinkOrder(
          {
            customerName: buyerName,
            customerEmail: buyerEmail,
            customerPhone: phone,
            plan: resolvedPlan.plan,
            includeAndroid,
            quantity: qty,
            discountCode,
            productDiscount: verifiedDiscountAmt,
            paymentMethod: isFreePromo ? "no_payment" : "payment_link",
          },
          process.env
        );
        if (!scRes.ok) {
          return res.status(502).json({ ok: false, message: scRes.message || "Gagal membuat link pembayaran Scalev." });
        }

        if (isFreePromo) {
          const fulfilled = orderStore.fulfillScalevOrder({
            externalOrderId: scRes.externalOrderId,
            userId: sess.userId,
            userName: buyerName,
            userEmail: buyerEmail,
            userPhone: phone,
            quantity: qty,
            plan: resolvedPlan.plan,
            includeAndroid,
            discountCode,
            discountAmount: subtotalBase,
            variantUniqueId: scRes.variantUniqueId,
            totalAmount: 0,
            paymentMethod: "no_payment",
            pgReferenceId: scRes.secretSlug || "PROMO-100",
          });
          if (!fulfilled.ok) return res.status(400).json(fulfilled);
          const ord = fulfilled.order;
          if (!fulfilled.alreadyFulfilled) {
            const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
            const origin = process.env.APP_BASE_URL || `${proto}://${req.get("host")}`;
            void auth.sendScalevAccessEmail({
              user: { id: sess.userId, name: buyerName, email: buyerEmail },
              isNewUser: false,
              setupToken: "",
              orderCode: ord.orderCode,
              planName: ord.planName,
              issuedKeys: fulfilled.issuedKeys || [],
              originUrl: origin,
            });
          }
          return res.json({
            ok: true,
            mode: "free_promo",
            order: ord,
            pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
            paymentUrl: "/app#my-licenses",
          });
        }

        const finalPayable = scRes.totalAmount > 0 ? scRes.totalAmount : subtotalBase;
        const appliedDiscount = discountCode ? Math.max(0, subtotalBase - finalPayable) : 0;
        const referralCode = getReferralCodeFromReq(req);
        const up = orderStore.upsertScalevOrder({
          externalOrderId: scRes.externalOrderId,
          userId: sess.userId,
          userName: buyerName,
          userEmail: buyerEmail,
          userPhone: phone,
          quantity: qty,
          plan: resolvedPlan.plan,
          includeAndroid,
          paylinkUrl: scRes.redirectUrl,
          discountCode,
          discountAmount: appliedDiscount,
          referralCode,
          variantUniqueId: scRes.variantUniqueId,
          totalAmount: finalPayable,
          paymentMethod: "payment_link",
          pgReferenceId: scRes.secretSlug,
        });
        if (!up.ok) return res.status(400).json(up);
        const ord = up.order;
        return res.json({
          ok: true,
          mode: "scalev_paylink",
          order: ord,
          pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
          paymentUrl: scRes.redirectUrl,
        });
      });
    } catch {
      return res.status(502).json({ ok: false, message: "Koneksi ke Scalev gagal. Silakan coba lagi." });
    }
  }

  // Mode 2: Built-in bank transfer fallback (when Scalev API v3 keys are not set)
  const referralCode = getReferralCodeFromReq(req);
  const result = orderStore.createOrder({
    userId: sess.userId,
    userName: buyerName,
    userEmail: buyerEmail,
    userPhone: phone,
    quantity: qty,
    plan: resolvedPlan.plan,
    includeAndroid,
    notes: body.notes,
    buyerIp: ip,
    buyerUserAgent: req.get("user-agent") || "",
    idempotencyKey,
    paymentDestination: auth.getPaymentInfo(),
    referralCode,
  });

  if (!result.ok) return res.status(400).json(result);
  const ord = result.order;
  res.json({
    ok: true,
    mode: "manual_transfer",
    deduplicated: Boolean(result.deduplicated),
    order: ord,
    pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
    paymentUrl: `/payment/${encodeURIComponent(ord.orderCode)}`,
  });
});

app.get("/api/auth/me", (req, res) => {
  const sess = auth.getSession(req);
  res.json({
    ok: true,
    authenticated: Boolean(sess),
    user: sess
      ? {
          id: sess.userId,
          username: sess.username,
          email: sess.email || "",
          name: sess.name,
          role: sess.role,
          googleLinked: Boolean(sess.googleLinked),
          avatarUrl: sess.avatarUrl || "",
        }
      : null,
  });
});

app.post("/api/auth/register", (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`reg:${ip}`, 10)) {
    return res.status(429).json({
      ok: false,
      message: "Terlalu banyak percobaan pendaftaran. Coba lagi beberapa menit lagi.",
    });
  }
  const settings = auth.getAuthSettings();
  if (!settings.allowSelfRegister) {
    return res.status(403).json({
      ok: false,
      message: "Pendaftaran mandiri sedang ditutup oleh administrator.",
    });
  }

  const { name, username, email, password } = req.body || {};
  const result = auth.registerUser({ name, username, email, password, role: "user" });
  if (!result.ok) return res.status(400).json(result);

  const sid = auth.createSession(result.user);
  auth.setSessionCookie(req, res, sid);
  userData.recordActivity(result.user.id, "system", "Akun member dibuat", `Pengguna: ${result.user.username}`, "success");
  res.json({ ok: true, user: result.user, redirect: "/app" });
});

app.post("/api/auth/google", async (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`gauth:${ip}`, 20)) {
    return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan. Coba lagi sebentar." });
  }
  const { credential } = req.body || {};
  const result = await auth.authenticateWithGoogle(credential);
  if (!result.ok) return res.status(401).json(result);

  const sid = auth.createSession(result.user);
  auth.setSessionCookie(req, res, sid);
  userData.recordActivity(result.user.id, "system", "Login Google berhasil", `Email: ${result.user.email}`, "success");
  res.json({ ok: true, user: result.user, redirect: "/app" });
});

app.post("/api/auth/forgot-password", async (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`reset:${ip}`, 8)) {
    return res.status(429).json({ ok: false, message: "Terlalu banyak permintaan reset. Coba lagi nanti." });
  }
  const { identifier } = req.body || {};
  const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
  const origin = `${proto}://${req.get("host")}`;
  const result = await auth.requestPasswordReset(identifier, origin);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/auth/reset-password", (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`reset-do:${ip}`, 10)) {
    return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan. Coba lagi nanti." });
  }
  const { token, newPassword } = req.body || {};
  const result = auth.resetPasswordWithToken(token, newPassword);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/auth/login", (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  if (!auth.checkRateLimit(`login:${ip}`, 15)) {
    return res.status(429).json({
      ok: false,
      message: "Terlalu banyak percobaan login. Silakan coba lagi beberapa menit lagi.",
    });
  }
  const { username, password } = req.body || {};
  const result = auth.authenticate(username, password);
  if (!result.ok) return res.status(401).json(result);

  const sid = auth.createSession(result.user);
  auth.setSessionCookie(req, res, sid);
  userData.recordActivity(result.user.id, "system", "Login berhasil", `Pengguna: ${result.user.username}`, "success");
  res.json({ ok: true, user: result.user, redirect: "/app" });
});

app.post("/api/auth/logout", (req, res) => {
  const sess = auth.getSession(req);
  auth.destroySession(req);
  auth.clearSessionCookie(res);
  if (sess) {
    userData.recordActivity(sess.userId, "system", "Logout", `Pengguna: ${sess.username}`, "info");
  }
  res.json({ ok: true, redirect: "/login" });
});

// ==================== PROTECTED WORKSPACE APIs ====================

app.use("/api", requireAuth);

// --- Digital products (Scalev orders reserve distinct access credentials) ---
app.get("/api/digital-products", (_req, res) => {
  res.json({ ok: true, products: digitalProducts.listPublic() });
});
app.get("/api/digital-products/mine", (req, res) => {
  res.json({ ok: true, orders: digitalProducts.listMine(req.user.userId) });
});
app.post("/api/digital-products/checkout", async (req, res) => {
  if (!auth.checkRateLimit(`digital-checkout:${req.user.userId}`, 12)) return res.status(429).json({ ok: false, message: "Terlalu banyak percobaan checkout. Coba beberapa saat lagi." });
  const checked = checkDigitalOrder(req.body);
  if (!checked.ok) return res.status(checked.status).json({ ok: false, message: checked.message });
  return createDigitalPayment(res, checked, { id: req.user.userId, email: req.user.email, name: req.user.name || req.user.username });
});
app.get("/api/admin/digital-products", requireAdmin, (_req, res) => res.json({
  ok: true,
  products: digitalProducts.listAdmin(),
  orders: digitalProducts.listOrders(),
  academyModules: orderStore.loadBonuses().filter((mod) => !mod.isPreparing).map(({ id, title, accessTier }) => ({ id, title, accessTier })),
}));
app.post("/api/admin/digital-products/upload-cover", requireAdmin, (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || "").trim();
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
    if (!match) return res.status(400).json({ ok: false, message: "Gunakan gambar PNG, JPG, atau WebP." });
    const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    const buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!buf.length || buf.length > 4 * 1024 * 1024) return res.status(400).json({ ok: false, message: "Ukuran cover maksimal 4 MB." });
    const isPng = ext === "png" && buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = ext === "jpg" && buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isWebp = ext === "webp" && buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
    if (!isPng && !isJpeg && !isWebp) return res.status(400).json({ ok: false, message: "Isi file tidak sesuai format gambar yang dipilih." });
    const uploadDir = path.join(__dirname, "public", "uploads", "digital-products");
    fs.mkdirSync(uploadDir, { recursive: true });
    const randHex = require("crypto").randomBytes(6).toString("hex");
    const fileName = `cover_${Date.now().toString(36)}_${randHex}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, fileName), buf);
    res.json({ ok: true, url: `/uploads/digital-products/${fileName}`, sizeBytes: buf.length });
  } catch (err) {
    res.status(500).json({ ok: false, message: `Gagal mengunggah cover: ${String(err?.message || err)}` });
  }
});
app.post("/api/admin/digital-products", requireAdmin, (req, res) => {
  const result = digitalProducts.createProduct(req.body || {});
  res.status(result.ok ? 201 : 400).json(result);
});
app.patch("/api/admin/digital-products/:id", requireAdmin, (req, res) => {
  const result = digitalProducts.updateProduct(req.params.id, req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});
app.post("/api/admin/digital-products/:id/accesses", requireAdmin, (req, res) => {
  const result = digitalProducts.addAccesses(req.params.id, req.body?.accesses);
  res.status(result.ok ? 200 : 400).json(result);
});
app.patch("/api/admin/digital-products/:id/accesses/:accessId", requireAdmin, (req, res) => {
  const result = digitalProducts.updateAccess(req.params.id, req.params.accessId, req.body || {});
  res.status(result.ok ? 200 : 400).json(result);
});
app.post("/api/admin/digital-products/orders/:id/release", requireAdmin, (req, res) => {
  const result = digitalProducts.release(req.params.id);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/auth/password", (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const result = auth.updatePassword(req.user.userId, currentPassword, newPassword);
  if (!result.ok) return res.status(400).json(result);
  userData.recordActivity(req.user.userId, "system", "Password login diperbarui", `Pengguna: ${req.user.username}`, "success");
  res.json(result);
});

// ==================== CUSTOMER PORTAL (MEMBER AREA) APIs ====================

app.get("/api/member/dashboard", (req, res) => {
  const uid = req.user.userId;
  const isAdmin = req.user.role === "admin";
  const licenses = licenseStore.listLicensesByUser(uid);
  const orders = orderStore.listOrdersByUser(uid);
  const hasActiveLicense = isAdmin || licenses.some(licenseStore.isActivePaidLicense);
  const userAcademyTier = isAdmin ? "vip" : orderStore.getUserAcademyTier(uid);
  const hasAcademyVip = userAcademyTier === "vip";
  const purchasedAcademyModules = new Set(orderStore.getUserAcademyModuleIds(uid));
  const rawCatalog = orderStore.getCatalog();

  // Strip locked VIP lesson URLs/content for Basic members so VIP content cannot be leaked via API/DevTools
  const safeBonuses = (rawCatalog.bonuses || []).map((mod) => {
    const hasPurchasedModule = purchasedAcademyModules.has(mod.id);
    const isLockedForUser = !isAdmin && !hasPurchasedModule && (!hasActiveLicense || (mod.accessTier === "vip" && !hasAcademyVip));
    const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
    const safeLessons = lessons.map((l) =>
      isLockedForUser
        ? {
            id: l.id,
            title: l.title,
            type: l.type,
            duration: l.duration,
            hasVideo: Boolean(l.videoUrl),
            hasText: Boolean(l.contentText),
            downloadCount: Array.isArray(l.downloads) ? l.downloads.length : 0,
            locked: true,
          }
        : {
            ...l,
            hasVideo: Boolean(l.videoUrl),
            hasText: Boolean(l.contentText),
            downloadCount: Array.isArray(l.downloads) ? l.downloads.length : 0,
            locked: false,
          }
    );
    return {
      ...mod,
      videoUrl: isLockedForUser ? "" : mod.videoUrl,
      resourceUrl: isLockedForUser ? "" : mod.resourceUrl,
      locked: isLockedForUser,
      lessons: safeLessons,
    };
  });

  const rawState = orderStore.getUserAcademyState(uid);
  const allowedModMap = new Map(safeBonuses.filter((m) => !m.locked && !m.isPreparing).map((m) => [m.id, m]));
  let safeLastOpened = null;
  if (rawState.lastOpened && allowedModMap.has(rawState.lastOpened.moduleId)) {
    const lm = allowedModMap.get(rawState.lastOpened.moduleId);
    const hasL = (lm.lessons || []).some((l) => l.id === rawState.lastOpened.lessonId);
    if (hasL) safeLastOpened = rawState.lastOpened;
  }

  res.json({
    ok: true,
    user: {
      id: req.user.userId,
      username: req.user.username,
      email: req.user.email || "",
      name: req.user.name,
      role: req.user.role,
      googleLinked: Boolean(req.user.googleLinked),
      avatarUrl: req.user.avatarUrl || "",
    },
    hasActiveLicense,
    hasAcademyModuleAccess: purchasedAcademyModules.size > 0,
    academyTier: userAcademyTier,
    hasAcademyVip,
    academySettings: rawCatalog.academySettings,
    academyState: {
      lastOpened: safeLastOpened,
      positions: rawState.positions || {},
      notes: rawState.notes || {},
    },
    licenses,
    orders,
    lmsCompletedIds: orderStore.getUserLmsProgress(uid),
    catalog: {
      ...rawCatalog,
      bonuses: safeBonuses,
    },
    paymentInfo: auth.getPaymentInfo(),
    releases: loadDesktopReleases(),
  });
});

function checkUserAcademyModuleAccess(req, moduleId, lessonId = "") {
  const uid = req.user.userId;
  const isAdmin = req.user.role === "admin";
  const licenses = licenseStore.listLicensesByUser(uid);
  const hasActiveLicense = isAdmin || licenses.some(licenseStore.isActivePaidLicense);
  const hasAcademyVip = isAdmin || orderStore.getUserAcademyTier(uid) === "vip";
  const hasPurchasedModule = orderStore.hasUserAcademyModule(uid, moduleId);
  const mod = orderStore.loadBonuses().find((m) => m.id === moduleId);
  if (!mod) return { ok: false, status: 404, message: "Modul tidak ditemukan." };
  if (!isAdmin && mod.isPreparing) {
    return { ok: false, status: 403, message: "Modul ini sedang disiapkan dan belum tersedia." };
  }
  if (!isAdmin && !hasActiveLicense && !hasPurchasedModule) {
    return { ok: false, status: 403, message: "Lisensi aktif diperlukan untuk membuka materi." };
  }
  if (!isAdmin && !hasPurchasedModule && mod.accessTier === "vip" && !hasAcademyVip) {
    return { ok: false, status: 403, message: "Modul ini khusus member VIP Premium." };
  }
  if (lessonId) {
    const lesson = (mod.lessons || []).find((l) => l.id === lessonId);
    if (!lesson) return { ok: false, status: 404, message: "Materi tidak ditemukan di dalam modul." };
    return { ok: true, mod, lesson };
  }
  return { ok: true, mod, lesson: null };
}

app.get("/api/member/academy/modules/:moduleId", (req, res) => {
  const chk = checkUserAcademyModuleAccess(req, req.params.moduleId);
  if (!chk.ok) return res.status(chk.status).json({ ok: false, message: chk.message });
  res.json({ ok: true, module: chk.mod });
});

app.post("/api/member/academy/position", (req, res) => {
  const { moduleId, lessonId, seconds, duration, videoHash } = req.body || {};
  const chk = checkUserAcademyModuleAccess(req, moduleId, lessonId);
  if (!chk.ok) return res.status(chk.status).json({ ok: false, message: chk.message });
  const r = orderStore.saveUserPlaybackPosition(req.user.userId, {
    moduleId,
    lessonId,
    seconds,
    duration,
    videoHash,
  });
  res.json(r);
});

app.post("/api/member/academy/notes", (req, res) => {
  const { moduleId, lessonId, text, timestampSec } = req.body || {};
  const chk = checkUserAcademyModuleAccess(req, moduleId, lessonId);
  if (!chk.ok) return res.status(chk.status).json({ ok: false, message: chk.message });
  const r = orderStore.addUserAcademyNote(req.user.userId, {
    moduleId,
    lessonId,
    text,
    timestampSec,
  });
  if (!r.ok) return res.status(400).json(r);
  res.json(r);
});

app.delete("/api/member/academy/notes/:noteId", (req, res) => {
  const moduleId = String(req.query?.moduleId || req.body?.moduleId || "");
  const lessonId = String(req.query?.lessonId || req.body?.lessonId || "");
  const chk = checkUserAcademyModuleAccess(req, moduleId, lessonId);
  if (!chk.ok) return res.status(chk.status).json({ ok: false, message: chk.message });
  const r = orderStore.deleteUserAcademyNote(req.user.userId, {
    moduleId,
    lessonId,
    noteId: req.params.noteId,
  });
  res.json(r);
});

app.post("/api/member/academy/upgrade-vip", (req, res) => {
  const ip = extractClientIp(req);
  const uid = req.user.userId;
  const isAdmin = req.user.role === "admin";
  const userLics = licenseStore.listLicensesByUser(uid);
  const hasActiveLicense = isAdmin || userLics.some(licenseStore.isActivePaidLicense);
  if (!hasActiveLicense) {
    return res.status(403).json({
      ok: false,
      message: "Aktifkan minimal 1 lisensi Arva Nexmus terlebih dahulu sebelum upgrade VIP Premium Academy.",
    });
  }
  const existingOrders = orderStore.listOrdersByUser(uid);
  const upgradeRef =
    getReferralCodeFromReq(req) ||
    existingOrders.find((o) => o.referralCode)?.referralCode ||
    "";
  const result = orderStore.createAcademyVipUpgradeOrder({
    userId: uid,
    userName: req.user.name || req.user.username || "Pelanggan",
    userEmail: req.user.email || "",
    userPhone: String(req.body?.phone || existingOrders.find((o) => o.userPhone)?.userPhone || "").trim(),
    buyerIp: ip,
    buyerUserAgent: req.get("user-agent") || "",
    referralCode: upgradeRef,
    paymentDestination: auth.getPaymentInfo(),
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  const ord = result.order;
  userData.recordActivity(
    uid,
    "system",
    "Pesanan Upgrade VIP Premium Academy dibuat",
    `Pesanan ${ord.orderCode} (${ord.planName})`,
    "info"
  );
  res.json({
    ok: true,
    existing: Boolean(result.existing),
    mode: "manual_transfer",
    order: ord,
    paymentUrl: `/payment/${encodeURIComponent(ord.orderCode)}`,
    pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
  });
});

app.post("/api/member/profile", (req, res) => {
  const { email, name } = req.body || {};
  const result = auth.updateProfileEmail(req.user.userId, email, name);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

app.post("/api/member/free-license", (req, res) => {
  const uid = req.user.userId;
  const result = licenseStore.claimFreeLicense({
    userId: uid,
    ownerName: req.user.name || req.user.username,
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  if (!result.existing) {
    userData.recordActivity(uid, "system", "Paket gratis diaktifkan", "1 akun Muse · 1 perangkat · 14 hari sejak aktivasi", "success");
  }
  res.json({ ok: true, existing: result.existing });
});

app.post("/api/member/licenses/:id/unbind", (req, res) => {
  const { deviceId } = req.body || {};
  if (!deviceId) return res.status(400).json({ ok: false, message: "ID perangkat wajib diisi." });
  const result = licenseStore.unbindDeviceByOwner(req.params.id, req.user.userId, deviceId);
  if (!result.ok) return res.status(404).json(result);
  res.json(result);
});

app.post("/api/member/licenses/:id/upgrade-android", async (req, res) => {
  const ip = extractClientIp(req);
  const uid = req.user.userId;
  const userName = req.user.name || req.user.username || "Pelanggan";
  const userEmail = req.user.email || "";

  // Validate target license belongs to this user and is eligible for Android upgrade
  const userLics = licenseStore.listLicensesByUser(uid);
  const lic = userLics.find((l) => l.id === req.params.id);
  if (!lic) return res.status(404).json({ ok: false, message: "Lisensi tidak ditemukan." });
  if (!lic.active) return res.status(400).json({ ok: false, message: "Lisensi ini sedang nonaktif." });
  if (lic.includeAndroid) {
    return res.status(400).json({ ok: false, message: "Lisensi ini sudah mendukung Smartphone Android." });
  }

  // Reuse existing open upgrade order if present
  const existingOrders = orderStore.listOrdersByUser(uid);
  const openUpgrade = existingOrders.find(
    (o) =>
      o.orderType === "android_upgrade" &&
      o.targetLicenseId === lic.id &&
      ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
  );
  if (openUpgrade) {
    // If already has Scalev PayLink OR already submitted/verifying OR Scalev upgrade isn't configured, reuse as-is
    if (
      openUpgrade.paylinkUrl ||
      openUpgrade.status !== "pending_payment" ||
      !scalevApi.isAndroidUpgradePaylinkConfigured(process.env)
    ) {
      return res.json({
        ok: true,
        existing: true,
        mode: openUpgrade.paylinkUrl ? "scalev_paylink" : "manual_transfer",
        order: openUpgrade,
        paymentUrl: openUpgrade.paylinkUrl || `/payment/${encodeURIComponent(openUpgrade.orderCode)}`,
        pdfUrl: `/api/orders/${encodeURIComponent(openUpgrade.orderCode)}/agreement.pdf`,
      });
    }
    // Upgrade legacy manual pending order seamlessly into a Scalev PayLink (QRIS / VA)
    const prevPhone = openUpgrade.userPhone || existingOrders.find((o) => o.userPhone)?.userPhone || "";
    const buyerPhone = String(req.body?.phone || prevPhone || "080000000000").trim();
    try {
      const scRes = await scalevApi.createScalevPaylinkOrder(
        {
          customerName: userName,
          customerEmail: userEmail,
          customerPhone: buyerPhone,
          includeAndroid: true,
          quantity: 1,
          orderType: "android_upgrade",
        },
        process.env
      );
      if (!scRes.ok) {
        return res.status(502).json({ ok: false, message: scRes.message || "Gagal membuat tagihan QRIS Scalev." });
      }
      const patched = orderStore.attachScalevPaylinkToOrder(openUpgrade.id, {
        externalOrderId: scRes.externalOrderId,
        paylinkUrl: scRes.redirectUrl,
        variantUniqueId: scRes.variantUniqueId,
        totalAmount: scRes.totalAmount || orderStore.getCatalog().androidAddonPrice,
      });
      const ord = patched.ok ? patched.order : openUpgrade;
      return res.json({
        ok: true,
        existing: true,
        mode: "scalev_paylink",
        order: ord,
        paymentUrl: scRes.redirectUrl,
        pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
      });
    } catch {
      return res.status(502).json({ ok: false, message: "Koneksi ke Scalev gagal. Silakan coba lagi." });
    }
  }

  // Mode 1: Scalev Direct PayLink (QRIS / VA / E-Wallet) when SCALEV_VARIANT_ANDROID_UPGRADE_ID is configured
  if (scalevApi.isAndroidUpgradePaylinkConfigured(process.env)) {
    const prevPhone = existingOrders.find((o) => o.userPhone)?.userPhone || "";
    const buyerPhone = String(req.body?.phone || prevPhone || "080000000000").trim();
    const maskedKey = orderStore.maskLicenseKey(lic.key);
    try {
      const scRes = await scalevApi.createScalevPaylinkOrder(
        {
          customerName: userName,
          customerEmail: userEmail,
          customerPhone: buyerPhone,
          includeAndroid: true,
          quantity: 1,
          orderType: "android_upgrade",
        },
        process.env
      );
      if (!scRes.ok) {
        return res.status(502).json({ ok: false, message: scRes.message || "Gagal membuat tagihan QRIS Scalev." });
      }
      const upgradeRefCode =
        getReferralCodeFromReq(req) ||
        existingOrders.find((o) => o.referralCode)?.referralCode ||
        "";
      const up = orderStore.upsertScalevOrder({
        externalOrderId: scRes.externalOrderId,
        userId: uid,
        userName,
        userEmail,
        userPhone: buyerPhone,
        quantity: 1,
        includeAndroid: true,
        orderType: "android_upgrade",
        targetLicenseId: lic.id,
        targetLicenseKeyMasked: maskedKey,
        paylinkUrl: scRes.redirectUrl,
        referralCode: upgradeRefCode,
        variantUniqueId: scRes.variantUniqueId,
        totalAmount: scRes.totalAmount || orderStore.getCatalog().androidAddonPrice,
        paymentMethod: "payment_link",
      });
      if (!up.ok) return res.status(400).json(up);
      const ord = up.order;
      userData.recordActivity(
        uid,
        "system",
        "Pesanan upgrade Android (QRIS) dibuat",
        `Pesanan ${ord.orderCode} untuk lisensi ${maskedKey}`,
        "info"
      );
      return res.json({
        ok: true,
        existing: false,
        mode: "scalev_paylink",
        order: ord,
        paymentUrl: scRes.redirectUrl,
        pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
      });
    } catch {
      return res.status(502).json({ ok: false, message: "Koneksi ke Scalev gagal. Silakan coba lagi." });
    }
  }

  // Mode 2: Manual transfer fallback (when SCALEV_VARIANT_ANDROID_UPGRADE_ID is not yet set)
  const manualUpgradeRef =
    getReferralCodeFromReq(req) ||
    existingOrders.find((o) => o.referralCode)?.referralCode ||
    "";
  const result = orderStore.createAndroidUpgradeOrder({
    userId: uid,
    userName,
    userEmail,
    userPhone: String(req.body?.phone || "").trim(),
    licenseId: req.params.id,
    buyerIp: ip,
    buyerUserAgent: req.get("user-agent") || "",
    referralCode: manualUpgradeRef,
    paymentDestination: auth.getPaymentInfo(),
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  const ord = result.order;
  userData.recordActivity(
    uid,
    "system",
    "Pesanan upgrade Android dibuat",
    `Pesanan ${ord.orderCode} untuk lisensi ${ord.targetLicenseKeyMasked || ""}`,
    "info"
  );
  res.json({
    ok: true,
    existing: Boolean(result.existing),
    mode: "manual_transfer",
    order: ord,
    paymentUrl: `/payment/${encodeURIComponent(ord.orderCode)}`,
    pdfUrl: `/api/orders/${encodeURIComponent(ord.orderCode)}/agreement.pdf`,
  });
});

app.post("/api/member/orders", (req, res) => {
  const { quantity, includeAndroid, notes } = req.body || {};
  const result = orderStore.createOrder({
    userId: req.user.userId,
    userName: req.user.name || req.user.username,
    userEmail: req.user.email || "",
    quantity,
    includeAndroid,
    notes,
    paymentDestination: auth.getPaymentInfo(),
  });
  res.json(result);
});

app.post("/api/member/orders/:id/confirm", (req, res) => {
  const { senderName, paymentNote } = req.body || {};
  const result = orderStore.confirmPayment(req.params.id, req.user.userId, { senderName, paymentNote });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

app.get("/api/orders/:orderCode", (req, res) => {
  const order = orderStore.findOrderByCode(req.params.orderCode);
  if (!order) return res.status(404).json({ ok: false, message: "Pesanan tidak ditemukan." });
  if (order.userId !== req.user.userId && req.user.role !== "admin") {
    return res.status(403).json({ ok: false, message: "Akses ditolak." });
  }
  const currentPay = auth.getPaymentInfo();
  const snap = order.paymentDestination;
  const effectivePay =
    snap && (snap.bankName || snap.accountNumber || snap.accountHolder)
      ? {
          ...currentPay,
          bankName: snap.bankName || currentPay.bankName,
          accountNumber: snap.accountNumber || currentPay.accountNumber,
          accountHolder: snap.accountHolder || currentPay.accountHolder,
        }
      : currentPay;
  res.json({
    ok: true,
    order,
    paymentInfo: effectivePay,
    pdfUrl: `/api/orders/${encodeURIComponent(order.orderCode)}/agreement.pdf`,
  });
});

app.get("/api/orders/:orderCode/agreement.pdf", (req, res) => {
  const order = orderStore.findOrderByCode(req.params.orderCode);
  if (!order) return res.status(404).send("Pesanan tidak ditemukan.");
  if (order.userId !== req.user.userId && req.user.role !== "admin") {
    return res.status(403).send("Akses ditolak.");
  }
  const pdfBuf = generateAgreementPdf(order);
  const inline = req.query.view === "1";
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `${inline ? "inline" : "attachment"}; filename="Persetujuan-${order.orderCode}.pdf"`
  );
  res.send(pdfBuf);
});

app.post("/api/orders/:orderCode/proof", (req, res) => {
  const order = orderStore.findOrderByCode(req.params.orderCode);
  if (!order) return res.status(404).json({ ok: false, message: "Pesanan tidak ditemukan." });
  if (order.userId !== req.user.userId && req.user.role !== "admin") {
    return res.status(403).json({ ok: false, message: "Akses ditolak." });
  }

  const { bankName, senderName, paymentNote, proofDataUrl } = req.body || {};
  let savedFile = "";
  if (typeof proofDataUrl === "string" && proofDataUrl.startsWith("data:image/")) {
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(proofDataUrl);
    if (!m) {
      return res.status(400).json({ ok: false, message: "Format gambar harus JPG, PNG, atau WEBP." });
    }
    const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 3 * 1024 * 1024) {
      return res.status(400).json({ ok: false, message: "Ukuran gambar maksimal 3 MB." });
    }
    fs.mkdirSync(orderStore.PROOFS_DIR, { recursive: true });
    savedFile = `${order.orderCode}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(orderStore.PROOFS_DIR, savedFile), buf);
  }

  const result = orderStore.submitPaymentProof(order.orderCode, order.userId, {
    bankName,
    senderName,
    paymentNote,
    proofFile: savedFile,
  });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

app.get("/api/orders/:orderCode/proof-image", (req, res) => {
  const order = orderStore.findOrderByCode(req.params.orderCode);
  if (!order || !order.proofFile) return res.status(404).send("Bukti transfer belum tersedia.");
  if (order.userId !== req.user.userId && req.user.role !== "admin") {
    return res.status(403).send("Akses ditolak.");
  }
  const full = path.join(orderStore.PROOFS_DIR, path.basename(order.proofFile));
  if (!fs.existsSync(full)) return res.status(404).send("File bukti tidak ditemukan.");
  res.sendFile(full);
});

app.post("/api/member/bonuses/:id/toggle-complete", (req, res) => {
  const result = orderStore.toggleUserLmsProgress(req.user.userId, req.params.id);
  res.json(result);
});

// ==================== ADMIN ORDERS & PORTAL CONFIG APIs ====================

app.post("/api/admin/bonuses/upload-image", requireAdmin, (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || "").trim();
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
    if (!match) {
      return res.status(400).json({
        ok: false,
        message: "Format gambar tidak didukung. Gunakan PNG, JPG, WebP, atau GIF.",
      });
    }
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === "jpeg" ? "jpg" : rawExt;
    const buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!buf.length || buf.length > 4 * 1024 * 1024) {
      return res.status(400).json({
        ok: false,
        message: "Ukuran gambar maksimal 4 MB.",
      });
    }
    const uploadDir = path.join(__dirname, "public", "uploads", "academy");
    fs.mkdirSync(uploadDir, { recursive: true });
    const randHex = require("crypto").randomBytes(4).toString("hex");
    const fileName = `cover_${Date.now().toString(36)}_${randHex}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, fileName), buf);
    res.json({
      ok: true,
      url: `/uploads/academy/${fileName}`,
      sizeBytes: buf.length,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      message: `Gagal mengunggah gambar: ${String(err?.message || err)}`,
    });
  }
});

app.post("/api/admin/bonuses", requireAdmin, (req, res) => {
  const result = orderStore.createBonusModule(req.body || {});
  res.json(result);
});

app.post("/api/admin/bonuses/:id", requireAdmin, (req, res) => {
  const result = orderStore.updateBonusModule(req.params.id, req.body || {});
  if (!result.ok) return res.status(404).json(result);
  res.json(result);
});

app.delete("/api/admin/bonuses/:id", requireAdmin, (req, res) => {
  const result = orderStore.deleteBonusModule(req.params.id);
  if (!result.ok) return res.status(404).json(result);
  res.json(result);
});

app.post("/api/admin/academy/settings", requireAdmin, (req, res) => {
  const result = orderStore.updateAcademySettings(req.body || {});
  res.json(result);
});

app.get("/api/admin/orders", requireAdmin, (req, res) => {
  const { status = "all", q = "", product = "all", period = "all" } = req.query || {};
  const result = orderStore.listAdminOrders({ status, q, product, period });
  res.json({ ok: true, ...result });
});

app.get("/api/admin/orders/:id", requireAdmin, (req, res) => {
  const detail = orderStore.getAdminOrderDetail(req.params.id);
  if (!detail) return res.status(404).json({ ok: false, message: "Pesanan tidak ditemukan." });
  res.json({ ok: true, order: detail });
});

function handleAdminVerifyAndIssue(req, res) {
  const body = req.body || {};
  const result = orderStore.verifyAndIssueOrder(req.params.id, {
    actor: req.user,
    receivedAmount: body.receivedAmount,
    bankReference: body.bankReference,
    manualReconcile: body.manualReconcile === true,
    internalNote: body.internalNote,
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  if (result.order) {
    try {
      affiliateStore.recordCommissionForPaidOrder(result.order, {
        licenseStore,
        authStore: auth,
      });
    } catch {
      /* ignore */
    }
  }
  userData.recordActivity(
    req.user.userId,
    "system",
    "Verifikasi pembayaran pesanan",
    `Pesanan ${result.order?.orderCode || req.params.id} · Status penerbitan: ${result.issuanceStatus || "issued"}`,
    "success"
  );
  res.json(result);
}

app.post("/api/admin/orders/:id/approve", requireAdmin, handleAdminVerifyAndIssue);
app.post("/api/admin/orders/:id/verify-issue", requireAdmin, handleAdminVerifyAndIssue);

app.post("/api/admin/orders/:id/retry-issue", requireAdmin, (req, res) => {
  const result = orderStore.retryLicenseIssuance(req.params.id, { actor: req.user });
  if (!result.ok) return res.status(result.status || 400).json(result);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Penerbitan lanjutan lisensi",
    `Pesanan ${result.order?.orderCode || req.params.id} · Terbit ${result.issuedCount}/${result.order?.product?.quantity || "?"}`,
    "success"
  );
  res.json(result);
});

// ==================== AFFILIATE & REFERRAL APIs ====================

app.get("/api/affiliate/track", (req, res) => {
  const code = affiliateStore.normalizeCode(req.query?.ref || "");
  if (!code) return res.json({ ok: false, message: "Kode referral kosong." });
  const cfg = affiliateStore.getSettings();
  if (!cfg.enabled) return res.json({ ok: false, message: "Program affiliate sedang nonaktif." });
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";
  const rec = affiliateStore.recordClick(code, {
    ip,
    userAgent: req.get("user-agent") || "",
    landingPath: String(req.query?.path || "/"),
  });
  if (!rec.ok) return res.json({ ok: false, message: "Kode referral tidak ditemukan." });
  const maxAgeSec = Math.max(1, Number(cfg.cookieDays || 30)) * 24 * 60 * 60;
  res.setHeader(
    "Set-Cookie",
    `arva_ref=${encodeURIComponent(code)}; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax`
  );
  res.json({ ok: true, code, cookieDays: cfg.cookieDays });
});

app.get("/api/member/affiliate", requireAuth, (req, res) => {
  const user = auth.findUserById(req.user.userId) || {
    id: req.user.userId,
    email: req.user.email,
    name: req.user.name,
    role: req.user.role,
  };
  const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
  const baseUrl = process.env.APP_BASE_URL || `${proto}://${req.get("host")}`;
  const data = affiliateStore.getMemberDashboard(user, { licenseStore, baseUrl });
  res.json({ ok: true, ...data });
});

app.get("/api/member/affiliate/bonuses/:key", requireAuth, (req, res) => {
  const user = auth.findUserById(req.user.userId) || {
    id: req.user.userId,
    email: req.user.email,
    name: req.user.name,
    role: req.user.role,
  };
  const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
  const baseUrl = process.env.APP_BASE_URL || `${proto}://${req.get("host")}`;
  const r = affiliateStore.getMemberBonusContent(user, req.params.key, { licenseStore, baseUrl });
  if (!r.ok) return res.status(r.status || 403).json(r);
  res.json(r);
});

app.post("/api/member/affiliate/payout-account", requireAuth, (req, res) => {
  const user = auth.findUserById(req.user.userId) || {
    id: req.user.userId,
    email: req.user.email,
    name: req.user.name,
    role: req.user.role,
  };
  const r = affiliateStore.updatePayoutAccount(user, req.body || {});
  if (!r.ok) return res.status(400).json(r);
  res.json({ ok: true, profile: r.profile, message: "Rekening pencairan berhasil disimpan." });
});

app.post("/api/member/affiliate/withdraw", requireAuth, (req, res) => {
  const user = auth.findUserById(req.user.userId) || {
    id: req.user.userId,
    email: req.user.email,
    name: req.user.name,
    role: req.user.role,
  };
  const r = affiliateStore.requestWithdrawal(user, req.body || {}, { licenseStore });
  if (!r.ok) return res.status(400).json(r);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pengajuan pencairan komisi affiliate",
    `${r.withdrawal.code} · Rp ${r.withdrawal.amount.toLocaleString("id-ID")} ke ${r.withdrawal.bankName}`,
    "info"
  );
  res.json(r);
});

app.get("/api/admin/affiliate", requireAdmin, (_req, res) => {
  res.json({ ok: true, ...affiliateStore.getAdminOverview() });
});

app.put("/api/admin/affiliate/settings", requireAdmin, (req, res) => {
  const settings = affiliateStore.updateSettings(req.body || {});
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pembaruan pengaturan affiliate",
    `Status: ${settings.enabled ? "Aktif" : "Nonaktif"} · Komisi: ${settings.commissionType === "fixed" ? `Rp ${settings.commissionValue.toLocaleString("id-ID")}` : `${settings.commissionValue}%`} · Min Withdraw: Rp ${settings.minWithdrawAmount.toLocaleString("id-ID")}`,
    "success"
  );
  res.json({ ok: true, settings, message: "Pengaturan affiliate berhasil disimpan." });
});

app.post("/api/admin/affiliate/withdrawals/:id/process", requireAdmin, (req, res) => {
  const body = req.body || {};
  const r = affiliateStore.processWithdrawal(req.params.id, {
    action: body.action,
    adminNote: body.adminNote,
    transferRef: body.transferRef,
    adminEmail: req.user.email,
  });
  if (!r.ok) return res.status(400).json(r);
  userData.recordActivity(
    req.user.userId,
    "system",
    body.action === "paid" ? "Pencairan affiliate dibayar" : "Pencairan affiliate ditolak",
    `${r.withdrawal.code} · Rp ${r.withdrawal.amount.toLocaleString("id-ID")} (${r.withdrawal.userEmail})`,
    body.action === "paid" ? "success" : "warning"
  );
  res.json(r);
});

app.post("/api/admin/orders/:id/followup", requireAdmin, (req, res) => {
  const body = req.body || {};
  const result = orderStore.markNeedsFollowup(req.params.id, {
    actor: req.user,
    reason: body.reason,
    internalNote: body.internalNote,
    customerMessage: body.customerMessage,
    receivedAmount: body.receivedAmount,
    bankReference: body.bankReference,
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pesanan ditandai perlu tindak lanjut",
    `Pesanan ${result.order?.orderCode || req.params.id}`,
    "warning"
  );
  res.json(result);
});

app.post("/api/admin/orders/:id/reject", requireAdmin, (req, res) => {
  const body = req.body || {};
  const result = orderStore.rejectOrder(req.params.id, {
    actor: req.user,
    reason: body.reason,
    internalNote: body.internalNote,
    customerMessage: body.customerMessage,
  });
  if (!result.ok) return res.status(result.status || 400).json(result);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pesanan ditolak",
    `Pesanan ${result.order?.orderCode || req.params.id}`,
    "info"
  );
  res.json(result);
});

app.get("/api/admin/portal-config", requireAdmin, (_req, res) => {
  res.json({ ok: true, config: auth.getAdminPortalConfig() });
});

function handleAdminPortalConfigUpdate(req, res, section = "") {
  const body = req.body || {};
  const expectedVersion = body.expectedVersion;
  const currentPay = auth.getPaymentInfo();
  const destChanging =
    (!section || section === "payment") &&
    body.paymentInfo &&
    auth.isPaymentDestinationChanging(currentPay, body.paymentInfo);

  let reauthVerified = false;
  if (destChanging) {
    const check = auth.verifyUserPasswordById(req.user.userId, body.currentPassword);
    if (!check.ok) {
      return res.status(403).json({
        ok: false,
        code: check.code || "REAUTH_REQUIRED",
        message: check.message || "Verifikasi kata sandi administrator gagal.",
      });
    }
    reauthVerified = true;
  }

  const result = auth.updateAdminPortalConfig(body, {
    section,
    expectedVersion,
    requireReauthForPayment: true,
    reauthVerified,
    actor: req.user,
  });

  if (!result.ok) return res.status(result.status || 400).json(result);

  userData.recordActivity(
    req.user.userId,
    "system",
    "Pengaturan portal diperbarui",
    `Bagian: ${section || "umum"}`,
    "info"
  );
  res.json(result);
}

app.post("/api/admin/portal-config", requireAdmin, (req, res) => {
  handleAdminPortalConfigUpdate(req, res, "");
});

app.patch("/api/admin/portal-config/:section", requireAdmin, (req, res) => {
  const sec = String(req.params.section || "").trim().toLowerCase();
  if (!["payment", "google", "email", "demo"].includes(sec)) {
    return res.status(400).json({ ok: false, message: "Bagian pengaturan tidak dikenali." });
  }
  handleAdminPortalConfigUpdate(req, res, sec);
});

app.get("/api/state", (req, res) => {
  res.json(getFullState(req.user));
});

app.get("/api/activity", (req, res) => {
  res.json({ ok: true, items: userData.getActivities(req.user.userId) });
});

// --- Connection / VPS Profiles (Scoped to req.user.userId) ---

app.post("/api/proxy/profile", requireAdmin, async (req, res) => {
  try {
    const uid = req.user.userId;
    const current = userData.loadMergedProfile(uid);
    const body = req.body || {};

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

    let message = "Perubahan berhasil disimpan.";
    if (isTunnelOwnedBy(uid) && proxy.tunnelTargetChanged(current, merged)) {
      await proxy.disconnect({ waitMs: 2000 });
      activeTunnelOwnerId = null;
      message = "Alamat server berubah sehingga koneksi diputus. Klik Hubungkan untuk menyambung ulang.";
    }
    userData.saveMergedProfile(uid, merged);
    userData.recordActivity(
      uid,
      "connection",
      "Konfigurasi koneksi disimpan",
      `Profil: ${merged.vpsProfileName || "Profil utama"} (${merged.vpsIp || "Belum diisi"})`,
      "info"
    );
    res.json({ ok: true, message, state: getFullState(req.user) });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/proxy/start", requireAdmin, async (req, res) => {
  try {
    const uid = req.user.userId;
    if (proxy.isConnected() && activeTunnelOwnerId && activeTunnelOwnerId !== uid) {
      return res.status(409).json({
        ok: false,
        message: "Koneksi server sedang digunakan oleh sesi pengguna lain. Coba lagi setelah koneksi tersebut diputuskan.",
        state: getFullState(req.user),
      });
    }
    const profile = userData.loadMergedProfile(uid);
    const result = await proxy.connect(profile);
    if (result.ok) {
      activeTunnelOwnerId = uid;
    }
    userData.recordActivity(
      uid,
      "connection",
      result.ok ? "Koneksi berhasil terhubung" : "Gagal menghubungkan ke server",
      result.ok ? `Terhubung ke ${profile.vpsIp || "server"}` : safeErrorMessage(result.message),
      result.ok ? "success" : "error"
    );
    res.json({
      ...result,
      message: result.ok
        ? "Berhasil terhubung ke server."
        : safeErrorMessage(result.message, "Koneksi belum berhasil. Periksa pengaturan Anda dan coba lagi."),
      state: getFullState(req.user),
    });
  } catch (e) {
    const msg = safeErrorMessage(e, "Koneksi belum berhasil. Periksa pengaturan Anda dan coba lagi.");
    userData.recordActivity(req.user.userId, "connection", "Gagal menghubungkan ke server", msg, "error");
    res.status(500).json({ ok: false, message: msg, state: getFullState(req.user) });
  }
});

app.post("/api/proxy/stop", requireAdmin, async (req, res) => {
  try {
    const uid = req.user.userId;
    remoteBrowser.closeAllForUser(uid);
    if (isTunnelOwnedBy(uid)) {
      await Promise.race([
        proxy.disconnect({ waitMs: 2000 }),
        sleep(2200),
      ]);
      activeTunnelOwnerId = null;
      userData.recordActivity(uid, "connection", "Koneksi diputuskan", "Tunnel server dihentikan oleh pengguna.", "info");
    }
    res.json({ ok: true, message: "Koneksi berhasil diputuskan.", state: getFullState(req.user) });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e), state: getFullState(req.user) });
  }
});

app.get("/api/proxy/check-ip", requireAdmin, async (req, res) => {
  try {
    const uid = req.user.userId;
    const proof = await buildEgressProof(uid);
    if (proof.proxyOn && proof.viaProxy !== "—" && proof.geo) {
      userData.saveLastGeo(uid, proof.geo, proof.viaProxy);
    }
    userData.recordActivity(
      uid,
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
      geo: proof.geo,
      egressProof: proof,
      vpsHeader: userData.getVpsHeaderInfo(uid),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/vps-profiles", async (req, res) => {
  try {
    const uid = req.user.userId;
    if (isTunnelOwnedBy(uid)) {
      await proxy.disconnect({ waitMs: 2000 });
      activeTunnelOwnerId = null;
    }
    const entry = userData.createVpsProfile(uid, req.body?.name);
    userData.recordActivity(uid, "connection", "Profil koneksi dibuat", `Nama profil: ${entry.name}`, "success");
    res.json({
      ok: true,
      message: `Profil "${entry.name}" berhasil dibuat.`,
      entry,
      state: getFullState(req.user),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.post("/api/vps-profiles/active", async (req, res) => {
  try {
    const uid = req.user.userId;
    const { id, formPatch } = req.body || {};
    if (formPatch && typeof formPatch === "object") {
      const current = userData.loadMergedProfile(uid);
      const nextPassword =
        typeof formPatch.sshPassword === "string" && formPatch.sshPassword.length > 0
          ? formPatch.sshPassword
          : current.sshPassword;
      const nextPassphrase =
        typeof formPatch.keyPassphrase === "string" && formPatch.keyPassphrase.length > 0
          ? formPatch.keyPassphrase
          : current.keyPassphrase;
      userData.saveMergedProfile(uid, {
        ...current,
        ...formPatch,
        sshPassword: nextPassword,
        keyPassphrase: nextPassphrase,
      });
    }
    let message = "Profil koneksi aktif diperbarui.";
    if (isTunnelOwnedBy(uid)) {
      await proxy.disconnect({ waitMs: 2000 });
      activeTunnelOwnerId = null;
      message = "Profil diganti. Klik Hubungkan untuk menyambung ke server ini.";
    }
    if (!userData.setActiveVpsProfileId(uid, id)) {
      return res.status(404).json({ ok: false, message: "Profil tidak ditemukan." });
    }
    const info = userData.getVpsHeaderInfo(uid);
    userData.recordActivity(uid, "connection", "Profil koneksi diganti", `Aktif: ${info.name}`, "info");
    res.json({ ok: true, message, state: getFullState(req.user) });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.delete("/api/vps-profiles/:id", (req, res) => {
  const uid = req.user.userId;
  if (isTunnelOwnedBy(uid)) {
    return res.status(400).json({ ok: false, message: "Putuskan koneksi terlebih dahulu sebelum menghapus profil." });
  }
  const result = userData.deleteVpsProfile(uid, req.params.id);
  if (!result.ok) return res.status(400).json(result);
  userData.recordActivity(uid, "connection", "Profil koneksi dihapus", "Satu profil server telah dihapus.", "warning");
  res.json({ ok: true, message: "Profil koneksi berhasil dihapus.", state: getFullState(req.user) });
});

// --- Accounts CRUD (Strictly Isolated per req.user.userId) ---

app.get("/api/accounts", requireAdmin, (req, res) => {
  res.json({ ok: true, accounts: userData.listAccounts(req.user.userId) });
});

app.post("/api/accounts", requireAdmin, (req, res) => {
  try {
    const uid = req.user.userId;
    const { label, email, status, notes } = req.body || {};
    const acc = userData.createAccount(uid, label);
    if (email !== undefined || status !== undefined || notes !== undefined) {
      userData.updateAccount(uid, acc.id, {
        ...(email !== undefined ? { email: String(email).trim() } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(notes !== undefined ? { notes: String(notes).trim() } : {}),
      });
    }
    const finalAcc = userData.findAccount(uid, acc.id);
    userData.recordActivity(uid, "account", "Akun ditambahkan", `Label: ${finalAcc.label}`, "success");
    res.json({
      ok: true,
      account: finalAcc,
      accounts: userData.listAccounts(uid),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e) });
  }
});

app.patch("/api/accounts/:id", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  const { label, email, status, notes } = req.body || {};
  const patch = {};
  if (label !== undefined && String(label).trim()) patch.label = String(label).trim();
  if (email !== undefined) patch.email = String(email).trim();
  if (status !== undefined) patch.status = status;
  if (notes !== undefined) patch.notes = String(notes).trim();

  const updated = userData.updateAccount(uid, req.params.id, patch);
  if (!updated) {
    return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
  }
  userData.recordActivity(uid, "account", "Data akun diperbarui", `Label: ${updated.label} (${updated.status})`, "info");
  res.json({ ok: true, account: updated, accounts: userData.listAccounts(uid) });
});

app.delete("/api/accounts/:id", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  const removed = userData.deleteAccount(uid, req.params.id);
  if (!removed) {
    return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
  }
  remoteBrowser.resetAccountSession(uid, req.params.id);
  userData.recordActivity(uid, "account", "Akun dihapus", `Label: ${removed.label}`, "warning");
  res.json({ ok: true, accounts: userData.listAccounts(uid), browserRuntime: remoteBrowser.getRuntimeStats(uid) });
});

// ==================== CLOUD REMOTE BROWSER APIs ====================

app.get("/api/browser/status", requireAdmin, (req, res) => {
  res.json({ ok: true, browserRuntime: remoteBrowser.getRuntimeStats(req.user.userId) });
});

app.post("/api/browser/:accountId/open", requireAdmin, async (req, res) => {
  try {
    const uid = req.user.userId;
    const acc = userData.findAccount(uid, req.params.accountId);
    if (!acc) {
      return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
    }
    const profile = userData.loadMergedProfile(uid);
    const mode = req.body?.mode === "signup" ? "signup" : "home";
    const targetUrl =
      mode === "signup"
        ? proxy.normalizeMusePortalUrl(profile.museSignupUrl)
        : proxy.normalizeMuseHomeUrl(profile.museHomeUrl);

    const socksPort = isTunnelOwnedBy(uid)
      ? Number(proxy.getActiveProfile()?.localPort || profile.localPort || proxy.DEFAULT_LOCAL_PORT)
      : null;

    const viewport = req.body?.viewport === "desktop" ? "desktop" : "mobile";

    const result = await remoteBrowser.openSession({
      userId: uid,
      accountId: acc.id,
      accountLabel: acc.label,
      url: targetUrl,
      socksPort,
      viewport,
    });

    if (!result.ok) {
      return res.status(400).json({ ...result, browserRuntime: remoteBrowser.getRuntimeStats(uid) });
    }

    userData.recordActivity(
      uid,
      "account",
      mode === "signup" ? "Browser pendaftaran dibuka" : "Browser akun dibuka",
      `${acc.label} (${socksPort ? `Proxy SOCKS5 :${socksPort}` : "Koneksi langsung VPS"})`,
      "success"
    );

    res.json({
      ...result,
      account: { id: acc.id, label: acc.label, email: acc.email || "", status: acc.status },
      browserRuntime: remoteBrowser.getRuntimeStats(uid),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e, "Gagal membuka browser terisolasi.") });
  }
});

app.post("/api/browser/:accountId/close", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  remoteBrowser.closeSession(uid, req.params.accountId);
  res.json({ ok: true, message: "Sesi browser ditutup.", browserRuntime: remoteBrowser.getRuntimeStats(uid) });
});

app.post("/api/browser/:accountId/reset", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  const acc = userData.findAccount(uid, req.params.accountId);
  if (!acc) return res.status(404).json({ ok: false, message: "Akun tidak ditemukan." });
  const result = remoteBrowser.resetAccountSession(uid, acc.id);
  userData.recordActivity(uid, "account", "Session browser direset", `Akun: ${acc.label}`, "warning");
  res.json({ ...result, browserRuntime: remoteBrowser.getRuntimeStats(uid) });
});

app.post("/api/browser/close-all", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  const count = remoteBrowser.closeAllForUser(uid);
  userData.recordActivity(uid, "system", "Semua sesi browser ditutup", `${count} sesi dihentikan.`, "info");
  res.json({
    ok: true,
    message: count > 0 ? `${count} sesi browser ditutup.` : "Tidak ada sesi browser yang aktif.",
    browserRuntime: remoteBrowser.getRuntimeStats(uid),
  });
});

app.post("/api/browser/prune", requireAdmin, (req, res) => {
  const uid = req.user.userId;
  const result = remoteBrowser.pruneUserCaches(uid);
  userData.recordActivity(uid, "system", "Cache browser dibersihkan", result.message, "info");
  res.json({ ...result, browserRuntime: remoteBrowser.getRuntimeStats(uid) });
});

// --- Backup Export & Restore (Scoped to req.user.userId, no credentials) ---

app.get("/api/backup", (req, res) => {
  const uid = req.user.userId;
  const payload = {
    exportedAt: new Date().toISOString(),
    app: "arva-nexmus",
    version: "1.1",
    owner: req.user.username,
    includesCredentials: false,
    accounts: userData.listAccounts(uid).map((a) => ({
      label: a.label,
      email: a.email || "",
      status: a.status || "draft",
      notes: a.notes || "",
    })),
    vpsProfiles: userData.listVpsProfiles(uid).map((p) => ({
      name: p.name,
      vpsIp: p.vpsIp || "",
      localPort: p.localPort,
    })),
  };
  userData.recordActivity(
    uid,
    "backup",
    "Cadangan data diekspor",
    `${payload.accounts.length} akun & ${payload.vpsProfiles.length} profil (tanpa kredensial sensitif).`,
    "success"
  );
  res.json(payload);
});

app.post("/api/backup/restore", (req, res) => {
  try {
    const uid = req.user.userId;
    const incoming = req.body;
    if (!incoming || !Array.isArray(incoming.accounts)) {
      return res.status(400).json({
        ok: false,
        message: "Format file cadangan tidak valid. Pastikan file berasal dari ekspor Arva Nexmus.",
      });
    }

    const existing = userData.listAccounts(uid);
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

      const created = userData.createAccount(uid, label);
      userData.updateAccount(uid, created.id, { email, status, notes });
      existingKeys.add(key);
      importedCount += 1;
    }

    userData.recordActivity(
      uid,
      "backup",
      "Pemulihan data selesai",
      `${importedCount} akun baru berhasil dipulihkan dari file cadangan.`,
      "success"
    );

    res.json({
      ok: true,
      importedCount,
      message:
        importedCount > 0
          ? `${importedCount} akun baru berhasil dipulihkan.`
          : "Tidak ada akun baru untuk ditambahkan (semua data sudah ada).",
      state: getFullState(req.user),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: safeErrorMessage(e, "Gagal memulihkan data cadangan.") });
  }
});

// ==================== ADMIN ROUTES ====================

app.get("/api/admin/users", requireAdmin, (_req, res) => {
  res.json({
    ok: true,
    users: auth.listUsers(),
    ...auth.getAuthSettings(),
  });
});

app.post("/api/admin/users", requireAdmin, (req, res) => {
  const { name, username, password, role } = req.body || {};
  const result = auth.registerUser({ name, username, password, role: role === "admin" ? "admin" : "user" });
  if (!result.ok) return res.status(400).json(result);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pengguna baru ditambahkan",
    `Username: ${result.user.username} (${result.user.role})`,
    "success"
  );
  res.json({
    ok: true,
    user: result.user,
    users: auth.listUsers(),
    message: `Pengguna "${result.user.username}" berhasil ditambahkan.`,
  });
});

app.delete("/api/admin/users/:id", requireAdmin, (req, res) => {
  const result = auth.deleteUser(req.params.id, req.user.userId);
  if (!result.ok) return res.status(400).json(result);
  userData.removeUserData(req.params.id);
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pengguna dihapus",
    `Username: ${result.removed.username}`,
    "warning"
  );
  res.json({
    ok: true,
    users: auth.listUsers(),
    message: `Pengguna "${result.removed.username}" dan datanya telah dihapus.`,
  });
});

app.post("/api/admin/settings", requireAdmin, (req, res) => {
  const { allowSelfRegister } = req.body || {};
  const result = auth.setAllowSelfRegister(Boolean(allowSelfRegister));
  userData.recordActivity(
    req.user.userId,
    "system",
    "Pengaturan pendaftaran diperbarui",
    result.allowSelfRegister ? "Pendaftaran mandiri dibuka." : "Pendaftaran mandiri ditutup.",
    "info"
  );
  res.json({
    ...result,
    message: result.allowSelfRegister
      ? "Pendaftaran mandiri (/register) sekarang dibuka."
      : "Pendaftaran mandiri (/register) sekarang ditutup.",
  });
});

// --- Admin License Management ---

app.get("/api/admin/licenses", requireAdmin, (_req, res) => {
  res.json({ ok: true, licenses: licenseStore.listLicenses() });
});

app.post("/api/admin/licenses", requireAdmin, (req, res) => {
  const { ownerName, maxDevices, expiresAt, notes } = req.body || {};
  const created = licenseStore.createLicense({ ownerName, maxDevices, expiresAt, notes });
  userData.recordActivity(
    req.user.userId,
    "system",
    "Kunci lisensi dibuat",
    `${created.key} (${created.ownerName} · maks ${created.maxDevices} perangkat)`,
    "success"
  );
  res.json({ ok: true, license: created, licenses: licenseStore.listLicenses() });
});

app.post("/api/admin/licenses/:id/toggle", requireAdmin, (req, res) => {
  const result = licenseStore.toggleLicense(req.params.id, Boolean(req.body?.active));
  if (!result.ok) return res.status(404).json(result);
  res.json({ ok: true, licenses: licenseStore.listLicenses() });
});

app.post("/api/admin/licenses/:id/reset-devices", requireAdmin, (req, res) => {
  const result = licenseStore.resetLicenseDevices(req.params.id);
  if (!result.ok) return res.status(404).json(result);
  res.json({ ok: true, message: result.message, licenses: licenseStore.listLicenses() });
});

app.delete("/api/admin/licenses/:id", requireAdmin, (req, res) => {
  const result = licenseStore.deleteLicense(req.params.id);
  if (!result.ok) return res.status(404).json(result);
  res.json({ ok: true, licenses: licenseStore.listLicenses() });
});

// Fallback
app.get("*", (_req, res) => {
  res.redirect("/");
});

const server = app.listen(PORT, HOST, () => {
  console.log("\n==================================================");
  console.log("  ARVA NEXMUS — by Arva Kreasi Digital (Multi-User)");
  console.log("==================================================");
  console.log(`  Lokal (PC) : http://localhost:${PORT}`);
  const lanUrls = getLanUrls(PORT);
  if (lanUrls.length) {
    lanUrls.forEach((u) => console.log(`  HP / LAN   : ${u}`));
  }
  console.log("  Data       :", proxy.APP_DIR);
  console.log("==================================================\n");
});

// ==================== WEBSOCKET VNC BRIDGE (/ws/browser/:accountId) ====================

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const match = /^\/ws\/browser\/([a-zA-Z0-9_-]+)/.exec(req.url || "");
  if (!match) {
    socket.destroy();
    return;
  }

  const sess = auth.getSession(req);
  if (!sess) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  const accountId = match[1];
  const browserSess = remoteBrowser.touchSession(sess.userId, accountId);
  if (!browserSess) {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    const tcp = net.createConnection({ host: "127.0.0.1", port: browserSess.vncPort });

    tcp.on("data", (chunk) => {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(chunk, { binary: true });
        } catch {
          tcp.destroy();
        }
      }
    });

    ws.on("message", (msg) => {
      remoteBrowser.touchSession(sess.userId, accountId);
      if (!tcp.destroyed) {
        tcp.write(Buffer.isBuffer(msg) ? msg : Buffer.from(msg));
      }
    });

    const cleanup = () => {
      try {
        if (!tcp.destroyed) tcp.destroy();
      } catch {
        /* ignore */
      }
      try {
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close();
      } catch {
        /* ignore */
      }
    };

    tcp.on("error", cleanup);
    tcp.on("close", cleanup);
    ws.on("error", cleanup);
    ws.on("close", cleanup);
  });
});

process.on("SIGINT", async () => {
  console.log("\nMenutup server, browser terisolasi & memutus koneksi...");
  remoteBrowser.closeAllSessions();
  await Promise.race([proxy.disconnect({ waitMs: 1500 }), sleep(2000)]);
  server.close(() => process.exit(0));
});
