/* =====================================================================
   ARVA NEXMUS — PREMIUM MODERN SAAS WORKSPACE CLIENT
   Single source of truth: BRAND_GUIDELINES.md v1.0
   ===================================================================== */

const PAGE_META = {
  "my-licenses": {
    title: "Produk & Lisensi Saya",
    subtitle: "Lihat kunci lisensi aktif, perangkat terdaftar, dan unduh aplikasi resmi",
  },
  "buy-license": {
    title: "Beli Lisensi Lifetime",
    subtitle: "Rp 149.000 per lisensi (+Rp 50.000 opsional untuk Smartphone Android) · termasuk 7 Bonus",
  },
  bonuses: {
    title: "Bonus Eksklusif Member",
    subtitle: "7 panduan & formula praktis khusus pemilik lisensi aktif Arva Nexmus",
  },
  "admin-orders": {
    title: "Pesanan Masuk",
    subtitle: "Tinjau pembayaran masuk, cocokkan tagihan, dan terbitkan lisensi pelanggan",
  },
  "admin-portal": {
    title: "Pengaturan Portal",
    subtitle: "Kelola tujuan pembayaran, Login Google, email pemulihan, dan video demo",
  },
  overview: {
    title: "Ringkasan",
    subtitle: "Kelola lebih mudah, dalam satu tempat.",
  },
  accounts: {
    title: "Kelola Akun",
    subtitle: "Cari, saring, dan kelola daftar akun milik Anda secara terstruktur",
  },
  connection: {
    title: "Pengaturan Koneksi",
    subtitle: "Kelola profil server, autentikasi, dan pemeriksaan koneksi",
  },
  activity: {
    title: "Aktivitas",
    subtitle: "Timeline riwayat tindakan aktual yang tercatat oleh sistem",
  },
  backup: {
    title: "Cadangan Data",
    subtitle: "Ekspor dan pulihkan data workspace tanpa kredensial sensitif",
  },
  install: {
    title: "Pasang Aplikasi",
    subtitle: "Pasang Arva Nexmus di ponsel Android atau iPhone tanpa Play Store",
  },
  settings: {
    title: "Pengaturan",
    subtitle: "Tampilan, keamanan login, informasi sistem, dan manajemen pengguna",
  },
};

const STATUS_META = {
  ready: { label: "Siap Pakai", cls: "badge-success" },
  registering: { label: "Sedang Daftar", cls: "badge-warning" },
  draft: { label: "Draft", cls: "badge-neutral" },
  blocked: { label: "Diblokir", cls: "badge-error" },
};

const CAT_META = {
  account: "Akun",
  connection: "Koneksi",
  backup: "Cadangan",
  system: "Sistem",
};

const PAGE_SIZE = 10;

const state = {
  page: "overview",
  settingsTab: "appearance",
  data: null,
  activities: [],
  // Accounts state
  accSearch: "",
  accStatus: "all",
  accView: localStorage.getItem("tm_acc_view") || "table",
  accPage: 1,
  // Activity filters
  actSearch: "",
  actCategory: "all",
  actDate: "all",
  // Restore preview payload
  pendingRestore: null,
  // PWA & Modals
  deferredPrompt: null,
  promptResolver: null,
  confirmResolver: null,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getInitials(name) {
  const parts = String(name || "A").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "A";
}

function formatDate(iso) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

function toast(message, type = "info") {
  const container = $("toastContainer");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add("toast-out");
    setTimeout(() => el.remove(), 180);
  }, 3400);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (res.status === 401) {
    window.location.href = "/login";
    throw new Error("Sesi berakhir. Mengarahkan ke halaman login...");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok && json.ok !== false) {
    throw new Error(json.message || `Permintaan gagal (${res.status})`);
  }
  return json;
}

// ==================== THEME & SIDEBAR ====================

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("tm_theme", next);

  const isDark = next === "dark";
  $("iconSun").classList.toggle("hidden", !isDark);
  $("iconMoon").classList.toggle("hidden", isDark);
  $("metaThemeColor")?.setAttribute("content", isDark ? "#0B1120" : "#0B1120");

  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.setTheme === next);
  });
}

function applySidebarMode(mode) {
  const collapsed = mode === "collapsed";
  $("appShell").classList.toggle("sidebar-collapsed", collapsed);
  localStorage.setItem("tm_sidebar", collapsed ? "collapsed" : "expanded");
  document.querySelectorAll("[data-set-sidebar]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.setSidebar === (collapsed ? "collapsed" : "expanded"));
  });
}

function openMobileDrawer() {
  $("sidebar").classList.add("drawer-open");
  $("drawerBackdrop").classList.remove("hidden");
  document.body.classList.add("no-scroll");
}

function closeMobileDrawer() {
  $("sidebar").classList.remove("drawer-open");
  $("drawerBackdrop").classList.add("hidden");
  document.body.classList.remove("no-scroll");
}

// ==================== NAVIGATION & TABS ====================

function setSettingsTab(tab) {
  if ((tab === "users" || tab === "licenses") && state.data?.currentUser?.role !== "admin") {
    tab = "appearance";
  }
  state.settingsTab = tab;
  document.querySelectorAll(".settings-tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.settingsTab === tab);
  });
  document.querySelectorAll(".settings-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `settings-panel-${tab}`);
  });
  if (tab === "users" && state.data?.currentUser?.role === "admin") {
    void loadAdminUsers();
  }
  if (tab === "licenses" && state.data?.currentUser?.role === "admin") {
    void loadAdminLicenses();
  }
}

function navigate(page, opts = {}) {
  if (!PAGE_META[page]) page = "overview";
  // Guard unsaved changes on Pengaturan Portal
  if (
    state.page === "admin-portal" &&
    page !== "admin-portal" &&
    typeof window.__arvaAdminCanLeavePortal === "function" &&
    !window.__arvaAdminCanLeavePortal()
  ) {
    return;
  }
  const access = window.__arvaMemberAccess;
  if (access?.restricted && !access.allowedPages.includes(page)) {
    page = "my-licenses";
    if (!opts.silent) {
      toast("Selesaikan pembayaran dan aktifkan lisensi untuk membuka menu lainnya.", "info");
    }
  }
  // Protect admin-only pages from non-admin hash navigation
  const isAdmin = state.data?.currentUser?.role === "admin";
  if ((page === "admin-orders" || page === "admin-portal") && state.data?.currentUser && !isAdmin) {
    page = "my-licenses";
  }

  state.page = page;
  if (window.location.hash !== `#${page}`) {
    history.replaceState(null, "", `#${page}`);
  }

  $("pageTitle").textContent = PAGE_META[page].title;
  $("pageSubtitle").textContent = PAGE_META[page].subtitle;

  document.querySelectorAll(".page").forEach((sec) => {
    sec.classList.toggle("active", sec.dataset.page === page);
  });

  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === page);
  });

  // Hide technical connection footer (IP/proxy status) on administrative & transaction pages
  const hideTechFooter = page === "admin-orders" || page === "admin-portal" || !isAdmin;
  $("sidebarFooterConn")?.classList.toggle("hidden", hideTechFooter);

  closeMobileDrawer();
  closeUserDropdown();
  window.scrollTo({ top: 0, behavior: "instant" });

  if (page === "activity" || page === "overview") {
    void loadActivity();
  }
  if (page === "settings") {
    setSettingsTab(opts.settingsTab || state.settingsTab);
  }
  if (page === "admin-orders" && typeof window.__arvaAdminOnShowOrders === "function") {
    window.__arvaAdminOnShowOrders();
  }
  if (page === "admin-portal" && typeof window.__arvaAdminOnShowPortal === "function") {
    window.__arvaAdminOnShowPortal();
  }
}

function closeUserDropdown() {
  $("userDropdown")?.classList.add("hidden");
  $("btnUserMenu")?.setAttribute("aria-expanded", "false");
}

function closeAllActionMenus() {
  document.querySelectorAll(".row-dropdown").forEach((m) => m.classList.add("hidden"));
}

// ==================== DRAWERS & MODALS ====================

function openAccountDrawer(account = null) {
  const isEdit = Boolean(account);
  $("accountDrawerTitle").textContent = isEdit ? "Edit Akun" : "Tambah Akun";
  $("btnSubmitAccountDrawer").textContent = isEdit ? "Simpan Perubahan" : "Simpan Akun";
  $("accFormId").value = isEdit ? account.id : "";
  $("accFormLabel").value = isEdit ? account.label || "" : "";
  $("accFormEmail").value = isEdit ? account.email || "" : "";
  $("accFormStatus").value = isEdit ? account.status || "draft" : "draft";
  $("accFormNotes").value = isEdit ? account.notes || "" : "";
  $("accountDrawerBackdrop").classList.remove("hidden");
  $("accountDrawerBackdrop").setAttribute("aria-hidden", "false");
  setTimeout(() => $("accFormLabel").focus(), 40);
}

function closeAccountDrawer() {
  $("accountDrawerBackdrop").classList.add("hidden");
  $("accountDrawerBackdrop").setAttribute("aria-hidden", "true");
}

function openAddUserDrawer() {
  $("adminAddUserForm").reset();
  $("addUserDrawerBackdrop").classList.remove("hidden");
  $("addUserDrawerBackdrop").setAttribute("aria-hidden", "false");
  setTimeout(() => $("newUserName").focus(), 40);
}

function closeAddUserDrawer() {
  $("addUserDrawerBackdrop").classList.add("hidden");
  $("addUserDrawerBackdrop").setAttribute("aria-hidden", "true");
}

function openPromptModal({ title, desc, placeholder, okLabel }) {
  return new Promise((resolve) => {
    $("promptModalTitle").textContent = title;
    $("promptModalDesc").textContent = desc || "";
    $("promptModalInput").value = "";
    $("promptModalInput").placeholder = placeholder || "";
    $("btnOkPromptModal").textContent = okLabel || "Simpan";
    $("promptModalBackdrop").classList.remove("hidden");
    setTimeout(() => $("promptModalInput").focus(), 40);
    state.promptResolver = resolve;
  });
}

function closePromptModal(val) {
  $("promptModalBackdrop").classList.add("hidden");
  if (state.promptResolver) {
    const fn = state.promptResolver;
    state.promptResolver = null;
    fn(val);
  }
}

function openConfirmModal({ title, desc, okLabel = "Hapus" }) {
  return new Promise((resolve) => {
    $("confirmModalTitle").textContent = title;
    $("confirmModalDesc").textContent = desc;
    $("btnOkConfirm").textContent = okLabel;
    $("confirmModalBackdrop").classList.remove("hidden");
    state.confirmResolver = resolve;
  });
}

function closeConfirmModal(ok) {
  $("confirmModalBackdrop").classList.add("hidden");
  if (state.confirmResolver) {
    const fn = state.confirmResolver;
    state.confirmResolver = null;
    fn(Boolean(ok));
  }
}

// ==================== RENDERERS ====================

function renderBadge(status) {
  const m = STATUS_META[status] || STATUS_META.draft;
  return `<span class="badge ${m.cls}">${escapeHtml(m.label)}</span>`;
}

function renderUserIdentity(data) {
  const u = data.currentUser;
  if (!u) return;
  const roleLabel = u.role === "admin" ? "Administrator" : "Pengguna";
  $("headerUserAvatar").textContent = getInitials(u.name || u.username);
  $("headerUserName").textContent = u.name || u.username;
  $("headerUserRole").textContent = roleLabel;
  $("dropUserName").textContent = u.name || u.username;
  $("dropUserHandle").textContent = `@${u.username} · ${roleLabel}`;
  $("sysCurrentUser").textContent = `${u.name || u.username} (@${u.username}) · ${roleLabel}`;
  $("tabBtnAdminUsers").classList.toggle("hidden", u.role !== "admin");
  $("tabBtnAdminLicenses")?.classList.toggle("hidden", u.role !== "admin");
}

function renderConnectionIndicators(data) {
  const on = Boolean(data.proxyOn);
  const statusText = on ? "Terhubung" : "Tidak Terhubung";
  const profileName = data.vpsHeader?.name || "Profil utama";
  const serverIp = data.vpsHeader?.vpsIp && data.vpsHeader.vpsIp !== "—" ? data.vpsHeader.vpsIp : "";

  $("sidebarStatusDot").classList.toggle("on", on);
  $("navConnectionDot").classList.toggle("on", on);
  $("sidebarStatusTitle").textContent = statusText;
  $("sidebarProfileName").textContent = serverIp ? `${profileName} · ${serverIp}` : profileName;

  $("kpiConnStatus").textContent = statusText;
  $("kpiConnIcon").className = `kpi-icon ${on ? "success" : "neutral"}`;
  $("kpiConnProfile").textContent = serverIp ? `${profileName} (${serverIp})` : profileName;

  $("connectionBanner").classList.toggle("is-connected", on);
  $("connBannerDot").classList.toggle("on", on);
  $("connBannerStatus").textContent = statusText;
  $("connBannerTitle").textContent = profileName;
  $("connBannerSubtitle").textContent = on
    ? `Koneksi aktif melalui server ${serverIp || "tujuan"}.`
    : serverIp
      ? `Server ${serverIp} siap dihubungkan.`
      : "Alamat server belum diatur. Lengkapi formulir di samping.";

  const btn = $("btnToggleConnection");
  btn.classList.toggle("btn-danger", on);
  btn.classList.toggle("btn-primary", !on);
  $("btnToggleConnectionLabel").textContent = on ? "Putuskan Koneksi" : "Hubungkan";
}

function renderOverview(data) {
  const list = data.accounts || [];
  const total = list.length;
  const ready = list.filter((a) => a.status === "ready").length;
  const registering = list.filter((a) => a.status === "registering").length;
  const draft = list.filter((a) => a.status === "draft").length;
  const blocked = list.filter((a) => a.status === "blocked").length;
  const pending = registering + draft;

  $("kpiTotal").textContent = total;
  $("kpiReady").textContent = ready;
  $("kpiReadyPct").textContent = total > 0 ? `${Math.round((ready / total) * 100)}% dari total akun` : "Belum ada akun";
  $("kpiPending").textContent = pending;
  $("navAccountsCount").textContent = total;

  // Backup counters
  $("backupAccCount").textContent = total;
  $("backupProfCount").textContent = (data.vpsProfiles || []).length;

  // Onboarding checklist: show when no accounts yet
  const hasServer = Boolean(data.profile?.vpsIp && data.profile.vpsIp.trim());
  $("onboardingCard").classList.toggle("hidden", total > 0);
  $("chkStepAccount").classList.toggle("done", total > 0);
  $("chkCircleAccount").textContent = total > 0 ? "✓" : "1";
  $("chkStepConnection").classList.toggle("done", hasServer);
  $("chkCircleConnection").textContent = hasServer ? "✓" : "2";

  // Account Distribution Chart: ONLY render when total > 0 (never empty uninformative chart)
  const distCard = $("distributionCard");
  if (total === 0) {
    distCard.classList.add("hidden");
  } else {
    distCard.classList.remove("hidden");
    const segs = [
      { key: "ready", label: "Siap Pakai", count: ready, color: "#10b981" },
      { key: "registering", label: "Sedang Daftar", count: registering, color: "#f59e0b" },
      { key: "draft", label: "Draft", count: draft, color: "#64748b" },
      { key: "blocked", label: "Diblokir", count: blocked, color: "#ef4444" },
    ];
    $("distBar").innerHTML = segs
      .filter((s) => s.count > 0)
      .map((s) => `<div class="dist-seg ${s.key}" style="width:${(s.count / total) * 100}%"></div>`)
      .join("");
    $("distLegend").innerHTML = segs
      .map(
        (s) => `
        <span class="dist-legend-item">
          <span class="dist-swatch" style="background:${s.color}"></span>
          <span>${s.label}: <strong>${s.count}</strong></span>
        </span>`
      )
      .join("");
  }

  // Recent accounts
  const recentBox = $("overviewRecentList");
  const recent = list.slice(0, 5);
  if (!recent.length) {
    recentBox.innerHTML = `<p class="body-muted" style="padding:12px 0;">Belum ada akun. Klik <strong>Tambah Akun</strong> untuk memulai.</p>`;
  } else {
    recentBox.innerHTML = recent
      .map(
        (a) => `
        <div class="compact-row">
          <div class="compact-row-left">
            <span class="acc-avatar">${escapeHtml(getInitials(a.label))}</span>
            <div class="compact-row-text">
              <strong>${escapeHtml(a.label)}</strong>
              <span>${escapeHtml(a.email || "Email belum diisi")}</span>
            </div>
          </div>
          ${renderBadge(a.status)}
        </div>`
      )
      .join("");
  }
}

function renderOverviewActivities() {
  const box = $("overviewActivityList");
  const items = (state.activities || []).slice(0, 5);
  if (!items.length) {
    box.innerHTML = `<p class="body-muted" style="padding:12px 0;">Belum ada aktivitas tercatat.</p>`;
    return;
  }
  box.innerHTML = items
    .map(
      (it) => `
      <div class="compact-row">
        <div class="compact-row-text">
          <strong>${escapeHtml(it.title)}</strong>
          <span>${escapeHtml(it.detail || formatDate(it.timestamp))}</span>
        </div>
        <span class="cell-muted">${escapeHtml(formatDate(it.timestamp))}</span>
      </div>`
    )
    .join("");
}

function renderAccounts() {
  const all = state.data?.accounts || [];
  const q = state.accSearch.toLowerCase();
  const filtered = all.filter((acc) => {
    if (state.accStatus !== "all" && acc.status !== state.accStatus) return false;
    if (q) {
      const hay = `${acc.label || ""} ${acc.email || ""} ${acc.notes || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.accPage > totalPages) state.accPage = totalPages;
  const start = (state.accPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(start, start + PAGE_SIZE);

  const tableWrap = $("accountsTableWrap");
  const gridView = $("accountsGridView");
  const emptyState = $("accountsEmptyState");
  const pagBar = $("accountsPagination");

  if (!filtered.length) {
    tableWrap.classList.add("hidden");
    gridView.classList.add("hidden");
    pagBar.classList.add("hidden");
    emptyState.classList.remove("hidden");
    $("accountsEmptyTitle").textContent = all.length === 0 ? "Belum ada akun" : "Akun tidak ditemukan";
    $("accountsEmptyDesc").textContent =
      all.length === 0
        ? "Belum ada akun. Tambahkan akun pertama untuk mulai mengelola daftar akun Anda."
        : "Ubah kata kunci pencarian atau filter status untuk melihat akun lain.";
    return;
  }

  emptyState.classList.add("hidden");
  const isMobile = window.innerWidth <= 768;
  const showGrid = isMobile || state.accView === "grid";

  $("btnViewTable").classList.toggle("active", !showGrid);
  $("btnViewGrid").classList.toggle("active", showGrid);
  tableWrap.classList.toggle("hidden", showGrid);
  gridView.classList.toggle("hidden", !showGrid);

  const homeUrl = state.data?.profile?.museHomeUrl || "https://muse.ai/";
  const signupUrl = state.data?.profile?.museSignupUrl || "https://muse.ai/join";
  const openSet = new Set(state.data?.browserRuntime?.openAccountIds || []);

  if (!showGrid) {
    $("accountsTableBody").innerHTML = pageItems
      .map(
        (acc) => `
        <tr>
          <td>
            <div class="cell-with-avatar">
              <span class="acc-avatar">${escapeHtml(getInitials(acc.label))}</span>
              <div>
                <div class="cell-primary">
                  ${escapeHtml(acc.label)}
                  ${openSet.has(acc.id) ? `<span class="badge badge-success" style="margin-left:6px; font-size:10px;">Aktif</span>` : ""}
                </div>
                ${acc.notes ? `<div class="cell-sub">${escapeHtml(acc.notes)}</div>` : ""}
              </div>
            </div>
          </td>
          <td>
            <span>${escapeHtml(acc.email || "—")}</span>
            ${acc.email ? `<button type="button" class="link-btn btn-copy-email" data-email="${escapeHtml(acc.email)}">Salin</button>` : ""}
          </td>
          <td>${renderBadge(acc.status)}</td>
          <td class="cell-muted">${escapeHtml(formatDate(acc.updatedAt || acc.createdAt))}</td>
          <td class="text-right">
            <div style="display:inline-flex; align-items:center; gap:6px;">
              <button type="button" class="btn btn-primary btn-xs btn-open-browser" data-id="${escapeHtml(acc.id)}" data-mode="home">Buka Browser</button>
              <div class="action-menu-wrap">
                <button type="button" class="icon-btn btn-row-menu" data-menu-id="${escapeHtml(acc.id)}" aria-label="Menu tindakan">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="5" r="1" />
                    <circle cx="12" cy="12" r="1" />
                    <circle cx="12" cy="19" r="1" />
                  </svg>
                </button>
                <div class="dropdown-menu row-dropdown hidden" id="rowMenu-${escapeHtml(acc.id)}">
                  <button type="button" class="dropdown-item btn-open-browser" data-id="${escapeHtml(acc.id)}" data-mode="home">Buka Browser Terisolasi</button>
                  <button type="button" class="dropdown-item btn-open-browser" data-id="${escapeHtml(acc.id)}" data-mode="signup">Buka Daftar (Terisolasi)</button>
                  <button type="button" class="dropdown-item btn-edit-acc" data-id="${escapeHtml(acc.id)}">Edit Akun</button>
                  <button type="button" class="dropdown-item btn-reset-session" data-id="${escapeHtml(acc.id)}">Reset Session &amp; Cookie</button>
                  <div class="dropdown-divider"></div>
                  <button type="button" class="dropdown-item danger btn-del-acc" data-id="${escapeHtml(acc.id)}">Hapus Akun</button>
                </div>
              </div>
            </div>
          </td>
        </tr>`
      )
      .join("");
  } else {
    gridView.innerHTML = pageItems
      .map(
        (acc) => `
        <article class="acc-grid-card">
          <div class="acc-grid-top">
            <div class="cell-with-avatar">
              <span class="acc-avatar">${escapeHtml(getInitials(acc.label))}</span>
              <div>
                <div class="cell-primary">
                  ${escapeHtml(acc.label)}
                  ${openSet.has(acc.id) ? `<span class="badge badge-success" style="margin-left:6px; font-size:10px;">Aktif</span>` : ""}
                </div>
                <div class="cell-sub">${escapeHtml(acc.email || "Email belum diisi")}</div>
              </div>
            </div>
            ${renderBadge(acc.status)}
          </div>
          ${acc.notes ? `<p class="body-muted">${escapeHtml(acc.notes)}</p>` : ""}
          <div class="acc-grid-actions">
            <button type="button" class="btn btn-primary btn-xs btn-open-browser" data-id="${escapeHtml(acc.id)}" data-mode="home">Buka Browser</button>
            <button type="button" class="btn btn-secondary btn-xs btn-open-browser" data-id="${escapeHtml(acc.id)}" data-mode="signup">Daftar</button>
            ${acc.email ? `<button type="button" class="btn btn-secondary btn-xs btn-copy-email" data-email="${escapeHtml(acc.email)}">Salin</button>` : ""}
            <button type="button" class="btn btn-secondary btn-xs btn-reset-session" data-id="${escapeHtml(acc.id)}">Reset Session</button>
            <button type="button" class="btn btn-secondary btn-xs btn-edit-acc" data-id="${escapeHtml(acc.id)}">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-xs btn-del-acc" data-id="${escapeHtml(acc.id)}">Hapus</button>
          </div>
        </article>`
      )
      .join("");
  }

  // Pagination
  if (filtered.length > PAGE_SIZE) {
    pagBar.classList.remove("hidden");
    const end = Math.min(start + PAGE_SIZE, filtered.length);
    $("paginationInfo").textContent = `Menampilkan ${start + 1}–${end} dari ${filtered.length} akun`;
    $("btnPrevPage").disabled = state.accPage <= 1;
    $("btnNextPage").disabled = state.accPage >= totalPages;
  } else {
    pagBar.classList.add("hidden");
  }
}

function syncAuthFields() {
  const isKey = $("sshAuth").value === "privateKey";
  $("wrapSshPassword").classList.toggle("hidden", isKey);
  $("wrapPrivateKey").classList.toggle("hidden", !isKey);
  $("wrapKeyPass").classList.toggle("hidden", !isKey);
}

function fillConnectionForm(profile, profilesList, activeId) {
  const sel = $("vpsProfileSelect");
  sel.innerHTML = "";
  (profilesList || []).forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.vpsIp ? `${p.name} (${p.vpsIp})` : p.name;
    if (p.id === activeId) opt.selected = true;
    sel.appendChild(opt);
  });

  if (!profile) return;
  $("vpsProfileName").value = profile.vpsProfileName || "";
  $("vpsIp").value = profile.vpsIp || "";
  $("sshPort").value = profile.sshPort ?? 22;
  $("sshUser").value = profile.sshUser || "root";
  $("sshAuth").value = profile.sshAuth || "password";
  $("sshPassword").value = "";
  $("sshPassword").placeholder = profile.hasSshPassword
    ? "Tersimpan aman — kosongkan jika tidak diubah"
    : "Masukkan password server";
  $("passwordSavedHint").textContent = profile.hasSshPassword ? "Password sudah tersimpan di server." : "";
  $("privateKeyPath").value = profile.privateKeyPath || "";
  $("keyPassphrase").value = "";
  $("passphraseSavedHint").textContent = profile.hasKeyPassphrase ? "Passphrase tersimpan di server." : "";
  $("localPort").value = profile.localPort ?? 1080;
  $("museSignupUrl").value = profile.museSignupUrl || "https://muse.ai/join";
  $("museHomeUrl").value = profile.museHomeUrl || "https://muse.ai/";
  syncAuthFields();
}

function readConnectionForm() {
  return {
    vpsProfileName: $("vpsProfileName").value.trim(),
    vpsIp: $("vpsIp").value.trim(),
    sshPort: Number($("sshPort").value) || 22,
    sshUser: $("sshUser").value.trim() || "root",
    sshAuth: $("sshAuth").value,
    sshPassword: $("sshPassword").value,
    privateKeyPath: $("privateKeyPath").value.trim(),
    keyPassphrase: $("keyPassphrase").value,
    localPort: Number($("localPort").value) || 1080,
    museSignupUrl: $("museSignupUrl").value.trim() || "https://muse.ai/join",
    museHomeUrl: $("museHomeUrl").value.trim() || "https://muse.ai/",
  };
}

function renderActivityTimeline() {
  const q = state.actSearch.toLowerCase();
  const now = Date.now();
  const filtered = (state.activities || []).filter((item) => {
    if (state.actCategory !== "all" && item.category !== state.actCategory) return false;
    if (state.actDate !== "all" && item.timestamp) {
      const diffMs = now - new Date(item.timestamp).getTime();
      const dayMs = 24 * 60 * 60 * 1000;
      if (state.actDate === "today" && diffMs > dayMs) return false;
      if (state.actDate === "7d" && diffMs > 7 * dayMs) return false;
      if (state.actDate === "30d" && diffMs > 30 * dayMs) return false;
    }
    if (q) {
      const hay = `${item.title || ""} ${item.detail || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const list = $("activityTimeline");
  const empty = $("activityEmptyState");
  if (!filtered.length) {
    list.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  list.innerHTML = filtered
    .map(
      (it) => `
      <div class="timeline-item">
        <span class="timeline-dot level-${escapeHtml(it.level || "info")}"></span>
        <button type="button" class="timeline-trigger" aria-expanded="false" data-tl-id="${escapeHtml(it.id)}">
          <div class="timeline-head-main">
            <strong>${escapeHtml(it.title)}</strong>
            <span>${escapeHtml(it.detail || "Klik untuk melihat detail")}</span>
          </div>
          <div class="timeline-head-right">
            <span class="badge badge-neutral">${escapeHtml(CAT_META[it.category] || "Sistem")}</span>
            <span class="cell-muted">${escapeHtml(formatDate(it.timestamp))}</span>
          </div>
        </button>
        <div class="timeline-details hidden" id="tl-detail-${escapeHtml(it.id)}">
          <div><strong>Kategori:</strong> ${escapeHtml(CAT_META[it.category] || "Sistem")}</div>
          <div><strong>Level:</strong> ${escapeHtml(it.level || "info")}</div>
          <div><strong>Waktu:</strong> ${escapeHtml(formatDate(it.timestamp))}</div>
          <div><strong>Keterangan:</strong> ${escapeHtml(it.detail || "—")}</div>
        </div>
      </div>`
    )
    .join("");
}

const OFFICIAL_APP_URL = "https://nexmus.arvakreasidigital.tech";

function isPrivateOrLocalHost(hostname) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  );
}

function renderInstallAndSystem(data) {
  const officialUrl = isPrivateOrLocalHost(window.location.hostname)
    ? OFFICIAL_APP_URL
    : window.location.origin;

  $("lanUrlDesc").textContent =
    "Pindai QR Code atau buka alamat resmi berikut di browser ponsel Anda untuk mengakses dan memasang Arva Nexmus";

  $("lanUrlList").innerHTML = `
      <div class="lan-url-row">
        <code>${escapeHtml(officialUrl)}</code>
        <button type="button" class="btn btn-secondary btn-xs btn-copy-url" data-url="${escapeHtml(officialUrl)}">Salin Alamat</button>
      </div>`;

  // Render QR Code SVG from official URL
  if (typeof window.renderQrSvg === "function") {
    $("installQrBox").innerHTML = window.renderQrSvg(officialUrl, 168);
  }

  const isAdmin = data.currentUser?.role === "admin" && Boolean(data.serverInfo);
  $("sysHostnameRow")?.classList.toggle("hidden", !isAdmin);
  $("sysPortRow")?.classList.toggle("hidden", !isAdmin);
  if (isAdmin) {
    $("sysHostname").textContent = data.serverInfo.hostname || "—";
    $("sysPort").textContent = data.serverInfo.port ? String(data.serverInfo.port) : "—";
  }
}

function initDeviceAwareInstall() {
  const ua = navigator.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);

  const selectDeviceTab = (tab) => {
    $("tabAndroid").classList.toggle("active", tab === "android");
    $("tabIos").classList.toggle("active", tab === "ios");
    $("guideAndroid").classList.toggle("hidden", tab !== "android");
    $("guideIos").classList.toggle("hidden", tab !== "ios");
  };

  if (isIos) {
    selectDeviceTab("ios");
    $("deviceDetectNote").textContent = "Perangkat iOS terdeteksi. Gunakan panduan Safari di bawah untuk menambahkan ke Home Screen.";
  } else if (isAndroid) {
    selectDeviceTab("android");
    $("deviceDetectNote").textContent = "Perangkat Android terdeteksi. Gunakan panduan Chrome / Edge di bawah untuk memasang aplikasi.";
  }

  document.querySelectorAll("[data-device-tab]").forEach((btn) => {
    btn.addEventListener("click", () => selectDeviceTab(btn.dataset.deviceTab));
  });
}

// ==================== ADMIN USERS ====================

async function loadAdminUsers() {
  try {
    const res = await api("/api/admin/users");
    $("btnRegOpen")?.classList.toggle("active", Boolean(res.allowSelfRegister));
    $("btnRegClosed")?.classList.toggle("active", !res.allowSelfRegister);

    const meId = state.data?.currentUser?.id;
    $("adminUsersTableBody").innerHTML = (res.users || [])
      .map(
        (u) => `
        <tr>
          <td>
            <div class="cell-with-avatar">
              <span class="acc-avatar">${escapeHtml(getInitials(u.name || u.username))}</span>
              <span class="cell-primary">${escapeHtml(u.name || u.username)}</span>
            </div>
          </td>
          <td class="cell-muted">@${escapeHtml(u.username)}</td>
          <td><span class="badge ${u.role === "admin" ? "badge-success" : "badge-neutral"}">${u.role === "admin" ? "Admin" : "Pengguna"}</span></td>
          <td class="cell-muted">${escapeHtml(formatDate(u.createdAt))}</td>
          <td class="text-right">
            ${
              u.id === meId
                ? `<span class="cell-muted">Anda</span>`
                : `<button type="button" class="btn btn-danger-ghost btn-xs btn-del-user" data-userid="${escapeHtml(u.id)}" data-username="${escapeHtml(u.username)}">Hapus</button>`
            }
          </td>
        </tr>`
      )
      .join("");
  } catch {
    /* ignore */
  }
}

async function loadAdminLicenses() {
  try {
    const res = await api("/api/admin/licenses");
    const tbody = $("adminLicensesTableBody");
    if (!tbody) return;
    const list = res.licenses || [];
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="cell-muted" style="text-align:center; padding:24px;">Belum ada kunci lisensi. Klik "+ Buat Lisensi" untuk membuat kunci pertama.</td></tr>`;
      return;
    }
    tbody.innerHTML = list
      .map((l) => {
        const used = (l.devices || []).length;
        const devNames = (l.devices || []).map((d) => d.deviceName).join(", ");
        return `
        <tr>
          <td>
            <code style="font-weight:700; color:var(--primary);">${escapeHtml(l.key)}</code>
            <button type="button" class="link-btn btn-copy-url" data-url="${escapeHtml(l.key)}">Salin</button>
          </td>
          <td>
            <div class="cell-primary">${escapeHtml(l.ownerName)}</div>
            ${l.notes ? `<div class="cell-sub">${escapeHtml(l.notes)}</div>` : ""}
          </td>
          <td>
            <strong>${used} / ${l.maxDevices}</strong>
            ${devNames ? `<div class="cell-sub">${escapeHtml(devNames)}</div>` : ""}
          </td>
          <td>
            <span class="badge ${l.active ? "badge-success" : "badge-error"}">${l.active ? "Aktif" : "Nonaktif"}</span>
          </td>
          <td class="text-right">
            <div style="display:inline-flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
              <button type="button" class="btn btn-secondary btn-xs btn-lic-reset" data-id="${escapeHtml(l.id)}">Reset PC</button>
              <button type="button" class="btn btn-secondary btn-xs btn-lic-toggle" data-id="${escapeHtml(l.id)}" data-active="${!l.active}">${l.active ? "Matikan" : "Aktifkan"}</button>
              <button type="button" class="btn btn-danger-ghost btn-xs btn-lic-del" data-id="${escapeHtml(l.id)}" data-key="${escapeHtml(l.key)}">Hapus</button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  } catch {
    /* ignore */
  }
}

// ==================== BACKUP RESTORE PREVIEW ====================

function handleRestoreFile(file) {
  const errBox = $("restoreValidationError");
  const prevBox = $("restorePreviewBox");
  errBox.classList.add("hidden");
  prevBox.classList.add("hidden");
  state.pendingRestore = null;

  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".json")) {
    errBox.textContent = "Format file harus .json dari ekspor Arva Nexmus.";
    errBox.classList.remove("hidden");
    return;
  }

  file
    .text()
    .then((text) => {
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.accounts)) {
        throw new Error("Struktur JSON tidak memiliki daftar akun yang valid.");
      }

      const existing = state.data?.accounts || [];
      const existingKeys = new Set(
        existing.map((a) => `${(a.label || "").toLowerCase()}|${(a.email || "").toLowerCase()}`)
      );

      let newCount = 0;
      let dupCount = 0;
      const previewRows = parsed.accounts.slice(0, 6).map((a) => {
        const key = `${(a.label || "").toLowerCase()}|${(a.email || "").toLowerCase()}`;
        const isDup = existingKeys.has(key);
        return `
          <div class="compact-row" style="background:var(--surface);">
            <div class="compact-row-text">
              <strong>${escapeHtml(a.label || "Tanpa Label")}</strong>
              <span>${escapeHtml(a.email || "—")}</span>
            </div>
            <span class="badge ${isDup ? "badge-neutral" : "badge-success"}">${isDup ? "Sudah ada" : "Baru"}</span>
          </div>`;
      });

      parsed.accounts.forEach((a) => {
        const key = `${(a.label || "").toLowerCase()}|${(a.email || "").toLowerCase()}`;
        if (existingKeys.has(key)) dupCount++;
        else newCount++;
      });

      state.pendingRestore = parsed;
      $("restorePreviewTitle").textContent = `File valid: ${file.name}`;
      $("restorePreviewMeta").textContent = `Total ${parsed.accounts.length} akun ditemukan (${newCount} akun baru akan ditambahkan, ${dupCount} sudah ada).`;
      $("restorePreviewList").innerHTML = previewRows.join("");
      prevBox.classList.remove("hidden");
    })
    .catch((err) => {
      errBox.textContent = `File tidak valid: ${err.message}`;
      errBox.classList.remove("hidden");
    });
}

// ==================== LOADERS ====================

function renderBrowserRuntime(rt) {
  const badge = $("browserRuntimeBadge");
  if (!badge || !rt) return;
  const openCount = (rt.openAccountIds || []).length;
  badge.textContent = `Browser ${openCount}/${rt.maxSessions || 2}`;
  badge.className = `badge ${openCount > 0 ? "badge-success" : "badge-neutral"}`;
  badge.title = rt.supported
    ? `Sesi browser terisolasi aktif (${rt.activeCount}/${rt.maxSessions} global)`
    : rt.reason || "Memerlukan VPS Linux dengan Chromium + Xvfb + x11vnc";
}

function applyState(data, refillForm = true) {
  state.data = data;
  renderUserIdentity(data);
  renderConnectionIndicators(data);
  renderOverview(data);
  renderBrowserRuntime(data.browserRuntime);
  renderAccounts();
  renderInstallAndSystem(data);
  if (refillForm) {
    fillConnectionForm(data.profile, data.vpsProfiles, data.activeVpsProfileId);
  }
}

async function loadState(refillForm = true) {
  try {
    const data = await api("/api/state");
    applyState(data, refillForm);
  } catch (e) {
    toast(e.message, "error");
  }
}

async function loadActivity() {
  try {
    const res = await api("/api/activity");
    state.activities = res.items || [];
    renderOverviewActivities();
    renderActivityTimeline();
  } catch {
    /* ignore */
  }
}

// ==================== EVENT BINDINGS ====================

function bindEvents() {
  // Delegated clicks
  document.addEventListener("click", (e) => {
    // Close dropdowns if clicking outside
    if (!e.target.closest("#userMenuWrap")) closeUserDropdown();
    if (!e.target.closest(".action-menu-wrap")) closeAllActionMenus();

    const navEl = e.target.closest("[data-nav]");
    if (navEl) {
      e.preventDefault();
      navigate(navEl.dataset.nav, { settingsTab: navEl.dataset.settingsTab });
      return;
    }

    const rowMenuBtn = e.target.closest(".btn-row-menu");
    if (rowMenuBtn) {
      const id = rowMenuBtn.dataset.menuId;
      const menu = $(`rowMenu-${id}`);
      const wasOpen = menu && !menu.classList.contains("hidden");
      closeAllActionMenus();
      if (menu && !wasOpen) menu.classList.remove("hidden");
      return;
    }

    const tlBtn = e.target.closest(".timeline-trigger");
    if (tlBtn) {
      const id = tlBtn.dataset.tlId;
      const panel = $(`tl-detail-${id}`);
      const expanded = tlBtn.getAttribute("aria-expanded") === "true";
      tlBtn.setAttribute("aria-expanded", String(!expanded));
      panel?.classList.toggle("hidden", expanded);
      return;
    }

    const copyEmail = e.target.closest(".btn-copy-email");
    if (copyEmail) {
      copyText(copyEmail.dataset.email).then(() => toast("Email disalin.", "success"));
      return;
    }

    const copyUrl = e.target.closest(".btn-copy-url");
    if (copyUrl) {
      copyText(copyUrl.dataset.url).then(() => toast("Alamat resmi disalin.", "success"));
      return;
    }

    const openBrowserBtn = e.target.closest(".btn-open-browser");
    if (openBrowserBtn) {
      closeAllActionMenus();
      const id = openBrowserBtn.dataset.id;
      const mode = openBrowserBtn.dataset.mode === "signup" ? "signup" : "home";
      openInAppRemoteBrowser(id, mode);
      return;
    }

    const editAcc = e.target.closest(".btn-edit-acc");
    if (editAcc) {
      closeAllActionMenus();
      const acc = (state.data?.accounts || []).find((a) => a.id === editAcc.dataset.id);
      if (acc) openAccountDrawer(acc);
      return;
    }

    const resetSess = e.target.closest(".btn-reset-session");
    if (resetSess) {
      closeAllActionMenus();
      const acc = (state.data?.accounts || []).find((a) => a.id === resetSess.dataset.id);
      if (!acc) return;
      openConfirmModal({
        title: "Reset Session & Cookie?",
        desc: `Sesi browser & cookie tersimpan untuk akun "${acc.label}" akan dihapus bersih. Anda perlu login ulang di akun ini.`,
        okLabel: "Ya, Reset Session",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          const res = await api(`/api/browser/${acc.id}/reset`, { method: "POST" });
          if (res.browserRuntime) {
            state.data.browserRuntime = res.browserRuntime;
            renderBrowserRuntime(res.browserRuntime);
            renderAccounts();
          }
          void loadActivity();
          toast(res.message || "Session direset.", "success");
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }

    const delAcc = e.target.closest(".btn-del-acc");
    if (delAcc) {
      closeAllActionMenus();
      const acc = (state.data?.accounts || []).find((a) => a.id === delAcc.dataset.id);
      if (!acc) return;
      openConfirmModal({
        title: "Hapus Akun?",
        desc: `Akun "${acc.label}" akan dihapus permanen dari workspace Anda.`,
        okLabel: "Ya, Hapus",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          const res = await api(`/api/accounts/${acc.id}`, { method: "DELETE" });
          state.data.accounts = res.accounts;
          renderOverview(state.data);
          renderAccounts();
          void loadActivity();
          toast(`Akun "${acc.label}" dihapus.`, "info");
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }

    const delUser = e.target.closest(".btn-del-user");
    if (delUser) {
      const uid = delUser.dataset.userid;
      const uname = delUser.dataset.username;
      openConfirmModal({
        title: "Hapus Pengguna?",
        desc: `Pengguna "@${uname}" beserta seluruh data workspace miliknya akan dihapus permanen.`,
        okLabel: "Hapus Pengguna",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          const res = await api(`/api/admin/users/${uid}`, { method: "DELETE" });
          toast(res.message, "info");
          void loadAdminUsers();
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }

    const licReset = e.target.closest(".btn-lic-reset");
    if (licReset) {
      openConfirmModal({
        title: "Reset Perangkat Lisensi?",
        desc: "Semua perangkat yang terikat pada lisensi ini akan dilepas sehingga bisa diaktifkan ulang di perangkat baru.",
        okLabel: "Ya, Reset Perangkat",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          const res = await api(`/api/admin/licenses/${licReset.dataset.id}/reset-devices`, { method: "POST" });
          toast(res.message, "success");
          void loadAdminLicenses();
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }

    const licToggle = e.target.closest(".btn-lic-toggle");
    if (licToggle) {
      const active = licToggle.dataset.active === "true";
      api(`/api/admin/licenses/${licToggle.dataset.id}/toggle`, {
        method: "POST",
        body: JSON.stringify({ active }),
      })
        .then(() => {
          toast(active ? "Lisensi diaktifkan." : "Lisensi dinonaktifkan.", "info");
          void loadAdminLicenses();
        })
        .catch((err) => toast(err.message, "error"));
      return;
    }

    const licDel = e.target.closest(".btn-lic-del");
    if (licDel) {
      openConfirmModal({
        title: "Hapus Lisensi?",
        desc: `Kunci "${licDel.dataset.key}" akan dihapus permanen dan tidak bisa digunakan lagi.`,
        okLabel: "Hapus Lisensi",
      }).then(async (ok) => {
        if (!ok) return;
        try {
          await api(`/api/admin/licenses/${licDel.dataset.id}`, { method: "DELETE" });
          toast("Lisensi dihapus.", "info");
          void loadAdminLicenses();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    }
  });

  // Sidebar & User Menu
  $("btnToggleSidebar").addEventListener("click", () => {
    applySidebarMode($("appShell").classList.contains("sidebar-collapsed") ? "expanded" : "collapsed");
  });
  $("btnOpenDrawer").addEventListener("click", openMobileDrawer);
  $("btnCloseDrawer").addEventListener("click", closeMobileDrawer);
  $("drawerBackdrop").addEventListener("click", closeMobileDrawer);

  $("btnUserMenu").addEventListener("click", () => {
    const drop = $("userDropdown");
    const open = drop.classList.contains("hidden");
    drop.classList.toggle("hidden", !open);
    $("btnUserMenu").setAttribute("aria-expanded", String(open));
  });

  // Theme & Settings Tabs
  $("btnThemeToggle").addEventListener("click", () => {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });
  document.querySelectorAll("[data-set-theme]").forEach((b) => b.addEventListener("click", () => applyTheme(b.dataset.setTheme)));
  document.querySelectorAll("[data-set-sidebar]").forEach((b) => b.addEventListener("click", () => applySidebarMode(b.dataset.setSidebar)));
  document.querySelectorAll(".settings-tab-btn").forEach((b) => b.addEventListener("click", () => setSettingsTab(b.dataset.settingsTab)));

  // Logout
  $("btnLogout").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  });

  // Account Drawer & Controls
  $("btnOverviewAddAccount").addEventListener("click", () => openAccountDrawer(null));
  $("chkStepAccount").addEventListener("click", () => openAccountDrawer(null));
  $("btnAddAccount").addEventListener("click", () => openAccountDrawer(null));
  $("btnEmptyAddAccount").addEventListener("click", () => openAccountDrawer(null));
  $("btnCloseAccountDrawer").addEventListener("click", closeAccountDrawer);
  $("btnCancelAccountDrawer").addEventListener("click", closeAccountDrawer);
  $("accountDrawerBackdrop").addEventListener("click", (e) => {
    if (e.target === $("accountDrawerBackdrop")) closeAccountDrawer();
  });

  $("accountDrawerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSubmitAccountDrawer");
    btn.disabled = true;
    const id = $("accFormId").value;
    const payload = {
      label: $("accFormLabel").value.trim(),
      email: $("accFormEmail").value.trim(),
      status: $("accFormStatus").value,
      notes: $("accFormNotes").value.trim(),
    };
    try {
      const res = id
        ? await api(`/api/accounts/${id}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await api("/api/accounts", { method: "POST", body: JSON.stringify(payload) });
      state.data.accounts = res.accounts;
      renderOverview(state.data);
      renderAccounts();
      void loadActivity();
      closeAccountDrawer();
      toast(id ? "Perubahan akun disimpan." : "Akun baru ditambahkan.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Accounts Search, Filter, View Switcher, Pagination
  $("accountSearch").addEventListener("input", (e) => {
    state.accSearch = e.target.value.trim();
    state.accPage = 1;
    renderAccounts();
  });
  $("accountStatusFilter").addEventListener("change", (e) => {
    state.accStatus = e.target.value;
    state.accPage = 1;
    renderAccounts();
  });
  document.querySelectorAll("[data-acc-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.accView = btn.dataset.accView;
      localStorage.setItem("tm_acc_view", state.accView);
      renderAccounts();
    });
  });
  $("btnPrevPage").addEventListener("click", () => {
    if (state.accPage > 1) {
      state.accPage--;
      renderAccounts();
    }
  });
  $("btnNextPage").addEventListener("click", () => {
    state.accPage++;
    renderAccounts();
  });

  // Cloud Remote Browser bulk controls
  $("btnCloseAllBrowsers")?.addEventListener("click", async () => {
    try {
      const res = await api("/api/browser/close-all", { method: "POST" });
      if (res.browserRuntime) {
        state.data.browserRuntime = res.browserRuntime;
        renderBrowserRuntime(res.browserRuntime);
        renderAccounts();
      }
      toast(res.message || "Semua sesi browser ditutup.", "info");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnPruneCache")?.addEventListener("click", async () => {
    try {
      const res = await api("/api/browser/prune", { method: "POST" });
      toast(res.message || "Cache browser dibersihkan.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });
  window.addEventListener("resize", () => {
    if (state.page === "accounts") renderAccounts();
  });

  // Connection Page
  $("sshAuth").addEventListener("change", syncAuthFields);
  $("btnAdvancedAccordion").addEventListener("click", () => {
    const panel = $("advancedPanel");
    const open = panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !open);
    $("btnAdvancedAccordion").setAttribute("aria-expanded", String(open));
    $("btnAdvancedAccordion").classList.toggle("is-open", open);
  });

  $("connectionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveConnection");
    btn.disabled = true;
    try {
      const res = await api("/api/proxy/profile", {
        method: "POST",
        body: JSON.stringify(readConnectionForm()),
      });
      if (res.state) applyState(res.state, true);
      toast(res.message || "Perubahan berhasil disimpan.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("btnToggleConnection").addEventListener("click", async () => {
    const btn = $("btnToggleConnection");
    btn.disabled = true;
    try {
      const on = Boolean(state.data?.proxyOn);
      if (!on) {
        await api("/api/proxy/profile", { method: "POST", body: JSON.stringify(readConnectionForm()) });
        $("btnToggleConnectionLabel").textContent = "Sedang menghubungkan...";
        const res = await api("/api/proxy/start", { method: "POST" });
        if (res.state) applyState(res.state, true);
        toast(res.message, res.ok ? "success" : "error");
      } else {
        const res = await api("/api/proxy/stop", { method: "POST" });
        if (res.state) applyState(res.state, false);
        toast(res.message, "info");
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("btnCheckConnection").addEventListener("click", async () => {
    const btn = $("btnCheckConnection");
    btn.disabled = true;
    btn.querySelector("span").textContent = "Memeriksa...";
    try {
      const res = await api("/api/proxy/check-ip");
      $("ipLocal").textContent = res.local || "—";
      $("ipProxy").textContent = res.viaProxy || "—";
      $("ipCountry").textContent = res.geo?.countryCode ? `${res.geo.countryCode} (${res.geo.country || ""})` : "—";
      const proof = res.egressProof;
      const box = $("egressResultBox");
      if (proof) {
        const map = { ok: "success", warn: "warning", leak: "error", error: "error", off: "neutral" };
        box.className = `alert-box alert-${map[proof.verdict] || "neutral"}`;
        box.innerHTML = `<strong>${escapeHtml(proof.title)}</strong>${(proof.lines || []).map((l) => `<div>${escapeHtml(l)}</div>`).join("")}`;
      }
      toast("Pemeriksaan koneksi selesai.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.querySelector("span").textContent = "Periksa Koneksi";
    }
  });

  $("vpsProfileSelect").addEventListener("change", async () => {
    try {
      const res = await api("/api/vps-profiles/active", {
        method: "POST",
        body: JSON.stringify({ id: $("vpsProfileSelect").value, formPatch: readConnectionForm() }),
      });
      if (res.state) applyState(res.state, true);
      toast(res.message, "info");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnNewVpsProfile").addEventListener("click", async () => {
    const name = await openPromptModal({
      title: "Profil Koneksi Baru",
      desc: "Beri nama profil server Anda (contoh: Server Singapura).",
      placeholder: "Server Singapura",
      okLabel: "Buat Profil",
    });
    if (name === null) return;
    try {
      const res = await api("/api/vps-profiles", { method: "POST", body: JSON.stringify({ name }) });
      if (res.state) applyState(res.state, true);
      toast(res.message, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnDelVpsProfile").addEventListener("click", async () => {
    const ok = await openConfirmModal({
      title: "Hapus Profil Koneksi?",
      desc: "Profil koneksi yang sedang dipilih akan dihapus permanen.",
      okLabel: "Hapus Profil",
    });
    if (!ok) return;
    try {
      const res = await api(`/api/vps-profiles/${$("vpsProfileSelect").value}`, { method: "DELETE" });
      if (res.state) applyState(res.state, true);
      toast(res.message, "info");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  // Activity Filters
  $("activitySearch").addEventListener("input", (e) => {
    state.actSearch = e.target.value.trim();
    renderActivityTimeline();
  });
  $("activityCategoryFilter").addEventListener("change", (e) => {
    state.actCategory = e.target.value;
    renderActivityTimeline();
  });
  $("activityDateFilter").addEventListener("change", (e) => {
    state.actDate = e.target.value;
    renderActivityTimeline();
  });
  $("btnRefreshActivity").addEventListener("click", loadActivity);

  // Backup Export & Drag-and-Drop Restore Preview
  $("btnExportBackup").addEventListener("click", async () => {
    try {
      const data = await api("/api/backup");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `arva-nexmus-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      void loadActivity();
      toast("File cadangan JSON berhasil diunduh.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  const dz = $("restoreDropzone");
  dz.addEventListener("click", () => {
    $("restoreFileInput").value = "";
    $("restoreFileInput").click();
  });
  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      $("restoreFileInput").click();
    }
  });
  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("is-dragover");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("is-dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("is-dragover");
    handleRestoreFile(e.dataTransfer?.files?.[0]);
  });
  $("restoreFileInput").addEventListener("change", (e) => handleRestoreFile(e.target.files?.[0]));

  $("btnCancelRestore").addEventListener("click", () => {
    state.pendingRestore = null;
    $("restorePreviewBox").classList.add("hidden");
  });
  $("btnConfirmRestore").addEventListener("click", async () => {
    if (!state.pendingRestore) return;
    const btn = $("btnConfirmRestore");
    btn.disabled = true;
    try {
      const res = await api("/api/backup/restore", {
        method: "POST",
        body: JSON.stringify(state.pendingRestore),
      });
      if (res.state) applyState(res.state, false);
      state.pendingRestore = null;
      $("restorePreviewBox").classList.add("hidden");
      void loadActivity();
      toast(res.message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Settings: Change Password & Admin Add User Drawer
  $("changePasswordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveLoginPass");
    btn.disabled = true;
    try {
      const res = await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: $("curLoginPass").value,
          newPassword: $("newLoginPass").value,
        }),
      });
      $("curLoginPass").value = "";
      $("newLoginPass").value = "";
      toast(res.message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("btnOpenAddUserDrawer").addEventListener("click", openAddUserDrawer);
  $("btnCloseAddUserDrawer").addEventListener("click", closeAddUserDrawer);
  $("btnCancelAddUserDrawer").addEventListener("click", closeAddUserDrawer);
  $("addUserDrawerBackdrop").addEventListener("click", (e) => {
    if (e.target === $("addUserDrawerBackdrop")) closeAddUserDrawer();
  });

  // License drawer
  const openLicDrawer = () => {
    $("adminAddLicenseForm")?.reset();
    $("addLicenseDrawerBackdrop")?.classList.remove("hidden");
    setTimeout(() => $("licOwnerName")?.focus(), 40);
  };
  const closeLicDrawer = () => $("addLicenseDrawerBackdrop")?.classList.add("hidden");
  $("btnOpenAddLicenseDrawer")?.addEventListener("click", openLicDrawer);
  $("btnCloseAddLicenseDrawer")?.addEventListener("click", closeLicDrawer);
  $("btnCancelAddLicenseDrawer")?.addEventListener("click", closeLicDrawer);
  $("addLicenseDrawerBackdrop")?.addEventListener("click", (e) => {
    if (e.target === $("addLicenseDrawerBackdrop")) closeLicDrawer();
  });
  $("adminAddLicenseForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnAdminAddLicense");
    btn.disabled = true;
    try {
      const res = await api("/api/admin/licenses", {
        method: "POST",
        body: JSON.stringify({
          ownerName: $("licOwnerName").value.trim(),
          maxDevices: Number($("licMaxDevices").value) || 1,
          expiresAt: $("licExpiresAt").value || null,
          notes: $("licNotes").value.trim(),
        }),
      });
      closeLicDrawer();
      toast(`Lisensi ${res.license.key} dibuat!`, "success");
      void loadAdminLicenses();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  document.querySelectorAll("[data-self-reg]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const res = await api("/api/admin/settings", {
          method: "POST",
          body: JSON.stringify({ allowSelfRegister: btn.dataset.selfReg === "true" }),
        });
        toast(res.message, "success");
        void loadAdminUsers();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  });

  $("adminAddUserForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnAdminAddUser");
    btn.disabled = true;
    try {
      const res = await api("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: $("newUserName").value.trim(),
          username: $("newUserUsername").value.trim().toLowerCase(),
          password: $("newUserPassword").value,
          role: $("newUserRole").value,
        }),
      });
      closeAddUserDrawer();
      toast(res.message, "success");
      void loadAdminUsers();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Modals
  $("btnClosePromptModal").addEventListener("click", () => closePromptModal(null));
  $("btnCancelPromptModal").addEventListener("click", () => closePromptModal(null));
  $("btnOkPromptModal").addEventListener("click", () => closePromptModal($("promptModalInput").value.trim()));
  $("promptModalInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") closePromptModal($("promptModalInput").value.trim());
    if (e.key === "Escape") closePromptModal(null);
  });
  $("btnCancelConfirm").addEventListener("click", () => closeConfirmModal(false));
  $("btnOkConfirm").addEventListener("click", () => closeConfirmModal(true));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAccountDrawer();
      closeAddUserDrawer();
      closeUserDropdown();
      closeAllActionMenus();
    }
  });

  window.addEventListener("hashchange", () => {
    const hash = window.location.hash.replace(/^#/, "");
    if (PAGE_META[hash] && hash !== state.page) navigate(hash);
  });
}

function initPWA() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    $("btnTriggerInstall")?.classList.remove("hidden");
  });
  $("btnTriggerInstall")?.addEventListener("click", async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice;
    state.deferredPrompt = null;
    $("btnTriggerInstall").classList.add("hidden");
  });
}

// ==================== MULTI-BROWSER STUDIO MANAGER ====================
const mbState = {
  openTabs: [], // [{ accountId, label, mode }]
  activeId: null,
  gridMode: false,
};

function renderMultiBrowserUI() {
  const tabsEl = $("mbTabs");
  const stageEl = $("mbStage");
  const selEl = $("mbAddAccountSelect");
  const layoutBtn = $("btnMbLayoutToggle");

  if (!tabsEl || !stageEl) return;

  // Render tab buttons
  tabsEl.innerHTML = mbState.openTabs
    .map(
      (t) => `
      <div class="mb-tab ${t.accountId === mbState.activeId ? "active" : ""}" data-mb-activate="${escapeHtml(t.accountId)}">
        <span>● ${escapeHtml(t.label)}</span>
        <button type="button" class="mb-tab-close" data-mb-close="${escapeHtml(t.accountId)}" title="Tutup tab">&times;</button>
      </div>`
    )
    .join("");

  // Toggle grid mode class
  stageEl.classList.toggle("is-grid", mbState.gridMode && mbState.openTabs.length > 1);
  if (layoutBtn) {
    layoutBtn.textContent = mbState.gridMode ? "Tampilan: Multi-HP" : "Tampilan: 1 Layar";
  }

  // Sync panes without reloading existing iframes
  const openIds = new Set(mbState.openTabs.map((t) => t.accountId));
  stageEl.querySelectorAll(".mb-pane").forEach((pane) => {
    const pid = pane.dataset.paneId;
    if (!openIds.has(pid)) {
      pane.remove();
    } else {
      pane.classList.toggle("active", pid === mbState.activeId);
    }
  });

  mbState.openTabs.forEach((t) => {
    let pane = stageEl.querySelector(`.mb-pane[data-pane-id="${t.accountId}"]`);
    if (!pane) {
      pane = document.createElement("div");
      pane.className = "mb-pane";
      pane.dataset.paneId = t.accountId;
      const iframe = document.createElement("iframe");
      iframe.src = `/browser/${encodeURIComponent(t.accountId)}?mode=${encodeURIComponent(t.mode)}&viewport=mobile&embed=1`;
      iframe.title = `Browser ${t.label}`;
      iframe.allow = "clipboard-read; clipboard-write";
      pane.appendChild(iframe);
      stageEl.appendChild(pane);
    }
    pane.classList.toggle("active", t.accountId === mbState.activeId);
  });

  // Populate "+ Buka akun lain..." dropdown
  if (selEl) {
    const accounts = state.data?.accounts || [];
    const available = accounts.filter((a) => !openIds.has(a.id));
    selEl.innerHTML =
      `<option value="">+ Buka akun lain (${available.length})</option>` +
      available.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.label)}</option>`).join("");
  }
}

function openInAppRemoteBrowser(accountId, mode = "home") {
  const acc = (state.data?.accounts || []).find((a) => a.id === accountId);
  const label = acc?.label || "Akun";
  if (!mbState.openTabs.some((t) => t.accountId === accountId)) {
    mbState.openTabs.push({ accountId, label, mode });
  }
  mbState.activeId = accountId;
  $("remoteBrowserOverlay").classList.remove("hidden");
  document.body.classList.add("no-scroll");
  renderMultiBrowserUI();
}

function removeMultiBrowserTab(accountId) {
  mbState.openTabs = mbState.openTabs.filter((t) => t.accountId !== accountId);
  if (mbState.activeId === accountId) {
    mbState.activeId = mbState.openTabs[0]?.accountId || null;
  }
  if (mbState.openTabs.length === 0) {
    hideMultiBrowserOverlay(true);
  } else {
    renderMultiBrowserUI();
  }
}

function hideMultiBrowserOverlay(refresh = true) {
  $("remoteBrowserOverlay")?.classList.add("hidden");
  document.body.classList.remove("no-scroll");
  if (refresh) {
    void loadState(false);
    void loadActivity();
  }
}

// Wire Multi-Browser controls
document.addEventListener("DOMContentLoaded", () => {
  $("btnMbBack")?.addEventListener("click", () => hideMultiBrowserOverlay(true));
  $("btnMbLayoutToggle")?.addEventListener("click", () => {
    mbState.gridMode = !mbState.gridMode;
    renderMultiBrowserUI();
  });
  $("mbAddAccountSelect")?.addEventListener("change", (e) => {
    const id = e.target.value;
    if (id) {
      openInAppRemoteBrowser(id, "home");
      // On desktop, automatically switch to Multi-HP side-by-side when opening 2nd+ account
      if (window.innerWidth > 960 && mbState.openTabs.length >= 2) {
        mbState.gridMode = true;
        renderMultiBrowserUI();
      }
    }
  });
  $("mbTabs")?.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-mb-close]");
    if (closeBtn) {
      e.stopPropagation();
      const id = closeBtn.dataset.mbClose;
      fetch(`/api/browser/${encodeURIComponent(id)}/close`, { method: "POST" }).finally(() => {
        removeMultiBrowserTab(id);
        void loadState(false);
      });
      return;
    }
    const tab = e.target.closest("[data-mb-activate]");
    if (tab) {
      mbState.activeId = tab.dataset.mbActivate;
      renderMultiBrowserUI();
    }
  });
});

window.addEventListener("message", (e) => {
  if (e.origin !== window.location.origin) return;
  if (e.data?.type === "arva-close-browser-overlay") {
    hideMultiBrowserOverlay(true);
  } else if (e.data?.type === "arva-session-closed" && e.data.accountId) {
    removeMultiBrowserTab(e.data.accountId);
    void loadState(false);
  }
});

// ==================== BOOTSTRAP ====================
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(localStorage.getItem("tm_theme") || "light");
  applySidebarMode(localStorage.getItem("tm_sidebar") || "expanded");
  initDeviceAwareInstall();
  bindEvents();
  initPWA();

  const initialPage = window.location.hash.replace(/^#/, "") || "overview";
  navigate(PAGE_META[initialPage] ? initialPage : "overview");
  loadState(true);
  loadActivity();
});
