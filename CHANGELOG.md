# Changelog — Arva Nexmus Desktop

Seluruh catatan pembaruan dan deliverable rilis **Arva Nexmus Desktop** oleh **Arva Kreasi Digital**.
File ini diperbarui otomatis setiap kali perintah `npm run build:release` dijalankan di folder `desktop-app/`.

---

## [1.0.27] — 2026-12-28

### Pindah Perangkat Aman & Pendaftaran Lebih Jelas
- Baru: pindah perangkat lewat satu file terenkripsi berkata sandi (Kelola Akun, tombol titik tiga, Pindah perangkat). Akun yang diimpor perlu Pulihkan Login di perangkat baru
- Baru: tombol Ambil Kode dari Inbox di wizard pendaftaran (perlu pengaturan IMAP)
- Baru: layar Masuk Daftar Tunggu agar akun yang belum diterima tidak dikira berhasil
- Perbaikan: akun baru kembali menampilkan tombol Masuk / Daftar, dan jendela verifikasi langsung terbuka setelah akun ditambahkan (VPS harus terhubung)
- Perbaikan: perangkat MuMu Player yang sudah menyala kini terdeteksi otomatis
- Perbaikan: Buka di Emulator Android tidak lagi dialihkan ke Play Store
- Dihapus: verifikasi usia otomatis dengan kartu virtual Cardly. Verifikasi usia kini diselesaikan sendiri di jendela Muse. Jika pernah menyimpan API key Cardly, cabut kuncinya di dashboard Cardly

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.27.exe`
- **SHA-256 Installer:** `ba2b3b54bad17e976d43042c49340cd34d08a5fb9e6a1ff3e46b66c5e655ddd8`
- **Portable (Opsional):** `Arva-Nexmus-1.0.27-portable.exe`
- **SHA-256 Portable:** `52fd7fb2a39859316521f3026ee1972397b6d191b967a85de246e633133fdd93`

## [1.0.26] — 2026-12-27

### Perapihan Card Akun, Menu Aksi Terkelompok & Banner Referral Aktif
- Status akun otomatis menjadi Siap pakai jika kode referral atau klaim +1B sudah terdeteksi
- Menu (...) kini terkelompok rapi (Akun & Kuota, Otomasi & Koneksi, Lanjutan, Zona Bahaya) tanpa duplikat tombol Buka di Chrome dan tanpa jargon teknis
- Ikon tengah Card diganti ikon Pengaturan Chrome agar tidak tertukar dengan Buka di Chrome
- Banner Referral atas memprioritaskan kode dengan sisa slot > 0 ref

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.26.exe`
- **SHA-256 Installer:** `912c34bd8d811131413d447e7144ec711d08801d065f4862bf40f23422e09345`
- **Portable (Opsional):** `Arva-Nexmus-1.0.26-portable.exe`
- **SHA-256 Portable:** `dfe89815bb443594bd454271de41a7819aaab47116484df8455485f7d83142c7`
## [1.0.25] — 2026-12-27

### Priority-1 Restore Login (PW+2FA) & Batch Redeem +1B Token
- Priority-1 Restore Login: pulihkan sesi akun lewat Password tersimpan + 2FA TOTP dulu sebelum fallback ke IMAP OTP Catch-All
- Generator Password Kuat 16 karakter langsung di form Edit/Tambah Akun (tersimpan lokal)
- Batch Redeem +1B Token dengan Smart Guard 48 jam & guard akun 1B+, terhubung langsung dari Modal Kode Referral Aktif (Kirim ke Redeem)

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.25.exe`
- **SHA-256 Installer:** `eba3cac06bd98c5aeb55a85fc6b225397e6a8a784ff4b244da0b1fe3d39d7ad8`
- **Portable (Opsional):** `Arva-Nexmus-1.0.25-portable.exe`
- **SHA-256 Portable:** `7dc269427f6028b464460695f944c8f6f5d1b08d5c4884cdd54dbf225a59a2a1`
## [1.0.24] — 2026-12-27

### Perbaikan Ikon Aplikasi Arva Nexmus & Wizard Installer
- Tanamkan ikon resmi Arva Nexmus ke executable utama (shortcut Desktop & Start Menu tidak lagi pakai ikon Electron)
- Ganti installer ke mode Wizard (Next -> Install -> Finish) dengan progress bar agar lebih jelas dan anti klik ganda

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.24.exe`
- **SHA-256 Installer:** `2ef39c873f135f12f6150672985724fdc6225b2095f15626b378d6c74174acfd`
- **Portable (Opsional):** `Arva-Nexmus-1.0.24-portable.exe`
- **SHA-256 Portable:** `b9e67995647f05bfe320f2d5b1f3bfe708d939eb03b82637a94754bbf4ea0629`
## [1.0.23] — 2026-12-27

### Installer Windows Resmi (NSIS) + Opsi Portable
- Installer Windows 1-klik (Arva-Nexmus-Setup-1.0.23.exe) sebagai distribusi utama dengan shortcut Desktop & Start Menu
- Data akun, profil Chrome & IMAP tersimpan permanen di %APPDATA%\Arva-Nexmus-data agar aman saat update
- Versi Portable (.exe) tetap tersedia sebagai pilihan opsional di Portal Instalasi
- Auto-update 1-klik kini mendukung Installer maupun Portable secara terpisah

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.23.exe`
- **SHA-256 Installer:** `bd32bfc1e03b177318ea4cb1aa231dd37aa1442d38975f68e64876eed75ab091`
- **Portable (Opsional):** `Arva-Nexmus-1.0.23-portable.exe`
- **SHA-256 Portable:** `8ecaa804b7c9ace1037663d2c1388ff5700758b449f3a331a318c83daf5c0824`
## [1.0.22] — 2026-12-27

### Paket Manajemen Akun Pro, 2FA TOTP, IMAP OTP Catch-All & Auto-Arrange Chrome
- Countdown 48 jam redeem +1B token & Modal Kode Referral Aktif
- Kategori/Batch, multi-select, cek kuota/referral massal & format Stok Portal
- Badge 2FA TOTP 1-klik salin, Auto-Arrange grid Chrome & Auto-Backup 5 versi
- Inbox OTP Global (IMAP Catch-All) di Lisensi & Pengaturan + tombol opsional 1 Emulator ADB

- **File:** `Arva-Nexmus-1.0.22-portable.exe`
- **SHA-256:** `3eec3a70411f81b5a75c0b3ef4498d0ac217bee95936e03387acedab8994e041`
## [1.0.21] — 2026-12-25

### Tombol Akses Pembelajaran (Nexmus Academy)
- Tambah tombol Akses Pembelajaran di sidebar utama untuk membuka halaman Member Area Nexmus Academy di browser

- **File:** `Arva-Nexmus-1.0.21-portable.exe`
- **SHA-256:** `409c0291a1709d893e95d345dd5d8807cc3b48f56c3efb3a16821f97d6b3a6b2`
## [1.0.20] — 2026-12-25

### Fokus Chrome, Deteksi Referral Otomatis & Jaringan Muse
- Fokus mode Chrome per akun
- Deteksi kode & total referral otomatis siap salin
- Auto-Connect Jaringan Muse dengan cek keamanan IP VPS & proteksi koneksi ganda

- **File:** `Arva-Nexmus-1.0.20-portable.exe`
- **SHA-256:** `efe274403f45993a7fa46614e8b6435d782875760f3b00446b9f4af360629700`
## [1.0.19] — 2026-12-21

### Buka Akun di Google Chrome
- Tombol baru Buka di Chrome di Kelola Akun: tiap akun memakai profil Chrome sendiri, terpisah dari Chrome pribadi Anda.
- Login cukup dilakukan sekali di Chrome akun tersebut, lalu tersimpan di profilnya.
- Akun yang sedang dibuka di Chrome otomatis tidak dipakai di jendela aplikasi maupun NexPool.

- **File:** `Arva-Nexmus-1.0.19-portable.exe`
- **SHA-256:** `69b2107e0387a4205b48a7fcde0de2b9fa9d40a7fb4396f9d49a0840bc81a10c`
## [1.0.16] — 2026-12-20

### Pembaruan Arva Nexmus Desktop v1.0.16
- release(android): rilis final Android v1.1.7 (auto-retry koneksi wizard, Floating Dock, Auto-Approve & pantau kuota)
- feat(scalev): dukung SCALEV_VARIANT_ANDROID_ID & SCALEV_PAYLINK_ANDROID_URL pada webhook & config
- feat(pricing,checkout): tambah 3 paket berbasis perangkat (Android Rp97rb, Windows Rp149rb, Bundle Rp199rb) & input manual jumlah lisensi
- fix(landing): tampilkan logo saja di header mobile agar tombol Beli Lisensi & Masuk utuh
- feat(android): upgrade visual Floating Pill Dock, baris akun ringkas & tombol + Tambahkan Akun bergaya Arva Nexmus

- **File:** `Arva-Nexmus-1.0.16-portable.exe`
- **SHA-256:** `40da121c24b2f8a238e04554566ab2cd3d86cbb0928e7c0883e3d522da863ffa`
## [1.0.15] — 2026-12-19

### Pembaruan Arva Nexmus Desktop v1.0.15
- chore(releases): ringkas catatan pembaruan publik agar ramah pengguna dan aman dari bocoran teknis
- feat(desktop): redesign Kelola Akun (Daftar, Kartu, Panel VM) & pengaman CSS jendela Muse (v1.0.14)
- fix(desktop): mode senyap Cardly, buka form Meta sebelum terbit kartu & anti dobel potong (v1.0.13)
- feat(desktop): integrasi Cardly.digital kartu virtual otomatis untuk verifikasi usia Muse (v1.0.13)
- fix(desktop): dukung layar native Tanggal Lahir terpisah pada wizard pendaftaran Muse (v1.0.11)

- **File:** `Arva-Nexmus-1.0.15-portable.exe`
- **SHA-256:** `9616c18a9661cc97798bfcbc5477eac41a141d406849d1fbdf381a3f413f2b09`
## [1.0.14] — 2026-12-19

### Pembaruan Arva Nexmus Desktop v1.0.14
- fix(desktop): mode senyap Cardly, buka form Meta sebelum terbit kartu & anti dobel potong (v1.0.13)
- feat(desktop): integrasi Cardly.digital kartu virtual otomatis untuk verifikasi usia Muse (v1.0.13)
- fix(desktop): dukung layar native Tanggal Lahir terpisah pada wizard pendaftaran Muse (v1.0.11)
- fix(checkout): gunakan auth.getSession & try/catch pada check-discount
- fix(scalev): izinkan headless checkout_context_unavailable saat validasi kupon

- **File:** `Arva-Nexmus-1.0.14-portable.exe`
- **SHA-256:** `64a37d1d3ebd8399d5d536c99f79bb9d2f645ecb0ec50b0cc14291f8e67d486b`
## [1.0.13] — 2026-12-19

### Pembaruan Arva Nexmus Desktop v1.0.13
- fix(desktop): dukung layar native Tanggal Lahir terpisah pada wizard pendaftaran Muse (v1.0.11)
- fix(checkout): gunakan auth.getSession & try/catch pada check-discount
- fix(scalev): izinkan headless checkout_context_unavailable saat validasi kupon
- fix(scalev): kirim discount_code & discount_code_discount agar kuota kupon Scalev ikut berkurang
- feat(android-trust): hapus REQUEST_INSTALL_PACKAGES & tambah panel verifikasi Play Protect di /app#install

- **File:** `Arva-Nexmus-1.0.13-portable.exe`
- **SHA-256:** `f68e0edd297cc1c8e12074c33cb060d6720f3eabc97c6431dc8a6808990f7166`
## [1.0.12] — 2026-12-19

### Pembaruan Arva Nexmus Desktop v1.0.12
- fix(desktop): dukung layar native Tanggal Lahir terpisah pada wizard pendaftaran Muse (v1.0.11)
- fix(checkout): gunakan auth.getSession & try/catch pada check-discount
- fix(scalev): izinkan headless checkout_context_unavailable saat validasi kupon
- fix(scalev): kirim discount_code & discount_code_discount agar kuota kupon Scalev ikut berkurang
- feat(android-trust): hapus REQUEST_INSTALL_PACKAGES & tambah panel verifikasi Play Protect di /app#install

- **File:** `Arva-Nexmus-1.0.12-portable.exe`
- **SHA-256:** `d94bf41aa9ce008b3b5284dfa5fdf1711c370de83a81e4261b83b414063a6c5b`
## [1.0.11] — 2026-12-19

### Pembaruan Arva Nexmus Desktop v1.0.11
- fix(checkout): gunakan auth.getSession & try/catch pada check-discount
- fix(scalev): izinkan headless checkout_context_unavailable saat validasi kupon
- fix(scalev): kirim discount_code & discount_code_discount agar kuota kupon Scalev ikut berkurang
- feat(android-trust): hapus REQUEST_INSTALL_PACKAGES & tambah panel verifikasi Play Protect di /app#install
- feat(academy): redesign Nexmus Academy, Ruang Belajar & custom YouTube player anti out-link

- **File:** `Arva-Nexmus-1.0.11-portable.exe`
- **SHA-256:** `2088c96db33300526b0c286e09b491bdb024cdea695eb15e2d1a8e76b2ed8399`
## [1.0.10] — 2026-12-18

### Redesign Lisensi & Pengaturan Minimalis
- Redesign halaman Lisensi & Pengaturan dengan 2 kartu ringkas tanpa scrolling panjang
- Panel kanan Detail lisensi dengan penyamaran default kunci & ID perangkat serta konfirmasi lepas lisensi yang aman
- Panel kanan Riwayat versi lengkap dengan format tanggal lokal Indonesia dan akordeon rapi
- Dukungan penuh Light & Dark mode serta responsif pada skala Windows 125% dan 150%

- **File:** `Arva-Nexmus-1.0.10-portable.exe`
- **SHA-256:** `d3b9161da221d6b9dcea31388d9fce70b17413e2850ee9ba7e4be999d48dd297`
## [1.0.9] — 2026-12-18

### Smart Koneksi VPS, Live Status Akun & NexPool Auto-Reply
- Redesign Koneksi VPS dengan Smart Connection Dashboard, visualisasi 3-node, masking IP default dan slide-over pengaturan
- Deteksi otomatis status live akun di Kelola Akun (Siap Pakai Live, Sedang Daftar, Draft, Diblokir) tersinkron real-time ke NexPool
- Penyeragaman foto profil akun secara konsisten di Ringkasan, Kelola Akun, dan NexPool
- Peningkatan NexPool auto-send prompt & capture balasan akurat serta klik foto/nama untuk fokus ke browser private

- **File:** `Arva-Nexmus-1.0.9-portable.exe`
- **SHA-256:** `808e6430d87cdd27eee1a858fefe1b91b0d7e63f6bfe635e87861db4e70f15d6`
## [1.0.8] — 2026-12-18

### Arva Nexmus Desktop v1.0.8 — Perbaikan Koneksi Sesi Worker NexPool
- Memperbaiki error 'reading partition' saat akun Muse merespons pesan di Grup Chat NexPool
- Menyempurnakan penggunaan ulang jendela sesi Muse aktif agar percakapan tidak ter-reload saat mengirim pesan berurutan

- **File:** `Arva-Nexmus-1.0.8-portable.exe`
- **SHA-256:** `5964eea36c4221c88ee1011bf6b68ccce23cb31db56dbe7f916bc961876a85ad`
## [1.0.7] — 2026-12-18

### Arva Nexmus Desktop v1.0.7 — NexPool Grup Chat Multi-Akun AI, Soul Skill & Media Vault
- Hadir fitur baru NexPool: ruang percakapan grup multi-akun AI ala WhatsApp dengan Avatar Tech dan mention interaktif (@akun, @semua)
- Tampilan chat modern bebas scroll halaman luar dengan kolom pesan selalu terlihat di laptop maupun desktop (Light & Dark mode)
- Dukungan Soul Skill per akun, Video Panjang multi-scene + gabung FFmpeg, Media Vault lokal otomatis, dan coba ulang khusus akun gagal

- **File:** `Arva-Nexmus-1.0.7-portable.exe`
- **SHA-256:** `8747c24d32113f6627f35a8060df9de6e0a69d54128d22a00532a692b7c6b5e8`
## [1.0.6] — 2026-12-18

### Arva Nexmus Desktop v1.0.6 — Ganti Ikon/Avatar per Akun (Preset & Upload PC)
- Klik avatar di kartu Akun Terkini atau Kelola Akun untuk mengganti ikon setiap akun secara terpisah
- Tersedia 5 preset karakter siap pakai (Muse 3D, Siera, Arka, Lyra, Nova) serta unggah gambar sendiri dari PC dengan pemotongan otomatis 1:1
- Updater 1-Klik senyap (wscript.exe) tanpa jendela hitam CMD/Windows Terminal

- **File:** `Arva-Nexmus-1.0.6-portable.exe`
- **SHA-256:** `3b8e99ef031d2c13adf65482c32b986cd9dcb3e6308b5648cb0fb2e0e0885924`
## [1.0.5] — 2026-12-18

### Arva Nexmus Desktop v1.0.5 — Tampilan 3D, Maskot Muse & Tombol Interaktif
- Redesign 4 kartu Ringkasan (KPI) dengan ikon 3D glossy, aksen warna lembut, hover lift, dan indikator live pulse koneksi VPS
- Penambahan maskot Muse 3D ukuran kecil pada kartu Akun Terkini dan Kelola Akun lengkap dengan badge status berwarna
- Pembaruan tombol di kartu Kelola Akun (Buka Muse, Buka Daftar, Simpan, Reset Session, Hapus) dengan ikon, warna lembut, dan animasi interaktif di Tema Terang maupun Gelap

- **File:** `Arva-Nexmus-1.0.5-portable.exe`
- **SHA-256:** `2dcfd1cf23d34fe677ce3240bc2a8eeba9f69302a270f8d7be4392da8cdf4097`
## [1.0.4] — 2026-12-18

### Arva Nexmus Desktop v1.0.4 — Perbaikan Navigasi Checkout Kartu Kredit & 3DS
- Izinkan seluruh navigasi HTTPS halaman checkout Meta Pay, Stripe, dan 3D Secure bank di dalam jendela terisolasi
- Tetap memblokir redirect ke Play Store / App Store serta mempertahankan proteksi Anti-Bocor VPS

- **File:** `Arva-Nexmus-1.0.4-portable.exe`
- **SHA-256:** `391b0774a0cefd57fa4f06813702095c4236c67b4120da965728cc79c7d6bec0`
## [1.0.3] — 2026-12-18

### Arva Nexmus Desktop v1.0.3 — Update 1-Klik Otomatis & Daftar Pembaruan
- Tombol Update Sekarang (1-Klik) langsung unduh, verifikasi SHA-256, ganti .exe otomatis, dan mulai ulang aplikasi tanpa menghilangkan data akun atau lisensi
- Banner notifikasi pembaruan otomatis di bagian atas aplikasi lengkap dengan daftar perubahan (Yang Baru)
- Progress bar unduhan real-time di banner dan halaman Lisensi & Pengaturan

- **File:** `Arva-Nexmus-1.0.3-portable.exe`
- **SHA-256:** `814484cf1c2d211d46b2f547f4425edadb2d14b7355358f451dfabd79b3ca942`
## [1.0.2] — 2026-12-17

### Arva Nexmus Desktop v1.0.2 — Mode Anti-Bocor Ketat (Kill-Switch)
- Strict Fail-Closed: menolak membuka browser Muse jika koneksi VPS belum aktif
- Kill-Switch otomatis menutup seluruh jendela Muse saat tunnel SSH VPS terputus mendadak
- Verifikasi pre-launch IP & cache 90 detik agar buka multi-akun tetap cepat tanpa bocor IP

- **File:** `Arva-Nexmus-1.0.2-portable.exe`
- **SHA-256:** `5ead57e47f406da8b39d1e950f15bc90248dc1ebdfd3579d107067cff94c2637`
## [1.0.0] — 2026-12-16

### Rilis Perdana Arva Nexmus Desktop Edition
- Aplikasi desktop portable Windows dengan jendela Muse ukuran mobile terisolasi per akun.
- Koneksi SSH SOCKS5 lokal ke VPS dengan verifikasi bukti egress 3-lapis.
- Aktivasi lisensi per perangkat dengan Hardware ID dan tanda tangan HMAC-SHA256.
- Tampilan aktivasi modern Midnight Navy dengan dukungan tema terang dan gelap.

### Arva Nexmus Android Edition (`v1.0.0`)
- Aplikasi Android native (`.apk`, izin minimal hanya `INTERNET` & `ACCESS_NETWORK_STATE`).
- SSH SOCKS5 lokal di HP Android (0 beban RAM VPS) + WebView multi-profil terisolasi per akun.
- **File:** `Arva-Nexmus-Android-1.0.0.apk`
- **SHA-256:** `18b9e7d554b5efd745d41d53baac76afa37a379f0c5157d2169b4eae75a9628c`
- **VirusTotal:** https://www.virustotal.com/gui/file/18b9e7d554b5efd745d41d53baac76afa37a379f0c5157d2169b4eae75a9628c/detection

## [1.0.28] — 2026-12-28

### Ganti Email Akun & OTP Terisi Otomatis
- Menu akun baru Ganti Email: panduan menambah email baru di Akun Meta, lalu masuk ulang
- profil langsung memakai email baru
- Hapus email lama otomatis (uji coba): berhenti jika halaman tidak dikenali, lalu selesaikan manual
- Kode OTP dari inbox IMAP kini terisi otomatis saat daftar atau masuk
- Perbaikan: tombol Ambil Kode dari Inbox dan cadangan OTP email saat Pulihkan Login sebelumnya tidak berfungsi
- Tanggal lahir tidak lagi terisi bawaan dan wajib dipilih

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.28.exe`
- **SHA-256 Installer:** `64c71be0f54116a2ed58fcb390fcf5c647b7a4d5611e2a22fecfcc98f9427a99`
- **Portable (Opsional):** `Arva-Nexmus-1.0.28-portable.exe`
- **SHA-256 Portable:** `0c609c54938700bb11d9e9ebfaa5c1e188cfb552f5679e5469ab879f230498a3`

## [1.0.29] — 2026-12-28

### Ganti Email Otomatis
- Ganti email berjalan otomatis: membuka menu Akun Meta, mengisi email baru dan kode verifikasi dari inbox, lalu memperbarui profil
- Opsi hapus email lama otomatis setelah email baru terpasang
- Proses otomatis bisa dihentikan dan dilanjutkan, CAPTCHA dan password tetap diisi pengguna
- Perbaikan: kode konfirmasi email Meta yang sebelumnya tidak terbaca dari inbox

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.29.exe`
- **SHA-256 Installer:** `7cb3dc09acff17b120e12e85a245e24695c49ce5dba27cc22a32ce223932d127`
- **Portable (Opsional):** `Arva-Nexmus-1.0.29-portable.exe`
- **SHA-256 Portable:** `88422e83d79b13af02e37e51ffe27cba65f3151a5cc2033c899832069074c4e3`

## [1.0.30] — 2027-01-01

### Coba Gratis 14 Hari & Tutorial Proxy
- Baru: paket gratis 14 hari untuk 1 akun Muse, kunci diambil di Member Area tanpa pembayaran
- Baru: tombol Tutorial proxy di Koneksi VPS, termasuk cara memakai proxy gratis Webshare
- Upgrade dari paket gratis memakai kunci yang sama, akun Muse tetap tersimpan
- Proxy pertama yang diimpor langsung menjadi profil aktif jika profil aktif masih kosong

- **Installer (Utama):** `Arva-Nexmus-Setup-1.0.30.exe`
- **SHA-256 Installer:** `6f7af1e2ef713563524a7da6330079df5ab6784ef0367ea288ada87916994dce`
- **Portable (Opsional):** `Arva-Nexmus-1.0.30-portable.exe`
- **SHA-256 Portable:** `5ba20dcd8cfade3ecdfc043a969d7b9e2c1d1d4be652192941fcb5aac9083d6d`
