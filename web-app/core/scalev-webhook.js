const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { APP_DIR, ensureAppDir } = require("./proxy-core");

const PROCESSED_EVENTS_FILE = path.join(APP_DIR, "scalev-events.json");

function loadProcessedEvents() {
  ensureAppDir();
  if (!fs.existsSync(PROCESSED_EVENTS_FILE)) return { events: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(PROCESSED_EVENTS_FILE, "utf8"));
    return parsed && typeof parsed.events === "object" ? parsed : { events: {} };
  } catch {
    return { events: {} };
  }
}

function saveProcessedEvents(store) {
  ensureAppDir();
  // Keep latest 2000 event keys to prevent unbounded file growth
  const keys = Object.keys(store.events || {});
  if (keys.length > 2000) {
    const trimmed = {};
    keys.slice(-1500).forEach((k) => {
      trimmed[k] = store.events[k];
    });
    store.events = trimmed;
  }
  fs.writeFileSync(PROCESSED_EVENTS_FILE, JSON.stringify(store, null, 2), "utf8");
}

function hasProcessedEvent(eventKey) {
  if (!eventKey) return false;
  const store = loadProcessedEvents();
  return Boolean(store.events[eventKey]);
}

function markEventProcessed(eventKey, meta = {}) {
  if (!eventKey) return;
  const store = loadProcessedEvents();
  store.events[eventKey] = {
    processedAt: new Date().toISOString(),
    ...meta,
  };
  saveProcessedEvents(store);
}

/**
 * Verify Scalev webhook HMAC-SHA256 signature (Base64) against raw request body bytes.
 * Header: X-Scalev-Hmac-Sha256
 */
function verifyScalevSignature(rawBodyBuffer, receivedSignature, signingSecret) {
  const secret = String(signingSecret || "").trim();
  const received = String(receivedSignature || "").trim();
  if (!secret || !received || !Buffer.isBuffer(rawBodyBuffer)) {
    return false;
  }
  const computed = crypto.createHmac("sha256", secret).update(rawBodyBuffer).digest("base64");
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(computed, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Resolve purchased Nexmus plan strictly from Scalev's official variant_unique_id
 * configured in server environment variables (never trusting browser-submitted prices).
 */
function resolvePlanFromScalevItems(items = [], env = process.env) {
  const androidVariantId = String(env.SCALEV_VARIANT_ANDROID_ID || "").trim();
  const desktopVariantId = String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim();
  const bundleVariantId = String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim();
  const upgradeVariantId = String(env.SCALEV_VARIANT_ANDROID_UPGRADE_ID || "").trim();

  if (!Array.isArray(items) || !items.length) {
    return { ok: false, reason: "Payload Scalev tidak berisi item/varian produk." };
  }

  let matched = null;
  let totalQty = 0;
  let includeAndroid = false;
  let plan = "desktop";
  let orderType = "new_license";

  for (const item of items) {
    const vid = String(item?.variant_unique_id || item?.variant_id || "").trim();
    const qty = Math.max(1, Math.min(50, Math.floor(Number(item?.quantity) || 1)));
    if (!vid) continue;

    if (upgradeVariantId && vid === upgradeVariantId) {
      matched = vid;
      includeAndroid = true;
      plan = "bundle";
      orderType = "android_upgrade";
      totalQty = 1;
      break;
    } else if (bundleVariantId && vid === bundleVariantId) {
      matched = vid;
      includeAndroid = true;
      plan = "bundle";
      totalQty += qty;
    } else if (androidVariantId && vid === androidVariantId) {
      matched = vid;
      includeAndroid = true;
      plan = "android";
      totalQty += qty;
    } else if (desktopVariantId && vid === desktopVariantId) {
      matched = vid;
      plan = "desktop";
      totalQty += qty;
    }
  }

  if (!matched || totalQty < 1) {
    return {
      ok: false,
      reason: "variant_unique_id tidak cocok dengan konfigurasi SCALEV_VARIANT_ANDROID_ID / SCALEV_VARIANT_DESKTOP_ID / SCALEV_VARIANT_BUNDLE_ID / SCALEV_VARIANT_ANDROID_UPGRADE_ID.",
    };
  }

  return {
    ok: true,
    variantUniqueId: matched,
    plan,
    includeAndroid,
    orderType,
    quantity: totalQty,
  };
}

/**
 * Normalize Scalev webhook payload across order.created, payment.received,
 * and order.payment_status_changed.
 */
function parseScalevWebhookPayload(payload) {
  const root = payload && typeof payload === "object" ? payload : {};
  const event = String(root.event || "").trim().toLowerCase();
  const data = root.data && typeof root.data === "object" ? root.data : root;

  const scalevOrderId = String(data.order_id || data.id || "").trim();
  const paymentStatus = String(data.payment_status || "").trim().toLowerCase();
  const customer = data.customer && typeof data.customer === "object" ? data.customer : {};
  const items = Array.isArray(data.ordervariants)
    ? data.ordervariants
    : Array.isArray(data.items)
      ? data.items
      : [];

  const isPaidEvent =
    event === "payment.received" ||
    (event === "order.payment_status_changed" && (paymentStatus === "paid" || paymentStatus === "settled")) ||
    (event === "order.created" && (paymentStatus === "paid" || paymentStatus === "settled"));

  const isOrderCreated = event === "order.created";

  const eventKey =
    String(root.event_unique_id || root.id || "").trim() ||
    `${event}:${scalevOrderId}:${paymentStatus || "na"}`;

  return {
    event,
    eventKey,
    scalevOrderId,
    paymentStatus,
    isOrderCreated,
    isPaidEvent,
    customerName: String(customer.name || data.customer_name || "Pelanggan Nexmus").trim(),
    customerEmail: String(customer.email || data.customer_email || "").trim().toLowerCase(),
    customerPhone: String(customer.phone || data.customer_phone || "").trim(),
    totalAmount: Number(data.total || data.subtotal || data.pg_paid_info?.amount || 0),
    paymentMethod: String(data.sub_payment_method || data.payment_method || "scalev").trim(),
    pgReferenceId: String(data.pg_reference_id || "").trim(),
    items,
  };
}

function getPublicScalevCheckoutConfig(env = process.env) {
  const androidUrl = String(env.SCALEV_PAYLINK_ANDROID_URL || "").trim();
  const desktopUrl = String(env.SCALEV_PAYLINK_DESKTOP_URL || "").trim();
  const bundleUrl = String(env.SCALEV_PAYLINK_BUNDLE_URL || "").trim();
  return {
    enabled: Boolean(androidUrl || desktopUrl || bundleUrl),
    androidUrl,
    desktopUrl,
    bundleUrl,
  };
}

module.exports = {
  verifyScalevSignature,
  resolvePlanFromScalevItems,
  parseScalevWebhookPayload,
  hasProcessedEvent,
  markEventProcessed,
  getPublicScalevCheckoutConfig,
};
