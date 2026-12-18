# ARVA NEXMUS — Ringkasan Riwayat & Konteks Proyek

Dokumen ini merangkum seluruh histori pengembangan, keputusan arsitektur, dan status terkini dari dua sesi sebelumnya:
- **Arva Nexmus Update** (`f9e71ea2-9319-48ec-abfd-ba0a46613ba8`) — 15–17 Des 2026
- **Arva Nexmus Update 1** (`1f1b7739-21c7-469b-93bd-086e1b89d26e`) — 15–17 Des 2026

> Catatan: Kedua sesi berbagi histori awal yang sama (sebelum folder proyek diubah dari `ternak-muse` ke `ARVA NEXMUS`), lalu melanjutkan alur fitur yang saling melengkapi dan seluruh commit-nya sudah menyatu di branch `main`.

---

## 1. Gambaran Umum & Arsitektur Sistem

**ARVA NEXMUS** adalah ekosistem aplikasi multi-session browser terisolasi untuk mengelola akun Muse lewat proxy VPS (SSH → SOCKS5 lokal) dengan sistem lisensi per perangkat.

Komponen utama dalam repositori ini:
1. **`web-app/`** — Backend Express.js + Portal Web / Member Area / Admin Panel + License Server + Integrasi Pembayaran (Scalev API v3 & Resend email) + PWA.
2. **`desktop-app/`** — Aplikasi Desktop Windows berbasis Electron portable (multi-session terisolasi, proxy SSH SOCKS5 lokal + UDP relay, keamanan lisensi Level 1: Obfuscator + HMAC Server Signature).
3. **`android-app/`** — Aplikasi Native Android (Kotlin) dengan WebView terisolasi per akun, dukungan WebRTC audio 2 arah, Tech Avatar (Siera, Arka, Lyra, Nova + unggah foto 1:1), dan dukungan unggah foto/media (`onShowFileChooser`).
4. **Dokumentasi & Aset** — `BRAND_GUIDELINES.md`, `CHANGELOG.md`, `README.md`, `assets-kit/`, `avatars/`.

---

## 2. Infrastruktur & Deploy

- **GitHub Repository:** `https://github.com/arifinprofitformula-idn/arva-nexmus` (branch `main`)
- **Domain Utama (Portal & API):** `https://nexmus.arvakreasidigital.tech`
- **Subdomain Pembayaran (Scalev CNAME):** `https://bayar.arvakreasidigital.tech`
- **Server Produksi:** VPS Ubuntu (`~/arva-nexmus`), dijalankan dengan **PM2** (`arva-nexmus`) di balik reverse proxy **Caddy** (SSL HTTPS otomatis) + DNS Cloudflare.
- **Konfigurasi Rahasia:** Disimpan di file `.env` pada VPS (Scalev API v3 keys, Webhook secret, Resend API key, HMAC secret, dll. — tidak disimpan di Git).

---

## 3. Kronologi Milestone Pengembangan

### A. Fondasi & Rebranding (Histori Bersama)
- Analisis aplikasi portable awal (`Ternak-Muse-0.1.0-portable.exe` — Electron + `ssh2` + `socks` + multi-session partition).
- Konversi awal ke Full-Stack Web + PWA, lalu redesign menyeluruh ke **Modern Minimalist SaaS Dashboard** (Light/Dark mode, sidebar navigasi, responsive).
- Rebranding penuh ke **ARVA NEXMUS** lengkap dengan logo resmi dan panduan `BRAND_GUIDELINES.md`.
- Penyusunan arsitektur final: VPS digunakan sebagai **Portal Member + License Server + Proxy Host**, sedangkan browser terisolasi berjalan di **Desktop Windows (`desktop-app/`)** dan **Smartphone Android (`android-app/`)** dengan aktivasi lisensi per perangkat.

### B. Aplikasi Desktop Windows & Android Native
- **Desktop Windows (`desktop-app/`):**
  - Build portable `.exe` dengan proteksi Level 1 (Obfuscator + HMAC Server Signature + per-device license activation).
  - Penghapusan batasan maksimal 4 jendela Muse, penggantian seluruh logo lama ke ARVA NEXMUS.
  - Dukungan suara 2 arah (Mic & Speaker / WebRTC) melalui authenticated SOCKS5 TCP+UDP relay tanpa bocor IP.
- **Android Native (`android-app/`):**
  - Build APK native (`v1.0.0` → `v1.0.1` fix status bar Android 15 → `v1.1.0` redesign + Tech Avatar Siera/Arka/Lyra/Nova + tombol Portal di layar aktivasi → `v1.1.1`).
  - Lulus pengecekan VirusTotal.
  - **v1.1.1 (`463bea8`):** Perbaikan unggah foto/selfie/media di `MuseBrowserActivity.kt` dengan menambahkan `WebChromeClient.onShowFileChooser` + `allowContentAccess` & `allowFileAccess` (tanpa perlu izin penyimpanan berbahaya).

### C. Portal Web, Member Area, Admin & Pembayaran (Scalev + Resend)
- **Landing Page & Member Area:**
  - Redesign landing page dengan copywriting value stack, demo & mockup (`arva-nexmus-mobile-mockup.png`, `arva-nexmus-dashboard-mockup.png`, `arva-nexmus-bonus-mockup.png`), serta penghapusan tombol download publik agar unduhan hanya lewat Member Area (`5ae6e21`).
  - Redesign 6 halaman portal internal (`a3c2b6e`), penghapusan scrollbar sidebar, dan perbaikan tombol download di Member Area (`8cf5176`).
  - Role **Administrator** mendapat akses penuh tanpa pembatasan lisensi (`993198c`); pengguna belum bayar/tanpa lisensi dibatasi akses fiturnya.
- **Admin Portal:**
  - Pemisahan navigasi administrasi menjadi **Pesanan Masuk** dan **Pengaturan Portal** (`8cf5176`).
- **Checkout, Scalev API v3 & Email Resend:**
  - Halaman `/checkout` tersendiri + auto-download perjanjian UU ITE PDF + integrasi 1-tombol **Scalev API v3 Direct PayLink QRIS** (`Bayar via QRIS`) + Webhook otomatis + pengiriman email via **Resend**.
  - **Upgrade Windows → Android (+Rp50.000 Lifetime):** Pengguna lisensi Windows dapat menambah akses Android pada kunci lisensi yang sama melalui modal resmi bertema Arva Nexmus dan pembayaran QRIS Scalev (`f5e152e`, `82a9b50`, `8fd5db0`, `1386aef`).
  - **Kode Promo & Kupon Diskon 100%:** Parsing resmi `discount_code` dari Scalev (`NEXMUSGRATIS`, dll.). Untuk diskon 100%, total otomatis Rp0, tombol menjadi `Klaim Lisensi Gratis →`, lisensi langsung aktif, dan pengguna langsung diarahkan ke Member Area (`/app#my-licenses`) (`fcba28f`, `36371ab`).

---

## 4. Status Terkini Workspace (Per 18 Des 2026)

- **Commit terakhir di `main`:** `463bea8` — *Perbaiki upload foto dan media di browser terisolasi Android v1.1.1*
- **Perubahan lokal yang belum di-commit:**
  - `web-app/core/order-store.js`: penambahan penyimpanan field `discountCode` dan `discountAmount` pada fungsi `upsertScalevOrder`.
- **Tindak lanjut terakhir dari sesi sebelumnya:**
  - Pastikan proses build & sign APK **Android v1.1.1** (`Arva-Nexmus-Android-1.1.1.apk`) di VPS sudah selesai dan diuji tombol *Upload image/media* di HP.
  - Commit & push perubahan `web-app/core/order-store.js` jika sudah diverifikasi agar sinkron dengan GitHub & VPS.

---

## 5. Referensi Perintah Operasional

### Jalankan Lokal (`web-app`)
```powershell
cd "d:\AI WORKSPACE\Website\ARVA NEXMUS\web-app"
npm start
# Akses lokal: http://localhost:3456
```

### Push Update ke GitHub (Windows PowerShell)
```powershell
cd "d:\AI WORKSPACE\Website\ARVA NEXMUS"
git status
git add .
git commit -m "Pesan commit"
git push origin main
```

### Pull & Restart di VPS (Ubuntu)
```bash
cd ~/arva-nexmus && git pull origin main && pm2 restart arva-nexmus
```

### Build & Sign APK Android di VPS
```bash
cd ~/arva-nexmus/android-app && \
ANDROID_HOME=/home/ubuntu/android-sdk /home/ubuntu/gradle-bin/gradle-8.10.2/bin/gradle assembleRelease && \
BT=$(find /home/ubuntu/android-sdk/build-tools -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1) && \
"$BT/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk /tmp/arva-aligned.apk && \
"$BT/apksigner" sign --ks arva-release.jks --ks-key-alias arva-nexmus --ks-pass pass:<KEYSTORE_PASS> --key-pass pass:<KEYSTORE_PASS> --out ../web-app/public/downloads/Arva-Nexmus-Android-<VERSION>.apk /tmp/arva-aligned.apk && \
"$BT/apksigner" verify ../web-app/public/downloads/Arva-Nexmus-Android-<VERSION>.apk && \
pm2 restart arva-nexmus
```
