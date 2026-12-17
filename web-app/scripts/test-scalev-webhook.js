/**
 * Scalev Webhook Self-Test Script
 * Usage (from web-app folder):
 *   node scripts/test-scalev-webhook.js
 *
 * Tests against the real scalev-webhook, auth-store, and order-store modules
 * using an isolated test order ID (cleans up or uses a safe test suffix).
 */
const assert = require("assert");
const crypto = require("crypto");
const scalevWebhook = require("../core/scalev-webhook");

const TEST_SECRET = "test_signing_secret_scalev_12345";
const TEST_ENV = {
  SCALEV_VARIANT_DESKTOP_ID: "variant_desktop_test",
  SCALEV_VARIANT_BUNDLE_ID: "variant_bundle_test",
};

function sign(rawStr, secret = TEST_SECRET) {
  return crypto.createHmac("sha256", secret).update(Buffer.from(rawStr, "utf8")).digest("base64");
}

// 1. Test valid signature verification
const samplePaidPayload = {
  event: "order.payment_status_changed",
  event_unique_id: "evt_test_001",
  created_at: new Date().toISOString(),
  data: {
    id: "01900000-0000-7000-8000-000000000099",
    order_id: "SVL-TEST-99001",
    payment_status: "paid",
    payment_method: "payment_link",
    sub_payment_method: "qris",
    total: 199000,
    customer: {
      name: "Pembeli Uji Scalev",
      email: "uji.scalev@example.com",
      phone: "6281234567890",
    },
    ordervariants: [
      {
        quantity: 1,
        variant_unique_id: "variant_bundle_test",
        price: 199000,
      },
    ],
  },
};

const rawBody = Buffer.from(JSON.stringify(samplePaidPayload), "utf8");
const validSig = sign(rawBody.toString("utf8"));

assert.strictEqual(
  scalevWebhook.verifyScalevSignature(rawBody, validSig, TEST_SECRET),
  true,
  "Valid HMAC-SHA256 signature must pass"
);

// 2. Test invalid signature rejection
assert.strictEqual(
  scalevWebhook.verifyScalevSignature(rawBody, "invalid_signature_base64==", TEST_SECRET),
  false,
  "Invalid signature must be rejected"
);
assert.strictEqual(
  scalevWebhook.verifyScalevSignature(rawBody, "", TEST_SECRET),
  false,
  "Missing signature must be rejected"
);

// 3. Test variant validation strictly from env (never trusting arbitrary variants)
const parsed = scalevWebhook.parseScalevWebhookPayload(samplePaidPayload);
assert.strictEqual(parsed.isPaidEvent, true, "order.payment_status_changed + paid must be recognized as paid");
assert.strictEqual(parsed.scalevOrderId, "SVL-TEST-99001");

const plan = scalevWebhook.resolvePlanFromScalevItems(parsed.items, TEST_ENV);
assert.strictEqual(plan.ok, true, "Configured variant_unique_id must resolve");
assert.strictEqual(plan.includeAndroid, true, "Bundle variant must enable Android");
assert.strictEqual(plan.quantity, 1);

const unknownPlan = scalevWebhook.resolvePlanFromScalevItems(
  [{ variant_unique_id: "variant_unknown_hacker", quantity: 1 }],
  TEST_ENV
);
assert.strictEqual(unknownPlan.ok, false, "Unknown variant_unique_id must be rejected");

// 4. Test live HTTP webhook if server is running on localhost:3456
async function runHttpTests() {
  const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3456";
  const secret = process.env.SCALEV_WEBHOOK_SECRET;
  if (!secret) {
    console.log("PASS [Unit]: Signature valid, signature invalid ditolak, variant_unique_id tervalidasi.");
    console.log("INFO [HTTP]: Set SCALEV_WEBHOOK_SECRET untuk menjalankan uji HTTP langsung ke " + baseUrl);
    return;
  }

  // Test 1: Invalid signature -> 401
  const r1 = await fetch(`${baseUrl}/api/webhooks/scalev`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Scalev-Hmac-Sha256": "salah" },
    body: rawBody,
  });
  assert.strictEqual(r1.status, 401, "Invalid signature HTTP must return 401");

  // Test 2: Valid paid webhook -> 200 fulfilled
  const liveSig = sign(rawBody.toString("utf8"), secret);
  const r2 = await fetch(`${baseUrl}/api/webhooks/scalev`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Scalev-Hmac-Sha256": liveSig },
    body: rawBody,
  });
  const d2 = await r2.json();
  assert.strictEqual(r2.status, 200, "Valid paid webhook must return 200");
  assert.strictEqual(d2.ok, true);

  // Test 3: Duplicate delivery -> 200 deduplicated (no duplicate license!)
  const r3 = await fetch(`${baseUrl}/api/webhooks/scalev`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Scalev-Hmac-Sha256": liveSig },
    body: rawBody,
  });
  const d3 = await r3.json();
  assert.strictEqual(r3.status, 200, "Duplicate webhook must still return 200");
  assert.strictEqual(d3.deduplicated || d3.alreadyFulfilled, true, "Duplicate delivery must not double-fulfill");

  console.log("PASS [HTTP]: 401 tanda tangan salah, 200 lunas buka akses, 200 dobel tidak menerbitkan lisensi ganda.");
}

runHttpTests().catch((err) => {
  console.error("TEST FAILED:", err.message);
  process.exit(1);
});
