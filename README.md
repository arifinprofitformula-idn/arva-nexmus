# ARVA NEXMUS

**by Arva Kreasi Digital** — *Connect. Manage. Simplify.*

Kelola lebih mudah, dalam satu tempat. **Arva Nexmus** adalah aplikasi web & PWA (*Progressive Web App*) untuk pengelolaan akun dan pengaturan koneksi server dengan antarmuka Modern Minimalist SaaS yang dapat dipasang di ponsel Android maupun iPhone tanpa melalui Play Store.

---

## Fitur Utama

- **Ringkasan**: Statistik aktual akun, status koneksi server, aksi cepat, dan daftar akun terkini.
- **Kelola Akun**: Pencarian, filter status, tampilan tabel (desktop) & card list (mobile), modal tambah/edit akun, dan konfirmasi penghapusan.
- **Pengaturan Koneksi**: Multi-profil server, autentikasi SSH (kredensial hanya disimpan di sisi server), pengaturan lanjutan dalam accordion, serta pemeriksaan koneksi.
- **Aktivitas**: Riwayat tindakan aktual yang dilakukan melalui aplikasi.
- **Cadangan Data**: Ekspor & pulihkan daftar akun dalam format JSON (bebas password & private key secara default).
- **Pasang Aplikasi (PWA)**: Siap dipasang ke layar utama Android & iPhone tanpa Play Store.
- **Tema**: Light Mode (default) & Dark Mode sesuai [BRAND_GUIDELINES.md](./BRAND_GUIDELINES.md).

---

## Cara Menjalankan

```bash
cd web-app
npm install
npm start
```

Aplikasi akan berjalan di:
- **Lokal (PC)**: `http://localhost:3456`
- **Ponsel (Wi-Fi yang sama)**: gunakan alamat IP LAN yang tampil di terminal.

Panduan pemasangan di HP tanpa Play Store tersedia di [web-app/PANDUAN-INSTALL-HP.md](./web-app/PANDUAN-INSTALL-HP.md).

---

## Keamanan & Privasi

- Folder `web-app/data/` (berisi profil server, daftar akun, dan log aktivitas) dikecualikan melalui `.gitignore` agar tidak ikut terunggah ke repositori.
- Password server dan passphrase private key tidak pernah dikirim kembali ke browser maupun disertakan dalam file cadangan standar.
