/* =====================================================================
   ARVA NEXMUS — MEMBER AFFILIATE & ADMIN AFFILIATE CONTROLLER
   Premium Fintech Dashboard + Interactive KPIs + Smart Wallet + Calculator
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

  function formatRp(num) {
    const n = Math.round(Number(num) || 0);
    return `Rp${n.toLocaleString("id-ID")}`;
  }

  function formatRpSpaced(num) {
    const n = Math.round(Number(num) || 0);
    return `Rp ${n.toLocaleString("id-ID")}`;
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
    if (!s) return "";
    if (s.length <= 4) return "••••";
    return `•••• ${s.slice(-4)}`;
  }

  function notify(msg, type = "info") {
    if (typeof window.toast === "function") {
      window.toast(msg, type);
    }
  }

  async function apiJson(url, opts = {}) {
    try {
      const res = await fetch(url, {
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }));
      return { ok: res.ok, status: res.status, data };
    } catch {
      return {
        ok: false,
        status: 0,
        data: { ok: false, message: "Koneksi ke server terputus. Periksa jaringan Anda lalu coba lagi." },
      };
    }
  }

  // Single-family 20-24px stroke SVG icons
  const ICON_PATHS = {
    click: "M5 5l16 6-7 3-3 7zM2 10h1M10 2v1M2 2l1.5 1.5M15 15l6 6",
    bag: "M4 7h16l1 14H3L4 7ZM8 9V6a4 4 0 0 1 8 0v3",
    wallet: "M20 8H5a2.5 2.5 0 0 1 0-5h13v5M2.5 5.5V18a3 3 0 0 0 3 3H20V8M21 12h-5a2.5 2.5 0 0 0 0 5h5z",
    bank: "M2 8l10-6 10 6H2ZM5 11v7M10 11v7M14 11v7M19 11v7M2 21h20",
    gift: "M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C3 8 4 1 8 3q3 1 4 5 2-6 5-5c4 1 1 5-5 5",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3",
    star: "M12 2l3.2 6.5 7 1-5 5 1.1 7-6.3-3.4-6.3 3.4 1.1-7-5-5 7-1Z",
    award: "M18 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0M8 13 6 22l6-4 6 4-2-9",
    trophy: "M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5m-5 1h10",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    arrowup: "M6 18 18 6M7 6h11v11",
    copy: "M8 8h13v13H8ZM3 16V3h13",
    check: "M4 12l5 5L20 6",
    share: "M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 11l6-5M9 13l6 5",
    calc: "M5 2h14v20H5ZM8 6h8M9 11h.1M15 11h.1M9 15h.1M15 15h.1M9 18h.1M15 18h.1",
    book: "M12 6Q7 3 2 5v14q6-2 10 1 4-3 10-1V5q-5-2-10 1v14",
    x: "M5 5l14 14M5 19 19 5",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  };

  function svgIcon(name) {
    const d = ICON_PATHS[name] || "";
    return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  }

  function tileHtml(iconName, tone, large = false) {
    return `<span class="aff-tile ${large ? "aff-tile-lg " : ""}aff-tone-${tone}" aria-hidden="true">${svgIcon(iconName)}</span>`;
  }

  function pillHtml(text, tone, withDot = true) {
    return `<span class="aff-pill ${withDot ? "aff-pill-dot " : ""}aff-tone-${tone}">${esc(text)}</span>`;
  }

  // ==================== SERVER-CONTROLLED BONUS STATE ====================
  // Bonus content is stored & access-checked exclusively on the server (/api/member/affiliate/bonuses/:key).
  // No bonus material text is embedded in client JS.

  // ==================== MEMBER AFFILIATE STATE ====================
  let memberAffData = null;
  let activeHistoryTab = 0; // 0 = Komisi, 1 = Pencairan
  let historySearchQuery = "";
  let hasAnimatedProgress = false;
  let isSubmittingWithdraw = false;
  let isSavingBank = false;
  let lastFocusedTrigger = null;
  let copyBtnResetTimer = null;

  // ==================== DIALOG HELPER ====================
  function openDialog(title, bodyHtml, onReady) {
    const dialog = $("affDialog");
    if (!dialog) return;
    if (!dialog.open) {
      lastFocusedTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    dialog.innerHTML = `
      <div class="aff-dialog-head">
        <h2 id="affDialogTitle">${esc(title)}</h2>
        <button type="button" class="aff-dialog-close" id="affDialogCloseBtn" aria-label="Tutup dialog">
          ${svgIcon("x")}
        </button>
      </div>
      <div class="aff-dialog-body">${bodyHtml}</div>
    `;
    $("affDialogCloseBtn")?.addEventListener("click", () => closeDialog());
    if (!dialog.open) {
      dialog.showModal();
    }
    dialog.scrollTop = 0;
    if (typeof onReady === "function") onReady(dialog);
    const focusTarget = dialog.querySelector("input, textarea, select, button:not(.aff-dialog-close)");
    if (focusTarget instanceof HTMLElement) {
      focusTarget.focus();
    } else {
      $("affDialogCloseBtn")?.focus();
    }
  }

  function closeDialog() {
    const dialog = $("affDialog");
    if (dialog && dialog.open) {
      dialog.close();
    }
  }

  // ==================== CLIPBOARD WITH SAFE MANUAL FALLBACK ====================
  async function copyTextStrict(text, label = "Teks") {
    if (!text) return false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to manual copy dialog
      }
    }
    openDialog(`Salin ${label} secara manual`, `
      <p class="aff-sub">Browser membatasi akses clipboard otomatis. Pilih teks di bawah lalu tekan Ctrl+C / Salin.</p>
      <div class="aff-field aff-gap">
        <label for="affManualCopyInput">${esc(label)}</label>
        <textarea id="affManualCopyInput" class="aff-textarea" readonly rows="3">${esc(text)}</textarea>
      </div>
      <button type="button" class="aff-btn aff-btn-primary aff-btn-full aff-gap" id="affSelectManualBtn">Pilih semua teks</button>
    `, () => {
      const ta = $("affManualCopyInput");
      if (ta) {
        ta.focus();
        ta.select();
      }
      $("affSelectManualBtn")?.addEventListener("click", () => {
        if (ta) {
          ta.focus();
          ta.select();
        }
      });
    });
    return false;
  }

  // ==================== COMMISSION CALCULATION HELPER ====================
  function computeCommissionEstimate(netPrice, qty, cfg) {
    const n = Number(netPrice);
    const q = Number(qty);
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(q) || n < 1 || q < 1) {
      return { ok: false, message: "Masukkan harga jual bersih dan jumlah transaksi berupa bilangan bulat positif." };
    }
    if (q > 100000 || n > 1000000000) {
      return { ok: false, message: "Nilai simulasi terlalu besar. Gunakan angka dalam rentang wajar." };
    }
    if (cfg.commissionType === "fixed") {
      const perTx = Math.min(n, Math.round(Number(cfg.commissionValue) || 0));
      const total = perTx * q;
      if (!Number.isSafeInteger(total)) {
        return { ok: false, message: "Hasil simulasi melebihi batas perhitungan." };
      }
      return {
        ok: true,
        total,
        rateLabel: `${formatRp(cfg.commissionValue)} per transaksi`,
        roundingNote: "Nominal tetap per transaksi sesuai konfigurasi program. Hasil simulasi terpisah dari saldo resmi.",
      };
    }
    const rate = Number(cfg.commissionValue) || 0;
    const perTx = Math.round((n * rate) / 100);
    const total = Math.round((n * q * rate) / 100);
    if (!Number.isSafeInteger(total)) {
      return { ok: false, message: "Hasil simulasi melebihi batas perhitungan." };
    }
    return {
      ok: true,
      total,
      perTx,
      rateLabel: `${rate}%`,
      roundingNote: "Estimasi dibulatkan ke rupiah terdekat sesuai perhitungan sistem. Hasil simulasi terpisah dari saldo resmi.",
    };
  }

  // ==================== LOAD & RENDER MEMBER AFFILIATE ====================
  async function loadMemberAffiliate() {
    const loadingEl = $("memberAffiliateLoading");
    const errEl = $("memberAffiliateError");
    const lockEl = $("memberAffiliateLockBox");
    const mainEl = $("memberAffiliateMain");
    if (!mainEl) return;

    if (!memberAffData) {
      loadingEl?.classList.remove("hidden");
      errEl?.classList.add("hidden");
      lockEl?.classList.add("hidden");
      mainEl.classList.add("hidden");
    }

    const { data } = await apiJson("/api/member/affiliate");
    loadingEl?.classList.add("hidden");

    if (!data?.ok) {
      memberAffData = null;
      mainEl.classList.add("hidden");
      lockEl?.classList.add("hidden");
      if (errEl) {
        errEl.classList.remove("hidden");
        const msgEl = $("memberAffiliateErrorMsg");
        if (msgEl) msgEl.textContent = data?.message || "Gagal memuat data affiliate. Coba lagi.";
      }
      return;
    }

    errEl?.classList.add("hidden");
    memberAffData = data;
    renderMemberAffiliate(data);
  }

  function renderMemberAffiliate(d) {
    const cfg = d.settings || {};
    const stats = d.stats || {};
    const prof = d.profile || {};
    const lockBox = $("memberAffiliateLockBox");
    const mainBox = $("memberAffiliateMain");

    const blocked = !cfg.enabled || !d.eligible;
    lockBox?.classList.toggle("hidden", !blocked);
    mainBox?.classList.toggle("hidden", blocked);

    if (blocked) {
      const titleEl = $("memberAffiliateLockTitle");
      const subEl = $("memberAffiliateLockSub");
      const msgEl = $("memberAffiliateLockMsg");
      const ctaEl = $("btnAffLockCta");
      if (titleEl) titleEl.textContent = "Program Affiliate Arva Nexmus";
      if (subEl) subEl.textContent = !cfg.enabled ? "Program sedang jeda" : "Membutuhkan lisensi aktif";
      if (msgEl) {
        msgEl.textContent = !cfg.enabled
          ? "Program Affiliate Arva Nexmus sedang dinonaktifkan sementara oleh Admin. Komisi yang sudah tercatat tetap aman."
          : "Program Affiliate hanya terbuka bagi pengguna yang memiliki lisensi Arva Nexmus aktif. Aktifkan lisensi terlebih dahulu untuk membuka link referral dan mulai mengumpulkan komisi.";
      }
      if (ctaEl) ctaEl.classList.toggle("hidden", !cfg.enabled);
      return;
    }

    // 1. Hero Content
    const statusEl = $("affHeroStatus");
    if (statusEl) {
      statusEl.textContent = cfg.enabled && d.eligible ? "Affiliate aktif" : "Program Affiliate";
    }

    const codeBtn = $("btnCopyAffCode");
    const codeBadge = $("affRefCodeBadge");
    if (codeBtn && codeBadge) {
      if (prof.code) {
        codeBadge.textContent = prof.code;
        codeBtn.classList.remove("hidden");
      } else {
        codeBtn.classList.add("hidden");
      }
    }

    const heroTitle = $("affHeroTitle");
    if (heroTitle) {
      const rateDisplay =
        cfg.commissionType === "fixed"
          ? formatRp(cfg.commissionValue)
          : `${cfg.commissionValue ?? 30}%`;
      heroTitle.innerHTML = `Komisi <span>${esc(rateDisplay)}</span> per penjualan`;
    }

    const ruleSummary = $("affRuleSummary");
    if (ruleSummary) {
      const scopeText = cfg.includeUpgrades
        ? "pembelian baru dan upgrade Android"
        : "pembelian lisensi baru";
      ruleSummary.textContent = `Dari harga jual bersih untuk ${scopeText}. Cookie referral berlaku ${cfg.cookieDays || 30} hari.`;
    }

    const linkTextEl = $("affRefLinkText");
    const copyLinkBtn = $("btnCopyAffLink");
    const hasLink = Boolean(d.referralUrl);
    if (linkTextEl) {
      linkTextEl.textContent = hasLink ? d.referralUrl : "Tautan referral belum tersedia.";
      linkTextEl.title = hasLink ? d.referralUrl : "";
    }
    if (copyLinkBtn) {
      copyLinkBtn.disabled = !hasLink;
    }

    // 2. Four Interactive KPI Cards
    const minWd = Number(cfg.minWithdrawAmount) || 50000;
    const avail = Number(stats.availableBalance) || 0;
    const paid = Number(stats.totalPaidOut) || 0;
    const clicks = Number(stats.clicks) || 0;
    const sales = Number(stats.totalSales) || 0;

    const statsGrid = $("affStatsGrid");
    if (statsGrid) {
      const cards = [
        { key: "clicks", icon: "click", tone: "blue", label: "Klik link", value: String(clicks), ready: false },
        { key: "sales", icon: "bag", tone: "purple", label: "Penjualan", value: String(sales), ready: false },
        { key: "available", icon: "wallet", tone: "green", label: "Siap cair", value: formatRp(avail), ready: avail >= minWd },
        { key: "paid", icon: "bank", tone: "amber", label: "Sudah cair", value: formatRp(paid), ready: false },
      ];
      statsGrid.innerHTML = cards
        .map(
          (c) => `
        <button type="button" class="aff-kpi ${c.ready ? "is-ready" : ""}" data-aff-kpi="${c.key}">
          <span class="aff-kpi-head">${tileHtml(c.icon, c.tone)}<span>${esc(c.label)}</span></span>
          <span class="aff-num aff-kpi-num">${esc(c.value)}</span>
          <span class="aff-kpi-arr" aria-hidden="true">${svgIcon("arrowup")}</span>
        </button>`
        )
        .join("");
    }

    // 3. Left Panel: Official Server-Locked Bonus Progress (fallback to Calculator & Guide if disabled)
    renderLeftPanel(d);

    // 4. Right Panel: Smart Wallet / Pencairan
    renderWalletPanel(d);

    // 5. History Panel
    renderHistoryPanel(d);

    hasAnimatedProgress = true;
  }

  function renderLeftPanel(d) {
    const panel = $("affLeftPanel");
    if (!panel) return;
    const cfg = d.settings || {};
    const bonuses = d.bonuses;

    if (bonuses && bonuses.enabled && Array.isArray(bonuses.items) && bonuses.items.length > 0) {
      panel.classList.add("aff-bonus-card");
      panel.setAttribute("aria-label", "Bonus affiliate");
      const items = bonuses.items;
      const salesCount = Number(bonuses.verifiedSales ?? d.stats?.totalSales) || 0;
      const unlockedCount = items.filter((m) => Boolean(m.unlocked)).length;
      const nextIdx = items.findIndex((m) => !m.unlocked);
      const nextMilestone = nextIdx >= 0 ? items[nextIdx] : null;
      const remain = nextMilestone ? Math.max(1, nextMilestone.target - salesCount) : 0;
      const maxTarget = items[items.length - 1]?.target || 5;
      const trackPct =
        maxTarget > 1
          ? Math.min(100, Math.max(0, Math.round(((salesCount - 1) / (maxTarget - 1)) * 100)))
          : salesCount >= 1
            ? 100
            : 0;

      const contextTitle = nextMilestone
        ? `${remain} penjualan lagi untuk membuka ${nextMilestone.shortTitle.toLowerCase()}`
        : "Semua bonus terbuka";
      const contextSub = nextMilestone
        ? `Target berikutnya: ${nextMilestone.target} penjualan terverifikasi kumulatif.`
        : "Pilih materi promosi di atas untuk membuka dan menyalin konten.";

      panel.innerHTML = `
        <div class="aff-pair aff-wrap">
          <div class="aff-row">
            ${tileHtml("gift", "purple", true)}
            <div>
              <h2 class="aff-panel-title">Bonus affiliate</h2>
              <span class="aff-small">${unlockedCount} dari ${items.length} bonus terbuka</span>
            </div>
          </div>
          ${pillHtml("Materi non-tunai", "purple", false)}
        </div>

        <div class="aff-goals" role="group" aria-label="Progres bonus affiliate">
          <div class="aff-goals-track" aria-hidden="true">
            <div class="aff-goals-fill ${hasAnimatedProgress ? "" : "animate-once"}" style="width:${trackPct}%"></div>
          </div>
          ${items
            .map((m, idx) => {
              const isDone = Boolean(m.unlocked);
              const isNext = idx === nextIdx;
              const cls = isDone ? "is-done" : isNext ? "is-next" : "";
              const ic = isDone ? m.icon || "award" : isNext ? "gift" : "lock";
              return `
              <button type="button" class="aff-goal ${cls}" data-aff-bonus-key="${esc(m.key)}">
                <span class="aff-seal" aria-hidden="true">${svgIcon(ic)}</span>
                <span>${esc(m.shortTitle)}</span>
                <small>${m.target} penjualan</small>
              </button>`;
            })
            .join("")}
        </div>

        <div class="aff-push">
          <div class="aff-pair aff-wrap aff-info-strip aff-tone-purple">
            <div>
              <strong>${esc(contextTitle)}</strong>
              <span class="aff-small" style="color:inherit; opacity:0.86; margin-top:2px;">${esc(contextSub)}</span>
            </div>
            <button type="button" class="aff-btn aff-btn-text" data-aff-bonus-key="${esc(nextMilestone ? nextMilestone.key : items[items.length - 1].key)}">
              ${nextMilestone ? "Lihat bonus" : "Buka materi"}
              ${svgIcon("arrow")}
            </button>
          </div>
          <span class="aff-small aff-gap-sm">Bonus materi promosi kumulatif seumur hidup (terpisah dari 7 modul Nexmus Academy) dan tidak menambah saldo komisi.</span>
        </div>
      `;
      return;
    }

    // FALLBACK MODE (if bonuses disabled): Compact Commission Calculator + Link Sharing Guide
    panel.classList.remove("aff-bonus-card");
    panel.setAttribute("aria-label", "Kalkulator komisi dan panduan membagikan link");
    const rateLabel =
      cfg.commissionType === "fixed"
        ? `${formatRp(cfg.commissionValue)}/transaksi`
        : `${cfg.commissionValue ?? 30}%`;

    panel.innerHTML = `
      <div class="aff-pair aff-wrap">
        <div class="aff-row">
          ${tileHtml("calc", "blue", true)}
          <div>
            <h2 class="aff-panel-title">Kalkulator komisi</h2>
            <span class="aff-small">Tarif aktif ${esc(rateLabel)} · Estimasi terpisah dari saldo</span>
          </div>
        </div>
      </div>

      <div class="aff-calc-grid">
        <div class="aff-field">
          <label for="affInlineNet">Harga jual bersih (Rp)</label>
          <input id="affInlineNet" class="aff-input" type="number" min="1" step="1" value="149000" inputmode="numeric" />
        </div>
        <div class="aff-field">
          <label for="affInlineQty">Jumlah penjualan</label>
          <input id="affInlineQty" class="aff-input" type="number" min="1" step="1" value="1" inputmode="numeric" />
        </div>
      </div>

      <div class="aff-calc-result" id="affInlineResult" aria-live="polite"></div>
      <span class="aff-small aff-gap-sm" id="affInlineRoundingNote"></span>

      <div class="aff-push">
        <strong style="font-size:13.5px; display:block;">Panduan singkat membagikan link</strong>
        <ul class="aff-guide-list">
          <li><span class="aff-guide-step">1</span><span>Salin link referral resmi Anda dan cantumkan keterangan bahwa link tersebut adalah link affiliate.</span></li>
          <li><span class="aff-guide-step">2</span><span>Ceritakan manfaat nyata Arva Nexmus (isolasi akun & koneksi rapi) agar audiens paham sebelum membeli.</span></li>
          <li><span class="aff-guide-step">3</span><span>Cookie referral bertahan ${cfg.cookieDays || 30} hari sejak klik; komisi masuk otomatis setelah pembayaran terverifikasi.</span></li>
        </ul>
      </div>
    `;

    const updateInlineCalc = () => {
      const resBox = $("affInlineResult");
      const noteBox = $("affInlineRoundingNote");
      if (!resBox) return;
      const calc = computeCommissionEstimate($("affInlineNet")?.value, $("affInlineQty")?.value, cfg);
      if (calc.ok) {
        resBox.className = "aff-calc-result";
        resBox.innerHTML = `<span style="font-size:12.5px; font-weight:600;">Estimasi komisi (${esc(calc.rateLabel)})</span><div class="aff-money">${esc(formatRp(calc.total))}</div>`;
        if (noteBox) noteBox.textContent = calc.roundingNote;
      } else {
        resBox.className = "aff-info-strip aff-tone-amber aff-gap-sm";
        resBox.textContent = calc.message;
        if (noteBox) noteBox.textContent = "";
      }
    };

    $("affInlineNet")?.addEventListener("input", updateInlineCalc);
    $("affInlineQty")?.addEventListener("input", updateInlineCalc);
    updateInlineCalc();
  }

  function renderWalletPanel(d) {
    const panel = $("affWalletPanel");
    if (!panel) return;
    const cfg = d.settings || {};
    const stats = d.stats || {};
    const prof = d.profile || {};

    const minWd = Number(cfg.minWithdrawAmount) || 50000;
    const balance = Number(stats.availableBalance) || 0;
    const pending = Number(stats.pendingWithdraw) || 0;
    const shortfall = Math.max(0, minWd - balance);
    const pct = minWd > 0 ? Math.min(100, Math.round((balance / minWd) * 100)) : 100;

    let statusText = "Siap dicairkan";
    let statusTone = "green";
    if (balance >= minWd) {
      statusText = "Siap dicairkan";
      statusTone = "green";
    } else if (pending > 0) {
      statusText = "Sedang diproses";
      statusTone = "amber";
    } else {
      statusText = "Belum cukup";
      statusTone = "amber";
    }

    let detailLine = "";
    if (balance >= minWd) {
      detailLine = pending > 0
        ? `Saldo tersedia mencapai minimum. Ada ${formatRp(pending)} lain yang sedang diproses.`
        : "Saldo Anda sudah mencapai minimum dan siap diajukan untuk pencairan.";
    } else if (pending > 0) {
      detailLine = `${formatRp(pending)} sedang dalam pengajuan. Kurang ${formatRp(shortfall)} lagi dari saldo tersedia untuk pengajuan baru.`;
    } else {
      detailLine = `Kurang ${formatRp(shortfall)} lagi untuk mencapai minimum ${formatRp(minWd)}.`;
    }

    const hasBank = Boolean(prof.bankName && prof.accountNumber && prof.accountHolder);
    const bankLabel = hasBank
      ? `${prof.bankName} · ${prof.accountNumberMasked || maskAccountNumber(prof.accountNumber)} · a.n. ${prof.accountHolder}`
      : "Belum ada rekening pencairan tersimpan";

    let primaryActions = "";
    if (balance >= minWd) {
      primaryActions = `
        <button type="button" class="aff-btn aff-btn-primary" id="btnAffOpenWithdraw">
          ${svgIcon("arrowup")}
          <span>Ajukan pencairan</span>
        </button>`;
    } else if (pending > 0) {
      primaryActions = `
        <button type="button" class="aff-btn aff-btn-outline" id="btnAffViewPending">
          ${svgIcon("bank")}
          <span>Lihat pengajuan</span>
        </button>`;
    } else {
      primaryActions = `
        <button type="button" class="aff-btn aff-btn-outline" id="btnAffWalletShare">
          ${svgIcon("share")}
          <span>Bagikan link</span>
        </button>`;
    }

    panel.innerHTML = `
      <div class="aff-row">
        ${tileHtml("wallet", "green", true)}
        <div>
          <h2 class="aff-panel-title">Pencairan komisi</h2>
          <span class="aff-small">Minimum ${esc(formatRp(minWd))}</span>
        </div>
      </div>

      <div class="aff-pair aff-wrap aff-gap">
        <span class="aff-money-lg">${esc(formatRp(balance))}</span>
        ${pillHtml(statusText, statusTone)}
      </div>

      <div class="aff-progress" role="progressbar" aria-label="Progres minimum pencairan" aria-valuemin="0" aria-valuemax="${minWd}" aria-valuenow="${Math.min(minWd, balance)}">
        <div class="aff-progress-bar ${hasAnimatedProgress ? "" : "animate-once"}" style="width:${pct}%"></div>
      </div>

      <p class="aff-sub">${esc(detailLine)}</p>

      <div class="aff-bank-summary">
        <div>
          <span class="aff-small">Tujuan pencairan</span>
          <strong>${esc(bankLabel)}</strong>
        </div>
      </div>

      <div class="aff-push aff-row aff-wrap">
        ${primaryActions}
        <button type="button" class="aff-btn aff-btn-text" id="btnAffManageBank">
          ${svgIcon("bank")}
          <span>Kelola rekening</span>
        </button>
      </div>
    `;

    $("btnAffOpenWithdraw")?.addEventListener("click", () => openWithdrawDialog());
    $("btnAffViewPending")?.addEventListener("click", () => switchHistoryTab(1, true));
    $("btnAffWalletShare")?.addEventListener("click", () => openShareDialog());
    $("btnAffManageBank")?.addEventListener("click", () => openBankDialog());
  }

  function renderHistoryPanel(d) {
    const panel = $("affHistoryPanel");
    if (!panel) return;
    const commissions = Array.isArray(d.commissions) ? d.commissions : [];
    const withdrawals = Array.isArray(d.withdrawals) ? d.withdrawals : [];
    const activeItems = activeHistoryTab === 0 ? commissions : withdrawals;

    const q = historySearchQuery.trim().toLowerCase();
    const filtered = q
      ? activeItems.filter((item) => {
          if (activeHistoryTab === 0) {
            return (
              String(item.orderCode || "").toLowerCase().includes(q) ||
              String(item.planName || "").toLowerCase().includes(q) ||
              String(item.status || "").toLowerCase().includes(q)
            );
          }
          return (
            String(item.code || "").toLowerCase().includes(q) ||
            String(item.bankName || "").toLowerCase().includes(q) ||
            String(item.status || "").toLowerCase().includes(q)
          );
        })
      : activeItems;

    let bodyHtml = "";
    if (activeItems.length === 0) {
      bodyHtml = `
        <div class="aff-state-box">
          ${tileHtml(activeHistoryTab === 0 ? "share" : "bank", "blue", true)}
          <strong>${activeHistoryTab === 0 ? "Belum ada komisi masuk" : "Belum ada riwayat pencairan"}</strong>
          <p>${
            activeHistoryTab === 0
              ? "Bagikan link referral Anda. Komisi otomatis tercatat saat ada transaksi berbayar yang terverifikasi."
              : "Pengajuan pencairan komisi yang Anda kirim akan muncul di sini beserta statusnya."
          }</p>
          <button type="button" class="aff-btn aff-btn-text" id="btnAffEmptyCta">
            ${activeHistoryTab === 0 ? "Bagikan link" : "Lihat rincian saldo"}
          </button>
        </div>`;
    } else if (filtered.length === 0) {
      bodyHtml = `
        <div class="aff-state-box">
          ${tileHtml("search", "gray", true)}
          <strong>Tidak ada hasil yang cocok</strong>
          <p>Tidak ditemukan riwayat dengan kata kunci “${esc(historySearchQuery)}”.</p>
          <button type="button" class="aff-btn aff-btn-outline" id="btnAffResetSearch">Reset pencarian</button>
        </div>`;
    } else if (activeHistoryTab === 0) {
      bodyHtml = filtered
        .map((c) => {
          const rateInfo =
            c.commissionType === "fixed"
              ? `Tarif tetap`
              : `${c.commissionRate}% × ${formatRp(c.orderAmount)}`;
          const statusLabel = c.status === "approved" ? "Disetujui" : c.status || "Tercatat";
          const statusTone = c.status === "approved" ? "green" : "gray";
          return `
            <div class="aff-entry">
              <div class="aff-row">
                ${tileHtml("bag", "blue")}
                <div>
                  <div class="aff-entry-title">${esc(c.planName || "Lisensi Arva Nexmus")}</div>
                  <div class="aff-entry-meta">${esc(c.orderCode || "Ref transaksi")} · ${esc(rateInfo)} · ${esc(formatDate(c.createdAt))}</div>
                </div>
              </div>
              <div class="aff-entry-right">
                <span class="aff-entry-amount">+${esc(formatRp(c.commissionAmount))}</span>
                ${pillHtml(statusLabel, statusTone)}
              </div>
            </div>`;
        })
        .join("");
    } else {
      bodyHtml = filtered
        .map((w) => {
          const statusMap = {
            paid: { label: "Selesai", tone: "green" },
            rejected: { label: "Ditolak", tone: "red" },
            pending: { label: "Menunggu transfer", tone: "amber" },
          };
          const st = statusMap[w.status] || { label: w.status || "Diproses", tone: "amber" };
          const maskedAcc = w.accountNumberMasked || maskAccountNumber(w.accountNumber);
          const extra = [
            w.transferRef ? `Ref: ${w.transferRef}` : "",
            w.adminNote ? `Catatan: ${w.adminNote}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return `
            <div class="aff-entry">
              <div class="aff-row">
                ${tileHtml("bank", "amber")}
                <div>
                  <div class="aff-entry-title">${esc(w.code || "Pencairan")} · ${esc(w.bankName || "Rekening")} ${esc(maskedAcc)}</div>
                  <div class="aff-entry-meta">a.n. ${esc(w.accountHolder || "—")} · ${esc(formatDate(w.createdAt))}${extra ? ` · ${esc(extra)}` : ""}</div>
                </div>
              </div>
              <div class="aff-entry-right">
                <span class="aff-entry-amount">${esc(formatRp(w.amount))}</span>
                ${pillHtml(st.label, st.tone)}
              </div>
            </div>`;
        })
        .join("");
    }

    panel.innerHTML = `
      <div class="aff-history-toolbar">
        <h2 class="aff-panel-title">Riwayat affiliate</h2>
        <div class="aff-tabs" role="tablist" aria-label="Pilih jenis riwayat">
          <button type="button" class="aff-tab ${activeHistoryTab === 0 ? "is-active" : ""}" role="tab" aria-selected="${activeHistoryTab === 0 ? "true" : "false"}" data-aff-tab="0">
            Komisi (${commissions.length})
          </button>
          <button type="button" class="aff-tab ${activeHistoryTab === 1 ? "is-active" : ""}" role="tab" aria-selected="${activeHistoryTab === 1 ? "true" : "false"}" data-aff-tab="1">
            Pencairan (${withdrawals.length})
          </button>
        </div>
      </div>
      ${
        activeItems.length > 0
          ? `<div class="aff-history-search">
              <input type="search" id="affHistorySearchInput" class="aff-input" placeholder="${
                activeHistoryTab === 0 ? "Cari kode referensi atau paket…" : "Cari kode pencairan atau bank…"
              }" value="${esc(historySearchQuery)}" aria-label="Cari riwayat affiliate" />
            </div>`
          : ""
      }
      <div>${bodyHtml}</div>
    `;

    panel.querySelectorAll("[data-aff-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = Number(btn.dataset.affTab) === 1 ? 1 : 0;
        switchHistoryTab(nextTab, false);
      });
    });

    const searchInput = $("affHistorySearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        historySearchQuery = searchInput.value;
        renderHistoryPanel(d);
        const refocused = $("affHistorySearchInput");
        if (refocused) {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      });
    }

    $("btnAffResetSearch")?.addEventListener("click", () => {
      historySearchQuery = "";
      renderHistoryPanel(d);
    });

    $("btnAffEmptyCta")?.addEventListener("click", () => {
      if (activeHistoryTab === 0) openShareDialog();
      else openBalanceDetailDialog();
    });
  }

  function switchHistoryTab(tabIndex, scrollIntoView = false) {
    activeHistoryTab = tabIndex === 1 ? 1 : 0;
    historySearchQuery = "";
    if (memberAffData) renderHistoryPanel(memberAffData);
    if (scrollIntoView) {
      $("affHistoryPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  // ==================== INTERACTIVE MODALS ====================

  function openClicksDetailDialog() {
    if (!memberAffData) return;
    const stats = memberAffData.stats || {};
    const cfg = memberAffData.settings || {};
    openDialog("Klik link referral", `
      <div class="aff-money-lg">${esc(String(stats.clicks || 0))} klik</div>
      <p class="aff-sub aff-gap-sm">Jumlah kunjungan yang masuk melalui link referral resmi Anda. Satu orang dapat mengeklik lebih dari satu kali, dan klik saja belum menghasilkan komisi.</p>
      <div class="aff-info-strip aff-tone-blue aff-gap">
        <strong>${esc(String(stats.totalSales || 0))} penjualan terverifikasi</strong> · Cookie referral aktif selama ${cfg.cookieDays || 30} hari.
      </div>
      <button type="button" class="aff-btn aff-btn-primary aff-btn-full aff-gap" id="affDialogShareFromClicks">
        ${svgIcon("share")}
        <span>Bagikan link</span>
      </button>
    `, () => {
      $("affDialogShareFromClicks")?.addEventListener("click", () => openShareDialog());
    });
  }

  function openBalanceDetailDialog() {
    if (!memberAffData) return;
    const cfg = memberAffData.settings || {};
    const stats = memberAffData.stats || {};
    const minWd = Number(cfg.minWithdrawAmount) || 50000;
    const avail = Number(stats.availableBalance) || 0;
    const pending = Number(stats.pendingWithdraw) || 0;
    const paid = Number(stats.totalPaidOut) || 0;
    const earned = Number(stats.totalEarned) || 0;
    const short = Math.max(0, minWd - avail);

    openDialog("Rincian saldo komisi", `
      <div class="aff-money-lg">${esc(formatRp(avail))}</div>
      <p class="aff-sub aff-gap-sm">${
        avail >= minWd
          ? "Saldo tersedia Anda memenuhi syarat untuk diajukan pencairan."
          : `Perlu ${formatRp(short)} lagi untuk mencapai batas minimum ${formatRp(minWd)}.`
      }</p>
      <div class="aff-info-strip aff-tone-gray aff-gap" style="display:grid; gap:8px;">
        <div class="aff-pair"><span>Total komisi disetujui</span><strong>${esc(formatRp(earned))}</strong></div>
        <div class="aff-pair"><span>Sedang diajukan (tertahan)</span><strong>${esc(formatRp(pending))}</strong></div>
        <div class="aff-pair"><span>Sudah dicairkan</span><strong>${esc(formatRp(paid))}</strong></div>
        <div class="aff-pair" style="border-top:1px solid var(--aff-line); padding-top:8px;"><span>Siap dicairkan</span><strong>${esc(formatRp(avail))}</strong></div>
      </div>
      <div class="aff-row aff-wrap aff-gap">
        ${
          avail >= minWd
            ? `<button type="button" class="aff-btn aff-btn-primary aff-btn-full" id="affDialogGoWithdraw">${svgIcon("arrowup")}<span>Ajukan pencairan</span></button>`
            : `<button type="button" class="aff-btn aff-btn-primary aff-btn-full" id="affDialogGoCalc">${svgIcon("calc")}<span>Simulasi komisi</span></button>`
        }
        <button type="button" class="aff-btn aff-btn-outline aff-btn-full" id="affDialogGoBank">${svgIcon("bank")}<span>Kelola rekening</span></button>
      </div>
    `, () => {
      $("affDialogGoWithdraw")?.addEventListener("click", () => openWithdrawDialog());
      $("affDialogGoCalc")?.addEventListener("click", () => openCalcDialog());
      $("affDialogGoBank")?.addEventListener("click", () => openBankDialog());
    });
  }

  function openShareDialog() {
    if (!memberAffData) return;
    const url = memberAffData.referralUrl || "";
    if (!url) {
      notify("Tautan referral belum tersedia untuk akun Anda.", "error");
      return;
    }
    const defaultDraft = `Saya menggunakan Arva Nexmus untuk menata akun dan koneksi dalam satu ruang kerja terisolasi. Jika Anda ingin mencoba, silakan lihat lewat link ini (saya bisa mendapat komisi affiliate jika Anda membeli melalui link ini): ${url}`;
    const canWebShare = typeof navigator.share === "function";

    openDialog("Bagikan link referral", `
      <p class="aff-sub">Sesuaikan pesan di bawah sebelum dibagikan. Pesan sudah menyertakan keterbukaan bahwa link ini adalah link affiliate.</p>
      <div class="aff-field aff-gap">
        <label for="affShareDraft">Pratinjau pesan (dapat diubah)</label>
        <textarea id="affShareDraft" class="aff-textarea" rows="4">${esc(defaultDraft)}</textarea>
      </div>
      <div class="aff-row aff-wrap aff-gap">
        ${
          canWebShare
            ? `<button type="button" class="aff-btn aff-btn-primary aff-btn-full" id="affBtnWebShare">${svgIcon("share")}<span>Bagikan lewat perangkat</span></button>`
            : ""
        }
        <button type="button" class="aff-btn ${canWebShare ? "aff-btn-outline" : "aff-btn-primary"} aff-btn-full" id="affBtnCopyDraft">
          ${svgIcon("copy")}
          <span>Salin pesan &amp; link</span>
        </button>
        <button type="button" class="aff-btn aff-btn-outline aff-btn-full" id="affBtnWaDraft">
          ${svgIcon("arrowup")}
          <span>Buka draf WhatsApp</span>
        </button>
      </div>
      <span class="aff-small aff-gap-sm">Tidak ada pesan yang dikirim otomatis. Data rekening dan data pembeli tidak disertakan.</span>
    `, () => {
      const getText = () => ($("affShareDraft")?.value || "").trim();
      $("affBtnWebShare")?.addEventListener("click", async () => {
        const text = getText();
        if (!text) return;
        try {
          await navigator.share({ title: "Arva Nexmus", text, url });
          closeDialog();
        } catch (err) {
          if (err && err.name !== "AbortError") {
            notify("Menu bagikan perangkat tidak tersedia. Gunakan Salin pesan.", "info");
          }
        }
      });
      $("affBtnCopyDraft")?.addEventListener("click", async () => {
        const text = getText();
        if (!text) return;
        const ok = await copyTextStrict(text, "Pesan promosi");
        if (ok) {
          closeDialog();
          notify("Pesan dan link referral berhasil disalin.", "success");
        }
      });
      $("affBtnWaDraft")?.addEventListener("click", () => {
        const text = getText();
        if (!text) return;
        const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(waUrl, "_blank", "noopener,noreferrer");
      });
    });
  }

  function openCalcDialog() {
    const cfg = memberAffData?.settings || { commissionType: "percent", commissionValue: 30 };
    openDialog("Simulasi komisi", `
      <p class="aff-sub">Hitung perkiraan komisi berdasarkan harga jual bersih per transaksi yang memenuhi syarat.</p>
      <div class="aff-field aff-gap">
        <label for="affModalNet">Harga jual bersih (Rp)</label>
        <input id="affModalNet" class="aff-input" type="number" min="1" step="1" value="149000" inputmode="numeric" />
      </div>
      <div class="aff-field aff-gap-sm">
        <label for="affModalQty">Jumlah penjualan</label>
        <input id="affModalQty" class="aff-input" type="number" min="1" step="1" value="1" inputmode="numeric" />
      </div>
      <div class="aff-calc-result aff-gap" id="affModalCalcResult" aria-live="polite"></div>
      <span class="aff-small aff-gap-sm" id="affModalCalcNote"></span>
    `, () => {
      const update = () => {
        const box = $("affModalCalcResult");
        const note = $("affModalCalcNote");
        if (!box) return;
        const calc = computeCommissionEstimate($("affModalNet")?.value, $("affModalQty")?.value, cfg);
        if (calc.ok) {
          box.className = "aff-calc-result aff-gap";
          box.innerHTML = `<span style="font-size:12.5px; font-weight:600;">Estimasi komisi (${esc(calc.rateLabel)})</span><div class="aff-money">${esc(formatRp(calc.total))}</div>`;
          if (note) note.textContent = calc.roundingNote;
        } else {
          box.className = "aff-info-strip aff-tone-amber aff-gap";
          box.textContent = calc.message;
          if (note) note.textContent = "";
        }
      };
      $("affModalNet")?.addEventListener("input", update);
      $("affModalQty")?.addEventListener("input", update);
      update();
    });
  }

  function openRulesDialog() {
    const cfg = memberAffData?.settings || {
      commissionType: "percent",
      commissionValue: 30,
      includeUpgrades: true,
      requireActiveLicense: true,
      minWithdrawAmount: 50000,
      cookieDays: 30,
    };
    const rateText =
      cfg.commissionType === "fixed"
        ? `${formatRp(cfg.commissionValue)} per transaksi`
        : `${cfg.commissionValue}% dari harga jual bersih`;
    const scopeText = cfg.includeUpgrades
      ? "pembelian lisensi baru dan upgrade Smartphone Android"
      : "pembelian lisensi baru";

    openDialog("Ketentuan Program Affiliate", `
      <p class="aff-sub">Komisi sebesar <strong>${esc(rateText)}</strong> dihitung dari transaksi berbayar untuk ${esc(scopeText)} yang terverifikasi melalui link referral Anda.</p>
      <div class="aff-info-strip aff-tone-gray aff-gap" style="display:grid; gap:8px;">
        <div><strong>Masa berlaku cookie:</strong> ${cfg.cookieDays || 30} hari sejak klik referral. Klik saja belum menghasilkan komisi.</div>
        <div><strong>Minimum pencairan:</strong> ${esc(formatRp(cfg.minWithdrawAmount || 50000))} dari saldo tersedia.</div>
        <div><strong>Kepesertaan:</strong> ${cfg.requireActiveLicense ? "Membutuhkan lisensi Arva Nexmus aktif." : "Terbuka untuk seluruh akun member terdaftar."}</div>
        <div><strong>Bonus materi promosi:</strong> Terbuka otomatis secara kumulatif seumur hidup pada 1, 3, dan 5 penjualan terverifikasi aktif (pembelian baru &amp; upgrade Android), bersifat non-tunai, terpisah dari 7 modul Nexmus Academy, dan aksesnya dikunci oleh server.</div>
        <div><strong>Pengecualian:</strong> Pembelian sendiri (self-referral), kupon gratis 100%, dan transaksi yang dibatalkan/di-refund tidak menghasilkan komisi maupun progres bonus.</div>
      </div>
      <p class="aff-small aff-gap">Saldo yang sedang diajukan pencairan akan ditahan sementara sampai diproses Admin dan tidak dihitung ke total sudah cair sebelum transfer selesai.</p>
    `);
  }

  async function openBonusDialog(bonusKey) {
    const bonuses = memberAffData?.bonuses;
    if (!bonuses || !Array.isArray(bonuses.items)) return;
    const item = bonuses.items.find((b) => b.key === bonusKey);
    if (!item) return;
    const salesCount = Number(bonuses.verifiedSales ?? memberAffData?.stats?.totalSales) || 0;

    if (!item.unlocked) {
      const remain = Math.max(1, item.target - salesCount);
      openDialog(item.title, `
        <div class="aff-pair">
          ${tileHtml(item.icon || "gift", "purple", true)}
          ${pillHtml("Terkunci", "gray")}
        </div>
        <p class="aff-sub aff-gap">${esc(item.summary || "")}</p>
        <p class="aff-sub aff-gap-sm">Target <strong>${item.target} penjualan terverifikasi</strong> · Progres Anda saat ini ${salesCount} penjualan.</p>
        <div class="aff-info-strip aff-tone-purple aff-gap">Perlu ${remain} penjualan terverifikasi lagi untuk membuka materi ini.</div>
        <button type="button" class="aff-btn aff-btn-primary aff-btn-full aff-gap" id="affShareFromBonusBtn">${svgIcon("share")}<span>Bagikan link</span></button>
        <span class="aff-small aff-gap">Materi bonus bersifat non-tunai, terpisah dari 7 modul Nexmus Academy, dan disimpan serta divalidasi di server.</span>
      `, () => {
        $("affShareFromBonusBtn")?.addEventListener("click", () => openShareDialog());
      });
      return;
    }

    // Unlocked: fetch protected content directly from server
    openDialog(item.title, `
      <div class="aff-pair">
        ${tileHtml(item.icon || "award", "purple", true)}
        ${pillHtml("Terbuka", "green")}
      </div>
      <div class="aff-gap" id="affBonusContentWrap" aria-busy="true">
        <div class="aff-skeleton" style="width:100%; height:96px;"></div>
      </div>
    `);

    const { data } = await apiJson(`/api/member/affiliate/bonuses/${encodeURIComponent(item.key)}`);
    const wrap = $("affBonusContentWrap");
    if (!wrap) return;
    wrap.removeAttribute("aria-busy");

    if (!data?.ok || !data.bonus?.content) {
      wrap.innerHTML = `
        <div class="aff-info-strip aff-tone-amber">${esc(data?.message || "Materi bonus tidak dapat dimuat saat ini.")}</div>
        <button type="button" class="aff-btn aff-btn-outline aff-btn-full aff-gap" id="affRetryBonusBtn">Coba lagi</button>
      `;
      $("affRetryBonusBtn")?.addEventListener("click", () => void openBonusDialog(bonusKey));
      return;
    }

    const contentText = data.bonus.content;
    wrap.innerHTML = `
      <p class="aff-sub">Target ${item.target} penjualan terverifikasi tercapai (${salesCount} penjualan aktif).</p>
      <div class="aff-info-strip aff-tone-gray aff-gap" style="white-space:pre-wrap; max-height:280px; overflow-y:auto;">${esc(contentText)}</div>
      <button type="button" class="aff-btn aff-btn-primary aff-btn-full aff-gap" id="affCopyBonusBtn">${svgIcon("copy")}<span>Salin materi</span></button>
      <span class="aff-small aff-gap">Materi promosi non-tunai (terpisah dari 7 modul Nexmus Academy). Tidak menambah saldo komisi.</span>
    `;
    $("affCopyBonusBtn")?.addEventListener("click", async () => {
      const ok = await copyTextStrict(contentText, item.title);
      if (ok) {
        closeDialog();
        notify("Materi bonus berhasil disalin.", "success");
      }
    });
  }

  function openBankDialog() {
    if (!memberAffData) return;
    const prof = memberAffData.profile || {};
    openDialog("Kelola rekening pencairan", `
      <p class="aff-sub">Simpan tujuan transfer untuk pencairan komisi. Nomor rekening akan disamarkan pada ringkasan halaman.</p>
      <form id="affBankForm" class="aff-gap" novalidate>
        <div class="aff-field">
          <label for="affDlgBankName">Bank / E-Wallet</label>
          <input id="affDlgBankName" class="aff-input" type="text" maxlength="60" placeholder="BCA / Mandiri / GoPay / DANA" value="${esc(prof.bankName || "")}" required />
        </div>
        <div class="aff-field aff-gap-sm">
          <label for="affDlgAccNum">Nomor Rekening / HP</label>
          <input id="affDlgAccNum" class="aff-input" type="text" maxlength="60" placeholder="1234567890" value="${esc(prof.accountNumber || "")}" required />
        </div>
        <div class="aff-field aff-gap-sm">
          <label for="affDlgAccHolder">Nama Pemilik Rekening</label>
          <input id="affDlgAccHolder" class="aff-input" type="text" maxlength="80" placeholder="Nama lengkap sesuai rekening" value="${esc(prof.accountHolder || "")}" required />
        </div>
        <div class="aff-form-error" id="affBankFormErr" role="alert"></div>
        <button type="submit" class="aff-btn aff-btn-primary aff-btn-full aff-gap-sm" id="affBankSaveBtn">Simpan rekening saja</button>
      </form>
    `, () => {
      $("affBankForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (isSavingBank) return;
        const bankName = ($("affDlgBankName")?.value || "").trim();
        const accountNumber = ($("affDlgAccNum")?.value || "").trim();
        const accountHolder = ($("affDlgAccHolder")?.value || "").trim();
        const errEl = $("affBankFormErr");
        if (!bankName || !accountNumber || !accountHolder) {
          if (errEl) errEl.textContent = "Lengkapi bank/e-wallet, nomor rekening, dan nama pemilik.";
          return;
        }
        if (errEl) errEl.textContent = "";
        isSavingBank = true;
        const btn = $("affBankSaveBtn");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Menyimpan…";
        }
        const { data } = await apiJson("/api/member/affiliate/payout-account", {
          method: "POST",
          body: JSON.stringify({ bankName, accountNumber, accountHolder }),
        });
        isSavingBank = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Simpan rekening saja";
        }
        if (data?.ok) {
          closeDialog();
          notify(data.message || "Rekening pencairan berhasil disimpan.", "success");
          void loadMemberAffiliate();
        } else if (errEl) {
          errEl.textContent = data?.message || "Gagal menyimpan rekening.";
        }
      });
    });
  }

  function openWithdrawDialog(prefill = null) {
    if (!memberAffData) return;
    const cfg = memberAffData.settings || {};
    const stats = memberAffData.stats || {};
    const prof = memberAffData.profile || {};
    const minWd = Number(cfg.minWithdrawAmount) || 50000;
    const avail = Number(stats.availableBalance) || 0;

    if (avail < minWd) {
      openBalanceDetailDialog();
      return;
    }

    const bankNameVal = prefill?.bankName ?? prof.bankName ?? "";
    const accNumVal = prefill?.accountNumber ?? prof.accountNumber ?? "";
    const accHolderVal = prefill?.accountHolder ?? prof.accountHolder ?? "";
    const amountVal = prefill?.amount ?? avail;

    openDialog("Ajukan pencairan komisi", `
      <div class="aff-info-strip aff-tone-gray aff-pair">
        <span>Saldo tersedia</span>
        <strong>${esc(formatRp(avail))}</strong>
      </div>
      <form id="affWdForm" class="aff-gap" novalidate>
        <div class="aff-field">
          <label for="affWdAmount">Nominal pencairan (Rp)</label>
          <input id="affWdAmount" class="aff-input" type="number" min="${minWd}" max="${avail}" step="1" value="${esc(String(amountVal))}" inputmode="numeric" required />
          <span class="aff-small" style="margin-top:4px;">Minimum ${esc(formatRp(minWd))} · Maksimum ${esc(formatRp(avail))}</span>
        </div>
        <div class="aff-field aff-gap-sm">
          <label for="affWdBank">Bank / E-Wallet</label>
          <input id="affWdBank" class="aff-input" type="text" maxlength="60" placeholder="BCA / Mandiri / GoPay / DANA" value="${esc(bankNameVal)}" required />
        </div>
        <div class="aff-field aff-gap-sm">
          <label for="affWdAccNum">Nomor Rekening / HP</label>
          <input id="affWdAccNum" class="aff-input" type="text" maxlength="60" placeholder="1234567890" value="${esc(accNumVal)}" required />
        </div>
        <div class="aff-field aff-gap-sm">
          <label for="affWdAccHolder">Nama Pemilik Rekening</label>
          <input id="affWdAccHolder" class="aff-input" type="text" maxlength="80" placeholder="Nama lengkap sesuai rekening" value="${esc(accHolderVal)}" required />
        </div>
        <div class="aff-form-error" id="affWdFormErr" role="alert"></div>
        <div class="aff-row aff-wrap aff-gap-sm">
          <button type="submit" class="aff-btn aff-btn-primary aff-btn-full">Tinjau pengajuan</button>
          <button type="button" class="aff-btn aff-btn-outline aff-btn-full" id="affWdSaveBankOnly">Simpan rekening saja</button>
        </div>
      </form>
    `, () => {
      const readFields = () => ({
        amount: Number($("affWdAmount")?.value),
        bankName: ($("affWdBank")?.value || "").trim(),
        accountNumber: ($("affWdAccNum")?.value || "").trim(),
        accountHolder: ($("affWdAccHolder")?.value || "").trim(),
      });

      $("affWdSaveBankOnly")?.addEventListener("click", async () => {
        if (isSavingBank) return;
        const f = readFields();
        const errEl = $("affWdFormErr");
        if (!f.bankName || !f.accountNumber || !f.accountHolder) {
          if (errEl) errEl.textContent = "Lengkapi data bank/e-wallet, nomor rekening, dan nama pemilik.";
          return;
        }
        isSavingBank = true;
        const { data } = await apiJson("/api/member/affiliate/payout-account", {
          method: "POST",
          body: JSON.stringify({
            bankName: f.bankName,
            accountNumber: f.accountNumber,
            accountHolder: f.accountHolder,
          }),
        });
        isSavingBank = false;
        if (data?.ok) {
          closeDialog();
          notify(data.message || "Rekening disimpan.", "success");
          void loadMemberAffiliate();
        } else if (errEl) {
          errEl.textContent = data?.message || "Gagal menyimpan rekening.";
        }
      });

      $("affWdForm")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const f = readFields();
        const errEl = $("affWdFormErr");
        if (!Number.isSafeInteger(f.amount) || f.amount < minWd || f.amount > avail) {
          if (errEl) errEl.textContent = `Masukkan nominal bulat antara ${formatRp(minWd)} hingga ${formatRp(avail)}.`;
          return;
        }
        if (!f.bankName || !f.accountNumber || !f.accountHolder) {
          if (errEl) errEl.textContent = "Lengkapi bank/e-wallet, nomor rekening, dan nama pemilik rekening.";
          return;
        }
        if (errEl) errEl.textContent = "";
        openWithdrawReviewDialog(f);
      });
    });
  }

  function openWithdrawReviewDialog(draft) {
    const maskedAcc = maskAccountNumber(draft.accountNumber);
    openDialog("Tinjau pengajuan pencairan", `
      <p class="aff-sub">Periksa kembali nominal dan tujuan transfer sebelum mengirim pengajuan ke Admin.</p>
      <div class="aff-info-strip aff-tone-gray aff-gap" style="display:grid; gap:8px;">
        <div class="aff-pair"><span>Nominal pencairan</span><strong class="aff-money" style="font-size:20px;">${esc(formatRp(draft.amount))}</strong></div>
        <div class="aff-pair"><span>Bank / E-Wallet</span><strong>${esc(draft.bankName)}</strong></div>
        <div class="aff-pair"><span>Nomor tujuan</span><strong>${esc(maskedAcc)}</strong></div>
        <div class="aff-pair"><span>Atas nama</span><strong>${esc(draft.accountHolder)}</strong></div>
      </div>
      <div class="aff-info-strip aff-tone-amber aff-gap-sm">
        Saldo sebesar ${esc(formatRp(draft.amount))} akan ditahan selama proses verifikasi Admin dan baru masuk ke total sudah cair setelah transfer selesai.
      </div>
      <div class="aff-form-error" id="affWdReviewErr" role="alert"></div>
      <div class="aff-row aff-wrap aff-gap-sm">
        <button type="button" class="aff-btn aff-btn-primary aff-btn-full" id="affBtnConfirmWithdraw">Konfirmasi &amp; Ajukan</button>
        <button type="button" class="aff-btn aff-btn-text aff-btn-full" id="affBtnBackWithdraw">Ubah data</button>
      </div>
    `, () => {
      $("affBtnBackWithdraw")?.addEventListener("click", () => {
        if (isSubmittingWithdraw) return;
        openWithdrawDialog(draft);
      });

      $("affBtnConfirmWithdraw")?.addEventListener("click", async () => {
        if (isSubmittingWithdraw) return;
        isSubmittingWithdraw = true;
        const btn = $("affBtnConfirmWithdraw");
        const backBtn = $("affBtnBackWithdraw");
        const errEl = $("affWdReviewErr");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Mengirim pengajuan…";
        }
        if (backBtn) backBtn.disabled = true;
        if (errEl) errEl.textContent = "";

        const { data } = await apiJson("/api/member/affiliate/withdraw", {
          method: "POST",
          body: JSON.stringify(draft),
        });

        isSubmittingWithdraw = false;
        if (data?.ok) {
          closeDialog();
          activeHistoryTab = 1;
          notify(data.message || "Pengajuan pencairan berhasil dikirim.", "success");
          await loadMemberAffiliate();
          $("affHistoryPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else {
          if (btn) {
            btn.disabled = false;
            btn.textContent = "Konfirmasi & Ajukan";
          }
          if (backBtn) backBtn.disabled = false;
          if (errEl) errEl.textContent = data?.message || "Gagal mengirim pengajuan pencairan.";
        }
      });
    });
  }

  // ==================== ADMIN: AFFILIATE SETTINGS & PENCAIRAN (PRESERVED) ====================

  async function loadAdminAffiliate() {
    const { data } = await apiJson("/api/admin/affiliate");
    if (!data?.ok) {
      notify(data?.message || "Gagal memuat data affiliate admin.", "error");
      return;
    }
    renderAdminAffiliate(data);
  }

  function renderAdminAffiliate(d) {
    const cfg = d.settings || {};
    const sum = d.summary || {};

    if ($("navPendingWithdrawCount")) {
      $("navPendingWithdrawCount").textContent = String(sum.pendingWithdrawCount || 0);
    }
    if ($("admAffCount")) $("admAffCount").textContent = String(sum.totalAffiliates || 0);
    if ($("admAffSales")) $("admAffSales").textContent = `${sum.totalSales || 0} (${sum.totalClicks || 0} klik)`;
    if ($("admAffCommission")) $("admAffCommission").textContent = formatRpSpaced(sum.totalCommission || 0);
    if ($("admAffPendingWd")) {
      $("admAffPendingWd").textContent = `${formatRpSpaced(sum.pendingWithdrawAmount || 0)} (${sum.pendingWithdrawCount || 0})`;
    }

    if ($("admAffEnabled")) $("admAffEnabled").checked = Boolean(cfg.enabled);
    if ($("admAffRequireLicense")) $("admAffRequireLicense").checked = Boolean(cfg.requireActiveLicense);
    if ($("admAffIncludeUpgrades")) $("admAffIncludeUpgrades").checked = Boolean(cfg.includeUpgrades);
    if ($("admAffCommType")) $("admAffCommType").value = cfg.commissionType || "percent";
    if ($("admAffCommValue")) $("admAffCommValue").value = String(cfg.commissionValue ?? 30);
    if ($("admAffMinWithdraw")) $("admAffMinWithdraw").value = String(cfg.minWithdrawAmount ?? 50000);
    if ($("admAffCookieDays")) $("admAffCookieDays").value = String(cfg.cookieDays ?? 30);

    const wdBox = $("admAffWithdrawalsList");
    if (wdBox) {
      const list = d.withdrawals || [];
      wdBox.innerHTML = list.length
        ? list
            .map((w) => {
              const badge =
                w.status === "paid"
                  ? `<span class="badge badge-success">Dibayar</span>`
                  : w.status === "rejected"
                    ? `<span class="badge badge-danger">Ditolak</span>`
                    : `<span class="badge badge-warning">Menunggu Transfer</span>`;
              const actions =
                w.status === "pending"
                  ? `
                  <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
                    <button type="button" class="btn btn-primary btn-sm adm-wd-pay" data-id="${esc(w.id)}" data-code="${esc(w.code)}">Tandai Sudah Dibayar</button>
                    <button type="button" class="btn btn-secondary btn-sm adm-wd-reject" data-id="${esc(w.id)}" data-code="${esc(w.code)}">Tolak</button>
                  </div>`
                  : "";
              return `
          <div class="portal-row-item" style="flex-direction:column; align-items:stretch;">
            <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
              <div>
                <strong>${esc(w.code)} · ${formatRpSpaced(w.amount)} ${badge}</strong>
                <div class="muted" style="font-size:12.5px; margin-top:2px;">
                  ${esc(w.userName)} (${esc(w.userEmail)}) · Kode: <code>${esc(w.referralCode)}</code>
                </div>
                <div class="muted" style="font-size:12.5px; margin-top:2px;">
                  Tujuan: <strong>${esc(w.bankName)}</strong> · <code>${esc(w.accountNumber)}</code> a.n. ${esc(w.accountHolder)}
                </div>
                <div class="muted" style="font-size:12px; margin-top:2px;">
                  Diajukan: ${formatDate(w.createdAt)}${w.transferRef ? ` · Ref: ${esc(w.transferRef)}` : ""}${w.adminNote ? ` · Catatan: ${esc(w.adminNote)}` : ""}
                </div>
              </div>
            </div>
            ${actions}
          </div>`;
            })
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada pengajuan pencairan affiliate.</p>`;
    }

    const commBox = $("admAffCommissionsList");
    if (commBox) {
      const list = d.commissions || [];
      commBox.innerHTML = list.length
        ? list
            .map(
              (c) => `
          <div class="portal-row-item">
            <div class="portal-row-text">
              <strong>${esc(c.referrerName)} (<code>${esc(c.referrerCode)}</code>) → <span style="color:var(--success-text, #047857);">+${formatRpSpaced(c.commissionAmount)}</span></strong>
              <small>${esc(c.orderCode)} · ${esc(c.planName)} · Harga bayar ${formatRpSpaced(c.orderAmount)} (${c.commissionType === "fixed" ? "Tetap" : `${c.commissionRate}%`}) · Pembeli ${esc(c.buyerEmailMasked)} · ${formatDate(c.createdAt)}</small>
            </div>
          </div>`
            )
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada transaksi referral tercatat.</p>`;
    }
  }

  // ==================== EVENT WIRING ====================

  document.addEventListener("DOMContentLoaded", () => {
    // Dialog close focus restore & backdrop click
    const dialog = $("affDialog");
    dialog?.addEventListener("close", () => {
      if (lastFocusedTrigger && document.contains(lastFocusedTrigger)) {
        lastFocusedTrigger.focus();
      }
      lastFocusedTrigger = null;
    });
    dialog?.addEventListener("click", (e) => {
      if (e.target === dialog) closeDialog();
    });

    // Retry button on error
    $("btnRetryAffiliate")?.addEventListener("click", () => void loadMemberAffiliate());

    // Hero copy link (strict clipboard verification — checkmark ONLY when succeeded)
    $("btnCopyAffLink")?.addEventListener("click", async () => {
      const url = memberAffData?.referralUrl || "";
      if (!url) return;
      const btn = $("btnCopyAffLink");
      const ok = await copyTextStrict(url, "Link referral");
      if (ok && btn) {
        clearTimeout(copyBtnResetTimer);
        btn.innerHTML = `${svgIcon("check")}<span>Link disalin</span>`;
        notify("Link referral berhasil disalin.", "success");
        copyBtnResetTimer = setTimeout(() => {
          btn.innerHTML = `${svgIcon("copy")}<span>Salin link</span>`;
        }, 2400);
      }
    });

    // Hero copy referral code
    $("btnCopyAffCode")?.addEventListener("click", async () => {
      const code = memberAffData?.profile?.code || "";
      if (!code) return;
      const ok = await copyTextStrict(code, "Kode referral");
      if (ok) {
        notify(`Kode referral ${code} disalin.`, "success");
      }
    });

    // Hero action tools
    $("btnAffShare")?.addEventListener("click", () => openShareDialog());
    $("btnAffCalc")?.addEventListener("click", () => openCalcDialog());
    $("btnAffRules")?.addEventListener("click", () => openRulesDialog());
    $("btnAffLockRules")?.addEventListener("click", () => openRulesDialog());

    // Delegated KPI card clicks
    $("affStatsGrid")?.addEventListener("click", (e) => {
      const card = e.target.closest("[data-aff-kpi]");
      if (!card) return;
      const key = card.dataset.affKpi;
      if (key === "clicks") openClicksDetailDialog();
      else if (key === "sales") switchHistoryTab(0, true);
      else if (key === "available") openBalanceDetailDialog();
      else if (key === "paid") switchHistoryTab(1, true);
    });

    // Delegated Bonus milestone clicks (server-validated)
    $("affLeftPanel")?.addEventListener("click", (e) => {
      const trigger = e.target.closest("[data-aff-bonus-key]");
      if (!trigger) return;
      const key = trigger.dataset.affBonusKey;
      if (key) void openBonusDialog(key);
    });

    // Admin events (preserved)
    $("formAdminAffSettings")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        enabled: Boolean($("admAffEnabled")?.checked),
        requireActiveLicense: Boolean($("admAffRequireLicense")?.checked),
        includeUpgrades: Boolean($("admAffIncludeUpgrades")?.checked),
        commissionType: $("admAffCommType")?.value || "percent",
        commissionValue: Number($("admAffCommValue")?.value || 30),
        minWithdrawAmount: Number($("admAffMinWithdraw")?.value || 50000),
        cookieDays: Number($("admAffCookieDays")?.value || 30),
      };
      const { data } = await apiJson("/api/admin/affiliate/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(data?.message || "Pengaturan affiliate disimpan.", data?.ok ? "success" : "error");
      if (data?.ok) void loadAdminAffiliate();
    });

    $("admAffWithdrawalsList")?.addEventListener("click", async (e) => {
      const payBtn = e.target.closest(".adm-wd-pay");
      const rejBtn = e.target.closest(".adm-wd-reject");
      if (!payBtn && !rejBtn) return;
      const btn = payBtn || rejBtn;
      const id = btn.dataset.id;
      const code = btn.dataset.code || "";
      const action = payBtn ? "paid" : "rejected";
      const transferRef = payBtn ? prompt(`Nomor referensi transfer untuk ${code} (opsional):`, "") : "";
      if (payBtn && transferRef === null) return;
      const adminNote = rejBtn
        ? prompt(`Alasan penolakan untuk ${code}:`, "Data rekening belum sesuai")
        : "";
      if (rejBtn && adminNote === null) return;

      const { data } = await apiJson(`/api/admin/affiliate/withdrawals/${encodeURIComponent(id)}/process`, {
        method: "POST",
        body: JSON.stringify({ action, transferRef: transferRef || "", adminNote: adminNote || "" }),
      });
      notify(data?.message || "Status pencairan diperbarui.", data?.ok ? "success" : "error");
      if (data?.ok) void loadAdminAffiliate();
    });
  });

  window.__arvaOnShowAffiliate = loadMemberAffiliate;
  window.__arvaAdminOnShowAffiliate = loadAdminAffiliate;
})();
