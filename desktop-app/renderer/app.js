const api = window.arvaDesktop;
const $ = (id) => document.getElementById(id);

const THEME_STORAGE_KEY = "arva_nexmus_desktop_theme";

const state = {
  data: null,
  search: "",
  filter: "all",
  activated: false,
  submitting: false,
};

const FEEDBACK_ICONS = {
  error: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`,
  warning: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
  success: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>`,
};

function toast(msg) {
  const box = $("toastBox");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

let activeModalResolve = null;

function openInputModal({ title, desc = "", label = "Nama", placeholder = "", defaultValue = "", submitText = "Simpan" }) {
  return new Promise((resolve) => {
    activeModalResolve = resolve;
    $("inputModalTitle").textContent = title;
    $("inputModalDesc").textContent = desc;
    $("inputModalDesc").classList.toggle("hidden", !desc);
    $("inputModalLabel").textContent = label;
    const field = $("inputModalField");
    field.placeholder = placeholder;
    field.value = defaultValue;
    $("inputModalSubmit").textContent = submitText;
    $("inputModal").classList.remove("hidden");
    setTimeout(() => {
      field.focus();
      field.select();
    }, 30);
  });
}

function closeInputModal(value) {
  $("inputModal").classList.add("hidden");
  if (activeModalResolve) {
    const fn = activeModalResolve;
    activeModalResolve = null;
    fn(value);
  }
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* ignore */
  }
  return null;
}

function applyTheme(theme, persist = true) {
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", resolved);
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      /* ignore */
    }
  }
  const btn = $("btnThemeToggle");
  if (btn) btn.textContent = `Tema: ${resolved === "dark" ? "Gelap" : "Terang"}`;
  syncWindowChrome();
}

function syncWindowChrome() {
  const theme = document.documentElement.getAttribute("data-theme") || "dark";
  const title = state.activated
    ? "Arva Nexmus — Workspace"
    : "Arva Nexmus — Aktivasi Lisensi";
  document.title = title;
  const tb = $("titlebarTitle");
  if (tb) tb.textContent = title;
  if (api && typeof api.setWindowChrome === "function") {
    void api.setWindowChrome({ title, theme, mode: state.activated ? "workspace" : "activation" });
  }
}

function showGateFeedback(kind, title, message) {
  const box = $("gateFeedback");
  const wrap = $("licenseInputWrap");
  box.className = `gate-feedback type-${kind}`;
  $("gateFeedbackIcon").innerHTML = FEEDBACK_ICONS[kind] || FEEDBACK_ICONS.error;
  $("gateFeedbackTitle").textContent = title;
  $("gateFeedbackMsg").textContent = message;
  box.classList.remove("hidden");

  wrap.classList.remove("is-error", "is-success");
  if (kind === "success") {
    wrap.classList.add("is-success");
  } else {
    wrap.classList.add("is-error");
    const card = $("gateCard");
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  }
}

function clearGateFeedback() {
  $("gateFeedback").classList.add("hidden");
  $("licenseInputWrap").classList.remove("is-error", "is-success");
}

function setActivateButtonState(mode) {
  const btn = $("btnActivateLicense");
  const label = $("btnActivateLabel");
  const input = $("licenseKeyInput");
  const pasteBtn = $("btnPasteKey");

  btn.classList.remove("is-loading", "is-success");
  if (mode === "loading") {
    btn.disabled = true;
    input.disabled = true;
    pasteBtn.disabled = true;
    btn.classList.add("is-loading");
    label.textContent = "Memeriksa lisensi…";
  } else if (mode === "success") {
    btn.disabled = true;
    input.disabled = true;
    pasteBtn.disabled = true;
    btn.classList.add("is-success");
    label.textContent = "Lisensi terverifikasi";
  } else {
    btn.disabled = false;
    input.disabled = false;
    pasteBtn.disabled = false;
    label.textContent = "Aktifkan perangkat";
  }
}

function classifyErrorTitle(errorType, message) {
  if (errorType === "quota") return "Kuota perangkat penuh";
  if (errorType === "network") return "Layanan tidak terjangkau";
  if (errorType === "invalid") return "Kunci lisensi tidak valid";
  const lower = String(message || "").toLowerCase();
  if (/kuota|batas|penuh|maksimal|slot/.test(lower)) return "Kuota perangkat penuh";
  if (/menghubungi|jaringan|timeout|terjangkau|internet/.test(lower)) return "Layanan tidak terjangkau";
  return "Aktivasi belum berhasil";
}

function navigate(page) {
  const titles = {
    overview: ["Ringkasan", "Kelola akun Muse multi-session secara lokal lewat proxy VPS"],
    accounts: ["Kelola Akun", "Buka jendela Muse ukuran mobile terisolasi per akun"],
    musepool: ["NexPool", "Ruang percakapan multi-akun AI, Video Panjang, Soul Skill & Media Vault lokal"],
    connection: ["Koneksi VPS", "Hubungkan VPS dan periksa alamat koneksi jendela Muse"],
    license: ["Lisensi & Pengaturan", "Informasi lisensi perangkat aktif"],
  };
  const [t, s] = titles[page] || titles.overview;
  $("pageTitle").textContent = t;
  $("pageSub").textContent = s;
  document.body.classList.toggle("is-nexpool-page", page === "musepool");
  document.body.classList.toggle("is-vps-page", page === "connection");
  document.body.classList.toggle("is-license-page", page === "license");
  document.body.classList.toggle("is-accounts-page", page === "accounts");
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.dataset.page === page));
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.nav === page));
  if (page === "accounts" && typeof window.__arvaOnShowAccounts === "function") {
    window.__arvaOnShowAccounts();
  }
  if (page === "musepool" && typeof window.__arvaOnShowMusePool === "function") {
    void window.__arvaOnShowMusePool();
  }
  if (page === "connection" && typeof window.__arvaOnShowConnection === "function") {
    window.__arvaOnShowConnection();
  }
  if (page === "license" && typeof window.__arvaOnShowLicense === "function") {
    window.__arvaOnShowLicense();
  }
}
window.__arvaNavigate = navigate;

function renderLicenseGate(licStatus) {
  $("gateDeviceId").textContent = licStatus.deviceId || "—";
  $("gateServerUrl").textContent = licStatus.serverUrl || "—";

  const active = Boolean(licStatus.activated);
  state.activated = active;

  // Respect saved user theme; default dark on activation screen, light on workspace
  const saved = getSavedTheme();
  if (!saved) {
    applyTheme(active ? "light" : "dark", false);
  } else {
    applyTheme(saved, false);
  }

  if (!active && licStatus.lastError) {
    const title = classifyErrorTitle(null, licStatus.lastError);
    showGateFeedback("error", title, licStatus.lastError);
  }

  $("licenseGate").classList.remove("gate-exit");
  $("licenseGate").classList.toggle("hidden", active);
  $("desktopApp").classList.toggle("hidden", !active);

  if (!active) {
    setActivateButtonState("idle");
    setTimeout(() => $("licenseKeyInput")?.focus(), 40);
  }
}

const AVATAR_PRESETS = {
  muse: "assets/muse-mascot.png",
  siera: "assets/avatar_siera.webp",
  arka: "assets/avatar_arka.webp",
  lyra: "assets/avatar_lyra.webp",
  nova: "assets/avatar_nova.webp",
};

function resolveAccountAvatar(raw) {
  const val = String(raw || "muse").trim();
  if (val.startsWith("data:image/")) return { src: val, isPhoto: true, key: "custom" };
  if (AVATAR_PRESETS[val]) return { src: AVATAR_PRESETS[val], isPhoto: val !== "muse", key: val };
  return { src: AVATAR_PRESETS.muse, isPhoto: false, key: "muse" };
}
window.__arvaResolveAvatar = resolveAccountAvatar;

function renderState(d) {
  state.data = d;
  const list = d.accounts || [];
  const openSet = new Set(d.museWindowsOpen || []);
  const rt = d.museRuntime || { openCount: 0, maxWindows: 0 };

  $("kpiTotal").textContent = list.length;
  $("kpiReady").textContent = list.filter((a) => a.status === "ready").length;
  $("kpiOpen").textContent = rt.maxWindows > 0 ? `${rt.openCount}/${rt.maxWindows}` : `${rt.openCount}`;
  $("kpiConn").textContent = d.proxyOn ? "Terhubung" : "Tidak Terhubung";
  $("kpiConnCard")?.classList.toggle("is-connected", Boolean(d.proxyOn));
  $("kpiConnPulse")?.classList.toggle("on", Boolean(d.proxyOn));
  $("navAccCount").textContent = list.length;
  $("navConnDot").classList.toggle("on", Boolean(d.proxyOn));
  $("sideDot").classList.toggle("on", Boolean(d.proxyOn));
  $("sideConnText").textContent = d.proxyOn ? "Terhubung" : "Tidak Terhubung";
  $("sideRuntimeText").textContent = rt.maxWindows > 0 ? `Muse ${rt.openCount}/${rt.maxWindows}` : `Muse ${rt.openCount} aktif`;

  const proxyBtn = $("btnToggleProxy");
  if (proxyBtn) {
    proxyBtn.textContent = d.proxyOn ? "Putuskan Koneksi" : "Hubungkan";
    proxyBtn.classList.toggle("btn-danger", Boolean(d.proxyOn));
    proxyBtn.classList.toggle("btn-primary", !d.proxyOn);
  }

  const lic = d.license?.license;
  if ($("licKey")) $("licKey").textContent = lic?.key || "—";
  if ($("licOwner")) $("licOwner").textContent = lic?.ownerName || "—";
  if ($("licDevices")) $("licDevices").textContent = lic ? `${lic.usedDevices} / ${lic.maxDevices} perangkat` : "—";
  if ($("licDeviceId")) $("licDeviceId").textContent = d.license?.deviceId || "—";
  if (typeof window.__arvaLicenseOnState === "function") {
    window.__arvaLicenseOnState(d);
  }

  const AVATAR_PRESETS = {
    muse: "assets/muse-mascot.png",
    siera: "assets/avatar_siera.webp",
    arka: "assets/avatar_arka.webp",
    lyra: "assets/avatar_lyra.webp",
    nova: "assets/avatar_nova.webp",
  };
  const resolveAvatar = (raw) => {
    const val = String(raw || "muse").trim();
    if (val.startsWith("data:image/")) return { src: val, isPhoto: true, key: "custom" };
    if (AVATAR_PRESETS[val]) return { src: AVATAR_PRESETS[val], isPhoto: val !== "muse", key: val };
    return { src: AVATAR_PRESETS.muse, isPhoto: false, key: "muse" };
  };
  const icoPencil = `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

  const statusLabels = {
    draft: { text: "Draft", cls: "pill-draft" },
    registering: { text: "Sedang Daftar", cls: "pill-registering" },
    ready: { text: "Siap Pakai", cls: "pill-ready" },
    blocked: { text: "Diblokir", cls: "pill-blocked" },
  };
  const icoLaunch = `<svg class="btn-ico ico-launch" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>`;

  const recent = list.slice(0, 5);
  $("recentAccountsList").innerHTML = recent.length
    ? recent
        .map((a) => {
          const st = statusLabels[a.status] || statusLabels.draft;
          const isOpen = openSet.has(a.id);
          const av = resolveAvatar(a.avatar);
          return `
      <div class="list-row recent-row">
        <div class="recent-left">
          <button type="button" class="mascot-avatar mascot-sm btn-pick-avatar ${av.isPhoto ? "is-photo" : ""} ${isOpen ? "is-live" : ""}" data-id="${escapeHtml(a.id)}" title="Klik untuk ganti ikon / avatar">
            <img src="${escapeHtml(av.src)}" alt="${escapeHtml(a.label)}" />
            <span class="mascot-edit-badge">${icoPencil}</span>
            ${isOpen ? `<span class="mascot-live-dot" title="Jendela aktif"></span>` : ""}
          </button>
          <div class="recent-meta">
            <div class="recent-title-line">
              <strong>${escapeHtml(a.label)}</strong>
              <span class="status-pill ${st.cls}">${st.text}</span>
            </div>
            <div class="muted">${escapeHtml(a.email || "Email belum diisi")}</div>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-sm btn-vivid btn-open-muse" data-id="${escapeHtml(a.id)}">
          <span>Buka Muse</span>${icoLaunch}
        </button>
      </div>`;
        })
        .join("")
    : `<p class="muted">Belum ada akun. Klik "+ Tambah Akun" untuk mulai.</p>`;

  if (typeof window.__arvaVpsOnState === "function") {
    window.__arvaVpsOnState(d);
  }

  renderCloudVmOverview(list, d.systemResources);
  renderAccounts(list, openSet);
}

const probingAccountIds = new Set();
let probingAllVm = false;

function formatGbNum(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  const n = Number(val);
  return n >= 10 ? `${Math.round(n * 10) / 10} GB` : `${Math.round(n * 100) / 100} GB`;
}

function formatShortTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function renderCloudVmOverview(list, sysRes) {
  const readyList = (list || []).filter((a) => a.status === "ready");
  const verifiedList = (list || []).filter((a) => a.vmInfo && a.vmInfo.status === "verified");
  const checkedList = (list || []).filter((a) => a.vmInfo && a.vmInfo.checkedAt);

  let totalVcpu = 0;
  let hasVcpu = false;
  let totalRamGb = 0;
  let hasRam = false;
  let totalDiskGb = 0;
  let hasDisk = false;

  for (const a of verifiedList) {
    const v = a.vmInfo;
    if (Number.isFinite(Number(v.vcpu)) && Number(v.vcpu) > 0) {
      totalVcpu += Number(v.vcpu);
      hasVcpu = true;
    }
    if (Number.isFinite(Number(v.ramTotalGb)) && Number(v.ramTotalGb) > 0) {
      totalRamGb += Number(v.ramTotalGb);
      hasRam = true;
    }
    if (Number.isFinite(Number(v.diskTotalGb)) && Number(v.diskTotalGb) > 0) {
      totalDiskGb += Number(v.diskTotalGb);
      hasDisk = true;
    }
  }

  const badgeEl = $("vmVerifiedBadge");
  if (badgeEl) {
    badgeEl.textContent = `${verifiedList.length} / ${readyList.length} terverifikasi`;
    badgeEl.className = `vm-chip ${verifiedList.length > 0 ? "vm-chip-ok" : "vm-chip-neutral"}`;
  }
  if ($("vmTotalVcpu")) $("vmTotalVcpu").textContent = hasVcpu ? `${totalVcpu} vCPU` : "—";
  if ($("vmTotalRam")) $("vmTotalRam").textContent = hasRam ? formatGbNum(totalRamGb) : "—";
  if ($("vmTotalDisk")) $("vmTotalDisk").textContent = hasDisk ? formatGbNum(totalDiskGb) : "—";

  const noteEl = $("vmPoolNote");
  if (noteEl) {
    if (verifiedList.length > 0) {
      noteEl.textContent = `Total gabungan dari ${verifiedList.length} akun Muse terverifikasi (${readyList.length} akun Siap Pakai di pool).`;
    } else if (checkedList.length > 0) {
      noteEl.textContent = `${checkedList.length} akun sudah dicek, namun Muse tidak mengekspos info hardware VM untuk akun tersebut.`;
    } else if (readyList.length > 0) {
      noteEl.textContent = `Ada ${readyList.length} akun Siap Pakai. Klik "Cek VM Akun Siap" untuk membaca kapasitas asli tiap cloud computer Muse.`;
    } else {
      noteEl.textContent = "Belum ada akun berstatus Siap Pakai (Live). Selesaikan login akun Muse terlebih dahulu.";
    }
  }

  const probeAllBtn = $("btnProbeAllVm");
  if (probeAllBtn) {
    probeAllBtn.disabled = probingAllVm || readyList.length === 0;
    probeAllBtn.textContent = probingAllVm ? "Memeriksa VM…" : "Cek VM Akun Siap";
  }

  // Right panel: Local RAM & Smart Memory Guard
  const r = sysRes || null;
  if (r && r.totalRamMb > 0) {
    const freeGb = (r.freeRamMb / 1024).toFixed(1);
    const totalGb = (r.totalRamMb / 1024).toFixed(1);
    if ($("ramFreeLabel")) $("ramFreeLabel").textContent = `Sisa RAM: ${freeGb} GB / ${totalGb} GB`;
    if ($("ramPctLabel")) $("ramPctLabel").textContent = `${r.usedRamPct}% terpakai`;
    const fill = $("ramMeterFill");
    if (fill) {
      fill.style.width = `${r.usedRamPct}%`;
      fill.classList.toggle("is-warn", Boolean(r.lowMemMode || r.usedRamPct >= 82));
    }
    const modeBadge = $("ramGuardModeBadge");
    if (modeBadge) {
      modeBadge.textContent = r.lowMemMode ? "Mode Antre 1-per-1" : `Mode Paralel (${r.effectiveConcurrency}x)`;
      modeBadge.className = `vm-chip ${r.lowMemMode ? "vm-chip-warn" : "vm-chip-ok"}`;
    }
    const guardNote = $("ramGuardNote");
    if (guardNote) {
      guardNote.textContent = r.lowMemMode
        ? `RAM bebas < ${(r.lowMemThresholdMb / 1024).toFixed(1)} GB — NexPool otomatis antre 1-per-1 & auto-hibernate worker ${r.hibernateDelaySec} dtk.`
        : `Rekomendasi aman: ~${r.recommendedSafeAccounts} akun bersamaan · Auto-hibernate worker: ${r.hibernateDelaySec} dtk.`;
    }
  }
}

function renderAccounts(list, openSet) {
  if (typeof window.__arvaAccountsRender === "function") {
    window.__arvaAccountsRender(
      state.data
        ? { ...state.data, accounts: list, museWindowsOpen: Array.from(openSet || []) }
        : { accounts: list, museWindowsOpen: Array.from(openSet || []), proxyOn: false }
    );
    return;
  }
  const legacyList = $("accountsList");
  if (!legacyList) return;
  const q = state.search.toLowerCase();
  const filtered = list.filter((a) => {
    if (state.filter !== "all" && a.status !== state.filter) return false;
    if (q && !`${a.label} ${a.email}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const AVATAR_PRESETS = {
    muse: "assets/muse-mascot.png",
    siera: "assets/avatar_siera.webp",
    arka: "assets/avatar_arka.webp",
    lyra: "assets/avatar_lyra.webp",
    nova: "assets/avatar_nova.webp",
  };
  const resolveAvatar = (raw) => {
    const val = String(raw || "muse").trim();
    if (val.startsWith("data:image/")) return { src: val, isPhoto: true, key: "custom" };
    if (AVATAR_PRESETS[val]) return { src: AVATAR_PRESETS[val], isPhoto: val !== "muse", key: val };
    return { src: AVATAR_PRESETS.muse, isPhoto: false, key: "muse" };
  };
  const icoPencil = `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
  const icoLaunch = `<svg class="btn-ico ico-launch" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>`;
  const icoSignup = `<svg class="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/></svg>`;
  const icoSave = `<svg class="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`;
  const icoReset = `<svg class="btn-ico ico-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`;
  const icoTrash = `<svg class="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>`;
  const icoCpu = `<svg class="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>`;

  const STATUS_META = {
    ready: {
      label: "Siap Pakai (Live)",
      cls: "status-ready",
      hint: "Terverifikasi live di Muse · Siap masuk NexPool",
    },
    registering: {
      label: "Sedang Daftar",
      cls: "status-registering",
      hint: "Belum login / sedang daftar · Belum bisa masuk NexPool",
    },
    draft: {
      label: "Draft",
      cls: "status-draft",
      hint: "Belum diverifikasi · Buka Muse untuk deteksi otomatis",
    },
    blocked: {
      label: "Diblokir",
      cls: "status-blocked",
      hint: "Terdeteksi dibatasi/diblokir · Tidak aktif di NexPool",
    },
  };

  $("accountsList").innerHTML = filtered.length
    ? filtered
        .map((a) => {
          const isOpen = openSet.has(a.id);
          const stKey = ["draft", "registering", "ready", "blocked"].includes(a.status) ? a.status : "draft";
          const stMeta = STATUS_META[stKey] || STATUS_META.draft;
          const liveNote = a.statusReason || stMeta.hint;
          const av = resolveAvatar(a.avatar);
          const vm = a.vmInfo || null;
          const isProbing = probingAccountIds.has(a.id);
          let vmStripHtml = "";
          if (vm && vm.status === "verified") {
            const parts = [];
            if (vm.vcpu) parts.push(`${vm.vcpu} vCPU`);
            if (vm.ramTotalGb) parts.push(`${formatGbNum(vm.ramTotalGb)} RAM`);
            if (vm.diskTotalGb) {
              const freePart = vm.diskFreeGb ? ` (sisa ${formatGbNum(vm.diskFreeGb)})` : "";
              parts.push(`${formatGbNum(vm.diskTotalGb)} Disk${freePart}`);
            }
            const tStr = formatShortTime(vm.checkedAt);
            vmStripHtml = `
              <div class="acc-vm-strip is-verified" title="${escapeHtml(vm.osName || vm.reason || "")}">
                <span class="acc-vm-strip-vals">VM: ${escapeHtml(parts.join(" · "))}</span>
                ${tStr ? `<span class="acc-vm-strip-time">Dicek ${escapeHtml(tStr)}</span>` : ""}
              </div>`;
          } else if (vm && vm.status === "unavailable") {
            const tStr = formatShortTime(vm.checkedAt);
            vmStripHtml = `
              <div class="acc-vm-strip" title="${escapeHtml(vm.reason || "")}">
                <span>VM: Tidak diekspos Muse</span>
                ${tStr ? `<span class="acc-vm-strip-time">Dicek ${escapeHtml(tStr)}</span>` : ""}
              </div>`;
          }
          return `
      <article class="acc-card ${isOpen ? "is-open" : ""}">
        <div class="acc-top">
          <div class="acc-identity">
            <button type="button" class="mascot-avatar mascot-xs btn-pick-avatar ${av.isPhoto ? "is-photo" : ""} ${isOpen ? "is-live" : ""}" data-id="${escapeHtml(a.id)}" title="Klik untuk ganti ikon / avatar">
              <img src="${escapeHtml(av.src)}" alt="${escapeHtml(a.label)}" />
              <span class="mascot-edit-badge">${icoPencil}</span>
              ${isOpen ? `<span class="mascot-live-dot" title="Jendela aktif"></span>` : ""}
            </button>
            <div class="acc-title-wrap">
              <strong>${escapeHtml(a.label)}</strong>
              ${isOpen ? `<span class="badge badge-success">Terbuka</span>` : ""}
            </div>
          </div>
          <span class="acc-live-pill ${stMeta.cls}" title="${escapeHtml(liveNote)}">
            <span class="acc-live-dot" aria-hidden="true"></span>
            <span>${escapeHtml(stMeta.label)}</span>
          </span>
        </div>
        <div class="acc-status-hint">${escapeHtml(liveNote)}</div>
        ${vmStripHtml}
        <div class="acc-email-row">
          <input class="input acc-email-inp" data-id="${escapeHtml(a.id)}" type="email" value="${escapeHtml(a.email || "")}" placeholder="nama@gmail.com (disarankan Gmail)" />
          <button type="button" class="btn btn-soft-emerald btn-sm btn-save-acc" data-id="${escapeHtml(a.id)}">${icoSave}<span>Simpan</span></button>
        </div>
        <div class="acc-actions">
          <button type="button" class="btn btn-primary btn-sm btn-vivid btn-open-muse" data-id="${escapeHtml(a.id)}"><span>Buka Muse</span>${icoLaunch}</button>
          <button type="button" class="btn btn-soft-blue btn-sm btn-open-signup" data-id="${escapeHtml(a.id)}">${icoSignup}<span>Buka Daftar</span></button>
          <button type="button" class="btn btn-secondary btn-sm btn-probe-vm" data-id="${escapeHtml(a.id)}" ${isProbing ? "disabled" : ""} title="Baca kapasitas Cloud VM asli dari sesi Muse">${icoCpu}<span>${isProbing ? "Mengecek…" : "Cek VM"}</span></button>
          <button type="button" class="btn btn-secondary btn-sm btn-spin-hover btn-reset-sess" data-id="${escapeHtml(a.id)}">${icoReset}<span>Reset Session</span></button>
          <button type="button" class="btn btn-soft-danger btn-sm btn-del-acc" data-id="${escapeHtml(a.id)}">${icoTrash}<span>Hapus</span></button>
        </div>
      </article>`;
        })
        .join("")
    : `<p class="muted">Belum ada akun yang cocok.</p>`;
}

function syncAuth() {
  const isUdp = $("connectionMode").value === "socks5udp";
  const isKey = $("sshAuth").value === "privateKey";
  document.querySelectorAll(".ssh-only").forEach((el) => el.classList.toggle("hidden", isUdp));
  document.querySelectorAll(".udp-only").forEach((el) => el.classList.toggle("hidden", !isUdp));
  if (!isUdp) {
    $("wrapPass").classList.toggle("hidden", isKey);
    $("wrapKey").classList.toggle("hidden", !isKey);
    $("wrapKeyPass").classList.toggle("hidden", !isKey);
  }
}

function readProxyForm() {
  return {
    connectionMode: $("connectionMode").value || "ssh",
    vpsProfileName: $("vpsProfileName").value.trim(),
    vpsIp: $("vpsIp").value.trim(),
    sshPort: Number($("sshPort").value) || 22,
    sshUser: $("sshUser").value.trim() || "root",
    sshAuth: $("sshAuth").value,
    sshPassword: $("sshPassword").value,
    privateKeyPath: $("privateKeyPath").value.trim(),
    keyPassphrase: $("keyPassphrase").value,
    udpPort: Number($("udpPort").value) || 10808,
    udpUser: $("udpUser").value.trim() || "arva",
    udpPassword: $("udpPassword").value,
    localPort: Number($("localPort").value) || 1080,
    museMaxWindows: Math.max(0, Number($("museMaxWindows").value) || 0),
    museIdleMinutes: Math.max(0, Number($("museIdleMinutes").value) || 0),
    museSignupUrl: $("museSignupUrl").value.trim() || "https://muse.ai/join",
  };
}

let latestReleaseInfo = null;
let isInstallingUpdate = false;
let updateBannerDismissed = false;

function setUpdateProgressUi(show, percent = 0, text = "") {
  const wraps = [$("updateBannerProgressWrap"), $("updateCardProgressWrap")];
  const bars = [$("updateBannerProgressBar"), $("updateCardProgressBar")];
  const labels = [$("updateBannerProgressText"), $("updateCardProgressText")];
  wraps.forEach((w) => w && w.classList.toggle("hidden", !show));
  bars.forEach((b) => { if (b) b.style.width = `${Math.max(0, Math.min(100, percent))}%`; });
  labels.forEach((l) => { if (l) l.textContent = text; });
  if (typeof window.__arvaLicenseOnProgress === "function") {
    window.__arvaLicenseOnProgress({ show, percent, text, installing: isInstallingUpdate });
  }
}

async function triggerOneClickUpdate() {
  if (!latestReleaseInfo || !latestReleaseInfo.downloadUrl || isInstallingUpdate) return;
  isInstallingUpdate = true;
  const btns = [$("btnBannerInstallUpdate"), $("btnDownloadUpdate")];
  btns.forEach((b) => {
    if (b) {
      b.disabled = true;
      b.textContent = "Memperbarui…";
    }
  });
  setUpdateProgressUi(true, 3, `Menyiapkan unduhan v${latestReleaseInfo.version}…`);

  try {
    const res = await api.installUpdate({
      downloadUrl: latestReleaseInfo.downloadUrl,
      sha256: latestReleaseInfo.sha256 || "",
      version: latestReleaseInfo.version || "",
      fileName: latestReleaseInfo.fileName || "",
      portableDownloadUrl: latestReleaseInfo.portableDownloadUrl || "",
      portableFileName: latestReleaseInfo.portableFileName || "",
      portableSha256: latestReleaseInfo.portableSha256 || "",
    });
    if (!res?.ok) {
      toast(res?.message || "Gagal memperbarui aplikasi.");
      setUpdateProgressUi(false);
    } else {
      toast(res.message || "Pembaruan selesai!");
    }
  } catch (e) {
    toast(String(e?.message || e || "Gagal memperbarui aplikasi."));
    setUpdateProgressUi(false);
  } finally {
    isInstallingUpdate = false;
    if (typeof window.__arvaLicenseOnProgress === "function") {
      window.__arvaLicenseOnProgress({ show: false, percent: 0, text: "", installing: false });
    }
    btns.forEach((b) => {
      if (b) {
        b.disabled = false;
        b.textContent = "Update Sekarang (1-Klik)";
      }
    });
  }
}
window.__arvaInstallUpdate = triggerOneClickUpdate;

async function checkAppUpdate(manual = false) {
  if (!api || typeof api.checkUpdate !== "function") return;
  const statusEl = $("updateStatusText");
  const dlBtn = $("btnDownloadUpdate");
  const logEl = $("changelogList");
  const banner = $("updateBanner");
  if (manual && statusEl) statusEl.textContent = "Memeriksa pembaruan…";
  if (typeof window.__arvaLicenseOnUpdate === "function") {
    window.__arvaLicenseOnUpdate({ checking: true });
  }

  let res;
  try {
    res = await api.checkUpdate();
  } catch (e) {
    res = { ok: false, message: String(e?.message || "Tidak dapat terhubung") };
  }
  if (typeof window.__arvaLicenseOnUpdate === "function") {
    window.__arvaLicenseOnUpdate(res);
  }
  if (!res?.ok) {
    if (statusEl) statusEl.textContent = `Versi terpasang: v${res?.currentVersion || "1.0.0"} · ${res?.message || "Tidak dapat terhubung"}`;
    if (manual) toast(res?.message || "Gagal memeriksa pembaruan.");
    return;
  }

  if (res.updateAvailable && res.latestRelease) {
    latestReleaseInfo = res.latestRelease;
    const dateStr = res.latestRelease.releaseDate ? ` · ${res.latestRelease.releaseDate}` : "";
    if (statusEl) {
      statusEl.textContent = `Pembaruan tersedia: v${res.latestVersion}${dateStr} (terpasang v${res.currentVersion})`;
    }
    if (dlBtn) dlBtn.classList.toggle("hidden", !latestReleaseInfo.downloadUrl);

    if (banner && (!updateBannerDismissed || manual)) {
      const titleEl = $("updateBannerTitle");
      const subEl = $("updateBannerSub");
      const listEl = $("updateBannerChanges");
      if (titleEl) {
        titleEl.textContent = `Pembaruan v${res.latestVersion} Tersedia${res.latestRelease.title ? ` — ${res.latestRelease.title}` : ""}`;
      }
      if (subEl) {
        subEl.textContent = `Versi terpasang: v${res.currentVersion} → Versi baru: v${res.latestVersion}${dateStr}. Data akun & lisensi tetap aman.`;
      }
      if (listEl) {
        const changes = Array.isArray(res.latestRelease.changes) ? res.latestRelease.changes : [];
        listEl.innerHTML = changes.length
          ? changes.map((c) => `<li>${escapeHtml(c)}</li>`).join("")
          : "<li>Peningkatan stabilitas dan keamanan terbaru.</li>";
      }
      banner.classList.remove("hidden");
    }
    if (manual) toast(`Pembaruan v${res.latestVersion} tersedia!`);
  } else {
    latestReleaseInfo = null;
    if (statusEl) statusEl.textContent = `Sudah versi terbaru (v${res.currentVersion})`;
    if (dlBtn) dlBtn.classList.add("hidden");
    if (banner) banner.classList.add("hidden");
    if (manual) toast(`Arva Nexmus sudah menggunakan versi terbaru (v${res.currentVersion}).`);
  }

  if (logEl) {
    const rels = res.releases || [];
    logEl.innerHTML = rels.length
      ? rels
          .map(
            (r) => `
          <div class="list-row" style="flex-direction:column; align-items:flex-start; gap:6px;">
            <div style="display:flex; justify-content:space-between; width:100%; align-items:center; gap:8px;">
              <strong>v${escapeHtml(r.version)} — ${escapeHtml(r.title || "Pembaruan")}</strong>
              <span class="badge badge-neutral">${escapeHtml(r.releaseDate || "")}</span>
            </div>
            <ul style="margin:0; padding-left:18px; color:var(--muted); font-size:12.5px; line-height:1.55;">
              ${(r.changes || []).map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
            </ul>
          </div>`
          )
          .join("")
      : `<p class="muted">Belum ada catatan rilis tersedia.</p>`;
  }
}
window.__arvaCheckUpdate = checkAppUpdate;

async function refresh() {
  const d = await api.getState();
  renderLicenseGate(d.license);
  if (d.license?.activated) {
    renderState(d);
    void checkAppUpdate(false);
  }
}
window.__arvaRefresh = refresh;
window.__arvaToast = toast;

document.addEventListener("DOMContentLoaded", async () => {
  const initialTheme = getSavedTheme() || "dark";
  applyTheme(initialTheme, false);

  $("btnSidebarToggle")?.addEventListener("click", () => {
    const sb = $("appSidebar");
    if (!sb) return;
    const collapsed = sb.classList.toggle("is-collapsed");
    try { localStorage.setItem("arva_sidebar_collapsed", collapsed ? "1" : "0"); } catch {}
  });
  try {
    if (localStorage.getItem("arva_sidebar_collapsed") === "1") {
      $("appSidebar")?.classList.add("is-collapsed");
    }
  } catch {}

  const lic = await api.getLicenseStatus();
  renderLicenseGate(lic);
  if (lic.activated) await refresh();

  if (api && api.musepool && typeof api.musepool.onEvent === "function") {
    api.musepool.onEvent((ev) => {
      if (ev && ev.type === "chrome_alert" && ev.message) toast(ev.message);
    });
  }

  if (api && typeof api.onAccountsChanged === "function") {
    api.onAccountsChanged((ev) => {
      if (!state.data) return;
      const next = {
        ...state.data,
        accounts: ev?.accounts || state.data.accounts,
        museWindowsOpen: ev?.museWindowsOpen || state.data.museWindowsOpen,
        busyAccountIds: ev?.busyAccountIds || state.data.busyAccountIds || [],
        museRuntime: ev?.museRuntime || state.data.museRuntime,
        chromeSessions: ev?.chromeSessions || state.data.chromeSessions || [],
      };
      renderState(next);
      if (ev?.statusChanged && ev.accountId) {
        const target = (next.accounts || []).find((a) => a.id === ev.accountId);
        if (target && ev.status === "ready") {
          toast(`${target.label} terdeteksi Siap Pakai (Live) — otomatis siap masuk NexPool!`);
        } else if (target && ev.status === "blocked") {
          toast(`${target.label} terdeteksi Diblokir di Muse.`);
        }
      }
    });
  }

  // Clear inline feedback as user edits key
  $("licenseKeyInput").addEventListener("input", () => {
    clearGateFeedback();
  });

  // Paste button — reads clipboard ONLY when explicitly clicked by user
  $("btnPasteKey").addEventListener("click", async () => {
    let text = "";
    try {
      if (api && typeof api.readClipboardText === "function") {
        const res = await api.readClipboardText();
        if (res?.ok) text = res.text || "";
      } else if (navigator.clipboard?.readText) {
        text = await navigator.clipboard.readText();
      }
    } catch {
      /* fallback below */
    }
    const cleaned = text.trim();
    if (!cleaned) {
      $("licenseKeyInput").focus();
      toast("Clipboard kosong atau tidak dapat dibaca. Gunakan Ctrl+V.");
      return;
    }
    $("licenseKeyInput").value = cleaned;
    clearGateFeedback();
    $("licenseKeyInput").focus();
  });

  // Copy Device ID button
  let copyTimer = null;
  $("btnCopyDeviceId").addEventListener("click", async () => {
    const devId = ($("gateDeviceId").textContent || "").trim();
    if (!devId || devId === "—" || devId === "Memuat…") return;
    let ok = false;
    try {
      if (api && typeof api.writeClipboardText === "function") {
        const res = await api.writeClipboardText(devId);
        ok = Boolean(res?.ok);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(devId);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (ok) {
      const btn = $("btnCopyDeviceId");
      const lbl = $("copyDeviceIdLabel");
      btn.classList.add("copied");
      lbl.textContent = "Tersalin";
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        btn.classList.remove("copied");
        lbl.textContent = "Salin ID";
      }, 2000);
    } else {
      toast("Gagal menyalin ID perangkat.");
    }
  });

  // License Activation Submit (prevents double-submit, preserves input on network error)
  $("licenseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.submitting) return;

    const rawKey = $("licenseKeyInput").value.trim();
    if (!rawKey) {
      showGateFeedback("warning", "Kunci lisensi kosong", "Masukkan kunci lisensi Anda terlebih dahulu.");
      $("licenseKeyInput").focus();
      return;
    }

    state.submitting = true;
    clearGateFeedback();
    setActivateButtonState("loading");

    try {
      const res = await api.activateLicense(rawKey);
      if (!res?.ok) {
        setActivateButtonState("idle");
        const kind = res?.errorType === "quota" || res?.errorType === "network" ? "warning" : "error";
        const title = classifyErrorTitle(res?.errorType, res?.message);
        showGateFeedback(kind, title, res?.message || "Aktivasi lisensi gagal.");
        $("licenseKeyInput").focus();
        return;
      }

      // Verified! Show smooth success animation before transitioning to Workspace
      setActivateButtonState("success");
      showGateFeedback("success", "Lisensi aktif", res.message || "Perangkat berhasil diaktifkan. Membuka workspace…");

      setTimeout(async () => {
        $("licenseGate").classList.add("gate-exit");
        setTimeout(async () => {
          $("licenseKeyInput").value = "";
          clearGateFeedback();
          await refresh();
        }, 260);
      }, 650);
    } catch {
      setActivateButtonState("idle");
      showGateFeedback(
        "warning",
        "Layanan tidak terjangkau",
        "Terjadi gangguan saat memeriksa lisensi. Periksa koneksi internet Anda lalu coba lagi."
      );
    } finally {
      state.submitting = false;
    }
  });

  $("btnGateFree")?.addEventListener("click", () => {
    const base = String($("gateServerUrl").textContent || "").startsWith("http")
      ? $("gateServerUrl").textContent.replace(/\/+$/, "")
      : "https://nexmus.arvakreasidigital.tech";
    void api.openExternalUrl(`${base}/app#welcome`);
  });

  // Theme toggle (both titlebar & workspace topbar)
  const toggleTheme = () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(cur === "dark" ? "light" : "dark", true);
  };
  $("btnTitleTheme").addEventListener("click", toggleTheme);
  $("btnThemeToggle").addEventListener("click", toggleTheme);

  $("btnDeactivateLicense")?.addEventListener("click", async () => {
    if (!confirm("Lepas lisensi dari perangkat ini agar bisa dipakai di komputer lain?")) return;
    const res = await api.deactivateLicense();
    toast(res.message);
    renderLicenseGate(res.status);
  });

  if (typeof api.onUpdateProgress === "function") {
    api.onUpdateProgress((p) => {
      if (!p) return;
      if (p.stage === "error") {
        setUpdateProgressUi(false);
        return;
      }
      setUpdateProgressUi(true, Number(p.percent || 0), p.message || "");
    });
  }

  $("btnCheckUpdate")?.addEventListener("click", () => {
    updateBannerDismissed = false;
    void checkAppUpdate(true);
  });

  $("btnDownloadUpdate")?.addEventListener("click", () => {
    void triggerOneClickUpdate();
  });

  $("btnBannerInstallUpdate")?.addEventListener("click", () => {
    void triggerOneClickUpdate();
  });

  $("btnBannerDismiss")?.addEventListener("click", () => {
    updateBannerDismissed = true;
    $("updateBanner")?.classList.add("hidden");
  });

  $("inputModalForm").addEventListener("submit", (e) => {
    e.preventDefault();
    closeInputModal($("inputModalField").value.trim());
  });
  $("inputModalCancel").addEventListener("click", () => closeInputModal(null));
  $("inputModalClose").addEventListener("click", () => closeInputModal(null));
  $("inputModal").addEventListener("click", (e) => {
    if (e.target === $("inputModal")) closeInputModal(null);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("inputModal").classList.contains("hidden")) {
      closeInputModal(null);
    }
  });

  const addAcc = async () => {
    const label = await openInputModal({
      title: "Tambah Akun Baru",
      desc: "Setiap akun akan mendapatkan sesi browser mobile yang terisolasi.",
      label: "Nama / Label Akun",
      placeholder: "Kosongkan untuk penamaan otomatis (Muse 01, dst.)",
      defaultValue: "",
      submitText: "Tambah Akun",
    });
    if (label === null) return;
    const r = await api.createAccount(label);
    toast(r.ok ? `Akun "${r.account.label}" dibuat.` : r.message);
    await refresh();
  };
  $("btnNewAccount")?.addEventListener("click", addAcc);
  $("btnQuickAdd")?.addEventListener("click", addAcc);

  $("btnCloseAllMuse").addEventListener("click", async () => {
    const r = await api.closeAllMuseWindows();
    toast(r.message);
    await refresh();
  });

  const prune = async () => {
    const r = await api.pruneJunk();
    toast(r.message);
  };
  $("btnPruneCache")?.addEventListener("click", prune);
  $("btnQuickPrune")?.addEventListener("click", prune);

  $("btnRefreshRam")?.addEventListener("click", async () => {
    if (typeof api.getSystemResources !== "function") return;
    const sysRes = await api.getSystemResources();
    if (state.data) state.data.systemResources = sysRes;
    renderCloudVmOverview(state.data?.accounts || [], sysRes);
    toast("Pembacaan RAM & Smart Memory Guard diperbarui.");
  });

  $("btnProbeAllVm")?.addEventListener("click", async () => {
    if (probingAllVm || typeof api.probeAccountVm !== "function") return;
    const readyList = (state.data?.accounts || []).filter((a) => a.status === "ready");
    if (!readyList.length) {
      toast("Belum ada akun Siap Pakai (Live) untuk dicek.");
      return;
    }
    if (!state.data?.proxyOn) {
      toast("Hubungkan koneksi VPS terlebih dahulu sebelum cek VM akun.");
      return;
    }
    probingAllVm = true;
    renderCloudVmOverview(state.data?.accounts || [], state.data?.systemResources);
    let okCount = 0;
    try {
      for (let i = 0; i < readyList.length; i += 1) {
        const acc = readyList[i];
        probingAccountIds.add(acc.id);
        renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
        toast(`Mengecek VM ${acc.label} (${i + 1}/${readyList.length})…`);
        const r = await api.probeAccountVm(acc.id);
        probingAccountIds.delete(acc.id);
        if (r?.ok && r?.vmInfo?.status === "verified") okCount += 1;
        if (r?.accounts && state.data) state.data.accounts = r.accounts;
        if (r?.systemResources && state.data) state.data.systemResources = r.systemResources;
        renderCloudVmOverview(state.data?.accounts || [], state.data?.systemResources);
        renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
      }
      toast(
        okCount > 0
          ? `Selesai cek VM: ${okCount} dari ${readyList.length} akun terverifikasi.`
          : `Selesai cek ${readyList.length} akun — Muse tidak mengekspos info hardware VM.`
      );
    } finally {
      probingAllVm = false;
      renderCloudVmOverview(state.data?.accounts || [], state.data?.systemResources);
    }
  });

  $("accSearch")?.addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
  });
  $("accFilter")?.addEventListener("change", (e) => {
    state.filter = e.target.value;
    renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
  });

  // ==================== AVATAR PICKER MODAL LOGIC ====================
  let avatarTargetAccountId = null;
  const avatarModal = $("avatarModal");
  const avatarFileInput = $("avatarFileInput");

  function closeAvatarModal() {
    avatarTargetAccountId = null;
    if (avatarModal) avatarModal.classList.add("hidden");
    if (avatarFileInput) avatarFileInput.value = "";
  }

  function openAvatarModal(accountId) {
    const acc = (state.data?.accounts || []).find((a) => a.id === accountId);
    if (!acc || !avatarModal) return;
    avatarTargetAccountId = accountId;
    const sub = $("avatarModalSub");
    if (sub) {
      sub.textContent = `Atur ikon / avatar untuk "${acc.label}" — pilih karakter bawaan atau unggah gambar sendiri dari PC.`;
    }
    const curKey = String(acc.avatar || "muse").startsWith("data:image/") ? "custom" : (acc.avatar || "muse");
    document.querySelectorAll("#avatarPresetGrid .avatar-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.avatar === curKey);
    });
    avatarModal.classList.remove("hidden");
  }

  async function saveAccountAvatar(avatarValue) {
    if (!avatarTargetAccountId) return;
    const id = avatarTargetAccountId;
    closeAvatarModal();
    await api.updateAccount(id, { avatar: avatarValue });
    toast("Avatar akun diperbarui!");
    await refresh();
  }

  function cropImageFileToDataUrl(file, size = 160) {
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
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          const webp = canvas.toDataURL("image/webp", 0.86);
          resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png"));
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }
  window.__arvaCropImage = cropImageFileToDataUrl;

  $("avatarModalClose")?.addEventListener("click", closeAvatarModal);
  $("avatarModalCancel")?.addEventListener("click", closeAvatarModal);
  avatarModal?.addEventListener("click", (ev) => {
    if (ev.target === avatarModal) closeAvatarModal();
  });
  $("avatarPresetGrid")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".avatar-preset-btn");
    if (!btn) return;
    void saveAccountAvatar(btn.dataset.avatar || "muse");
  });
  $("btnUploadCustomAvatar")?.addEventListener("click", () => {
    avatarFileInput?.click();
  });
  avatarFileInput?.addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await cropImageFileToDataUrl(file, 160);
      await saveAccountAvatar(dataUrl);
    } catch (err) {
      toast(String(err?.message || "Gagal memproses gambar."));
    }
  });

  document.addEventListener("click", async (e) => {
    const pickAv = e.target.closest(".btn-pick-avatar");
    if (pickAv) {
      openAvatarModal(pickAv.dataset.id);
      return;
    }

    const nav = e.target.closest("[data-nav]");
    if (nav) return navigate(nav.dataset.nav);

    const openAc = e.target.closest("#btnOpenAcademy");
    if (openAc) {
      const base = String(state.license?.serverUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/+$/, "");
      const r = await api.openExternalUrl(`${base}/app#bonuses`);
      toast(r?.ok ? "Membuka Nexmus Academy di browser..." : (r?.message || "Gagal membuka Nexmus Academy."));
      return;
    }

    const openMuse = e.target.closest(".btn-open-muse");
    if (openMuse) {
      const acc = (state.data?.accounts || []).find((a) => a.id === openMuse.dataset.id);
      if (acc && acc.status !== "ready" && typeof window.__arvaOpenSignupWizard === "function") {
        void window.__arvaOpenSignupWizard(acc);
        return;
      }
      toast("Membuka jendela Muse terisolasi...");
      const r = await api.openMuseAccount(openMuse.dataset.id);
      toast(r.message);
      return refresh();
    }
    const openSign = e.target.closest(".btn-open-signup");
    if (openSign) {
      const acc = (state.data?.accounts || []).find((a) => a.id === openSign.dataset.id);
      if (acc && typeof window.__arvaOpenSignupWizard === "function") {
        void window.__arvaOpenSignupWizard(acc);
        return;
      }
      toast("Membuka pendaftaran Muse terisolasi...");
      const r = await api.openMuseSignup(openSign.dataset.id);
      toast(r.message);
      return refresh();
    }
    const saveAcc = e.target.closest(".btn-save-acc");
    if (saveAcc) {
      const id = saveAcc.dataset.id;
      const email = document.querySelector(`.acc-email-inp[data-id="${id}"]`)?.value.trim() || "";
      await api.updateAccount(id, { email });
      toast("Email akun disimpan.");
      return refresh();
    }
    const probeVm = e.target.closest(".btn-probe-vm");
    if (probeVm) {
      const id = probeVm.dataset.id;
      if (!id || probingAccountIds.has(id) || typeof api.probeAccountVm !== "function") return;
      probingAccountIds.add(id);
      renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
      toast("Membaca kapasitas Cloud VM di latar belakang…");
      try {
        const r = await api.probeAccountVm(id);
        toast(r?.message || "Pengecekan VM selesai.");
        if (r?.accounts && state.data) state.data.accounts = r.accounts;
        if (r?.systemResources && state.data) state.data.systemResources = r.systemResources;
      } finally {
        probingAccountIds.delete(id);
        renderCloudVmOverview(state.data?.accounts || [], state.data?.systemResources);
        renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || []));
      }
      return;
    }
    const resetSess = e.target.closest(".btn-reset-sess");
    if (resetSess) {
      if (!confirm("Reset session & cookie akun ini?")) return;
      const r = await api.resetMuseSession(resetSess.dataset.id);
      toast(r.message);
      return refresh();
    }
    const delAcc = e.target.closest(".btn-del-acc");
    if (delAcc) {
      if (!confirm("Hapus akun ini?")) return;
      await api.deleteAccount(delAcc.dataset.id);
      toast("Akun dihapus.");
      return refresh();
    }
  });
});
