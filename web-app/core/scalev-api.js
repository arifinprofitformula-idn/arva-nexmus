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

function isAndroidUpgradePaylinkConfigured(env = process.env) {
  return Boolean(
    String(env.SCALEV_API_KEY || "").trim() &&
      String(env.SCALEV_STORE_ID || "").trim() &&
      String(env.SCALEV_STOREFRONT_API_KEY || "").trim() &&
      String(env.SCALEV_VARIANT_ANDROID_UPGRADE_ID || "").trim()
  );
}

function isApiPaylinkReady(env = process.env) {
  return Boolean(String(env.SCALEV_API_KEY || "").trim() && String(env.SCALEV_STORE_ID || "").trim() && String(env.SCALEV_STOREFRONT_API_KEY || "").trim());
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

async function resolveStoreInfo(rawStoreId, apiKey) {
  const clean = String(rawStoreId || "").trim();
  const info = {
    uniqueId: clean.startsWith("store_") ? clean : "",
    numericId: /^\d+$/.test(clean) ? clean : "",
  };
  // Never overwrite an already-valid store_xxx uniqueId!
  if (info.uniqueId && info.numericId) return info;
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
      list.find((s) => String(s.id) === clean || String(s.unique_id) === clean) ||
      (!info.uniqueId ? list[0] : null);
    if (match) {
      if (!info.uniqueId && match.unique_id) info.uniqueId = String(match.unique_id).trim();
      if (!info.numericId && match.id !== undefined && match.id !== null) info.numericId = String(match.id).trim();
    }
  } catch {
    /* fallback */
  }
  if (!info.uniqueId) info.uniqueId = clean;
  return info;
}

async function createScalevPaylinkOrder(
  {
    customerName,
    customerEmail,
    customerPhone,
    plan = "",
    includeAndroid,
    quantity,
    orderType = "new_license",
    discountCode = "",
    productDiscount = 0,
    paymentMethod = "payment_link",
    variantUniqueId = "",
  },
  env = process.env
) {
  const apiKey = String(env.SCALEV_API_KEY || "").trim();
  const rawStoreId = String(env.SCALEV_STORE_ID || "").trim();
  const storefrontKey = String(env.SCALEV_STOREFRONT_API_KEY || "").trim();
  const cleanPlan = String(plan || "").trim().toLowerCase();
  const variantId = String(variantUniqueId || "").trim() || (orderType === "android_upgrade"
      ? String(env.SCALEV_VARIANT_ANDROID_UPGRADE_ID || "").trim()
      : cleanPlan === "android"
        ? String(env.SCALEV_VARIANT_ANDROID_ID || "").trim()
        : cleanPlan === "bundle" || (!cleanPlan && includeAndroid)
          ? String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim()
          : String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim());

  if (!apiKey || !rawStoreId || !storefrontKey || !variantId) {
    return { ok: false, message: "Konfigurasi Scalev API v3 belum lengkap di server." };
  }

  const storeInfo = await resolveStoreInfo(rawStoreId, apiKey);
  const cleanCode = String(discountCode || "").trim().toUpperCase().slice(0, 40);
  const cleanDiscount = Math.max(0, Math.round(Number(productDiscount) || 0));
  const isNoPayment = paymentMethod === "no_payment";

  const createBody = {
    store_unique_id: storeInfo.uniqueId,
    customer_name: String(customerName || "Pelanggan Nexmus").trim(),
    customer_phone: normalizeIndoPhone(customerPhone),
    customer_email: String(customerEmail || "").trim().toLowerCase(),
    ordervariants: [
      {
        quantity: Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1))),
        variant_unique_id: variantId,
      },
    ],
    payment_method: isNoPayment ? "no_payment" : "payment_link",
  };
  if (cleanCode) {
    createBody.discount_code = cleanCode;
    createBody.discount_code_code = cleanCode;
    if (cleanDiscount > 0) {
      createBody.discount_code_discount = cleanDiscount;
    }
  } else if (cleanDiscount > 0) {
    createBody.product_discount = cleanDiscount;
  }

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
  if (cleanCode) {
    console.log(
      "[Scalev API v3] Order created with promo:",
      JSON.stringify({
        order_id: orderObj.order_id || orderObj.id,
        status: orderObj.status,
        discount_code: orderObj.discount_code || orderObj.discount_code_code || null,
        discount_code_discount: orderObj.discount_code_discount ?? null,
        product_discount: orderObj.product_discount ?? null,
        total: orderObj.total ?? null,
      })
    );
  }
  const externalOrderId = String(orderObj.order_id || orderObj.id || "").trim();
  const secretSlug = String(orderObj.secret_slug || "").trim();

  if (!externalOrderId) {
    return { ok: false, message: "Respon Scalev tidak menyertakan order_id." };
  }

  // For 100% free promo orders (no_payment), no PayLink redirect is needed
  if (isNoPayment) {
    return {
      ok: true,
      isFreeOrder: true,
      externalOrderId,
      secretSlug,
      redirectUrl: "",
      variantUniqueId: variantId,
      totalAmount: Number(orderObj.total || 0),
    };
  }

  if (!secretSlug) {
    return { ok: false, message: "Respon Scalev tidak menyertakan secret_slug." };
  }

  // Step 2: Query public order via Storefront API to obtain authoritative redirect_url
  // Note: /v3/stores/{store_id}/public/orders/{secret_slug} expects numeric store ID (fallback to unique_id)
  const storeCandidates = [
    orderObj.store?.id ? String(orderObj.store.id) : "",
    orderObj.store_id ? String(orderObj.store_id) : "",
    storeInfo.numericId,
    storeInfo.uniqueId,
  ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

  let redirectUrl = "";
  let totalFromPublic = 0;
  let lastStatus = 0;
  let lastJson = null;

  for (const sid of storeCandidates) {
    const res2 = await fetch(
      `${SCALEV_API_BASE}/v3/stores/${encodeURIComponent(sid)}/public/orders/${encodeURIComponent(secretSlug)}`,
      {
        method: "GET",
        headers: {
          "X-Scalev-Storefront-Api-Key": storefrontKey,
          Accept: "application/json",
        },
      }
    );
    const json2 = await res2.json().catch(() => ({}));
    lastStatus = res2.status;
    lastJson = json2;
    const pubOrder = json2?.data || json2 || {};
    if (res2.ok && pubOrder.redirect_url) {
      redirectUrl = String(pubOrder.redirect_url).trim();
      totalFromPublic = Number(pubOrder.total || 0);
      break;
    }
  }

  if (!redirectUrl) {
    // Fallback to Scalev's order-level URL if public order lookup returned nothing
    redirectUrl = String(orderObj.redirect_url || orderObj.payment_url || orderObj.public_order_url || "").trim();
  }

  if (!redirectUrl) {
    console.error("[Scalev API v3] GET public order failed:", lastStatus, JSON.stringify(lastJson));
    return {
      ok: false,
      message: extractScalevError(lastJson, lastStatus || 502),
    };
  }

  return {
    ok: true,
    externalOrderId,
    secretSlug,
    redirectUrl,
    variantUniqueId: variantId,
    totalAmount: Number(totalFromPublic || orderObj.total || 0),
  };
}

async function checkScalevDiscountCode(
  { code, plan = "", includeAndroid, quantity = 1, subtotal = 0, orderType = "new_license" },
  env = process.env
) {
  const cleanCode = String(code || "").trim().toUpperCase().slice(0, 40);
  if (!cleanCode) {
    return { ok: false, message: "Masukkan kode promo terlebih dahulu." };
  }

  const apiKey = String(env.SCALEV_API_KEY || "").trim();
  const rawStoreId = String(env.SCALEV_STORE_ID || "").trim();
  const storefrontKey = String(env.SCALEV_STOREFRONT_API_KEY || "").trim();
  const cleanPlan = String(plan || "").trim().toLowerCase();
  const variantId =
    orderType === "android_upgrade"
      ? String(env.SCALEV_VARIANT_ANDROID_UPGRADE_ID || "").trim()
      : cleanPlan === "android"
        ? String(env.SCALEV_VARIANT_ANDROID_ID || "").trim()
        : cleanPlan === "bundle" || (!cleanPlan && includeAndroid)
          ? String(env.SCALEV_VARIANT_BUNDLE_ID || "").trim()
          : String(env.SCALEV_VARIANT_DESKTOP_ID || "").trim();

  if (!apiKey || !rawStoreId || !storefrontKey || !variantId) {
    return { ok: false, message: "Kode promo belum tersedia saat ini." };
  }

  const storeInfo = await resolveStoreInfo(rawStoreId, apiKey);
  // discount-codes/check requires store_unique_id (store_xxx) first
  const storeCandidates = [storeInfo.uniqueId, storeInfo.numericId].filter(
    (v, idx, arr) => v && arr.indexOf(v) === idx
  );
  const qty = Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1)));
  const cleanSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));

  let lastErr = "Kode promo tidak ditemukan atau tidak valid.";
  for (const sid of storeCandidates) {
    try {
      const res = await fetch(
        `${SCALEV_API_BASE}/v3/stores/${encodeURIComponent(sid)}/public/discount-codes/check`,
        {
          method: "POST",
          headers: {
            "X-Scalev-Storefront-Api-Key": storefrontKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            code: cleanCode,
            items: [
              {
                type: "product",
                variant_unique_id: variantId,
                quantity: qty,
              },
            ],
            net_product_price: cleanSubtotal,
            gross_revenue: cleanSubtotal,
            payment_method: "payment_link",
          }),
        }
      );

      const json = await res.json().catch(() => ({}));
      if (res.status === 404 && /store not found/i.test(JSON.stringify(json))) {
        continue;
      }
      if (!res.ok) {
        lastErr = extractScalevError(json, res.status);
        if (res.status === 400 || res.status === 404 || res.status === 422) {
          return { ok: false, message: lastErr };
        }
        continue;
      }

      const d = json?.data || json || {};
      const dc = d.discount_code && typeof d.discount_code === "object" ? d.discount_code : null;

      if (!dc) {
        return { ok: false, message: "Kode promo tidak ditemukan." };
      }
      if (dc.is_enabled === false) {
        return { ok: false, message: "Kode promo sedang tidak aktif." };
      }
      if (dc.is_expiry && dc.expiry_time) {
        const expMs = new Date(dc.expiry_time).getTime();
        if (Number.isFinite(expMs) && expMs < Date.now()) {
          return { ok: false, message: "Kode promo sudah kedaluwarsa." };
        }
      }

      const usageLimit = Math.max(
        0,
        Math.floor(Number(dc.usage_limit ?? dc.max_usage ?? dc.limit ?? dc.quota ?? 0) || 0)
      );
      const isUsageLimit = Boolean(dc.is_usage_limit || usageLimit > 0);
      const currentUsage = Math.max(
        0,
        Math.floor(Number(dc.current_usage ?? dc.usage_count ?? dc.used_count ?? dc.redemption_count ?? 0) || 0)
      );
      if (isUsageLimit && usageLimit > 0 && currentUsage >= usageLimit) {
        return { ok: false, message: "Kuota pemakaian kode promo sudah habis." };
      }
      if (isUsageLimit && usageLimit > 0 && currentUsage + qty > usageLimit) {
        const rem = Math.max(0, usageLimit - currentUsage);
        return {
          ok: false,
          message: rem > 0 ? `Sisa kuota kode promo hanya ${rem} lisensi.` : "Kuota pemakaian kode promo sudah habis.",
        };
      }

      const limitPerCustomer = Math.max(
        0,
        Math.floor(
          Number(
            dc.usage_limit_per_customer ??
              dc.max_usage_per_customer ??
              (dc.is_usage_limit_per_customer || dc.is_per_customer_limit ? 1 : 0)
          ) || 0
        )
      );
      const isLimitPerCustomer = Boolean(
        dc.is_usage_limit_per_customer || dc.is_per_customer_limit || limitPerCustomer > 0
      );

      if (dc.is_minimum_revenue && Number(dc.minimum_revenue) > 0 && cleanSubtotal > 0 && cleanSubtotal < Number(dc.minimum_revenue)) {
        return {
          ok: false,
          message: `Minimal transaksi Rp${Number(dc.minimum_revenue).toLocaleString("id-ID")} untuk kode promo ini.`,
        };
      }

      // Check variant/product restriction when Scalev includes variant list on discount_code
      const restrictedVariants = Array.isArray(dc.variants)
        ? dc.variants.map((v) => String(v?.unique_id || v?.variant_unique_id || v || "").trim()).filter(Boolean)
        : Array.isArray(dc.variant_unique_ids)
          ? dc.variant_unique_ids.map((v) => String(v || "").trim()).filter(Boolean)
          : [];
      if (restrictedVariants.length > 0 && !restrictedVariants.includes(variantId)) {
        return {
          ok: false,
          message: "Kode promo ini tidak berlaku untuk paket/produk yang dipilih.",
        };
      }

      // Scalev's public/discount-codes/check returns is_eligible=false with reason="checkout_context_unavailable"
      // when called headlessly outside Scalev's own landing page. Only reject for actual business ineligibility reasons.
      if (d.is_eligible === false) {
        const rawReason = String(d.ineligible_reason || d.reason || d.message || "").trim();
        const isHeadlessContextNotice = /^checkout_context_unavailable$/i.test(rawReason);
        if (!isHeadlessContextNotice) {
          const friendlyMap = {
            usage_limit_reached: "Kuota pemakaian kode promo sudah habis.",
            usage_limit_exceeded: "Kuota pemakaian kode promo sudah habis.",
            customer_usage_limit_reached: "Anda sudah pernah menggunakan kode promo ini.",
            expired: "Kode promo sudah kedaluwarsa.",
            disabled: "Kode promo sedang tidak aktif.",
            minimum_revenue_not_met: "Total transaksi belum memenuhi minimal kode promo.",
            product_not_eligible: "Kode promo tidak berlaku untuk produk yang dipilih.",
            variant_not_eligible: "Kode promo tidak berlaku untuk paket yang dipilih.",
          };
          const mapped = friendlyMap[rawReason.toLowerCase()];
          return {
            ok: false,
            message:
              mapped ||
              rawReason ||
              "Kode promo tidak berlaku untuk produk ini atau kuota pemakaiannya sudah habis.",
          };
        }
      }

      // Compute authoritative discount amount from Scalev's discount_code rule
      let discountAmount = 0;
      const pct = Number(dc.percentage || 0);
      if (d.is_eligible && Number(d.discount_code_discount) > 0) {
        discountAmount = Math.round(Number(d.discount_code_discount));
      } else if (dc.amount_type === "percentage" && pct > 0) {
        discountAmount = Math.round((cleanSubtotal * pct) / 100);
        if (dc.is_max_amount && Number(dc.max_amount) > 0) {
          discountAmount = Math.min(discountAmount, Math.round(Number(dc.max_amount)));
        }
      } else if (Number(dc.amount) > 0) {
        discountAmount = Math.round(Number(dc.amount));
      }

      if (cleanSubtotal > 0) {
        discountAmount = Math.min(cleanSubtotal, Math.max(0, discountAmount));
      }
      if (discountAmount <= 0) {
        return {
          ok: false,
          message: "Kode promo tidak memberikan potongan untuk produk yang dipilih.",
        };
      }

      return {
        ok: true,
        code: String(dc.code || cleanCode).toUpperCase(),
        discountAmount,
        discountPercent: dc.amount_type === "percentage" ? pct : 0,
        isUsageLimit,
        usageLimit,
        currentUsage,
        isLimitPerCustomer,
        limitPerCustomer,
        message: `Kode promo ${dc.code || cleanCode} berhasil diterapkan.`,
      };
    } catch {
      lastErr = "Gagal memeriksa kode promo ke Scalev. Coba lagi.";
    }
  }

  return { ok: false, message: lastErr };
}

module.exports = {
  isDirectPaylinkConfigured,
  isAndroidUpgradePaylinkConfigured,
  isApiPaylinkReady,
  createScalevPaylinkOrder,
  checkScalevDiscountCode,
};
