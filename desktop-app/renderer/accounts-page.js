/* =====================================================================
   ARVA NEXMUS DESKTOP — KELOLA AKUN CONTROLLER
   Wired strictly to window.arvaDesktop IPC. Zero demo/simulation data.
   ===================================================================== */
(function () {
  "use strict";

  const VIEW_STORAGE_KEY = "arva_accounts_view_mode";

  const AVATAR_PRESETS = [
    { key: "muse", label: "Muse 3D", src: "assets/muse-mascot.png", isMascot: true },
    { key: "siera", label: "Siera", src: "assets/avatar_siera.webp", isMascot: false },
    { key: "arka", label: "Arka", src: "assets/avatar_arka.webp", isMascot: false },
    { key: "lyra", label: "Lyra", src: "assets/avatar_lyra.webp", isMascot: false },
    { key: "nova", label: "Nova", src: "assets/avatar_nova.webp", isMascot: false },
  ];
  const PRESET_MAP = Object.fromEntries(AVATAR_PRESETS.map((p) => [p.key, p]));

  const ICONS = {
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
    list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>`,
    grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    more: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
    launch: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>`,
    arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
    winOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18"/></svg>`,
    winClosed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 12h6"/></svg>`,
    pin: `<svg class="ka-pin-ico" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg>`,
    pinOutline: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    cpu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>`,
    signup: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/></svg>`,
    reset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
    statusReady: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
    statusRegistering: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
    statusDraft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-dasharray="4 3"/></svg>`,
    statusBlocked: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m6.5 6.5 11 11"/></svg>`,
    sweep: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/></svg>`,
    closeWin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 10 6 6M15 10l-6 6"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    chrome: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.6"/><path d="M12 8.4h8.2M8.9 13.8 4.8 6.7M15.1 13.8l-4.1 7.1"/></svg>`,
  };

  const STATUS_META = {
    ready: { label: "Siap pakai", cls: "is-ready", icon: ICONS.statusReady },
    registering: { label: "Sedang daftar", cls: "is-registering", icon: ICONS.statusRegistering },
    draft: { label: "Draft", cls: "is-draft", icon: ICONS.statusDraft },
    blocked: { label: "Diblokir", cls: "is-blocked", icon: ICONS.statusBlocked },
  };

  const ui = {
    initialized: false,
    accounts: [],
    openSet: new Set(),
    workingSet: new Set(),
    proxyOn: false,
    search: "",
    filter: "all",
    view: loadSavedView(),
    busyIds: new Set(),
    vmProbingIds: new Set(),
    vmErrorsById: new Map(), // accountId -> error message
    usageProbingIds: new Set(),
    usageErrorsById: new Map(), // accountId -> error message
    refProbingIds: new Set(),
    refProbingAll: false,
    categoryFilter: "all",
    selectedIds: new Set(),
    batchBusy: false,
    batchProgress: "",
    announcement: null,
    announcementLoaded: false,
    catchAllDomain: "",
    chromeMap: new Map(), // accountId -> snapshot sesi Chrome
    chromeCfg: null,
    activePopover: null, // { type: 'account'|'global', accountId?, anchorEl }
    drawer: null, // { mode: 'edit'|'create'|'vm'|'confirm', accountId?, dirty, confirmDiscard, ... }
    lastFocusEl: null,
  };

  function loadSavedView() {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === "cards" || saved === "list") return saved;
    } catch {
      /* ignore */
    }
    return "list";
  }

  function saveView(mode) {
    ui.view = mode === "cards" ? "cards" : "list";
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, ui.view);
    } catch {
      /* ignore */
    }
  }

  function getApi() {
    return window.arvaDesktop;
  }

  function showToast(msg) {
    if (typeof window.__arvaToast === "function") {
      window.__arvaToast(msg);
    }
  }

  async function triggerRefresh() {
    if (typeof window.__arvaRefresh === "function") {
      await window.__arvaRefresh();
    }
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getInitials(label) {
    const clean = String(label || "").trim();
    if (!clean) return "MU";
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }

  function avatarToneFor(acc) {
    const st = acc?.status || "draft";
    if (st === "ready") return "tone-green";
    if (st === "registering") return "tone-amber";
    return "tone-blue";
  }

  function renderAvatarHtml(acc, overrideAvatar) {
    const raw = overrideAvatar !== undefined ? overrideAvatar : acc?.avatar;
    const val = String(raw ?? "").trim();
    const tone = avatarToneFor(acc);

    if (val === "initials" || val === "") {
      return `<span class="ka-avatar ${tone}" aria-hidden="true">${esc(getInitials(acc?.label))}</span>`;
    }
    if (val.startsWith("data:image/")) {
      return `<span class="ka-avatar ${tone}" aria-hidden="true"><img src="${esc(val)}" alt="" /></span>`;
    }
    const preset = PRESET_MAP[val];
    if (preset) {
      return `<span class="ka-avatar ${tone} ${preset.isMascot ? "is-mascot" : ""}" aria-hidden="true"><img src="${esc(preset.src)}" alt="" /></span>`;
    }
    return `<span class="ka-avatar ${tone}" aria-hidden="true">${esc(getInitials(acc?.label))}</span>`;
  }

  function formatGb(gb) {
    const n = Number(gb);
    if (!Number.isFinite(n) || n <= 0) return "—";
    return n >= 10 ? `${Math.round(n)} GB` : `${n.toFixed(1)} GB`;
  }

  function formatDateTime(ts) {
    if (!ts) return "";
    try {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function normalizeStatus(st) {
    return ["ready", "registering", "draft", "blocked"].includes(st) ? st : "draft";
  }

  function getSortedFilteredAccounts() {
    const q = ui.search.trim().toLowerCase();
    const indexed = ui.accounts.map((acc, idx) => ({ acc, idx }));
    // Stable sort: pinned first, unpinned second, preserving original order within each group
    indexed.sort((a, b) => {
      const pa = a.acc.pinned ? 1 : 0;
      const pb = b.acc.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return a.idx - b.idx;
    });

    return indexed
      .map((x) => x.acc)
      .filter((acc) => {
        const st = normalizeStatus(acc.status);
        if (ui.filter !== "all" && st !== ui.filter) return false;
        if (ui.categoryFilter !== "all" && String(acc.category || "").trim() !== ui.categoryFilter) return false;
        if (q) {
          const hay = `${acc.label || ""} ${acc.email || ""} ${acc.category || ""} ${acc.referralCode || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  function getPrimaryAction(acc, isOpen) {
    if (isOpen) {
      return { action: "focus-window", label: "Ke jendela", cls: "is-open", icon: ICONS.arrowRight };
    }
    // Akun yang belum selesai daftar harus lewat wizard verifikasi, bukan langsung Chrome.
    const st = normalizeStatus(acc.status);
    const hasMuse = Boolean(String(acc.referralCode || "").trim() || acc.redeemBonusClaimed);
    if (acc.needsRelogin) {
      return { action: "open-signup", label: "Masuk ulang", cls: "is-pending", icon: ICONS.arrowRight };
    }
    if (!hasMuse && st === "draft") {
      return { action: "open-signup", label: "Masuk / Daftar", cls: "is-pending", icon: ICONS.arrowRight };
    }
    if (!hasMuse && st === "registering") {
      return { action: "open-signup", label: "Lanjut daftar", cls: "is-pending", icon: ICONS.arrowRight };
    }
    return { action: "chrome-open", label: "Buka di Chrome", cls: "", icon: ICONS.chrome };
  }

  function ensureShell() {
    const root = document.getElementById("accountsPageRoot");
    if (!root) return false;
    if (ui.initialized && root.querySelector("#kaListMount")) return true;

    root.innerHTML = `
      <div id="kaAnnounceBanner" class="ka-announce-banner" hidden role="status"></div>

      <div id="kaVpsBanner" class="ka-vps-banner" hidden role="status">
        <div class="ka-vps-banner-copy">
          ${ICONS.warn}
          <span>Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu untuk membuka Muse, mendaftar, atau cek VM.</span>
        </div>
        <button type="button" class="ka-btn ka-btn-link" id="kaGoVpsBtn">Buka Koneksi VPS</button>
      </div>

      <div class="ka-toolbar" role="region" aria-label="Filter dan tampilan akun">
        <label class="ka-search" for="kaSearchInput">
          ${ICONS.search}
          <input id="kaSearchInput" type="search" placeholder="Cari nama atau email" autocomplete="off" spellcheck="false" />
        </label>

        <div class="ka-filters" id="kaFiltersGroup" role="group" aria-label="Filter status akun">
          <button type="button" class="ka-btn ka-filter-btn" data-ka-filter="all" aria-pressed="true">
            Semua <b id="kaCntAll">0</b>
          </button>
          <button type="button" class="ka-btn ka-filter-btn" data-ka-filter="ready" aria-pressed="false">
            Siap pakai <b id="kaCntReady">0</b>
          </button>
          <button type="button" class="ka-btn ka-filter-btn" data-ka-filter="registering" aria-pressed="false">
            Sedang daftar <b id="kaCntReg">0</b>
          </button>
          <select id="kaFilterMore" class="ka-filter-more" aria-label="Filter status lainnya">
            <option value="">Lainnya</option>
            <option value="draft" id="kaOptDraft">Draft (0)</option>
            <option value="blocked" id="kaOptBlocked">Diblokir (0)</option>
          </select>
          <select id="kaFilterCategory" class="ka-filter-more" aria-label="Filter kategori akun" hidden>
            <option value="all">Semua kategori</option>
          </select>
        </div>

        <button type="button" class="ka-btn ka-btn-border ka-net-btn" id="kaNetworkBtn" title="Buka tautan undangan Jaringan Muse secara aman di Chrome akun tujuan">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
          <span>Jaringan Muse</span>
        </button>

        <button type="button" class="ka-btn ka-btn-border ka-net-btn" id="kaOtpBtn" title="Baca kode OTP terbaru dari email domain sendiri via IMAP (read-only)">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
          <span>Inbox OTP</span>
        </button>

        <button type="button" class="ka-btn ka-btn-border ka-net-btn" id="kaRedeemBtn" title="Redeem kode teman (+1B token) massal dengan Smart Guard 48 jam">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>
          <span>Redeem +1B</span>
        </button>

        <div class="ka-switch" role="group" aria-label="Mode tampilan">
          <button type="button" class="ka-btn" data-ka-view="list" aria-pressed="true" title="Tampilan Daftar">
            ${ICONS.list}<span>Daftar</span>
          </button>
          <button type="button" class="ka-btn" data-ka-view="cards" aria-pressed="false" title="Tampilan Kartu">
            ${ICONS.grid}<span>Kartu</span>
          </button>
        </div>
      </div>

      <div id="kaRefSummaryBar" class="ka-ref-summary-bar" hidden></div>

      <div id="kaBatchBar" class="ka-batch-bar" hidden></div>

      <div id="kaListMount"></div>
    `;

    bindShellEvents(root);
    ui.initialized = true;
    return true;
  }

  function bindShellEvents(root) {
    const searchInput = root.querySelector("#kaSearchInput");
    searchInput?.addEventListener("input", (e) => {
      ui.search = e.target.value;
      renderBody();
    });

    root.querySelector("#kaGoVpsBtn")?.addEventListener("click", () => {
      if (typeof window.__arvaNavigate === "function") {
        window.__arvaNavigate("connection");
      }
    });

    root.querySelector("#kaNetworkBtn")?.addEventListener("click", (e) => {
      openMuseNetworkDrawer("", e.currentTarget);
    });

    root.querySelector("#kaOtpBtn")?.addEventListener("click", (e) => {
      void openImapOtpDrawer("", e.currentTarget);
    });

    root.querySelector("#kaRedeemBtn")?.addEventListener("click", (e) => {
      openRedeemDrawer({
        targetAccountIds: [...ui.selectedIds],
        triggerEl: e.currentTarget,
      });
    });

    root.querySelector("#kaRefSummaryBar")?.addEventListener("click", (e) => {
      if (e.target.closest("#kaRefModalBtn")) {
        openReferralCodesDrawer(e.target.closest("#kaRefModalBtn"));
        return;
      }
      if (e.target.closest("#kaProbeAllRefBtn")) {
        void runReferralProbeAll();
        return;
      }
      const copyBtn = e.target.closest("[data-ka-copy-ref]");
      if (!copyBtn) return;
      const code = copyBtn.dataset.kaCopyRef || "";
      if (!code) return;
      navigator.clipboard
        .writeText(code)
        .then(() => {
          showToast(`Kode referral "${code}" disalin.`);
          const lbl = copyBtn.querySelector("[data-ka-copy-lbl]");
          if (lbl) {
            const orig = lbl.textContent;
            lbl.textContent = "Tersalin ✓";
            setTimeout(() => {
              lbl.textContent = orig;
            }, 1500);
          }
        })
        .catch(() => showToast("Gagal menyalin kode referral."));
    });

    root.querySelector("#kaFiltersGroup")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ka-filter]");
      if (!btn) return;
      ui.filter = btn.dataset.kaFilter || "all";
      const moreSel = root.querySelector("#kaFilterMore");
      if (moreSel) moreSel.value = "";
      syncToolbarState();
      renderBody();
    });

    const moreSel = root.querySelector("#kaFilterMore");
    moreSel?.addEventListener("change", (e) => {
      const val = e.target.value;
      ui.filter = val || "all";
      syncToolbarState();
      renderBody();
    });

    const catSel = root.querySelector("#kaFilterCategory");
    catSel?.addEventListener("change", (e) => {
      ui.categoryFilter = e.target.value || "all";
      syncToolbarState();
      renderBody();
    });

    root.querySelector("#kaAnnounceBanner")?.addEventListener("click", (e) => {
      if (!e.target.closest("#kaAnnounceDismiss")) return;
      if (ui.announcement?.id) {
        try { localStorage.setItem("arva_dismissed_ann_id", String(ui.announcement.id)); } catch {}
      }
      ui.announcement = null;
      renderAnnouncementBanner(root);
    });

    root.querySelector("#kaBatchBar")?.addEventListener("click", (e) => {
      if (e.target.closest("#kaBatchSelectAll")) {
        const visible = getSortedFilteredAccounts();
        visible.forEach((a) => ui.selectedIds.add(a.id));
        syncToolbarState();
        renderBody();
        return;
      }
      if (e.target.closest("#kaBatchClear")) {
        ui.selectedIds.clear();
        syncToolbarState();
        renderBody();
        return;
      }
      if (e.target.closest("#kaBatchRestore")) {
        void runRestoreLogin(ui.accounts.filter((a) => ui.selectedIds.has(a.id)));
        return;
      }
      if (e.target.closest("#kaBatchRedeem")) {
        openRedeemDrawer({ targetAccountIds: [...ui.selectedIds], triggerEl: e.target.closest("#kaBatchRedeem") });
        return;
      }
      if (e.target.closest("#kaBatchUsage")) {
        void runBatchProbe("usage");
        return;
      }
      if (e.target.closest("#kaBatchRef")) {
        void runBatchProbe("referral");
        return;
      }
      if (e.target.closest("#kaBatchPortalStock")) {
        void copyPortalBulkStock(ui.accounts.filter((a) => ui.selectedIds.has(a.id)));
        return;
      }
      if (e.target.closest("#kaBatchCsv")) {
        exportAccountsCsv(ui.accounts.filter((a) => ui.selectedIds.has(a.id)));
      }
    });

    root.querySelector(".ka-switch")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ka-view]");
      if (!btn) return;
      saveView(btn.dataset.kaView);
      syncToolbarState();
      renderBody();
    });

    root.querySelector("#kaListMount")?.addEventListener("click", (e) => {
      const clearBtn = e.target.closest("[data-ka-clear-filter]");
      if (clearBtn) {
        ui.search = "";
        ui.filter = "all";
        const inp = root.querySelector("#kaSearchInput");
        if (inp) inp.value = "";
        const sel = root.querySelector("#kaFilterMore");
        if (sel) sel.value = "";
        syncToolbarState();
        renderBody();
        inp?.focus();
        return;
      }

      const emptyAdd = e.target.closest("[data-ka-empty-add]");
      if (emptyAdd) {
        openCreateDrawer(emptyAdd);
        return;
      }

      const copyRefBtn = e.target.closest("[data-ka-copy-ref]");
      if (copyRefBtn) {
        e.stopPropagation();
        const code = copyRefBtn.dataset.kaCopyRef || "";
        if (!code) return;
        navigator.clipboard
          .writeText(code)
          .then(() => {
            showToast(`Kode referral "${code}" disalin.`);
            const lbl = copyRefBtn.querySelector("[data-ka-copy-lbl]");
            if (lbl) {
              const orig = lbl.textContent;
              lbl.textContent = "Tersalin ✓";
              setTimeout(() => {
                lbl.textContent = orig;
              }, 1500);
            }
          })
          .catch(() => showToast("Gagal menyalin kode referral."));
        return;
      }

      const selectChk = e.target.closest("[data-ka-select-id]");
      if (selectChk) {
        e.stopPropagation();
        const id = selectChk.dataset.kaSelectId;
        if (selectChk.checked) ui.selectedIds.add(id);
        else ui.selectedIds.delete(id);
        renderBatchBar(root);
        return;
      }

      const totpBtn = e.target.closest("[data-ka-totp-id]");
      if (totpBtn) {
        e.stopPropagation();
        void copyAccountTotp(totpBtn.dataset.kaTotpId, totpBtn);
        return;
      }

      const redeemBtn = e.target.closest("[data-ka-toggle-redeem]");
      if (redeemBtn) {
        e.stopPropagation();
        void toggleAccountRedeemed(redeemBtn.dataset.kaToggleRedeem);
        return;
      }

      const probeRefBtn = e.target.closest("[data-ka-probe-ref]");
      if (probeRefBtn) {
        e.stopPropagation();
        void runReferralProbe(probeRefBtn.dataset.kaProbeRef);
        return;
      }

      const usageBtn = e.target.closest("[data-ka-usage-id]");
      if (usageBtn) {
        e.stopPropagation();
        void runUsageProbe(usageBtn.dataset.kaUsageId);
        return;
      }

      const editTrigger = e.target.closest("[data-ka-edit-id]");
      if (editTrigger) {
        const id = editTrigger.dataset.kaEditId;
        openEditDrawer(id, editTrigger);
        return;
      }

      const primaryBtn = e.target.closest("[data-ka-primary]");
      if (primaryBtn) {
        const id = primaryBtn.dataset.kaId;
        const act = primaryBtn.dataset.kaPrimary;
        void runPrimaryAction(id, act, primaryBtn);
        return;
      }

      const chromeBtn = e.target.closest("[data-ka-chrome-id]");
      if (chromeBtn) {
        const id = chromeBtn.dataset.kaChromeId;
        if (ui.chromeMap.has(id)) openChromeDrawer(id, chromeBtn);
        else void runPrimaryAction(id, "chrome-open", chromeBtn);
        return;
      }

      const moreBtn = e.target.closest("[data-ka-more-id]");
      if (moreBtn) {
        e.stopPropagation();
        const id = moreBtn.dataset.kaMoreId;
        if (ui.activePopover && ui.activePopover.type === "account" && ui.activePopover.accountId === id) {
          closePopover(false);
        } else {
          openAccountPopover(id, moreBtn);
        }
      }
    });
  }

  function syncToolbarState() {
    const root = document.getElementById("accountsPageRoot");
    if (!root) return;

    const counts = { all: ui.accounts.length, ready: 0, registering: 0, draft: 0, blocked: 0 };
    for (const acc of ui.accounts) {
      const st = normalizeStatus(acc.status);
      counts[st] = (counts[st] || 0) + 1;
    }

    const setTxt = (id, v) => {
      const el = root.querySelector(`#${id}`);
      if (el) el.textContent = String(v);
    };
    setTxt("kaCntAll", counts.all);
    setTxt("kaCntReady", counts.ready);
    setTxt("kaCntReg", counts.registering);

    const optDraft = root.querySelector("#kaOptDraft");
    const optBlocked = root.querySelector("#kaOptBlocked");
    if (optDraft) optDraft.textContent = `Draft (${counts.draft})`;
    if (optBlocked) optBlocked.textContent = `Diblokir (${counts.blocked})`;

    const moreSel = root.querySelector("#kaFilterMore");
    if (moreSel) {
      const isMoreActive = ui.filter === "draft" || ui.filter === "blocked";
      moreSel.value = isMoreActive ? ui.filter : "";
      moreSel.classList.toggle("is-active", isMoreActive);
    }

    root.querySelectorAll("[data-ka-filter]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.kaFilter === ui.filter));
    });

    root.querySelectorAll("[data-ka-view]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.kaView === ui.view));
    });

    const banner = root.querySelector("#kaVpsBanner");
    if (banner) {
      banner.hidden = Boolean(ui.proxyOn);
    }

    // Category filter dropdown
    const catSel = root.querySelector("#kaFilterCategory");
    if (catSel) {
      const cats = [...new Set(ui.accounts.map((a) => String(a.category || "").trim()).filter(Boolean))].sort();
      catSel.hidden = cats.length === 0;
      if (cats.length === 0) ui.categoryFilter = "all";
      if (ui.categoryFilter !== "all" && !cats.includes(ui.categoryFilter)) ui.categoryFilter = "all";
      catSel.innerHTML = `<option value="all">Semua kategori</option>${cats.map((c) => `<option value="${esc(c)}" ${c === ui.categoryFilter ? "selected" : ""}>${esc(c)}</option>`).join("")}`;
      catSel.classList.toggle("is-active", ui.categoryFilter !== "all");
    }

    // Prune deleted accounts from selection
    const validIds = new Set(ui.accounts.map((a) => a.id));
    for (const id of [...ui.selectedIds]) {
      if (!validIds.has(id)) ui.selectedIds.delete(id);
    }

    renderAnnouncementBanner(root);
    renderReferralSummaryBar(root);
    renderBatchBar(root);
    if (!ui.announcementLoaded) {
      ui.announcementLoaded = true;
      void loadAnnouncement();
      void loadCatchAllDomain();
    }
  }

  async function loadCatchAllDomain() {
    const api = getApi();
    if (!api?.imapOtp?.getConfig) return;
    try {
      const res = await api.imapOtp.getConfig();
      ui.catchAllDomain = String(res?.config?.catchAllDomain || "").trim();
    } catch {
      /* ignore */
    }
  }
  window.__arvaRefreshCatchAll = (dom) => {
    ui.catchAllDomain = String(dom || "").trim();
  };

  function generateCatchAllAlias(label = "") {
    const dom = String(ui.catchAllDomain || "").trim().replace(/^@+/, "");
    if (!dom) return "";
    const slug = String(label || "muse")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/^\.+|\.+$/g, "")
      .slice(0, 14) || "muse";
    const rand = Math.random().toString(36).slice(2, 6);
    return `${slug}.${rand}@${dom}`;
  }

  async function loadAnnouncement() {
    const api = getApi();
    if (!api || typeof api.getAnnouncement !== "function") return;
    try {
      const res = await api.getAnnouncement();
      const ann = res?.announcement || null;
      if (!ann || !ann.message) return;
      let dismissed = "";
      try { dismissed = localStorage.getItem("arva_dismissed_ann_id") || ""; } catch {}
      if (ann.id && dismissed === String(ann.id)) return;
      ui.announcement = ann;
      const root = document.getElementById("accountsPageRoot");
      if (root) renderAnnouncementBanner(root);
    } catch {
      /* ignore offline */
    }
  }

  function renderAnnouncementBanner(root) {
    const el = root?.querySelector("#kaAnnounceBanner");
    if (!el) return;
    const ann = ui.announcement;
    if (!ann || !ann.message) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }
    el.hidden = false;
    el.innerHTML = `
      <div class="ka-announce-copy">
        <span class="ka-announce-badge">${esc(ann.title || "INFO")}</span>
        <span>${esc(ann.message)}</span>
      </div>
      <button type="button" class="ka-announce-close" id="kaAnnounceDismiss" aria-label="Tutup pengumuman">&times;</button>
    `;
  }

  function renderBatchBar(root) {
    const bar = root?.querySelector("#kaBatchBar");
    if (!bar) return;
    const count = ui.selectedIds.size;
    if (count === 0 && !ui.batchBusy) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <div class="ka-batch-left">
        <strong>${count} akun dipilih</strong>
        ${ui.batchProgress ? `<span class="ka-batch-prog">${esc(ui.batchProgress)}</span>` : ""}
        <button type="button" class="ka-btn ka-btn-link" id="kaBatchSelectAll" ${ui.batchBusy ? "disabled" : ""}>Pilih semua</button>
        <button type="button" class="ka-btn ka-btn-link" id="kaBatchClear" ${ui.batchBusy ? "disabled" : ""}>Batal</button>
      </div>
      <div class="ka-batch-right">
        <button type="button" class="ka-btn ka-btn-border" id="kaBatchRestore" ${ui.batchBusy ? "disabled" : ""} title="Pulihkan login lewat Password + 2FA TOTP dulu, fallback ke IMAP OTP">Pulihkan Login</button>
        <button type="button" class="ka-btn ka-btn-border" id="kaBatchRedeem" ${ui.batchBusy ? "disabled" : ""} title="Redeem kode teman (+1B token) dengan Smart Guard 48 jam">Redeem +1B</button>
        <button type="button" class="ka-btn ka-btn-border" id="kaBatchUsage" ${ui.batchBusy ? "disabled" : ""}>Cek Kuota Massal</button>
        <button type="button" class="ka-btn ka-btn-border" id="kaBatchRef" ${ui.batchBusy ? "disabled" : ""}>Deteksi Referral Massal</button>
        <button type="button" class="ka-btn ka-btn-border" id="kaBatchPortalStock" ${ui.batchBusy ? "disabled" : ""} title="Salin format email | password | link untuk ditempel ke Tambah Massal Admin Portal">Format Stok Portal</button>
        <button type="button" class="ka-btn ka-btn-primary" id="kaBatchCsv" ${ui.batchBusy ? "disabled" : ""}>Export CSV</button>
      </div>
    `;
  }

  function renderReferralSummaryBar(root) {
    const bar = root?.querySelector("#kaRefSummaryBar");
    if (!bar) return;
    const activeAccounts = ui.accounts.filter((a) => normalizeStatus(a.status) === "ready" || ui.chromeMap.has(a.id));
    if (!activeAccounts.length) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }
    const activeWithRef = activeAccounts.filter((a) => String(a.referralCode || "").trim());
    const activeWithSlots = activeWithRef
      .filter((a) => (Number(a.referralCount) || 0) > 0)
      .sort((a, b) => (Number(b.referralCount) || 0) - (Number(a.referralCount) || 0));
    const totalRefs = activeAccounts.reduce((sum, a) => sum + Math.max(0, Number(a.referralCount) || 0), 0);
    bar.hidden = false;
    const chips = activeWithSlots
      .slice(0, 6)
      .map((a) => {
        const code = String(a.referralCode || "").trim();
        const cnt = Math.max(0, Number(a.referralCount) || 0);
        return `
          <button type="button" class="ka-ref-quick" data-ka-copy-ref="${esc(code)}" title="Klik untuk salin kode referral ${esc(a.label)}">
            <span class="ka-ref-quick-acc">${esc(a.label)}</span>
            <code>${esc(code)}</code>
            <span class="ka-ref-quick-cnt">${cnt} ref</span>
            <span class="ka-ref-quick-copy" data-ka-copy-lbl>Salin</span>
          </button>`;
      })
      .join("");
    const emptyHint = activeWithRef.length
      ? `Semua kode terdeteksi saat ini 0 sisa — klik Semua Kode (${activeWithRef.length}) untuk melihat daftarnya.`
      : "Belum terdeteksi — klik Deteksi otomatis saat akun aktif / terbuka di Chrome.";
    bar.innerHTML = `
      <div class="ka-ref-summary-stat">
        <span class="ka-ref-kicker">REFERRAL AKUN AKTIF · SISA TERSEDIA</span>
        <strong>${totalRefs} <small>total sisa referral</small></strong>
      </div>
      <div class="ka-ref-quick-list">
        ${chips || `<span class="ka-ref-empty-hint">${emptyHint}</span>`}
      </div>
      <div class="ka-ref-bar-actions">
        <button type="button" class="ka-btn ka-ref-scan-btn" id="kaRefModalBtn">
          <span>Semua Kode (${activeWithRef.length})</span>
        </button>
        <button type="button" class="ka-btn ka-ref-scan-btn" id="kaProbeAllRefBtn" ${ui.refProbingAll ? "disabled" : ""}>
          <span>${ui.refProbingAll ? "Mendeteksi…" : "Deteksi otomatis"}</span>
        </button>
      </div>
    `;
  }

  function renderBody() {
    const mount = document.getElementById("kaListMount");
    if (!mount) return;

    const filtered = getSortedFilteredAccounts();

    if (ui.accounts.length === 0) {
      mount.innerHTML = `
        <div class="ka-empty">
          <h3>Belum ada akun Muse</h3>
          <p>Tambahkan akun pertama Anda untuk memulai sesi browser Muse terisolasi.</p>
          <button type="button" class="ka-btn ka-btn-primary" data-ka-empty-add="1">
            ${ICONS.plus}<span>Tambah akun pertama</span>
          </button>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      mount.innerHTML = `
        <div class="ka-empty">
          <h3>Tidak ada akun yang cocok</h3>
          <p>Ubah kata kunci pencarian atau pilih filter status lain.</p>
          <button type="button" class="ka-btn ka-btn-border" data-ka-clear-filter="1">Reset filter</button>
        </div>
      `;
      return;
    }

    const itemsHtml = filtered.map((acc) => renderAccountItem(acc)).join("");

    if (ui.view === "list") {
      mount.innerHTML = `
        <div class="ka-list" role="list" aria-label="Daftar akun Muse">
          <div class="ka-list-head" aria-hidden="true">
            <span>Akun</span>
            <span>Status</span>
            <span>Jendela</span>
            <span>Tindakan</span>
          </div>
          ${itemsHtml}
        </div>
      `;
    } else {
      mount.innerHTML = `
        <div class="ka-cards" role="list" aria-label="Kartu akun Muse">
          ${itemsHtml}
        </div>
      `;
    }
  }

  function renderUsageBadge(acc) {
    const st = normalizeStatus(acc.status);
    if (st !== "ready") return "";
    if (ui.usageProbingIds.has(acc.id)) {
      return `<button type="button" class="ka-usage-mini is-idle" disabled>Cek kuota…</button>`;
    }
    const u = acc?.usageInfo;
    if (!u || (u.status !== "verified" && u.status !== "partial")) {
      return `<button type="button" class="ka-usage-mini is-idle" data-ka-usage-id="${esc(acc.id)}" title="Klik untuk cek sisa kuota/token Muse">Cek kuota</button>`;
    }
    const pct = typeof u.percentRemaining === "number" ? u.percentRemaining : null;
    const toneCls = pct !== null ? (pct <= 15 ? "is-low" : pct <= 40 ? "is-warn" : "") : "";
    const label = pct !== null ? `${pct}% kuota` : (u.remainingText || "Kuota");
    return `<button type="button" class="ka-usage-mini ${toneCls}" data-ka-usage-id="${esc(acc.id)}" title="Sisa kuota Muse: ${esc(u.remainingText || label)} (klik untuk segarkan)">${esc(label)}</button>`;
  }

  function renderRedeem48hBadge(acc) {
    if (acc.redeemedAt) {
      return `<button type="button" class="ka-redeem-pill is-done" data-ka-toggle-redeem="${esc(acc.id)}" title="Bonus +1B token sudah ditandai diklaim (klik untuk ubah)">+1B Diklaim ✓</button>`;
    }
    const createdMs = Date.parse(acc.createdAt || "");
    if (!Number.isFinite(createdMs)) return "";
    const remMs = createdMs + 48 * 3600 * 1000 - Date.now();
    if (remMs <= 0) {
      return `<button type="button" class="ka-redeem-pill is-expired" data-ka-toggle-redeem="${esc(acc.id)}" title="Jendela 48 jam redeem sudah lewat (klik jika sebenarnya sudah diklaim)">48H lewat</button>`;
    }
    const hrs = Math.floor(remMs / 3600000);
    const mins = Math.floor((remMs % 3600000) / 60000);
    const warnCls = hrs < 12 ? "is-urgent" : "is-open";
    return `<button type="button" class="ka-redeem-pill ${warnCls}" data-ka-toggle-redeem="${esc(acc.id)}" title="Sisa waktu klaim kode referral +1B token di Settings Muse. Klik untuk tandai sudah diklaim.">48H: ${hrs}j ${mins}m</button>`;
  }

  function renderAccountItem(acc) {
    const isOpen = ui.openSet.has(acc.id);
    const isWorking = ui.workingSet.has(acc.id) || ui.vmProbingIds.has(acc.id) || ui.usageProbingIds.has(acc.id);
    const refCode = String(acc.referralCode || "").trim();
    const rawStKey = normalizeStatus(acc.status);
    const stKey =
      (rawStKey === "draft" || rawStKey === "registering") && (refCode || acc.redeemBonusClaimed)
        ? "ready"
        : rawStKey;
    const stMeta = STATUS_META[stKey];
    const chromeS = ui.chromeMap.get(acc.id) || null;
    const primary = chromeS && !acc.needsRelogin
      ? { action: "chrome-focus", label: "Fokuskan Chrome", cls: "is-open", icon: ICONS.arrowRight }
      : getPrimaryAction(acc, isOpen);
    const isBusy = ui.busyIds.has(acc.id);
    const chromePill = chromeS
      ? `<span class="ka-chrome-pill ${chromeS.orphan ? "is-warn" : ""}" title="${esc(chromeS.orphan ? "Profil Chrome masih terbuka dari sesi sebelumnya" : "Jendela Chrome terbuka. Status login belum diverifikasi.")}">${ICONS.chrome}<span>${chromeS.orphan ? "Chrome tertinggal" : "Terbuka di Chrome"}</span></span>`
      : "";
    const emailDisplay = acc.email ? acc.email : "Email belum diisi";
    const popExpanded =
      ui.activePopover && ui.activePopover.type === "account" && ui.activePopover.accountId === acc.id;

    const clusterProf = acc.vpsProfileId
      ? (ui.vpsProfiles || []).find((p) => p.id === acc.vpsProfileId)
      : null;
    const netCount = Array.isArray(acc.museConnections) ? acc.museConnections.length : 0;
    const catLabel = String(acc.category || "").trim();
    const isSelected = ui.selectedIds.has(acc.id);
    const totpBadge = acc.hasTotp
      ? `<button type="button" class="ka-totp-pill" data-ka-totp-id="${esc(acc.id)}" title="Klik untuk salin kode 2FA 6-digit aktif">2FA</button>`
      : "";
    const redeemBadge = renderRedeem48hBadge(acc);
    const refCount = Math.max(0, Number(acc.referralCount) || 0);
    const isProbingRef = ui.refProbingIds.has(acc.id);
    const canProbeRef = stKey === "ready" || Boolean(chromeS);
    const refRowHtml = isProbingRef
      ? `<div class="ka-ref-inline"><span class="ka-ref-probing">Mendeteksi referral…</span></div>`
      : refCode
        ? `<div class="ka-ref-inline">
             <button type="button" class="ka-ref-chip" data-ka-copy-ref="${esc(refCode)}" title="Klik untuk salin kode referral">
               <span class="ka-ref-code">${esc(refCode)}</span>
               <span class="ka-ref-sep">·</span>
               <span class="ka-ref-count">${refCount} ref</span>
               <span class="ka-ref-copy-lbl" data-ka-copy-lbl>Salin</span>
             </button>
             <button type="button" class="ka-ref-refresh-btn" data-ka-probe-ref="${esc(acc.id)}" title="Deteksi ulang referral otomatis" aria-label="Deteksi ulang referral">&#x21bb;</button>
           </div>`
        : canProbeRef
          ? `<div class="ka-ref-inline">
               <button type="button" class="ka-ref-add-btn" data-ka-probe-ref="${esc(acc.id)}" title="Deteksi kode & total referral secara otomatis dari sesi Muse">Deteksi referral otomatis</button>
             </div>`
          : "";

    return `
      <article class="ka-item ${isSelected ? "is-selected" : ""}" role="listitem" data-account-id="${esc(acc.id)}">
        <div class="ka-identity">
          <input type="checkbox" class="ka-select-chk" data-ka-select-id="${esc(acc.id)}" ${isSelected ? "checked" : ""} aria-label="Pilih akun ${esc(acc.label)}" />
          <button type="button" class="ka-av-btn" data-ka-edit-id="${esc(acc.id)}" aria-label="Edit akun ${esc(acc.label)}" title="Edit akun & avatar">
            ${renderAvatarHtml(acc)}
          </button>
          <div class="ka-name-wrap">
            <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; min-width:0;">
              <button type="button" class="ka-name-btn" data-ka-edit-id="${esc(acc.id)}" title="${esc(acc.label)}">
                <span class="ka-name-text">${esc(acc.label)}</span>
                ${acc.pinned ? `<span title="Disematkan di atas">${ICONS.pin}</span>` : ""}
                ${acc.autoApprove ? `<span class="ka-auto-tag" title="Mode Auto-Approve aktif">Auto</span>` : ""}
                ${catLabel ? `<span class="ka-auto-tag ka-cat-tag" title="Kategori / Batch">${esc(catLabel)}</span>` : ""}
                ${clusterProf ? `<span class="ka-auto-tag" style="background:rgba(37,99,235,0.12); color:#2563eb;" title="Klaster IP tetap: ${esc(clusterProf.name)}">${esc(clusterProf.name)}</span>` : ""}
                ${netCount > 0 ? `<span class="ka-auto-tag ka-net-tag" title="Terhubung di Jaringan Muse dengan ${netCount} akun/partner">Jaringan ${netCount}</span>` : ""}
              </button>
              ${totpBadge}
              ${redeemBadge}
              ${renderUsageBadge(acc)}
            </div>
            <span class="ka-email" title="${esc(emailDisplay)}">${esc(emailDisplay)}</span>
            ${refRowHtml}
          </div>
        </div>

        <div class="ka-status-cell">
          <span class="ka-stat ${stMeta.cls}" title="${esc(acc.statusReason || stMeta.label)}">
            ${stMeta.icon}<span>${esc(stMeta.label)}</span>
          </span>
        </div>

        <div class="ka-win ${isOpen ? "is-open" : ""}">
          ${
            chromePill
              ? chromePill
              : isWorking
              ? `<span class="ka-working-pill" title="Akun sedang memproses tugas"><span class="ka-working-dot" aria-hidden="true"></span><span>Sedang bekerja</span></span>`
              : isOpen
              ? `${ICONS.winOpen}<span>Terbuka (Electron)</span>`
              : acc.chromeProfileSaved
              ? `<span class="ka-chrome-saved" title="Profil Chrome khusus sudah tersimpan — sekali login, buka lagi tanpa login ulang"><span class="ka-dot-ready" aria-hidden="true"></span><span>Profil Chrome siap</span></span>`
              : `${ICONS.winClosed}<span>Profil Chrome baru</span>`
          }
        </div>

        <div class="ka-actions">
          <button type="button" class="ka-btn ka-act ${primary.cls}" data-ka-primary="${esc(primary.action)}" data-ka-id="${esc(acc.id)}" ${isBusy ? "disabled" : ""}>
            <span>${isBusy ? "Membuka…" : esc(primary.label)}</span>${isBusy ? "" : primary.icon}
          </button>
          <button type="button" class="ka-btn ka-btn-square ka-btn-chrome" data-ka-chrome-id="${esc(acc.id)}" aria-label="Pengaturan Chrome untuk ${esc(acc.label)}" title="Pengaturan &amp; Status Chrome (extension, profil &amp; reset)" ${isBusy ? "disabled" : ""}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
          </button>
          <button type="button" class="ka-btn ka-btn-square ka-btn-more" data-ka-more-id="${esc(acc.id)}" aria-haspopup="menu" aria-expanded="${popExpanded ? "true" : "false"}" aria-label="Tindakan lainnya untuk ${esc(acc.label)}" title="Tindakan lainnya">
            ${ICONS.more}
          </button>
        </div>
      </article>
    `;
  }

  /* ==================== PRIMARY ACTION EXECUTION ==================== */
  async function runPrimaryAction(accountId, action, triggerEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!acc || ui.busyIds.has(accountId)) return;

    const api = getApi();
    if (!api) return;

    const hasBoundCluster = Boolean(
      acc.vpsProfileId && (ui.vpsProfiles || []).some((p) => p.id === acc.vpsProfileId && p.vpsIp)
    );
    if (action !== "focus-window" && action !== "chrome-focus" && !ui.proxyOn && !hasBoundCluster) {
      showToast("Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu.");
      const banner = document.getElementById("kaVpsBanner");
      if (banner) {
        banner.hidden = false;
        banner.scrollIntoView({ behavior: "smooth", block: "nearest" });
        banner.querySelector("#kaGoVpsBtn")?.focus();
      }
      return;
    }

    if (action === "chrome-focus" || action === "chrome-open") {
      void runChromeOpen(accountId, triggerEl);
      return;
    }

    if (action === "open-signup") {
      if (typeof window.__arvaOpenSignupWizard === "function") {
        void window.__arvaOpenSignupWizard(acc);
        return;
      }
      ui.busyIds.add(accountId);
      renderBody();
      try {
        const res = await api.openMuseSignup(accountId);
        if (res?.message) showToast(res.message);
        await triggerRefresh();
      } catch (err) {
        showToast(String(err?.message || "Gagal membuka pendaftaran Muse."));
      } finally {
        ui.busyIds.delete(accountId);
        renderBody();
      }
      return;
    }

    // open-muse or focus-window
    ui.busyIds.add(accountId);
    renderBody();
    try {
      const res = await api.openMuseAccount(accountId);
      if (res?.message) showToast(res.message);
      await triggerRefresh();
    } catch (err) {
      showToast(String(err?.message || "Gagal membuka jendela Muse."));
    } finally {
      ui.busyIds.delete(accountId);
      renderBody();
      if (triggerEl && triggerEl.isConnected) {
        triggerEl.focus();
      }
    }
  }

  /* ==================== CHROME LAUNCHER ==================== */
  async function runChromeOpen(accountId, triggerEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    const api = getApi();
    if (!acc || !api) return;
    if (!api.chrome) {
      showToast("Fitur Chrome belum tersedia di versi ini.");
      return;
    }
    if (ui.busyIds.has(accountId)) return;
    ui.busyIds.add(accountId);
    renderBody();
    try {
      const res = await api.chrome.open(accountId);
      if (res?.code === "PROFILE_IN_USE") {
        openConfirmModal({
          title: "Paksa tutup Chrome akun ini?",
          desc: `Akun: ${acc.label}`,
          impact: "Profil Chrome akun ini masih dipakai proses Chrome lain. Proses itu akan dihentikan paksa (hanya yang memakai profil akun ini, Chrome pribadi Anda aman).",
          confirmLabel: "Paksa tutup",
          danger: true,
          triggerEl,
          onConfirm: async () => {
            const r = await api.chrome.forceKillOrphan(accountId);
            showToast(r?.message || "Proses Chrome dihentikan. Coba buka lagi.");
            await triggerRefresh();
          },
        });
      } else if (res?.message) {
        showToast(res.message);
      }
      await triggerRefresh();
    } catch (err) {
      showToast(String(err?.message || "Gagal membuka Chrome."));
    } finally {
      ui.busyIds.delete(accountId);
      renderBody();
    }
  }

  async function chromeCall(fn, okFallback) {
    try {
      const res = await fn();
      showToast(res?.message || okFallback || "Selesai.");
    } catch (err) {
      showToast(String(err?.message || "Gagal."));
    }
    await triggerRefresh();
  }

  function openChromeDrawer(accountId, triggerEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    const dlg = getDrawerEl();
    if (!acc || !dlg) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "chrome", accountId };
    dlg.className = "is-drawer";
    renderChromeDrawerContent();
    if (!dlg.open) dlg.showModal();
    const api = getApi();
    if (api?.chrome?.getConfig) {
      void api.chrome.getConfig().then((cfg) => {
        ui.chromeCfg = cfg;
        renderChromeDrawerContent();
      });
    }
  }

  function renderChromeDrawerContent() {
    const dlg = getDrawerEl();
    if (!dlg || !ui.drawer || ui.drawer.mode !== "chrome") return;
    const accountId = ui.drawer.accountId;
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!acc) {
      forceCloseDrawer();
      return;
    }
    const s = ui.chromeMap.get(accountId) || null;
    const cfg = ui.chromeCfg || {};
    const connection = !s
      ? "—"
      : { verified: "Terverifikasi saat dibuka", unchecked: "Belum diperiksa", disconnected: "Terputus" }[s.connection] || "Belum diperiksa";
    const managed = Boolean(s && !s.orphan);

    dlg.innerHTML = `
      <div class="ka-dtop">
        <h2 id="kaDrawerTitle">Panel Chrome</h2>
        <button type="button" class="ka-btn ka-btn-square" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:14px;">
          ${renderAvatarHtml(acc)}
          <div style="min-width:0;">
            <strong style="display:block; font-size:15.5px;">${esc(acc.label)}</strong>
            <span class="ka-email">${esc(acc.email || "Email belum diisi")}</span>
          </div>
        </div>
        <div class="ka-vmrow"><span>Jendela Chrome</span><strong>${s ? (s.orphan ? "Tertinggal dari sesi sebelumnya" : "Terbuka") : "Tidak terbuka"}</strong></div>
        <div class="ka-vmrow"><span>Status login</span><strong>Belum diverifikasi</strong></div>
        ${managed ? `<div class="ka-vmrow"><span>Jumlah tab</span><strong>${esc(String(s.tabCount))}</strong></div>
        <div class="ka-vmrow"><span>Versi / PID</span><strong>${esc(s.chromeVersion || "—")} · ${esc(String(s.pid || "—"))}</strong></div>
        <div class="ka-vmrow"><span>Dimulai</span><strong>${esc(formatDateTime(s.startedAt) || "—")}</strong></div>
        <div class="ka-vmrow"><span>Koneksi VPS</span><strong>${esc(connection)}</strong></div>
        <div class="ka-vmrow"><span>IP keluar saat dibuka</span><strong>${esc(s.egressIp || "—")}</strong></div>
        <div class="ka-vmrow" style="border-bottom:0;"><span>Port tunnel</span><strong>${esc(String(s.proxyPort || "—"))}</strong></div>` : ""}
        <div class="ka-vm-box">
          <h3>Aksi</h3>
          <div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${managed ? `
              <button type="button" class="ka-btn ka-btn-border" id="kaChFocus">Fokuskan Chrome</button>
              <button type="button" class="ka-btn ka-btn-border" id="kaChNewTab">Tab baru muse.ai</button>
              <button type="button" class="ka-btn ka-btn-border" id="kaChExt">Pasang / buka extension Muse</button>
              <button type="button" class="ka-btn ka-btn-border" id="kaChClose">Tutup Chrome</button>` : `
              <button type="button" class="ka-btn ka-btn-primary" id="kaChOpen">${s ? "Tangani Chrome tertinggal" : "Buka di Chrome"}</button>`}
          </div>
          <p style="font-size:12px; color:var(--ka-muted, #64748b); margin:10px 0 0;">Profil Chrome ini khusus untuk akun ini, terpisah dari Chrome pribadi Anda. Login resmi dan pasang extension Muse cukup sekali di profil ini.</p>
        </div>
        <div class="ka-vm-box">
          <h3>Lokasi Chrome</h3>
          <div class="ka-vmrow" style="border-bottom:0; gap:8px;">
            <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:250px;" title="${esc(cfg.detectedChromePath || "")}">${esc(cfg.detectedChromePath || "Tidak ditemukan")}</span>
            <button type="button" class="ka-btn ka-btn-border" id="kaChPick" style="min-height:28px; font-size:11.5px;">Pilih chrome.exe</button>
          </div>
        </div>
        <div class="ka-vm-box">
          <h3>Reset profil Chrome</h3>
          <p style="font-size:12px; margin:0 0 8px;">Menghapus profil Chrome akun ini (login, extension &amp; riwayat). Anda perlu login ulang.</p>
          <button type="button" class="ka-btn ka-btn-border ka-danger" id="kaChReset" ${s ? "disabled" : ""}>Reset profil Chrome</button>
        </div>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaChDone">Tutup panel</button>
      </div>
    `;

    const api = getApi();
    const ch = api?.chrome;
    const on = (sel, fn) => dlg.querySelector(sel)?.addEventListener("click", fn);
    on("#kaCloseBtn", () => forceCloseDrawer());
    on("#kaChDone", () => forceCloseDrawer());
    if (!ch) return;
    on("#kaChOpen", () => void runChromeOpen(accountId));
    on("#kaChFocus", () => void chromeCall(() => ch.focus(accountId)));
    on("#kaChNewTab", () => void chromeCall(() => ch.newTab(accountId)));
    on("#kaChExt", () => void chromeCall(() => ch.openExtensionStore(accountId)));
    on("#kaChClose", () => void chromeCall(() => ch.close(accountId), "Chrome ditutup."));
    on("#kaChPick", async () => {
      const r = await ch.pickChromePath();
      if (r?.ok) {
        ui.chromeCfg = r.config;
        renderChromeDrawerContent();
      }
    });
    on("#kaChReset", () => {
      openConfirmModal({
        title: "Reset profil Chrome akun ini?",
        desc: `Akun: ${acc.label}`,
        impact: "Folder profil Chrome akun ini dihapus, termasuk login, extension, dan riwayat. Anda perlu login ulang.",
        confirmLabel: "Reset profil",
        danger: true,
        triggerEl: null,
        onConfirm: async () => {
          const res = await ch.resetProfile(accountId);
          showToast(res?.message || "Profil Chrome direset.");
          await triggerRefresh();
        },
      });
    });
  }

  /* ==================== MUSE NETWORK DRAWER (SAFE INVITE OPENER) ==================== */
  function getEffectiveVpsInfo(acc) {
    if (!acc) return { key: "", label: "VPS Utama" };
    if (acc.vpsProfileId) {
      const p = (ui.vpsProfiles || []).find((x) => x.id === acc.vpsProfileId);
      return {
        key: p?.vpsIp ? `ip:${p.vpsIp}` : `prof:${acc.vpsProfileId}`,
        label: p ? `${p.name} (${p.vpsIp || "tanpa IP"})` : "Profil VPS terikat",
      };
    }
    const activeP = (ui.vpsProfiles || []).find((x) => x.id === ui.activeVpsProfileId);
    const ip = activeP?.vpsIp || "";
    return {
      key: ip ? `ip:${ip}` : "global-default",
      label: activeP ? `${activeP.name} (${ip || "default"})` : "VPS Utama",
    };
  }

  function openMuseNetworkDrawer(defaultTargetId, triggerEl) {
    const dlg = getDrawerEl();
    if (!dlg) return;
    if (!ui.accounts.length) {
      showToast("Tambahkan minimal 1 akun Muse terlebih dahulu.");
      return;
    }
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    const chromeOpenAcc = ui.accounts.find((a) => ui.chromeMap.has(a.id)) || null;
    const defaultSourceId =
      chromeOpenAcc && chromeOpenAcc.id !== defaultTargetId
        ? chromeOpenAcc.id
        : ui.accounts.length >= 2 && ui.accounts[0].id !== defaultTargetId
          ? ui.accounts[0].id
          : "";
    const firstTarget =
      defaultTargetId && ui.accounts.some((a) => a.id === defaultTargetId)
        ? defaultTargetId
        : (ui.accounts.find((a) => a.id !== defaultSourceId) || ui.accounts[0]).id;
    ui.drawer = { mode: "muse-network", accountId: firstTarget };
    dlg.className = "is-drawer";

    const accOptions = (selectedId) =>
      ui.accounts
        .map((a) => {
          const v = getEffectiveVpsInfo(a);
          const chTag = ui.chromeMap.has(a.id) ? " · Chrome aktif" : "";
          return `<option value="${esc(a.id)}" ${a.id === selectedId ? "selected" : ""}>${esc(a.label)}${chTag} · ${esc(v.label)}</option>`;
        })
        .join("");

    dlg.innerHTML = `
      <div class="ka-dtop ka-dtop-hero">
        <div>
          <span class="ka-dtop-kicker">JARINGAN MUSE · AUTO CONNECT</span>
          <h2 id="kaDrawerTitle">Hubungkan Jaringan Muse</h2>
        </div>
        <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <form id="kaNetForm" class="ka-dmain">
        <p class="ka-net-lead">
          Pilih <strong>Akun Asal</strong> (yang aktif di Chrome) dan <strong>Akun Tujuan</strong>. Nexmus akan mengambil tautan undangan Jaringan Muse secara otomatis dan membukanya aman lewat tunnel VPS.
        </p>

        <div class="ka-net-card">
          <div class="ka-field">
            <label for="kaNetSource">Akun asal (pengirim undangan)</label>
            <select id="kaNetSource" class="ka-input">
              ${accOptions(defaultSourceId)}
              <option value="" ${!defaultSourceId ? "selected" : ""}>Partner / Perangkat Lain (Tempel manual)</option>
            </select>
          </div>

          <div class="ka-field">
            <label for="kaNetTarget">Akun tujuan (penerima di Chrome)</label>
            <select id="kaNetTarget" class="ka-input" required>
              ${accOptions(firstTarget)}
            </select>
          </div>

          <div id="kaNetAutoBox" class="ka-net-auto-box" hidden></div>

          <div id="kaNetManualWrap" hidden>
            <div class="ka-field">
              <label for="kaNetUrl">Tautan undangan Jaringan Muse (HTTPS)</label>
              <div class="ka-net-url-row">
                <input id="kaNetUrl" class="ka-input" type="url" placeholder="https://muse.ai/..." autocomplete="off" spellcheck="false" />
                <button type="button" class="ka-btn ka-btn-border ka-net-paste" id="kaNetPasteBtn">Tempel</button>
              </div>
            </div>
            <div class="ka-field" style="margin-bottom:0;">
              <label for="kaNetExternalLabel">Nama partner / catatan (opsional)</label>
              <input id="kaNetExternalLabel" class="ka-input" type="text" maxlength="60" placeholder="Contoh: HP Android / Akun Partner Budi" />
            </div>
          </div>
        </div>

        <div id="kaNetGuardBox" class="ka-net-guard is-safe" role="status"></div>

        <label id="kaNetOverrideRow" class="ka-toggle-row" hidden>
          <div>
            <strong>Tetap lanjutkan walau server VPS sama</strong>
            <small>Tidak disarankan untuk keamanan klaster akun. Sebaiknya ganti server VPS salah satu akun dulu.</small>
          </div>
          <input type="checkbox" id="kaNetOverrideChk" class="ka-switch-chk" />
        </label>

        <div class="ka-vm-box" id="kaNetConnBox">
          <h3>Koneksi tercatat pada akun tujuan</h3>
          <div id="kaNetConnList" class="ka-net-conn-list"></div>
        </div>
      </form>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaNetCancelBtn">Batal</button>
        <button type="submit" form="kaNetForm" class="ka-btn ka-btn-primary" id="kaNetSubmitBtn">Hubungkan di Chrome &rarr;</button>
      </div>
    `;

    const srcSel = dlg.querySelector("#kaNetSource");
    const dstSel = dlg.querySelector("#kaNetTarget");
    const autoBox = dlg.querySelector("#kaNetAutoBox");
    const manualWrap = dlg.querySelector("#kaNetManualWrap");
    const urlInput = dlg.querySelector("#kaNetUrl");
    const guardBox = dlg.querySelector("#kaNetGuardBox");
    const overrideRow = dlg.querySelector("#kaNetOverrideRow");
    const overrideChk = dlg.querySelector("#kaNetOverrideChk");
    const submitBtn = dlg.querySelector("#kaNetSubmitBtn");
    const connList = dlg.querySelector("#kaNetConnList");
    let fetchingInvite = false;

    function updateGuardAndConns() {
      const srcId = srcSel?.value || "";
      const dstId = dstSel?.value || "";
      const srcAcc = ui.accounts.find((a) => a.id === srcId) || null;
      const dstAcc = ui.accounts.find((a) => a.id === dstId) || null;
      const isExternal = !srcAcc;

      const existingConn =
        srcAcc && dstAcc
          ? (Array.isArray(dstAcc.museConnections) ? dstAcc.museConnections : []).find((c) => c.peerAccountId === srcAcc.id) ||
            (Array.isArray(srcAcc.museConnections) ? srcAcc.museConnections : []).find((c) => c.peerAccountId === dstAcc.id)
          : null;
      const alreadyConnected = Boolean(existingConn);

      if (manualWrap) manualWrap.hidden = !isExternal;
      if (urlInput) urlInput.required = isExternal;
      if (autoBox) autoBox.hidden = isExternal || alreadyConnected;

      if (srcAcc && !alreadyConnected && autoBox) {
        const srcChromeOpen = ui.chromeMap.has(srcAcc.id);
        const cachedUrl = String(srcAcc.museNetworkInviteUrl || "").trim();
        if (fetchingInvite) {
          autoBox.innerHTML = `<div class="ka-net-auto-row"><strong>Mengambil tautan dari Chrome "${esc(srcAcc.label)}"…</strong><span>Mohon tunggu sebentar.</span></div>`;
        } else if (cachedUrl) {
          autoBox.innerHTML = `
            <div class="ka-net-auto-row">
              <strong>Tautan otomatis siap</strong>
              <code class="ka-net-auto-url" title="${esc(cachedUrl)}">${esc(cachedUrl)}</code>
            </div>
            <div class="ka-net-auto-acts">
              <button type="button" class="ka-btn ka-btn-border" data-ka-net-copy="${esc(cachedUrl)}" style="min-height:28px; padding:0 10px; font-size:11.5px;">Salin</button>
              ${srcChromeOpen ? `<button type="button" class="ka-btn ka-btn-border" id="kaNetFetchNowBtn" style="min-height:28px; padding:0 10px; font-size:11.5px;">Ambil ulang</button>` : ""}
            </div>`;
        } else if (srcChromeOpen) {
          autoBox.innerHTML = `
            <div class="ka-net-auto-row">
              <strong>Ambil otomatis dari Chrome "${esc(srcAcc.label)}"</strong>
              <span>Tautan akan diambil otomatis saat klik Hubungkan, atau ambil sekarang untuk pratinjau.</span>
            </div>
            <button type="button" class="ka-btn ka-btn-border" id="kaNetFetchNowBtn" style="min-height:30px; padding:0 11px; font-size:12px;">Ambil tautan sekarang</button>`;
        } else {
          autoBox.innerHTML = `
            <div class="ka-net-auto-row">
              <strong>Chrome "${esc(srcAcc.label)}" belum terbuka</strong>
              <span>Buka Chrome akun asal terlebih dahulu agar tautan Jaringan Muse dapat diambil otomatis.</span>
            </div>
            <button type="button" class="ka-btn ka-btn-border" id="kaNetOpenSrcBtn" style="min-height:30px; padding:0 11px; font-size:12px;">Buka Chrome ${esc(srcAcc.label)}</button>`;
        }
      }

      let blocked = false;
      if (srcAcc && dstAcc && srcAcc.id === dstAcc.id) {
        guardBox.className = "ka-net-guard is-danger";
        guardBox.innerHTML = `<strong>Akun asal dan tujuan sama.</strong><span>Pilih akun tujuan yang berbeda untuk dihubungkan.</span>`;
        overrideRow.hidden = true;
        blocked = true;
      } else if (alreadyConnected && srcAcc && dstAcc) {
        const since = existingConn?.createdAt ? ` sejak ${esc(formatDateTime(existingConn.createdAt))}` : "";
        const delTargetId = (Array.isArray(dstAcc.museConnections) ? dstAcc.museConnections : []).some((c) => c.id === existingConn.id)
          ? dstAcc.id
          : srcAcc.id;
        guardBox.className = "ka-net-guard is-safe";
        guardBox.innerHTML = `
          <strong>Sudah saling terhubung ✓</strong>
          <span>"${esc(srcAcc.label)}" &harr; "${esc(dstAcc.label)}" sudah terhubung di Jaringan Muse${since}. Tidak perlu menghubungkan ulang kecuali koneksi di Muse sudah terputus.</span>
          <div style="margin-top:6px;">
            <button type="button" class="ka-btn ka-btn-border ka-danger" data-ka-disconnect-pair="${esc(existingConn.id)}" data-ka-disconnect-acc="${esc(delTargetId)}" style="min-height:28px; padding:0 10px; font-size:11.5px;">Tandai terputus</button>
          </div>`;
        overrideRow.hidden = true;
        overrideChk.checked = false;
        blocked = true;
      } else if (srcAcc && dstAcc) {
        const srcV = getEffectiveVpsInfo(srcAcc);
        const dstV = getEffectiveVpsInfo(dstAcc);
        const srcSnap = ui.chromeMap.get(srcAcc.id);
        const dstSnap = ui.chromeMap.get(dstAcc.id);
        const sameLiveIp = Boolean(srcSnap?.egressIp && dstSnap?.egressIp && srcSnap.egressIp !== "—" && srcSnap.egressIp === dstSnap.egressIp);
        if (sameLiveIp || srcV.key === dstV.key) {
          guardBox.className = "ka-net-guard is-warn";
          guardBox.innerHTML = `<strong>Peringatan: Server VPS sama (${esc(dstV.label)})</strong><span>Menghubungkan 2 akun dari IP VPS yang sama berisiko terdeteksi sebagai klaster. Disarankan ganti server VPS salah satu akun dulu.</span>`;
          overrideRow.hidden = false;
          blocked = !overrideChk.checked;
        } else {
          guardBox.className = "ka-net-guard is-safe";
          guardBox.innerHTML = `<strong>Aman: Server VPS berbeda</strong><span>${esc(srcAcc.label)} (${esc(srcV.label)}) &harr; ${esc(dstAcc.label)} (${esc(dstV.label)}). Beri jeda alami sebelum menyetujui undangan.</span>`;
          overrideRow.hidden = true;
          overrideChk.checked = false;
        }
      } else if (dstAcc) {
        const dstV = getEffectiveVpsInfo(dstAcc);
        guardBox.className = "ka-net-guard is-safe";
        guardBox.innerHTML = `<strong>Aman: Koneksi dari partner / perangkat lain</strong><span>Tautan akan dibuka di profil Chrome "${esc(dstAcc.label)}" lewat ${esc(dstV.label)} tanpa membocorkan IP PC.</span>`;
        overrideRow.hidden = true;
        overrideChk.checked = false;
      }
      if (submitBtn) {
        submitBtn.disabled = blocked || fetchingInvite;
        submitBtn.textContent = alreadyConnected ? "Sudah terhubung ✓" : "Hubungkan di Chrome →";
      }

      const conns = Array.isArray(dstAcc?.museConnections) ? dstAcc.museConnections : [];
      if (connList) {
        connList.innerHTML = conns.length
          ? conns
              .map(
                (c) => `
              <div class="ka-net-conn-item">
                <div>
                  <strong>${esc(c.peerLabel || "Partner")}</strong>
                  <small>${c.kind === "internal" ? "Akun lokal" : "Partner / perangkat lain"} · ${esc(formatDateTime(c.createdAt) || "")}</small>
                </div>
                <button type="button" class="ka-btn ka-btn-border ka-danger" data-ka-del-conn="${esc(c.id)}" style="min-height:26px; padding:0 8px; font-size:11px;">Hapus</button>
              </div>`
              )
              .join("")
          : `<span class="ka-email">Belum ada catatan koneksi Jaringan Muse pada akun ini.</span>`;
      }
    }

    autoBox?.addEventListener("click", async (e) => {
      const copyBtn = e.target.closest("[data-ka-net-copy]");
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.kaNetCopy || "");
          showToast("Tautan Jaringan Muse disalin.");
        } catch {
          showToast("Gagal menyalin tautan.");
        }
        return;
      }
      if (e.target.closest("#kaNetOpenSrcBtn")) {
        const srcId = srcSel?.value || "";
        if (!srcId) return;
        await runChromeOpen(srcId);
        updateGuardAndConns();
        return;
      }
      if (e.target.closest("#kaNetFetchNowBtn")) {
        const srcId = srcSel?.value || "";
        const api = getApi();
        if (!srcId || !api?.chrome?.fetchNetworkInvite || fetchingInvite) return;
        fetchingInvite = true;
        updateGuardAndConns();
        try {
          const res = await api.chrome.fetchNetworkInvite(srcId);
          showToast(res?.message || (res?.ok ? "Tautan diambil." : "Gagal mengambil tautan."));
          await triggerRefresh();
        } catch (err) {
          showToast(String(err?.message || "Gagal mengambil tautan otomatis."));
        } finally {
          fetchingInvite = false;
          updateGuardAndConns();
        }
      }
    });

    guardBox?.addEventListener("click", async (e) => {
      const discBtn = e.target.closest("[data-ka-disconnect-pair]");
      if (!discBtn) return;
      const api = getApi();
      const accId = discBtn.dataset.kaDisconnectAcc || "";
      const connId = discBtn.dataset.kaDisconnectPair || "";
      if (!api?.chrome?.removeMuseConnection || !accId || !connId) return;
      const res = await api.chrome.removeMuseConnection(accId, connId);
      showToast(res?.message || "Koneksi ditandai terputus.");
      await triggerRefresh();
      updateGuardAndConns();
    });

    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaNetCancelBtn")?.addEventListener("click", () => forceCloseDrawer());
    srcSel?.addEventListener("change", updateGuardAndConns);
    dstSel?.addEventListener("change", updateGuardAndConns);
    overrideChk?.addEventListener("change", updateGuardAndConns);

    dlg.querySelector("#kaNetPasteBtn")?.addEventListener("click", async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (urlInput && txt) {
          urlInput.value = txt.trim();
          urlInput.focus();
        }
      } catch {
        showToast("Gagal membaca clipboard. Tempel manual dengan Ctrl+V.");
      }
    });

    connList?.addEventListener("click", async (e) => {
      const delBtn = e.target.closest("[data-ka-del-conn]");
      if (!delBtn) return;
      const dstId = dstSel?.value || "";
      const api = getApi();
      if (!api?.chrome?.removeMuseConnection || !dstId) return;
      const res = await api.chrome.removeMuseConnection(dstId, delBtn.dataset.kaDelConn);
      showToast(res?.message || "Catatan koneksi dihapus.");
      await triggerRefresh();
      updateGuardAndConns();
    });

    dlg.querySelector("#kaNetForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const api = getApi();
      if (!api?.chrome?.openInvite) {
        showToast("Fitur Jaringan Muse belum tersedia.");
        return;
      }
      const sourceAccountId = srcSel?.value || "";
      const targetAccountId = dstSel?.value || "";
      const inviteUrl = sourceAccountId ? "" : (urlInput?.value.trim() || "");
      const externalLabel = dlg.querySelector("#kaNetExternalLabel")?.value.trim() || "";
      const ignoreSameIpWarning = Boolean(overrideChk?.checked);

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = sourceAccountId ? "Mengambil tautan & membuka Chrome…" : "Membuka Chrome…";
      }
      try {
        const res = await api.chrome.openInvite({
          inviteUrl,
          targetAccountId,
          sourceAccountId,
          externalLabel,
          ignoreSameIpWarning,
        });
        if (!res?.ok) {
          showToast(res?.message || "Gagal menghubungkan di Chrome.");
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "Hubungkan di Chrome →";
          }
          return;
        }
        showToast(res.message || "Tautan dibuka di Chrome.");
        forceCloseDrawer();
        await triggerRefresh();
      } catch (err) {
        showToast(String(err?.message || "Gagal membuka tautan."));
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Hubungkan di Chrome →";
        }
      }
    });

    updateGuardAndConns();
    if (!dlg.open) dlg.showModal();
    if (!defaultSourceId) urlInput?.focus();
  }

  /* ==================== POPOVER MENU (#kaPop) ==================== */
  function getPopEl() {
    return document.getElementById("kaPop");
  }

  function closePopover(restoreFocus = false) {
    const pop = getPopEl();
    const prevAnchor = ui.activePopover?.anchorEl || null;
    if (prevAnchor) {
      prevAnchor.setAttribute("aria-expanded", "false");
    }
    ui.activePopover = null;
    if (pop) {
      pop.hidden = true;
      pop.innerHTML = "";
    }
    if (restoreFocus && prevAnchor && prevAnchor.isConnected) {
      prevAnchor.focus();
    }
  }

  function positionPopover(pop, anchorEl) {
    pop.hidden = false;
    pop.style.left = "0px";
    pop.style.top = "0px";

    const rect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = rect.right - popRect.width;
    if (left < pad) left = pad;
    if (left + popRect.width > vw - pad) left = Math.max(pad, vw - popRect.width - pad);

    let top = rect.bottom + 6;
    if (top + popRect.height > vh - pad) {
      // Open upward if not enough room below (last row safety)
      const upTop = rect.top - popRect.height - 6;
      top = upTop >= pad ? upTop : Math.max(pad, vh - popRect.height - pad);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function openAccountPopover(accountId, anchorEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    const pop = getPopEl();
    if (!acc || !pop) return;

    closePopover(false);
    const st = normalizeStatus(acc.status);
    const altSignup = st === "ready" || st === "blocked";
    const createdMs = Date.parse(acc.createdAt || "");
    const redeemExpired = Number.isFinite(createdMs) && Date.now() - createdMs > 48 * 3600 * 1000;
    const redeemNote = acc.redeemBonusClaimed ? " (Sudah +1B)" : redeemExpired ? " (48H lewat)" : "";
    const secStyle = 'style="padding:6px 10px 2px; font-size:10px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--ka-sub); opacity:.85;"';

    pop.innerHTML = `
      <div ${secStyle}>Akun &amp; Kuota</div>
      <button type="button" class="ka-btn" data-pop-act="edit">${ICONS.edit}<span>Edit akun</span></button>
      <button type="button" class="ka-btn" data-pop-act="pin">${ICONS.pinOutline}<span>${acc.pinned ? "Lepas sematan" : "Sematkan di atas"}</span></button>
      <button type="button" class="ka-btn" data-pop-act="vm">${ICONS.cpu}<span>Detail &amp; Kuota Token</span></button>
      <hr />
      <div ${secStyle}>Otomasi &amp; Koneksi</div>
      <button type="button" class="ka-btn" data-pop-act="muse-network"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg><span>Hubungkan Jaringan Muse</span></button>
      <button type="button" class="ka-btn" data-pop-act="restore-login"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg><span>Pulihkan Login Otomatis</span></button>
      <button type="button" class="ka-btn" data-pop-act="redeem-bonus" ${acc.redeemBonusClaimed || redeemExpired ? 'style="opacity:.65;"' : ""}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/></svg><span>Redeem +1B Token${redeemNote}</span></button>
      <button type="button" class="ka-btn" data-pop-act="imap-otp"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg><span>Inbox OTP Email</span></button>
      <button type="button" class="ka-btn" data-pop-act="change-email">${ICONS.edit}<span>${acc.pendingEmail && acc.pendingEmail !== String(acc.email || "").toLowerCase() ? "Lanjutkan ganti email" : "Ganti Email"}</span></button>
      <hr />
      <div ${secStyle}>Lanjutan</div>
      <button type="button" class="ka-btn" data-pop-act="chrome-panel">${ICONS.chrome}<span>Panel Chrome</span></button>
      ${ui.chromeMap.has(acc.id) ? `<button type="button" class="ka-btn" data-pop-act="chrome-close">${ICONS.closeWin}<span>Tutup Chrome</span></button>` : ""}
      <button type="button" class="ka-btn" data-pop-act="toggle-auto">${ICONS.bolt}<span>${acc.autoApprove ? "Matikan Auto-Approve NexPool" : "Auto-Approve Tugas NexPool"}</span></button>
      <button type="button" class="ka-btn" data-pop-act="${altSignup ? "open-signup" : "open-muse"}">
        ${altSignup ? ICONS.signup : ICONS.launch}
        <span>${altSignup ? "Pendaftaran (Browser Bawaan)" : "Buka di Browser Bawaan"}</span>
      </button>
      <button type="button" class="ka-btn" data-pop-act="adb-emulator"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/></svg><span>Buka di Emulator Android</span></button>
      <hr />
      <button type="button" class="ka-btn ka-danger" data-pop-act="reset-session">${ICONS.reset}<span>Reset Sesi Login</span></button>
      <button type="button" class="ka-btn ka-danger" data-pop-act="delete">${ICONS.trash}<span>Hapus akun</span></button>
    `;

    ui.activePopover = { type: "account", accountId, anchorEl };
    anchorEl.setAttribute("aria-expanded", "true");
    positionPopover(pop, anchorEl);
    pop.querySelector("button")?.focus();
  }

  function openGlobalPopover(anchorEl) {
    const pop = getPopEl();
    if (!pop) return;

    closePopover(false);
    const openCount = ui.openSet.size;

    pop.innerHTML = `
      <button type="button" class="ka-btn" data-pop-act="global-close-all">
        ${ICONS.closeWin}<span>Tutup semua Muse${openCount > 0 ? ` (${openCount})` : ""}</span>
      </button>
      ${ui.chromeMap.size > 0 ? `<button type="button" class="ka-btn" data-pop-act="global-arrange-chrome">${ICONS.grid}<span>Rapikan jendela Chrome (${ui.chromeMap.size})</span></button>` : ""}
      ${ui.chromeMap.size > 0 ? `<button type="button" class="ka-btn" data-pop-act="global-close-chrome">${ICONS.chrome}<span>Tutup semua Chrome (${ui.chromeMap.size})</span></button>` : ""}
      <button type="button" class="ka-btn" data-pop-act="global-backups">
        ${ICONS.reset}<span>Cadangan otomatis (Backup)</span>
      </button>
      <button type="button" class="ka-btn" data-pop-act="global-transfer">
        ${ICONS.launch}<span>Pindah perangkat (Ekspor / Impor)</span>
      </button>
      <button type="button" class="ka-btn" data-pop-act="global-prune">
        ${ICONS.sweep}<span>Bersihkan cache</span>
      </button>
    `;

    ui.activePopover = { type: "global", anchorEl };
    anchorEl.setAttribute("aria-expanded", "true");
    positionPopover(pop, anchorEl);
    pop.querySelector("button")?.focus();
  }

  async function handlePopoverAction(action) {
    const ctx = ui.activePopover;
    if (!ctx) return;
    const anchorEl = ctx.anchorEl;
    const accountId = ctx.accountId;
    closePopover(false);

    const api = getApi();
    if (!api) return;

    if (ctx.type === "global") {
      if (action === "global-close-all") {
        if (ui.openSet.size === 0) {
          showToast("Tidak ada jendela Muse yang sedang terbuka.");
          anchorEl?.focus();
          return;
        }
        openConfirmModal({
          title: "Tutup semua jendela Muse?",
          desc: `Tindakan ini akan menutup ${ui.openSet.size} jendela Muse yang sedang terbuka di perangkat ini.`,
          impact: "Sesi login tiap akun tetap tersimpan. Anda dapat membuka kembali jendela Muse kapan saja.",
          confirmLabel: "Tutup semua",
          danger: false,
          triggerEl: anchorEl,
          onConfirm: async () => {
            const res = await api.closeAllMuseWindows();
            showToast(res?.message || "Semua jendela Muse ditutup.");
            await triggerRefresh();
          },
        });
      } else if (action === "global-arrange-chrome") {
        if (api.chrome?.arrangeAll) {
          const res = await api.chrome.arrangeAll();
          showToast(res?.message || "Jendela Chrome dirapikan.");
        }
      } else if (action === "global-backups") {
        void openBackupsDrawer(anchorEl);
      } else if (action === "global-transfer") {
        openTransferDrawer(anchorEl);
      } else if (action === "global-close-chrome") {
        if (api.chrome) {
          const res = await api.chrome.closeAll();
          showToast(res?.message || "Semua Chrome ditutup.");
          await triggerRefresh();
        }
      } else if (action === "global-prune") {
        openConfirmModal({
          title: "Bersihkan cache aplikasi?",
          desc: "Menghapus file sementara dan cache browser untuk menjaga aplikasi tetap ringan.",
          impact: "Data akun, sesi login Muse, dan lisensi tidak akan dihapus.",
          confirmLabel: "Bersihkan cache",
          danger: false,
          triggerEl: anchorEl,
          onConfirm: async () => {
            const res = await api.pruneJunk();
            showToast(res?.message || "Cache berhasil dibersihkan.");
          },
        });
      }
      return;
    }

    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!acc) return;

    if (action === "edit") {
      openEditDrawer(accountId, anchorEl);
    } else if (action === "pin") {
      try {
        const res = await api.updateAccount(accountId, { pinned: !acc.pinned });
        if (res?.ok === false) {
          showToast(res.message || "Gagal memperbarui sematan akun.");
          return;
        }
        showToast(!acc.pinned ? `"${acc.label}" disematkan di atas.` : `Sematan "${acc.label}" dilepas.`);
        await triggerRefresh();
      } catch (err) {
        showToast(String(err?.message || "Gagal memperbarui sematan akun."));
      }
    } else if (action === "toggle-auto") {
      try {
        const nextAuto = !acc.autoApprove;
        const res = await api.updateAccount(accountId, { autoApprove: nextAuto });
        if (res?.ok === false) {
          showToast(res.message || "Gagal memperbarui Auto-Approve.");
          return;
        }
        showToast(nextAuto ? `Auto-Approve aktif untuk "${acc.label}".` : `Auto-Approve dimatikan untuk "${acc.label}".`);
        await triggerRefresh();
      } catch (err) {
        showToast(String(err?.message || "Gagal memperbarui Auto-Approve."));
      }
    } else if (action === "vm") {
      openVmDrawer(accountId, anchorEl);
    } else if (action === "muse-network") {
      openMuseNetworkDrawer(accountId, anchorEl);
    } else if (action === "imap-otp") {
      void openImapOtpDrawer(acc.email || "", anchorEl);
    } else if (action === "change-email") {
      openEmailDrawer(accountId, anchorEl);
    } else if (action === "restore-login") {
      void runRestoreLogin([acc]);
    } else if (action === "redeem-bonus") {
      openRedeemDrawer({ targetAccountIds: [accountId], triggerEl: anchorEl });
    } else if (action === "adb-emulator") {
      void runSingleEmulatorSignup(accountId);
    } else if (action === "chrome-open" || action === "chrome-focus") {
      void runChromeOpen(accountId, anchorEl);
    } else if (action === "chrome-panel") {
      openChromeDrawer(accountId, anchorEl);
    } else if (action === "chrome-close") {
      if (api.chrome) void chromeCall(() => api.chrome.close(accountId), "Chrome ditutup.");
    } else if (action === "open-signup") {
      void runPrimaryAction(accountId, "open-signup", anchorEl);
    } else if (action === "open-muse") {
      void runPrimaryAction(accountId, "open-muse", anchorEl);
    } else if (action === "reset-session") {
      openConfirmModal({
        title: "Atur ulang sesi akun?",
        desc: `Akun: ${acc.label} (${acc.email || "Email belum diisi"})`,
        impact:
          "Cookie dan sesi login Muse pada akun ini akan dihapus. Anda perlu masuk ulang melalui jendela Muse atau pendaftaran untuk menggunakan akun ini di NexPool.",
        confirmLabel: "Atur ulang sesi",
        danger: true,
        triggerEl: anchorEl,
        onConfirm: async () => {
          const res = await api.resetMuseSession(accountId);
          showToast(res?.message || `Sesi "${acc.label}" berhasil diatur ulang.`);
          await triggerRefresh();
        },
      });
    } else if (action === "delete") {
      openConfirmModal({
        title: "Hapus akun dari daftar?",
        desc: `Akun: ${acc.label} (${acc.email || "Email belum diisi"})`,
        impact:
          "Akun dan seluruh data sesi lokalnya di perangkat ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.",
        confirmLabel: "Hapus akun",
        danger: true,
        triggerEl: anchorEl,
        onConfirm: async () => {
          const res = await api.deleteAccount(accountId);
          showToast(res?.message || `Akun "${acc.label}" dihapus.`);
          await triggerRefresh();
        },
      });
    }
  }

  /* ==================== DRAWER & CONFIRM MODAL (#kaDrawer) ==================== */
  function getDrawerEl() {
    return document.getElementById("kaDrawer");
  }

  function forceCloseDrawer() {
    const dlg = getDrawerEl();
    const restore = ui.lastFocusEl;
    ui.drawer = null;
    ui.lastFocusEl = null;
    if (dlg) {
      if (dlg.open) dlg.close();
      dlg.innerHTML = "";
      dlg.classList.remove("is-drawer", "is-modal");
    }
    if (restore && restore.isConnected) {
      restore.focus();
    }
  }

  function requestCloseDrawer() {
    if (!ui.drawer) {
      forceCloseDrawer();
      return;
    }
    if ((ui.drawer.mode === "edit" || ui.drawer.mode === "create") && ui.drawer.dirty) {
      ui.drawer.confirmDiscard = true;
      renderDrawerDiscardBar();
      return;
    }
    forceCloseDrawer();
  }

  function renderDrawerDiscardBar() {
    const dlg = getDrawerEl();
    if (!dlg || !ui.drawer) return;
    const foot = dlg.querySelector("#kaDrawerFoot");
    if (!foot) return;

    if (ui.drawer.confirmDiscard) {
      foot.innerHTML = `
        <span style="margin-right:auto; font-size:12.5px; color:var(--ka-gold); font-weight:600;">Buang perubahan yang belum disimpan?</span>
        <button type="button" class="ka-btn ka-btn-border" id="kaKeepEditingBtn">Lanjut edit</button>
        <button type="button" class="ka-btn ka-btn-danger-solid" id="kaDiscardBtn">Buang perubahan</button>
      `;
      foot.querySelector("#kaKeepEditingBtn")?.addEventListener("click", () => {
        if (!ui.drawer) return;
        ui.drawer.confirmDiscard = false;
        restoreEditFooter();
      });
      foot.querySelector("#kaDiscardBtn")?.addEventListener("click", () => {
        forceCloseDrawer();
      });
      foot.querySelector("#kaKeepEditingBtn")?.focus();
    } else {
      restoreEditFooter();
    }
  }

  function restoreEditFooter() {
    const dlg = getDrawerEl();
    if (!dlg || !ui.drawer) return;
    const foot = dlg.querySelector("#kaDrawerFoot");
    if (!foot) return;
    const isCreate = ui.drawer.mode === "create";
    foot.innerHTML = `
      <button type="button" class="ka-btn ka-btn-border" id="kaCancelBtn">Batal</button>
      <button type="submit" form="kaAccountForm" class="ka-btn ka-btn-primary" id="kaSaveBtn">
        ${isCreate ? "Tambah akun" : "Simpan perubahan"}
      </button>
    `;
    foot.querySelector("#kaCancelBtn")?.addEventListener("click", () => requestCloseDrawer());
    syncEditFormValidity();
  }

  function validateAccountForm(mode, label, email) {
    const cleanLabel = label.trim();
    const cleanEmail = email.trim();
    if (mode === "edit" && !cleanLabel) {
      return "Nama akun tidak boleh kosong.";
    }
    if (cleanLabel.length > 60) {
      return "Nama akun maksimal 60 karakter.";
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return "Format email tidak valid.";
    }
    return "";
  }

  function syncEditFormValidity() {
    const dlg = getDrawerEl();
    if (!dlg || !ui.drawer || (ui.drawer.mode !== "edit" && ui.drawer.mode !== "create")) return;

    const nameInp = dlg.querySelector("#kaInputLabel");
    const emailInp = dlg.querySelector("#kaInputEmail");
    const vpsSel = dlg.querySelector("#kaInputVpsProfile");
    const catInp = dlg.querySelector("#kaInputCategory");
    const totpInp = dlg.querySelector("#kaInputTotpSecret");
    const clearTotpChk = dlg.querySelector("#kaClearTotpChk");
    const errEl = dlg.querySelector("#kaFormErr");
    const saveBtn = dlg.querySelector("#kaSaveBtn");

    const label = nameInp ? nameInp.value : "";
    const email = emailInp ? emailInp.value : "";
    const vpsId = vpsSel ? String(vpsSel.value || "") : "";
    const catVal = catInp ? catInp.value.trim() : "";
    const totpVal = totpInp ? totpInp.value.trim() : "";
    const clearTotp = Boolean(clearTotpChk?.checked);
    const av = ui.drawer.selectedAvatar;

    const orig = ui.drawer.original;
    const dirty =
      label.trim() !== orig.label ||
      email.trim() !== orig.email ||
      vpsId !== orig.vpsProfileId ||
      catVal !== orig.category ||
      Boolean(totpVal) ||
      clearTotp ||
      av !== orig.avatar;
    ui.drawer.dirty = dirty;

    const validationErr = validateAccountForm(ui.drawer.mode, label, email);
    if (errEl && !ui.drawer.serverError) {
      errEl.textContent = validationErr;
    }

    if (saveBtn) {
      if (ui.drawer.saving) {
        saveBtn.disabled = true;
      } else if (ui.drawer.mode === "edit") {
        saveBtn.disabled = !dirty || Boolean(validationErr);
      } else {
        saveBtn.disabled = Boolean(validationErr);
      }
    }
  }

  function openEditDrawer(accountId, triggerEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!acc) return;
    openAccountFormDrawer("edit", acc, triggerEl);
  }

  function openCreateDrawer(triggerEl) {
    openAccountFormDrawer(
      "create",
      { id: null, label: "", email: "", avatar: "muse", status: "draft" },
      triggerEl
    );
  }

  function openAccountFormDrawer(mode, acc, triggerEl) {
    const dlg = getDrawerEl();
    if (!dlg) return;
    closePopover(false);

    const isCreate = mode === "create";
    const initialAvatar = String(acc.avatar ?? "muse").trim();

    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = {
      mode,
      accountId: acc.id,
      original: {
        label: String(acc.label || "").trim(),
        email: String(acc.email || "").trim(),
        vpsProfileId: String(acc.vpsProfileId || "").trim(),
        category: String(acc.category || "").trim(),
        avatar: initialAvatar,
      },
      selectedAvatar: initialAvatar,
      dirty: false,
      confirmDiscard: false,
      saving: false,
      serverError: "",
    };

    const presetButtonsHtml = [
      ...AVATAR_PRESETS.map(
        (p) => `
        <button type="button" class="ka-pic" data-ka-pick="${esc(p.key)}" aria-pressed="${initialAvatar === p.key ? "true" : "false"}" title="${esc(p.label)}">
          <span class="ka-avatar ${avatarToneFor(acc)} ${p.isMascot ? "is-mascot" : ""}"><img src="${esc(p.src)}" alt="${esc(p.label)}" /></span>
        </button>`
      ),
      `<button type="button" class="ka-pic" data-ka-pick="initials" aria-pressed="${initialAvatar === "initials" || initialAvatar === "" ? "true" : "false"}" title="Inisial nama">
        <span class="ka-avatar ${avatarToneFor(acc)}" id="kaInitialsPickPreview">${esc(getInitials(acc.label || "MU"))}</span>
      </button>`,
    ].join("");

    dlg.className = "is-drawer";
    dlg.innerHTML = `
      <div class="ka-dtop">
        <h2 id="kaDrawerTitle">${isCreate ? "Tambah akun baru" : "Edit akun"}</h2>
        <button type="button" class="ka-btn ka-btn-square" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <form id="kaAccountForm" novalidate autocomplete="off">
          <div style="display:flex; align-items:center; gap:14px; margin-bottom:20px;">
            <div id="kaPreviewAvatar">${renderAvatarHtml(acc, initialAvatar)}</div>
            <div style="min-width:0;">
              <strong id="kaPreviewName" style="display:block; font-size:15px;">${esc(acc.label || "Akun baru")}</strong>
              <span style="font-size:12.5px; color:var(--ka-sub);">${isCreate ? "Sesi browser terisolasi otomatis dibuat" : "Perubahan langsung tersimpan ke profil akun"}</span>
            </div>
          </div>

          <label class="ka-field">
            Nama akun
            <input id="kaInputLabel" class="ka-input" type="text" maxlength="60" value="${esc(acc.label || "")}" placeholder="${isCreate ? "Kosongkan untuk otomatis (Muse 01, dst.)" : "Contoh: Muse 01"}" />
          </label>

          <label class="ka-field">
            Email Muse
            <div class="ka-net-url-row">
              <input id="kaInputEmail" class="ka-input" type="email" value="${esc(acc.email || "")}" placeholder="${ui.catchAllDomain ? `nama@${esc(ui.catchAllDomain)} atau Gmail` : "nama@gmail.com (disarankan Gmail)"}" />
              ${ui.catchAllDomain ? `<button type="button" class="ka-btn ka-btn-border ka-net-paste" id="kaGenCatchAllBtn" title="Buat email alias otomatis pada domain catch-all @${esc(ui.catchAllDomain)}">Buat @${esc(ui.catchAllDomain.split(".")[0])}</button>` : ""}
            </div>
          </label>

          <label class="ka-field">
            Jalur VPS / Klaster IP (Opsional)
            <select id="kaInputVpsProfile" class="ka-input">
              <option value="">Ikuti Profil VPS Aktif (Default)</option>
              ${(ui.vpsProfiles || [])
                .map(
                  (p) =>
                    `<option value="${esc(p.id)}" ${String(acc.vpsProfileId || "") === p.id ? "selected" : ""}>${esc(p.name)}${p.vpsIp ? ` (${esc(p.vpsIp)})` : ""}</option>`
                )
                .join("")}
            </select>
            <span style="font-size:11.5px; color:var(--ka-sub); margin-top:3px;">Biarkan Default jika memakai 1 VPS utama. Pilih profil khusus agar akun ini selalu memakai IP tetap sendiri.</span>
          </label>

          <label class="ka-field">
            Kategori / Batch (Opsional)
            <input id="kaInputCategory" class="ka-input" type="text" maxlength="32" list="kaCatPresets" value="${esc(acc.category || "")}" placeholder="Contoh: Utama, Batch A, Stok Siap Jual, VIP" />
            <datalist id="kaCatPresets">
              <option value="Utama"></option>
              <option value="Batch A"></option>
              <option value="Batch B"></option>
              <option value="Stok Siap Jual"></option>
              <option value="Order Member"></option>
              <option value="VIP"></option>
            </datalist>
          </label>

          <label class="ka-field">
            Password Akun (Opsional · Lokal untuk Priority-1 Restore)
            <div class="ka-net-url-row">
              <input id="kaInputPassword" class="ka-input" type="password" autocomplete="new-password" placeholder="${acc.hasPassword ? "Password tersimpan — kosongkan jika tidak diubah" : "Isi atau klik Buat Kuat (16 karakter)"}" />
              <button type="button" class="ka-btn ka-btn-border ka-net-paste" id="kaGenPasswordBtn" title="Buat password acak kuat 16 karakter & salin ke clipboard">Buat Kuat</button>
            </div>
            <span style="font-size:11.5px; color:var(--ka-sub); margin-top:3px;">Dipakai lebih dulu saat <strong>Pulihkan Login</strong> bersama kode 2FA TOTP agar tidak membebani OTP email.</span>
          </label>
          ${acc.hasPassword ? `<label class="ka-toggle-row" style="margin-top:-6px;"><div><strong>Hapus password tersimpan</strong><small>Menghapus password lokal dari akun ini.</small></div><input type="checkbox" id="kaClearPasswordChk" class="ka-switch-chk" /></label>` : ""}

          <label class="ka-field">
            Secret 2FA Authenticator (Opsional · Lokal)
            <input id="kaInputTotpSecret" class="ka-input" type="password" autocomplete="off" placeholder="${acc.hasTotp ? "2FA aktif — kosongkan jika tidak ingin mengubah" : "Tempel secret Base32 atau otpauth://..."}" />
            <span style="font-size:11.5px; color:var(--ka-sub); margin-top:3px;">Disimpan lokal untuk salin kode 6-digit 2FA dalam 1 klik langsung dari daftar akun.</span>
          </label>
          ${acc.hasTotp ? `<label class="ka-toggle-row" style="margin-top:-6px;"><div><strong>Hapus secret 2FA tersimpan</strong><small>Menghapus badge 2FA dari akun ini.</small></div><input type="checkbox" id="kaClearTotpChk" class="ka-switch-chk" /></label>` : ""}

          <div class="ka-field" style="margin-bottom:8px;">
            <span>Avatar akun</span>
            <div class="ka-picks" id="kaAvatarPicks" role="group" aria-label="Pilihan avatar">
              ${presetButtonsHtml}
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <button type="button" class="ka-btn ka-btn-border" id="kaUploadAvatarBtn" style="min-height:34px; font-size:12.5px;">
                ${ICONS.upload}<span>Unggah dari PC</span>
              </button>
              <input type="file" id="kaAvatarFileInput" accept="image/png,image/jpeg,image/webp" hidden />
            </div>
          </div>

          <div id="kaFormErr" class="ka-err" role="alert" aria-live="polite"></div>
        </form>
      </div>
      <div class="ka-dfoot" id="kaDrawerFoot"></div>
    `;

    restoreEditFooter();

    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => requestCloseDrawer());

    const labelInput = dlg.querySelector("#kaInputLabel");
    const emailInput = dlg.querySelector("#kaInputEmail");
    const vpsSelect = dlg.querySelector("#kaInputVpsProfile");
    const catInput = dlg.querySelector("#kaInputCategory");
    const passwordInput = dlg.querySelector("#kaInputPassword");
    const clearPasswordChk = dlg.querySelector("#kaClearPasswordChk");
    const totpInput = dlg.querySelector("#kaInputTotpSecret");
    const clearTotpChk = dlg.querySelector("#kaClearTotpChk");

    dlg.querySelector("#kaGenPasswordBtn")?.addEventListener("click", async () => {
      const pw = generateStrongPassword(16);
      if (!passwordInput) return;
      passwordInput.type = "text";
      passwordInput.value = pw;
      onFieldInput();
      try {
        await navigator.clipboard.writeText(pw);
        showToast("Password kuat 16 karakter dibuat & disalin ke clipboard.");
      } catch {
        showToast("Password kuat 16 karakter dibuat.");
      }
    });

    dlg.querySelector("#kaGenCatchAllBtn")?.addEventListener("click", () => {
      const alias = generateCatchAllAlias(labelInput?.value || acc.label || "muse");
      if (!alias || !emailInput) return;
      emailInput.value = alias;
      onFieldInput();
      showToast(`Email alias catch-all dibuat: ${alias}`);
    });

    const updatePreview = () => {
      const curLabel = labelInput?.value.trim() || (isCreate ? "Akun baru" : acc.label);
      const previewName = dlg.querySelector("#kaPreviewName");
      if (previewName) previewName.textContent = curLabel;
      const initPrev = dlg.querySelector("#kaInitialsPickPreview");
      if (initPrev) initPrev.textContent = getInitials(curLabel);
      const previewAv = dlg.querySelector("#kaPreviewAvatar");
      if (previewAv) {
        previewAv.innerHTML = renderAvatarHtml({ ...acc, label: curLabel }, ui.drawer.selectedAvatar);
      }
    };

    const onFieldInput = () => {
      if (!ui.drawer) return;
      ui.drawer.serverError = "";
      if (ui.drawer.confirmDiscard) {
        ui.drawer.confirmDiscard = false;
        restoreEditFooter();
      }
      updatePreview();
      syncEditFormValidity();
    };

    labelInput?.addEventListener("input", onFieldInput);
    emailInput?.addEventListener("input", onFieldInput);
    vpsSelect?.addEventListener("change", onFieldInput);
    catInput?.addEventListener("input", onFieldInput);
    passwordInput?.addEventListener("input", onFieldInput);
    clearPasswordChk?.addEventListener("change", onFieldInput);
    totpInput?.addEventListener("input", onFieldInput);
    clearTotpChk?.addEventListener("change", onFieldInput);

    dlg.querySelector("#kaAvatarPicks")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ka-pick]");
      if (!btn || !ui.drawer) return;
      ui.drawer.selectedAvatar = btn.dataset.kaPick || "muse";
      dlg.querySelectorAll("#kaAvatarPicks .ka-pic").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      onFieldInput();
    });

    const fileInput = dlg.querySelector("#kaAvatarFileInput");
    dlg.querySelector("#kaUploadAvatarBtn")?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !ui.drawer) return;
      try {
        const dataUrl = await cropAvatarImage(file, 160);
        ui.drawer.selectedAvatar = dataUrl;
        dlg.querySelectorAll("#kaAvatarPicks .ka-pic").forEach((b) => b.setAttribute("aria-pressed", "false"));
        onFieldInput();
      } catch (err) {
        const errEl = dlg.querySelector("#kaFormErr");
        if (errEl) errEl.textContent = String(err?.message || "Gagal memproses gambar.");
      } finally {
        fileInput.value = "";
      }
    });

    dlg.querySelector("#kaAccountForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!ui.drawer || ui.drawer.saving) return;

      const labelVal = (labelInput?.value || "").trim();
      const emailVal = (emailInput?.value || "").trim();
      const vpsProfileIdVal = String(vpsSelect?.value || "").trim();
      const categoryVal = (catInput?.value || "").trim().slice(0, 32);
      const passwordVal = (passwordInput?.value || "").trim();
      const clearPasswordVal = Boolean(clearPasswordChk?.checked);
      const totpSecretVal = (totpInput?.value || "").trim();
      const clearTotpVal = Boolean(clearTotpChk?.checked);
      const validationErr = validateAccountForm(ui.drawer.mode, labelVal, emailVal);
      if (validationErr) {
        const errEl = dlg.querySelector("#kaFormErr");
        if (errEl) errEl.textContent = validationErr;
        return;
      }

      const api = getApi();
      if (!api) return;

      ui.drawer.saving = true;
      ui.drawer.serverError = "";
      const saveBtn = dlg.querySelector("#kaSaveBtn");
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "Menyimpan…";
      }

      try {
        let newAccountId = "";
        if (ui.drawer.mode === "create") {
          const res = await api.createAccount(labelVal);
          if (!res?.ok) {
            throw new Error(res?.message || "Gagal membuat akun baru.");
          }
          const createdId = res.account?.id;
          if (createdId && (emailVal || vpsProfileIdVal || categoryVal || passwordVal || totpSecretVal || ui.drawer.selectedAvatar !== "muse")) {
            const patch = {};
            if (emailVal) patch.email = emailVal;
            if (vpsProfileIdVal) patch.vpsProfileId = vpsProfileIdVal;
            if (categoryVal) patch.category = categoryVal;
            if (passwordVal) patch.accountPassword = passwordVal;
            if (totpSecretVal) patch.totpSecret = totpSecretVal;
            if (ui.drawer.selectedAvatar) patch.avatar = ui.drawer.selectedAvatar;
            const upd = await api.updateAccount(createdId, patch);
            if (upd?.ok === false) {
              throw new Error(upd.message || "Akun dibuat, tetapi gagal menyimpan email/avatar.");
            }
          }
          newAccountId = createdId || "";
          showToast(`Akun "${res.account?.label || labelVal || "Baru"}" berhasil ditambahkan.`);
        } else {
          const patch = {
            label: labelVal,
            email: emailVal,
            vpsProfileId: vpsProfileIdVal,
            category: categoryVal,
            avatar: ui.drawer.selectedAvatar,
          };
          if (clearPasswordVal) patch.clearPassword = true;
          else if (passwordVal) patch.accountPassword = passwordVal;
          if (clearTotpVal) patch.clearTotp = true;
          else if (totpSecretVal) patch.totpSecret = totpSecretVal;
          const res = await api.updateAccount(ui.drawer.accountId, patch);
          if (res?.ok === false) {
            throw new Error(res.message || "Gagal menyimpan perubahan akun.");
          }
          showToast(`Perubahan akun "${labelVal}" tersimpan.`);
        }

        forceCloseDrawer();
        await triggerRefresh();
        // Akun baru langsung diarahkan ke jendela masuk/daftar (butuh VPS terhubung).
        if (newAccountId) await runPrimaryAction(newAccountId, "open-signup", null);
      } catch (err) {
        if (ui.drawer) {
          ui.drawer.saving = false;
          ui.drawer.serverError = String(err?.message || "Gagal menyimpan data akun.");
          const errEl = dlg.querySelector("#kaFormErr");
          if (errEl) errEl.textContent = ui.drawer.serverError;
          if (saveBtn) {
            saveBtn.textContent = isCreate ? "Tambah akun" : "Simpan perubahan";
          }
          syncEditFormValidity();
        }
      }
    });

    dlg.showModal();
    setTimeout(() => labelInput?.focus(), 20);
  }

  function cropAvatarImage(file, size = 160) {
    if (typeof window.__arvaCropImage === "function") {
      return window.__arvaCropImage(file, size);
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Format gambar tidak didukung."));
        img.onload = () => {
          const side = Math.min(img.width, img.height);
          const sx = Math.max(0, Math.floor((img.width - side) / 2));
          const sy = Math.max(0, Math.floor((img.height - side) / 2));
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, size, size);
          const webp = canvas.toDataURL("image/webp", 0.86);
          resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png"));
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  /* ==================== DETAIL & CEK VM DRAWER ==================== */
  function openVmDrawer(accountId, triggerEl) {
    const acc = ui.accounts.find((a) => a.id === accountId);
    const dlg = getDrawerEl();
    if (!acc || !dlg) return;

    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "vm", accountId };

    dlg.className = "is-drawer";
    renderVmDrawerContent();
    if (!dlg.open) dlg.showModal();
    setTimeout(() => dlg.querySelector("#kaProbeVmBtn")?.focus() || dlg.querySelector("#kaCloseBtn")?.focus(), 20);
  }

  function renderVmDrawerContent() {
    const dlg = getDrawerEl();
    if (!dlg || !ui.drawer || ui.drawer.mode !== "vm") return;

    const accountId = ui.drawer.accountId;
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!acc) {
      forceCloseDrawer();
      return;
    }

    const stKey = normalizeStatus(acc.status);
    const stMeta = STATUS_META[stKey];
    const isOpen = ui.openSet.has(acc.id);
    const isProbing = ui.vmProbingIds.has(acc.id);
    const probeErr = ui.vmErrorsById.get(acc.id) || "";
    const vm = acc.vmInfo || null;
    const isUsageProbing = ui.usageProbingIds.has(acc.id);
    const usageErr = ui.usageErrorsById.get(acc.id) || "";
    const usage = acc.usageInfo || null;

    let usageSectionHtml = "";
    if (isUsageProbing) {
      usageSectionHtml = `
        <div class="ka-vm-status is-checking" role="status" aria-live="polite">
          Sedang membaca sisa kuota / token dari sesi Muse <strong>${esc(acc.label)}</strong>…
        </div>
      `;
    } else if (usageErr) {
      usageSectionHtml = `
        <div class="ka-vm-status is-err" role="alert">
          <div>${esc(usageErr)}</div>
          <button type="button" class="ka-btn ka-btn-border" id="kaRetryUsageBtn" style="margin-top:10px; min-height:34px;">Coba lagi</button>
        </div>
      `;
    } else if (usage && (usage.status === "verified" || usage.status === "partial")) {
      const pct = typeof usage.percentRemaining === "number" ? usage.percentRemaining : null;
      const barCls = pct !== null ? (pct <= 15 ? "is-low" : pct <= 40 ? "is-warn" : "") : "";
      const checkedStr = formatDateTime(usage.checkedAt);
      usageSectionHtml = `
        <div class="ka-vmrow"><span>Sisa kuota</span><strong>${esc(usage.remainingText || "Terbaca")}</strong></div>
        ${pct !== null ? `<div class="ka-usage-bar-track"><div class="ka-usage-bar-fill ${barCls}" style="width:${pct}%"></div></div>` : ""}
        ${usage.resetText ? `<div class="ka-vmrow"><span>Pembaruan</span><strong>${esc(usage.resetText)}</strong></div>` : ""}
        ${checkedStr ? `<div class="ka-vmrow" style="border-bottom:0;"><span>Terakhir diperiksa</span><strong>${esc(checkedStr)}</strong></div>` : ""}
      `;
    } else if (usage && usage.status === "unavailable") {
      const checkedStr = formatDateTime(usage.checkedAt);
      usageSectionHtml = `
        <div class="ka-vm-status is-idle">
          <div>${esc(usage.reason || "Muse belum menampilkan info kuota pada sesi ini.")}</div>
          ${checkedStr ? `<div style="margin-top:6px; font-size:12px;">Terakhir diperiksa: ${esc(checkedStr)}</div>` : ""}
        </div>
      `;
    } else {
      usageSectionHtml = `
        <div class="ka-vm-status is-idle">
          Belum diperiksa. Klik <strong>Cek kuota</strong> untuk membaca sisa token/kuota dari panel Usage Muse.
        </div>
      `;
    }

    let vmSectionHtml = "";
    if (isProbing) {
      vmSectionHtml = `
        <div class="ka-vm-status is-checking" role="status" aria-live="polite">
          Sedang memeriksa kapasitas Cloud VM untuk <strong>${esc(acc.label)}</strong> dari sesi Muse…
        </div>
      `;
    } else if (probeErr) {
      vmSectionHtml = `
        <div class="ka-vm-status is-err" role="alert">
          <div>${esc(probeErr)}</div>
          <button type="button" class="ka-btn ka-btn-border" id="kaRetryVmBtn" style="margin-top:10px; min-height:34px;">Coba lagi</button>
        </div>
      `;
    } else if (vm && vm.status === "verified") {
      const freePart = vm.diskFreeGb ? ` (sisa ${formatGb(vm.diskFreeGb)})` : "";
      const checkedStr = formatDateTime(vm.checkedAt);
      vmSectionHtml = `
        <div class="ka-vmrow"><span>vCPU</span><strong>${esc(vm.vcpu ? `${vm.vcpu} core` : "—")}</strong></div>
        <div class="ka-vmrow"><span>RAM Cloud</span><strong>${esc(formatGb(vm.ramTotalGb))}</strong></div>
        <div class="ka-vmrow"><span>Storage</span><strong>${esc(`${formatGb(vm.diskTotalGb)}${freePart}`)}</strong></div>
        ${vm.osName ? `<div class="ka-vmrow"><span>Sistem</span><strong>${esc(vm.osName)}</strong></div>` : ""}
        ${checkedStr ? `<div class="ka-vmrow" style="border-bottom:0;"><span>Terakhir diperiksa</span><strong>${esc(checkedStr)}</strong></div>` : ""}
      `;
    } else if (vm && vm.status === "unavailable") {
      const checkedStr = formatDateTime(vm.checkedAt);
      vmSectionHtml = `
        <div class="ka-vm-status is-idle">
          <div>${esc(vm.reason || "Muse tidak mengekspos informasi perangkat keras VM untuk sesi ini.")}</div>
          ${checkedStr ? `<div style="margin-top:6px; font-size:12px;">Terakhir diperiksa: ${esc(checkedStr)}</div>` : ""}
        </div>
      `;
    } else {
      vmSectionHtml = `
        <div class="ka-vm-status is-idle">
          Belum diperiksa. Klik <strong>Cek VM</strong> untuk membaca spesifikasi Cloud VM asli dari sesi Muse akun ini.
        </div>
      `;
    }

    const canProbe = ui.proxyOn && !isProbing;
    const vpsHint = !ui.proxyOn
      ? `<div class="ka-vm-status is-idle" style="margin-top:10px;">Koneksi VPS belum aktif. <button type="button" class="ka-btn ka-btn-link" id="kaVmGoVps" style="min-height:24px; padding:0 4px;">Hubungkan VPS</button> terlebih dahulu untuk mengecek VM.</div>`
      : "";

    dlg.innerHTML = `
      <div class="ka-dtop">
        <h2 id="kaDrawerTitle">Detail, kuota &amp; cek VM</h2>
        <button type="button" class="ka-btn ka-btn-square" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:16px;">
          ${renderAvatarHtml(acc)}
          <div style="min-width:0;">
            <strong style="display:block; font-size:15.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(acc.label)}</strong>
            <span class="ka-email">${esc(acc.email || "Email belum diisi")}</span>
          </div>
        </div>

        <label class="ka-toggle-row" for="kaDrawerAutoApprove">
          <div>
            <strong>Mode Auto-Approve</strong>
            <small>Setujui konfirmasi aksi rutin agen Muse secara otomatis agar tugas berjalan tuntas.</small>
          </div>
          <input type="checkbox" id="kaDrawerAutoApprove" class="ka-switch-chk" ${acc.autoApprove ? "checked" : ""} />
        </label>

        <div class="ka-vmrow">
          <span>Status akun</span>
          <span class="ka-stat ${stMeta.cls}">${stMeta.icon}<span>${esc(stMeta.label)}</span></span>
        </div>
        <div class="ka-vmrow">
          <span>Verifikasi Live</span>
          <strong style="text-align:right; max-width:230px; font-weight:600;">${esc(acc.statusReason || "Belum ada catatan verifikasi")}</strong>
        </div>
        <div class="ka-vmrow">
          <span>Jendela Muse</span>
          <strong>${isOpen ? "Terbuka" : "Tidak terbuka"}</strong>
        </div>
        <div class="ka-vmrow" style="border-bottom:0;">
          <span>Koneksi VPS</span>
          <strong>${ui.proxyOn ? "Terhubung" : "Belum terhubung"}</strong>
        </div>

        <div class="ka-vm-box">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <h3 style="margin:0;">Sisa Kuota / Token</h3>
            <button type="button" class="ka-btn ka-btn-border" id="kaProbeUsageBtn" style="min-height:32px; font-size:12px;" ${ui.proxyOn && !isUsageProbing ? "" : "disabled"}>
              ${isUsageProbing ? "Memeriksa…" : usage ? "Cek ulang" : "Cek kuota"}
            </button>
          </div>
          ${usageSectionHtml}
        </div>

        <div class="ka-vm-box">
          <h3>Kapasitas Cloud VM</h3>
          ${vmSectionHtml}
          ${vpsHint}
        </div>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaVmCloseFooter">Tutup</button>
        <button type="button" class="ka-btn ka-btn-primary" id="kaProbeVmBtn" ${canProbe ? "" : "disabled"}>
          ${ICONS.cpu}<span>${isProbing ? "Memeriksa…" : vm ? "Cek ulang VM" : "Cek VM"}</span>
        </button>
      </div>
    `;

    guardBox?.addEventListener("click", async (e) => {
      const discBtn = e.target.closest("[data-ka-disconnect-pair]");
      if (!discBtn) return;
      const api = getApi();
      const accId = discBtn.dataset.kaDisconnectAcc || "";
      const connId = discBtn.dataset.kaDisconnectPair || "";
      if (!api?.chrome?.removeMuseConnection || !accId || !connId) return;
      const res = await api.chrome.removeMuseConnection(accId, connId);
      showToast(res?.message || "Koneksi ditandai terputus.");
      await triggerRefresh();
      updateGuardAndConns();
    });

    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaVmCloseFooter")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaProbeVmBtn")?.addEventListener("click", () => void runVmProbe(accountId));
    dlg.querySelector("#kaRetryVmBtn")?.addEventListener("click", () => void runVmProbe(accountId));
    dlg.querySelector("#kaProbeUsageBtn")?.addEventListener("click", () => void runUsageProbe(accountId));
    dlg.querySelector("#kaRetryUsageBtn")?.addEventListener("click", () => void runUsageProbe(accountId));
    dlg.querySelector("#kaDrawerAutoApprove")?.addEventListener("change", async (e) => {
      const api = getApi();
      if (!api) return;
      const next = Boolean(e.target.checked);
      const res = await api.updateAccount(accountId, { autoApprove: next });
      if (res?.ok === false) {
        e.target.checked = !next;
        showToast(res.message || "Gagal memperbarui Auto-Approve.");
        return;
      }
      showToast(next ? `Auto-Approve aktif untuk "${acc.label}".` : `Auto-Approve dimatikan untuk "${acc.label}".`);
      await triggerRefresh();
    });
    dlg.querySelector("#kaVmGoVps")?.addEventListener("click", () => {
      forceCloseDrawer();
      if (typeof window.__arvaNavigate === "function") {
        window.__arvaNavigate("connection");
      }
    });
  }

  async function runVmProbe(accountId) {
    const api = getApi();
    if (!api || typeof api.probeAccountVm !== "function") return;
    if (ui.vmProbingIds.has(accountId)) return;
    if (!ui.proxyOn) {
      showToast("Hubungkan koneksi VPS terlebih dahulu sebelum cek VM.");
      return;
    }

    ui.vmProbingIds.add(accountId);
    ui.vmErrorsById.delete(accountId);
    if (ui.drawer?.mode === "vm" && ui.drawer.accountId === accountId) {
      renderVmDrawerContent();
    }

    try {
      const res = await api.probeAccountVm(accountId);
      if (res?.ok === false) {
        ui.vmErrorsById.set(accountId, res.message || "Gagal memeriksa kapasitas VM akun ini.");
      } else {
        ui.vmErrorsById.delete(accountId);
        if (Array.isArray(res?.accounts)) {
          ui.accounts = res.accounts;
        }
        await triggerRefresh();
      }
    } catch (err) {
      ui.vmErrorsById.set(accountId, String(err?.message || "Gagal memeriksa kapasitas VM akun ini."));
    } finally {
      ui.vmProbingIds.delete(accountId);
      // Only re-render drawer if it is still open on this exact accountId
      if (ui.drawer?.mode === "vm" && ui.drawer.accountId === accountId) {
        renderVmDrawerContent();
      }
    }
  }

  /* ==================== REFERRAL CODES MODAL, TOTP, 48H, BATCH & 1-EMULATOR ADB ==================== */
  async function copyAccountTotp(accountId, btnEl) {
    const api = getApi();
    if (!api || typeof api.getAccountTotpCode !== "function") return;
    try {
      const res = await api.getAccountTotpCode(accountId);
      if (!res?.ok || !res.code) {
        showToast(res?.message || "Gagal membuat kode 2FA.");
        return;
      }
      await navigator.clipboard.writeText(res.code);
      showToast(`Kode 2FA ${res.code} disalin (berlaku ${res.remainingSec}d).`);
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = `${res.code} ✓`;
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    } catch {
      showToast("Gagal menyalin kode 2FA.");
    }
  }

  async function toggleAccountRedeemed(accountId) {
    const api = getApi();
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!api || !acc) return;
    const nextVal = acc.redeemedAt ? "" : new Date().toISOString();
    try {
      const res = await api.updateAccount(accountId, { redeemedAt: nextVal });
      if (res?.ok === false) {
        showToast(res.message || "Gagal memperbarui status redeem.");
        return;
      }
      showToast(nextVal ? `Bonus +1B "${acc.label}" ditandai sudah diklaim.` : `Status klaim +1B "${acc.label}" dibatalkan.`);
      await triggerRefresh();
    } catch (err) {
      showToast(String(err?.message || "Gagal memperbarui status redeem."));
    }
  }

  async function runSingleEmulatorSignup(accountId) {
    const api = getApi();
    if (!api?.emulator?.openSignup) {
      showToast("Fitur 1 Emulator (ADB) belum tersedia.");
      return;
    }
    showToast("Memeriksa 1 emulator Android (ADB)…");
    try {
      const res = await api.emulator.openSignup(accountId || "");
      showToast(res?.message || (res?.ok ? "Pendaftaran dibuka di emulator." : "Emulator tidak ditemukan."));
      if (res?.ok) await triggerRefresh();
    } catch (err) {
      showToast(String(err?.message || "Gagal membuka emulator ADB."));
    }
  }

  async function openImapOtpDrawer(initialEmailFilter = "", triggerEl = null) {
    const dlg = getDrawerEl();
    const api = getApi();
    if (!dlg || !api?.imapOtp) {
      showToast("Fitur Inbox OTP (IMAP) belum tersedia.");
      return;
    }
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "imap-otp" };
    dlg.className = "is-drawer";

    const cfgRes = await api.imapOtp.getConfig().catch(() => ({ config: {} }));
    const cfg = cfgRes?.config || {};
    const isConfigured = Boolean(cfg.host && cfg.user && cfg.hasPassword);

    dlg.innerHTML = `
      <div class="ka-dtop ka-dtop-hero">
        <div>
          <span class="ka-dtop-kicker">INBOX OTP GLOBAL · READ-ONLY IMAP</span>
          <h2 id="kaDrawerTitle">Inbox OTP Email</h2>
        </div>
        <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <div class="ka-net-guard ${isConfigured ? "is-safe" : "is-warn"}" style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
          <div>
            <strong>${isConfigured ? `IMAP Global Aktif (${esc(cfg.user)})` : "Email & OTP Global belum diatur"}</strong>
            <span style="display:block;">${
              isConfigured
                ? `${esc(cfg.host)}:${cfg.port || 993}${cfg.catchAllDomain ? ` · Catch-All *@${esc(cfg.catchAllDomain)}` : ""}`
                : "Atur 1× di menu Lisensi & Pengaturan agar bisa baca OTP semua akun."
            }</span>
          </div>
          <button type="button" class="ka-btn ka-btn-border" id="kaImapGoSettings" style="min-height:30px; padding:0 10px; font-size:11.5px;">${isConfigured ? "Ubah di Pengaturan" : "Atur di Pengaturan →"}</button>
        </div>

        <div class="ka-net-card" style="margin-bottom:14px;">
          <div class="ka-field" style="margin-bottom:0;">
            <label for="kaImapFilter">Filter alamat penerima / kata kunci (opsional)</label>
            <div class="ka-net-url-row">
              <input id="kaImapFilter" class="ka-input" type="text" value="${esc(initialEmailFilter || "")}" placeholder="Contoh: nama@domainanda.com atau muse" />
              <button type="button" class="ka-btn ka-btn-primary ka-net-paste" id="kaImapFetchBtn" ${!isConfigured ? "disabled" : ""}>Ambil OTP</button>
            </div>
          </div>
        </div>

        <div id="kaImapStatus" class="ka-email" style="margin-bottom:10px;"></div>
        <div id="kaImapResults" class="ka-ref-modal-list"></div>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaImapDone">Tutup</button>
      </div>
    `;

    const filterInp = dlg.querySelector("#kaImapFilter");
    const fetchBtn = dlg.querySelector("#kaImapFetchBtn");
    const statusEl = dlg.querySelector("#kaImapStatus");
    const resultsEl = dlg.querySelector("#kaImapResults");

    dlg.querySelector("#kaImapGoSettings")?.addEventListener("click", () => {
      forceCloseDrawer();
      if (typeof window.__arvaOpenImapSettings === "function") {
        window.__arvaOpenImapSettings();
      } else if (typeof window.__arvaNavigate === "function") {
        window.__arvaNavigate("license");
      }
    });

    async function doFetchOtps() {
      if (!fetchBtn || !isConfigured) return;
      fetchBtn.disabled = true;
      fetchBtn.textContent = "Membaca…";
      if (statusEl) statusEl.textContent = "Menghubungkan ke server IMAP global (read-only)…";
      try {
        const res = await api.imapOtp.fetchOtps({ emailFilter: filterInp?.value.trim() || "", limit: 12 });
        if (statusEl) statusEl.textContent = res?.message || "";
        const items = Array.isArray(res?.items) ? res.items : [];
        if (resultsEl) {
          resultsEl.innerHTML = items.length
            ? items
                .map(
                  (it) => `
                <div class="ka-otp-item">
                  <div class="ka-otp-item-head">
                    <strong title="${esc(it.subject)}">${esc(it.subject)}</strong>
                    ${
                      it.otpCode
                        ? `<button type="button" class="ka-otp-code-btn" data-ka-copy-otp="${esc(it.otpCode)}" title="Klik untuk salin OTP">${esc(it.otpCode)} · Salin</button>`
                        : `<span class="ka-email">Tanpa OTP</span>`
                    }
                  </div>
                  <small class="ka-otp-meta">Dari: ${esc(it.from || "—")}${it.to ? ` · Ke: ${esc(it.to)}` : ""}</small>
                  ${it.snippet ? `<p class="ka-otp-snip">${esc(it.snippet)}</p>` : ""}
                </div>`
                )
                .join("")
            : `<div class="ka-empty" style="padding:22px 14px;"><h3>Belum ada pesan cocok</h3><p>Kosongkan filter untuk melihat 12 email terbaru dari inbox global.</p></div>`;
        }
      } catch (err) {
        if (statusEl) statusEl.textContent = String(err?.message || "Gagal membaca IMAP.");
      } finally {
        fetchBtn.disabled = false;
        fetchBtn.textContent = "Ambil OTP";
      }
    }

    resultsEl?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-ka-copy-otp]");
      if (!btn) return;
      const code = btn.dataset.kaCopyOtp || "";
      try {
        await navigator.clipboard.writeText(code);
        showToast(`Kode OTP ${code} disalin.`);
        btn.textContent = `${code} ✓`;
      } catch {
        showToast("Gagal menyalin OTP.");
      }
    });

    fetchBtn?.addEventListener("click", () => void doFetchOtps());
    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaImapDone")?.addEventListener("click", () => forceCloseDrawer());

    if (!dlg.open) dlg.showModal();
    if (isConfigured) {
      void doFetchOtps();
    }
  }

  async function copyPortalBulkStock(list) {
    const rows = Array.isArray(list) && list.length ? list : ui.accounts;
    const withEmail = rows.filter((a) => String(a.email || "").trim());
    if (!withEmail.length) {
      showToast("Akun terpilih belum memiliki alamat email. Isi email dulu untuk format stok Portal.");
      return;
    }
    const lines = withEmail.map((a) => `${String(a.email).trim()} | GANTI_PASSWORD | https://muse.ai/`);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast(`${lines.length} baris format Stok Bulk Portal disalin. Tempel di Admin Produk & Stok → Tambah Massal.`);
    } catch {
      showToast("Gagal menyalin format stok Portal.");
    }
  }

  async function openBackupsDrawer(triggerEl) {
    const dlg = getDrawerEl();
    const api = getApi();
    if (!dlg || !api?.listAccountBackups) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "backups" };
    dlg.className = "is-drawer";

    const res = await api.listAccountBackups().catch(() => ({ ok: false, backups: [] }));
    const backups = Array.isArray(res?.backups) ? res.backups : [];

    dlg.innerHTML = `
      <div class="ka-dtop ka-dtop-hero">
        <div>
          <span class="ka-dtop-kicker">CRASH-SAFE AUTO BACKUP · 5 VERSI</span>
          <h2 id="kaDrawerTitle">Cadangan Otomatis Akun</h2>
        </div>
        <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <p class="ka-net-lead">
          Setiap perubahan data akun otomatis dicadangkan secara lokal (maksimal 5 versi terbaru) agar daftar akun aman saat listrik/laptop mati mendadak.
        </p>
        <div class="ka-ref-modal-list">
          ${
            backups.length
              ? backups
                  .map(
                    (b) => `
                  <div class="ka-ref-modal-row">
                    <div style="min-width:0;">
                      <strong>${esc(b.fileName)}</strong>
                      <small>${b.count} akun · ${esc(formatDateTime(b.mtime) || "")}</small>
                    </div>
                    <button type="button" class="ka-btn ka-btn-border" data-ka-restore-bkp="${esc(b.fileName)}" style="min-height:30px; padding:0 11px; font-size:12px;">Pulihkan</button>
                  </div>`
                  )
                  .join("")
              : `<div class="ka-empty" style="padding:26px 14px;"><h3>Belum ada cadangan otomatis</h3><p>Cadangan pertama akan dibuat otomatis saat Anda menambah atau memperbarui akun.</p></div>`
          }
        </div>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaBkpDone">Tutup</button>
      </div>
    `;

    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaBkpDone")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelectorAll("[data-ka-restore-bkp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fileName = btn.dataset.kaRestoreBkp;
        openConfirmModal({
          title: "Pulihkan cadangan akun ini?",
          desc: `Berkas: ${fileName}`,
          impact: "Daftar akun saat ini akan dicadangkan dulu sebelum diganti dengan isi backup ini.",
          confirmLabel: "Pulihkan sekarang",
          danger: false,
          triggerEl: btn,
          onConfirm: async () => {
            const r = await api.restoreAccountBackup(fileName);
            showToast(r?.message || "Backup dipulihkan.");
            await triggerRefresh();
          },
        });
      });
    });

    if (!dlg.open) dlg.showModal();
  }

  function openTransferDrawer(triggerEl) {
    const dlg = getDrawerEl();
    const api = getApi();
    if (!dlg || !api?.exportTransfer) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "transfer" };
    dlg.className = "is-drawer";

    const field = (id, label) =>
      `<label style="display:grid; gap:5px; font-size:12.5px; font-weight:600;">${label}
        <input id="${id}" class="ka-input" type="password" autocomplete="new-password" />
      </label>`;

    dlg.innerHTML = `
      <div class="ka-dtop ka-dtop-hero">
        <div>
          <span class="ka-dtop-kicker">FILE TERENKRIPSI · AES-256</span>
          <h2 id="kaDrawerTitle">Pindah Perangkat</h2>
        </div>
        <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">
        <p class="ka-net-lead">
          Membawa akun (termasuk password &amp; secret 2FA), profil VPS, pengaturan IMAP, dan grup NexPool.
          Lisensi, sesi login Chrome, dan Media Vault tidak ikut.
        </p>
        <form id="kaExportForm" style="display:grid; gap:10px;">
          <strong>1. Di perangkat lama: Ekspor</strong>
          ${field("kaExportPw", "Buat kata sandi (minimal 8 karakter)")}
          ${field("kaExportPw2", "Ulangi kata sandi")}
          <small style="color:var(--ka-sub);">Kata sandi tidak disimpan. Jika lupa, file tidak bisa dibuka.</small>
          <button type="submit" class="ka-btn ka-btn-primary">Ekspor ke File</button>
        </form>
        <hr style="margin:20px 0; border:0; border-top:1px solid rgba(127,127,127,.25);" />
        <form id="kaImportForm" style="display:grid; gap:10px;">
          <strong>2. Di perangkat baru: Impor</strong>
          ${field("kaImportPw", "Kata sandi file")}
          <small style="color:var(--ka-sub);">Hanya menambah data yang belum ada. Setelah impor, jalankan Pulihkan Login untuk tiap akun.</small>
          <button type="submit" class="ka-btn ka-btn-border">Pilih File &amp; Impor</button>
        </form>
        <p id="kaTransferMsg" role="status" style="margin-top:14px; font-size:13px;"></p>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaTransferDone">Tutup</button>
      </div>
    `;

    const val = (id) => dlg.querySelector(`#${id}`)?.value || "";
    const msg = dlg.querySelector("#kaTransferMsg");
    const run = async (form, task) => {
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      msg.textContent = "Memproses…";
      try {
        const res = await task();
        msg.textContent = res?.canceled ? "" : res?.message || "Gagal memproses file.";
        if (res?.ok) {
          form.reset();
          showToast(res.message);
          await triggerRefresh();
        }
      } catch {
        msg.textContent = "Gagal memproses file.";
      } finally {
        btn.disabled = false;
      }
    };

    dlg.querySelector("#kaExportForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = val("kaExportPw");
      if (pw.length < 8) {
        msg.textContent = "Kata sandi minimal 8 karakter.";
        return;
      }
      if (pw !== val("kaExportPw2")) {
        msg.textContent = "Ulangan kata sandi tidak sama.";
        return;
      }
      void run(e.currentTarget, () => api.exportTransfer(pw));
    });
    dlg.querySelector("#kaImportForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = val("kaImportPw");
      if (!pw) {
        msg.textContent = "Isi kata sandi file dulu.";
        return;
      }
      void run(e.currentTarget, () => api.importTransfer(pw));
    });
    dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    dlg.querySelector("#kaTransferDone")?.addEventListener("click", () => forceCloseDrawer());

    if (!dlg.open) dlg.showModal();
  }

  function openEmailDrawer(accountId, triggerEl) {
    const dlg = getDrawerEl();
    const api = getApi();
    const acc = ui.accounts.find((a) => a.id === accountId);
    if (!dlg || !acc || !api?.emailChange) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "email", accountId };
    dlg.className = "is-drawer";

    const pending = String(acc.pendingEmail || "").toLowerCase();
    const next = pending && pending !== String(acc.email || "").toLowerCase() ? pending : "";
    const autoDelete = ui.emailAutoDelete?.[accountId] === true;
    const consent = `<label style="display:flex; gap:8px; font-size:13px;"><input type="checkbox" id="kaEmailAutoDelete" ${autoDelete ? "checked" : ""} /> Hapus email lama otomatis setelah email baru terpasang. Tidak bisa dibatalkan; pastikan inbox email baru bisa Anda buka.</label>`;
    const body = next
      ? `
        <p class="ka-net-lead">${esc(acc.email)} → <strong>${esc(next)}</strong></p>
        <p style="font-size:13px; margin:6px 0 10px;">Sistem mengamati Chrome akun ini: membuka menu, mengisi email baru dan kode dari inbox, lalu memperbarui profil. CAPTCHA dan password Anda isi sendiri.</p>
        ${consent}
        <div style="display:flex; gap:8px; margin-top:10px;">
          <button type="button" class="ka-btn ka-btn-primary" id="kaEmailRun">Jalankan Otomatis</button>
          <button type="button" class="ka-btn ka-btn-border" id="kaEmailStop" hidden>Hentikan</button>
        </div>
        <details style="margin-top:18px;">
          <summary style="cursor:pointer; font-size:13px; font-weight:600;">Selesaikan manual</summary>
          <p style="font-size:13px; margin:10px 0;">Muse → Settings → General → Meta Account → Login and security → Add new contact info.</p>
          <button type="button" class="ka-btn ka-btn-border" id="kaEmailCode">Ambil Kode dari Inbox</button>
          <label style="display:flex; gap:8px; font-size:13px; margin:12px 0;"><input type="checkbox" id="kaEmailVerified" /> Email baru sudah terpasang di Akun Meta.</label>
          <button type="button" class="ka-btn ka-btn-border" id="kaEmailManual" disabled>Perbarui profil &amp; masuk ulang</button>
        </details>`
      : `
        <form id="kaEmailForm" style="display:grid; gap:10px;">
          <p class="ka-net-lead">Email saat ini: <strong>${esc(acc.email || "belum diisi")}</strong></p>
          <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600;">Email baru
            <input id="kaEmailNew" class="ka-input" type="email" required autocomplete="off" />
          </label>
          ${consent}
          <button type="submit" class="ka-btn ka-btn-primary">Ganti Email Otomatis</button>
        </form>`;

    dlg.innerHTML = `
      <div class="ka-dtop ka-dtop-hero">
        <div><span class="ka-dtop-kicker">${esc(acc.label)}</span><h2 id="kaDrawerTitle">Ganti Email</h2></div>
        <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
      </div>
      <div class="ka-dmain">${body}<p id="kaEmailMsg" role="status" style="margin-top:14px; font-size:13px;"></p></div>
      <div class="ka-dfoot">
        ${next ? `<button type="button" class="ka-btn ka-btn-border" id="kaEmailCancel">Batalkan penggantian</button>` : ""}
        <button type="button" class="ka-btn ka-btn-border" id="kaEmailClose">Tutup</button>
      </div>`;

    const $d = (id) => dlg.querySelector(`#${id}`);
    const msg = $d("kaEmailMsg");
    const say = (t) => { msg.textContent = t || ""; };
    $d("kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
    $d("kaEmailClose")?.addEventListener("click", () => forceCloseDrawer());

    const finished = async (message) => {
      forceCloseDrawer();
      showToast(message);
      await triggerRefresh();
      await runPrimaryAction(accountId, "open-signup", null);
    };

    // Pantau proses selama panel ini masih tampil; prosesnya sendiri berjalan di latar.
    const token = Symbol("email-watch");
    ui.emailWatch = token;
    const alive = () => ui.emailWatch === token && dlg.open && dlg.contains(msg);
    const setRunning = (on) => {
      const run = $d("kaEmailRun");
      const stop = $d("kaEmailStop");
      if (run) run.disabled = on;
      if (stop) stop.hidden = !on;
    };
    const watch = async () => {
      let wasRunning = false;
      while (alive()) {
        const st = await api.emailChange.status(accountId).catch(() => null);
        if (!alive()) return;
        if (st?.message) say(st.message);
        setRunning(Boolean(st?.running));
        if (wasRunning && st?.done) return finished(st.message);
        if (!st?.running) return;
        wasRunning = true;
        await new Promise((r) => setTimeout(r, 1500));
      }
    };
    const runAuto = async () => {
      setRunning(true);
      say("Membuka Chrome…");
      const res = await api.emailChange
        .auto(accountId, { autoDelete: ui.emailAutoDelete?.[accountId] === true })
        .catch(() => null);
      if (!res?.ok) {
        setRunning(false);
        return say(res?.message || "Gagal memulai proses otomatis.");
      }
      void watch();
    };

    $d("kaEmailAutoDelete")?.addEventListener("change", (e) => {
      (ui.emailAutoDelete ||= {})[accountId] = e.target.checked;
    });

    $d("kaEmailForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      btn.disabled = true;
      say("Membuka Chrome…");
      const res = await api.emailChange.start(accountId, $d("kaEmailNew").value).catch(() => null);
      if (!res?.ok) {
        btn.disabled = false;
        return say(res?.message || "Gagal memulai.");
      }
      await api.emailChange.auto(accountId, { autoDelete: ui.emailAutoDelete?.[accountId] === true }).catch(() => null);
      await triggerRefresh();
      openEmailDrawer(accountId, triggerEl);
    });

    $d("kaEmailRun")?.addEventListener("click", () => void runAuto());
    $d("kaEmailStop")?.addEventListener("click", async () => {
      await api.emailChange.stop(accountId);
      say("Menghentikan…");
    });

    $d("kaEmailCode")?.addEventListener("click", async () => {
      say("Membaca inbox…");
      let hit = null;
      let res = null;
      for (const address of [next, String(acc.email || "").toLowerCase()]) {
        res = await api.imapOtp?.fetchOtps({ emailFilter: address, limit: 10 }).catch(() => null);
        const found = (res?.items || []).find((m) => m?.otpCode);
        if (found && (!hit || Date.parse(found.date) > Date.parse(hit.date))) hit = { ...found, address };
      }
      if (!hit) return say(res?.ok ? "Belum ada kode untuk email lama maupun baru." : res?.message || "Gagal membaca inbox.");
      await navigator.clipboard.writeText(hit.otpCode).catch(() => {});
      say(`Kode ${hit.otpCode} untuk ${hit.address} (${hit.date || "waktu tidak diketahui"}) disalin.`);
    });

    const check = $d("kaEmailVerified");
    check?.addEventListener("change", () => {
      $d("kaEmailManual").disabled = !check.checked;
    });
    $d("kaEmailManual")?.addEventListener("click", async () => {
      const res = await api.emailChange.finish(accountId).catch(() => null);
      if (!res?.ok) return say(res?.message || "Gagal memperbarui akun.");
      await finished(res.message);
    });
    $d("kaEmailCancel")?.addEventListener("click", async () => {
      await api.emailChange.cancel(accountId);
      forceCloseDrawer();
      await triggerRefresh();
    });

    if (next) void Promise.resolve().then(watch);
    if (!dlg.open) dlg.showModal();
  }

  function exportAccountsCsv(list) {
    const rows = Array.isArray(list) && list.length ? list : ui.accounts;
    if (!rows.length) {
      showToast("Tidak ada akun untuk diekspor.");
      return;
    }
    const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Nama", "Email", "Status", "Kategori", "Kode Referral", "Sisa Referral", "Status 48H +1B", "Dibuat"];
    const lines = [header.map(csvEsc).join(",")];
    for (const a of rows) {
      const redeemTxt = a.redeemedAt ? "Diklaim" : "Belum";
      lines.push(
        [
          a.label || "",
          a.email || "",
          normalizeStatus(a.status),
          a.category || "",
          a.referralCode || "",
          Math.max(0, Number(a.referralCount) || 0),
          redeemTxt,
          a.createdAt || "",
        ].map(csvEsc).join(",")
      );
    }
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement("a");
    aEl.href = url;
    aEl.download = `arva-nexmus-accounts-${new Date().toISOString().slice(0, 10)}.csv`;
    aEl.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`${rows.length} akun diekspor ke CSV.`);
  }

  async function runBatchProbe(kind) {
    if (ui.batchBusy) return;
    const ids = [...ui.selectedIds];
    if (!ids.length) return;
    ui.batchBusy = true;
    const root = document.getElementById("accountsPageRoot");
    try {
      for (let i = 0; i < ids.length; i += 1) {
        ui.batchProgress = `${kind === "usage" ? "Cek kuota" : "Deteksi referral"} ${i + 1}/${ids.length}…`;
        if (root) renderBatchBar(root);
        if (kind === "usage") await runUsageProbe(ids[i]);
        else await runReferralProbe(ids[i]);
      }
      showToast(`Selesai memproses ${ids.length} akun terpilih.`);
    } finally {
      ui.batchBusy = false;
      ui.batchProgress = "";
      if (root) {
        syncToolbarState();
        renderBody();
      }
    }
  }

  function openReferralCodesDrawer(triggerEl) {
    const dlg = getDrawerEl();
    if (!dlg) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "referral-codes", onlyActive: true };
    dlg.className = "is-drawer";

    function renderRefModal() {
      const onlyActive = Boolean(ui.drawer?.onlyActive);
      const withCode = ui.accounts.filter((a) => String(a.referralCode || "").trim());
      const list = onlyActive
        ? withCode.filter((a) => (Number(a.referralCount) || 0) > 0)
        : withCode;
      const totalSlots = list.reduce((s, a) => s + Math.max(0, Number(a.referralCount) || 0), 0);

      dlg.innerHTML = `
        <div class="ka-dtop ka-dtop-hero">
          <div>
            <span class="ka-dtop-kicker">REFERRAL MANAGER · OTOMATIS</span>
            <h2 id="kaDrawerTitle">Kode Referral Aktif</h2>
          </div>
          <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel">${ICONS.close}</button>
        </div>
        <div class="ka-dmain">
          <div class="ka-ref-modal-top">
            <div>
              <strong>${list.length} kode</strong> · <span>${totalSlots} total sisa slot</span>
            </div>
            <label class="ka-ref-only-lbl">
              <input type="checkbox" id="kaRefOnlyActiveChk" class="ka-switch-chk" ${onlyActive ? "checked" : ""} />
              <span>Hanya sisa &gt; 0</span>
            </label>
          </div>

          <div class="ka-ref-modal-list">
            ${
              list.length
                ? list
                    .map((a) => {
                      const code = String(a.referralCode || "").trim();
                      const cnt = Math.max(0, Number(a.referralCount) || 0);
                      return `
                        <div class="ka-ref-modal-row">
                          <div style="min-width:0;">
                            <strong>${esc(a.label)}</strong>
                            <small>${esc(a.email || "Email belum diisi")}</small>
                          </div>
                          <div class="ka-ref-modal-right">
                            <code>${esc(code)}</code>
                            <span class="ka-ref-modal-cnt">${cnt} sisa</span>
                            <button type="button" class="ka-btn ka-btn-border" data-ka-modal-copy="${esc(code)}" style="min-height:28px; padding:0 9px; font-size:11.5px;">Salin</button>
                          </div>
                        </div>`;
                    })
                    .join("")
                : `<div class="ka-empty" style="padding:26px 14px;"><h3>Belum ada kode referral aktif</h3><p>Buka akun di Chrome atau klik Deteksi Semua untuk mengambil kode referral otomatis.</p></div>`
            }
          </div>
        </div>
        <div class="ka-dfoot" style="justify-content:space-between;">
          <button type="button" class="ka-btn ka-btn-border" id="kaRefModalScan">Deteksi Semua</button>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="ka-btn ka-btn-border" id="kaRefCopyPair" ${!list.length ? "disabled" : ""}>Salin Email | Kode</button>
            <button type="button" class="ka-btn ka-btn-border" id="kaRefCopyAll" ${!list.length ? "disabled" : ""}>Salin Semua (${list.length})</button>
            <button type="button" class="ka-btn ka-btn-primary" id="kaRefSendRedeem" ${!list.length ? "disabled" : ""}>Kirim ke Redeem &rarr;</button>
          </div>
        </div>
      `;

      dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => forceCloseDrawer());
      dlg.querySelector("#kaRefSendRedeem")?.addEventListener("click", () => {
        const codes = list.map((a) => String(a.referralCode || "").trim()).filter(Boolean);
        openRedeemDrawer({ prefillCodes: codes, targetAccountIds: [...ui.selectedIds] });
      });
      dlg.querySelector("#kaRefOnlyActiveChk")?.addEventListener("change", (e) => {
        ui.drawer.onlyActive = e.target.checked;
        renderRefModal();
      });
      dlg.querySelectorAll("[data-ka-modal-copy]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(btn.dataset.kaModalCopy || "");
            showToast(`Kode "${btn.dataset.kaModalCopy}" disalin.`);
          } catch {
            showToast("Gagal menyalin kode.");
          }
        });
      });
      dlg.querySelector("#kaRefCopyAll")?.addEventListener("click", async () => {
        const text = list.map((a) => String(a.referralCode || "").trim()).join("\n");
        try {
          await navigator.clipboard.writeText(text);
          showToast(`${list.length} kode referral disalin.`);
        } catch {
          showToast("Gagal menyalin kode.");
        }
      });
      dlg.querySelector("#kaRefCopyPair")?.addEventListener("click", async () => {
        const text = list.map((a) => `${a.email || a.label} | ${String(a.referralCode || "").trim()}`).join("\n");
        try {
          await navigator.clipboard.writeText(text);
          showToast(`${list.length} baris Email | Kode disalin.`);
        } catch {
          showToast("Gagal menyalin.");
        }
      });
      dlg.querySelector("#kaRefModalScan")?.addEventListener("click", async () => {
        await runReferralProbeAll();
        renderRefModal();
      });
    }

    renderRefModal();
    if (!dlg.open) dlg.showModal();
  }

  function generateStrongPassword(len = 16) {
    const sets = [
      "ABCDEFGHJKLMNPQRSTUVWXYZ",
      "abcdefghijkmnopqrstuvwxyz",
      "23456789",
      "!@#$%^&*-_",
    ];
    const all = sets.join("");
    const buf = new Uint32Array(Math.max(12, len));
    crypto.getRandomValues(buf);
    const chars = sets.map((s, idx) => s[buf[idx] % s.length]);
    for (let i = chars.length; i < buf.length; i += 1) {
      chars.push(all[buf[i] % all.length]);
    }
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = buf[i] % (i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  }

  async function runRestoreLogin(accountList) {
    const api = getApi();
    const list = Array.isArray(accountList) ? accountList.filter(Boolean) : [];
    if (!api?.chrome?.restoreLogin || !list.length) return;
    if (ui.batchBusy) {
      showToast("Proses massal lain sedang berjalan. Tunggu sebentar.");
      return;
    }

    ui.batchBusy = true;
    let okCount = 0;
    let captchaCount = 0;
    let failCount = 0;
    let lastMsg = "";
    try {
      for (let i = 0; i < list.length; i += 1) {
        const acc = list[i];
        ui.batchProgress = `Pulihkan Login ${i + 1}/${list.length}: ${acc.label} (PW+2FA → IMAP OTP)…`;
        renderBatchBar(ui.root);
        try {
          const res = await api.chrome.restoreLogin(acc.id);
          if (Array.isArray(res?.accounts)) ui.accounts = res.accounts;
          lastMsg = res?.message || "";
          if (res?.ok) okCount += 1;
          else if (res?.stage === "captcha") captchaCount += 1;
          else failCount += 1;
        } catch (err) {
          failCount += 1;
          lastMsg = String(err?.message || err);
        }
      }
      if (list.length === 1 && lastMsg) {
        showToast(lastMsg);
      } else {
        showToast(
          `Pulihkan Login selesai: ${okCount} aktif` +
            (captchaCount ? `, ${captchaCount} butuh CAPTCHA di Chrome` : "") +
            (failCount ? `, ${failCount} butuh cek manual` : "") +
            "."
        );
      }
      await triggerRefresh();
    } finally {
      ui.batchBusy = false;
      ui.batchProgress = "";
      renderBatchBar(ui.root);
      renderBody();
    }
  }

  function openRedeemDrawer({ prefillCodes = [], targetAccountIds = [], triggerEl = null } = {}) {
    const dlg = getDrawerEl();
    if (!dlg) return;
    closePopover(false);
    ui.lastFocusEl = triggerEl || document.activeElement;

    const isEligible48h = (a) => {
      const ms = Date.parse(a?.createdAt || "");
      return Number.isFinite(ms) && Date.now() - ms <= 48 * 3600 * 1000 && !a.redeemBonusClaimed;
    };

    const initialTargets = new Set(
      (targetAccountIds.length ? targetAccountIds : ui.accounts.filter(isEligible48h).map((a) => a.id)).filter((id) =>
        ui.accounts.some((a) => a.id === id)
      )
    );

    const activeCodesAuto = ui.accounts
      .filter((a) => String(a.referralCode || "").trim() && (Number(a.referralCount) || 0) > 0)
      .map((a) => String(a.referralCode || "").trim());
    const initialCodesText = (prefillCodes.length ? prefillCodes : activeCodesAuto).join("\n");

    const state = {
      targets: initialTargets,
      codesText: initialCodesText,
      maxUsesPerCode: 3,
      skipIfAlready1B: true,
      skipIfExpired48h: true,
      running: false,
      logs: [],
      codeStats: [],
    };

    ui.drawer = { mode: "redeem-bonus", state };
    dlg.className = "is-drawer";

    function parseCodes() {
      return state.codesText
        .split(/\r?\n|,|;/)
        .map((s) => s.trim().toUpperCase())
        .filter((s) => s.length >= 4)
        .filter((v, idx, arr) => arr.indexOf(v) === idx);
    }

    function renderRedeem() {
      const codes = parseCodes();
      const targetList = ui.accounts.filter((a) => state.targets.has(a.id));
      const eligibleCount = ui.accounts.filter(isEligible48h).length;

      dlg.innerHTML = `
        <div class="ka-dtop ka-dtop-hero">
          <div>
            <span class="ka-dtop-kicker">REDEEM +1B TOKEN · SMART GUARD 48 JAM</span>
            <h2 id="kaDrawerTitle">Redeem Kode Teman (+1B Token)</h2>
          </div>
          <button type="button" class="ka-btn ka-btn-square ka-dtop-close" id="kaCloseBtn" aria-label="Tutup panel" ${state.running ? "disabled" : ""}>${ICONS.close}</button>
        </div>
        <div class="ka-dmain">
          <div class="ka-field">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span>Akun target (${targetList.length} dipilih)</span>
              <div style="display:flex; gap:6px;">
                <button type="button" class="ka-btn ka-btn-border" id="kaRedeemPick48h" style="min-height:26px; padding:0 9px; font-size:11.5px;" ${state.running ? "disabled" : ""}>Pilih &lt; 48 jam (${eligibleCount})</button>
                <button type="button" class="ka-btn ka-btn-border" id="kaRedeemPickAll" style="min-height:26px; padding:0 9px; font-size:11.5px;" ${state.running ? "disabled" : ""}>Semua</button>
              </div>
            </div>
            <div style="max-height:145px; overflow:auto; border:1px solid var(--ka-border); border-radius:10px; padding:6px 8px; display:flex; flex-direction:column; gap:4px; background:var(--ka-surface-2, rgba(15,23,42,0.03));">
              ${
                ui.accounts.length
                  ? ui.accounts
                      .map((a) => {
                        const checked = state.targets.has(a.id);
                        const ms = Date.parse(a.createdAt || "");
                        const hrsLeft = Number.isFinite(ms) ? Math.max(0, Math.floor((48 * 3600 * 1000 - (Date.now() - ms)) / 3600000)) : null;
                        const tag = a.redeemBonusClaimed
                          ? `<span style="font-size:11px; color:#10b981; font-weight:600;">Sudah +1B</span>`
                          : hrsLeft === 0
                            ? `<span style="font-size:11px; color:#ef4444;">&gt;48 jam</span>`
                            : hrsLeft !== null
                              ? `<span style="font-size:11px; color:var(--ka-sub);">Sisa ${hrsLeft}j</span>`
                              : "";
                        return `
                          <label style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:4px 4px; font-size:12.5px; cursor:pointer;">
                            <span style="display:flex; align-items:center; gap:8px; min-width:0;">
                              <input type="checkbox" data-ka-rd-acc="${esc(a.id)}" ${checked ? "checked" : ""} ${state.running ? "disabled" : ""} />
                              <strong style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(a.label)}</strong>
                              <small style="color:var(--ka-sub); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(a.email || "")}</small>
                            </span>
                            ${tag}
                          </label>`;
                      })
                      .join("")
                  : `<span style="font-size:12px; color:var(--ka-sub); padding:6px;">Belum ada akun terdaftar.</span>`
              }
            </div>
          </div>

          <label class="ka-field">
            Daftar Kode Referral (1 kode per baris)
            <textarea id="kaRedeemCodesInput" class="ka-input" rows="3" placeholder="Contoh:&#10;BSH884&#10;MUSE-7K4P-92QW" ${state.running ? "disabled" : ""}>${esc(state.codesText)}</textarea>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:4px; font-size:11.5px; color:var(--ka-sub);">
              <span>${codes.length} kode siap dipakai</span>
              <label style="display:flex; align-items:center; gap:6px;">
                <span>Maks. pakai per kode:</span>
                <input id="kaRedeemMaxUses" type="number" min="1" max="10" value="${state.maxUsesPerCode}" class="ka-input" style="width:58px; min-height:26px; padding:2px 6px; text-align:center;" ${state.running ? "disabled" : ""} />
              </label>
            </div>
          </label>

          <label class="ka-toggle-row">
            <div>
              <strong>Lewati akun yang sudah punya 1B+ token</strong>
              <small>Smart Guard agar jatah kode referral tidak terbuang sia-sia.</small>
            </div>
            <input type="checkbox" id="kaRedeemSkip1B" class="ka-switch-chk" ${state.skipIfAlready1B ? "checked" : ""} ${state.running ? "disabled" : ""} />
          </label>

          <label class="ka-toggle-row">
            <div>
              <strong>Lewati akun yang sudah lewat 48 jam</strong>
              <small>Muse hanya mengizinkan redeem kode teman dalam 48 jam pertama.</small>
            </div>
            <input type="checkbox" id="kaRedeemSkip48h" class="ka-switch-chk" ${state.skipIfExpired48h ? "checked" : ""} ${state.running ? "disabled" : ""} />
          </label>

          ${
            state.codeStats.length || state.logs.length
              ? `<div style="margin-top:10px; border:1px solid var(--ka-border); border-radius:10px; padding:10px; background:var(--ka-surface-2, rgba(15,23,42,0.03));">
                  <strong style="display:block; font-size:12px; margin-bottom:6px;">Status Live Redeem</strong>
                  ${
                    state.codeStats.length
                      ? `<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                          ${state.codeStats
                            .map(
                              (c) =>
                                `<span style="font-size:11.5px; padding:2px 8px; border-radius:999px; border:1px solid var(--ka-border); font-family:monospace;">${esc(c.code)} · ${c.used}/${c.max}</span>`
                            )
                            .join("")}
                        </div>`
                      : ""
                  }
                  <div style="max-height:150px; overflow:auto; display:flex; flex-direction:column; gap:4px; font-size:12px;">
                    ${state.logs
                      .map((l) => {
                        const col = l.kind === "ok" ? "#10b981" : l.kind === "skip" ? "#f59e0b" : "#ef4444";
                        return `<div style="color:${col};">${esc(l.text)}</div>`;
                      })
                      .join("")}
                  </div>
                </div>`
              : ""
          }
        </div>
        <div class="ka-dfoot" style="justify-content:space-between;">
          <button type="button" class="ka-btn ka-btn-border" id="kaRedeemCancel" ${state.running ? "disabled" : ""}>Tutup</button>
          <button type="button" class="ka-btn ka-btn-primary" id="kaRedeemStartBtn" ${state.running || !targetList.length || !codes.length ? "disabled" : ""}>
            ${state.running ? "Menjalankan Redeem…" : `Mulai Redeem (${targetList.length} akun)`}
          </button>
        </div>
      `;

      dlg.querySelector("#kaCloseBtn")?.addEventListener("click", () => !state.running && forceCloseDrawer());
      dlg.querySelector("#kaRedeemCancel")?.addEventListener("click", () => !state.running && forceCloseDrawer());
      dlg.querySelector("#kaRedeemPick48h")?.addEventListener("click", () => {
        state.targets = new Set(ui.accounts.filter(isEligible48h).map((a) => a.id));
        renderRedeem();
      });
      dlg.querySelector("#kaRedeemPickAll")?.addEventListener("click", () => {
        state.targets = new Set(ui.accounts.map((a) => a.id));
        renderRedeem();
      });
      dlg.querySelectorAll("[data-ka-rd-acc]").forEach((chk) => {
        chk.addEventListener("change", (e) => {
          const id = e.target.dataset.kaRdAcc;
          if (e.target.checked) state.targets.add(id);
          else state.targets.delete(id);
          renderRedeem();
        });
      });
      dlg.querySelector("#kaRedeemCodesInput")?.addEventListener("input", (e) => {
        state.codesText = e.target.value;
        const btn = dlg.querySelector("#kaRedeemStartBtn");
        if (btn) btn.disabled = state.running || !state.targets.size || !parseCodes().length;
      });
      dlg.querySelector("#kaRedeemMaxUses")?.addEventListener("change", (e) => {
        state.maxUsesPerCode = Math.max(1, Math.min(10, Number(e.target.value) || 3));
      });
      dlg.querySelector("#kaRedeemSkip1B")?.addEventListener("change", (e) => {
        state.skipIfAlready1B = e.target.checked;
      });
      dlg.querySelector("#kaRedeemSkip48h")?.addEventListener("change", (e) => {
        state.skipIfExpired48h = e.target.checked;
      });

      dlg.querySelector("#kaRedeemStartBtn")?.addEventListener("click", async () => {
        const api = getApi();
        if (!api?.chrome?.redeemInviteCode || state.running) return;
        const activeCodes = parseCodes().map((code) => ({ code, used: 0, max: state.maxUsesPerCode }));
        const targets = ui.accounts.filter((a) => state.targets.has(a.id));
        if (!activeCodes.length || !targets.length) return;

        state.running = true;
        state.codeStats = activeCodes;
        state.logs = [];
        renderRedeem();

        let okCnt = 0;
        let skipCnt = 0;
        let failCnt = 0;

        try {
          for (const acc of targets) {
            const slot = activeCodes.find((c) => c.used < c.max);
            if (!slot) {
              state.logs.push({ kind: "skip", text: `${acc.label}: Dilewati (semua jatah kode sudah terpakai).` });
              skipCnt += 1;
              renderRedeem();
              break;
            }
            state.logs.push({ kind: "skip", text: `${acc.label}: Memproses kode ${slot.code}…` });
            renderRedeem();

            const res = await api.chrome.redeemInviteCode({
              accountId: acc.id,
              code: slot.code,
              skipIfAlready1B: state.skipIfAlready1B,
              skipIfExpired48h: state.skipIfExpired48h,
            });
            if (Array.isArray(res?.accounts)) ui.accounts = res.accounts;

            state.logs.pop();
            if (res?.ok) {
              slot.used += 1;
              okCnt += 1;
              state.logs.push({ kind: "ok", text: `✓ ${res.message || `${acc.label}: Berhasil (+1B)`}` });
            } else if (res?.skipped) {
              skipCnt += 1;
              state.logs.push({ kind: "skip", text: `• ${res.message || `${acc.label}: Dilewati`}` });
            } else {
              failCnt += 1;
              if (res?.reason === "invalid_or_exhausted") slot.used = slot.max;
              state.logs.push({ kind: "err", text: `✕ ${res?.message || `${acc.label}: Gagal`}` });
            }
            renderRedeem();
          }
          showToast(`Batch Redeem selesai: ${okCnt} berhasil, ${skipCnt} dilewati, ${failCnt} gagal.`);
          await triggerRefresh();
        } finally {
          state.running = false;
          renderRedeem();
        }
      });
    }

    renderRedeem();
    if (!dlg.open) dlg.showModal();
  }

  async function runReferralProbe(accountId) {
    const api = getApi();
    if (!api || typeof api.probeAccountReferral !== "function") return;
    if (ui.refProbingIds.has(accountId)) return;

    ui.refProbingIds.add(accountId);
    renderBody();
    try {
      const res = await api.probeAccountReferral(accountId, { force: true });
      if (Array.isArray(res?.accounts)) {
        ui.accounts = res.accounts;
      }
      if (res?.message) showToast(res.message);
      await triggerRefresh();
    } catch (err) {
      showToast(String(err?.message || "Gagal mendeteksi referral otomatis."));
    } finally {
      ui.refProbingIds.delete(accountId);
      syncToolbarState();
      renderBody();
    }
  }

  async function runReferralProbeAll() {
    if (ui.refProbingAll) return;
    const targets = ui.accounts.filter((a) => normalizeStatus(a.status) === "ready" || ui.chromeMap.has(a.id));
    if (!targets.length) {
      showToast("Belum ada akun aktif untuk dideteksi.");
      return;
    }
    ui.refProbingAll = true;
    syncToolbarState();
    try {
      for (const acc of targets) {
        await runReferralProbe(acc.id);
      }
    } finally {
      ui.refProbingAll = false;
      syncToolbarState();
      renderBody();
    }
  }

  async function runUsageProbe(accountId) {
    const api = getApi();
    if (!api || typeof api.probeAccountUsage !== "function") return;
    if (ui.usageProbingIds.has(accountId)) return;
    if (!ui.proxyOn) {
      showToast("Hubungkan koneksi VPS terlebih dahulu sebelum cek kuota.");
      return;
    }

    ui.usageProbingIds.add(accountId);
    ui.usageErrorsById.delete(accountId);
    renderBody();
    if (ui.drawer?.mode === "vm" && ui.drawer.accountId === accountId) {
      renderVmDrawerContent();
    }

    try {
      const res = await api.probeAccountUsage(accountId, { force: true });
      if (res?.ok === false) {
        ui.usageErrorsById.set(accountId, res.message || "Gagal membaca sisa kuota akun ini.");
      } else {
        ui.usageErrorsById.delete(accountId);
        if (Array.isArray(res?.accounts)) {
          ui.accounts = res.accounts;
        }
        if (res?.message) showToast(res.message);
        await triggerRefresh();
      }
    } catch (err) {
      ui.usageErrorsById.set(accountId, String(err?.message || "Gagal membaca sisa kuota akun ini."));
    } finally {
      ui.usageProbingIds.delete(accountId);
      renderBody();
      if (ui.drawer?.mode === "vm" && ui.drawer.accountId === accountId) {
        renderVmDrawerContent();
      }
    }
  }

  /* ==================== CONFIRMATION MODAL ==================== */
  function openConfirmModal({ title, desc, impact, confirmLabel, danger, triggerEl, onConfirm }) {
    const dlg = getDrawerEl();
    if (!dlg) return;

    ui.lastFocusEl = triggerEl || document.activeElement;
    ui.drawer = { mode: "confirm", busy: false };

    dlg.className = "is-modal";
    dlg.innerHTML = `
      <div class="ka-dtop">
        <h2 id="kaDrawerTitle">${esc(title)}</h2>
        <button type="button" class="ka-btn ka-btn-square" id="kaCloseBtn" aria-label="Tutup dialog">${ICONS.close}</button>
      </div>
      <div class="ka-dmain" style="padding-top:10px; padding-bottom:14px;">
        <p style="margin:0; font-size:13.5px; font-weight:600; color:var(--ka-fg);">${esc(desc)}</p>
        <div class="ka-impact-box">${esc(impact)}</div>
        <div id="kaConfirmErr" class="ka-err" role="alert" aria-live="polite"></div>
      </div>
      <div class="ka-dfoot">
        <button type="button" class="ka-btn ka-btn-border" id="kaConfirmCancel">Batal</button>
        <button type="button" class="ka-btn ${danger ? "ka-btn-danger-solid" : "ka-btn-primary"}" id="kaConfirmOk">${esc(confirmLabel)}</button>
      </div>
    `;

    const cancelBtn = dlg.querySelector("#kaConfirmCancel");
    const okBtn = dlg.querySelector("#kaConfirmOk");
    const closeBtn = dlg.querySelector("#kaCloseBtn");

    cancelBtn?.addEventListener("click", () => forceCloseDrawer());
    closeBtn?.addEventListener("click", () => forceCloseDrawer());
    okBtn?.addEventListener("click", async () => {
      if (!ui.drawer || ui.drawer.busy) return;
      ui.drawer.busy = true;
      okBtn.disabled = true;
      okBtn.textContent = "Memproses…";
      try {
        await onConfirm();
        forceCloseDrawer();
      } catch (err) {
        if (ui.drawer) ui.drawer.busy = false;
        okBtn.disabled = false;
        okBtn.textContent = confirmLabel;
        const errEl = dlg.querySelector("#kaConfirmErr");
        if (errEl) errEl.textContent = String(err?.message || "Tindakan gagal dijalankan.");
      }
    });

    dlg.showModal();
    // Initial focus MUST be on Batal for destructive/confirm actions
    setTimeout(() => cancelBtn?.focus(), 20);
  }

  /* ==================== GLOBAL BINDINGS ==================== */
  function bindGlobalHandlers() {
    document.getElementById("kaAddAccountBtn")?.addEventListener("click", (e) => {
      openCreateDrawer(e.currentTarget);
    });

    document.getElementById("kaGlobalMoreBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (ui.activePopover && ui.activePopover.type === "global") {
        closePopover(false);
      } else {
        openGlobalPopover(btn);
      }
    });

    document.getElementById("kaPop")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pop-act]");
      if (!btn) return;
      void handlePopoverAction(btn.dataset.popAct);
    });

    document.addEventListener("click", (e) => {
      if (!ui.activePopover) return;
      const pop = getPopEl();
      if (pop && !pop.contains(e.target) && e.target !== ui.activePopover.anchorEl) {
        closePopover(false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && ui.activePopover) {
        e.preventDefault();
        closePopover(true);
      }
    });

    window.addEventListener("resize", () => {
      if (ui.activePopover) closePopover(false);
    });
    window.addEventListener(
      "scroll",
      () => {
        if (ui.activePopover) closePopover(false);
      },
      true
    );

    const dlg = getDrawerEl();
    if (dlg) {
      dlg.addEventListener("cancel", (e) => {
        e.preventDefault();
        requestCloseDrawer();
      });
      dlg.addEventListener("click", (e) => {
        if (e.target === dlg) {
          requestCloseDrawer();
        }
      });
    }
  }

  /* ==================== PUBLIC HOOKS FOR app.js ==================== */
  window.__arvaAccountsRender = function renderFromAppState(d) {
    if (!d) return;
    ui.accounts = Array.isArray(d.accounts) ? d.accounts : [];
    ui.vpsProfiles = Array.isArray(d.vpsProfiles) ? d.vpsProfiles : [];
    ui.openSet = new Set(Array.isArray(d.museWindowsOpen) ? d.museWindowsOpen : []);
    ui.workingSet = new Set(Array.isArray(d.busyAccountIds) ? d.busyAccountIds : []);
    ui.proxyOn = Boolean(d.proxyOn);
    ui.chromeMap = new Map((Array.isArray(d.chromeSessions) ? d.chromeSessions : []).map((s) => [s.accountId, s]));

    if (!ensureShell()) return;
    syncToolbarState();
    renderBody();

    // If VM drawer is open, refresh its data live without losing account binding
    if (ui.drawer?.mode === "vm") {
      renderVmDrawerContent();
    }
    if (ui.drawer?.mode === "chrome") {
      renderChromeDrawerContent();
    }
  };

  window.__arvaOnShowAccounts = function onShowAccounts() {
    ensureShell();
    syncToolbarState();
    renderBody();
  };

  document.addEventListener("DOMContentLoaded", () => {
    ensureShell();
    bindGlobalHandlers();
  });
})();
