/**
 * Arva Nexmus — Pure Node.js Multi-Page A4 PDF Generator (Zero External Dependencies)
 * Generates "SURAT BUKTI PERSETUJUAN PEMBELIAN & KETENTUAN LAYANAN" (UU ITE electronic agreement)
 * tailored to Arva Kreasi Digital / ARVA NEXMUS.
 */

const TERMS_VERSION = "17 Desember 2026";

function formatWib(iso) {
  try {
    const d = new Date(iso || Date.now());
    const datePart = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
    const timePart = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
    return `${datePart} pukul ${timePart.replace(":", ".")} WIB`;
  } catch {
    return String(iso || "—");
  }
}

function formatIdr(n) {
  return "Rp " + Number(n || 0).toLocaleString("id-ID");
}

function sanitizePdfText(str) {
  return String(str ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += " " + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

class SimplePdfDoc {
  constructor() {
    this.pages = [];
    this.current = [];
  }

  newPage() {
    if (this.current.length) this.pages.push(this.current.join("\n"));
    this.current = [];
  }

  rect(x, y, w, h, { fill = null, stroke = null, lineWidth = 0.7 } = {}) {
    const ops = [];
    ops.push("q");
    if (lineWidth) ops.push(`${lineWidth} w`);
    if (fill) ops.push(`${fill[0]} ${fill[1]} ${fill[2]} rg`);
    if (stroke) ops.push(`${stroke[0]} ${stroke[1]} ${stroke[2]} RG`);
    ops.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re`);
    if (fill && stroke) ops.push("B");
    else if (fill) ops.push("f");
    else if (stroke) ops.push("S");
    ops.push("Q");
    this.current.push(ops.join("\n"));
  }

  line(x1, y1, x2, y2, color = [0.85, 0.88, 0.92], lineWidth = 0.7) {
    this.current.push(
      `q ${lineWidth} w ${color[0]} ${color[1]} ${color[2]} RG ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S Q`
    );
  }

  text(x, y, str, { size = 10, font = "F1", color = [0.06, 0.09, 0.16] } = {}) {
    const safe = sanitizePdfText(str);
    this.current.push(
      `q ${color[0]} ${color[1]} ${color[2]} rg BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${safe}) Tj ET Q`
    );
  }

  paragraph(x, startY, str, { maxChars = 90, size = 9.5, leading = 13.5, font = "F1", color = [0.18, 0.23, 0.31] } = {}) {
    const lines = wrapText(str, maxChars);
    let y = startY;
    for (const ln of lines) {
      this.text(x, y, ln, { size, font, color });
      y -= leading;
    }
    return y;
  }

  build() {
    if (this.current.length) this.pages.push(this.current.join("\n"));
    const objects = [];
    const addObj = (body) => {
      objects.push(body);
      return objects.length;
    };

    const fontRegId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
    const fontMonoId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");

    const pageIds = [];
    const pagesPlaceholderIdx = objects.length;
    objects.push(""); // placeholder for /Pages
    const pagesObjId = pagesPlaceholderIdx + 1;

    for (const stream of this.pages) {
      const buf = Buffer.from(stream, "latin1");
      const contentId = addObj(`<< /Length ${buf.length} >>\nstream\n${stream}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontMonoId} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }

    objects[pagesPlaceholderIdx] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);

    let out = "%PDF-1.4\n";
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xrefPos = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objects.length + 1}\n`;
    out += "0000000000 65535 f \n";
    for (let i = 1; i < offsets.length; i++) {
      out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
}

function generateAgreementPdf(order) {
  const doc = new SimplePdfDoc();
  const NAVY = [0.043, 0.067, 0.125];
  const EMERALD = [0.016, 0.47, 0.34];
  const BLUE = [0.145, 0.388, 0.922];
  const SLATE = [0.35, 0.42, 0.51];
  const DARK = [0.06, 0.09, 0.16];
  const LIGHT_BG = [0.97, 0.98, 0.99];
  const BORDER = [0.87, 0.90, 0.94];

  const agRef = order.agreementRef || `AGR-${order.orderCode}`;
  const agreedWib = formatWib(order.agreedAt || order.createdAt);
  const termsVer = order.termsVersion || TERMS_VERSION;
  const buyerName = order.userName || "Pelanggan Arva Nexmus";
  const buyerEmail = order.userEmail || "—";
  const buyerPhone = order.userPhone || "—";
  const buyerIp = order.buyerIp || "—";
  const buyerUa = order.buyerUserAgent || "—";
  const uniqueCode = Number(order.uniqueCode || 0);
  const totalPay = Number(order.payableAmount || order.totalAmount || 0);
  const statusLabel =
    order.status === "paid"
      ? "Lunas - Lisensi Aktif"
      : order.status === "awaiting_verification"
        ? "Menunggu Verifikasi Admin"
        : order.status === "rejected"
          ? "Ditolak"
          : "Menunggu Pembayaran";

  const drawFooter = (pageNum, totalPages) => {
    doc.line(42, 46, 553, 46, BORDER, 0.6);
    doc.text(42, 32, "Dokumen elektronik sah sesuai UU ITE tanpa tanda tangan basah - nexmus.arvakreasidigital.tech", {
      size: 7.5,
      color: SLATE,
    });
    doc.text(490, 32, `Halaman ${pageNum} dari ${totalPages}`, { size: 7.5, font: "F2", color: SLATE });
  };

  // ==================== PAGE 1 ====================
  // Top Brand Header
  doc.rect(42, 790, 12, 12, { fill: BLUE });
  doc.text(60, 792, "ARVA NEXMUS", { size: 13, font: "F2", color: NAVY });
  doc.text(42, 777, "Bustanul Arifin (Arva Kreasi Digital)", { size: 9, font: "F2", color: DARK });
  doc.text(42, 765, "Indonesia | https://nexmus.arvakreasidigital.tech", { size: 8, color: SLATE });

  // Verified Pill & Reference
  doc.rect(368, 786, 185, 19, { fill: [0.89, 0.99, 0.95], stroke: EMERALD, lineWidth: 0.8 });
  doc.text(382, 792, "SAH - DISETUJUI SECARA ELEKTRONIK", { size: 7.5, font: "F2", color: EMERALD });
  doc.text(368, 773, `No. Referensi   : ${agRef}`, { size: 8, font: "F2", color: DARK });
  doc.text(368, 761, `Versi Ketentuan : ${termsVer}`, { size: 8, color: SLATE });

  doc.line(42, 750, 553, 750, BORDER, 0.8);

  // Document Title
  doc.text(104, 728, "SURAT BUKTI PERSETUJUAN PEMBELIAN & KETENTUAN LAYANAN", { size: 12, font: "F2", color: NAVY });
  doc.text(132, 713, "Dokumen perjanjian elektronik antara Penyelenggara (Bustanul Arifin (Arva Kreasi Digital)) dan Pembeli.", {
    size: 8.5,
    color: SLATE,
  });

  // Section 1: Identity & Audit Trail
  doc.rect(42, 686, 4, 12, { fill: BLUE });
  doc.text(52, 688, "1. IDENTITAS PEMBELI & JEJAK PERSETUJUAN ELEKTRONIK", { size: 9.5, font: "F2", color: NAVY });

  doc.rect(42, 554, 511, 124, { fill: LIGHT_BG, stroke: BORDER });
  doc.text(54, 662, "Nama Lengkap", { size: 8, color: SLATE });
  doc.text(54, 649, buyerName, { size: 9.5, font: "F2", color: DARK });
  doc.text(300, 662, "Email Terdaftar", { size: 8, color: SLATE });
  doc.text(300, 649, buyerEmail, { size: 9.5, font: "F2", color: DARK });

  doc.text(54, 628, "Nomor WhatsApp", { size: 8, color: SLATE });
  doc.text(54, 615, buyerPhone, { size: 9.5, font: "F2", color: DARK });
  doc.text(300, 628, "Waktu Persetujuan", { size: 8, color: SLATE });
  doc.text(300, 615, agreedWib, { size: 9, font: "F2", color: DARK });

  doc.text(54, 594, "Alamat IP Pembeli", { size: 8, color: SLATE });
  doc.text(54, 581, buyerIp, { size: 9, font: "F3", color: DARK });
  doc.text(300, 594, "Versi Ketentuan", { size: 8, color: SLATE });
  doc.text(300, 581, termsVer, { size: 9, font: "F2", color: DARK });

  doc.text(54, 566, `Perangkat / Browser: ${String(buyerUa).slice(0, 88)}`, { size: 7.5, font: "F3", color: SLATE });

  // Section 2: Transaction Summary Table
  doc.rect(42, 526, 4, 12, { fill: BLUE });
  doc.text(52, 528, "2. RINCIAN TRANSAKSI PEMBELIAN", { size: 9.5, font: "F2", color: NAVY });

  const rows = [
    ["Kode Pesanan", order.orderCode],
    ["Tanggal Transaksi Dibuat", agreedWib],
    ["Produk & Paket", `${order.planName} (x${order.quantity || 1} Lisensi)`],
    ["Masa Berlaku", "Lifetime (Sekali Bayar)"],
    ["Harga Dasar + Kode Unik", `${formatIdr(order.totalAmount)} + Kode Unik Rp ${uniqueCode}`],
    ["Total Pembayaran", formatIdr(totalPay)],
    ["Status Pesanan", statusLabel],
    ["Metode Persetujuan", "Centang wajib saat checkout resmi di nexmus.arvakreasidigital.tech"],
  ];

  let ry = 498;
  const rowH = 22;
  for (let i = 0; i < rows.length; i++) {
    const isTotal = rows[i][0] === "Total Pembayaran";
    doc.rect(42, ry, 175, rowH, { fill: LIGHT_BG, stroke: BORDER, lineWidth: 0.5 });
    doc.rect(217, ry, 336, rowH, { fill: isTotal ? [0.94, 0.97, 1.0] : [1, 1, 1], stroke: BORDER, lineWidth: 0.5 });
    doc.text(50, ry + 7, rows[i][0], { size: 8.5, color: SLATE });
    doc.text(226, ry + 7, rows[i][1], { size: isTotal ? 10 : 8.5, font: isTotal ? "F2" : "F1", color: isTotal ? NAVY : DARK });
    ry -= rowH;
  }

  // Section 3: Buyer Consent Statement
  const sec3Y = ry - 12;
  doc.rect(42, sec3Y, 4, 12, { fill: BLUE });
  doc.text(52, sec3Y + 2, "3. PERNYATAAN PERSETUJUAN PEMBELI", { size: 9.5, font: "F2", color: NAVY });

  doc.rect(42, sec3Y - 128, 511, 120, { fill: [0.99, 0.98, 0.92], stroke: [0.92, 0.84, 0.56] });
  let py = sec3Y - 24;
  doc.text(54, py, `Dengan ini saya (${buyerName} / ${buyerEmail}) menyatakan secara sadar dan tanpa paksaan bahwa:`, {
    size: 8.5,
    font: "F2",
    color: DARK,
  });
  py -= 16;
  const statements = [
    `1. Saya telah membaca, memahami, dan menyetujui seluruh isi Syarat & Ketentuan, Kebijakan Privasi, dan Kebijakan Penggunaan Arva Nexmus oleh Bustanul Arifin (Arva Kreasi Digital) (berlaku ${termsVer}).`,
    "2. Saya memahami bahwa Arva Nexmus adalah perangkat lunak independen dan bukan aplikasi resmi/afiliasi Meta atau layanan pihak ketiga mana pun.",
    "3. Saya berkomitmen hanya mengelola akun serta server (VPS) yang saya miliki secara sah atau memiliki izin pengelolaan resmi, serta mematuhi hukum Republik Indonesia.",
    "4. Pengesahan elektronik kedua belah pihak tercantum pada bagian akhir dokumen ini dan sah sesuai UU ITE.",
  ];
  for (const st of statements) {
    py = doc.paragraph(54, py, st, { maxChars: 96, size: 8.2, leading: 11.5, color: DARK }) - 4;
  }

  drawFooter(1, 3);

  // ==================== PAGE 2 ====================
  doc.newPage();
  doc.text(42, 804, "Arva Nexmus — Bustanul Arifin (Arva Kreasi Digital) - Syarat & Ketentuan Layanan", { size: 8.5, font: "F2", color: NAVY });
  doc.text(430, 804, `Kode Order: ${order.orderCode}`, { size: 8, font: "F3", color: SLATE });
  doc.line(42, 796, 553, 796, BORDER, 0.6);

  doc.rect(42, 772, 4, 12, { fill: BLUE });
  doc.text(52, 774, `4. SYARAT & KETENTUAN LAYANAN LENGKAP (BERLAKU ${termsVer.toUpperCase()})`, {
    size: 9.5,
    font: "F2",
    color: NAVY,
  });

  let y2 = 750;
  const sectionsP2 = [
    [
      "1. Penyelenggara",
      "Arva Nexmus (nexmus.arvakreasidigital.tech) adalah perangkat lunak manajemen workspace dan koneksi yang dikembangkan serta dikelola secara independen oleh Bustanul Arifin (Arva Kreasi Digital). Produk ini tidak berafiliasi, tidak disponsori, dan bukan aplikasi resmi dari Meta, Muse, atau pihak ketiga mana pun.",
    ],
    [
      "2. Akun & Lisensi Perangkat",
      "Setiap lisensi Lifetime terikat pada Hardware ID perangkat (PC Windows dan/atau HP Android sesuai paket yang dipilih). Satu akun member untuk satu pembeli dan dilarang diperjualbelikan kembali atau dibagikan secara tidak sah tanpa izin tertulis dari Bustanul Arifin (Arva Kreasi Digital).",
    ],
    [
      "3. Pembayaran & Pengembalian Dana",
      "Pembayaran dilakukan dalam Rupiah sesuai nominal beserta kode unik yang tertera. Pesanan diproses setelah pembayaran diverifikasi oleh administrator. Pengiriman bukti transfer palsu akan mengakibatkan pembatalan pesanan dan pemblokiran akun. Lisensi digital yang sudah diterbitkan dan diaktifkan bersifat non-refundable, kecuali terjadi kendala aktivasi dari sisi sistem kami yang akan ditinjau dalam 7 hari kerja.",
    ],
    [
      "4. Tanggung Jawab Penggunaan & Infrastruktur",
      "Pengguna bertanggung jawab penuh atas akun, data, dan server (VPS) pihak ketiga yang dihubungkan ke aplikasi. Pengguna wajib memastikan seluruh akun dan server yang dikelola dimiliki secara sah atau telah mendapat izin resmi.",
    ],
    [
      "5. Hak Kekayaan Intelektual",
      "Merek Arva Nexmus, logo, desain antarmuka, kode sumber, serta materi bonus eksklusif adalah milik Bustanul Arifin (Arva Kreasi Digital). Pengguna dilarang menyalin, mendistribusikan ulang, atau merekayasa balik aplikasi tanpa izin tertulis.",
    ],
    [
      "6. Penangguhan & Batasan Tanggung Jawab",
      "Bustanul Arifin (Arva Kreasi Digital) berhak menangguhkan lisensi atau akun apabila ditemukan pelanggaran Syarat & Ketentuan, penyalahgunaan sistem, atau pelanggaran hukum yang berlaku. Layanan disediakan sebagaimana adanya dan kami tidak menjamin hasil finansial tertentu maupun perubahan kebijakan dari platform pihak ketiga.",
    ],
    [
      "7. Hukum yang Berlaku",
      "Syarat & Ketentuan ini tunduk pada hukum Negara Republik Indonesia. Segala perselisihan diselesaikan terlebih dahulu secara musyawarah untuk mufakat dalam 30 hari kalender.",
    ],
  ];

  for (const [heading, body] of sectionsP2) {
    doc.text(42, y2, heading, { size: 9.5, font: "F2", color: NAVY });
    y2 -= 13;
    y2 = doc.paragraph(42, y2, body, { maxChars: 100, size: 8.6, leading: 12.2, color: DARK }) - 10;
  }

  drawFooter(2, 3);

  // ==================== PAGE 3 ====================
  doc.newPage();
  doc.text(42, 804, "Arva Nexmus — Bustanul Arifin (Arva Kreasi Digital) - Kebijakan Penggunaan & Pengesahan", { size: 8.5, font: "F2", color: NAVY });
  doc.text(430, 804, `Kode Order: ${order.orderCode}`, { size: 8, font: "F3", color: SLATE });
  doc.line(42, 796, 553, 796, BORDER, 0.6);

  doc.rect(42, 772, 4, 12, { fill: BLUE });
  doc.text(52, 774, "5. KEBIJAKAN PENGGUNAAN LAYANAN (ACCEPTABLE USE POLICY)", { size: 9.5, font: "F2", color: NAVY });

  let y3 = 750;
  const aupItems = [
    "- Dilarang menggunakan aplikasi untuk aktivitas yang melanggar hukum Republik Indonesia, penipuan, phishing, spam massal, perjudian online, pornografi, SARA, atau pelanggaran privasi pihak lain.",
    "- Dilarang menggunakan aplikasi untuk mengakses akun atau server pihak lain tanpa otorisasi yang sah.",
    "- Dilarang mencoba meretas, membypass sistem lisensi, memodifikasi binary, atau mendistribusikan ulang file aplikasi (.exe / .apk) dan materi bonus secara ilegal.",
    "- Pelanggaran terhadap kebijakan ini dapat dikenakan pencabutan lisensi dan pemblokiran akun permanen tanpa pengembalian dana.",
  ];
  for (const item of aupItems) {
    y3 = doc.paragraph(42, y3, item, { maxChars: 100, size: 8.8, leading: 12.8, color: DARK }) - 8;
  }

  // Section 6: Electronic Execution Boxes
  y3 -= 24;
  doc.rect(42, y3, 4, 12, { fill: BLUE });
  doc.text(52, y3 + 2, "6. PENGESAHAN & PERSETUJUAN PARA PIHAK", { size: 9.5, font: "F2", color: NAVY });

  y3 -= 18;
  y3 = doc.paragraph(
    42,
    y3,
    "Dokumen ini disetujui dan mengikat kedua belah pihak secara elektronik sesuai ketentuan Undang-Undang Informasi dan Transaksi Elektronik (UU ITE):",
    { maxChars: 100, size: 8.8, leading: 12.5, color: SLATE }
  );

  const boxTop = y3 - 10;
  const boxH = 128;
  const boxY = boxTop - boxH;

  // Box 1: Provider
  doc.rect(42, boxY, 246, boxH, { fill: LIGHT_BG, stroke: BORDER });
  doc.text(54, boxTop - 20, "PIHAK PERTAMA (PENYELENGGARA)", { size: 8, font: "F2", color: NAVY });
  doc.text(54, boxTop - 32, "Pengelola Arva Nexmus", { size: 7.8, color: SLATE });
  doc.rect(54, boxTop - 62, 222, 20, { fill: NAVY });
  doc.text(104, boxTop - 55, "DISAHKAN OLEH SISTEM", { size: 8, font: "F2", color: [1, 1, 1] });
  doc.text(54, boxTop - 80, "Bustanul Arifin (Arva Kreasi Digital)", { size: 8.5, font: "F2", color: DARK });
  doc.text(54, boxTop - 93, "https://nexmus.arvakreasidigital.tech", { size: 7.8, color: SLATE });
  doc.text(54, boxTop - 114, `Ref: ${agRef}`, { size: 7.5, font: "F3", color: SLATE });

  // Box 2: Buyer
  doc.rect(307, boxY, 246, boxH, { fill: [0.94, 0.99, 0.97], stroke: EMERALD });
  doc.text(319, boxTop - 20, "PIHAK KEDUA (PEMBELI / PENGGUNA)", { size: 8, font: "F2", color: EMERALD });
  doc.text(319, boxTop - 32, "Pemegang Akun & Pemesan Lisensi", { size: 7.8, color: SLATE });
  doc.rect(319, boxTop - 62, 222, 20, { fill: EMERALD });
  doc.text(358, boxTop - 55, "DISETUJUI SECARA ELEKTRONIK", { size: 8, font: "F2", color: [1, 1, 1] });
  doc.text(319, boxTop - 80, buyerName.slice(0, 34), { size: 8.5, font: "F2", color: DARK });
  doc.text(319, boxTop - 93, buyerEmail.slice(0, 38), { size: 7.8, color: SLATE });
  doc.text(319, boxTop - 114, `IP ${buyerIp} | ${agreedWib.slice(0, 22)}`, { size: 7.3, font: "F3", color: SLATE });

  drawFooter(3, 3);
  return doc.build();
}

module.exports = {
  TERMS_VERSION,
  generateAgreementPdf,
};
