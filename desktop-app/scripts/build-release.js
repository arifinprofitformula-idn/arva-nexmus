#!/usr/bin/env node
/**
 * Arva Nexmus Desktop — Level 1 Secure Release Pipeline
 *
 * 1. Copies clean source into temporary `.secure-stage/` (never modifies original source)
 * 2. Obfuscates all `electron/*.js` and `renderer/app.js` using `javascript-obfuscator`
 * 3. Packages into ASAR + single Windows portable `.exe` (`Arva-Nexmus-<version>-portable.exe`)
 * 4. Computes SHA-256 checksum of the deliverable `.exe`
 * 5. Automatically updates:
 *    - `CHANGELOG.md` (repo root)
 *    - `web-app/data/releases.json` (in-app update checker & customer changelog API)
 *    - `desktop-app/release/RELEASE-NOTES-v<version>.md` (ready-to-send customer deliverable note)
 *
 * Usage:
 *   npm run build:release
 *   npm run build:release -- --title="Pembaruan Aktivasi & Keamanan" --note="Perbaikan A;Peningkatan B"
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execSync, spawnSync } = require("child_process");

const DESKTOP_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(DESKTOP_DIR, "..");
const STAGE_DIR = path.join(DESKTOP_DIR, ".secure-stage");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release-portable");
const RELEASES_JSON = path.join(REPO_ROOT, "web-app", "releases.json");
const CHANGELOG_MD = path.join(REPO_ROOT, "CHANGELOG.md");

let JavaScriptObfuscator;
try {
  JavaScriptObfuscator = require("javascript-obfuscator");
} catch {
  console.error("[ERROR] javascript-obfuscator belum terpasang. Jalankan `npm install` di folder desktop-app.");
  process.exit(1);
}

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    const m = /^--([^=]+)=(.*)$/.exec(arg);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function obfuscateFile(filePath, target = "node") {
  const code = fs.readFileSync(filePath, "utf8");
  const result = JavaScriptObfuscator.obfuscate(code, {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.5,
    deadCodeInjection: false,
    identifierNamesGenerator: "hexadecimal",
    renameGlobals: false,
    selfDefending: false,
    simplify: true,
    splitStrings: true,
    splitStringsChunkLength: 10,
    stringArray: true,
    stringArrayCallsTransform: true,
    stringArrayEncoding: ["base64"],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayThreshold: 0.75,
    target,
    unicodeEscapeSequence: false,
  });
  fs.writeFileSync(filePath, result.getObfuscatedCode(), "utf8");
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function collectAutoNotes(manualNote) {
  if (manualNote) {
    return manualNote
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  try {
    const raw = execSync('git log -n 6 --pretty=format:"%s"', {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^merge /i.test(l));
    if (lines.length) return lines.slice(0, 5);
  } catch {
    /* ignore if git unavailable */
  }
  return ["Peningkatan stabilitas, keamanan lisensi, dan perbaikan performa."];
}

function updateReleasesAndChangelog({
  version,
  title,
  changes,
  fileName,
  sha256,
  portableFileName,
  portableSha256,
}) {
  const today = new Date().toISOString().slice(0, 10);
  const downloadUrl = `https://nexmus.arvakreasidigital.tech/downloads/${fileName}`;
  const portableDownloadUrl = portableFileName
    ? `https://nexmus.arvakreasidigital.tech/downloads/${portableFileName}`
    : "";

  const entry = {
    version,
    releaseDate: today,
    title,
    mandatory: false,
    downloadUrl,
    fileName,
    sha256,
    ...(portableFileName
      ? {
          portableDownloadUrl,
          portableFileName,
          portableSha256,
        }
      : {}),
    changes,
  };

  // 1. Update web-app/releases.json
  let store = { product: "Arva Nexmus Desktop", latest: version, releases: [] };
  if (fs.existsSync(RELEASES_JSON)) {
    try {
      store = JSON.parse(fs.readFileSync(RELEASES_JSON, "utf8"));
    } catch {
      /* reset */
    }
  }
  store.latest = version;
  store.releases = [entry, ...(store.releases || []).filter((r) => r.version !== version)];
  fs.mkdirSync(path.dirname(RELEASES_JSON), { recursive: true });
  fs.writeFileSync(RELEASES_JSON, JSON.stringify(store, null, 2) + "\n", "utf8");

  // 2. Update root CHANGELOG.md
  const section = [
    `## [${version}] — ${today}`,
    "",
    `### ${title}`,
    ...changes.map((c) => `- ${c}`),
    "",
    `- **Installer (Utama):** \`${fileName}\``,
    `- **SHA-256 Installer:** \`${sha256 || "—"}\``,
    ...(portableFileName
      ? [
          `- **Portable (Opsional):** \`${portableFileName}\``,
          `- **SHA-256 Portable:** \`${portableSha256 || "—"}\``,
        ]
      : []),
    "",
  ].join("\n");

  if (fs.existsSync(CHANGELOG_MD)) {
    const existing = fs.readFileSync(CHANGELOG_MD, "utf8");
    const marker = "---\n\n";
    if (!existing.includes(`## [${version}]`)) {
      const idx = existing.indexOf(marker);
      const updated =
        idx !== -1
          ? existing.slice(0, idx + marker.length) + section + existing.slice(idx + marker.length)
          : `${existing.trimEnd()}\n\n${section}`;
      fs.writeFileSync(CHANGELOG_MD, updated, "utf8");
    }
  } else {
    fs.writeFileSync(
      CHANGELOG_MD,
      `# Changelog — Arva Nexmus Desktop\n\n---\n\n${section}`,
      "utf8"
    );
  }

  // 3. Generate ready-to-send customer release note
  const notePath = path.join(RELEASE_DIR, `RELEASE-NOTES-v${version}.md`);
  const customerNote = [
    `# Arva Nexmus Desktop v${version}`,
    `Tanggal rilis: ${today}`,
    "",
    `## ${title}`,
    ...changes.map((c) => `- ${c}`),
    "",
    "## Cara Pembaruan untuk Pelanggan",
    `1. Tutup aplikasi **Arva Nexmus** yang sedang berjalan.`,
    `2. Unduh **Installer Windows (Rekomendasi)**: \`${fileName}\` lalu klik ganda — aplikasi otomatis terpasang/terbarui lengkap dengan shortcut Desktop & Start Menu.`,
    ...(portableFileName
      ? [
          `3. Atau jika menggunakan **Versi Portable**: unduh \`${portableFileName}\` dan letakkan di folder yang sama dengan \`Arva-Nexmus-data\` Anda.`,
        ]
      : []),
    "",
    `> SHA-256 Installer: \`${sha256 || "—"}\``,
    ...(portableFileName ? [`> SHA-256 Portable: \`${portableSha256 || "—"}\``] : []),
    "",
  ].join("\n");
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.writeFileSync(notePath, customerNote, "utf8");

  return { notePath, entry };
}

function main() {
  const args = parseArgs(process.argv);
  const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, "package.json"), "utf8"));
  const version = args.version || pkg.version;
  const title = args.title || `Pembaruan Arva Nexmus Desktop v${version}`;
  const changes = collectAutoNotes(args.note);

  console.log(`\n=== Arva Nexmus Secure Release Builder (v${version}) ===`);

  // Tutup proses Arva Nexmus lama bila masih berjalan agar tidak mengunci folder output
  if (process.platform === "win32") {
    try {
      execSync('taskkill /F /IM "Arva Nexmus.exe"', { stdio: "ignore" });
    } catch {
      /* tidak ada proses yang sedang berjalan */
    }
  }

  // 1. Prepare clean staging directory
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGE_DIR, { recursive: true });

  copyDirRecursive(path.join(DESKTOP_DIR, "electron"), path.join(STAGE_DIR, "electron"));
  copyDirRecursive(path.join(DESKTOP_DIR, "renderer"), path.join(STAGE_DIR, "renderer"));
  copyDirRecursive(path.join(DESKTOP_DIR, "build"), path.join(STAGE_DIR, "build"));
  const afterPackSrc = path.join(DESKTOP_DIR, "scripts", "after-pack-icon.js");
  if (fs.existsSync(afterPackSrc)) {
    fs.mkdirSync(path.join(STAGE_DIR, "scripts"), { recursive: true });
    fs.copyFileSync(afterPackSrc, path.join(STAGE_DIR, "scripts", "after-pack-icon.js"));
  }

  // 2. Obfuscate all main-process & renderer JS files in staging
  console.log("[1/4] Mengacak (obfuscate) source code ke folder staging...");
  const electronDir = path.join(STAGE_DIR, "electron");
  for (const file of fs.readdirSync(electronDir)) {
    if (file.endsWith(".js")) {
      obfuscateFile(path.join(electronDir, file), "node");
    }
  }
  const rendererJs = path.join(STAGE_DIR, "renderer", "app.js");
  if (fs.existsSync(rendererJs)) {
    obfuscateFile(rendererJs, "browser");
  }

  // 3. Create staged package.json with ASAR enabled & portable target
  const stagePkg = {
    name: pkg.name,
    version,
    author: pkg.author || "Arva Kreasi Digital",
    description: pkg.description,
    main: "electron/main.js",
    type: "commonjs",
    dependencies: pkg.dependencies,
    devDependencies: {
      electron: pkg.devDependencies.electron,
    },
    build: {
      ...pkg.build,
      asar: true,
      npmRebuild: false,
      directories: {
        output: RELEASE_DIR,
        buildResources: "build",
      },
    },
  };
  fs.writeFileSync(path.join(STAGE_DIR, "package.json"), JSON.stringify(stagePkg, null, 2), "utf8");

  // Link node_modules from desktop-app so electron-builder bundles runtime deps fast
  const srcNodeModules = path.join(DESKTOP_DIR, "node_modules");
  const dstNodeModules = path.join(STAGE_DIR, "node_modules");
  if (fs.existsSync(srcNodeModules) && !fs.existsSync(dstNodeModules)) {
    fs.symlinkSync(srcNodeModules, dstNodeModules, "junction");
  }

  // 4. Run electron-builder NSIS (installer) + portable from staging
  console.log("[2/4] Membungkus ASAR + Installer Windows (NSIS) & Portable .exe...");
  const ebCliJs = path.join(DESKTOP_DIR, "node_modules", "electron-builder", "cli.js");
  const buildRes = spawnSync(process.execPath, [ebCliJs, "--win", "nsis", "portable"], {
    cwd: STAGE_DIR,
    stdio: "inherit",
    shell: false,
  });

  // Clean up temporary staging folder
  try {
    if (fs.existsSync(dstNodeModules)) fs.unlinkSync(dstNodeModules);
  } catch {
    /* ignore */
  }
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });

  if (buildRes.status !== 0) {
    console.error("\n[ERROR] Build Installer/Portable gagal. Periksa log electron-builder di atas.");
    process.exit(buildRes.status || 1);
  }

  // 5. Compute SHA-256 for both Installer (primary) & Portable (secondary)
  const installerFileName = `Arva-Nexmus-Setup-${version}.exe`;
  const installerExePath = path.join(RELEASE_DIR, installerFileName);
  const portableFileName = `Arva-Nexmus-${version}-portable.exe`;
  const portableExePath = path.join(RELEASE_DIR, portableFileName);

  const installerSha256 = fs.existsSync(installerExePath) ? sha256File(installerExePath) : "";
  const portableSha256 = fs.existsSync(portableExePath) ? sha256File(portableExePath) : "";

  const primaryFileName = fs.existsSync(installerExePath) ? installerFileName : portableFileName;
  const primarySha256 = fs.existsSync(installerExePath) ? installerSha256 : portableSha256;

  console.log("[3/4] Menghitung SHA-256 & menulis log pembaruan otomatis...");
  const { notePath } = updateReleasesAndChangelog({
    version,
    title,
    changes,
    fileName: primaryFileName,
    sha256: primarySha256,
    portableFileName: fs.existsSync(portableExePath) ? portableFileName : "",
    portableSha256,
  });

  console.log("[4/4] Selesai!\n");
  console.log(`  Installer (Utama) : ${installerExePath}`);
  console.log(`  SHA-256 Installer : ${installerSha256 || "—"}`);
  console.log(`  Portable (Ops.)   : ${portableExePath}`);
  console.log(`  SHA-256 Portable  : ${portableSha256 || "—"}`);
  console.log(`  Release Notes     : ${notePath}`);
  console.log(`  Master Changelog  : ${CHANGELOG_MD}`);
  console.log(`  Update Feed JSON  : ${RELEASES_JSON}\n`);
}

main();
