# Buka di Chrome — profil Chrome khusus per akun

## Cara kerja
- Setiap **ID akun** punya profil Chrome persisten di `Arva-Nexmus-data/chrome-profiles/<id>`. Chrome pribadi tidak pernah dipakai, termasuk saat peluncuran gagal.
- **Login dilakukan sendiri di profil itu** (login resmi muse.ai / SSO). Aplikasi tidak membaca, menyalin, atau menyinkronkan cookie, token, atau kredensial.
- Proxy Chrome dikunci ke tunnel VPS akun. Bila akun terikat profil VPS yang sudah tidak ada, Chrome tidak dibuka (tidak beralih ke koneksi lain).
- Kontrol lewat CDP pipe (tanpa port debugging). Yang dipantau hanya status jendela dan jumlah tab. URL, judul, dan isi halaman tidak disimpan atau ditampilkan.
- Akun yang aktif di Chrome tidak bisa dibuka di jendela Electron dan tidak menerima tugas NexPool.
- Kunci akun mengikuti proses nyata (`lockfile` profil), jadi tetap berlaku setelah aplikasi restart atau crash.

## Cara pakai
1. Hubungkan VPS.
2. Klik ikon Chrome di baris akun (atau menu `⋯` → **Buka di Chrome**).
3. Pertama kali: login di jendela Chrome itu, lalu **Panel Chrome → Pasang / buka extension Muse**. Cukup sekali per akun.
4. Klik lagi = **Fokuskan Chrome**.
5. Tutup lewat **Panel Chrome → Tutup Chrome** atau tutup jendelanya.

Jika jendela Muse akun itu masih terbuka di aplikasi, muncul konfirmasi sebelum ditutup.

## Status yang ditampilkan
| Tampilan | Arti |
|---|---|
| Terbuka di Chrome | Jendela terbuka. **Bukan** berarti sudah login. |
| Chrome tertinggal | Profil masih dipegang proses dari sesi sebelumnya. Tutup jendelanya, atau **Paksa tutup** (hanya proses dengan profil akun itu). |
| Status login: Belum diverifikasi | Selalu, karena tidak ada cara resmi memverifikasi identitas. |
| Koneksi VPS: Terverifikasi saat dibuka | IP tunnel berbeda dari IP PC saat peluncuran. Tidak dipantau per permintaan setelahnya. |
| Koneksi VPS: Belum diperiksa | IP PC tidak bisa dibaca sehingga tidak dapat dibandingkan. |

Jika tunnel mati atau koneksi VPS diputus/diganti, Chrome akun ditutup dengan pemberitahuan. Pengecekan port lokal berjalan tiap 10 detik.

## Batasan
- Kesamaan IP untuk semua lalu lintas (termasuk extension), dukungan suara/WebRTC, dan kompatibilitas extension Muse **belum diuji**.
- Server VPS mati tetapi port SOCKS lokal masih hidup (mode `socks5udp`): Chrome tidak ditutup; permintaan gagal, tidak jatuh ke koneksi PC.
- Menghapus akun saat Chrome-nya sedang dalam proses dibuka bisa meninggalkan Chrome dan folder profil.
- Profil Chrome yang dibuat versi sebelumnya (commit `32b86a3`) masih berisi cookie salinan. Bila ingin login bersih, pakai **Reset profil Chrome**.
- Kunci profil mengandalkan perilaku `lockfile` Chrome di Windows.

## Perubahan 21 Des 2026 (dibanding commit `32b86a3`)
- Jalur salin/sinkron cookie, konfirmasi identitas, probe DOM di Chrome, dan deteksi "BOCOR" berbasis `Network.enable` **dihapus dari alur aktif** (kode lama ada di riwayat Git). Deteksi BOCOR dihapus karena merekam URL; pengaman yang tersisa adalah flag proxy, `host-resolver-rules`, dan pemeriksaan IP saat dibuka.
- `launch()` diganti `open(account, prepare)` dengan kunci anti peluncuran ganda.
- Reset sesi Muse di aplikasi tidak lagi menghapus profil Chrome.
- Diperbaiki: event `error` dari `spawn` tidak ditangani, fallback VPS diam-diam, fokus yang membatalkan maximize, paksa tutup yang selalu melapor sukses.

## Diagnosis startup
- Exit 1 yang dilaporkan sebelumnya **tidak bisa direproduksi**: sebelum ada perubahan, `electron .` di `desktop-app` keluar 0 dan `chrome-cdp-smoke.js` keluar 0. Log lama (`start-err.log`) kosong. Penyebab: belum diketahui.
- `chromeLauncher.launch is not a function` (21 Des): aplikasi dev dijalankan saat launcher sudah diganti tetapi `main.js` belum. Tutup aplikasi sepenuhnya lalu jalankan lagi.

## Pengujian
Di folder `desktop-app` (semua memakai data sementara dan VPS tiruan; jendela akan muncul sebentar):

| Perintah | Cakupan | Hasil 21 Des 2026 |
|---|---|---|
| `npm run test:startup` | Startup Electron, Kelola Akun, Panel Chrome, buka/fokus/tutup, kunci Electron & NexPool | Lulus |
| `npm run test:chrome` | 14 skenario dengan Chrome 159 sungguhan | Lulus 14/14 |
| `npm run test:cdp` | Dasar CDP pipe | Lulus |

Belum diuji: build portable/obfuscation, VPS sungguhan, login muse.ai, extension Muse, tugas NexPool berjalan, dialog konfirmasi, jendela benar-benar pindah ke depan saat difokuskan.

## Uji manual Windows yang masih perlu
1. Hubungkan VPS asli, buka satu akun, login di Chrome, tutup, buka lagi: tetap login.
2. Di Chrome akun itu buka `https://api.ipify.org`: harus IP VPS. Chrome pribadi tetap IP PC.
3. Minimalkan atau tutupi jendela, klik **Fokuskan Chrome**: jendela yang benar muncul di depan.
4. Dua akun berlabel sama: jendela dan login terpisah.
5. Buka akun yang jendela Muse-nya masih terbuka: muncul konfirmasi; **Batal** tidak menutup apa pun.
6. Pasang extension Muse; cek side panel dan tab baru dari agent.
7. Putuskan VPS saat Chrome terbuka: Chrome tertutup dengan pemberitahuan.
8. Matikan paksa aplikasi saat Chrome terbuka, jalankan lagi: akun tertutup bersih atau tampil "Chrome tertinggal".
9. Jalankan tugas NexPool, klik Buka di Chrome pada akun itu: ditolak.

## Langkah berikutnya
Uji manual di atas, lalu build portable (`npm run build:portable`) dan ulangi poin 1–3 pada hasil build.
