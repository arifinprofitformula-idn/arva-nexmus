/**
 * Scalev API v3 Direct PayLink Client
 * Official flow from dev.scalev.com:
 * 1. POST https://api.scalev.com/v3/orders (Authorization: Bearer <SCALEV_API_KEY>)
 *    with payment_method: "payment_link" and official variant_unique_id.
 * 2. GET https://api.scalev.com/v3/stores/{store_id}/public/orders/{secret_slug}
 *    (X-Scalev-Storefront-Api-Key: <SCALEV_STOREFRONT_API_KEY>)
 *    to retrieve the authoritative server-selected redirect_url.
 */

const SCALEV_API_BASE = "https://api.scalev.com";

function normalizeIndoPhone(raw) {
  let digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  else if (digits.startsWith("8")) digits = "62" + digits;
  return digits;
}

function isDirectPaylinkConfigured(env = process.env) {
  return Boolean(
    String(env.SCALEV_API_KEY || "").trim() &&
      String(env.SCALEV_STORE_ID || "").trim() &&
      String(env.SCALEV_STOREFRONT_API_KEY || "").trim() &&
      (String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim() || String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim())
  );
}

async function createScalevPaylinkOrder(
  { customerName, customerEmail, customerPhone, includeAndroid, quantity },
  env = process.env
) {
  const apiKey = String(env.SCALEV_API_KEY || "").trim();
  const storeId = String(env.SCALEV_STORE_ID || "").trim();
  const storefrontKey = String(env.SCALEV_STOREFRONT_API_KEY || "").trim();
  const variantId = includeAndroid
    ? String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim()
    : String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim();

  if (!apiKey || !storeId || !storefrontKey || !variantId) {
    return { ok: false, message: "Konfigurasi Scalev API v3 belum lengkap di server." };
  }

  const createBody = {
    store_unique_id: storeId,
    customer_name: String(customerName || "Pelanggan Nexmus").trim(),
    customer_phone: normalizeIndoPhone(customerPhone),
    customer_email: String(customerEmail || "").trim().toLowerCase(),
    ordervariants: [
      {
        quantity: Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1))),
        variant_unique_id: variantId,
      },
    ],
    payment_method: "payment_link",
  };

  // Step 1: Create order in Scalev
  const res1 = await fetch(`${SCALEV_API_BASE}/v3/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(createBody),
  });

  const json1 = await res1.json().catch(() => ({}));
  if (!res1.ok) {
    return {
      ok: false,
      message: json1?.message || `Gagal membuat tagihan Scalev (HTTP ${res1.status}).`,
    };
  }

  const orderObj = json1?.data || json1 || {};
  const externalOrderId = String(orderObj.order_id || orderObj.id || "").trim();
  const secretSlug = String(orderObj.secret_slug || "").trim();

  if (!externalOrderId || !secretSlug) {
    return { ok: false, message: "Respon Scalev tidak menyertakan order_id / secret_slug." };
  }

  // Step 2: Query public order via Storefront API to obtain authoritative redirect_url
  const res2 = await fetch(
    `${SCALEV_API_BASE}/v3/stores/${encodeURIComponent(storeId)}/public/orders/${encodeURIComponent(secretSlug)}`,
    {
      method: "GET",
      headers: {
        "X-Scalev-Storefront-Api-Key": storefrontKey,
        Accept: "application/json",
      },
    }
  );

  const json2 = await res2.json().catch(() => ({}));
  const pubOrder = json2?.data || json2 || {};
  const redirectUrl = String(pubOrder.redirect_url || "").trim();

  if (!res2.ok || !redirectUrl) {
    return {
      ok: false,
      message: json2?.message || "Gagal mengambil link pembayaran PayLink dari Scalev.",
    };
  }

  return {
    ok: true,
    externalOrderId,
    secretSlug,
    redirectUrl,
    variantUniqueId: variantId,
    totalAmount: Number(pubOrder.total || orderObj.total || 0),
  };
}

module.exports = {
  isDirectPaylinkConfigured,
  createScalevPaylinkOrder,
};
