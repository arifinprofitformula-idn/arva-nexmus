/* Arva Nexmus — by Arva Kreasi Digital (Frontend Workspace) */

const PAGE_META = {
  overview: {
    title: "Ringkasan",
    subtitle: "Kelola lebih mudah, dalam satu tempat.",
  },
  accounts: {
    title: "Kelola Akun",
    subtitle: "Atur daftar akun yang Anda miliki dengan pencarian dan filter status",
  },
  connection: {
    title: "Pengaturan Koneksi",
    subtitle: "Kelola profil server, autentikasi, dan pemeriksaan koneksi",
  },
  activity: {
    title: "Aktivitas",
    subtitle: "Riwayat tindakan aktual yang tercatat oleh sistem",
  },
  backup: {
    title: "Cadangan Data",
    subtitle: "Cadangkan dan pulihkan data akun tanpa menyertakan kredensial sensitif",
  },
  install: {
    title: "Pasang Aplikasi",
    subtitle: "Pasang Arva Nexmus di ponsel Android atau iPhone tanpa Play Store",
  },
  settings: {
    title: "Pengaturan",
    subtitle: "Preferensi tampilan, navigasi, dan informasi sistem",
  },
};

const STATUS_META = {
  ready: { label: "Siap Pakai", cls: "badge-success" },
  registering: { label: "Sedang Daftar", cls: "badge-warning" },
  draft: { label: "Draft", cls: "badge-neutral" },
  blocked: { label: "Diblokir", cls: "badge-error" },
};

const state = {
  page: "overview",
  data: null,
  activities: [],
  search: "",
  statusFilter: "all",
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

// --- Toast ---
function toast(message, type = "info") {
  const container = $("toastContainer");
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add("toast-out");
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

// --- API Wrapper ---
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

// --- Theme (Light Default, Dark Optional) ---
function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("tm_theme", next);

  const isDark = next === "dark";
  $("iconSun").classList.toggle("hidden", !isDark);
  $("iconMoon").classList.toggle("hidden", isDark);
  const meta = $("metaThemeColor");
  if (meta) meta.setAttribute("content", isDark ? "#0B1120" : "#F8FAFC");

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

// --- Mobile Drawer ---
function openDrawer() {
  $("sidebar").classList.add("drawer-open");
  $("drawerBackdrop").classList.remove("hidden");
  document.body.classList.add("no-scroll");
}

function closeDrawer() {
  $("sidebar").classList.remove("drawer-open");
  $("drawerBackdrop").classList.add("hidden");
  document.body.classList.remove("no-scroll");
}

// --- Navigation / Routing ---
function navigate(page) {
  if (!PAGE_META[page]) page = "overview";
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

  closeDrawer();
  window.scrollTo({ top: 0, behavior: "instant" });

  if (page === "activity") {
    void loadActivity();
  }
  if (page === "settings" && state.data?.currentUser?.role === "admin") {
    void loadAdminUsers();
  }
}

// --- Custom Modals (Prompt & Confirm) ---
function openPromptModal({ title, desc, placeholder, okLabel }) {
  return new Promise((resolve) => {
    $("promptModalTitle").textContent = title;
    $("promptModalDesc").textContent = desc || "";
    $("promptModalInput").value = "";
    $("promptModalInput").placeholder = placeholder || "";
    $("btnOkPromptModal").textContent = okLabel || "Simpan";
    $("promptModalBackdrop").classList.remove("hidden");
    $("promptModalBackdrop").setAttribute("aria-hidden", "false");
    setTimeout(() => $("promptModalInput").focus(), 40);
    state.promptResolver = resolve;
  });
}

function closePromptModal(val) {
  $("promptModalBackdrop").classList.add("hidden");
  $("promptModalBackdrop").setAttribute("aria-hidden", "true");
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
    $("confirmModalBackdrop").setAttribute("aria-hidden", "false");
    state.confirmResolver = resolve;
  });
}

function closeConfirmModal(ok) {
  $("confirmModalBackdrop").classList.add("hidden");
  $("confirmModalBackdrop").setAttribute("aria-hidden", "true");
  if (state.confirmResolver) {
    const fn = state.confirmResolver;
    state.confirmResolver = null;
    fn(Boolean(ok));
  }
}

// --- Account Add / Edit Modal ---
function openAccountModal(account = null) {
  const isEdit = Boolean(account);
  $("accountModalTitle").textContent = isEdit ? "Edit Akun" : "Tambah Akun";
  $("btnSubmitAccountModal").textContent = isEdit ? "Simpan Perubahan" : "Simpan Akun";
  $("accFormId").value = isEdit ? account.id : "";
  $("accFormLabel").value = isEdit ? account.label || "" : "";
  $("accFormEmail").value = isEdit ? account.email || "" : "";
  $("accFormStatus").value = isEdit ? account.status || "draft" : "draft";
  $("accFormNotes").value = isEdit ? account.notes || "" : "";
  $("accountModalBackdrop").classList.remove("hidden");
  $("accountModalBackdrop").setAttribute("aria-hidden", "false");
  setTimeout(() => $("accFormLabel").focus(), 40);
}

function closeAccountModal() {
  $("accountModalBackdrop").classList.add("hidden");
  $("accountModalBackdrop").setAttribute("aria-hidden", "true");
}

// --- Renderers ---
function renderStatusBadge(status) {
  const meta = STATUS_META[status] || STATUS_META.draft;
  return `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`;
}

function renderGlobalConnectionIndicators(data) {
  const on = Boolean(data.proxyOn);
  const label = on ? "Terhubung" : "Tidak Terhubung";
  const profileName = data.vpsHeader?.name || "Profil utama";
  const serverIp = data.vpsHeader?.vpsIp && data.vpsHeader.vpsIp !== "—" ? data.vpsHeader.vpsIp : "";

  // Header chip
  $("headerConnectionChip").classList.toggle("is-connected", on);
  $("headerStatusLabel").textContent = label;

  // Sidebar footer & nav dot
  $("sidebarStatusDot").classList.toggle("on", on);
  $("navConnectionDot").classList.toggle("on", on);
  $("sidebarStatusTitle").textContent = label;
  $("sidebarProfileName").textContent = serverIp ? `${profileName} · ${serverIp}` : profileName;

  // Overview KPI #4
  $("kpiConnStatus").textContent = label;
  $("kpiConnIcon").className = `kpi-icon ${on ? "success" : "neutral"}`;
  $("kpiConnProfile").textContent = serverIp ? `${profileName} (${serverIp})` : `Profil: ${profileName}`;

  // Connection page banner
  $("connectionBanner").classList.toggle("is-connected", on);
  $("connBannerDot").classList.toggle("on", on);
  $("connBannerStatus").textContent = label;
  $("connBannerTitle").textContent = profileName;
  $("connBannerSubtitle").textContent = on
    ? `Koneksi aktif melalui server ${serverIp || "tujuan"}.`
    : serverIp
      ? `Server ${serverIp} siap dihubungkan. Klik Hubungkan untuk memulai.`
      : "Alamat server belum diatur. Lengkapi konfigurasi di bawah lalu klik Hubungkan.";

  const toggleBtn = $("btnToggleConnection");
  toggleBtn.classList.toggle("btn-danger", on);
  toggleBtn.classList.toggle("btn-primary", !on);
  $("btnToggleConnectionLabel").textContent = on ? "Putuskan Koneksi" : "Hubungkan";
}

function renderOverview(data) {
  const list = data.accounts || [];
  const ready = list.filter((a) => a.status === "ready").length;
  const pending = list.filter((a) => a.status === "draft" || a.status === "registering").length;

  $("kpiTotal").textContent = list.length;
  $("kpiReady").textContent = ready;
  $("kpiPending").textContent = pending;
  $("navAccountsCount").textContent = list.length;

  const recentBox = $("overviewRecentList");
  const recent = list.slice(0, 5);
  if (!recent.length) {
    recentBox.innerHTML = `
      <div class="empty-inline">
        <p>Belum ada akun yang ditambahkan.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="btnOverviewEmptyAdd">+ Tambah Akun</button>
      </div>`;
    const btn = $("btnOverviewEmptyAdd");
    if (btn) btn.addEventListener("click", () => openAccountModal(null));
    return;
  }

  recentBox.innerHTML = recent
    .map(
      (acc) => `
      <div class="recent-item">
        <div class="recent-info">
          <strong>${escapeHtml(acc.label)}</strong>
          <span>${escapeHtml(acc.email || "Email belum diisi")}</span>
        </div>
        ${renderStatusBadge(acc.status)}
      </div>`
    )
    .join("");
}

function renderAccounts() {
  const all = state.data?.accounts || [];
  const q = state.search.toLowerCase();
  const filtered = all.filter((acc) => {
    if (state.statusFilter !== "all" && acc.status !== state.statusFilter) return false;
    if (q) {
      const hay = `${acc.label || ""} ${acc.email || ""} ${acc.notes || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tableWrap = $("accountsTableWrap");
  const tbody = $("accountsTableBody");
  const mobileList = $("accountsMobileList");
  const emptyState = $("accountsEmptyState");

  if (!filtered.length) {
    tableWrap.classList.add("hidden");
    mobileList.innerHTML = "";
    tbody.innerHTML = "";
    emptyState.classList.remove("hidden");
    $("accountsEmptyTitle").textContent =
      all.length === 0 ? "Belum ada akun" : "Akun tidak ditemukan";
    $("accountsEmptyDesc").textContent =
      all.length === 0
        ? "Belum ada akun. Tambahkan akun pertama untuk mulai mengelola daftar akun Anda."
        : "Coba ubah kata kunci pencarian atau filter status.";
    return;
  }

  emptyState.classList.add("hidden");
  tableWrap.classList.remove("hidden");

  const homeUrl = state.data?.profile?.museHomeUrl || "https://muse.ai/";
  const signupUrl = state.data?.profile?.museSignupUrl || "https://muse.ai/join";

  // Desktop Table rows
  tbody.innerHTML = filtered
    .map(
      (acc) => `
      <tr data-id="${escapeHtml(acc.id)}">
        <td>
          <div class="cell-primary">${escapeHtml(acc.label)}</div>
          ${acc.notes ? `<div class="cell-sub">${escapeHtml(acc.notes)}</div>` : ""}
        </td>
        <td>
          <div class="email-cell">
            <span>${escapeHtml(acc.email || "—")}</span>
            ${
              acc.email
                ? `<button type="button" class="link-btn btn-copy-email" data-email="${escapeHtml(acc.email)}">Salin</button>`
                : ""
            }
          </div>
        </td>
        <td>${renderStatusBadge(acc.status)}</td>
        <td class="cell-muted">${escapeHtml(formatDate(acc.updatedAt || acc.createdAt))}</td>
        <td>
          <div class="row-actions">
            <a class="btn btn-secondary btn-xs" href="${escapeHtml(homeUrl)}" target="_blank" rel="noopener">Buka</a>
            <a class="btn btn-ghost btn-xs" href="${escapeHtml(signupUrl)}" target="_blank" rel="noopener">Daftar</a>
            <button type="button" class="btn btn-ghost btn-xs btn-edit-acc" data-id="${escapeHtml(acc.id)}">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-xs btn-del-acc" data-id="${escapeHtml(acc.id)}">Hapus</button>
          </div>
        </td>
      </tr>`
    )
    .join("");

  // Mobile Card list
  mobileList.innerHTML = filtered
    .map(
      (acc) => `
      <article class="account-mobile-card" data-id="${escapeHtml(acc.id)}">
        <div class="amc-top">
          <div>
            <strong>${escapeHtml(acc.label)}</strong>
            <div class="amc-email">${escapeHtml(acc.email || "Email belum diisi")}</div>
          </div>
          ${renderStatusBadge(acc.status)}
        </div>
        ${acc.notes ? `<p class="amc-notes">${escapeHtml(acc.notes)}</p>` : ""}
        <div class="amc-actions">
          <a class="btn btn-primary btn-sm" href="${escapeHtml(homeUrl)}" target="_blank" rel="noopener">Buka Muse</a>
          <a class="btn btn-secondary btn-sm" href="${escapeHtml(signupUrl)}" target="_blank" rel="noopener">Daftar</a>
          ${
            acc.email
              ? `<button type="button" class="btn btn-secondary btn-sm btn-copy-email" data-email="${escapeHtml(acc.email)}">Salin Email</button>`
              : ""
          }
          <button type="button" class="btn btn-ghost btn-sm btn-edit-acc" data-id="${escapeHtml(acc.id)}">Edit</button>
          <button type="button" class="btn btn-danger-ghost btn-sm btn-del-acc" data-id="${escapeHtml(acc.id)}">Hapus</button>
        </div>
      </article>`
    )
    .join("");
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
  // Security: never pre-fill passwords/passphrases in the DOM
  $("sshPassword").value = "";
  $("sshPassword").placeholder = profile.hasSshPassword
    ? "Tersimpan aman — kosongkan jika tidak diubah"
    : "Masukkan password server";
  $("passwordSavedHint").textContent = profile.hasSshPassword
    ? "Password sudah tersimpan di server."
    : "";

  $("privateKeyPath").value = profile.privateKeyPath || "";
  $("keyPassphrase").value = "";
  $("keyPassphrase").placeholder = profile.hasKeyPassphrase
    ? "Tersimpan aman — kosongkan jika tidak diubah"
    : "Kosongkan jika key tidak memiliki passphrase";
  $("passphraseSavedHint").textContent = profile.hasKeyPassphrase
    ? "Passphrase sudah tersimpan di server."
    : "";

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

function renderInstallAndSettings(data) {
  const host = window.location.hostname;
  const isLocalHost = host === "localhost" || host === "127.0.0.1";
  const urls =
    isLocalHost && data.serverInfo?.lanUrls?.length
      ? data.serverInfo.lanUrls
      : [window.location.origin];

  const descEl = $("lanUrlDesc");
  if (descEl) {
    descEl.textContent = isLocalHost
      ? "Pastikan ponsel dan komputer berada di jaringan Wi-Fi yang sama, lalu buka alamat berikut di browser ponsel"
      : "Buka alamat resmi berikut di browser ponsel Anda untuk mengakses dan memasang Arva Nexmus";
  }

  const container = $("lanUrlList");
  container.innerHTML = urls
    .map(
      (u) => `
      <div class="lan-url-row">
        <code>${escapeHtml(u)}</code>
        <button type="button" class="btn btn-secondary btn-sm btn-copy-url" data-url="${escapeHtml(u)}">Salin Alamat</button>
      </div>`
    )
    .join("");

  $("sysHostname").textContent = data.serverInfo?.hostname || "—";
  $("sysPort").textContent = data.serverInfo?.port ? String(data.serverInfo.port) : "—";

  const curUser = data.currentUser;
  const userEl = $("sysCurrentUser");
  if (userEl && curUser) {
    userEl.textContent = `${curUser.name} (@${curUser.username}) · ${curUser.role === "admin" ? "Administrator" : "Pengguna"}`;
  }

  const adminCard = $("adminUsersCard");
  if (adminCard) {
    const isAdmin = curUser?.role === "admin";
    adminCard.classList.toggle("hidden", !isAdmin);
    if (isAdmin && state.page === "settings") {
      void loadAdminUsers();
    }
  }
}

async function loadAdminUsers() {
  try {
    const res = await api("/api/admin/users");
    renderAdminUsers(res.users || [], Boolean(res.allowSelfRegister));
  } catch {
    /* ignore if non-admin */
  }
}

function renderAdminUsers(users, allowSelfRegister) {
  $("btnRegOpen")?.classList.toggle("active", allowSelfRegister);
  $("btnRegClosed")?.classList.toggle("active", !allowSelfRegister);

  const tbody = $("adminUsersTableBody");
  if (!tbody) return;
  const meId = state.data?.currentUser?.id;
  tbody.innerHTML = users
    .map(
      (u) => `
      <tr>
        <td><div class="cell-primary">${escapeHtml(u.name || u.username)}</div></td>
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
}

function renderActivityList(items) {
  const list = $("activityList");
  const empty = $("activityEmptyState");
  if (!items || !items.length) {
    list.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");
  const catLabel = {
    account: "Akun",
    connection: "Koneksi",
    backup: "Backup",
    system: "Sistem",
  };
  list.innerHTML = items
    .map(
      (item) => `
      <div class="activity-item">
        <span class="activity-dot level-${escapeHtml(item.level || "info")}"></span>
        <div class="activity-body">
          <div class="activity-top">
            <strong>${escapeHtml(item.title)}</strong>
            <span class="activity-time">${escapeHtml(formatDate(item.timestamp))}</span>
          </div>
          ${item.detail ? `<p class="activity-detail">${escapeHtml(item.detail)}</p>` : ""}
        </div>
        <span class="badge badge-neutral">${escapeHtml(catLabel[item.category] || "Sistem")}</span>
      </div>`
    )
    .join("");
}

function applyState(data, refillForm = true) {
  state.data = data;
  renderGlobalConnectionIndicators(data);
  renderOverview(data);
  renderAccounts();
  renderInstallAndSettings(data);
  if (refillForm) {
    fillConnectionForm(data.profile, data.vpsProfiles, data.activeVpsProfileId);
  }
}

// --- Data Loaders ---
async function loadState(refillForm = true) {
  try {
    const data = await api("/api/state");
    applyState(data, refillForm);
  } catch (e) {
    toast(`Tidak dapat memuat data server: ${e.message}`, "error");
  }
}

async function loadActivity() {
  try {
    const res = await api("/api/activity");
    state.activities = res.items || [];
    renderActivityList(state.activities);
  } catch (e) {
    toast(`Gagal memuat riwayat aktivitas: ${e.message}`, "error");
  }
}

// --- Bind All Events ---
function bindEvents() {
  // Navigation clicks
  document.addEventListener("click", (e) => {
    const navTarget = e.target.closest("[data-nav]");
    if (navTarget) {
      e.preventDefault();
      navigate(navTarget.dataset.nav);
      return;
    }

    const copyEmailBtn = e.target.closest(".btn-copy-email");
    if (copyEmailBtn) {
      copyText(copyEmailBtn.dataset.email).then(() => toast("Email disalin ke clipboard.", "success"));
      return;
    }

    const copyUrlBtn = e.target.closest(".btn-copy-url");
    if (copyUrlBtn) {
      copyText(copyUrlBtn.dataset.url).then(() => toast("Alamat berhasil disalin.", "success"));
      return;
    }

    const editBtn = e.target.closest(".btn-edit-acc");
    if (editBtn) {
      const acc = (state.data?.accounts || []).find((a) => a.id === editBtn.dataset.id);
      if (acc) openAccountModal(acc);
      return;
    }

    const delBtn = e.target.closest(".btn-del-acc");
    if (delBtn) {
      const acc = (state.data?.accounts || []).find((a) => a.id === delBtn.dataset.id);
      if (!acc) return;
      openConfirmModal({
        title: "Hapus Akun?",
        desc: `Akun "${acc.label}" akan dihapus dari daftar. Tindakan ini tidak dapat dibatalkan.`,
        okLabel: "Ya, Hapus",
      }).then(async (confirmed) => {
        if (!confirmed) return;
        try {
          const res = await api(`/api/accounts/${acc.id}`, { method: "DELETE" });
          state.data.accounts = res.accounts;
          renderOverview(state.data);
          renderAccounts();
          toast(`Akun "${acc.label}" telah dihapus.`, "info");
        } catch (err) {
          toast(err.message, "error");
        }
      });
      return;
    }

    const delUserBtn = e.target.closest(".btn-del-user");
    if (delUserBtn) {
      const uid = delUserBtn.dataset.userid;
      const uname = delUserBtn.dataset.username;
      openConfirmModal({
        title: "Hapus Pengguna?",
        desc: `Pengguna "@${uname}" beserta seluruh data workspace miliknya akan dihapus permanen.`,
        okLabel: "Hapus Pengguna",
      }).then(async (confirmed) => {
        if (!confirmed) return;
        try {
          const res = await api(`/api/admin/users/${uid}`, { method: "DELETE" });
          toast(res.message || "Pengguna dihapus.", "info");
          void loadAdminUsers();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    }
  });

  // Sidebar & Drawer toggles
  $("btnToggleSidebar").addEventListener("click", () => {
    const isCollapsed = $("appShell").classList.contains("sidebar-collapsed");
    applySidebarMode(isCollapsed ? "expanded" : "collapsed");
  });
  $("btnOpenDrawer").addEventListener("click", openDrawer);
  $("btnCloseDrawer").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);

  // Theme toggles
  $("btnThemeToggle").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  // Logout
  $("btnLogout").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  });

  // Change admin login password
  const changePassForm = $("changePasswordForm");
  if (changePassForm) {
    changePassForm.addEventListener("submit", async (e) => {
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
        toast(res.message || "Password login berhasil diperbarui.", "success");
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  }
  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme));
  });
  document.querySelectorAll("[data-set-sidebar]").forEach((btn) => {
    btn.addEventListener("click", () => applySidebarMode(btn.dataset.setSidebar));
  });

  // Add account triggers
  $("btnOverviewAddAccount").addEventListener("click", () => openAccountModal(null));
  $("btnAddAccount").addEventListener("click", () => openAccountModal(null));
  $("btnEmptyAddAccount").addEventListener("click", () => openAccountModal(null));

  // Account Modal
  $("btnCloseAccountModal").addEventListener("click", closeAccountModal);
  $("btnCancelAccountModal").addEventListener("click", closeAccountModal);
  $("accountModalBackdrop").addEventListener("click", (e) => {
    if (e.target === $("accountModalBackdrop")) closeAccountModal();
  });

  $("accountModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = $("btnSubmitAccountModal");
    submitBtn.disabled = true;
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
      closeAccountModal();
      toast(id ? "Perubahan akun disimpan." : "Akun baru berhasil ditambahkan.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Account search & filter
  $("accountSearch").addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    renderAccounts();
  });
  $("accountStatusFilter").addEventListener("change", (e) => {
    state.statusFilter = e.target.value;
    renderAccounts();
  });

  // Prompt & Confirm modals
  $("btnClosePromptModal").addEventListener("click", () => closePromptModal(null));
  $("btnCancelPromptModal").addEventListener("click", () => closePromptModal(null));
  $("btnOkPromptModal").addEventListener("click", () => closePromptModal($("promptModalInput").value.trim()));
  $("promptModalInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") closePromptModal($("promptModalInput").value.trim());
    if (e.key === "Escape") closePromptModal(null);
  });

  $("btnCancelConfirm").addEventListener("click", () => closeConfirmModal(false));
  $("btnOkConfirm").addEventListener("click", () => closeConfirmModal(true));

  // Connection form & accordion
  $("sshAuth").addEventListener("change", syncAuthFields);
  $("btnAdvancedAccordion").addEventListener("click", () => {
    const panel = $("advancedPanel");
    const expanded = !panel.classList.contains("hidden");
    panel.classList.toggle("hidden", expanded);
    $("btnAdvancedAccordion").setAttribute("aria-expanded", String(!expanded));
    $("btnAdvancedAccordion").classList.toggle("is-open", !expanded);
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
      toast(res.message || "Pengaturan koneksi disimpan.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Hubungkan / Putuskan
  $("btnToggleConnection").addEventListener("click", async () => {
    const btn = $("btnToggleConnection");
    btn.disabled = true;
    try {
      const isConnected = Boolean(state.data?.proxyOn);
      if (!isConnected) {
        await api("/api/proxy/profile", {
          method: "POST",
          body: JSON.stringify(readConnectionForm()),
        });
        $("btnToggleConnectionLabel").textContent = "Sedang menghubungkan...";
        toast("Sedang menghubungkan ke server...", "info");
        const res = await api("/api/proxy/start", { method: "POST" });
        if (res.state) applyState(res.state, true);
        toast(
          res.ok ? "Berhasil terhubung ke server." : res.message || "Koneksi belum berhasil. Periksa pengaturan Anda dan coba lagi.",
          res.ok ? "success" : "error"
        );
      } else {
        const res = await api("/api/proxy/stop", { method: "POST" });
        if (res.state) applyState(res.state, false);
        toast(res.message || "Koneksi diputuskan.", "info");
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Periksa Koneksi
  $("btnCheckConnection").addEventListener("click", async () => {
    const btn = $("btnCheckConnection");
    btn.disabled = true;
    const origText = btn.querySelector("span").textContent;
    btn.querySelector("span").textContent = "Memeriksa...";
    try {
      const res = await api("/api/proxy/check-ip");
      $("ipLocal").textContent = res.local || "—";
      $("ipProxy").textContent = res.viaProxy || "—";
      $("ipCountry").textContent = res.geo?.countryCode
        ? `${res.geo.countryCode}${res.geo.country ? ` (${res.geo.country})` : ""}`
        : "—";

      const proof = res.egressProof;
      const box = $("egressResultBox");
      if (proof) {
        const levelMap = { ok: "success", warn: "warning", leak: "error", error: "error", off: "neutral" };
        box.className = `alert-box alert-${levelMap[proof.verdict] || "neutral"}`;
        box.innerHTML = `<strong>${escapeHtml(proof.title)}</strong>${(proof.lines || [])
          .map((l) => `<div>${escapeHtml(l)}</div>`)
          .join("")}`;
      }
      toast("Pemeriksaan koneksi selesai.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.querySelector("span").textContent = origText;
    }
  });

  // Switch / Create / Delete VPS Profile
  $("vpsProfileSelect").addEventListener("change", async () => {
    const id = $("vpsProfileSelect").value;
    try {
      const res = await api("/api/vps-profiles/active", {
        method: "POST",
        body: JSON.stringify({ id, formPatch: readConnectionForm() }),
      });
      if (res.state) applyState(res.state, true);
      toast(res.message || "Profil koneksi diganti.", "info");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnNewVpsProfile").addEventListener("click", async () => {
    const name = await openPromptModal({
      title: "Profil Koneksi Baru",
      desc: "Beri nama profil untuk membedakan server Anda (contoh: Server Singapura).",
      placeholder: "Server Singapura",
      okLabel: "Buat Profil",
    });
    if (name === null) return;
    try {
      const res = await api("/api/vps-profiles", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      if (res.state) applyState(res.state, true);
      toast(res.message || "Profil baru dibuat.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnDelVpsProfile").addEventListener("click", async () => {
    const id = $("vpsProfileSelect").value;
    const confirmed = await openConfirmModal({
      title: "Hapus Profil Koneksi?",
      desc: "Profil server yang sedang dipilih akan dihapus permanen.",
      okLabel: "Hapus Profil",
    });
    if (!confirmed) return;
    try {
      const res = await api(`/api/vps-profiles/${id}`, { method: "DELETE" });
      if (res.state) applyState(res.state, true);
      toast(res.message || "Profil dihapus.", "info");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  // Activity refresh
  $("btnRefreshActivity").addEventListener("click", loadActivity);

  // Backup Export & Restore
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
      toast("File backup JSON berhasil diunduh.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("btnRestoreBackup").addEventListener("click", () => {
    $("restoreFileInput").value = "";
    $("restoreFileInput").click();
  });

  $("restoreFileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const count = Array.isArray(parsed.accounts) ? parsed.accounts.length : 0;
      const confirmed = await openConfirmModal({
        title: "Pulihkan Data Backup?",
        desc: `File "${file.name}" berisi ${count} data akun. Akun yang belum ada akan ditambahkan ke daftar Anda.`,
        okLabel: "Pulihkan Data",
      });
      if (!confirmed) return;
      const res = await api("/api/backup/restore", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      if (res.state) applyState(res.state, false);
      toast(res.message || "Pemulihan selesai.", "success");
    } catch (err) {
      toast(`Gagal membaca file backup: ${err.message}`, "error");
    }
  });

  // Admin: toggle self registration & add user
  document.querySelectorAll("[data-self-reg]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const allow = btn.dataset.selfReg === "true";
      try {
        const res = await api("/api/admin/settings", {
          method: "POST",
          body: JSON.stringify({ allowSelfRegister: allow }),
        });
        toast(res.message, "success");
        void loadAdminUsers();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  });

  const adminAddForm = $("adminAddUserForm");
  if (adminAddForm) {
    adminAddForm.addEventListener("submit", async (e) => {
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
        $("newUserName").value = "";
        $("newUserUsername").value = "";
        $("newUserPassword").value = "";
        $("newUserRole").value = "user";
        toast(res.message || "Pengguna ditambahkan.", "success");
        void loadAdminUsers();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  }

  // Hash navigation
  window.addEventListener("hashchange", () => {
    const hash = window.location.hash.replace(/^#/, "");
    if (PAGE_META[hash] && hash !== state.page) navigate(hash);
  });
}

// --- PWA Registration & Install ---
function initPWA() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    $("btnTriggerInstallLabel").textContent = "Pasang Sekarang";
  });

  window.addEventListener("appinstalled", () => {
    state.deferredPrompt = null;
    toast("Arva Nexmus berhasil dipasang di perangkat Anda.", "success");
  });

  $("btnTriggerInstall").addEventListener("click", async () => {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      const { outcome } = await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      if (outcome === "accepted") {
        toast("Menginstal aplikasi ke layar utama...", "success");
      }
      return;
    }
    toast("Gunakan menu browser (⋮ di Chrome Android atau Share di Safari iPhone) sesuai panduan di bawah.", "info");
  });
}

// --- Bootstrap ---
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(localStorage.getItem("tm_theme") || "light");
  applySidebarMode(localStorage.getItem("tm_sidebar") || "expanded");
  bindEvents();
  initPWA();

  const initialPage = window.location.hash.replace(/^#/, "") || "overview";
  navigate(PAGE_META[initialPage] ? initialPage : "overview");
  loadState(true);
});
