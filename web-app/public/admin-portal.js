/* =====================================================================
   ARVA NEXMUS — ADMINISTRASI (PESANAN MASUK & PENGATURAN PORTAL)
   Production client wired to real backend APIs.
   ===================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);

  const adminState = {
    isAdmin: false,
    bootstrapped: false,
    // Orders list state
    orders: [],
    summary: { review: 0, wait: 0, issued: 0, follow: 0, rejected: 0, total: 0, pendingReviewBadge: 0 },
    syncedAt: null,
    loadingOrders: false,
    filters: { status: "all", q: "", product: "all", period: "all" },
    searchTimer: null,
    // Active drawer state
    activeOrder: null,
    lastFocusEl: null,
    busyAction: false,
    // Portal config state
    portalConfig: null,
    activePortalTab: "payment",
    portalDirty: false,
    portalDraft: {},
  };

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatIdr(n) {
    return "Rp " + Math.round(Number(n || 0)).toLocaleString("id-ID");
  }

  function formatWib(iso, short = false) {
    if (!iso) return "Belum tersedia";
    try {
      const d = new Date(iso);
      const opts = short
        ? { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }
        : { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" };
      return new Intl.DateTimeFormat("id-ID", opts).format(d) + " WIB";
    } catch {
      return "Belum tersedia";
    }
  }

  function initials(name) {
    const parts = String(name || "P").trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "P";
  }

  function showToast(msg, type = "info") {
    if (typeof window.toast === "function") {
      window.toast(msg, type);
      return;
    }
    const box = $("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add("toast-out");
      setTimeout(() => el.remove(), 180);
    }, 3400);
  }

  async function apiAdmin(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    if (res.status === 401) {
      window.location.href = "/login";
      throw new Error("Sesi berakhir. Silakan login kembali.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.message || `Permintaan gagal (${res.status})`);
      err.status = res.status;
      err.code = data.code || "";
      err.data = data;
      throw err;
    }
    return data;
  }

  // ==================== STATUS HELPERS ====================

  function paymentStatusPill(paymentStatus) {
    const map = {
      submitted: ["Perlu ditinjau", "admin-stat-blue"],
      unpaid: ["Menunggu bayar", "admin-stat-amber"],
      verified: ["Terverifikasi", "admin-stat-green"],
      needs_followup: ["Perlu tindak lanjut", "admin-stat-amber"],
      rejected: ["Ditolak", "admin-stat-red"],
    };
    const [label, cls] = map[paymentStatus] || ["Menunggu bayar", "admin-stat-gray"];
    return `<span class="admin-stat ${cls}">${label}</span>`;
  }

  function licenseStatusHtml(issuanceStatus, issuedCount, qty) {
    if (issuanceStatus === "issued") {
      return `<strong class="admin-lic-ok">Terbit (${issuedCount}/${qty})</strong>`;
    }
    if (issuanceStatus === "partial") {
      return `<strong class="admin-lic-warn">${issuedCount}/${qty} terbit</strong>`;
    }
    if (issuanceStatus === "failed") {
      return `<strong class="admin-lic-warn">Gagal terbit (0/${qty})</strong>`;
    }
    return `<span class="admin-sub-text">Belum terbit</span>`;
  }

  function planShortLabel(orderOrBool) {
    if (orderOrBool && typeof orderOrBool === "object") {
      if (orderOrBool.orderType === "android_upgrade") return "Upgrade Android";
      return orderOrBool.includeAndroid ? "Desktop + Android" : "Desktop Windows";
    }
    return orderOrBool ? "Desktop + Android" : "Desktop Windows";
  }

  function actionMeta(order) {
    if (order.group === "review") {
      return { label: "Tinjau", aria: `Tinjau pembayaran ${order.orderCode}`, cls: "btn btn-primary btn-sm admin-row-btn" };
    }
    if (order.paymentStatus === "verified" && (order.issuanceStatus === "partial" || order.issuanceStatus === "failed")) {
      return { label: "Periksa", aria: `Periksa penerbitan ${order.orderCode}`, cls: "btn btn-primary btn-sm admin-row-btn" };
    }
    if (order.group === "follow") {
      return { label: "Tindak lanjut", aria: `Tindak lanjut ${order.orderCode}`, cls: "btn btn-secondary btn-sm admin-row-btn" };
    }
    return { label: "Detail", aria: `Lihat detail ${order.orderCode}`, cls: "btn btn-ghost btn-sm admin-row-btn" };
  }

  function activityLabel(action) {
    const map = {
      order_created: "Pesanan dibuat",
      proof_submitted: "Bukti transfer dikirim",
      payment_confirmed_by_customer: "Konfirmasi transfer dikirim",
      payment_verified: "Pembayaran diverifikasi",
      payment_reconciled_manual: "Rekonsiliasi manual disetujui",
      licenses_issued: "Penerbitan lisensi",
      licenses_retry_issued: "Penerbitan sisa lisensi",
      marked_needs_followup: "Ditandai perlu tindak lanjut",
      order_rejected: "Pesanan ditolak",
      scalev_fulfilled: "Pembayaran Scalev terkonfirmasi",
    };
    return map[action] || action || "Aktivitas";
  }

  // ==================== PESANAN MASUK ====================

  const KPI_DEFS = [
    {
      key: "review",
      label: "Perlu ditinjau",
      tone: "blue",
      icon: '<path d="M5 3h14v18H5zM8 12l3 3 5-6"/>',
    },
    {
      key: "wait",
      label: "Menunggu pembayaran",
      tone: "amber",
      icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    },
    {
      key: "issued",
      label: "Lisensi terbit",
      tone: "green",
      icon: '<circle cx="8" cy="15" r="4"/><path d="m21 3-9.5 9.5M16 8l3 3"/>',
    },
    {
      key: "follow",
      label: "Perlu tindak lanjut",
      tone: "red",
      icon: '<path d="M12 3 2 21h20ZM12 10v4m0 3h.01"/>',
    },
  ];

  function renderOrdersKpis() {
    const wrap = $("adminOrdersKpis");
    if (!wrap) return;
    const s = adminState.summary || {};
    const activeStatus = adminState.filters.status;

    wrap.innerHTML = KPI_DEFS.map((k) => {
      const count = Number(s[k.key] || 0);
      const pressed = activeStatus === k.key;
      return `
        <button
          type="button"
          class="admin-kpi-card ${k.key === "review" ? "is-priority" : ""}"
          data-kpi-filter="${k.key}"
          aria-pressed="${pressed}"
        >
          <div class="admin-kpi-copy">
            <strong>${k.label}</strong>
            <b class="admin-kpi-num">${count}</b>
          </div>
          <em class="admin-kpi-ico tone-${k.tone}" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${k.icon}</svg>
          </em>
        </button>`;
    }).join("");

    // Sidebar badge strictly reflects pending review queue only
    const badge = $("navPendingOrdersCount");
    if (badge) {
      const n = Number(s.pendingReviewBadge ?? s.review ?? 0);
      badge.textContent = String(n);
      badge.classList.toggle("is-zero", n === 0);
    }
  }

  function renderOrdersTable() {
    const tbody = $("adminOrdersTableBody");
    const tableWrap = $("adminOrdersTableWrap");
    const emptyEl = $("adminOrdersEmpty");
    const noMatchEl = $("adminOrdersNoMatch");
    const countEl = $("adminOrdersCountSummary");
    const syncEl = $("adminOrdersSyncedAt");
    const capEl = $("adminOrdersCaption");

    if (!tbody) return;

    const orders = adminState.orders || [];
    const s = adminState.summary || {};
    const hasFilter =
      adminState.filters.status !== "all" ||
      adminState.filters.product !== "all" ||
      adminState.filters.period !== "all" ||
      Boolean(adminState.filters.q);

    renderOrdersKpis();

    if (capEl) {
      const scopeParts = [];
      if (adminState.filters.status !== "all") {
        const lbl = KPI_DEFS.find((k) => k.key === adminState.filters.status)?.label || adminState.filters.status;
        scopeParts.push(`Status: ${lbl}`);
      }
      if (adminState.filters.product !== "all") {
        scopeParts.push(adminState.filters.product === "bundle" ? "Paket Desktop + Android" : "Paket Desktop Windows");
      }
      if (adminState.filters.period !== "all") {
        const pMap = { today: "Hari ini", "7d": "7 hari terakhir", "30d": "30 hari terakhir" };
        scopeParts.push(pMap[adminState.filters.period] || adminState.filters.period);
      }
      capEl.textContent = scopeParts.length
        ? `Filter aktif: ${scopeParts.join(" · ")} · Antrean perlu ditinjau diurutkan dari yang paling lama menunggu.`
        : "Jumlah di kartu menghitung pesanan unik sesuai pencarian, paket, dan periode.";
    }

    if (syncEl) {
      syncEl.textContent = adminState.syncedAt
        ? `Diperbarui ${formatWib(adminState.syncedAt, true)}`
        : "Waktu Indonesia Barat (WIB)";
    }

    if (orders.length === 0) {
      tableWrap?.classList.add("hidden");
      if (hasFilter || Number(s.total || 0) > 0) {
        emptyEl?.classList.add("hidden");
        noMatchEl?.classList.remove("hidden");
      } else {
        noMatchEl?.classList.add("hidden");
        emptyEl?.classList.remove("hidden");
      }
      if (countEl) countEl.textContent = `0 dari ${Number(s.total || 0)} pesanan`;
      return;
    }

    emptyEl?.classList.add("hidden");
    noMatchEl?.classList.add("hidden");
    tableWrap?.classList.remove("hidden");

    tbody.innerHTML = orders
      .map((o) => {
        const act = actionMeta(o);
        const contactHint = o.customerEmailMasked || o.customerPhoneMasked || "Kontak belum tercatat";
        const senderDiff =
          o.paymentSender && o.paymentSender.toLowerCase() !== (o.customerName || "").toLowerCase()
            ? `<small class="admin-sender-diff">Pengirim: ${esc(o.paymentSender)}</small>`
            : "";
        const dupBadge =
          o.duplicateRefCount > 0 ? `<span class="admin-mini-warn" title="Referensi sama ditemukan di pesanan lain">Ref ganda</span>` : "";

        return `
          <tr>
            <td class="admin-col-order">
              <div class="admin-order-code">${esc(o.orderCode)} ${dupBadge}</div>
              <small class="admin-sub-text">${formatWib(o.createdAt, true)}</small>
            </td>
            <td class="admin-col-client">
              <strong>${esc(o.customerName)}</strong>
              <small class="admin-sub-text">${esc(contactHint)}</small>
              ${senderDiff}
            </td>
            <td class="admin-col-plan">
              <span>${planShortLabel(o)}</span>
              <small class="admin-sub-text">${
                o.orderType === "android_upgrade"
                  ? `Add-on · ${esc(o.targetLicenseKeyMasked || "Lisensi lama")}`
                  : `${o.quantity} lisensi`
              }</small>
            </td>
            <td class="admin-col-cash text-right">
              <strong>${formatIdr(o.payableAmount)}</strong>
              ${o.uniqueCode ? `<small class="admin-sub-text">Kode unik +${o.uniqueCode}</small>` : ""}
            </td>
            <td class="admin-col-pay">${paymentStatusPill(o.paymentStatus)}</td>
            <td class="admin-col-lic">${licenseStatusHtml(o.issuanceStatus, o.issuedCount, o.quantity)}</td>
            <td class="admin-col-act text-right">
              <button
                type="button"
                class="${act.cls}"
                data-inspect-order="${esc(o.id)}"
                aria-label="${esc(act.aria)}"
              >${act.label}</button>
            </td>
          </tr>`;
      })
      .join("");

    if (countEl) {
      countEl.textContent = `Menampilkan ${orders.length} dari ${Number(s.total || orders.length)} pesanan`;
    }
  }

  async function loadAdminOrders(silent = false) {
    if (!adminState.isAdmin) return;
    const loadingEl = $("adminOrdersLoading");
    const errEl = $("adminOrdersError");
    const tableWrap = $("adminOrdersTableWrap");
    const btnRefresh = $("btnRefreshAdminOrders");

    if (!silent) {
      adminState.loadingOrders = true;
      loadingEl?.classList.remove("hidden");
      errEl?.classList.add("hidden");
      if (btnRefresh) btnRefresh.disabled = true;
    }

    const params = new URLSearchParams();
    if (adminState.filters.status !== "all") params.set("status", adminState.filters.status);
    if (adminState.filters.q) params.set("q", adminState.filters.q);
    if (adminState.filters.product !== "all") params.set("product", adminState.filters.product);
    if (adminState.filters.period !== "all") params.set("period", adminState.filters.period);

    try {
      const data = await apiAdmin(`/api/admin/orders?${params.toString()}`);
      adminState.orders = data.orders || [];
      adminState.summary = data.summary || adminState.summary;
      adminState.syncedAt = data.syncedAt || new Date().toISOString();
      errEl?.classList.add("hidden");
      renderOrdersTable();
    } catch (err) {
      if (!silent) {
        tableWrap?.classList.add("hidden");
        errEl?.classList.remove("hidden");
        if ($("adminOrdersErrorText")) {
          $("adminOrdersErrorText").textContent = err.message || "Gagal memuat data pesanan.";
        }
      }
    } finally {
      adminState.loadingOrders = false;
      loadingEl?.classList.add("hidden");
      if (btnRefresh) btnRefresh.disabled = false;
    }
  }

  function clearAllOrderFilters() {
    adminState.filters = { status: "all", q: "", product: "all", period: "all" };
    if ($("adminOrderSearch")) $("adminOrderSearch").value = "";
    if ($("adminOrderStatus")) $("adminOrderStatus").value = "all";
    if ($("adminOrderProduct")) $("adminOrderProduct").value = "all";
    if ($("adminOrderPeriod")) $("adminOrderPeriod").value = "all";
    void loadAdminOrders();
  }

  // ==================== REVIEW DRAWER ====================

  function openReviewDrawer(title, bodyHtml, triggerEl = null) {
    if (triggerEl) adminState.lastFocusEl = triggerEl;
    const backdrop = $("adminReviewDrawerBackdrop");
    const titleEl = $("adminReviewDrawerTitle");
    const bodyEl = $("adminReviewDrawerBody");
    if (!backdrop || !bodyEl) return;

    if (titleEl) titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    bodyEl.scrollTop = 0;

    setTimeout(() => {
      $("btnCloseAdminReviewDrawer")?.focus();
    }, 30);
  }

  function closeReviewDrawer() {
    const backdrop = $("adminReviewDrawerBackdrop");
    if (!backdrop || backdrop.classList.contains("hidden")) return;
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
    if (adminState.lastFocusEl && typeof adminState.lastFocusEl.focus === "function") {
      try {
        adminState.lastFocusEl.focus();
      } catch {
        /* ignore */
      }
    }
    adminState.lastFocusEl = null;
  }

  async function inspectOrder(orderId, triggerEl = null) {
    openReviewDrawer(
      "Memuat detail pesanan…",
      `<div class="admin-state-box"><div class="admin-spinner" aria-hidden="true"></div><p>Mengambil data pesanan dari server…</p></div>`,
      triggerEl
    );
    try {
      const res = await apiAdmin(`/api/admin/orders/${encodeURIComponent(orderId)}`);
      adminState.activeOrder = res.order;
      renderOrderDetailInDrawer(res.order);
    } catch (err) {
      openReviewDrawer(
        "Gagal memuat pesanan",
        `<div class="admin-callout admin-callout-red">${esc(err.message)}</div>
         <button type="button" class="btn btn-secondary btn-block" id="btnDrawerCloseErr">Tutup</button>`
      );
      $("btnDrawerCloseErr")?.addEventListener("click", closeReviewDrawer);
    }
  }

  function dataRow(label, valHtml) {
    return `<div class="admin-data-row"><span>${label}</span><b>${valHtml}</b></div>`;
  }

  function renderOrderDetailInDrawer(o) {
    const payable = Number(o.amounts?.payableAmount || 0);
    const baseAmt = Number(o.amounts?.baseAmount || payable);
    const uniqueCode = o.amounts?.uniqueCode;
    const defaultReceived = o.amounts?.receivedAmount !== null && o.amounts?.receivedAmount !== undefined ? o.amounts.receivedAmount : payable;

    const dupWarning =
      o.duplicateRefs && o.duplicateRefs.length > 0
        ? `<div class="admin-callout admin-callout-red">
            <strong>Peringatan referensi ganda:</strong> Referensi yang sama tercatat pada pesanan ${o.duplicateRefs.map(esc).join(", ")}. Pastikan tidak memverifikasi transfer yang sama dua kali.
           </div>`
        : "";

    const dest = o.payment?.destination;
    const destText =
      dest && (dest.bankName || dest.accountNumber)
        ? `${esc(dest.bankName || "—")} · ${esc(dest.accountNumber || "—")} (${esc(dest.accountHolder || "—")})`
        : "Mengikuti pengaturan saat transaksi";

    const proofBlock = o.payment?.hasProof
      ? `<div class="admin-proof-box">
           <img src="${esc(o.payment.proofUrl)}" alt="Bukti transfer ${esc(o.orderCode)}" class="admin-proof-img" loading="lazy" />
           <a href="${esc(o.payment.proofUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Buka bukti di tab baru</a>
         </div>`
      : `<div class="admin-callout admin-callout-neutral">Belum ada gambar bukti transfer yang diunggah pelanggan.</div>`;

    let decisionSection = "";

    // 1. Submitted / Needs Follow-up -> Standard verification & review flow
    if (o.allowedActions?.canVerifySubmitted) {
      decisionSection = `
        <div class="admin-decision-box">
          <h3>Pemeriksaan mutasi &amp; keputusan</h3>
          <p class="admin-sub-text">Cocokkan nominal dan referensi pada mutasi bank asli Anda sebelum menyetujui.</p>

          <div class="admin-compare-grid">
            <div class="admin-compare-card">
              <span>Tagihan akhir</span>
              <strong>${formatIdr(payable)}</strong>
            </div>
            <div class="admin-compare-card">
              <label for="drawerReceivedInput">Dana masuk di mutasi (Rp)</label>
              <input id="drawerReceivedInput" class="input" type="number" min="0" step="1" value="${defaultReceived}" />
            </div>
          </div>

          <div id="drawerMatchStatus" class="admin-callout admin-callout-green">Nominal cocok dengan tagihan akhir.</div>

          <div class="field" style="margin-top:12px;">
            <label for="drawerBankRef">Referensi mutasi bank (opsional)</label>
            <input id="drawerBankRef" class="input" type="text" value="${esc(o.bankReference || "")}" placeholder="Contoh: TRF-20261217-8812" autocomplete="off" />
          </div>

          <div class="field" style="margin-top:10px;">
            <label for="drawerInternalNote">Catatan internal admin (tidak tampil ke pelanggan)</label>
            <input id="drawerInternalNote" class="input" type="text" value="${esc(o.internalNote || "")}" placeholder="Catatan singkat untuk tim admin" autocomplete="off" />
          </div>

          <label class="admin-check-label">
            <input type="checkbox" id="drawerReconcileCheck" />
            <span>Saya sudah mencocokkan pengirim, rekening penerima, dan nominal pada mutasi bank asli.</span>
          </label>

          <div class="admin-drawer-actions">
            <button type="button" class="btn btn-primary btn-block" id="btnDrawerProceedVerify" disabled>
              Tinjau keputusan verifikasi
            </button>
            <button type="button" class="btn btn-secondary btn-block" id="btnDrawerOpenFollowup">
              Minta perbaikan / tindak lanjut
            </button>
            <button type="button" class="btn btn-danger-outline btn-block" id="btnDrawerOpenReject">
              Tolak pesanan
            </button>
          </div>
        </div>`;
    }
    // 2. Unpaid -> Read-only + separate manual reconciliation path
    else if (o.allowedActions?.canManualReconcile) {
      decisionSection = `
        <div class="admin-callout admin-callout-amber">
          Dana masuk belum dikonfirmasi oleh pelanggan. Lisensi belum dapat diterbitkan sebelum bukti atau referensi mutasi yang cocok dicatat.
        </div>

        <details class="admin-reconcile-details">
          <summary>Rekonsiliasi manual (jika dana sudah masuk di mutasi bank)</summary>
          <div style="padding-top:12px;">
            <p class="admin-sub-text" style="margin-bottom:10px;">Wajib masukkan referensi mutasi bank yang cocok dan nominal penuh sebelum melanjutkan.</p>
            <div class="field">
              <label for="drawerManualRef">Referensi mutasi bank (wajib)</label>
              <input id="drawerManualRef" class="input" type="text" value="${esc(o.bankReference || "")}" placeholder="Nomor referensi mutasi bank" autocomplete="off" />
            </div>
            <div class="field" style="margin-top:10px;">
              <label for="drawerManualAmount">Nominal dana masuk (Rp)</label>
              <input id="drawerManualAmount" class="input" type="number" min="0" step="1" value="${payable}" />
            </div>
            <div id="drawerManualMatch" class="admin-callout admin-callout-green" style="margin-top:10px;">Nominal cocok dengan tagihan akhir.</div>
            <label class="admin-check-label">
              <input type="checkbox" id="drawerManualCheck" />
              <span>Saya sudah memastikan dana benar-benar masuk ke rekening resmi Arva Kreasi Digital.</span>
            </label>
            <button type="button" class="btn btn-primary btn-block" id="btnDrawerProceedManual" disabled>
              Tinjau rekonsiliasi manual
            </button>
          </div>
        </details>

        <div class="admin-drawer-actions" style="margin-top:14px;">
          <button type="button" class="btn btn-secondary btn-block" id="btnDrawerOpenFollowup">
            Tandai perlu tindak lanjut
          </button>
          <button type="button" class="btn btn-danger-outline btn-block" id="btnDrawerOpenReject">
            Tolak pesanan
          </button>
        </div>`;
    }
    // 3. Payment verified, license issuance partial/failed -> Recovery CTA (NEVER reject!)
    else if (o.allowedActions?.canRetryIssuance) {
      decisionSection = `
        <div class="admin-callout admin-callout-amber">
          <strong>Pembayaran sudah terverifikasi.</strong> Baru ${o.issuedCount} dari ${o.product.quantity} lisensi yang terbit. Lisensi yang sudah terbit tetap berlaku dan tidak akan digandakan.
        </div>
        <div class="admin-drawer-actions">
          <button type="button" class="btn btn-primary btn-block" id="btnDrawerProceedRetry">
            Periksa &amp; terbitkan sisa ${o.remainingUnits} lisensi
          </button>
        </div>`;
    }
    // 4. Fully issued
    else if (o.paymentStatus === "verified" && o.issuanceStatus === "issued") {
      decisionSection = `
        <div class="admin-callout admin-callout-green">
          Pembayaran terverifikasi dan seluruh <strong>${o.issuedCount} lisensi</strong> telah terbit ke akun pelanggan.
        </div>`;
    }
    // 5. Rejected
    else if (o.paymentStatus === "rejected") {
      decisionSection = `
        <div class="admin-callout admin-callout-red">
          <strong>Pesanan ditolak.</strong> Alasan: ${esc(o.rejectReason || o.customerMessage || "Belum tercatat")}
        </div>`;
    }

    const issuedListHtml =
      o.issuedLicenses && o.issuedLicenses.length > 0
        ? `<div class="admin-section-block">
             <h3>Lisensi terbit (tersamar)</h3>
             <div class="admin-issued-list">
               ${o.issuedLicenses
                 .map(
                   (l) => `
                   <div class="admin-issued-item">
                     <div>
                       <code>${esc(l.keyMasked)}</code>
                       <small class="admin-sub-text">Unit #${l.unitIndex} · Kuota ${l.devicesUsed}/${l.maxDevices} perangkat</small>
                     </div>
                     <span class="admin-stat ${l.active ? "admin-stat-green" : "admin-stat-red"}">${l.active ? "Aktif" : "Nonaktif"}</span>
                   </div>`
                 )
                 .join("")}
             </div>
           </div>`
        : "";

    const timelineHtml =
      o.activityLog && o.activityLog.length > 0
        ? `<div class="admin-section-block">
             <h3>Riwayat aktivitas</h3>
             <div class="admin-timeline">
               ${o.activityLog
                 .map(
                   (ev) => `
                   <div class="admin-tl-item">
                     <div class="admin-tl-top">
                       <strong>${esc(activityLabel(ev.action))}</strong>
                       <small>${formatWib(ev.at, true)}</small>
                     </div>
                     <div class="admin-tl-meta">Oleh ${esc(ev.actorName || "Sistem")}${ev.toStatus ? ` · Status: ${esc(ev.toStatus)}` : ""}</div>
                     ${ev.reason ? `<p class="admin-tl-reason">${esc(ev.reason)}</p>` : ""}
                   </div>`
                 )
                 .join("")}
             </div>
           </div>`
        : `<div class="admin-section-block"><h3>Riwayat aktivitas</h3><p class="admin-sub-text">Belum ada catatan aktivitas tambahan.</p></div>`;

    const html = `
      <div class="admin-drawer-badges">
        ${paymentStatusPill(o.paymentStatus)}
        <span class="admin-sub-text">${formatWib(o.createdAt)}</span>
      </div>

      ${dupWarning}

      <div class="admin-customer-card">
        <span class="admin-avatar">${esc(initials(o.customer?.name))}</span>
        <div class="admin-customer-info">
          <strong>${esc(o.customer?.name || "Pelanggan")}</strong>
          <small>${esc(o.customer?.email || "Email belum tersedia")}${o.customer?.phone ? ` · ${esc(o.customer.phone)}` : ""}</small>
        </div>
      </div>

      <div class="admin-receipt-box">
        <div class="admin-receipt-title">${esc(o.product?.planName || "Paket Arva Nexmus")}</div>
        ${
          o.orderType === "android_upgrade"
            ? dataRow("Jenis pesanan", "Upgrade Smartphone Android (Add-on)") +
              dataRow("Lisensi target", `<code>${esc(o.targetLicenseKeyMasked || "—")}</code>`)
            : dataRow("Jumlah lisensi", `${o.product?.quantity || 1} lisensi (${o.product?.totalDeviceSlots || 1} slot perangkat)`)
        }
        ${dataRow("Subtotal dasar", formatIdr(baseAmt))}
        ${
          uniqueCode !== null && uniqueCode !== undefined && Number(uniqueCode) > 0
            ? dataRow("Kode unik transfer", `+ ${formatIdr(uniqueCode)}`)
            : dataRow("Kode unik transfer", "Tidak ada")
        }
        <div class="admin-data-row admin-data-total">
          <span>Total tagihan akhir</span>
          <b>${formatIdr(payable)}</b>
        </div>
      </div>

      ${dataRow("Status lisensi", licenseStatusHtml(o.issuanceStatus, o.issuedCount, o.product?.quantity || 1))}
      ${dataRow("Sumber pesanan", o.source === "scalev" ? "Scalev" : "Portal Arva Nexmus")}
      ${o.externalOrderId ? dataRow("Referensi eksternal", esc(o.externalOrderId)) : ""}
      ${o.bankReference ? dataRow("Referensi mutasi", esc(o.bankReference)) : ""}

      <details class="admin-details-box">
        <summary>Dokumen persetujuan (${esc(o.agreementRef)})</summary>
        <div style="padding-top:10px;">
          <p class="admin-sub-text" style="margin:0 0 10px;">Disetujui pelanggan pada ${formatWib(o.agreedAt)} (Versi ${esc(o.termsVersion)}).</p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <a href="${esc(o.documents?.agreementPdfUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Lihat PDF persetujuan</a>
            <a href="${esc(o.documents?.agreementPdfDownloadUrl)}" download class="btn btn-secondary btn-sm">Unduh PDF</a>
          </div>
        </div>
      </details>

      <div class="admin-section-block">
        <h3>Informasi pembayaran</h3>
        ${dataRow("Metode", esc(o.payment?.method || "Belum tersedia"))}
        ${dataRow("Tujuan transfer", destText)}
        ${dataRow("Nama pengirim", esc(o.payment?.senderName || "Belum tersedia"))}
        ${o.payment?.submittedAt ? dataRow("Waktu konfirmasi", formatWib(o.payment.submittedAt)) : ""}
        ${o.payment?.note ? dataRow("Catatan pelanggan", esc(o.payment.note)) : ""}
        ${o.customerMessage ? dataRow("Pesan tindak lanjut", esc(o.customerMessage)) : ""}
        ${o.internalNote ? dataRow("Catatan internal", esc(o.internalNote)) : ""}
        ${proofBlock}
      </div>

      ${decisionSection}
      ${issuedListHtml}
      ${timelineHtml}
    `;

    openReviewDrawer(`Pesanan ${o.orderCode}`, html);

    // Wire interactive checks inside drawer
    if (o.allowedActions?.canVerifySubmitted) {
      const recvInput = $("drawerReceivedInput");
      const checkEl = $("drawerReconcileCheck");
      const btnProceed = $("btnDrawerProceedVerify");
      const statusBox = $("drawerMatchStatus");

      const syncVerifyState = () => {
        const val = Math.round(Number(recvInput?.value || 0));
        const diff = val - payable;
        const match = val > 0 && diff === 0;
        if (statusBox) {
          if (match) {
            statusBox.className = "admin-callout admin-callout-green";
            statusBox.textContent = "Nominal dana masuk cocok dengan tagihan akhir.";
          } else {
            statusBox.className = "admin-callout admin-callout-amber";
            statusBox.textContent = `Selisih ${diff < 0 ? "kurang" : "lebih"} ${formatIdr(Math.abs(diff))}. Verifikasi diblokir sampai selisih diselesaikan melalui alur tindak lanjut.`;
          }
        }
        if (btnProceed) btnProceed.disabled = !(match && checkEl?.checked);
      };

      recvInput?.addEventListener("input", syncVerifyState);
      checkEl?.addEventListener("change", syncVerifyState);
      syncVerifyState();

      btnProceed?.addEventListener("click", () => {
        renderFinalConfirmStep(o, {
          mode: "verify",
          receivedAmount: Math.round(Number(recvInput?.value || payable)),
          bankReference: $("drawerBankRef")?.value.trim() || "",
          internalNote: $("drawerInternalNote")?.value.trim() || "",
          manualReconcile: false,
        });
      });
    }

    if (o.allowedActions?.canManualReconcile) {
      const refInput = $("drawerManualRef");
      const amtInput = $("drawerManualAmount");
      const chkInput = $("drawerManualCheck");
      const btnManual = $("btnDrawerProceedManual");
      const matchBox = $("drawerManualMatch");

      const syncManualState = () => {
        const val = Math.round(Number(amtInput?.value || 0));
        const diff = val - payable;
        const match = val > 0 && diff === 0;
        const hasRef = Boolean(refInput?.value.trim());
        if (matchBox) {
          if (!hasRef) {
            matchBox.className = "admin-callout admin-callout-amber";
            matchBox.textContent = "Masukkan referensi mutasi bank terlebih dahulu.";
          } else if (match) {
            matchBox.className = "admin-callout admin-callout-green";
            matchBox.textContent = "Nominal cocok dan referensi mutasi tersedia.";
          } else {
            matchBox.className = "admin-callout admin-callout-amber";
            matchBox.textContent = `Selisih ${diff < 0 ? "kurang" : "lebih"} ${formatIdr(Math.abs(diff))}. Nominal harus sama persis dengan tagihan akhir.`;
          }
        }
        if (btnManual) btnManual.disabled = !(hasRef && match && chkInput?.checked);
      };

      refInput?.addEventListener("input", syncManualState);
      amtInput?.addEventListener("input", syncManualState);
      chkInput?.addEventListener("change", syncManualState);
      syncManualState();

      btnManual?.addEventListener("click", () => {
        renderFinalConfirmStep(o, {
          mode: "verify",
          receivedAmount: Math.round(Number(amtInput?.value || payable)),
          bankReference: refInput?.value.trim() || "",
          internalNote: "Rekonsiliasi manual oleh admin",
          manualReconcile: true,
        });
      });
    }

    $("btnDrawerProceedRetry")?.addEventListener("click", () => {
      renderFinalConfirmStep(o, { mode: "retry" });
    });

    $("btnDrawerOpenFollowup")?.addEventListener("click", () => renderReasonStep(o, "followup"));
    $("btnDrawerOpenReject")?.addEventListener("click", () => renderReasonStep(o, "reject"));
  }

  function renderFinalConfirmStep(o, ctx) {
    const isRetry = ctx.mode === "retry";
    const isUpgrade = o.orderType === "android_upgrade";
    const toIssue = isRetry ? o.remainingUnits : o.product.quantity;
    const title = isUpgrade
      ? "Konfirmasi verifikasi upgrade Android"
      : isRetry
        ? "Konfirmasi penerbitan lanjutan"
        : "Konfirmasi verifikasi pembayaran";
    const btnText = isUpgrade
      ? "Verifikasi & aktifkan Upgrade Android"
      : isRetry
        ? `Terbitkan sisa ${toIssue} lisensi`
        : `Verifikasi & terbitkan ${toIssue} lisensi`;

    const html = `
      <p class="admin-sub-text">Periksa kembali rincian akhir sebelum ${isUpgrade ? "mengaktifkan akses Android pada lisensi pelanggan" : "menerbitkan hak akses ke akun pelanggan"}.</p>

      <div class="admin-receipt-box">
        ${dataRow("Kode pesanan", esc(o.orderCode))}
        ${dataRow("Akun tujuan", `${esc(o.customer?.name)} (${esc(o.customer?.emailMasked || "—")})`)}
        ${dataRow("Paket", esc(o.product?.planName))}
        ${isUpgrade ? dataRow("Lisensi target", `<code>${esc(o.targetLicenseKeyMasked || "—")}</code>`) : ""}
        ${dataRow("Tagihan akhir", formatIdr(o.amounts?.payableAmount))}
        ${!isRetry ? dataRow("Dana masuk dicatat", formatIdr(ctx.receivedAmount)) : ""}
        ${ctx.bankReference ? dataRow("Referensi mutasi", esc(ctx.bankReference)) : ""}
        ${
          isUpgrade
            ? `<div class="admin-data-row admin-data-total"><span>Dampak</span><b>+1 slot &amp; akses Android aktif</b></div>`
            : `${dataRow("Sudah terbit", `${o.issuedCount} lisensi`)}
               <div class="admin-data-row admin-data-total"><span>Akan diterbitkan</span><b>${toIssue} lisensi</b></div>`
        }
      </div>

      <div class="admin-callout admin-callout-blue">
        ${
          isUpgrade
            ? "Tindakan ini akan mengaktifkan akses Smartphone Android (+1 slot perangkat) pada kunci lisensi lama pelanggan tanpa menerbitkan kunci baru dan tanpa memutus perangkat Windows."
            : `Tindakan ini akan memverifikasi pembayaran di server dan menerbitkan ${toIssue} kunci lisensi Lifetime secara otomatis ke Member Area pelanggan.`
        }
      </div>

      <p class="admin-form-error hidden" id="drawerFinalErr" role="alert"></p>

      <div class="admin-drawer-actions">
        <button type="button" class="btn btn-primary btn-block" id="btnDrawerExecuteConfirm">${btnText}</button>
        <button type="button" class="btn btn-secondary btn-block" id="btnDrawerBackToDetail">Kembali</button>
      </div>
    `;

    openReviewDrawer(title, html);

    $("btnDrawerBackToDetail")?.addEventListener("click", () => renderOrderDetailInDrawer(o));
    $("btnDrawerExecuteConfirm")?.addEventListener("click", async () => {
      if (adminState.busyAction) return;
      const btn = $("btnDrawerExecuteConfirm");
      const errEl = $("drawerFinalErr");
      adminState.busyAction = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Memproses di server…";
      }
      errEl?.classList.add("hidden");

      try {
        const res = isRetry
          ? await apiAdmin(`/api/admin/orders/${encodeURIComponent(o.id)}/retry-issue`, { method: "POST" })
          : await apiAdmin(`/api/admin/orders/${encodeURIComponent(o.id)}/verify-issue`, {
              method: "POST",
              body: JSON.stringify({
                receivedAmount: ctx.receivedAmount,
                bankReference: ctx.bankReference,
                internalNote: ctx.internalNote,
                manualReconcile: ctx.manualReconcile,
              }),
            });

        showToast(res.message || "Berhasil diproses.", "success");
        adminState.activeOrder = res.order || o;
        renderOrderDetailInDrawer(adminState.activeOrder);
        void loadAdminOrders(true);
        if (typeof window.__arvaRefreshMemberDashboard === "function") {
          void window.__arvaRefreshMemberDashboard();
        }
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || "Gagal memproses pesanan.";
          errEl.classList.remove("hidden");
        }
        if (btn) {
          btn.disabled = false;
          btn.textContent = btnText;
        }
      } finally {
        adminState.busyAction = false;
      }
    });
  }

  function renderReasonStep(o, mode) {
    const isReject = mode === "reject";
    const title = isReject ? "Tolak pesanan?" : "Minta perbaikan / tindak lanjut";
    const html = `
      <p class="admin-sub-text"><strong>${esc(o.orderCode)}</strong> · ${esc(o.customer?.name)}</p>

      <div class="admin-callout ${isReject ? "admin-callout-red" : "admin-callout-amber"}">
        ${
          isReject
            ? "Pesanan ini akan ditutup tanpa menerbitkan lisensi. Pelanggan dapat melihat alasan penolakan di riwayat pesanannya."
            : "Pesanan tetap terbuka agar pelanggan atau tim admin dapat menindaklanjuti selisih nominal atau kejelasan bukti."
        }
      </div>

      <div class="field">
        <label for="drawerCustomerMsg">${isReject ? "Alasan penolakan untuk pelanggan (wajib)" : "Pesan untuk pelanggan (wajib)"}</label>
        <textarea id="drawerCustomerMsg" class="input textarea" rows="3" maxlength="260" placeholder="${
          isReject
            ? "Contoh: Dana tidak ditemukan pada mutasi rekening dalam 24 jam."
            : "Contoh: Nominal transfer kurang Rp 127 atau bukti transfer kurang terbaca."
        }">${esc(o.customerMessage || "")}</textarea>
      </div>

      <div class="field" style="margin-top:12px;">
        <label for="drawerReasonInternal">Catatan internal admin (opsional, tidak tampil ke pelanggan)</label>
        <textarea id="drawerReasonInternal" class="input textarea" rows="2" maxlength="400" placeholder="Catatan internal tim">${esc(o.internalNote || "")}</textarea>
      </div>

      <p class="admin-form-error hidden" id="drawerReasonErr" role="alert"></p>

      <div class="admin-drawer-actions">
        <button type="button" class="btn ${isReject ? "btn-danger" : "btn-primary"} btn-block" id="btnDrawerSubmitReason">
          ${isReject ? "Konfirmasi penolakan" : "Simpan status tindak lanjut"}
        </button>
        <button type="button" class="btn btn-secondary btn-block" id="btnDrawerCancelReason">Batal</button>
      </div>
    `;

    openReviewDrawer(title, html);

    $("btnDrawerCancelReason")?.addEventListener("click", () => renderOrderDetailInDrawer(o));
    $("btnDrawerSubmitReason")?.addEventListener("click", async () => {
      if (adminState.busyAction) return;
      const msg = $("drawerCustomerMsg")?.value.trim() || "";
      const internal = $("drawerReasonInternal")?.value.trim() || "";
      const errEl = $("drawerReasonErr");
      if (msg.length < 4) {
        if (errEl) {
          errEl.textContent = "Tuliskan alasan yang jelas terlebih dahulu (minimal 4 karakter).";
          errEl.classList.remove("hidden");
        }
        return;
      }

      const btn = $("btnDrawerSubmitReason");
      adminState.busyAction = true;
      if (btn) btn.disabled = true;
      errEl?.classList.add("hidden");

      try {
        const endpoint = isReject
          ? `/api/admin/orders/${encodeURIComponent(o.id)}/reject`
          : `/api/admin/orders/${encodeURIComponent(o.id)}/followup`;
        const res = await apiAdmin(endpoint, {
          method: "POST",
          body: JSON.stringify({ reason: msg, customerMessage: msg, internalNote: internal }),
        });
        showToast(res.message || "Status pesanan diperbarui.", "info");
        adminState.activeOrder = res.order || o;
        renderOrderDetailInDrawer(adminState.activeOrder);
        void loadAdminOrders(true);
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || "Gagal menyimpan keputusan.";
          errEl.classList.remove("hidden");
        }
        if (btn) btn.disabled = false;
      } finally {
        adminState.busyAction = false;
      }
    });
  }

  // ==================== PENGATURAN PORTAL (4 TABS) ====================

  const PORTAL_TAB_META = {
    payment: {
      title: "Pembayaran",
      desc: "Atur tujuan transfer yang dilihat pelanggan saat checkout dan di halaman pembayaran.",
    },
    google: {
      title: "Login Google",
      desc: "Kelola Client ID aplikasi untuk proses masuk pelanggan menggunakan akun Google.",
    },
    email: {
      title: "Email pemulihan",
      desc: "Kelola layanan pengiriman email (Resend) untuk tautan atur ulang kata sandi.",
    },
    demo: {
      title: "Video demo",
      desc: "Atur sumber video demo halaman depan untuk layar laptop (16:9) dan ponsel (9:16).",
    },
  };

  function canLeavePortalTab() {
    if (!adminState.portalDirty) return true;
    return window.confirm("Ada perubahan yang belum disimpan. Abaikan perubahan tersebut?");
  }
  window.__arvaAdminCanLeavePortal = canLeavePortalTab;

  async function loadAdminPortalConfig() {
    if (!adminState.isAdmin) return;
    try {
      const data = await apiAdmin("/api/admin/portal-config");
      adminState.portalConfig = data.config || {};
      adminState.portalDirty = false;
      renderPortalTab();
      renderPortalAudit();
    } catch (err) {
      const panel = $("adminPortalPanel");
      if (panel) {
        panel.innerHTML = `<div class="admin-callout admin-callout-red">Gagal memuat pengaturan portal: ${esc(err.message)}</div>`;
      }
    }
  }

  function renderPortalAudit() {
    const list = $("adminPortalAuditList");
    if (!list) return;
    const logs = adminState.portalConfig?.recentAudit || [];
    if (!logs.length) {
      list.innerHTML = `<p class="admin-sub-text" style="margin:0;">Belum ada riwayat perubahan pengaturan portal.</p>`;
      return;
    }
    list.innerHTML = logs
      .map(
        (item) => `
        <div class="admin-audit-row">
          <div>
            <strong>${esc(item.summary)}</strong>
            <small class="admin-sub-text">Oleh ${esc(item.actorName || "Administrator")}</small>
          </div>
          <small class="admin-sub-text">${formatWib(item.at, true)}</small>
        </div>`
      )
      .join("");
  }

  function syncPortalTabsUI() {
    document.querySelectorAll("#adminPortalTabs .admin-portal-tab").forEach((btn) => {
      const active = btn.dataset.portalTab === adminState.activePortalTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  function renderPortalTab() {
    syncPortalTabsUI();
    const panel = $("adminPortalPanel");
    const cfg = adminState.portalConfig;
    if (!panel || !cfg) return;

    const tab = adminState.activePortalTab;
    const meta = PORTAL_TAB_META[tab] || PORTAL_TAB_META.payment;
    let fieldsHtml = "";

    if (tab === "payment") {
      const p = cfg.paymentInfo || {};
      const incompleteBanner = !p.isComplete
        ? `<div class="admin-callout admin-callout-amber">
             <strong>Tujuan pembayaran belum lengkap.</strong> Lengkapi metode pembayaran, nomor rekening/e-wallet, dan nama penerima agar pelanggan dapat menyelesaikan transfer manual.
           </div>`
        : "";
      fieldsHtml = `
        ${incompleteBanner}
        <div class="admin-fields-grid">
          <div class="field">
            <label for="ptBankName">Metode pembayaran / Bank</label>
            <input id="ptBankName" class="input" type="text" value="${esc(p.bankName || "")}" placeholder="Contoh: BCA / Mandiri / QRIS" autocomplete="off" />
          </div>
          <div class="field">
            <label for="ptAccountNumber">Nomor rekening atau e-wallet</label>
            <input id="ptAccountNumber" class="input" type="text" value="${esc(p.accountNumber || "")}" placeholder="Contoh: 1234567890" autocomplete="off" />
          </div>
          <div class="field">
            <label for="ptAccountHolder">Nama penerima (Atas Nama)</label>
            <input id="ptAccountHolder" class="input" type="text" value="${esc(p.accountHolder || "")}" placeholder="Contoh: Arva Kreasi Digital" autocomplete="off" />
          </div>
          <div class="field">
            <label for="ptWhatsapp">WhatsApp konfirmasi (628…)</label>
            <input id="ptWhatsapp" class="input" type="text" value="${esc(p.whatsappNumber || "")}" placeholder="6281234567890" autocomplete="off" />
          </div>
          <div class="field admin-field-full">
            <label for="ptQrisUrl">Tautan gambar QRIS (opsional, HTTPS)</label>
            <input id="ptQrisUrl" class="input" type="url" value="${esc(p.qrisImageUrl || "")}" placeholder="https://..." autocomplete="off" />
          </div>
          <div class="field admin-field-full">
            <label for="ptInstructions">Instruksi pembayaran untuk pelanggan</label>
            <textarea id="ptInstructions" class="input textarea" rows="3" maxlength="600">${esc(p.instructions || "")}</textarea>
          </div>
        </div>
        <div class="admin-preview-box" id="ptPaymentPreview"></div>`;
    } else if (tab === "google") {
      const configured = cfg.googleStatus === "configured";
      const srcLabel = cfg.googleSource === "env" ? "Ditetapkan via environment server" : configured ? "Tersimpan di pengaturan portal" : "Belum dikonfigurasi";
      fieldsHtml = `
        <div class="admin-preview-box">
          <div class="admin-pair-row">
            <strong>Status konfigurasi Google OAuth</strong>
            <span class="admin-stat ${configured ? "admin-stat-green" : "admin-stat-gray"}">${configured ? "Tersimpan" : "Belum diatur"}</span>
          </div>
          <p class="admin-sub-text" style="margin:6px 0 0;">${srcLabel}. Status ini menandakan Client ID tersimpan, bukan hasil uji koneksi OAuth langsung.</p>
        </div>
        <div class="field" style="margin-top:16px;">
          <label for="ptGoogleClientId">Client ID Google</label>
          <input id="ptGoogleClientId" class="input" type="text" value="${esc(cfg.googleClientId || "")}" placeholder="xxxx.apps.googleusercontent.com" autocomplete="off" />
        </div>`;
    } else if (tab === "email") {
      const hasKey = Boolean(cfg.emailConfig?.hasResendApiKey);
      const srcNote =
        cfg.emailConfig?.source === "env"
          ? "Kunci aktif berasal dari environment server (RESEND_API_KEY)."
          : hasKey
            ? "Kunci API tersimpan aman di server."
            : "Belum ada kunci API Resend yang tersimpan.";
      fieldsHtml = `
        <div class="admin-preview-box">
          <div class="admin-pair-row">
            <strong>Resend (Email pemulihan)</strong>
            <span class="admin-stat ${hasKey ? "admin-stat-green" : "admin-stat-gray"}">${hasKey ? "Tersimpan" : "Belum diatur"}</span>
          </div>
          <p class="admin-sub-text" style="margin:6px 0 0;">${srcNote} Kunci tidak pernah ditampilkan kembali ke browser. Status pengiriman email belum diuji otomatis.</p>
        </div>
        <div class="admin-fields-grid" style="margin-top:16px;">
          <div class="field admin-field-full">
            <label for="ptFromEmail">Alamat pengirim (From)</label>
            <input id="ptFromEmail" class="input" type="text" value="${esc(cfg.emailConfig?.fromEmail || "")}" placeholder="Arva Nexmus <noreply@arvakreasidigital.tech>" autocomplete="off" />
          </div>
          <div class="field admin-field-full">
            <label for="ptResendKey">Ganti Resend API Key (opsional)</label>
            <input id="ptResendKey" class="input" type="password" value="" placeholder="Kosongkan jika ingin mempertahankan kunci saat ini" autocomplete="new-password" />
            <small class="admin-sub-text">Membiarkan kolom ini kosong akan tetap mempertahankan kunci API yang sudah tersimpan.</small>
          </div>
        </div>`;
    } else if (tab === "demo") {
      const d = cfg.demoVideos || {};
      fieldsHtml = `
        <div class="admin-fields-grid">
          <div class="field admin-field-full">
            <label for="ptDemoDesktop">Video desktop (16:9)</label>
            <input id="ptDemoDesktop" class="input" type="url" value="${esc(d.desktopUrl || "")}" placeholder="https://www.youtube.com/watch?v=... atau https://.../demo.mp4" autocomplete="off" />
          </div>
          <div class="field admin-field-full">
            <label for="ptDemoMobile">Video ponsel (9:16) · opsional</label>
            <input id="ptDemoMobile" class="input" type="url" value="${esc(d.mobileUrl || "")}" placeholder="https://youtube.com/shorts/... atau https://.../demo-mobile.mp4" autocomplete="off" />
          </div>
        </div>
        <div class="admin-preview-box" id="ptDemoPreview"></div>`;
    }

    panel.innerHTML = `
      <div class="admin-portal-head">
        <h2>${meta.title}</h2>
        <p class="card-desc">${meta.desc}</p>
      </div>
      ${fieldsHtml}
      <p class="admin-form-error hidden" id="ptErrorMsg" role="alert"></p>
      <div class="admin-portal-footer">
        <small id="ptDirtyNotice" class="admin-sub-text">Tidak ada perubahan yang belum disimpan.</small>
        <button type="button" class="btn btn-primary" id="btnPortalSave" disabled>Simpan perubahan</button>
      </div>
    `;

    // Bind live change detection & previews
    const updateDirty = () => {
      adminState.portalDirty = isCurrentTabDirty();
      const saveBtn = $("btnPortalSave");
      const notice = $("ptDirtyNotice");
      if (saveBtn) saveBtn.disabled = !adminState.portalDirty;
      if (notice) {
        notice.textContent = adminState.portalDirty
          ? "Ada perubahan yang belum disimpan."
          : "Tidak ada perubahan yang belum disimpan.";
      }
      if (tab === "payment") updatePaymentPreview();
      if (tab === "demo") updateDemoPreview();
    };

    panel.querySelectorAll("input, textarea").forEach((el) => {
      el.addEventListener("input", updateDirty);
    });

    if (tab === "payment") updatePaymentPreview();
    if (tab === "demo") updateDemoPreview();

    $("btnPortalSave")?.addEventListener("click", () => void handlePortalSave());
  }

  function isCurrentTabDirty() {
    const cfg = adminState.portalConfig || {};
    const tab = adminState.activePortalTab;
    if (tab === "payment") {
      const p = cfg.paymentInfo || {};
      return (
        ($("ptBankName")?.value.trim() || "") !== (p.bankName || "") ||
        ($("ptAccountNumber")?.value.trim() || "") !== (p.accountNumber || "") ||
        ($("ptAccountHolder")?.value.trim() || "") !== (p.accountHolder || "") ||
        ($("ptWhatsapp")?.value.trim() || "") !== (p.whatsappNumber || "") ||
        ($("ptQrisUrl")?.value.trim() || "") !== (p.qrisImageUrl || "") ||
        ($("ptInstructions")?.value.trim() || "") !== (p.instructions || "")
      );
    }
    if (tab === "google") {
      return ($("ptGoogleClientId")?.value.trim() || "") !== (cfg.googleClientId || "");
    }
    if (tab === "email") {
      return (
        Boolean($("ptResendKey")?.value.trim()) ||
        ($("ptFromEmail")?.value.trim() || "") !== (cfg.emailConfig?.fromEmail || "")
      );
    }
    if (tab === "demo") {
      const d = cfg.demoVideos || {};
      return (
        ($("ptDemoDesktop")?.value.trim() || "") !== (d.desktopUrl || "") ||
        ($("ptDemoMobile")?.value.trim() || "") !== (d.mobileUrl || "")
      );
    }
    return false;
  }

  function updatePaymentPreview() {
    const box = $("ptPaymentPreview");
    if (!box) return;
    const bank = $("ptBankName")?.value.trim() || "Metode belum diisi";
    const acc = $("ptAccountNumber")?.value.trim() || "Nomor belum diisi";
    const holder = $("ptAccountHolder")?.value.trim() || "Penerima belum diisi";
    const instr = $("ptInstructions")?.value.trim() || "";
    box.innerHTML = `
      <strong style="display:block; margin-bottom:6px;">Pratinjau untuk pelanggan</strong>
      <div>${esc(bank)} · <code>${esc(acc)}</code></div>
      <div style="margin-top:2px;">a.n. <strong>${esc(holder)}</strong></div>
      ${instr ? `<p class="admin-sub-text" style="margin:6px 0 0;">${esc(instr)}</p>` : ""}
    `;
  }

  function updateDemoPreview() {
    const box = $("ptDemoPreview");
    if (!box) return;
    const desk = $("ptDemoDesktop")?.value.trim() || "";
    const mob = $("ptDemoMobile")?.value.trim() || "";
    const describe = (u) => {
      if (!u) return "Belum diatur";
      if (!/^https:\/\//i.test(u)) return "Format harus diawali https://";
      if (/youtu\.be|youtube\.com/i.test(u)) return "Sumber YouTube terdeteksi";
      if (/\.(mp4|webm)(\?.*)?$/i.test(u)) return "Sumber video langsung (MP4/WebM) terdeteksi";
      return "Tautan HTTPS tercatat";
    };
    box.innerHTML = `
      <strong style="display:block; margin-bottom:6px;">Status sumber video</strong>
      <div class="admin-sub-text">Desktop (16:9): <strong>${esc(describe(desk))}</strong></div>
      <div class="admin-sub-text" style="margin-top:4px;">Ponsel (9:16): <strong>${esc(describe(mob))}</strong></div>
    `;
  }

  async function handlePortalSave() {
    if (!adminState.portalDirty) return;
    const cfg = adminState.portalConfig || {};
    const tab = adminState.activePortalTab;
    const errEl = $("ptErrorMsg");
    errEl?.classList.add("hidden");

    if (tab === "payment") {
      const nextPay = {
        bankName: $("ptBankName")?.value.trim() || "",
        accountNumber: $("ptAccountNumber")?.value.trim() || "",
        accountHolder: $("ptAccountHolder")?.value.trim() || "",
        whatsappNumber: $("ptWhatsapp")?.value.trim() || "",
        qrisImageUrl: $("ptQrisUrl")?.value.trim() || "",
        instructions: $("ptInstructions")?.value.trim() || "",
      };
      if (!nextPay.bankName || !nextPay.accountNumber || !nextPay.accountHolder) {
        if (errEl) {
          errEl.textContent = "Lengkapi metode pembayaran, nomor rekening/e-wallet, dan nama penerima.";
          errEl.classList.remove("hidden");
        }
        return;
      }
      if (/hubungi\s*admin|lengkapi\s*di\s*pengaturan/i.test(nextPay.accountNumber)) {
        if (errEl) {
          errEl.textContent = "Nomor rekening tidak boleh menggunakan teks placeholder.";
          errEl.classList.remove("hidden");
        }
        return;
      }

      const cur = cfg.paymentInfo || {};
      const destChanged =
        nextPay.bankName !== (cur.bankName || "") ||
        nextPay.accountNumber !== (cur.accountNumber || "") ||
        nextPay.accountHolder !== (cur.accountHolder || "") ||
        nextPay.qrisImageUrl !== (cur.qrisImageUrl || "");

      if (destChanged) {
        openPaymentDestinationConfirmDrawer(cur, nextPay);
        return;
      }

      await commitPortalSection("payment", { paymentInfo: nextPay });
      return;
    }

    if (tab === "google") {
      await commitPortalSection("google", { googleClientId: $("ptGoogleClientId")?.value.trim() || "" });
      return;
    }

    if (tab === "email") {
      const payload = {
        emailConfig: {
          fromEmail: $("ptFromEmail")?.value.trim() || "",
        },
      };
      const newKey = $("ptResendKey")?.value.trim() || "";
      if (newKey) payload.emailConfig.resendApiKey = newKey;
      await commitPortalSection("email", payload);
      return;
    }

    if (tab === "demo") {
      const desktopUrl = $("ptDemoDesktop")?.value.trim() || "";
      const mobileUrl = $("ptDemoMobile")?.value.trim() || "";
      if ((desktopUrl && !/^https:\/\/[^\s]+$/i.test(desktopUrl)) || (mobileUrl && !/^https:\/\/[^\s]+$/i.test(mobileUrl))) {
        if (errEl) {
          errEl.textContent = "Gunakan alamat HTTPS yang valid untuk tautan video demo.";
          errEl.classList.remove("hidden");
        }
        return;
      }
      await commitPortalSection("demo", { demoVideos: { desktopUrl, mobileUrl } });
    }
  }

  function openPaymentDestinationConfirmDrawer(cur, nextPay) {
    const beforeTxt = `${cur.bankName || "Belum diatur"} · ${cur.accountNumber || "Belum diatur"} (${cur.accountHolder || "—"})`;
    const afterTxt = `${nextPay.bankName} · ${nextPay.accountNumber} (${nextPay.accountHolder})`;

    const html = `
      <p class="admin-sub-text">Perubahan tujuan transfer berdampak pada semua pesanan baru. Pesanan lama tetap menyimpan tujuan pembayaran saat pesanan dibuat.</p>

      <div class="admin-receipt-box">
        ${dataRow("Sebelumnya", esc(beforeTxt))}
        ${dataRow("Perubahan baru", esc(afterTxt))}
      </div>

      <div class="admin-callout admin-callout-amber">
        Demi keamanan, masukkan kata sandi akun Administrator Anda untuk mengonfirmasi perubahan rekening/tujuan pembayaran.
      </div>

      <div class="field">
        <label for="drawerReauthPass">Kata sandi Administrator</label>
        <input id="drawerReauthPass" class="input" type="password" placeholder="Masukkan kata sandi login Anda" autocomplete="current-password" />
      </div>

      <p class="admin-form-error hidden" id="drawerReauthErr" role="alert"></p>

      <div class="admin-drawer-actions">
        <button type="button" class="btn btn-primary btn-block" id="btnConfirmPayDestSave">Konfirmasi &amp; simpan tujuan pembayaran</button>
        <button type="button" class="btn btn-secondary btn-block" id="btnCancelPayDestSave">Batal</button>
      </div>
    `;

    openReviewDrawer("Konfirmasi tujuan pembayaran", html, $("btnPortalSave"));

    $("btnCancelPayDestSave")?.addEventListener("click", closeReviewDrawer);
    $("btnConfirmPayDestSave")?.addEventListener("click", async () => {
      const pass = $("drawerReauthPass")?.value || "";
      const errEl = $("drawerReauthErr");
      if (!pass) {
        if (errEl) {
          errEl.textContent = "Masukkan kata sandi Administrator terlebih dahulu.";
          errEl.classList.remove("hidden");
        }
        return;
      }
      const btn = $("btnConfirmPayDestSave");
      if (btn) btn.disabled = true;
      errEl?.classList.add("hidden");

      const ok = await commitPortalSection("payment", {
        paymentInfo: nextPay,
        currentPassword: pass,
      }, errEl);

      if (ok) {
        closeReviewDrawer();
      } else if (btn) {
        btn.disabled = false;
      }
    });
  }

  async function commitPortalSection(section, bodyPayload, customErrEl = null) {
    const errEl = customErrEl || $("ptErrorMsg");
    const saveBtn = $("btnPortalSave");
    if (saveBtn) saveBtn.disabled = true;
    errEl?.classList.add("hidden");

    try {
      const res = await apiAdmin(`/api/admin/portal-config/${encodeURIComponent(section)}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...bodyPayload,
          expectedVersion: adminState.portalConfig?.configVersion,
        }),
      });
      adminState.portalConfig = res.config || adminState.portalConfig;
      adminState.portalDirty = false;
      renderPortalTab();
      renderPortalAudit();
      showToast(res.message || "Pengaturan portal berhasil disimpan.", "success");
      if (typeof window.__arvaRefreshMemberDashboard === "function") {
        void window.__arvaRefreshMemberDashboard();
      }
      return true;
    } catch (err) {
      if (err.code === "CONFLICT" && err.data?.config) {
        adminState.portalConfig = err.data.config;
      }
      if (errEl) {
        errEl.textContent = err.message || "Gagal menyimpan pengaturan.";
        errEl.classList.remove("hidden");
      } else {
        showToast(err.message || "Gagal menyimpan pengaturan.", "error");
      }
      if (saveBtn) saveBtn.disabled = false;
      return false;
    }
  }

  // ==================== EVENT WIRING & BOOTSTRAP ====================

  function bindAdminEvents() {
    // KPI filter clicks
    $("adminOrdersKpis")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-kpi-filter]");
      if (!btn) return;
      const key = btn.dataset.kpiFilter;
      adminState.filters.status = adminState.filters.status === key ? "all" : key;
      if ($("adminOrderStatus")) $("adminOrderStatus").value = adminState.filters.status;
      void loadAdminOrders();
    });

    // Search & filter inputs
    $("adminOrderSearch")?.addEventListener("input", (e) => {
      adminState.filters.q = e.target.value.trim();
      clearTimeout(adminState.searchTimer);
      adminState.searchTimer = setTimeout(() => void loadAdminOrders(), 220);
    });
    $("adminOrderStatus")?.addEventListener("change", (e) => {
      adminState.filters.status = e.target.value;
      void loadAdminOrders();
    });
    $("adminOrderProduct")?.addEventListener("change", (e) => {
      adminState.filters.product = e.target.value;
      void loadAdminOrders();
    });
    $("adminOrderPeriod")?.addEventListener("change", (e) => {
      adminState.filters.period = e.target.value;
      void loadAdminOrders();
    });

    $("btnAdminClearFilters")?.addEventListener("click", clearAllOrderFilters);
    $("btnAdminNoMatchReset")?.addEventListener("click", clearAllOrderFilters);
    $("btnRefreshAdminOrders")?.addEventListener("click", () => void loadAdminOrders());
    $("btnAdminOrdersRetry")?.addEventListener("click", () => void loadAdminOrders());

    // Table row inspect button
    $("adminOrdersTableBody")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-inspect-order]");
      if (!btn) return;
      void inspectOrder(btn.dataset.inspectOrder, btn);
    });

    // Drawer close controls
    $("btnCloseAdminReviewDrawer")?.addEventListener("click", closeReviewDrawer);
    $("adminReviewDrawerBackdrop")?.addEventListener("click", (e) => {
      if (e.target === $("adminReviewDrawerBackdrop")) closeReviewDrawer();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("adminReviewDrawerBackdrop")?.classList.contains("hidden")) {
        closeReviewDrawer();
      }
    });

    // Portal settings tabs
    $("adminPortalTabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-portal-tab]");
      if (!btn) return;
      const next = btn.dataset.portalTab;
      if (next === adminState.activePortalTab) return;
      if (!canLeavePortalTab()) return;
      adminState.portalDirty = false;
      adminState.activePortalTab = next;
      renderPortalTab();
    });
  }

  window.__arvaAdminBootstrap = function (user) {
    adminState.isAdmin = user?.role === "admin";
    if (!adminState.isAdmin) return;
    if (!adminState.bootstrapped) {
      adminState.bootstrapped = true;
      bindAdminEvents();
    }
    void loadAdminOrders(true);
    void loadAdminPortalConfig();
  };

  window.__arvaAdminOnShowOrders = function () {
    if (adminState.isAdmin) void loadAdminOrders();
  };

  window.__arvaAdminOnShowPortal = function () {
    if (adminState.isAdmin && !adminState.portalDirty) void loadAdminPortalConfig();
  };
})();
