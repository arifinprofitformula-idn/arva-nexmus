# ARVA NEXMUS — Brand Guidelines & UI/UX Design System

> **Single source of truth** untuk identitas merek, desain antarmuka, copy UI, dan implementasi frontend Arva Nexmus.
>
> **Versi:** 1.0 | **Tanggal:** 16 Desember 2026 | **Pemilik brand:** Arva Kreasi Digital
>
> **Status:** Nama dan arah identitas dikunci berdasarkan keputusan pemilik produk. Aturan implementasi pada dokumen ini merupakan baseline v1.0. Perubahan identitas inti memerlukan persetujuan pemilik produk.

## 1. Identitas merek

| Elemen | Ketetapan |
|---|---|
| Nama produk | Arva Nexmus |
| Wordmark | ARVA NEXMUS |
| Parent brand | Arva Kreasi Digital |
| Endorsement logo | by Arva Kreasi Digital |
| Tagline utama | Connect. Manage. Simplify. |
| Tagline Indonesia | Kelola lebih mudah, dalam satu tempat. |
| Kategori produk | Unified Account & Connection Management |
| Audiens utama | Profesional, kreator digital, dan tim operasional yang mengelola akun yang dimiliki atau diotorisasi |
| Kepribadian | Modern, cerdas, intuitif, terpercaya, efisien |
| Konsep visual | Modern Minimalist SaaS dengan identitas high-tech premium |

**Makna nama:** Nexmus memadukan Nexus (pusat koneksi/integrasi) dan Muse (konteks penggunaan awal). Nama produk dapat dipakai secara konsisten jika cakupan layanan berkembang.

**Brand promise:** menyederhanakan pengelolaan akun serta informasi koneksi dalam pengalaman yang mudah dipahami, terorganisir, dan terkendali.

**Prinsip desain:** simple by default, advanced when needed.

**Aturan penamaan:**
- Judul aplikasi, teks normal, metadata, dan dokumentasi: **Arva Nexmus**.
- Wordmark dan materi hero: **ARVA NEXMUS**.
- Penulisan endorsement: **by Arva Kreasi Digital**.
- Jangan gunakan nama lama Ternak Muse, Arva Nexus, Arva Muse Command, atau variasi ejaan yang tidak disetujui dalam antarmuka pengguna.
- Jangan menggambarkan produk sebagai aplikasi resmi, afiliasi, atau partner Muse atau layanan pihak ketiga tanpa bukti dan izin yang sah.
- Brand promise adalah arah positioning, bukan klaim jaminan keamanan, kinerja, atau ketersediaan.

## 2. Logo dan identitas visual

### 2.1 Logo master

- File master saat ini: `arva-nexmus-logo-square.png`.
- Rasio: 1:1 (square).
- Bentuk: monogram geometris A dari dua pita terintegrasi, melambangkan koneksi dan kendali terpusat.
- Gaya: high-tech 3D, metallic bevel terkontrol, tegas dan bersih.
- Warna logo: Electric Emerald + Quantum Blue, dengan wordmark ARVA putih dan NEXMUS emerald.
- Latar master: Midnight Navy.
- Logo master saat ini berupa PNG berlatar gelap; bukan SVG dan belum transparan.
- Gunakan file logo asli; jangan membuat ulang logo otomatis dengan CSS, ikon generik, font substitusi, atau hasil generatif yang berbeda.

### 2.2 Variasi logo

| Varian | Penggunaan | Status |
|---|---|---|
| Square lengkap | Media sosial, splash/brand screen, materi promosi | Tersedia: master PNG |
| Horizontal | Header, desktop sidebar, landing page | Perlu dibuat berdasarkan master |
| Monogram saja | PWA icon, sidebar collapsed, avatar aplikasi | Perlu dibuat berdasarkan master |
| Flat / vector | Favicon ukuran kecil, ekspor SVG, cetak | Perlu dibuat |
| Transparan / monokrom | Background alternatif, dokumen, kebutuhan khusus | Perlu dibuat |

Jangan memaksakan logo square lengkap di favicon atau sidebar kecil karena teks akan sulit dibaca. Sebelum varian tersebut tersedia, gunakan wordmark teks atau master PNG pada ukuran yang cukup; tandai kebutuhan aset, jangan mengklaim sudah ada.

### 2.3 Clear space dan ukuran

- Pertahankan aspek rasio asli; gunakan `object-fit: contain` untuk logo.
- Clear space minimum di sekeliling logo: 1/4 tinggi monogram untuk lockup lengkap.
- Jangan stretch, rotate, warp, crop wordmark, menambah outline, atau mengubah warna sembarangan.
- Lockup lengkap: gunakan lebar minimum yang membuat endorsement tetap terbaca, disarankan sekitar 180 px atau lebih pada desktop.
- Untuk ikon kecil, gunakan monogram khusus yang sesuai ukuran setelah tersedia.
- Efek glossy/3D hanya pada aset brand. Komponen UI reguler menggunakan desain flat dengan sedikit shadow.

## 3. Sistem warna

### 3.1 Brand palette

| Token | HEX | Peran |
|---|---|---|
| Nexus Midnight / brand-navy | `#0B1120` | Background logo dan permukaan gelap utama |
| Electric Emerald / brand-emerald | `#00DFB0` | Aksen identitas, konektivitas, highlight pada latar gelap |
| Quantum Blue / brand-blue | `#3B82F6` | Identitas, aksen, fokus interaksi |
| Cloud White / brand-cloud | `#F8FAFC` | Background light mode |
| Slate Graphite / brand-slate | `#475569` | Teks sekunder light mode |

Emerald terang tidak dipakai sebagai teks kecil di atas latar putih. Gunakan turunan warna semantik yang kontras. Warna status tidak menggantikan label teks/ikon.

### 3.2 Semantic design tokens

| Token | Light mode | Dark mode |
|---|---|---|
| background | #F8FAFC | #0B1120 |
| surface | #FFFFFF | #111827 |
| surface-muted | #F1F5F9 | #1E293B |
| text-primary | #0F172A | #F8FAFC |
| text-secondary | #475569 | #CBD5E1 |
| border | #E2E8F0 | #334155 |
| action-primary | #2563EB | #2563EB |
| action-primary-hover | #1D4ED8 | #1D4ED8 |
| action-primary-text | #FFFFFF | #FFFFFF |
| success-text | #047857 | #6EE7B7 |
| success-bg | #D1FAE5 | #064E3B |
| warning-text | #92400E | #FCD34D |
| warning-bg | #FEF3C7 | #451A03 |
| danger-text | #B91C1C | #FCA5A5 |
| danger-bg | #FEE2E2 | #450A0A |
| neutral-status-text | #475569 | #CBD5E1 |
| neutral-status-bg | #E2E8F0 | #334155 |
| focus-ring | #2563EB | #93C5FD |

**Aturan:** Light mode default untuk operasional harian, dark mode tersedia berdasarkan preferensi pengguna. Simpan preferensi tema jika mekanisme aplikasi mendukung. Gunakan warna token terpusat, bukan hardcode di setiap komponen. Uji seluruh pasangan teks/background, termasuk hover, disabled, badge, dan input; target kontras teks normal minimal 4.5:1 serta elemen fokus/interaktif yang jelas. Sesuaikan turunan semantik bila diperlukan tanpa mengganti palet brand.

### 3.3 Contoh CSS custom properties

Integrasikan pada sistem tema atau design token yang sudah ada; jangan mengganti framework hanya untuk menerapkan contoh ini.

```css
:root {
  color-scheme: light;
  --brand-navy: #0B1120;
  --brand-emerald: #00DFB0;
  --brand-blue: #3B82F6;
  --brand-cloud: #F8FAFC;
  --brand-slate: #475569;
  --bg: #F8FAFC;
  --surface: #FFFFFF;
  --surface-muted: #F1F5F9;
  --text-primary: #0F172A;
  --text-secondary: #475569;
  --border: #E2E8F0;
  --primary: #2563EB;
  --primary-hover: #1D4ED8;
  --on-primary: #FFFFFF;
  --success-text: #047857;
  --success-bg: #D1FAE5;
  --warning-text: #92400E;
  --warning-bg: #FEF3C7;
  --danger-text: #B91C1C;
  --danger-bg: #FEE2E2;
  --neutral-text: #475569;
  --neutral-bg: #E2E8F0;
  --focus-ring: #2563EB;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --shadow-sm: 0 1px 3px rgb(15 23 42 / 0.08);
  --font-display: "Space Grotesk", "Inter", system-ui, sans-serif;
  --font-ui: "Inter", system-ui, sans-serif;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0B1120;
  --surface: #111827;
  --surface-muted: #1E293B;
  --text-primary: #F8FAFC;
  --text-secondary: #CBD5E1;
  --border: #334155;
  --success-text: #6EE7B7;
  --success-bg: #064E3B;
  --warning-text: #FCD34D;
  --warning-bg: #451A03;
  --danger-text: #FCA5A5;
  --danger-bg: #450A0A;
  --neutral-text: #CBD5E1;
  --neutral-bg: #334155;
  --focus-ring: #93C5FD;
  --shadow-sm: 0 1px 3px rgb(0 0 0 / 0.30);
}
```

## 4. Tipografi

- **Display:** Space Grotesk, untuk heading utama, brand title, dan statistik besar.
- **UI:** Inter, untuk navigasi, tabel, label, formulir, tombol, dan copy operasional.
- **Fallback:** system-ui, sans-serif; antarmuka tetap terbaca jika webfont gagal dimuat.
- Logo wordmark asli adalah aset grafis; jangan diketik ulang menggunakan font UI lalu disebut logo resmi.

| Level | Ukuran desktop | Bobot | Kegunaan |
|---|---:|---:|---|
| Page title | 28 px / line-height 36 px | 700 | Judul halaman |
| Section title | 20 px / 28 px | 600 | Judul bagian |
| Card heading | 16 px / 24 px | 600 | Label bagian/card penting |
| Body | 14–16 px / 22–24 px | 400 | Teks utama |
| Label dan caption | 13–14 px / 18–20 px | 500 | Label field, metadata |
| KPI value | 28–32 px / 36–40 px | 700 | Nilai ringkasan |

Pada mobile, sesuaikan judul secara proporsional dan hindari body text di bawah 14 px. Gunakan tabular numerals pada angka statistik jika tersedia. Jangan menggunakan uppercase untuk paragraf atau seluruh menu.

## 5. Layout dan navigasi

### 5.1 Prinsip hirarki

Prioritaskan pekerjaan harian pengguna: memahami kondisi akun, menemukan akun, dan mengambil tindakan yang tersedia. Konfigurasi teknis bersifat sekunder.

### 5.2 Struktur aplikasi

| Menu | Fungsi |
|---|---|
| Ringkasan | Statistik aktual, status koneksi, shortcut dan ringkasan akun |
| Kelola Akun | Daftar, pencarian, filter, tambah/edit akun yang diotorisasi |
| Koneksi | Status koneksi dan pengaturan server yang sudah tersedia |
| Aktivitas | Riwayat aktual bila sistem telah mendukung logging |
| Cadangan Data | Ekspor/pemulihan sesuai kemampuan backend dan kontrol keamanan |
| Pasang Aplikasi | Panduan PWA sesuai perangkat jika didukung |
| Pengaturan | Tema dan preferensi aplikasi yang tersedia |

Menu yang belum memiliki dukungan backend tidak boleh berpura-pura berfungsi. Bila benar-benar diperlukan, tandai sebagai belum tersedia dan jelaskan batasannya; jangan membuat data palsu.

**Desktop:** sidebar sekitar 232–248 px, dapat diciutkan; header ringkas dengan konteks halaman, status penting, dan kontrol tema; konten utama fluid dengan batas lebar yang sesuai. Spacing dasar 8 px, padding halaman sekitar 24–32 px.

**Tablet:** rapikan grid statistik dan filter, sidebar compact atau drawer sesuai lebar.

**Mobile:** navigasi drawer; kartu statistik responsif; daftar akun menggunakan card list jika tabel tidak layak tampil; form satu kolom; tombol penting mudah dijangkau. Padding utama 16 px dan area sentuh target 44 x 44 px untuk kontrol utama.

### 5.3 Dashboard Ringkasan

Urutan visual yang direkomendasikan:

1. Judul "Ringkasan" dan tindakan utama sesuai konteks.
2. Kartu Total Akun, Siap Pakai, dan Draft/Dalam Proses (berdasarkan status aktual).
3. Kartu ringkasan koneksi dan tindakan menuju halaman Koneksi.
4. Daftar akun terkini, pencarian/filter bila diperlukan.
5. Empty state yang membantu pengguna memulai jika data belum ada.

Jangan menampilkan form lengkap SSH, alamat server, password, port, atau informasi debugging di Ringkasan. Hindari ruang kosong besar akibat kolom pengaturan yang memanjang.

### 5.4 Kelola Akun

- Tombol utama: **Tambah Akun**.
- Pencarian dan filter status dikelompokkan dalam satu toolbar.
- Gunakan tabel desktop dan daftar kartu mobile; prioritaskan nama/label, email bila diizinkan, status, dan tindakan aktual.
- Form tambah/edit menggunakan dialog atau drawer responsif, dengan validasi per field.
- Tampilkan tindakan yang sesuai hak akses dan status akun; jangan menambahkan otomatisasi untuk menghindari pembatasan layanan, pembuatan akun massal tanpa otorisasi, atau manipulasi identitas.
- Konfirmasi penghapusan, dan jangan menghapus data hanya karena perubahan UI.

### 5.5 Koneksi

- Tampilkan ringkasan status dari backend asli, bukan indikator UI semata.
- Susun profil koneksi, pengaturan server, autentikasi, dan hasil pemeriksaan yang memang tersedia.
- Gunakan progressive disclosure untuk pengaturan teknis yang jarang dibutuhkan.
- Jangan melakukan perubahan koneksi otomatis, menambah mekanisme penghindaran pembatasan layanan, atau mengubah konfigurasi asli tanpa tindakan yang sah.
- Kredensial bersifat sensitif dan tidak boleh bocor ke tampilan publik, log, analytics, atau backup standar.

## 6. Komponen dan visual system

| Elemen | Standar |
|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 40, 48 px |
| Radius | 8 px input kecil; 12 px button/card; 16 px dialog/drawer |
| Card | Background surface, border ringan, shadow minimal |
| Primary button | Filled primary, satu aksi utama per area |
| Secondary button | Outline atau neutral/ghost untuk tindakan sekunder |
| Destructive action | Danger semantic + konfirmasi bila berdampak |
| Icon | Lucide Icons bila kompatibel dengan project; ukuran konsisten 18–20 px |
| Form | Label eksplisit, bantuan hanya bila diperlukan, validasi dekat field |
| Badge | Label teks + warna status; jangan mengandalkan warna saja |
| Focus | Focus ring terlihat, keyboard navigation, urutan tabindex natural |
| Motion | Transisi singkat 120–200 ms; hormati prefers-reduced-motion |

Hindari neon berlebihan, dekorasi tanpa fungsi, gradient/glassmorphism pada semua card, nested card tidak perlu, badge pemasaran palsu, dan ikon yang sulit dipahami. Gunakan ruang kosong sebagai pemisah hierarki, bukan sebagai area tidak terpakai.

## 7. Voice & tone

Bahasa utama antarmuka: Indonesia natural, langsung, sopan, dan membantu. Hindari jargon teknis pada halaman operasional. Istilah teknis tetap tersedia di pengaturan lanjutan atau bantuan kontekstual.

| Hindari | Gunakan |
|---|---|
| START Proxy | Hubungkan |
| STOP Proxy | Putuskan Koneksi |
| Proxy OFF | Tidak Terhubung |
| Proxy VPS (SSH SOCKS5) | Pengaturan Koneksi |
| IP / Host VPS | Alamat Server |
| User SSH | Nama Pengguna Server |
| Cek IP & Egress | Periksa Koneksi |
| Download Backup JSON | Cadangkan Data |
| Install HP | Pasang Aplikasi |

Tampilkan status sebenarnya, termasuk "Belum diperiksa", "Sedang menghubungkan", "Terhubung", "Tidak terhubung", atau "Gagal terhubung" sesuai dukungan sistem. Jangan menyatakan koneksi aman, terenkripsi end-to-end, aktif, atau berhasil tanpa bukti yang sesuai.

Contoh empty state: "Belum ada akun. Tambahkan akun pertama untuk mulai mengelola daftar akun Anda."
Contoh error: "Koneksi belum berhasil. Periksa pengaturan Anda dan coba lagi."
Contoh success: "Perubahan berhasil disimpan." Gunakan hanya setelah backend mengonfirmasi hasil.

## 8. UX, aksesibilitas, keamanan

- Setiap form/aksi memiliki loading, success, error, disabled, dan validation state yang relevan.
- Empty state membedakan kondisi belum ada data dan pencarian tanpa hasil.
- Beri feedback saat tindakan diproses; hindari double-submit.
- Modal/drawer memiliki judul, tombol tutup, fokus keyboard yang benar, escape sesuai konteks, dan pengembalian fokus.
- Aksesibilitas: label input, nama aksesibel untuk icon-only button, keyboard navigation, focus ring jelas, status tidak hanya dengan warna, kurangi animasi sesuai preferensi.
- Responsif tanpa horizontal overflow halaman pada 360, 390, 768, 1280, 1440, dan 1920 px. Tabel yang benar-benar membutuhkan scroll boleh menggunakan container lokal atau card list.
- Jangan menampilkan kredensial sensitif di halaman umum, log, export standar, atau storage client yang tidak aman. Pertahankan autentikasi dan otorisasi yang ada.
- Gunakan validasi server untuk tindakan/data sensitif; jangan menganggap validasi frontend sebagai kontrol keamanan.
- Hanya kelola akun dan infrastruktur yang dimiliki atau diotorisasi; hormati ketentuan layanan pihak ketiga.

## 9. Penempatan aset dan dokumen di project

Struktur rekomendasi (sesuaikan direktori aset dengan build system yang sudah dipakai):

```text
project-root/
  BRAND_GUIDELINES.md
  public/
    brand/
      arva-nexmus-logo-square.png
  ...struktur project yang sudah ada
```

File ini harus berada di root project dan menjadi referensi sebelum perubahan frontend, desain, branding, serta copy. Logo master diletakkan pada direktori aset publik yang benar sesuai framework. Jangan membuat path mati; cek cara public assets di-resolve oleh project.

## 10. Instruksi tetap untuk Antigravity / coding agent

**MUST (wajib):**

1. Baca dokumen ini sebelum mengubah identitas, komponen, layout, styling, atau copy Antarmuka.
2. Audit source code dan fitur yang ada; buat checkpoint sebelum refactoring.
3. Implementasikan nama Arva Nexmus dan aset logo master secara konsisten di title/header, metadata/PWA yang tersedia, serta identitas yang terlihat oleh pengguna.
4. Jangan sekadar mengubah warna; reorganisasi pengalaman sesuai hierarki pengguna, progressive disclosure, dan layout responsif.
5. Pertahankan framework, API, kontrak data, data pengguna, autentikasi, dan fungsi lama yang sah. Jangan ubah backend atau migrasi data tanpa alasan yang terdokumentasi dan persetujuan bila berdampak.
6. Buat komponen reusable dan semantic design tokens yang terpusat. Hindari duplikasi CSS serta hardcode palet tersebar.
7. Ambil data, statistik, dan status aktual dari sistem. Jangan gunakan data dummy pada build produksi.
8. Pastikan semua tombol terhubung ke aksi nyata yang tersedia dan sesuai otorisasi. Jangan menambah fungsi untuk menghindari pembatasan layanan atau penyalahgunaan akun.
9. Uji tampilan desktop/mobile, light/dark mode, keyboard navigation, validasi form, empty state, status, dan fitur utama yang tersedia. Jangan menjalankan pengujian destruktif/tempel kredensial produksi tanpa persetujuan.
10. Jangan deploy publik, mengaktifkan billing, atau mengubah kredensial tanpa persetujuan pemilik produk.
11. Jangan mengubah nama brand, palet inti, tagline, atau logo tanpa persetujuan pemilik produk.

**SHOULD (disarankan):**

- Gunakan komponen dan library yang sudah tersedia; tambahkan dependensi hanya jika memiliki manfaat jelas.
- Hilangkan copy redundant dan dekorasi yang tidak membantu pekerjaan pengguna.
- Utamakan feedback yang kontekstual dan aksesibilitas.
- Jika implementasi berbeda dari baseline, jelaskan alasan dan dampaknya pada laporan perubahan.

### Definition of done

- [ ] Brand name dan ejaan konsisten di seluruh UI publik/metadata relevan.
- [ ] Logo master tampil tajam tanpa crop/stretch dan tanpa referensi aset rusak.
- [ ] Palet, font, spacing, radius dan status memakai token konsisten.
- [ ] Ringkasan berorientasi pada pengelolaan akun; konfigurasi lanjutan tidak memenuhi dashboard utama.
- [ ] Alur navigasi dan aksi utama mudah dipahami pengguna baru.
- [ ] Tidak ada overflow tak terduga, elemen terpotong, atau teks bertumpuk pada ukuran layar target.
- [ ] Light dan dark mode terbaca; focus, label dan kontras diuji.
- [ ] Loading, empty, error dan success state sesuai perilaku backend.
- [ ] Pencarian, filter, form, koneksi, serta fitur lama yang relevan diuji tanpa tindakan yang tidak diotorisasi.
- [ ] Build, lint, dan tes yang tersedia dijalankan; hasil serta kendala dilaporkan.
- [ ] Sertakan screenshot before/after desktop dan mobile, daftar file yang berubah, serta hasil regression test.

## 11. Governance dan batasan v1.0

Dokumen ini menetapkan identitas dan arah UI/UX, bukan mengklaim seluruh fitur telah diimplementasikan. Rekomendasi layout disusun berdasarkan screenshot awal; source code, arsitektur, dan kemampuan backend harus diaudit terlebih dahulu. Logo 3D master tersedia sebagai PNG; varian horizontal, ikon PWA, favicon vector, monokrom dan transparan belum disediakan. Pemeriksaan ketersediaan merek dagang, nama domain, serta izin penggunaan nama pihak ketiga belum dilakukan. Seluruh perubahan besar wajib tercatat dalam changelog berikut.

| Versi | Tanggal | Perubahan |
|---|---|---|
| 1.0 | 16 Desember 2026 | Penetapan nama Arva Nexmus, logo master square, identitas visual, design tokens dan arah implementasi UI/UX awal |
