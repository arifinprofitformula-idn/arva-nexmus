const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const cdpLib = require("../electron/chrome-cdp");

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERT GAGAL: " + msg);
}

function spawnChrome(chrome, dir) {
  return spawn(
    chrome,
    [
      `--user-data-dir=${dir}`,
      "--headless=new",
      "--remote-debugging-pipe",
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
  );
}

function waitExit(child, ms) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve(true);
    const t = setTimeout(() => resolve(false), ms);
    child.once("exit", () => { clearTimeout(t); resolve(true); });
  });
}

(async () => {
  const chrome = cdpLib.findChrome();
  console.log("Chrome:", chrome || "(tidak ditemukan)");
  assert(chrome, "chrome.exe tidak ditemukan");

  // isLeakResponse
  assert(cdpLib.isLeakResponse({ remoteIPAddress: "127.0.0.1", url: "https://x" }) === false, "leak loopback");
  assert(cdpLib.isLeakResponse({ remoteIPAddress: "1.2.3.4", url: "https://x" }) === true, "leak publik");
  assert(cdpLib.isLeakResponse({ remoteIPAddress: "1.2.3.4", url: "https://x", fromDiskCache: true }) === false, "leak cache");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arva-cdp-"));
  const child = spawnChrome(chrome, dir);
  const cdp = new cdpLib.CdpPipe(child.stdio[3], child.stdio[4]);
  try {
    const v = await cdp.send("Browser.getVersion");
    console.log("Versi:", v.product);

    const fake = [
      { name: "a", value: "1", domain: "muse.ai", path: "/", secure: true, httpOnly: true, hostOnly: true, session: false, expirationDate: Date.now() / 1000 + 86400, sameSite: "lax" },
      { name: "b", value: "2", domain: ".meta.com", path: "/", secure: true, httpOnly: false, hostOnly: false, session: false, expirationDate: Date.now() / 1000 + 86400, sameSite: "no_restriction" },
      { name: "c", value: "3", domain: "muse.ai", path: "/", secure: false, httpOnly: false, hostOnly: true, session: true, sameSite: "unspecified" },
    ];
    const mapped = fake.map(cdpLib.electronCookieToCdp).filter(Boolean);
    assert(mapped.length === 3, "mapping 3 cookie");
    await cdp.send("Storage.setCookies", { cookies: mapped });
    const got = (await cdp.send("Storage.getCookies", {})).cookies;
    const byName = Object.fromEntries(got.map((c) => [c.name, c]));
    assert(byName.a && byName.b && byName.c, "ketiga cookie ada");
    assert(byName.a.httpOnly === true && byName.a.secure === true, "flag cookie a");
    assert(byName.a.domain === "muse.ai", "cookie a host-only (domain tanpa titik): " + byName.a.domain);
    assert(byName.b.domain === ".meta.com" && byName.b.secure === true, "cookie b domain");
    assert(byName.c.session === true, "cookie c sesi");
    const back = got.map(cdpLib.cdpCookieToElectron);
    const bb = Object.fromEntries(back.map((c) => [c.name, c]));
    assert(bb.b.domain === ".meta.com", "balik b punya domain");
    assert(bb.a.domain === undefined && bb.c.domain === undefined, "balik a/c tanpa domain");

    let created = false;
    cdp.on("Target.targetCreated", () => { created = true; });
    await cdp.send("Target.setDiscoverTargets", { discover: true });
    await cdp.send("Target.createTarget", { url: "about:blank" });
    await new Promise((r) => setTimeout(r, 500));
    assert(created, "event targetCreated");

    await cdp.send("Browser.close").catch(() => {});
    assert(await waitExit(child, 10000), "Chrome keluar setelah Browser.close");
  } finally {
    try { child.kill(); } catch {}
  }

  // Eksperimen: pipe EOF
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "arva-cdp-"));
  const c2 = spawnChrome(chrome, dir2);
  await new Promise((r) => setTimeout(r, 2500));
  try { c2.stdio[3].destroy(); c2.stdio[4].destroy(); } catch {}
  const exited = await waitExit(c2, 10000);
  console.log("Pipe-EOF: Chrome " + (exited ? "KELUAR otomatis" : "TETAP berjalan (perlu kill manual)"));
  try { c2.kill(); } catch {}

  console.log("SMOKE OK");
  process.exit(0);
})().catch((e) => {
  console.error("SMOKE GAGAL:", e.message);
  process.exit(1);
});
