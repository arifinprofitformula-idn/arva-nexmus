# Panduan Menjalankan & Memasang Ternak Muse di HP (Tanpa Play Store)

Aplikasi **Ternak Muse Web + PWA** berada di folder `web-app/`. Aplikasi ini sudah menggunakan teknologi **PWA (Progressive Web App)** sehingga dapat dipasang langsung ke layar utama HP Android maupun iPhone seperti aplikasi native, **tanpa perlu upload ke Google Play Store atau App Store**.

---

## 1. Jalankan Server (di PC / Laptop / VPS)

Buka terminal di folder `web-app/` lalu jalankan:

```bash
npm install
npm start
```

Server akan berjalan di port `3456` dan menampilkan alamat akses, contoh:
- **Di PC**: `http://localhost:3456`
- **Di HP (Wi-Fi yang sama)**: `http://192.168.x.x:3456`

---

## 2. Pasang di HP Tanpa Play Store

### Cara A — Android (Google Chrome / Edge / Brave)
1. Pastikan HP dan PC berada di Wi-Fi yang sama (atau deploy `web-app` ke VPS dengan domain HTTPS).
2. Buka alamat URL server di Chrome HP.
3. Klik tombol **Install HP** di pojok kanan atas aplikasi, **atau** ketuk menu **⋮** (pojok kanan atas Chrome) → pilih **Tambahkan ke layar utama (Add to Home Screen / Install app)**.
4. Ikon **Ternak Muse** akan muncul di layar utama HP dan terbuka fullscreen tanpa address bar browser.

### Cara B — iPhone / iPad (Safari)
1. Buka alamat URL server di **Safari**.
2. Ketuk ikon **Share** (kotak dengan panah ke atas di bagian bawah layar).
3. Gulir ke bawah lalu pilih **Add to Home Screen (Tambahkan ke Layar Utama)**.
4. Ketuk **Add**.

---

## 3. Tips Agar Tombol Install 1-Klik Muncul Otomatis di Android

Browser Android (Chrome) menampilkan popup install PWA otomatis (`beforeinstallprompt`) jika diakses melalui **HTTPS** (atau `localhost`). Jika ingin diakses dari mana saja lewat internet (bukan hanya 1 Wi-Fi) sekaligus punya HTTPS otomatis gratis:

- **Opsi 1 (Tercepat dari PC lokal)**: Jalankan [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) gratis:
  ```bash
  cloudflared tunnel --url http://localhost:3456
  ```
  Lalu buka URL `https://....trycloudflare.com` yang muncul di HP Anda → tombol **Install HP** langsung aktif 1-klik!
- **Opsi 2 (Deploy ke VPS)**: Copy folder `web-app` ke VPS, jalankan dengan `pm2 start server.js --name ternak-muse`, dan pasang reverse proxy Nginx/Caddy dengan SSL gratis Let's Encrypt.

---

## 4. Lokasi Penyimpanan Data
Semua profil VPS dan daftar akun Muse disimpan secara otomatis di:
- `web-app/data/proxy-profile.json`
- `web-app/data/accounts.json`

Anda juga dapat mengunduh backup kapan saja melalui tombol **Download Backup JSON** di dalam aplikasi.
