# Panduan Integrasi MCP & API Lokal Arva Nexmus dengan Agent AI

Arva Nexmus Desktop memiliki **Server API Lokal & MCP Bridge** bawaan yang berjalan khusus di komputer Anda (`127.0.0.1:47821`, **nonaktif secara default**). Fitur ini memungkinkan Agent AI seperti **Antigravity, Cursor, Claude Desktop, ChatGPT (via OpenAI Secure MCP Tunnel),** maupun **n8n** untuk memantau akun Muse dan mendelegasikan tugas secara otomatis tanpa membuka port lokal ke internet publik.

---

## 1. Persiapan di Arva Nexmus Desktop

1. Buka aplikasi **Arva Nexmus Desktop** dan pastikan **Koneksi VPS** dalam keadaan **Terhubung**.
2. Buka menu **Lisensi & Pengaturan** → klik **Atur API & MCP** pada kartu **API Lokal & MCP Bridge**.
3. Aktifkan sakelar **Aktifkan Server API Lokal & MCP**, lalu klik **Simpan & Terapkan**.
4. Gunakan salah satu tombol berikut sesuai kebutuhan Agent AI Anda:
   - **Salin Kunci API** — menyalin Bearer Token (`anx_...`) yang disimpan terenkripsi lokal di Windows Anda.
   - **Salin Config MCP JSON** — menyalin konfigurasi siap tempel lengkap dengan URL & Bearer Token.

> **Keamanan:** Server hanya mendengarkan di `127.0.0.1` (komputer Anda sendiri). Jangan pernah membagikan Kunci API (`anx_...`) ke publik atau menyimpannya ke repository Git. Jika perlu mencabut akses lama, klik **Putar Ulang Kunci**.

---

## 2. Integrasi dengan Antigravity / Cursor / Windsurf

Agent berbasis MCP HTTP modern mendukung langsung URL MCP lokal + header `Authorization`.

### A. Cursor
Buka **Settings → MCP → Add new global MCP server** (atau edit `~/.cursor/mcp.json`), lalu tempel hasil **Salin Config MCP JSON** dari Arva Nexmus:

```json
{
  "mcpServers": {
    "arva-nexmus": {
      "url": "http://127.0.0.1:47821/mcp",
      "headers": {
        "Authorization": "Bearer anx_KUNCI_API_ANDA"
      }
    }
  }
}
```

### B. Antigravity
Tambahkan blok `arva-nexmus` yang sama pada konfigurasi MCP server di pengaturan Antigravity (`mcp_config.json`), lalu muat ulang daftar tools MCP.

---

## 3. Integrasi dengan Claude Desktop

Claude Desktop (versi yang mendukung remote HTTP MCP atau melalui bridge `mcp-remote`) dapat dihubungkan lewat `%APPDATA%\Claude\claude_desktop_config.json`:

### Opsi A — Native HTTP MCP (jika tersedia di versi Claude Desktop Anda)
```json
{
  "mcpServers": {
    "arva-nexmus": {
      "url": "http://127.0.0.1:47821/mcp",
      "headers": {
        "Authorization": "Bearer anx_KUNCI_API_ANDA"
      }
    }
  }
}
```

### Opsi B — Menggunakan `mcp-remote` (jika Claude Desktop Anda hanya mendukung stdio)
```json
{
  "mcpServers": {
    "arva-nexmus": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://127.0.0.1:47821/mcp",
        "--header",
        "Authorization: Bearer anx_KUNCI_API_ANDA"
      ]
    }
  }
}
```
Restart Claude Desktop setelah menyimpan konfigurasi.

---

## 4. Integrasi dengan ChatGPT (OpenAI Secure MCP Tunnel)

Untuk menghubungkan Arva Nexmus lokal ke **ChatGPT (Workspace/Team/Enterprise)** tanpa membuka port firewall ke internet publik, gunakan **OpenAI Secure MCP Tunnel** (`openai/tunnel-client`, koneksi *outbound-only*):

1. Pastikan **OpenAI Tunnel Client** (`tunnel-client.exe`) sudah terpasang (mis. di `C:\tools\tunnel-client`).
2. Buat **Tunnel ID** (`tunnel_...`) di **OpenAI Platform → Settings → Tunnels** dan buat **Restricted API Key** dengan izin khusus **`Tunnels: Read` + `Tunnels: Use`**.
3. Jalankan adapter MCP Streamable HTTP lokal + tunnel client di PC Windows Anda:
   - Jika menggunakan paket skrip lokal yang sudah disiapkan:
     ```powershell
     powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.nexmus-mcp-tunnel\start-nexmus-tunnel.ps1"
     ```
   - Adapter lokal menginjeksi Bearer Token Arva Nexmus dari penyimpanan terenkripsi Windows DPAPI hanya pada hop `127.0.0.1`, sehingga token Arva Nexmus tidak pernah dikirim ke OpenAI.
4. Di **ChatGPT → Settings → Connectors / Apps → Add MCP Server**, pilih **Connection: Tunnel** dan pilih Tunnel ID Anda.
5. Lakukan uji **read-only** terlebih dahulu dengan meminta ChatGPT memanggil `nexmus_status` dan `nexmus_employees`.

---

## 5. Integrasi dengan n8n / Automasi REST API (`/v1/*`)

Jika Anda memakai **n8n**, **Python**, atau skrip automasi lain, Anda dapat memanggil REST API lokal secara langsung:

| Endpoint | Method | Auth | Kegunaan |
|---|---|---|---|
| `/v1/health` | `GET` | Tidak perlu | Cek apakah API lokal aktif |
| `/v1/status` | `GET` | Bearer | Cek status VPS, akun Muse siap, kuota, dan worker aktif |
| `/v1/employees` | `GET` | Bearer | Daftar karyawan AI Muse (`@handle`, Soul Skill, memori) |
| `/v1/jobs` | `GET` | Bearer | Daftar tugas terbaru (`?status=&limit=30`) |
| `/v1/jobs` | `POST` | Bearer | Kirim tugas baru (dukung `request_id` anti-duplikat) |
| `/v1/jobs/:id` | `GET` | Bearer | Cek status & hasil tugas berdasarkan `NX-0001` atau `job_id` |
| `/v1/jobs/:id/cancel` | `POST` | Bearer | Batalkan tugas yang masih antre/berjalan |

### Contoh Node HTTP Request di n8n (Kirim Tugas)
- **Method:** `POST`
- **URL:** `http://127.0.0.1:47821/v1/jobs`
- **Headers:**
  - `Authorization`: `Bearer anx_KUNCI_API_ANDA`
  - `Content-Type`: `application/json`
- **Body (JSON):**
```json
{
  "request_id": "campaign-kopi-001",
  "account": "auto",
  "kind": "video",
  "prompt": "Buatkan video sinematik 5 detik cangkir kopi hangat di meja kayu pagi hari.",
  "autonomous": true
}
```
> **Tips Anti-Boros Kuota:** Selalu isi `request_id` yang unik per tugas. Jika workflow n8n melakukan retry dengan `request_id` yang sama, Arva Nexmus otomatis mengembalikan tugas yang sudah ada (`deduplicated: true`) tanpa memotong kuota dua kali.

---

## 6. Daftar 6 MCP Tools Arva Nexmus

| Tool | Sifat | Parameter Utama |
|---|---|---|
| `nexmus_status` | Read-Only | *(tanpa parameter)* |
| `nexmus_employees` | Read-Only | *(tanpa parameter)* |
| `nexmus_get_job` | Read-Only | `job_id` (mis. `NX-0001`), `wait_seconds` (opsional) |
| `nexmus_assign_task` | Eksekusi | `prompt` (wajib), `account` (`auto` / `@handle` / nama), `kind` (`chat`/`image`/`video`), `request_id`, `attachments` (path file lokal), `autonomous` (`true`/`false`), `wait_seconds` |
| `nexmus_cancel_job` | Eksekusi | `job_id` |
| `nexmus_extend_video` | Eksekusi | `media_id`, `directive`, `steps` (`1–4`), `account`, `request_id` |

### Contoh Prompt Siap Pakai di Agent AI
- **Cek status (Read-Only):**
  > *"Cek status Arva Nexmus lewat `nexmus_status` dan tampilkan daftar karyawan AI beserta `@handle` dan sisa kuotanya lewat `nexmus_employees`."*
- **Delegasi tugas otomatis ke akun kuota tertinggi:**
  > *"Gunakan `nexmus_assign_task` dengan `account: "auto"` dan `request_id: "promo-reels-01"` untuk membuat video produk 5 detik bertema minimalis."*
- **Perpanjang video Media Vault:**
  > *"Perpanjang klip video dengan `media_id` tersebut sebanyak 2 langkah menggunakan `nexmus_extend_video` dengan gerakan kamera perlahan ke kanan."*

---

## 7. Troubleshooting

| Gejala | Penyebab & Solusi |
|---|---|
| `Connection refused` ke `127.0.0.1:47821` | Pastikan Arva Nexmus Desktop sedang berjalan dan sakelar **API Lokal & MCP Bridge** dalam keadaan **Aktif**. |
| `401 Unauthorized` | Kunci API salah atau sudah diputar ulang. Salin ulang dari **Lisensi & Pengaturan → Atur API & MCP → Salin Kunci API**. |
| Tugas ditolak: *"Koneksi VPS belum aktif"* | Buka menu **Koneksi VPS** di Arva Nexmus Desktop lalu klik **Hubungkan**. |
| Port `47821` bentrok dengan aplikasi lain | Ubah angka Port di drawer **Atur API & MCP** (mis. ke `47825`), klik **Simpan & Terapkan**, lalu sesuaikan URL di Agent AI Anda. |
| Agent mengirim tugas ganda saat timeout | Pastikan Agent selalu menyertakan parameter `request_id` yang unik untuk setiap tugas. |
