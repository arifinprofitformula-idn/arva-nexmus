/* =====================================================================
   ARVA NEXMUS — ADMIN AFFILIATE & PENCAIRAN (/app#admin-affiliate)
   Premium Financial Dashboard Controller
   Uses real backend APIs:
   - GET  /api/admin/affiliate
   - PUT  /api/admin/affiliate/settings
   - POST /api/admin/affiliate/withdrawals/:id/process
   ===================================================================== */
(() => {
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRp(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return "—";
    return `Rp${Math.round(n).toLocaleString("id-ID")}`;
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function maskAccountNumber(num) {
    const s = String(num || "").trim();
    if (!s) return "—";
    if (s.length <= 4) return "••••";
    return `•••• ${s.slice(-4)}`;
  }

  function initialsFor(name) {
    const parts = String(name || "A")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "A";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function notify(msg, type = "info") {
    if (typeof window.toast === "function") {
      window.toast(msg, type);
      return;
    }
    const box = $("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  const ICONS = {
    wallet: "M20 8H5a2.5 2.5 0 0 1 0-5h13v5M2.5 5.5V18a3 3 0 0 0 3 3H20V8M21 12h-5a2.5 2.5 0 0 0 0 5h5z",
    users: "M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-3q1-6 7-6t7 6v3M17 4q6 3 0 7M18 13q5 1 4 8",
    bag: "M4 7h16l1 14H3L4 7ZM8 9V6a4 4 0 0 1 8 0v3",
    bank: "M2 8l10-6 10 6H2ZM5 11v7M10 11v7M14 11v7M19 11v7M2 21h20",
    list: "M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1",
    settings: "M3 6h5m4 0h9M3 18h10m4 0h4M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm5 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
    book: "M12 6Q7 3 2 5v14q6-2 10 1 4-3 10-1V5q-5-2-10 1v14",
    calc: "M5 2h14v20H5ZM8 6h8M9 11h.1M15 11h.1M9 15h.1M15 15h.1M9 18h.1M15 18h.1",
    check: "M5 3h14v18H5zM8 12l3 3 5-6",
    x: "M5 5l14 14M5 19 19 5",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    alert: "M12 3 2 21h20ZM12 10v4m0 3v.1",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  };

  function iconSvg(name) {
    const d = ICONS[name] || ICONS.list;
    return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  }

  async function apiJson(url, opts = {}) {
    try {
      const res = await fetch(url, {
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({ ok: false, message: "Respons server tidak valid." }));
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: { ok: false, message: "Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda." } };
    }
  }

  // ==================== STATE ====================
  let adminData = null;
  let loadError = "";
  let isLoading = false;
  let isSubmittingAction = false;
  let isSavingSettings = false;

  let activeTab = 0; // 0: Pencairan | 1: Komisi | 2: Affiliate | 3: Pengaturan
  let wdFilter = "pending"; // pending | paid | rejected | all
  let commFilter = "all"; // all | purchase | upgrade_android
  let searchQuery = "";

  let settingsDraft = null;
  let lastTriggerEl = null;

  function cloneSettings(s) {
    return {
      enabled: Boolean(s?.enabled),
      requireActiveLicense: Boolean(s?.requireActiveLicense),
      includeUpgrades: Boolean(s?.includeUpgrades),
      commissionType: s?.commissionType === "fixed" ? "fixed" : "percent",
      commissionValue: s?.commissionValue !== undefined && s?.commissionValue !== null ? Number(s.commissionValue) : 30,
      minWithdrawAmount: s?.minWithdrawAmount !== undefined && s?.minWithdrawAmount !== null ? Number(s.minWithdrawAmount) : 50000,
      cookieDays: s?.cookieDays !== undefined && s?.cookieDays !== null ? Number(s.cookieDays) : 30,
    };
  }

  function isSettingsDirty() {
    if (!adminData?.settings || !settingsDraft) return false;
    const saved = cloneSettings(adminData.settings);
    return Object.keys(saved).some((k) => saved[k] !== settingsDraft[k]);
  }

  function rateText(s) {
    if (!s || s.commissionValue === null || s.commissionValue === undefined || Number.isNaN(Number(s.commissionValue))) {
      return "—";
    }
    return s.commissionType === "fixed" ? formatRp(s.commissionValue) : `${s.commissionValue}%`;
  }

  function validateSettingsDraft(d) {
    if (!d) return { ok: false, message: "Draf pengaturan tidak tersedia." };
    const isFixed = d.commissionType === "fixed";
    const val = d.commissionValue;
    if (val === null || val === "" || !Number.isFinite(val) || !Number.isInteger(val)) {
      return {
        ok: false,
        message: isFixed
          ? "Masukkan nominal komisi bulat dalam rupiah (Rp0 – Rp10.000.000)."
          : "Masukkan persentase komisi bulat antara 0% hingga 90%.",
      };
    }
    if (!isFixed && (val < 0 || val > 90)) {
      return { ok: false, message: "Komisi persentase harus berada di antara 0% hingga 90% sesuai aturan sistem." };
    }
    if (isFixed && (val < 0 || val > 10_000_000)) {
      return { ok: false, message: "Komisi nominal tetap harus antara Rp0 hingga Rp10.000.000." };
    }
    if (!Number.isInteger(d.minWithdrawAmount) || d.minWithdrawAmount < 1000 || d.minWithdrawAmount > 10_000_000) {
      return { ok: false, message: "Minimum pencairan harus bilangan bulat antara Rp1.000 hingga Rp10.000.000." };
    }
    if (!Number.isInteger(d.cookieDays) || d.cookieDays < 1 || d.cookieDays > 365) {
      return { ok: false, message: "Masa berlaku cookie harus bilangan bulat antara 1 hingga 365 hari." };
    }
    return { ok: true, message: "" };
  }

  // ==================== DRAWER HELPER ====================
  function openDrawer(title, bodyHtml, onMount) {
    const dlg = $("admAffDrawer");
    if (!dlg) return;
    if (!dlg.open) {
      lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    dlg.innerHTML = `
      <div class="aa-drawer-head">
        <h2 id="admAffDrawerTitle">${esc(title)}</h2>
        <button type="button" class="aa-btn" id="admAffDrawerClose" aria-label="Tutup panel" style="min-height:36px; width:36px; padding:0;">${iconSvg("x")}</button>
      </div>
      <div class="aa-drawer-body">${bodyHtml}</div>
    `;
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    $("admAffDrawerClose")?.addEventListener("click", () => closeDrawer());
    dlg.onclick = (e) => {
      if (e.target === dlg) closeDrawer();
    };
    if (typeof onMount === "function") onMount(dlg);
  }

  function closeDrawer() {
    const dlg = $("admAffDrawer");
    if (dlg?.open) dlg.close();
  }

  // ==================== DATA LOADING ====================
  async function loadAdminAffiliate({ preserveFilter = false } = {}) {
    isLoading = true;
    loadError = "";
    if (!adminData) renderLoading();

    const { ok, status, data } = await apiJson("/api/admin/affiliate");
    isLoading = false;

    if (!ok || !data?.ok) {
      if (status === 401 || status === 403) {
        loadError = "Akses ditolak. Halaman ini hanya dapat diakses oleh Administrator berwenang.";
      } else {
        loadError = data?.message || "Gagal memuat data Admin Affiliate dari server.";
      }
      renderErrorState();
      return;
    }

    adminData = data;
    if (!settingsDraft || !isSettingsDirty()) {
      settingsDraft = cloneSettings(data.settings);
    }
    if (!preserveFilter) {
      wdFilter = "pending";
      commFilter = "all";
      searchQuery = "";
    }
    if ($("navPendingWithdrawCount")) {
      $("navPendingWithdrawCount").textContent = String(data.summary?.pendingWithdrawCount || 0);
    }
    renderAll();
  }

  function renderLoading() {
    const root = $("admAffRoot");
    if (!root) return;
    root.innerHTML = `
      <div class="aa-kpis" aria-busy="true" aria-label="Memuat ringkasan affiliate">
        <div class="aa-skel"></div>
        <div class="aa-skel"></div>
        <div class="aa-skel"></div>
        <div class="aa-skel"></div>
      </div>
      <div class="aa-box" style="padding:32px; text-align:center;">
        <p class="aa-intro">Memuat data pengajuan pencairan, komisi, dan pengaturan affiliate…</p>
      </div>
    `;
  }

  function renderErrorState() {
    const root = $("admAffRoot");
    if (!root) return;
    root.innerHTML = `
      <section class="aa-box">
        <div class="aa-empty">
          <span class="aa-empty-ico aa-tone-red">${iconSvg("alert")}</span>
          <h3>Gagal memuat data</h3>
          <p>${esc(loadError || "Terjadi kendala saat menghubungi server.")}</p>
          <button type="button" class="aa-btn aa-btn-primary" id="admAffBtnRetry" style="margin-top:8px;">Muat ulang</button>
        </div>
      </section>
    `;
    $("admAffBtnRetry")?.addEventListener("click", () => void loadAdminAffiliate({ preserveFilter: true }));
  }

  // ==================== NAVIGATION & SHELL ====================
  function jumpToTab(nextTab, opts = {}) {
    if (activeTab === 3 && nextTab !== 3 && isSettingsDirty()) {
      openDrawer("Perubahan belum disimpan", `
        <p class="aa-intro" style="margin:0;">Anda memiliki perubahan draf pada Pengaturan komisi yang belum disimpan ke server.</p>
        <button type="button" class="aa-btn aa-btn-primary aa-btn-wide" id="aaStaySettings">Kembali ke pengaturan</button>
        <button type="button" class="aa-btn aa-btn-warn aa-btn-wide" id="aaDiscardAndLeave">Buang draf &amp; pindah tab</button>
      `, () => {
        $("aaStaySettings")?.addEventListener("click", () => closeDrawer());
        $("aaDiscardAndLeave")?.addEventListener("click", () => {
          settingsDraft = cloneSettings(adminData?.settings);
          closeDrawer();
          jumpToTab(nextTab, opts);
        });
      });
      return;
    }

    closeDrawer();
    activeTab = nextTab;
    if (opts.wdFilter) wdFilter = opts.wdFilter;
    if (opts.commFilter) commFilter = opts.commFilter;
    if (opts.search !== undefined) searchQuery = opts.search;
    else searchQuery = "";
    renderAll();
    $("admAffTabs")?.scrollIntoView({ block: "nearest" });
  }

  function renderAll() {
    const root = $("admAffRoot");
    if (!root || !adminData) return;

    const sum = adminData.summary || {};
    const cfg = adminData.settings || {};
    const pendingCount = Number(sum.pendingWithdrawCount) || 0;
    const pendingAmount = Number(sum.pendingWithdrawAmount) || 0;
    const totalAff = Number(sum.totalAffiliates) || 0;
    const totalSales = Number(sum.totalSales) || 0;
    const totalClicks = Number(sum.totalClicks) || 0;
    const totalComm = Number(sum.totalCommission) || 0;

    const cards = [
      {
        hero: true,
        tone: "blue",
        icon: "wallet",
        label: "Antrean pencairan",
        num: formatRp(pendingAmount),
        sub: pendingCount > 0 ? `${pendingCount} pengajuan menunggu` : "Tidak ada antrean menunggu",
        tab: 0,
        wdFilter: "pending",
      },
      {
        hero: false,
        tone: "purple",
        icon: "users",
        label: "Affiliate aktif",
        num: String(totalAff),
        sub: "Lihat daftar affiliate",
        tab: 2,
      },
      {
        hero: false,
        tone: "blue",
        icon: "bag",
        label: "Penjualan referral",
        num: String(totalSales),
        sub: `${totalClicks.toLocaleString("id-ID")} klik link referral`,
        tab: 1,
      },
      {
        hero: false,
        tone: "green",
        icon: "bank",
        label: "Komisi terbentuk",
        num: formatRp(totalComm),
        sub: `Dari ${totalSales} transaksi terverifikasi`,
        tab: 1,
      },
    ];

    const tabs = [
      { idx: 0, label: "Pencairan", icon: "wallet", count: pendingCount },
      { idx: 1, label: "Komisi", icon: "list", count: null },
      { idx: 2, label: "Affiliate", icon: "users", count: null },
      { idx: 3, label: "Pengaturan", icon: "settings", count: null },
    ];

    root.innerHTML = `
      <div class="aa-kpis" id="admAffCards">
        ${cards
          .map(
            (c, i) => `
          <button type="button" class="aa-metric ${c.hero ? "is-hero" : ""}" data-aa-card="${i}">
            <span class="aa-metric-label">${esc(c.label)}</span>
            <em class="aa-metric-ico ${c.hero ? "" : `aa-tone-${c.tone}`}">${iconSvg(c.icon)}</em>
            <span class="aa-metric-num">${esc(c.num)}</span>
            <span class="aa-metric-sub">${esc(c.sub)}</span>
          </button>`
          )
          .join("")}
      </div>

      <div class="aa-summary" id="admAffSummary" aria-label="Ringkasan aturan program tersimpan">
        <span class="aa-stat ${cfg.enabled ? "aa-tone-green" : "aa-tone-amber"}">${cfg.enabled ? "Program aktif" : "Program nonaktif"}</span>
        <span>Komisi <b>${esc(rateText(cfg))}</b></span>
        <i class="aa-summary-split" aria-hidden="true"></i>
        <span>Minimum <b>${esc(formatRp(cfg.minWithdrawAmount ?? 50000))}</b></span>
        <i class="aa-summary-split" aria-hidden="true"></i>
        <span>Cookie <b>${esc(String(cfg.cookieDays ?? 30))} hari</b></span>
        <button type="button" class="aa-btn aa-btn-flat aa-summary-action" id="admAffShortcutSettings">
          ${iconSvg("settings")}
          <span>Atur program</span>
        </button>
      </div>

      <nav class="aa-tabs" id="admAffTabs" role="tablist" aria-label="Bagian administrasi affiliate">
        ${tabs
          .map(
            (t) => `
          <button type="button" class="aa-tab" role="tab" aria-selected="${activeTab === t.idx ? "true" : "false"}" data-aa-tab="${t.idx}">
            ${iconSvg(t.icon)}
            <span>${esc(t.label)}</span>
            ${t.count !== null ? `<span class="aa-tab-count">${t.count}</span>` : ""}
          </button>`
          )
          .join("")}
      </nav>

      <div id="admAffPanel"></div>
    `;

    root.querySelectorAll("[data-aa-card]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = cards[Number(btn.dataset.aaCard)];
        if (c) jumpToTab(c.tab, { wdFilter: c.wdFilter });
      });
    });

    $("admAffShortcutSettings")?.addEventListener("click", () => jumpToTab(3));

    root.querySelectorAll("[data-aa-tab]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToTab(Number(btn.dataset.aaTab)));
    });

    if (activeTab === 0) renderTabPayouts();
    else if (activeTab === 1) renderTabCommissions();
    else if (activeTab === 2) renderTabAffiliates();
    else renderTabSettings();
  }

  // ==================== TAB 1: PENCAIRAN ====================
  function renderTabPayouts() {
    const panel = $("admAffPanel");
    if (!panel || !adminData) return;

    const all = Array.isArray(adminData.withdrawals) ? adminData.withdrawals : [];
    const pendingInList = all.filter((w) => w.status === "pending").length;
    const pendingTotal = Number(adminData.summary?.pendingWithdrawCount ?? pendingInList);

    const filterOpts = [
      { id: "pending", label: `Menunggu (${pendingTotal})` },
      { id: "paid", label: "Dibayar" },
      { id: "rejected", label: "Ditolak" },
      { id: "all", label: "Semua" },
    ];

    const q = searchQuery.trim().toLowerCase();
    const filtered = all.filter((w) => {
      const matchStatus = wdFilter === "all" || w.status === wdFilter;
      if (!matchStatus) return false;
      if (!q) return true;
      return (
        String(w.code || "").toLowerCase().includes(q) ||
        String(w.userName || "").toLowerCase().includes(q) ||
        String(w.userEmail || "").toLowerCase().includes(q) ||
        String(w.referralCode || "").toLowerCase().includes(q) ||
        String(w.bankName || "").toLowerCase().includes(q)
      );
    });

    let bodyHtml = "";
    if (!filtered.length) {
      const noRecordsAtAll = all.length === 0;
      const allReviewed = !noRecordsAtAll && wdFilter === "pending" && !q;
      const title = noRecordsAtAll
        ? "Belum ada pengajuan"
        : allReviewed
          ? "Semua pengajuan sudah ditinjau"
          : "Tidak ada hasil pencarian";
      const desc = noRecordsAtAll
        ? "Pengajuan pencairan komisi dari member aktif akan muncul di sini."
        : allReviewed
          ? "Tidak ada antrean yang menunggu saat ini. Buka tab Semua untuk meninjau riwayat pembayaran sebelumnya."
          : "Tidak ditemukan pengajuan yang cocok dengan kata kunci atau filter aktif.";
      const ctaLabel = noRecordsAtAll ? "Lihat affiliate" : allReviewed ? "Lihat riwayat" : "Tampilkan semua";

      bodyHtml = `
        <div class="aa-empty">
          <span class="aa-empty-ico">${iconSvg(allReviewed || noRecordsAtAll ? "wallet" : "search")}</span>
          <h3>${esc(title)}</h3>
          <p>${esc(desc)}</p>
          <button type="button" class="aa-btn aa-btn-flat" id="aaEmptyAction">
            <span>${esc(ctaLabel)}</span>${iconSvg("arrow")}
          </button>
        </div>`;
    } else {
      const statusMeta = {
        pending: { label: "Menunggu", cls: "aa-tone-amber" },
        paid: { label: "Dibayar", cls: "aa-tone-green" },
        rejected: { label: "Ditolak", cls: "aa-tone-red" },
      };

      const rowsHtml = filtered
        .map((w) => {
          const st = statusMeta[w.status] || { label: w.status || "Menunggu", cls: "aa-tone-amber" };
          const isPending = w.status === "pending";
          return `
            <tr>
              <td class="aa-col-name">
                <div class="aa-name-cell">
                  <span class="aa-initial" aria-hidden="true">${esc(initialsFor(w.userName))}</span>
                  <div>
                    <b>${esc(w.userName || "Member")}</b>
                    <span class="aa-cell-sub">${esc(w.referralCode || w.userId || "—")}</span>
                  </div>
                </div>
              </td>
              <td>
                <span class="aa-mini-label">Pengajuan</span>
                <b>${esc(w.code || "—")}</b>
                <span class="aa-cell-sub">${esc(formatDate(w.createdAt))}</span>
              </td>
              <td>
                <span class="aa-mini-label">Tujuan</span>
                <span>${esc(w.bankName || "—")}</span>
                <span class="aa-cell-sub">${esc(maskAccountNumber(w.accountNumber))}</span>
              </td>
              <td class="aa-cash">
                <span class="aa-mini-label">Nominal</span>
                ${esc(formatRp(w.amount))}
              </td>
              <td>
                <span class="aa-mini-label">Status</span>
                <span class="aa-stat ${st.cls}">${esc(st.label)}</span>
              </td>
              <td class="aa-col-act">
                <button type="button" class="aa-btn ${isPending ? "aa-btn-primary" : "aa-btn-flat"} aa-inspect-wd" data-id="${esc(w.id)}">
                  ${isPending ? "Tinjau" : "Detail"}
                </button>
              </td>
            </tr>`;
        })
        .join("");

      bodyHtml = `
        <table class="aa-table">
          <thead>
            <tr>
              <th>Affiliate</th>
              <th>Pengajuan</th>
              <th>Tujuan</th>
              <th class="aa-cash">Nominal</th>
              <th>Status</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="aa-table-foot">
          <span>Menampilkan ${filtered.length} dari ${all.length} entri pengajuan</span>
          <span>Ringkasan KPI mencakup seluruh data server; daftar menampilkan hingga 100 entri terbaru.</span>
        </div>`;
    }

    panel.innerHTML = `
      <section class="aa-box">
        <div class="aa-tabhead">
          <div>
            <h2>Pengajuan pencairan</h2>
            <p class="aa-intro">Periksa nominal, penerima, dan bukti transfer manual sebelum mencatat status pembayaran.</p>
          </div>
          <button type="button" class="aa-btn aa-btn-flat" id="aaBtnGuide">
            ${iconSvg("book")}<span>Panduan</span>
          </button>
        </div>

        <div class="aa-tools">
          <label class="aa-search">
            ${iconSvg("search")}
            <input type="search" id="aaSearchInput" placeholder="Cari nama, kode pengajuan, atau bank…" value="${esc(searchQuery)}" aria-label="Cari pengajuan pencairan" />
          </label>
          <div class="aa-filters" role="group" aria-label="Filter status pencairan">
            ${filterOpts
              .map(
                (f) => `
              <button type="button" class="aa-filter-btn" aria-pressed="${wdFilter === f.id ? "true" : "false"}" data-aa-wd-filter="${f.id}">
                ${esc(f.label)}
              </button>`
              )
              .join("")}
          </div>
        </div>

        <div id="aaRowsBody">${bodyHtml}</div>
      </section>
    `;

    $("aaBtnGuide")?.addEventListener("click", openGuideDrawer);
    bindSearchInput(() => renderTabPayouts());

    panel.querySelectorAll("[data-aa-wd-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        wdFilter = btn.dataset.aaWdFilter;
        renderTabPayouts();
      });
    });

    $("aaEmptyAction")?.addEventListener("click", () => {
      if (all.length === 0) jumpToTab(2);
      else {
        searchQuery = "";
        wdFilter = "all";
        renderTabPayouts();
      }
    });

    panel.querySelectorAll(".aa-inspect-wd").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = all.find((x) => x.id === btn.dataset.id);
        if (w) openPayoutDetailDrawer(w);
      });
    });
  }

  function openGuideDrawer() {
    openDrawer("Alur pencairan manual", `
      <div>
        <h3 style="margin:0 0 4px; font-size:15px;">1. Tinjau pengajuan</h3>
        <p class="aa-intro" style="margin:0;">Periksa identitas affiliate, nominal, bank/e-wallet tujuan, dan nama pemilik rekening.</p>
      </div>
      <div>
        <h3 style="margin:0 0 4px; font-size:15px;">2. Lakukan transfer di luar aplikasi</h3>
        <p class="aa-intro" style="margin:0;">Lakukan transfer manual melalui m-banking / e-wallet Anda. Jika hasil transfer belum pasti, biarkan pengajuan tetap berstatus <strong>Menunggu</strong>.</p>
      </div>
      <div>
        <h3 style="margin:0 0 4px; font-size:15px;">3. Catat hasil transfer</h3>
        <p class="aa-intro" style="margin:0;">Masukkan nomor referensi transfer yang unik untuk menandai <strong>Dibayar</strong>, atau pilih <strong>Tolak</strong> dengan alasan jelas agar saldo dikembalikan ke member.</p>
      </div>
      <div class="aa-callout aa-tone-blue">
        Penandaan status di dashboard ini mencatat hasil transfer manual dan <strong>tidak mengirim uang secara otomatis</strong>.
      </div>
    `);
  }

  function buildPayoutReceiptHtml(w, revealFullAccount = false) {
    const statusMap = {
      pending: { label: "Menunggu", cls: "aa-tone-amber" },
      paid: { label: "Dibayar", cls: "aa-tone-green" },
      rejected: { label: "Ditolak", cls: "aa-tone-red" },
    };
    const st = statusMap[w.status] || { label: w.status || "Menunggu", cls: "aa-tone-amber" };
    const accNumDisplay = revealFullAccount ? (w.accountNumber || "—") : maskAccountNumber(w.accountNumber);

    return `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <span class="aa-stat ${st.cls}">${esc(st.label)}</span>
        <code style="font-weight:700; font-size:13px;">${esc(w.code || w.id)}</code>
      </div>

      <div class="aa-name-cell">
        <span class="aa-initial" aria-hidden="true">${esc(initialsFor(w.userName))}</span>
        <div>
          <b>${esc(w.userName || "Member")}</b>
          <span class="aa-cell-sub">${esc(w.userEmail || "")} · Kode: ${esc(w.referralCode || "—")}</span>
        </div>
      </div>

      <div class="aa-receipt">
        <div class="aa-data-row"><span>Bank / E-Wallet</span><b>${esc(w.bankName || "—")}</b></div>
        <div class="aa-data-row">
          <span>Nomor rekening</span>
          <b id="aaDrawerAccNum">${esc(accNumDisplay)}</b>
        </div>
        <div class="aa-data-row"><span>Atas nama</span><b>${esc(w.accountHolder || "—")}</b></div>
        <div class="aa-data-row"><span>Diajukan</span><b>${esc(formatDate(w.createdAt))}</b></div>
        <div class="aa-data-row aa-receipt-total"><span>Nominal pencairan</span><b>${esc(formatRp(w.amount))}</b></div>
      </div>
    `;
  }

  function openPayoutDetailDrawer(w) {
    let revealed = false;

    const renderBody = () => {
      const revealBtn = w.accountNumber
        ? `<button type="button" class="aa-btn aa-btn-flat" id="aaToggleFullAcc" style="align-self:flex-start; padding-left:4px;">
             ${iconSvg("eye")}<span>${revealed ? "Sembunyikan nomor rekening" : "Tampilkan nomor rekening lengkap"}</span>
           </button>`
        : "";

      let footerSection = "";
      if (w.status === "pending") {
        footerSection = `
          <div class="aa-callout aa-tone-amber">
            Penandaan status <strong>tidak memindahkan uang</strong>. Gunakan tombol di bawah hanya setelah transfer manual berhasil dan bukti telah diperiksa.
          </div>
          <button type="button" class="aa-btn aa-btn-primary aa-btn-wide" id="aaStartPay">
            ${iconSvg("check")}<span>Catat transfer berhasil</span>
          </button>
          <button type="button" class="aa-btn aa-btn-warn aa-btn-wide" id="aaStartReject">
            Tolak pengajuan
          </button>
          <button type="button" class="aa-btn aa-btn-flat aa-btn-wide" id="aaKeepPending">
            Biarkan menunggu
          </button>`;
      } else if (w.status === "paid") {
        footerSection = `
          <div class="aa-record-note">
            <div class="aa-data-row" style="padding:4px 0;"><span>Referensi transfer</span><b>${esc(w.transferRef || "Tidak dicatat")}</b></div>
            <div class="aa-data-row" style="padding:4px 0;"><span>Waktu dicatat</span><b>${esc(formatDate(w.processedAt))}</b></div>
            <div class="aa-data-row" style="padding:4px 0;"><span>Dicatat oleh</span><b>${esc(w.processedBy || "Admin")}</b></div>
            ${w.adminNote ? `<div class="aa-data-row" style="padding:4px 0;"><span>Catatan</span><b>${esc(w.adminNote)}</b></div>` : ""}
          </div>
          <button type="button" class="aa-btn aa-btn-wide" id="aaCloseDone">Tutup</button>`;
      } else {
        footerSection = `
          <div class="aa-record-note">
            <strong>Alasan penolakan</strong>
            <div style="margin-top:4px;">${esc(w.adminNote || "Tidak ada catatan alasan.")}</div>
            <div class="aa-cell-sub" style="margin-top:8px;">Diproses ${esc(formatDate(w.processedAt))} oleh ${esc(w.processedBy || "Admin")}</div>
          </div>
          <button type="button" class="aa-btn aa-btn-wide" id="aaCloseDone">Tutup</button>`;
      }

      openDrawer("Rincian pencairan", buildPayoutReceiptHtml(w, revealed) + revealBtn + footerSection, () => {
        $("aaToggleFullAcc")?.addEventListener("click", () => {
          revealed = !revealed;
          renderBody();
        });
        $("aaStartPay")?.addEventListener("click", () => openConfirmPaidDrawer(w));
        $("aaStartReject")?.addEventListener("click", () => openConfirmRejectDrawer(w));
        $("aaKeepPending")?.addEventListener("click", () => closeDrawer());
        $("aaCloseDone")?.addEventListener("click", () => closeDrawer());
      });
    };

    renderBody();
  }

  function openConfirmPaidDrawer(w) {
    openDrawer("Konfirmasi pencatatan transfer", `
      ${buildPayoutReceiptHtml(w, false)}
      <div class="aa-field">
        <label for="aaPayRef">Nomor referensi / bukti transfer</label>
        <input id="aaPayRef" type="text" maxlength="120" placeholder="Contoh: TRF-BCA-20261218-001" autocomplete="off" />
      </div>
      <div class="aa-field">
        <label for="aaPayNote">Catatan tambahan (opsional)</label>
        <input id="aaPayNote" type="text" maxlength="240" placeholder="Contoh: Transfer via m-BCA" autocomplete="off" />
      </div>
      <label class="aa-check-row">
        <input type="checkbox" id="aaPayVerified" />
        <span>Saya sudah mencocokkan nominal <strong>${esc(formatRp(w.amount))}</strong>, rekening tujuan, dan bukti transfer yang berhasil.</span>
      </label>
      <div id="aaPayError" class="aa-warn-text" role="alert"></div>
      <button type="button" class="aa-btn aa-btn-primary aa-btn-wide" id="aaBtnCommitPay">Konfirmasi &amp; Tandai Dibayar</button>
      <button type="button" class="aa-btn aa-btn-flat aa-btn-wide" id="aaBtnBackDetail">Kembali</button>
    `, () => {
      $("aaBtnBackDetail")?.addEventListener("click", () => openPayoutDetailDrawer(w));
      $("aaBtnCommitPay")?.addEventListener("click", async () => {
        if (isSubmittingAction) return;
        const ref = ($("aaPayRef")?.value || "").trim();
        const note = ($("aaPayNote")?.value || "").trim();
        const verified = Boolean($("aaPayVerified")?.checked);
        const errEl = $("aaPayError");

        if (!ref) {
          if (errEl) errEl.textContent = "Masukkan nomor referensi transfer yang valid.";
          return;
        }
        const existingPaid = (adminData?.withdrawals || []).filter((x) => x.status === "paid" && x.transferRef);
        if (existingPaid.some((x) => x.transferRef.trim().toLowerCase() === ref.toLowerCase())) {
          if (errEl) errEl.textContent = "Nomor referensi ini sudah pernah dipakai pada pembayaran lain. Gunakan referensi unik.";
          return;
        }
        if (!verified) {
          if (errEl) errEl.textContent = "Centang pernyataan verifikasi nominal dan penerima sebelum mencatat pembayaran.";
          return;
        }

        isSubmittingAction = true;
        const btn = $("aaBtnCommitPay");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Menyimpan pencatatan…";
        }
        if (errEl) errEl.textContent = "";

        const { ok, data } = await apiJson(`/api/admin/affiliate/withdrawals/${encodeURIComponent(w.id)}/process`, {
          method: "POST",
          body: JSON.stringify({ action: "paid", transferRef: ref, adminNote: note }),
        });

        isSubmittingAction = false;
        if (!ok || !data?.ok) {
          if (btn) {
            btn.disabled = false;
            btn.textContent = "Konfirmasi & Tandai Dibayar";
          }
          if (errEl) errEl.textContent = data?.message || "Gagal mencatat pembayaran. Memuat ulang status terbaru…";
          await loadAdminAffiliate({ preserveFilter: true });
          return;
        }

        closeDrawer();
        notify(data.message || `Pencairan ${w.code} ditandai dibayar.`, "success");
        await loadAdminAffiliate({ preserveFilter: true });
      });
    });
  }

  function openConfirmRejectDrawer(w) {
    openDrawer("Tolak pengajuan pencairan?", `
      ${buildPayoutReceiptHtml(w, false)}
      <div class="aa-callout aa-tone-amber">
        Menolak pengajuan akan mengembalikan nominal <strong>${esc(formatRp(w.amount))}</strong> ke saldo tersedia member di server.
      </div>
      <div class="aa-field">
        <label for="aaRejectReason">Alasan penolakan (wajib diisi)</label>
        <textarea id="aaRejectReason" rows="3" maxlength="240" placeholder="Jelaskan apa yang perlu diperbaiki oleh member, misalnya nama rekening tidak cocok."></textarea>
      </div>
      <div id="aaRejectError" class="aa-warn-text" role="alert"></div>
      <button type="button" class="aa-btn aa-btn-wide" id="aaBtnRejectBack">Batal / Kembali</button>
      <button type="button" class="aa-btn aa-btn-danger aa-btn-wide" id="aaBtnCommitReject">Konfirmasi penolakan</button>
    `, () => {
      $("aaBtnRejectBack")?.addEventListener("click", () => openPayoutDetailDrawer(w));
      $("aaBtnCommitReject")?.addEventListener("click", async () => {
        if (isSubmittingAction) return;
        const reason = ($("aaRejectReason")?.value || "").trim();
        const errEl = $("aaRejectError");
        if (!reason) {
          if (errEl) errEl.textContent = "Alasan penolakan wajib diisi agar member tahu perbaikan yang dibutuhkan.";
          return;
        }

        isSubmittingAction = true;
        const btn = $("aaBtnCommitReject");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Memproses penolakan…";
        }
        if (errEl) errEl.textContent = "";

        const { ok, data } = await apiJson(`/api/admin/affiliate/withdrawals/${encodeURIComponent(w.id)}/process`, {
          method: "POST",
          body: JSON.stringify({ action: "rejected", adminNote: reason, transferRef: "" }),
        });

        isSubmittingAction = false;
        if (!ok || !data?.ok) {
          if (btn) {
            btn.disabled = false;
            btn.textContent = "Konfirmasi penolakan";
          }
          if (errEl) errEl.textContent = data?.message || "Gagal menolak pengajuan.";
          await loadAdminAffiliate({ preserveFilter: true });
          return;
        }

        closeDrawer();
        notify(data.message || `Pengajuan ${w.code} ditolak.`, "success");
        await loadAdminAffiliate({ preserveFilter: true });
      });
    });
  }

  // ==================== TAB 2: KOMISI ====================
  function renderTabCommissions() {
    const panel = $("admAffPanel");
    if (!panel || !adminData) return;

    const all = Array.isArray(adminData.commissions) ? adminData.commissions : [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = all.filter((c) => {
      const isUpgrade = c.orderKind === "upgrade_android";
      if (commFilter === "purchase" && isUpgrade) return false;
      if (commFilter === "upgrade_android" && !isUpgrade) return false;
      if (!q) return true;
      return (
        String(c.orderCode || "").toLowerCase().includes(q) ||
        String(c.referrerName || "").toLowerCase().includes(q) ||
        String(c.referrerCode || "").toLowerCase().includes(q) ||
        String(c.planName || "").toLowerCase().includes(q)
      );
    });

    const filterOpts = [
      { id: "all", label: "Semua" },
      { id: "purchase", label: "Pembelian baru" },
      { id: "upgrade_android", label: "Upgrade Android" },
    ];

    let bodyHtml = "";
    if (!filtered.length) {
      const isEmptyAll = all.length === 0;
      bodyHtml = `
        <div class="aa-empty">
          <span class="aa-empty-ico">${iconSvg(isEmptyAll ? "bank" : "search")}</span>
          <h3>${isEmptyAll ? "Belum ada komisi tercatat" : "Tidak ada hasil pencarian"}</h3>
          <p>${
            isEmptyAll
              ? "Komisi otomatis tercatat saat terjadi transaksi berbayar yang memenuhi syarat melalui link referral."
              : "Coba ubah kata kunci pencarian atau pilih filter Semua."
          }</p>
          <button type="button" class="aa-btn aa-btn-flat" id="aaCommEmptyBtn">
            <span>${isEmptyAll ? "Lihat affiliate" : "Tampilkan semua"}</span>${iconSvg("arrow")}
          </button>
        </div>`;
    } else {
      const rowsHtml = filtered
        .map((c) => {
          const isUpgrade = c.orderKind === "upgrade_android";
          const isRevoked = c.status === "revoked";
          return `
            <tr>
              <td class="aa-col-name">
                <div class="aa-name-cell">
                  <span class="aa-initial" aria-hidden="true">${esc(initialsFor(c.referrerName))}</span>
                  <div>
                    <b>${esc(c.referrerName || "Affiliate")}</b>
                    <span class="aa-cell-sub">${esc(c.referrerCode || "—")}</span>
                  </div>
                </div>
              </td>
              <td>
                <span class="aa-mini-label">Transaksi</span>
                <b>${esc(c.planName || (isUpgrade ? "Upgrade Smartphone Android" : "Lisensi Arva Nexmus"))}</b>
                <span class="aa-cell-sub">${esc(c.orderCode || c.id)} · ${isUpgrade ? "Upgrade Android" : "Pembelian baru"} · ${esc(formatDate(c.createdAt))}</span>
              </td>
              <td>
                <span class="aa-mini-label">Harga jual bersih</span>
                ${esc(formatRp(c.orderAmount))}
              </td>
              <td class="aa-cash">
                <span class="aa-mini-label">Komisi</span>
                <div>${esc(formatRp(c.commissionAmount))}</div>
                <span class="aa-cell-sub" style="color:${isRevoked ? "var(--aa-red)" : "var(--aa-green)"};">${isRevoked ? "Dicabut" : "Disetujui"}</span>
              </td>
              <td class="aa-col-act">
                <button type="button" class="aa-btn aa-btn-flat aa-inspect-comm" data-id="${esc(c.id)}">Rincian</button>
              </td>
            </tr>`;
        })
        .join("");

      bodyHtml = `
        <table class="aa-table">
          <thead>
            <tr>
              <th>Affiliate</th>
              <th>Transaksi</th>
              <th>Harga bersih</th>
              <th class="aa-cash">Komisi</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="aa-table-foot">
          <span>Menampilkan ${filtered.length} dari ${all.length} transaksi komisi</span>
          <span>Setiap baris memakai tarif historis saat transaksi terjadi.</span>
        </div>`;
    }

    panel.innerHTML = `
      <section class="aa-box">
        <div class="aa-tabhead">
          <div>
            <h2>Riwayat komisi</h2>
            <p class="aa-intro">Lihat dasar perhitungan komisi tiap transaksi pembelian baru maupun upgrade Android.</p>
          </div>
        </div>
        <div class="aa-tools">
          <label class="aa-search">
            ${iconSvg("search")}
            <input type="search" id="aaSearchInput" placeholder="Cari nama affiliate, kode referral, atau ID transaksi…" value="${esc(searchQuery)}" aria-label="Cari riwayat komisi" />
          </label>
          <div class="aa-filters" role="group" aria-label="Filter jenis transaksi">
            ${filterOpts
              .map(
                (f) => `
              <button type="button" class="aa-filter-btn" aria-pressed="${commFilter === f.id ? "true" : "false"}" data-aa-comm-filter="${f.id}">
                ${esc(f.label)}
              </button>`
              )
              .join("")}
          </div>
        </div>
        <div id="aaRowsBody">${bodyHtml}</div>
      </section>
    `;

    bindSearchInput(() => renderTabCommissions());

    panel.querySelectorAll("[data-aa-comm-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        commFilter = btn.dataset.aaCommFilter;
        renderTabCommissions();
      });
    });

    $("aaCommEmptyBtn")?.addEventListener("click", () => {
      if (all.length === 0) jumpToTab(2);
      else {
        searchQuery = "";
        commFilter = "all";
        renderTabCommissions();
      }
    });

    panel.querySelectorAll(".aa-inspect-comm").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = all.find((x) => x.id === btn.dataset.id);
        if (c) openCommissionDetailDrawer(c);
      });
    });
  }

  function openCommissionDetailDrawer(c) {
    const hasHistRate = c.commissionRate !== undefined && c.commissionRate !== null && c.commissionType;
    const rateLabel = hasHistRate
      ? c.commissionType === "fixed"
        ? `${formatRp(c.commissionRate)} (nominal tetap)`
        : `${c.commissionRate}%`
      : "Tarif historis tidak tercatat";
    const isRevoked = c.status === "revoked";

    openDrawer("Rincian komisi", `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <span class="aa-stat ${isRevoked ? "aa-tone-red" : "aa-tone-green"}">${isRevoked ? "Dicabut" : "Disetujui"}</span>
        <code style="font-weight:700; font-size:13px;">${esc(c.orderCode || c.id)}</code>
      </div>
      <div class="aa-name-cell">
        <span class="aa-initial" aria-hidden="true">${esc(initialsFor(c.referrerName))}</span>
        <div>
          <b>${esc(c.referrerName || "Affiliate")}</b>
          <span class="aa-cell-sub">${esc(c.referrerEmail || "")} · Kode: ${esc(c.referrerCode || "—")}</span>
        </div>
      </div>
      <div class="aa-receipt">
        <div class="aa-data-row"><span>Produk</span><b>${esc(c.planName || "Lisensi Arva Nexmus")}</b></div>
        <div class="aa-data-row"><span>Jenis transaksi</span><b>${c.orderKind === "upgrade_android" ? "Upgrade Android" : "Pembelian baru"}</b></div>
        <div class="aa-data-row"><span>Pembeli</span><b>${esc(c.buyerEmailMasked || "—")}</b></div>
        <div class="aa-data-row"><span>Waktu tercatat</span><b>${esc(formatDate(c.createdAt))}</b></div>
        <div class="aa-data-row"><span>Harga jual bersih</span><b>${esc(formatRp(c.orderAmount))}</b></div>
        <div class="aa-data-row"><span>Tarif saat transaksi</span><b>${esc(rateLabel)}</b></div>
        <div class="aa-data-row aa-receipt-total"><span>Nilai komisi</span><b>${esc(formatRp(c.commissionAmount))}</b></div>
      </div>
      ${
        isRevoked
          ? `<div class="aa-callout aa-tone-red">Komisi dicabut${c.revokeReason ? `: ${esc(c.revokeReason)}` : ""}.</div>`
          : `<p class="aa-intro" style="margin:0;">Nilai komisi di atas dihitung dari tarif historis saat transaksi diverifikasi dan tidak berubah oleh pengaturan terbaru.</p>`
      }
      <button type="button" class="aa-btn aa-btn-wide" id="aaCommClose">Tutup</button>
    `, () => {
      $("aaCommClose")?.addEventListener("click", () => closeDrawer());
    });
  }

  // ==================== TAB 3: AFFILIATE ====================
  function renderTabAffiliates() {
    const panel = $("admAffPanel");
    if (!panel || !adminData) return;

    const all = Array.isArray(adminData.affiliates) ? adminData.affiliates : [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = all.filter((a) => {
      if (!q) return true;
      return (
        String(a.name || "").toLowerCase().includes(q) ||
        String(a.email || "").toLowerCase().includes(q) ||
        String(a.code || "").toLowerCase().includes(q)
      );
    });

    let bodyHtml = "";
    if (!filtered.length) {
      const isEmptyAll = all.length === 0;
      bodyHtml = `
        <div class="aa-empty">
          <span class="aa-empty-ico">${iconSvg(isEmptyAll ? "users" : "search")}</span>
          <h3>${isEmptyAll ? "Belum ada peserta affiliate" : "Tidak ada hasil pencarian"}</h3>
          <p>${
            isEmptyAll
              ? "Member yang memenuhi syarat dan membuka halaman Affiliate Saya akan otomatis terdaftar di sini."
              : "Tidak ditemukan peserta affiliate dengan kata kunci tersebut."
          }</p>
          ${!isEmptyAll ? `<button type="button" class="aa-btn aa-btn-flat" id="aaAffResetSearch">Tampilkan semua</button>` : ""}
        </div>`;
    } else {
      const rowsHtml = filtered
        .map(
          (a) => `
          <tr>
            <td class="aa-col-name">
              <div class="aa-name-cell">
                <span class="aa-initial" aria-hidden="true">${esc(initialsFor(a.name))}</span>
                <div>
                  <b>${esc(a.name || "Member")}</b>
                  <span class="aa-cell-sub">${esc(a.code || "—")} · ${esc(a.email || "")}</span>
                </div>
              </div>
            </td>
            <td>
              <span class="aa-mini-label">Klik referral</span>
              ${esc(String(Number(a.clicks) || 0))}
            </td>
            <td>
              <span class="aa-mini-label">Penjualan</span>
              ${esc(String(Number(a.totalSales) || 0))}
            </td>
            <td class="aa-cash">
              <span class="aa-mini-label">Komisi terbentuk</span>
              ${esc(formatRp(a.totalEarned || 0))}
            </td>
            <td class="aa-col-act">
              <button type="button" class="aa-btn aa-btn-flat aa-inspect-aff" data-uid="${esc(a.userId)}">Lihat profil</button>
            </td>
          </tr>`
        )
        .join("");

      bodyHtml = `
        <table class="aa-table">
          <thead>
            <tr>
              <th>Affiliate</th>
              <th>Klik</th>
              <th>Penjualan</th>
              <th class="aa-cash">Komisi terbentuk</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="aa-table-foot">
          <span>Menampilkan ${filtered.length} dari ${all.length} peserta affiliate</span>
          <span>Peserta tanpa penjualan tetap terdaftar aktif sesuai eligibilitas lisensi.</span>
        </div>`;
    }

    panel.innerHTML = `
      <section class="aa-box">
        <div class="aa-tabhead">
          <div>
            <h2>Daftar affiliate</h2>
            <p class="aa-intro">Pilih peserta untuk melihat rincian klik, penjualan, saldo tersedia, dan riwayat komisinya.</p>
          </div>
        </div>
        <div class="aa-tools">
          <label class="aa-search">
            ${iconSvg("search")}
            <input type="search" id="aaSearchInput" placeholder="Cari nama, email, atau kode referral…" value="${esc(searchQuery)}" aria-label="Cari peserta affiliate" />
          </label>
        </div>
        <div id="aaRowsBody">${bodyHtml}</div>
      </section>
    `;

    bindSearchInput(() => renderTabAffiliates());
    $("aaAffResetSearch")?.addEventListener("click", () => {
      searchQuery = "";
      renderTabAffiliates();
    });

    panel.querySelectorAll(".aa-inspect-aff").forEach((btn) => {
      btn.addEventListener("click", () => {
        const aff = all.find((x) => x.userId === btn.dataset.uid);
        if (aff) openAffiliateProfileDrawer(aff);
      });
    });
  }

  function openAffiliateProfileDrawer(aff) {
    openDrawer("Profil affiliate", `
      <div class="aa-name-cell">
        <span class="aa-initial" aria-hidden="true">${esc(initialsFor(aff.name))}</span>
        <div>
          <b>${esc(aff.name || "Member")}</b>
          <span class="aa-cell-sub">${esc(aff.email || "")} · Kode: <code>${esc(aff.code || "—")}</code></span>
        </div>
      </div>
      <div class="aa-receipt">
        <div class="aa-data-row"><span>Klik referral</span><b>${esc(String(Number(aff.clicks) || 0))}</b></div>
        <div class="aa-data-row"><span>Penjualan terverifikasi</span><b>${esc(String(Number(aff.totalSales) || 0))}</b></div>
        <div class="aa-data-row"><span>Komisi terbentuk</span><b>${esc(formatRp(aff.totalEarned || 0))}</b></div>
        <div class="aa-data-row"><span>Saldo tersedia</span><b>${esc(formatRp(aff.availableBalance || 0))}</b></div>
        <div class="aa-data-row"><span>Pencairan menunggu</span><b>${esc(formatRp(aff.pendingWithdraw || 0))}</b></div>
        <div class="aa-data-row"><span>Sudah dibayar</span><b>${esc(formatRp(aff.totalPaidOut || 0))}</b></div>
        <div class="aa-data-row"><span>Rekening tersimpan</span><b>${aff.bankName ? `${esc(aff.bankName)} · ${esc(maskAccountNumber(aff.accountNumber))}` : "Belum diisi"}</b></div>
      </div>
      <button type="button" class="aa-btn aa-btn-primary aa-btn-wide" id="aaAffViewComms">Lihat transaksi komisi affiliate ini</button>
      <button type="button" class="aa-btn aa-btn-wide" id="aaAffClose">Tutup</button>
    `, () => {
      $("aaAffClose")?.addEventListener("click", () => closeDrawer());
      $("aaAffViewComms")?.addEventListener("click", () => {
        closeDrawer();
        jumpToTab(1, { commFilter: "all", search: aff.code || aff.name || "" });
      });
    });
  }

  // ==================== TAB 4: PENGATURAN + SIMULASI ====================
  function renderTabSettings() {
    const panel = $("admAffPanel");
    if (!panel || !adminData) return;
    if (!settingsDraft) settingsDraft = cloneSettings(adminData.settings);

    const d = settingsDraft;
    const isFixed = d.commissionType === "fixed";

    panel.innerHTML = `
      <div class="aa-cols">
        <section class="aa-box aa-settings-pad">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <div>
              <h2 style="margin:0; font-size:19px;">Aturan komisi</h2>
              <p class="aa-intro">Perubahan hanya berlaku sebagai draf sampai Anda meninjau dan menyimpannya ke server.</p>
            </div>
          </div>

          <div class="aa-switch" role="group" aria-label="Satuan komisi">
            <button type="button" aria-pressed="${!isFixed ? "true" : "false"}" data-aa-unit="percent">Persentase (%)</button>
            <button type="button" aria-pressed="${isFixed ? "true" : "false"}" data-aa-unit="fixed">Nominal tetap (Rp)</button>
          </div>

          <div class="aa-fields">
            <div class="aa-field">
              <label for="aaSetRate">${isFixed ? "Komisi per transaksi (Rp)" : "Komisi per transaksi (%)"}</label>
              <input id="aaSetRate" type="number" min="0" max="${isFixed ? "10000000" : "90"}" step="1" value="${d.commissionValue ?? ""}" placeholder="${isFixed ? "Contoh: 45000" : "Contoh: 30"}" />
            </div>
            <div class="aa-field">
              <label for="aaSetMinWd">Minimum pencairan (Rp)</label>
              <input id="aaSetMinWd" type="number" min="1000" max="10000000" step="1000" value="${d.minWithdrawAmount ?? ""}" />
            </div>
            <div class="aa-field" style="grid-column:1 / -1;">
              <label for="aaSetCookie">Masa berlaku cookie (hari)</label>
              <input id="aaSetCookie" type="number" min="1" max="365" step="1" value="${d.cookieDays ?? ""}" />
              <small class="aa-cell-sub" style="margin-top:6px;">Cookie menentukan berapa hari kunjungan dari link referral tetap dikaitkan dengan transaksi pembelian.</small>
            </div>
          </div>

          <h3 style="margin:22px 0 4px; font-size:15px;">Ketentuan peserta &amp; cakupan</h3>
          <label class="aa-toggle-row">
            <span>
              <strong>Program affiliate aktif</strong>
              <small>Aktifkan atau jeda partisipasi dan pencatatan komisi baru untuk seluruh member.</small>
            </span>
            <input type="checkbox" role="switch" id="aaSetEnabled" ${d.enabled ? "checked" : ""} />
          </label>
          <label class="aa-toggle-row">
            <span>
              <strong>Wajib memiliki lisensi aktif</strong>
              <small>Batasi akses link referral hanya untuk member yang memiliki lisensi aktif.</small>
            </span>
            <input type="checkbox" role="switch" id="aaSetRequireLic" ${d.requireActiveLicense ? "checked" : ""} />
          </label>
          <label class="aa-toggle-row" style="border-bottom:0;">
            <span>
              <strong>Komisi untuk upgrade Android</strong>
              <small>Sertakan transaksi tambahan upgrade smartphone Android yang memenuhi syarat.</small>
            </span>
            <input type="checkbox" role="switch" id="aaSetUpgrades" ${d.includeUpgrades ? "checked" : ""} />
          </label>

          <div id="aaSetError" class="aa-warn-text" role="alert"></div>

          <div class="aa-settings-foot">
            <button type="button" class="aa-btn aa-btn-flat" id="aaSetDiscard">Batalkan perubahan</button>
            <button type="button" class="aa-btn aa-btn-primary" id="aaSetReview">Tinjau perubahan</button>
          </div>
          <small class="aa-cell-sub" style="margin-top:10px;">Catatan: Setiap perubahan pengaturan yang disimpan tercatat di log Aktivitas sistem.</small>
        </section>

        <aside class="aa-box aa-settings-pad" aria-label="Simulasi komisi langsung">
          <div style="display:flex; align-items:center; gap:9px;">
            <span style="color:var(--aa-key);">${iconSvg("calc")}</span>
            <h2 style="margin:0; font-size:18px;">Simulasi komisi</h2>
          </div>
          <p class="aa-intro">Ilustrasi estimasi komisi per transaksi berdasarkan draf aturan saat ini.</p>
          <div id="aaSimPreview"></div>
          <small class="aa-cell-sub" style="margin-top:10px;">
            Simulasi memakai harga jual bersih ilustratif dan tidak mengubah transaksi historis atau saldo yang sudah ada.
          </small>
        </aside>
      </div>
    `;

    // Unit switcher: NEVER carry over percent (e.g. 30%) into Rp30!
    panel.querySelectorAll("[data-aa-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextUnit = btn.dataset.aaUnit;
        if (settingsDraft.commissionType === nextUnit) return;
        const saved = cloneSettings(adminData.settings);
        settingsDraft.commissionType = nextUnit;
        settingsDraft.commissionValue = nextUnit === saved.commissionType ? saved.commissionValue : null;
        renderTabSettings();
      });
    });

    const onEdit = () => {
      const parseIntOrNull = (v) => (v === "" ? null : Number(v));
      settingsDraft.commissionValue = parseIntOrNull($("aaSetRate")?.value ?? "");
      settingsDraft.minWithdrawAmount = parseIntOrNull($("aaSetMinWd")?.value ?? "");
      settingsDraft.cookieDays = parseIntOrNull($("aaSetCookie")?.value ?? "");
      settingsDraft.enabled = Boolean($("aaSetEnabled")?.checked);
      settingsDraft.requireActiveLicense = Boolean($("aaSetRequireLic")?.checked);
      settingsDraft.includeUpgrades = Boolean($("aaSetUpgrades")?.checked);
      updateSimulationPreview();
    };

    ["aaSetRate", "aaSetMinWd", "aaSetCookie"].forEach((id) => $(id)?.addEventListener("input", onEdit));
    ["aaSetEnabled", "aaSetRequireLic", "aaSetUpgrades"].forEach((id) => $(id)?.addEventListener("change", onEdit));

    $("aaSetDiscard")?.addEventListener("click", () => {
      settingsDraft = cloneSettings(adminData.settings);
      renderTabSettings();
    });

    $("aaSetReview")?.addEventListener("click", () => openSettingsReviewDrawer());

    updateSimulationPreview();
  }

  function updateSimulationPreview() {
    const box = $("aaSimPreview");
    const errEl = $("aaSetError");
    const reviewBtn = $("aaSetReview");
    if (!box || !adminData || !settingsDraft) return;

    const saved = cloneSettings(adminData.settings);
    const v = validateSettingsDraft(settingsDraft);
    const dirty = isSettingsDirty();

    if (errEl) errEl.textContent = v.ok ? "" : v.message;
    if (reviewBtn) reviewBtn.disabled = !v.ok || !dirty || isSavingSettings;

    if (!v.ok) {
      box.innerHTML = `<div class="aa-callout aa-tone-amber">Lengkapi draf aturan yang valid untuk melihat simulasi komisi.</div>`;
      return;
    }

    if (!settingsDraft.enabled) {
      box.innerHTML = `<div class="aa-callout aa-tone-amber">Program affiliate dinonaktifkan dalam draf. Tidak ada komisi baru yang akan terbentuk sampai diaktifkan kembali.</div>`;
      return;
    }

    const isFixed = settingsDraft.commissionType === "fixed";
    const rate = settingsDraft.commissionValue;
    const sampleProducts = [
      { name: "Windows (ilustrasi)", net: 149000, isUpgrade: false },
      { name: "Windows + Android (ilustrasi)", net: 199000, isUpgrade: false },
      { name: "Upgrade Android (ilustrasi)", net: 50000, isUpgrade: true },
    ];

    const rowsHtml = sampleProducts
      .map((p) => {
        if (p.isUpgrade && !settingsDraft.includeUpgrades) {
          return `
            <div class="aa-data-row">
              <div><b>${esc(p.name)}</b><span class="aa-cell-sub">Harga bersih ${esc(formatRp(p.net))}</span></div>
              <b style="color:var(--aa-sub);">Tidak berlaku</b>
            </div>`;
        }
        const comm = isFixed ? Math.min(p.net, Math.round(rate)) : Math.round((p.net * rate) / 100);
        return `
          <div class="aa-data-row">
            <div><b>${esc(p.name)}</b><span class="aa-cell-sub">Harga bersih ${esc(formatRp(p.net))}</span></div>
            <b>${esc(formatRp(comm))}</b>
          </div>`;
      })
      .join("");

    const lowestNet = settingsDraft.includeUpgrades ? 50000 : 149000;
    const exceedWarn =
      isFixed && rate > lowestNet
        ? `<div class="aa-callout aa-tone-amber">Nominal tetap (${esc(formatRp(rate))}) melebihi salah satu harga ilustrasi. Backend membatasi komisi maksimal sebesar harga bayar transaksi.</div>`
        : "";

    box.innerHTML = `
      <div class="aa-preview-hero">
        <div class="aa-preview-eyebrow">Tarif draf</div>
        <div class="aa-preview-num">${esc(rateText(settingsDraft))}</div>
        <small class="aa-cell-sub">Tarif tersimpan saat ini: ${esc(rateText(saved))}</small>
      </div>
      ${rowsHtml}
      ${exceedWarn}
      <div class="aa-callout aa-tone-blue">
        Minimum pencairan <strong>${esc(formatRp(settingsDraft.minWithdrawAmount))}</strong> · Cookie <strong>${esc(String(settingsDraft.cookieDays))} hari</strong>
      </div>
    `;
  }

  function describeSettings(s) {
    return [
      ["Jenis komisi", s.commissionType === "fixed" ? "Nominal tetap (Rp)" : "Persentase (%)"],
      ["Tarif komisi", rateText(s)],
      ["Minimum pencairan", formatRp(s.minWithdrawAmount)],
      ["Masa cookie", `${s.cookieDays} hari`],
      ["Program affiliate aktif", s.enabled ? "Ya" : "Tidak"],
      ["Wajib lisensi aktif", s.requireActiveLicense ? "Ya" : "Tidak"],
      ["Komisi upgrade Android", s.includeUpgrades ? "Ya" : "Tidak"],
    ];
  }

  function openSettingsReviewDrawer() {
    const v = validateSettingsDraft(settingsDraft);
    if (!v.ok || !isSettingsDirty()) return;

    const saved = cloneSettings(adminData.settings);
    const before = describeSettings(saved);
    const after = describeSettings(settingsDraft);
    const diffs = before.reduce((acc, [k, val], idx) => {
      if (after[idx][1] !== val) acc.push({ label: k, from: val, to: after[idx][1] });
      return acc;
    }, []);

    const highImpact =
      saved.enabled !== settingsDraft.enabled ||
      saved.commissionType !== settingsDraft.commissionType ||
      Math.abs((saved.commissionValue || 0) - (settingsDraft.commissionValue || 0)) >= 10;

    openDrawer("Tinjau perubahan pengaturan", `
      <p class="aa-intro" style="margin:0;">Periksa perbandingan nilai tersimpan dan draf sebelum menerapkan ke server:</p>
      ${diffs
        .map(
          (d) => `
        <div class="aa-record-note">
          <strong>${esc(d.label)}</strong>
          <div style="margin-top:3px;">${esc(d.from)} &rarr; <strong>${esc(d.to)}</strong></div>
        </div>`
        )
        .join("")}
      <div class="aa-callout ${highImpact ? "aa-tone-amber" : "aa-tone-blue"}">
        ${
          highImpact
            ? "<strong>Perubahan berdampak besar:</strong> Pastikan tarif atau status program sudah sesuai. Transaksi dan komisi yang sudah tercatat sebelumnya tidak dihitung ulang."
            : "Perubahan akan berlaku untuk pencatatan transaksi baru setelah tersimpan di server."
        }
      </div>
      <div id="aaSaveErr" class="aa-warn-text" role="alert"></div>
      <button type="button" class="aa-btn aa-btn-primary aa-btn-wide" id="aaBtnConfirmSave">Simpan pengaturan</button>
      <button type="button" class="aa-btn aa-btn-flat aa-btn-wide" id="aaBtnBackEdit">Kembali mengedit</button>
    `, () => {
      $("aaBtnBackEdit")?.addEventListener("click", () => closeDrawer());
      $("aaBtnConfirmSave")?.addEventListener("click", async () => {
        if (isSavingSettings) return;
        isSavingSettings = true;
        const btn = $("aaBtnConfirmSave");
        const errEl = $("aaSaveErr");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Menyimpan ke server…";
        }
        if (errEl) errEl.textContent = "";

        const { ok, data } = await apiJson("/api/admin/affiliate/settings", {
          method: "PUT",
          body: JSON.stringify(settingsDraft),
        });

        isSavingSettings = false;
        if (!ok || !data?.ok) {
          if (btn) {
            btn.disabled = false;
            btn.textContent = "Simpan pengaturan";
          }
          if (errEl) errEl.textContent = data?.message || "Gagal menyimpan pengaturan. Draf Anda tetap dipertahankan.";
          return;
        }

        closeDrawer();
        settingsDraft = cloneSettings(data.settings || settingsDraft);
        notify(data.message || "Pengaturan affiliate berhasil disimpan.", "success");
        await loadAdminAffiliate({ preserveFilter: true });
      });
    });
  }

  function bindSearchInput(onChange) {
    const inp = $("aaSearchInput");
    if (!inp) return;
    inp.addEventListener("input", () => {
      searchQuery = inp.value;
      onChange();
      const refocused = $("aaSearchInput");
      if (refocused) {
        refocused.focus();
        refocused.setSelectionRange(refocused.value.length, refocused.value.length);
      }
    });
  }

  // ==================== INIT ====================
  document.addEventListener("DOMContentLoaded", () => {
    const dlg = $("admAffDrawer");
    dlg?.addEventListener("close", () => {
      if (lastTriggerEl && document.contains(lastTriggerEl)) {
        lastTriggerEl.focus();
      }
      lastTriggerEl = null;
    });
  });

  window.__arvaAdminOnShowAffiliate = () => loadAdminAffiliate({ preserveFilter: false });
})();
