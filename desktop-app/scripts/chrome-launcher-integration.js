/**
 * Uji integrasi launcher dengan Chrome sungguhan di Windows (jendela akan muncul sebentar).
 * Data sementara, SOCKS5 tiruan lokal, tanpa akun atau VPS produksi.
 * Jalankan: node scripts/chrome-launcher-integration.js
 */
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawn, execFileSync } = require("child_process");

const isChild = process.argv[2] === "--parent-crash";
const root = isChild ? process.argv[3] : fs.mkdtempSync(path.join(os.tmpdir(), "arva-it-"));
process.env.ARVA_NEXMUS_APP_DIR = root;

const cdpLib = require("../electron/chrome-cdp");
const proxy = require("../electron/proxy-core");
const launcher = require("../electron/chrome-launcher");
const { startFakeSocks } = require("./fake-socks");

proxy.getPublicIpDirect = async () => "198.51.100.1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(250);
  }
  return false;
}

const acc = (id) => ({ id, label: "Label Sama", partition: `persist:muse-${id}` });
const snap = (id) => launcher.getSnapshot().find((s) => s.accountId === id);
let socks;
const rules = () => `socks5://127.0.0.1:${socks.port}`;
const prep = () => Promise.resolve({ ok: true, proxyRules: rules() });

/** PID proses utama Chrome yang BUKAN milik folder uji (Chrome pribadi). */
function personalChromePids() {
  const out = execFileSync("powershell", [
    "-NoProfile", "-Command",
    "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'arva-' } | ForEach-Object { $_.ProcessId }",
  ], { encoding: "utf8" });
  return out.split(/\s+/).filter(Boolean);
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log("LULUS ", name);
  } catch (e) {
    results.push(false);
    console.log("GAGAL ", name, "->", e.message);
  }
}

async function parentCrashChild() {
  socks = await startFakeSocks();
  const r = await launcher.open(acc("acc_parent"), prep);
  console.log(r.ok ? "READY" : "FAIL " + r.message);
  setInterval(() => {}, 1000);
}

async function main() {
  socks = await startFakeSocks();
  const alerts = [];
  launcher.onAlert((a) => alerts.push(a));
  const personalBefore = personalChromePids();
  const A = "acc_aaaa";
  const B = "acc_bbbb";

  await test("dua ID berlabel sama memakai dua profil dan proses", async () => {
    const [a, b] = await Promise.all([launcher.open(acc(A), prep), launcher.open(acc(B), prep)]);
    assert(a.ok && b.ok, a.message + " / " + b.message);
    assert.notStrictEqual(snap(A).pid, snap(B).pid);
    assert.notStrictEqual(launcher.profileDir(A), launcher.profileDir(B));
    assert(launcher.profileDir(A).startsWith(root), "profil di luar folder aplikasi");
    assert(launcher.isProfileHeld(A) && launcher.isProfileHeld(B), "lockfile tidak terdeteksi");
  });

  await test("snapshot tanpa URL/judul; status login belum diverifikasi", async () => {
    const s = snap(A);
    assert.strictEqual(s.auth, "unverified");
    assert.strictEqual(s.connection, "verified");
    assert(s.tabCount >= 1, "tabCount " + s.tabCount);
    assert(!/muse\.ai|https:|title/i.test(JSON.stringify(s)), JSON.stringify(s));
  });

  await test("klik ulang memfokuskan, tidak membuat proses baru", async () => {
    const pid = snap(A).pid;
    const r = await launcher.open(acc(A), () => assert.fail("prepare tidak boleh dipanggil"));
    assert(r.ok && r.reused, r.message);
    assert.strictEqual(snap(A).pid, pid);
  });

  await test("tab baru menambah jumlah tab; URL non-https ditolak", async () => {
    const before = snap(A).tabCount;
    assert((await launcher.newTab(A, "https://example.invalid/")).ok);
    assert(await until(() => snap(A).tabCount === before + 1), "jumlah tab tidak bertambah");
    assert.strictEqual((await launcher.newTab(A, "file:///C:/")).ok, false);
  });

  await test("tutup normal melepas kunci; akun lain tetap berjalan", async () => {
    assert((await launcher.close(A)).ok);
    assert(await until(() => !launcher.isActive(A)), "kunci belum lepas");
    assert(snap(B), "Chrome B ikut tertutup");
  });

  await test("klik ganda serentak hanya meluncurkan sekali", async () => {
    let prepared = 0;
    const p = () => { prepared++; return prep(); };
    const first = launcher.open(acc(A), p);
    const second = launcher.open(acc(A), p);
    assert(launcher.isActive(A), "akun harus terkunci sejak awal peluncuran");
    assert.strictEqual(first, second);
    assert((await first).ok);
    assert.strictEqual(prepared, 1);
  });

  await test("Chrome crash (dipaksa mati) melepas kunci", async () => {
    execFileSync("taskkill", ["/PID", String(snap(A).pid), "/T", "/F"], { stdio: "ignore" });
    assert(await until(() => !launcher.isActive(A)), "kunci belum lepas");
    assert(!snap(A));
  });

  await test("Chrome tertinggal (restart aplikasi) tetap mengunci akun", async () => {
    const chrome = cdpLib.findChrome();
    const orphan = spawn(chrome, [`--user-data-dir=${launcher.profileDir(A)}`, "--headless=new", "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
    try {
      assert(await until(() => launcher.isProfileHeld(A)), "orphan tidak terdeteksi");
      assert(launcher.isActive(A));
      assert(snap(A) && snap(A).orphan, "snapshot orphan");
      assert.strictEqual((await launcher.open(acc(A), prep)).code, "PROFILE_IN_USE");
      assert.strictEqual((await launcher.deleteProfile(A)).ok, false);
      const k = await launcher.forceKillOrphan(A);
      assert(k.ok, k.message);
      assert(!launcher.isActive(A));
      assert(snap(B) && launcher.isProfileHeld(B), "paksa tutup mengenai akun lain");
    } finally {
      orphan.kill();
    }
    assert((await launcher.open(acc(A), prep)).ok, "buka ulang setelah dibersihkan");
    await launcher.close(A);
  });

  await test("Chrome tidak tersedia: gagal jelas, kunci lepas", async () => {
    const real = cdpLib.findChrome;
    try {
      cdpLib.findChrome = () => "";
      const r = await launcher.open(acc(A), prep);
      assert(!r.ok && /tidak ditemukan/.test(r.message), r.message);
      const bogus = path.join(root, "bukan-chrome.exe");
      fs.writeFileSync(bogus, "x");
      cdpLib.findChrome = () => bogus;
      const r2 = await launcher.open(acc(A), prep);
      assert(!r2.ok && /Gagal/.test(r2.message), r2.message);
    } finally {
      cdpLib.findChrome = real;
    }
    assert(await until(() => !launcher.isActive(A)));
  });

  await test("ID akun berbahaya ditolak", async () => {
    assert.strictEqual((await launcher.open(acc("..\\..\\x"), prep)).ok, false);
    assert.strictEqual((await launcher.deleteProfile("..")).ok, false);
  });

  await test("closeAll saat persiapan membatalkan peluncuran", async () => {
    const job = launcher.open(acc(A), async () => { await sleep(300); return prep(); });
    await launcher.closeAll({ reason: "user" });
    const r = await job;
    assert(!r.ok && /dibatalkan/.test(r.message), r.message);
    assert(await until(() => !launcher.isActive(A) && !launcher.isActive(B)));
  });

  await test("VPS terputus: Chrome ditutup dengan pemberitahuan; tidak bisa dibuka lagi", async () => {
    assert((await launcher.open(acc(A), prep)).ok);
    const oldPort = socks.port;
    await socks.close();
    alerts.length = 0;
    await launcher.healthCheck(A);
    assert(await until(() => !launcher.isActive(A)), "Chrome tidak ditutup");
    assert(alerts.some((a) => /terputus/.test(a.message)), "tanpa pemberitahuan");
    const r = await launcher.open(acc(A), () => Promise.resolve({ ok: true, proxyRules: `socks5://127.0.0.1:${oldPort}` }));
    assert(!r.ok && /tidak merespons/.test(r.message), r.message);
    socks = await startFakeSocks();
  });

  await test("aplikasi crash: Chrome ikut keluar atau tetap terkunci sebagai tertinggal", async () => {
    const child = spawn(process.execPath, [__filename, "--parent-crash", root], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    assert(await until(() => /READY|FAIL/.test(out), 40000), "anak tidak siap");
    assert(/READY/.test(out), out);
    assert(launcher.isActive("acc_parent"), "kunci tidak terlihat dari proses lain");
    child.kill();
    const exited = await until(() => !launcher.isProfileHeld("acc_parent"), 10000);
    console.log("       setelah induk mati, Chrome", exited ? "KELUAR sendiri" : "TETAP berjalan (terdeteksi tertinggal)");
    if (!exited) assert((await launcher.forceKillOrphan("acc_parent")).ok);
  });

  await test("Chrome pribadi tidak tersentuh", async () => {
    if (!personalBefore.length) console.log("       (tidak ada Chrome pribadi yang berjalan; tidak bermakna)");
    const now = new Set(personalChromePids());
    const lost = personalBefore.filter((pid) => !now.has(pid));
    assert.strictEqual(lost.length, 0, "PID hilang: " + lost);
    console.log("       proses utama Chrome pribadi tetap hidup:", personalBefore.length);
  });

  await launcher.closeAll();
  await socks.close();
  await sleep(1500);
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch {}
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
}

(isChild ? parentCrashChild() : main()).catch((e) => {
  console.error(e);
  process.exit(1);
});
