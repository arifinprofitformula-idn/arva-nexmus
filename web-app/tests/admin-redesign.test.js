/**
 * Isolated Automated Test Suite — Arva Nexmus Admin Redesign
 * Uses a temporary directory via TERNAK_MUSE_APP_DIR so production/local data is NEVER touched.
 * Run: node tests/admin-redesign.test.js
 */
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arva-nexmus-admin-test-"));
process.env.TERNAK_MUSE_APP_DIR = tmpDir;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.RESEND_API_KEY;

const auth = require("../core/auth-store");
const licenseStore = require("../core/license-store");
const orderStore = require("../core/order-store");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error("        ", err.message);
    process.exitCode = 1;
  }
}

console.log(`Running Arva Nexmus Admin Redesign tests in isolated dir: ${tmpDir}`);

const adminActor = { userId: "admin-1", username: "admin", name: "Administrator" };

test("1. Portal config rejects placeholder account number & requires re-auth on destination change", () => {
  const bad = auth.updateAdminPortalConfig(
    {
      paymentInfo: {
        bankName: "BCA",
        accountNumber: "Hubungi admin / lengkapi di Pengaturan Admin",
        accountHolder: "Arva Kreasi Digital",
      },
    },
    { section: "payment", requireReauthForPayment: true, reauthVerified: true, actor: adminActor }
  );
  assert.strictEqual(bad.ok, false);

  const noReauth = auth.updateAdminPortalConfig(
    {
      paymentInfo: {
        bankName: "BCA",
        accountNumber: "1234567890",
        accountHolder: "Arva Kreasi Digital",
      },
    },
    { section: "payment", requireReauthForPayment: true, reauthVerified: false, actor: adminActor }
  );
  assert.strictEqual(noReauth.ok, false);
  assert.strictEqual(noReauth.code, "REAUTH_REQUIRED");

  const ok = auth.updateAdminPortalConfig(
    {
      paymentInfo: {
        bankName: "BCA",
        accountNumber: "1234567890",
        accountHolder: "Arva Kreasi Digital",
        whatsappNumber: "628123456789",
      },
    },
    { section: "payment", requireReauthForPayment: true, reauthVerified: true, actor: adminActor }
  );
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.config.paymentInfo.isComplete, true);
});

test("2. Portal config preserves existing Resend API key when blank and never leaks it", () => {
  const r1 = auth.updateAdminPortalConfig(
    { emailConfig: { resendApiKey: "re_secret_test_key_123", fromEmail: "Arva <noreply@example.test>" } },
    { section: "email", actor: adminActor }
  );
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.config.emailConfig.hasResendApiKey, true);
  assert.strictEqual("resendApiKey" in r1.config.emailConfig, false);

  // Save again with blank resendApiKey -> existing secret must remain intact
  const r2 = auth.updateAdminPortalConfig(
    { emailConfig: { resendApiKey: "", fromEmail: "Arva Support <support@example.test>" } },
    { section: "email", actor: adminActor }
  );
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.config.emailConfig.hasResendApiKey, true);
  assert.strictEqual("resendApiKey" in r2.config.emailConfig, false);
});

test("3. Portal config optimistic concurrency rejects stale configVersion (409)", () => {
  const cur = auth.getAdminPortalConfig();
  const stale = auth.updateAdminPortalConfig(
    { googleClientId: "test-client.apps.googleusercontent.com" },
    { section: "google", expectedVersion: cur.configVersion - 1, actor: adminActor }
  );
  assert.strictEqual(stale.ok, false);
  assert.strictEqual(stale.code, "CONFLICT");
});

test("4. Existing order snapshots paymentDestination and is NOT mutated when portal bank changes", () => {
  const created = orderStore.createOrder({
    userId: "user-1",
    userName: "Rani Putri",
    userEmail: "rani.putri@example.test",
    userPhone: "081234567890",
    quantity: 3,
    includeAndroid: true,
    paymentDestination: auth.getPaymentInfo(),
  });
  assert.strictEqual(created.ok, true);
  assert.strictEqual(created.order.paymentDestination.accountNumber, "1234567890");

  // Admin changes bank account later
  const updated = auth.updateAdminPortalConfig(
    {
      paymentInfo: {
        bankName: "Mandiri",
        accountNumber: "9876543210",
        accountHolder: "Arva Kreasi Digital",
      },
    },
    { section: "payment", requireReauthForPayment: true, reauthVerified: true, actor: adminActor }
  );
  assert.strictEqual(updated.ok, true);

  // Old order MUST retain its original destination snapshot
  const detail = orderStore.getAdminOrderDetail(created.order.id);
  assert.strictEqual(detail.payment.destination.accountNumber, "1234567890");
});

test("5. Unpaid order cannot be verified without manualReconcile + bankReference; badge excludes unpaid", () => {
  const listBefore = orderStore.listAdminOrders();
  assert.strictEqual(listBefore.summary.wait, 1);
  assert.strictEqual(listBefore.summary.pendingReviewBadge, 0);

  const ord = listBefore.orders[0];
  // List masks PII & never exposes full keys
  assert.ok(ord.customerEmailMasked.includes("•••"));
  assert.ok(ord.customerPhoneMasked.includes("•••"));

  const blocked = orderStore.verifyAndIssueOrder(ord.id, { actor: adminActor });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.code, "PROOF_OR_REF_REQUIRED");
});

test("6. Amount mismatch blocks verification; partial multi-unit issuance recovers cleanly without duplicates", () => {
  const ord = orderStore.listAllOrders()[0];
  orderStore.submitPaymentProof(ord.orderCode, "user-1", {
    bankName: "BCA",
    senderName: "Rani Putri",
    paymentNote: "Sudah transfer",
    proofFile: "proof-demo.png",
  });

  const listSubmitted = orderStore.listAdminOrders();
  assert.strictEqual(listSubmitted.summary.pendingReviewBadge, 1);

  // Wrong amount must be blocked
  const mismatch = orderStore.verifyAndIssueOrder(ord.id, {
    actor: adminActor,
    receivedAmount: ord.payableAmount - 100,
  });
  assert.strictEqual(mismatch.ok, false);
  assert.strictEqual(mismatch.code, "AMOUNT_MISMATCH");

  // Simulate partial failure after 2 of 3 units
  const partial = orderStore.verifyAndIssueOrder(ord.id, {
    actor: adminActor,
    receivedAmount: ord.payableAmount,
    bankReference: "TRF-BCA-001",
    simulateFailAfter: 2,
  });
  assert.strictEqual(partial.ok, true);
  assert.strictEqual(partial.issuanceStatus, "partial");
  assert.strictEqual(partial.issuedCount, 2);

  // Rejecting a payment-verified order MUST be forbidden!
  const rejPaid = orderStore.rejectOrder(ord.id, { actor: adminActor, reason: "Coba tolak" });
  assert.strictEqual(rejPaid.ok, false);
  assert.strictEqual(rejPaid.code, "CANNOT_REJECT_VERIFIED");

  // Retry issuance must issue ONLY the 1 remaining unit (total = 3, zero duplicates)
  const retry = orderStore.retryLicenseIssuance(ord.id, { actor: adminActor });
  assert.strictEqual(retry.ok, true);
  assert.strictEqual(retry.newlyIssued, 1);
  assert.strictEqual(retry.issuedCount, 3);
  assert.strictEqual(retry.issuanceStatus, "issued");

  // Repeating retry or verify must be idempotent (still exactly 3 licenses in store!)
  const repeat = orderStore.verifyAndIssueOrder(ord.id, { actor: adminActor, receivedAmount: ord.payableAmount });
  assert.strictEqual(repeat.ok, true);
  assert.strictEqual(repeat.alreadyIssued, true);
  assert.strictEqual(licenseStore.listLicensesByOrder(ord.id).length, 3);
});

test("7. Reject requires reason (>= 4 chars) and works cleanly on unpaid/submitted orders", () => {
  const c2 = orderStore.createOrder({
    userId: "user-2",
    userName: "Bima Aditya",
    userEmail: "bima@example.test",
    quantity: 1,
    includeAndroid: false,
  });
  const noReason = orderStore.rejectOrder(c2.order.id, { actor: adminActor, reason: "no" });
  assert.strictEqual(noReason.ok, false);

  const okRej = orderStore.rejectOrder(c2.order.id, {
    actor: adminActor,
    reason: "Dana tidak masuk dalam 24 jam.",
  });
  assert.strictEqual(okRej.ok, true);
  assert.strictEqual(okRej.order.paymentStatus, "rejected");
});

test("8. Windows-only license upgrade to Android (+Rp 50k) is anti-duplicate, idempotent, preserves Windows slot, and unlocks Android activation", () => {
  const winLic = licenseStore.createLicense({
    ownerName: "Andi Wijaya",
    userId: "user-win-1",
    maxDevices: 1,
    includeAndroid: false,
    planName: "Arva Nexmus Lifetime (Desktop Windows)",
  });

  // Bind 1 Windows device
  const actWin = licenseStore.activateDevice({
    licenseKey: winLic.key,
    deviceId: "WIN-HWID-001",
    deviceName: "Laptop Kerja",
    platform: "win32",
  });
  assert.strictEqual(actWin.ok, true);

  // Android activation MUST fail before upgrade
  const actAndBefore = licenseStore.activateDevice({
    licenseKey: winLic.key,
    deviceId: "AND-HWID-001",
    deviceName: "Pixel 9",
    platform: "android",
  });
  assert.strictEqual(actAndBefore.ok, false);
  assert.strictEqual(actAndBefore.status, 403);

  // Create Android upgrade order (+Rp 50.000)
  const up1 = orderStore.createAndroidUpgradeOrder({
    userId: "user-win-1",
    userName: "Andi Wijaya",
    userEmail: "andi@example.test",
    licenseId: winLic.id,
    paymentDestination: auth.getPaymentInfo(),
  });
  assert.strictEqual(up1.ok, true);
  assert.strictEqual(up1.existing, false);
  assert.strictEqual(up1.order.orderType, "android_upgrade");
  assert.strictEqual(up1.order.totalAmount, 50000);
  assert.strictEqual(up1.order.targetLicenseId, winLic.id);

  // Anti-duplicate: calling again returns the existing open order
  const up2 = orderStore.createAndroidUpgradeOrder({
    userId: "user-win-1",
    userName: "Andi Wijaya",
    userEmail: "andi@example.test",
    licenseId: winLic.id,
  });
  assert.strictEqual(up2.ok, true);
  assert.strictEqual(up2.existing, true);
  assert.strictEqual(up2.order.id, up1.order.id);

  const countBefore = licenseStore.listLicensesByUser("user-win-1").length;

  // Customer submits proof, admin verifies payment
  orderStore.submitPaymentProof(up1.order.orderCode, "user-win-1", {
    bankName: "BCA",
    senderName: "Andi Wijaya",
    proofFile: "proof-upg.png",
  });
  const ver = orderStore.verifyAndIssueOrder(up1.order.id, {
    actor: adminActor,
    receivedAmount: up1.order.payableAmount,
    bankReference: "TRF-UPG-50K",
  });
  assert.strictEqual(ver.ok, true);
  assert.strictEqual(ver.issuanceStatus, "issued");

  // Repeat verify must be idempotent
  const verRepeat = orderStore.verifyAndIssueOrder(up1.order.id, {
    actor: adminActor,
    receivedAmount: up1.order.payableAmount,
  });
  assert.strictEqual(verRepeat.ok, true);
  assert.strictEqual(verRepeat.alreadyIssued, true);

  // Same license upgraded in place: no extra license created, Windows device preserved, maxDevices = 2
  const countAfter = licenseStore.listLicensesByUser("user-win-1").length;
  assert.strictEqual(countAfter, countBefore);
  const upgraded = licenseStore.findLicenseById(winLic.id);
  assert.strictEqual(upgraded.includeAndroid, true);
  assert.strictEqual(upgraded.maxDevices, 2);
  assert.strictEqual(upgraded.devices.length, 1);
  assert.strictEqual(upgraded.devices[0].deviceId, "WIN-HWID-001");

  // Android activation with the SAME license key now succeeds!
  const actAndAfter = licenseStore.activateDevice({
    licenseKey: winLic.key,
    deviceId: "AND-HWID-001",
    deviceName: "Pixel 9",
    platform: "android",
  });
  assert.strictEqual(actAndAfter.ok, true);
  assert.strictEqual(actAndAfter.license.usedDevices, 2);
  assert.strictEqual(actAndAfter.license.maxDevices, 2);
});

test("9. Free plan: one per member and device, signed limit, old apps rejected, upgraded in place on purchase", () => {
  const claim = licenseStore.claimFreeLicense({ userId: "user-free-1", ownerName: "Rina" });
  assert.strictEqual(claim.ok, true);
  const again = licenseStore.claimFreeLicense({ userId: "user-free-1", ownerName: "Rina" });
  assert.strictEqual(again.license.key, claim.license.key);
  assert.strictEqual(licenseStore.claimFreeLicense({ userId: "user-win-1" }).status, 409);
  assert.strictEqual(licenseStore.isActivePaidLicense(claim.license), false);

  const dev = { licenseKey: claim.license.key, deviceId: "WIN-FREE-1", platform: "win32" };
  assert.strictEqual(licenseStore.activateDevice(dev).status, 426);
  const act = licenseStore.activateDevice({ ...dev, accountLimitSupported: true });
  assert.strictEqual(act.ok, true);
  assert.strictEqual(act.license.maxAccounts, 1);
  const daysLeft = (new Date(act.license.expiresAt) - Date.now()) / 86400000;
  assert.ok(daysLeft > 13.9 && daysLeft <= 14);

  // Moving devices must not restart the trial, and an expired trial is refused but still upgradable
  licenseStore.unbindDevice(claim.license.id, "WIN-FREE-1");
  const moved = licenseStore.activateDevice({ ...dev, accountLimitSupported: true });
  assert.strictEqual(moved.license.expiresAt, act.license.expiresAt);
  const file = path.join(tmpDir, "licenses.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.licenses.find((l) => l.id === claim.license.id).expiresAt = new Date(Date.now() - 1000).toISOString();
  fs.writeFileSync(file, JSON.stringify(raw));
  assert.match(licenseStore.verifyDevice({ ...dev, accountLimitSupported: true }).message, /14 hari/);
  assert.strictEqual(licenseStore.claimFreeLicense({ userId: "user-free-1" }).status, 409);
  assert.strictEqual(licenseStore.verifyDevice(dev).ok, false);

  // Same PC, another member account
  const other = licenseStore.claimFreeLicense({ userId: "user-free-2" }).license;
  const reuse = licenseStore.activateDevice({ ...dev, licenseKey: other.key, accountLimitSupported: true });
  assert.strictEqual(reuse.ok, false);

  const paid = licenseStore.createLicense({
    userId: "user-free-1", orderId: "ord-free-up", unitIndex: 1, maxDevices: 2, includeAndroid: true,
  });
  assert.strictEqual(paid.key, claim.license.key);
  assert.strictEqual(licenseStore.isActivePaidLicense(paid), true);
  assert.strictEqual(licenseStore.listLicensesByUser("user-free-1").length, 1);
  const verified = licenseStore.verifyDevice(dev); // old apps work again once paid
  assert.strictEqual(verified.ok, true);
  assert.strictEqual(verified.license.maxAccounts, undefined);
  assert.strictEqual(verified.license.expiresAt, null);
  // Webhook retry must stay idempotent
  const retry = licenseStore.createLicense({ userId: "user-free-1", orderId: "ord-free-up", unitIndex: 1 });
  assert.strictEqual(retry.id, paid.id);
});

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(`\nDone: ${passed} tests passed.`);
