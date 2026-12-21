# Buka di Chrome — profil Chrome terkunci per akun

## Apa ini?
Tombol **Buka di Chrome** (ikon bulat Chrome di baris tiap akun) membuka akun Muse di **Google Chrome**, tetapi dengan aturan ketat:

- Setiap akun punya **profil Chrome sendiri** (folder khusus milik aplikasi). **Chrome pribadi Anda tidak disentuh sama sekali**, baik sedang terbuka maupun tidak.
- Chrome akun itu berjalan sebagai **proses terpisah**, dengan **proxy terkunci ke IP VPS** akun tersebut. Semua tab dan extension di dalamnya otomatis lewat IP yang sama.
- Sesi login disalin dari aplikasi desktop ke profil Chrome (sekali di awal), lalu disinkronkan kembali secara berkala dan saat Chrome ditutup.
- Satu akun hanya aktif di **satu tempat**: kalau dibuka di Chrome, jendela Muse di aplikasi ditutup dan NexPool tidak memberi tugas ke akun itu.

## Cara pakai
1. Hubungkan VPS seperti biasa.
2. Klik ikon Chrome di baris akun (atau menu `⋯` → **Buka di Chrome**).
3. Pertama kali: buka **Panel Chrome** → **Pasang / buka extension Muse**, lalu pasang extension resmi Muse dari Chrome Web Store. Cukup **sekali per akun**.
4. Kalau Chrome akun itu sudah terbuka, tombolnya berubah menjadi **Fokuskan Chrome** (tidak membuka jendela baru).
5. Tutup lewat **Panel Chrome → Tutup Chrome** atau menutup jendelanya. Sesi disinkronkan otomatis.

## Penanda di daftar akun
- **Aktif di Chrome** (biru): akun sedang berjalan di Chrome.
- **BOCOR** (merah): ada koneksi yang tidak lewat tunnel VPS. Chrome **ditutup otomatis** demi keamanan.
- **Perlu konfirmasi** (merah): sesi Chrome sempat logout. Login ulang dengan akun yang **sama**, lalu klik **Konfirmasi akun sama & sinkronkan** di Panel Chrome. Selama belum dikonfirmasi, sinkron ke desktop dihentikan agar sesi tidak tertimpa akun lain.

## Catatan penting
- Fitur suara/WebRTC 2 arah **mungkin tidak berfungsi** di Chrome (tidak ada UDP relay). Teks, gambar, video, dan agent tidak terpengaruh.
- Jangan login dengan akun lain di jendela Chrome tersebut.
- Jika tunnel VPS putus atau berganti, Chrome akun itu ditutup otomatis (tidak pernah jatuh ke IP PC).
- **Reset profil Chrome** menghapus extension dan riwayat di profil itu; sesi login disalin ulang dari aplikasi.
- Jika muncul pesan "profil masih dipakai", pilih **Paksa tutup** (hanya menghentikan proses Chrome yang memakai profil akun itu).

## Daftar uji manual
1. Hubungkan VPS, buka satu akun di Chrome. Pastikan muncul jendela Chrome baru dengan judul `ARVA • <nama akun>` dan muse.ai sudah login.
2. Buka `https://api.ipify.org` di Chrome itu: IP harus **IP VPS**, bukan IP PC.
3. Tetap buka Chrome pribadi Anda: tidak terpengaruh.
4. Klik tombol lagi: jendela difokuskan, tidak ada jendela baru.
5. Coba buka akun yang sama di aplikasi: muncul pesan "aktif di Chrome".
6. Pasang extension resmi Muse di profil itu; side panel dan tab baru dari agent berjalan normal.
7. Tutup Chrome; buka akun di aplikasi: tetap login.
8. Putuskan VPS saat Chrome terbuka: Chrome tertutup otomatis.
9. Logout manual di muse.ai pada Chrome: muncul "Perlu konfirmasi".
10. Akun lain dengan VPS berbeda: IP berbeda, profil terpisah.
