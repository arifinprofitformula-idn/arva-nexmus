<#
.SYNOPSIS
  Arva Nexmus Android Edition — One-Click APK Builder & SHA-256 Checksum Generator
  Menyalin ikon resmi dari assets-kit, membuat release keystore (jika belum ada),
  lalu membangun file Arva-Nexmus-Android-1.0.0.apk yang ditandatangani & ter-obfuscate (R8).
#>

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$androidDir = $PSScriptRoot

Write-Host "`n=== Arva Nexmus Android APK Builder ===" -ForegroundColor Cyan

# 1. Pasang aset ikon resmi Arva Nexmus
$resDir = Join-Path $androidDir "app\src\main\res"
New-Item -ItemType Directory -Force "$resDir\drawable", "$resDir\mipmap-xxxhdpi" | Out-Null

$monogramSrc = Join-Path $root "assets-kit\brand\arva-nexmus-512.png"
if (-not (Test-Path $monogramSrc)) {
  $monogramSrc = Join-Path $root "desktop-app\renderer\assets\arva-nexmus-512.png"
}
if (Test-Path $monogramSrc) {
  Copy-Item $monogramSrc "$resDir\drawable\ic_arva_monogram.png" -Force
  Copy-Item $monogramSrc "$resDir\mipmap-xxxhdpi\ic_launcher.png" -Force
  Write-Host "[1/4] Ikon resmi Arva Nexmus dipasang." -ForegroundColor Green
} else {
  Write-Warning "arva-nexmus-512.png tidak ditemukan di assets-kit maupun desktop-app."
}

# 2. Pastikan Java 17 & Gradle tersedia
if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
  Write-Error "JDK 17 belum terpasang. Pasang JDK 17 (atau Android Studio) lalu jalankan ulang script ini."
}

# 3. Buat release keystore resmi Arva Kreasi Digital jika belum ada
$keystorePath = Join-Path $androidDir "arva-release.jks"
$keystoreProps = Join-Path $androidDir "keystore.properties"
if (-not (Test-Path $keystorePath)) {
  Write-Host "[2/4] Membuat Release Keystore resmi (simpan arva-release.jks baik-baik!)..." -ForegroundColor Yellow
  $pass = "ArvaNexmus2026!"
  & keytool -genkeypair -v `
    -keystore $keystorePath `
    -alias "arva-nexmus" `
    -keyalg RSA -keysize 2048 -validity 10000 `
    -storepass $pass -keypass $pass `
    -dname "CN=Arva Nexmus, OU=Engineering, O=Arva Kreasi Digital, L=Jakarta, ST=DKI, C=ID"
  @"
storeFile=arva-release.jks
storePassword=$pass
keyAlias=arva-nexmus
keyPassword=$pass
"@ | Set-Content -Path $keystoreProps -Encoding UTF8
} else {
  Write-Host "[2/4] Menggunakan Release Keystore yang sudah ada." -ForegroundColor Green
}

# 4. Build Release APK (R8 obfuscated + signed)
Write-Host "[3/4] Membangun Release APK (R8 obfuscated + signed)..." -ForegroundColor Cyan
Push-Location $androidDir
try {
  if (Test-Path ".\gradlew.bat") {
    & .\gradlew.bat assembleRelease
  } elseif (Get-Command gradle -ErrorAction SilentlyContinue) {
    & gradle assembleRelease
  } else {
    Write-Error "Gradle belum ditemukan. Buka folder android-app di Android Studio atau pasang Gradle (`winget install Gradle.Gradle`), lalu jalankan ulang script ini."
  }
} finally {
  Pop-Location
}

$apkSrc = Join-Path $androidDir "app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $apkSrc)) {
  Write-Error "APK release tidak ditemukan di $apkSrc."
}

$outDir = Join-Path $androidDir "release"
New-Item -ItemType Directory -Force $outDir | Out-Null
$apkDest = Join-Path $outDir "Arva-Nexmus-Android-1.1.0.apk"
Copy-Item $apkSrc $apkDest -Force

$webDlDir = Join-Path $root "web-app\public\downloads"
New-Item -ItemType Directory -Force $webDlDir | Out-Null
Copy-Item $apkSrc (Join-Path $webDlDir "Arva-Nexmus-Android-1.1.0.apk") -Force

$hash = (Get-FileHash $apkDest -Algorithm SHA256).Hash.ToLower()
Write-Host "`n[4/4] BUILD APK SUKSES!" -ForegroundColor Green
Write-Host "  File APK : $apkDest"
Write-Host "  SHA-256  : $hash"
Write-Host "  Langkah verifikasi publik: upload file APK ke https://www.virustotal.com lalu bagikan link + SHA-256 ke customer.`n"
