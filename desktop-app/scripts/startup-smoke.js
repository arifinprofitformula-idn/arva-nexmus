/**
 * Uji startup Electron + Kelola Akun + Buka di Chrome dari UI.
 * Lisensi dan VPS ditiru, data di folder sementara, tanpa akun produksi.
 * Jalankan: node scripts/startup-smoke.js
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

if (!process.versions.electron) {
  const { spawn } = require("child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arva-smoke-"));
  const env = { ...process.env, ARVA_NEXMUS_APP_DIR: dir };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PORTABLE_EXECUTABLE_DIR;
  const child = spawn(require("electron"), [__filename], { env, stdio: "inherit" });
  const timer = setTimeout(() => {
    console.error("SMOKE GAGAL: timeout 90 detik");
    child.kill();
  }, 90000);
  child.on("exit", (code, signal) => {
    clearTimeout(timer);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch {}
    console.log(`kode keluar Electron: ${code}${signal ? " sinyal " + signal : ""}`);
    process.exit(code === 0 ? 0 : 1);
  });
} else {
  run();
}

function run() {
  const assert = require("assert");
  const { app, BrowserWindow } = require("electron");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  process.on("uncaughtException", (e) => errors.push("uncaught: " + e.stack));
  process.on("unhandledRejection", (e) => errors.push("unhandled: " + (e?.stack || e)));
  app.on("web-contents-created", (_e, wc) => {
    wc.on("preload-error", (_ev, p, err) => errors.push("preload: " + err.message));
    wc.on("render-process-gone", (_ev, d) => errors.push("renderer mati: " + d.reason));
    wc.on("console-message", (_ev, level, msg) => {
      if (level >= 3) errors.push("console: " + msg);
    });
  });

  const license = require("../electron/license-client");
  const status = { activated: true, deviceId: "UJI", serverUrl: "uji", lastError: "" };
  license.isActivated = () => true;
  license.getStatus = () => ({ ...status });
  license.verifyOnStartup = async () => ({ ...status });

  require("../electron/main.js");

  const proxy = require("../electron/proxy-core");
  const launcher = require("../electron/chrome-launcher");
  const accounts = require("../electron/accounts-store");
  const { startFakeSocks } = require("./fake-socks");
  accounts.createAccount("Label Sama");
  accounts.createAccount("Label Sama");
  const [a, b] = accounts.listAccounts();

  async function main() {
    await app.whenReady();
    let win;
    for (let i = 0; i < 100 && !(win = BrowserWindow.getAllWindows()[0]); i++) await sleep(100);
    assert(win, "jendela utama tidak muncul");
    if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once("did-finish-load", r));
    await sleep(2500);
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const click = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent || ""`);
    const step = (name) => console.log("LULUS ", name);

    assert(win.isVisible(), "jendela tidak terlihat");
    step("jendela utama tampil");

    assert(await click('[data-nav="accounts"]'), "menu Kelola Akun tidak ada");
    await sleep(800);
    assert.strictEqual(await js(`document.querySelectorAll("[data-ka-chrome-id]").length`), 2);
    assert.strictEqual(await js(`document.querySelectorAll("[data-ka-primary]").length`), 2);
    step("Kelola Akun terbuka, 2 akun berlabel sama dengan aksi lama + tombol Chrome");

    assert(await click(`[data-ka-more-id="${a.id}"]`));
    await sleep(300);
    assert(await js(`!!document.querySelector('[data-pop-act="chrome-panel"]')`), "menu akun");
    assert(await click('[data-pop-act="chrome-panel"]'));
    await sleep(500);
    const panel = await js(`document.querySelector("dialog[open]")?.textContent || ""`);
    assert(/Belum diverifikasi/.test(panel) && /Tidak terbuka/.test(panel), "panel: " + panel.slice(0, 200));
    assert(await click("#kaCloseBtn"));
    step("menu akun dan Panel Chrome");

    const noVps = await js(`window.arvaDesktop.chrome.open(${JSON.stringify(a.id)})`);
    assert(!noVps.ok && /VPS/.test(noVps.message), JSON.stringify(noVps));
    const museNoVps = await js(`window.arvaDesktop.openMuseAccount(${JSON.stringify(a.id)})`);
    assert(!museNoVps.ok && /VPS/.test(museNoVps.message), JSON.stringify(museNoVps));
    assert(!launcher.isActive(a.id), "kunci tertinggal setelah gagal");
    step("tanpa VPS: Chrome dan jendela Muse ditolak, kunci tidak tertinggal");

    // Tiru VPS tersambung
    const socks = await startFakeSocks();
    proxy.isAccountNetworkReady = () => true;
    proxy.getPublicIpDirect = async () => "198.51.100.1";
    proxy.ensureProfileProxyRules = async () => ({ rules: `socks5://127.0.0.1:${socks.port}`, profileId: "" });
    // Renderer menahan klik saat VPS belum aktif; panggil jalur IPC yang sama dengan tombol.
    const opened = await js(`window.arvaDesktop.chrome.open(${JSON.stringify(a.id)})`);
    assert(opened.ok, JSON.stringify(opened));
    await sleep(2000);
    assert(/Terbuka di Chrome/.test(await text(".ka-chrome-pill")), "penanda Chrome");
    assert(/Fokuskan Chrome/.test(await text(`[data-ka-primary="chrome-focus"]`)), "tombol fokus");
    step("Chrome terbuka dari aplikasi; daftar akun menandai statusnya");

    assert(await click(`[data-ka-primary="chrome-focus"]`));
    await sleep(1500);
    assert.strictEqual(launcher.getSnapshot().length, 1, "klik ulang membuat sesi baru");
    step("tombol Fokuskan Chrome tidak membuka proses baru");

    const muse = await js(`window.arvaDesktop.openMuseAccount(${JSON.stringify(a.id)})`);
    assert(!muse.ok && muse.inChrome, JSON.stringify(muse));
    const store = require("../electron/musepool-store");
    const pool = store.getPoolAccounts(accounts.listAccounts().map((x) => ({ ...x, status: "ready" })));
    assert.strictEqual(pool.find((x) => x.id === a.id).poolInChrome, true);
    assert.strictEqual(pool.find((x) => x.id === a.id).poolEligible, false);
    assert.strictEqual(pool.find((x) => x.id === b.id).poolInChrome, false);
    step("akun di Chrome: jendela Electron ditolak dan tidak eligible NexPool");

    const closed = await js(`window.arvaDesktop.chrome.close(${JSON.stringify(a.id)})`);
    assert(closed.ok, JSON.stringify(closed));
    await sleep(1500);
    assert(!launcher.isActive(a.id));
    assert.strictEqual(await js(`document.querySelectorAll(".ka-chrome-pill").length`), 0);
    step("tutup Chrome dari aplikasi; penanda hilang");

    await socks.close();
    assert.deepStrictEqual(errors, []);
    step("tanpa error preload, renderer, atau proses utama");
  }

  main()
    .then(async () => {
      console.log("SMOKE OK");
      await launcher.closeAll();
      app.exit(0);
    })
    .catch(async (e) => {
      console.error("SMOKE GAGAL:", e.message);
      if (errors.length) console.error(errors.join("\n"));
      await launcher.closeAll().catch(() => {});
      app.exit(1);
    });
}
