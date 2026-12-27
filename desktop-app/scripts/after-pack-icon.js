/**
 * Electron-Builder afterPack hook:
 * Embeds `build/arva-nexmus.ico` and Windows version metadata directly into
 * `win-unpacked/Arva Nexmus.exe` using pure-JS `resedit` (no winCodeSign download needed).
 */
const fs = require("fs");
const path = require("path");
const ResEdit = require("resedit");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const productName = context.packager.appInfo.productFilename || "Arva Nexmus";
  const exePath = path.join(context.appOutDir, `${productName}.exe`);
  const icoPath = path.join(context.packager.projectDir, "build", "arva-nexmus.ico");

  if (!fs.existsSync(exePath)) {
    console.warn(`[afterPack] Executable tidak ditemukan: ${exePath}`);
    return;
  }
  if (!fs.existsSync(icoPath)) {
    console.warn(`[afterPack] File ikon tidak ditemukan: ${icoPath}`);
    return;
  }

  const exeData = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  // 1. Replace default Electron icon with Arva Nexmus icon
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const targetIconId = existingGroups.length ? existingGroups[0].id : 1;
  const targetLang = existingGroups.length ? existingGroups[0].lang : 1033;

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    targetIconId,
    targetLang,
    iconFile.icons.map((item) => item.data)
  );

  // 2. Update Windows VersionInfo metadata (so Explorer & Task Manager show Arva Nexmus)
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (viList.length > 0) {
    const vi = viList[0];
    const verStr = String(context.packager.appInfo.version || "1.0.0");
    const parts = verStr.split(".").map((n) => parseInt(n, 10) || 0);
    while (parts.length < 4) parts.push(0);

    vi.setFileVersion(parts[0], parts[1], parts[2], parts[3], targetLang);
    vi.setProductVersion(parts[0], parts[1], parts[2], parts[3], targetLang);
    vi.setStringValues(
      { lang: targetLang, codepage: 1200 },
      {
        FileDescription: "Arva Nexmus Desktop",
        ProductName: "Arva Nexmus",
        CompanyName: "Arva Kreasi Digital",
        LegalCopyright: "Copyright © 2026 Arva Kreasi Digital",
        OriginalFilename: `${productName}.exe`,
        InternalName: "Arva Nexmus",
        FileVersion: verStr,
        ProductVersion: verStr,
      }
    );
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  const outBuf = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, outBuf);
  console.log(`  • embedded Arva Nexmus icon & metadata into ${path.basename(exePath)}`);
};
