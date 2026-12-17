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

function extractScalevError(json, status) {
  if (!json || typeof json !== "object") return `Gagal membuat tagihan Scalev (HTTP ${status}).`;
  if (typeof json.message === "string" && json.message.trim()) return json.message.trim();
  if (typeof json.detail === "string" && json.detail.trim()) return json.detail.trim();
  if (json.errors && typeof json.errors === "object") {
    const parts = [];
    for (const [k, v] of Object.entries(json.errors)) {
      parts.push(`${k}: ${Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}`);
    }
    if (parts.length) return `Scalev HTTP ${status} — ${parts.join("; ")}`;
  }
  return `Gagal membuat tagihan Scalev (HTTP ${status}).`;
}

async function resolveStoreUniqueId(rawStoreId, apiKey) {
  const clean = String(rawStoreId || "").trim();
  if (clean.startsWith("store_")) return clean;
  // Auto-resolve numeric store ID or empty store ID via GET /v3/stores/simplified
  try {
    const res = await fetch(`${SCALEV_API_BASE}/v3/stores/simplified`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });
    const json = await res.json().catch(() => ({}));
    const list = Array.isArray(json?.data?.results)
      ? json.data.results
      : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.results)
          ? json.results
          : [];
    const match =
      list.find((s) => String(s.id) === clean || String(s.unique_id) === clean) || list[0];
    if (match?.unique_id) return String(match.unique_id).trim();
  } catch {
    /* fallback to raw */
  }
  return clean;
}

async function createScalevPaylinkOrder(
  { customerName, customerEmail, customerPhone, includeAndroid, quantity },
  env = process.env
) {
  const apiKey = String(env.SCALEV_API_KEY || "").trim();
  const rawStoreId = String(env.SCALEV_STORE_ID || "").trim();
  const storefrontKey = String(env.SCALEV_STOREFRONT_API_KEY || "").trim();
  const variantId = includeAndroid
    ? String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim()
    : String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim();

  if (!apiKey || !rawStoreId || !storefrontKey || !variantId) {
    return { ok: false, message: "Konfigurasi Scalev API v3 belum lengkap di server." };
  }

  const storeId = await resolveStoreUniqueId(rawStoreId, apiKey);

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
    console.error("[Scalev API v3] POST /v3/orders failed:", res1.status, JSON.stringify(json1));
    return {
      ok: false,
      message: extractScalevError(json1, res1.status),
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
    console.error("[Scalev API v3] GET public order failed:", res2.status, JSON.stringify(json2));
    return {
      ok: false,
      message: extractScalevError(json2, res2.status),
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
