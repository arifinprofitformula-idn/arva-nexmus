/* ==================== ARVA NEXMUS DESKTOP — SMART CONNECTION DASHBOARD ==================== */
(function () {
  "use strict";

  const api = window.arvaDesktop;
  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    if (typeof window.__arvaToast === "function") {
      window.__arvaToast(msg);
      return;
    }
    const el = $("toast");
    if (!el) return;
    el.textContent = String(msg || "");
    el.classList.remove("hidden");
    clearTimeout(window.__vpsToastTimer);
    window.__vpsToastTimer = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  function isValidIp(val) {
    const s = String(val || "").trim();
    return Boolean(s && s !== "—" && s !== "-" && s.toLowerCase() !== "unknown");
  }

  function maskIp(val, reveal) {
    const s = String(val || "").trim();
    if (!isValidIp(s)) return "—";
    if (reveal) return s;
    if (s.includes(":")) {
      const parts = s.split(":").filter(Boolean);
      if (parts.length <= 2) return `${parts[0] || "••"}:•••`;
      return `${parts[0]}:•••:•••:${parts[parts.length - 1]}`;
    }
    const parts = s.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.•••.•••.${parts[3]}`;
    }
    if (s.length <= 6) return "•••";
    return `${s.slice(0, 3)}•••${s.slice(-3)}`;
  }

  function maskHostPort(host, port, reveal) {
    const h = String(host || "").trim();
    if (!h) return "Belum diisi";
    const maskedHost = maskIp(h, reveal);
    return port ? `${maskedHost}:${port}` : maskedHost;
  }

  function modeLabel(mode) {
    return mode === "socks5udp" ? "Proxy SOCKS5" : "Tunnel standar (SSH)";
  }

  function formatTime(d) {
    if (!d) return "";
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
  }

  function isProfileIncomplete(profile) {
    if (!profile) return true;
    const ip = String(profile.vpsIp || "").trim();
    if (!ip) return true;
    const mode = profile.connectionMode || "ssh";
    if (mode === "socks5udp") {
      if (!Number(profile.udpPort)) return true;
      if (!String(profile.udpUser || "").trim()) return true;
      if (!String(profile.udpPassword || "").trim()) return true;
      return false;
    }
    if (!String(profile.sshUser || "").trim()) return true;
    if (profile.sshAuth === "privateKey") {
      return !String(profile.privateKeyPath || "").trim();
    }
    return !String(profile.sshPassword || "").trim();
  }

  const ICO = {
    pc: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>`,
    vps: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="6" rx="2"/><rect x="2" y="14" width="20" height="6" rx="2"/><path d="M6 7h.01"/><path d="M6 17h.01"/></svg>`,
    muse: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>`,
    eye: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    eyeOff: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
    help: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>`,
    plus: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`,
    sliders: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/></svg>`,
    more: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>`,
    close: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
    info: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
    alert: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
    check: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
  };

  const st = {
    appState: null,
    revealIps: false,
    busy: "", // "", "connecting", "disconnecting", "checking", "switching", "opening_muse"
    sessionKey: "",
    checkReqSeq: 0,
    prevOpenCount: 0,
    checkResult: null, // { local, viaProxy, museWindowIp, geo, checkedAt, failed, failReason, checkedOpenCount, museInvalidated }
    drawerMode: "edit", // "edit" | "create"
    drawerInitialSnapshot: "",
    drawerSaving: false,
    drawerError: "",
  };

  function computeSessionKey(d) {
    if (!d) return "";
    const prof = d.profile || {};
    return [
      d.activeVpsProfileId || "",
      d.proxyOn ? "1" : "0",
      prof.connectionMode || "ssh",
      prof.vpsIp || "",
      String(prof.localPort ?? 1080),
    ].join("|");
  }

  function getActiveProfileMeta(d) {
    const list = Array.isArray(d?.vpsProfiles) ? d.vpsProfiles : [];
    const active = list.find((p) => p.id === d?.activeVpsProfileId) || list[0] || null;
    return { list, active };
  }

  function getOpenCount(d) {
    if (d?.museRuntime && typeof d.museRuntime.openCount === "number") {
      return d.museRuntime.openCount;
    }
    return Array.isArray(d?.museWindowsOpen) ? d.museWindowsOpen.length : 0;
  }

  function deriveCondition(d) {
    const { list, active } = getActiveProfileMeta(d);
    const prof = d?.profile || {};
    const proxyOn = Boolean(d?.proxyOn);
    const openCount = getOpenCount(d);
    const cr = st.checkResult;

    if (st.busy === "connecting") {
      return {
        code: "busy_connecting",
        pillClass: "is-busy",
        pillText: "Menghubungkan…",
        title: "Menghubungkan VPS…",
        desc: "Sedang membangun jalur koneksi ke server VPS. Mohon tunggu hingga selesai.",
        primaryLabel: "Menghubungkan VPS…",
        primaryAction: "none",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: true,
        wire1: "wire-dashed is-flowing",
        wire2: "wire-idle",
        nodePc: { cls: "state-ok", sub: "Siap" },
        nodeVps: { cls: "state-busy", sub: "Menghubungkan…" },
        nodeMuse: { cls: "", sub: "Menunggu VPS" },
      };
    }

    if (st.busy === "disconnecting") {
      return {
        code: "busy_disconnecting",
        pillClass: "is-busy",
        pillText: "Memutuskan…",
        title: "Memutuskan koneksi VPS…",
        desc: "Menutup jendela Muse aktif dan menghentikan jalur VPS dengan aman.",
        primaryLabel: "Memutuskan koneksi…",
        primaryAction: "none",
        primaryStyle: "vps-btn-hero-ghost",
        primaryDisabled: true,
        wire1: "wire-idle",
        wire2: "wire-idle",
        nodePc: { cls: "", sub: "Siap" },
        nodeVps: { cls: "state-busy", sub: "Memutuskan…" },
        nodeMuse: { cls: "", sub: "Menutup" },
      };
    }

    if (st.busy === "checking") {
      return {
        code: "busy_checking",
        pillClass: "is-busy",
        pillText: "VPS terhubung",
        title: "Memeriksa koneksi…",
        desc: "Membaca alamat IP komputer, jalur keluar VPS, dan jendela Muse yang sedang terbuka.",
        primaryLabel: "Memeriksa koneksi…",
        primaryAction: "none",
        primaryStyle: "vps-btn-hero-emerald",
        primaryDisabled: true,
        wire1: "wire-ok is-flowing",
        wire2: "wire-dashed is-flowing",
        nodePc: { cls: "state-ok", sub: "Memeriksa…" },
        nodeVps: { cls: "state-ok", sub: "Memeriksa…" },
        nodeMuse: { cls: "state-busy", sub: "Memeriksa…" },
      };
    }

    if (list.length === 0) {
      return {
        code: "no_profile",
        pillClass: "is-off",
        pillText: "Belum ada profil",
        title: "Siapkan profil VPS pertama",
        desc: "Tambahkan profil server VPS terlebih dahulu sebelum menghubungkan dan membuka jendela Muse.",
        primaryLabel: "Buat profil",
        primaryAction: "create_profile",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: false,
        wire1: "wire-idle",
        wire2: "wire-idle",
        nodePc: { cls: "", sub: "Siap" },
        nodeVps: { cls: "", sub: "Belum diatur" },
        nodeMuse: { cls: "", sub: "Menunggu VPS" },
      };
    }

    if (!proxyOn && isProfileIncomplete(prof)) {
      return {
        code: "incomplete",
        pillClass: "is-warn",
        pillText: "Profil belum lengkap",
        title: "Lengkapi data yang dibutuhkan",
        desc: `Profil "${active?.name || "VPS"}" masih membutuhkan alamat server atau kredensial login sebelum bisa dihubungkan.`,
        primaryLabel: "Edit pengaturan",
        primaryAction: "edit_profile",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: false,
        wire1: "wire-idle",
        wire2: "wire-idle",
        nodePc: { cls: "", sub: "Siap" },
        nodeVps: { cls: "state-warn", sub: "Data belum lengkap" },
        nodeMuse: { cls: "", sub: "Menunggu VPS" },
      };
    }

    if (!proxyOn) {
      return {
        code: "disconnected",
        pillClass: "is-off",
        pillText: "Tidak terhubung",
        title: "VPS belum terhubung",
        desc: "Hubungkan VPS terlebih dahulu agar jendela Muse dapat dibuka melalui jalur server Anda.",
        primaryLabel: "Hubungkan VPS",
        primaryAction: "connect",
        primaryStyle: "vps-btn-hero-emerald",
        primaryDisabled: false,
        wire1: "wire-idle",
        wire2: "wire-idle",
        nodePc: { cls: "", sub: "Koneksi langsung" },
        nodeVps: { cls: "", sub: "Terputus" },
        nodeMuse: { cls: "", sub: "Belum aktif" },
      };
    }

    // proxyOn === true
    if (!cr) {
      return {
        code: "connected_unchecked",
        pillClass: "is-connected",
        pillText: "VPS terhubung",
        title: "Koneksi siap diperiksa",
        desc: "VPS sudah aktif. Klik Periksa koneksi untuk membaca alamat IP komputer, IP VPS, dan jendela Muse.",
        primaryLabel: "Periksa koneksi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-emerald",
        primaryDisabled: false,
        wire1: "wire-ok",
        wire2: "wire-dashed",
        nodePc: { cls: "state-ok", sub: "Terhubung" },
        nodeVps: { cls: "state-ok", sub: "Terhubung" },
        nodeMuse: { cls: "state-warn", sub: "Belum diperiksa" },
      };
    }

    if (cr.failed || !isValidIp(cr.viaProxy)) {
      return {
        code: "check_failed",
        pillClass: "is-connected",
        pillText: "VPS terhubung",
        title: "Pemeriksaan belum berhasil",
        desc: cr.failReason || "Status VPS masih terhubung, tetapi pembacaan alamat IP gagal atau melebihi batas waktu. Coba periksa kembali.",
        primaryLabel: "Coba lagi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: false,
        wire1: "wire-ok",
        wire2: "wire-dashed",
        nodePc: { cls: isValidIp(cr.local) ? "state-ok" : "state-warn", sub: isValidIp(cr.local) ? "IP terbaca" : "Gagal dibaca" },
        nodeVps: { cls: "state-warn", sub: "IP VPS gagal dibaca" },
        nodeMuse: { cls: "state-warn", sub: "Belum diperiksa" },
      };
    }

    const viaSameAsLocal = isValidIp(cr.local) && cr.viaProxy === cr.local;
    const hasMuseIp = isValidIp(cr.museWindowIp);

    if (viaSameAsLocal) {
      return {
        code: "mismatch",
        pillClass: "is-warn",
        pillText: "VPS terhubung",
        title: "IP Muse berbeda dari VPS",
        desc: "IP keluar VPS masih sama dengan IP komputer Anda. Tutup jendela Muse, putuskan koneksi, lalu hubungkan ulang.",
        primaryLabel: "Periksa lagi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: false,
        wire1: "wire-err",
        wire2: "wire-err",
        nodePc: { cls: "state-warn", sub: "IP sama dgn VPS" },
        nodeVps: { cls: "state-err", sub: "Perlu diperiksa" },
        nodeMuse: { cls: "state-err", sub: "Perlu diperiksa" },
      };
    }

    if (hasMuseIp && cr.museWindowIp !== cr.viaProxy) {
      return {
        code: "mismatch",
        pillClass: "is-connected",
        pillText: "VPS terhubung",
        title: "IP Muse berbeda dari VPS",
        desc: "Alamat IP pada jendela Muse yang diperiksa tidak sama dengan IP koneksi VPS. Jangan lanjutkan sebelum memeriksa ulang koneksi.",
        primaryLabel: "Periksa lagi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-primary",
        primaryDisabled: false,
        wire1: "wire-ok",
        wire2: "wire-err",
        nodePc: { cls: "state-ok", sub: "IP terbaca" },
        nodeVps: { cls: "state-ok", sub: "Terhubung" },
        nodeMuse: { cls: "state-err", sub: "IP berbeda" },
      };
    }

    if (hasMuseIp && cr.museWindowIp === cr.viaProxy) {
      const scopeCount = Math.max(openCount, cr.checkedOpenCount || 1);
      const isPartial = scopeCount > 1;
      return {
        code: isPartial ? "match_partial" : "match",
        pillClass: "is-connected",
        pillText: "VPS terhubung",
        title: "IP Muse cocok dengan VPS",
        desc: isPartial
          ? `Alamat IP jendela Muse yang diperiksa cocok dengan IP VPS (berlaku untuk 1 dari ${scopeCount} jendela Muse yang terbuka).`
          : "Alamat IP jendela Muse yang diperiksa cocok dengan IP koneksi VPS (berlaku untuk 1 jendela Muse yang diperiksa).",
        primaryLabel: "Periksa lagi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-emerald",
        primaryDisabled: false,
        wire1: "wire-ok",
        wire2: "wire-ok",
        nodePc: { cls: "state-ok", sub: "IP terbaca" },
        nodeVps: { cls: "state-ok", sub: "Terhubung" },
        nodeMuse: { cls: "state-ok", sub: isPartial ? `Cocok (1/${scopeCount})` : "Cocok" },
      };
    }

    // Two IPs read, but no Muse IP yet
    if (openCount > 0) {
      return {
        code: "window_open_unchecked",
        pillClass: "is-connected",
        pillText: "VPS terhubung",
        title: "Periksa jendela Muse",
        desc: `${openCount} jendela Muse sedang terbuka, tetapi IP jendela Muse belum diperiksa. Klik Periksa lagi untuk mencocokkan.`,
        primaryLabel: "Periksa lagi",
        primaryAction: "check",
        primaryStyle: "vps-btn-hero-emerald",
        primaryDisabled: false,
        wire1: "wire-ok",
        wire2: "wire-dashed",
        nodePc: { cls: "state-ok", sub: "IP terbaca" },
        nodeVps: { cls: "state-ok", sub: "Terhubung" },
        nodeMuse: { cls: "state-warn", sub: "Belum diperiksa" },
      };
    }

    // openCount === 0, PC + VPS IPs read, Muse unchecked
    const hasAccount = Array.isArray(d?.accounts) && d.accounts.length > 0;
    return {
      code: "two_ip_no_muse",
      pillClass: "is-connected",
      pillText: "VPS terhubung",
      title: "Muse belum diperiksa",
      desc: cr.museInvalidated
        ? "Jendela Muse sebelumnya telah ditutup. Buka 1 jendela Muse lalu klik Periksa lagi untuk memeriksa IP Muse."
        : "Koneksi VPS sudah terbaca, tetapi belum ada jendela Muse yang terbuka. Buka 1 jendela Muse lalu periksa ulang.",
      primaryLabel: hasAccount ? "Buka Muse" : "Ke Kelola Akun",
      primaryAction: hasAccount ? "open_muse" : "go_accounts",
      primaryStyle: "vps-btn-hero-emerald",
      primaryDisabled: st.busy === "opening_muse",
      secondaryCheck: true,
      wire1: "wire-ok",
      wire2: "wire-dashed",
      nodePc: { cls: "state-ok", sub: "IP terbaca" },
      nodeVps: { cls: "state-ok", sub: "Terhubung" },
      nodeMuse: { cls: "state-warn", sub: "Belum diperiksa" },
    };
  }

  function renderDashboard() {
    const root = $("vpsDashRoot");
    if (!root) return;
    const d = st.appState;
    if (!d) {
      root.innerHTML = `<div class="vps-card"><p class="vps-card-sub">Memuat status koneksi VPS…</p></div>`;
      return;
    }

    const { list, active } = getActiveProfileMeta(d);
    const prof = d.profile || {};
    const proxyOn = Boolean(d.proxyOn);
    const openCount = getOpenCount(d);
    const maxWin = d.museRuntime?.maxWindows || 0;
    const cond = deriveCondition(d);
    const cr = st.checkResult;
    const reveal = st.revealIps;

    const profLabel = active?.name || (list.length ? "Profil VPS" : "Belum ada profil");
    const countryStr = String(cr?.geo?.country || d.vpsHeader?.country || "").trim();
    const countryCode = String(cr?.geo?.countryCode || d.vpsHeader?.countryCode || "")
      .replace(/[^A-Za-z]/g, "")
      .toUpperCase();
    const countryPillHtml = proxyOn ? renderCountryFlagPill(countryCode, countryStr) : "";
    const exitLocHtml =
      proxyOn && (countryStr || countryCode)
        ? `<span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;"><span>Alamat keluar jalur VPS ·</span> ${renderCountryFlagInline(countryCode, countryStr)}</span>`
        : esc("Alamat keluar jalur VPS saat ini");

    // Row 1: PC IP
    const pcVal = cr && isValidIp(cr.local) ? maskIp(cr.local, reveal) : "—";
    let pcBadge = `<span class="vps-badge vps-badge-neutral">Belum diperiksa</span>`;
    let pcNote = "Alamat internet utama perangkat ini (tanpa VPS)";
    if (cr) {
      if (isValidIp(cr.local)) {
        pcBadge = `<span class="vps-badge vps-badge-ok">Terbaca</span>`;
      } else {
        pcBadge = `<span class="vps-badge vps-badge-warn">Gagal dibaca</span>`;
        pcNote = "Tidak dapat membaca IP lokal perangkat saat ini.";
      }
    }

    // Row 2: VPS IP
    const vpsVal = proxyOn && cr && isValidIp(cr.viaProxy) ? maskIp(cr.viaProxy, reveal) : "—";
    let vpsBadge = proxyOn
      ? `<span class="vps-badge vps-badge-neutral">Belum diperiksa</span>`
      : `<span class="vps-badge vps-badge-neutral">Terputus</span>`;
    let vpsNoteHtml = proxyOn ? exitLocHtml : esc("Hubungkan VPS terlebih dahulu untuk melihat alamat keluarnya");
    if (proxyOn && cr) {
      if (isValidIp(cr.viaProxy)) {
        if (isValidIp(cr.local) && cr.viaProxy === cr.local) {
          vpsBadge = `<span class="vps-badge vps-badge-err">Sama dgn IP komputer</span>`;
        } else {
          vpsBadge = `<span class="vps-badge vps-badge-ok">Terhubung</span>`;
        }
      } else {
        vpsBadge = `<span class="vps-badge vps-badge-err">Gagal</span>`;
        vpsNoteHtml = esc("Gagal membaca alamat keluar melalui jalur VPS.");
      }
    }

    // Row 3: Muse Window IP
    const museVal = proxyOn && cr && isValidIp(cr.museWindowIp) ? maskIp(cr.museWindowIp, reveal) : "—";
    let museBadge = `<span class="vps-badge vps-badge-neutral">Belum diperiksa</span>`;
    let museNote = "Buka 1 jendela Muse lalu klik Periksa lagi untuk membaca IP di dalam Muse.";
    if (!proxyOn) {
      museNote = "Jendela Muse hanya dapat diperiksa saat VPS terhubung.";
    } else if (cr) {
      if (isValidIp(cr.museWindowIp)) {
        if (isValidIp(cr.viaProxy) && cr.museWindowIp === cr.viaProxy) {
          museBadge = `<span class="vps-badge vps-badge-ok">Cocok</span>`;
          const scopeCount = Math.max(openCount, cr.checkedOpenCount || 1);
          museNote =
            scopeCount > 1
              ? `Cocok dengan IP VPS (berlaku untuk 1 dari ${scopeCount} jendela Muse yang terbuka).`
              : "Cocok dengan IP VPS (berlaku untuk 1 jendela Muse yang diperiksa).";
        } else {
          museBadge = `<span class="vps-badge vps-badge-err">Berbeda</span>`;
          museNote = "IP di jendela Muse berbeda dengan IP koneksi VPS. Periksa ulang sebelum melanjutkan.";
        }
      } else if (cr.failed) {
        museBadge = `<span class="vps-badge vps-badge-err">Gagal</span>`;
        museNote = "Pemeriksaan IP jendela Muse belum berhasil diselesaikan.";
      } else if (cr.museInvalidated) {
        museBadge = `<span class="vps-badge vps-badge-warn">Belum diperiksa</span>`;
        museNote = "Jendela Muse sebelumnya ditutup. Buka jendela Muse lalu periksa kembali.";
      } else if (openCount > 0) {
        museBadge = `<span class="vps-badge vps-badge-warn">Belum diperiksa</span>`;
        museNote = `${openCount} jendela Muse sedang terbuka — klik Periksa lagi untuk membaca IP-nya.`;
      } else {
        museBadge = `<span class="vps-badge vps-badge-warn">Belum diperiksa</span>`;
        museNote = "Belum ada hasil untuk jendela Muse. Buka 1 jendela Muse lalu periksa ulang.";
      }
    }

    // Honest callout in check card
    let calloutHtml = "";
    if (cond.code === "two_ip_no_muse") {
      calloutHtml = `<div class="vps-callout is-warn">${ICO.info}<div><strong>Langkah berikutnya:</strong> VPS sudah terhubung, tetapi jendela Muse belum diperiksa. Buka 1 jendela Muse lalu klik <strong>Periksa lagi</strong>.</div></div>`;
    } else if (cond.code === "mismatch") {
      calloutHtml = `<div class="vps-callout is-err">${ICO.alert}<div><strong>Perhatian:</strong> Alamat IP yang terbaca tidak cocok. Tutup jendela Muse, putuskan koneksi VPS, lalu hubungkan kembali sebelum digunakan.</div></div>`;
    } else if (cond.code === "check_failed") {
      calloutHtml = `<div class="vps-callout is-warn">${ICO.alert}<div><strong>Pemeriksaan gagal:</strong> Koneksi VPS tetap tercatat aktif, namun pembacaan IP gagal. Pastikan server VPS memiliki akses internet keluar lalu klik <strong>Coba lagi</strong>.</div></div>`;
    } else if (cond.code === "match" || cond.code === "match_partial") {
      const scopeText =
        cond.code === "match_partial"
          ? `Hasil ini berlaku untuk 1 dari ${Math.max(openCount, cr?.checkedOpenCount || 2)} jendela Muse yang sedang terbuka.`
          : "Hasil ini berlaku untuk 1 jendela Muse yang diperiksa pada sesi ini.";
      calloutHtml = `<div class="vps-callout is-ok">${ICO.check}<div><strong>IP jendela Muse cocok dengan IP VPS.</strong> ${esc(scopeText)}</div></div>`;
    }

    const timestampText = cr?.checkedAt
      ? `Terakhir diperiksa · ${formatTime(cr.checkedAt)}`
      : "Belum ada hasil untuk sesi ini";

    const scopePillHtml =
      proxyOn && cr && isValidIp(cr.museWindowIp) && Math.max(openCount, cr.checkedOpenCount || 1) > 1
        ? `<span class="vps-scope-pill">1 dari ${Math.max(openCount, cr.checkedOpenCount || 1)} jendela Muse diperiksa</span>`
        : "";

    const serverPort = (prof.connectionMode || "ssh") === "socks5udp" ? prof.udpPort ?? 10808 : prof.sshPort ?? 22;
    const serverAddrDisplay = maskHostPort(prof.vpsIp, serverPort, reveal);

    root.innerHTML = `
      <!-- HERO: SMART CONNECTION PANEL -->
      <section class="vps-hero" aria-label="Status Koneksi VPS">
        <div class="vps-hero-copy">
          <div class="vps-hero-eyebrow">
            <span class="vps-hero-prof-tag" title="${esc(profLabel)}">${esc(profLabel)}</span>
            <span class="vps-pill ${cond.pillClass}">
              <span class="vps-pill-dot" aria-hidden="true"></span>
              <span>${esc(cond.pillText)}</span>
            </span>
            ${countryPillHtml}
          </div>
          <h2 class="vps-hero-title" id="vpsHeroTitle">${esc(cond.title)}</h2>
          <p class="vps-hero-desc" id="vpsHeroDesc">${esc(cond.desc)}</p>
          <div class="vps-hero-actions">
            <button
              type="button"
              id="vpsPrimaryCta"
              class="vps-btn ${cond.primaryStyle}"
              data-action="${cond.primaryAction}"
              ${cond.primaryDisabled ? "disabled" : ""}
            >
              ${cond.primaryDisabled ? `<span class="vps-spinner" aria-hidden="true"></span>` : ""}
              <span>${esc(cond.primaryLabel)}</span>
            </button>
            ${
              cond.secondaryCheck
                ? `<button type="button" id="vpsSecondaryCheck" class="vps-btn vps-btn-hero-ghost" data-action="check">Periksa lagi</button>`
                : ""
            }
            ${
              !proxyOn && !st.busy
                ? `<button type="button" id="vpsGuideBtn" class="vps-btn vps-btn-hero-ghost">Tutorial proxy</button>`
                : ""
            }
            ${
              proxyOn && !st.busy
                ? `<button type="button" id="vpsDisconnectBtn" class="vps-btn vps-btn-hero-danger" data-action="disconnect">Putuskan</button>`
                : ""
            }
          </div>
        </div>

        <!-- 3-NODE NETWORK VISUAL -->
        <div class="vps-net" aria-label="Visualisasi jalur koneksi Komputer, VPS, dan Muse">
          <div class="vps-node ${cond.nodePc.cls}">
            <div class="vps-node-ico">${ICO.pc}</div>
            <div class="vps-node-name">Komputer</div>
            <div class="vps-node-sub">${esc(cond.nodePc.sub)}</div>
          </div>
          <div class="vps-wire ${cond.wire1}" aria-hidden="true"></div>
          <div class="vps-node ${cond.nodeVps.cls}">
            <div class="vps-node-ico">${ICO.vps}</div>
            <div class="vps-node-name">VPS</div>
            <div class="vps-node-sub">${esc(cond.nodeVps.sub)}</div>
          </div>
          <div class="vps-wire ${cond.wire2}" aria-hidden="true"></div>
          <div class="vps-node ${cond.nodeMuse.cls}">
            <div class="vps-node-ico">${ICO.muse}</div>
            <div class="vps-node-name">Muse</div>
            <div class="vps-node-sub">${esc(cond.nodeMuse.sub)}</div>
          </div>
        </div>
      </section>

      <!-- 2-COLUMN MAIN GRID -->
      <div class="vps-grid">
        <!-- LEFT: HASIL PEMERIKSAAN -->
        <section class="vps-card" aria-labelledby="vpsCheckHeading">
          <div class="vps-card-head">
            <div>
              <h3 class="vps-card-title" id="vpsCheckHeading">Hasil pemeriksaan</h3>
              <p class="vps-card-sub">Bandingkan IP komputer, IP keluar VPS, dan IP jendela Muse</p>
            </div>
            <div class="vps-card-tools">
              <button type="button" class="vps-btn vps-btn-secondary vps-btn-sm" id="vpsMaskToggle" aria-pressed="${reveal ? "true" : "false"}">
                ${reveal ? ICO.eyeOff : ICO.eye}
                <span>${reveal ? "Sembunyikan IP" : "Tampilkan IP"}</span>
              </button>
              <button type="button" class="vps-btn vps-btn-secondary vps-btn-sm" id="vpsHelpBtn">
                ${ICO.help}
                <span>Cara membaca hasil</span>
              </button>
            </div>
          </div>

          <div class="vps-meta-bar">
            <span id="vpsTimestampText">${esc(timestampText)}</span>
            ${scopePillHtml}
          </div>

          <div class="vps-check-list">
            <div class="vps-check-row" data-row="pc">
              <div>
                <div class="vps-check-label">IP komputer</div>
                <div class="vps-check-val vps-mono" id="vpsRowPcVal">${esc(pcVal)}</div>
                <div class="vps-check-note">${esc(pcNote)}</div>
              </div>
              <div>${pcBadge}</div>
            </div>

            <div class="vps-check-row" data-row="vps">
              <div>
                <div class="vps-check-label">IP koneksi VPS</div>
                <div class="vps-check-val vps-mono" id="vpsRowVpsVal">${esc(vpsVal)}</div>
                <div class="vps-check-note">${vpsNoteHtml}</div>
              </div>
              <div>${vpsBadge}</div>
            </div>

            <div class="vps-check-row" data-row="muse">
              <div>
                <div class="vps-check-label">IP jendela Muse</div>
                <div class="vps-check-val vps-mono" id="vpsRowMuseVal">${esc(museVal)}</div>
                <div class="vps-check-note">${esc(museNote)}</div>
              </div>
              <div>${museBadge}</div>
            </div>
          </div>

          ${calloutHtml}
        </section>

        <!-- RIGHT: PROFIL VPS -->
        <section class="vps-card" aria-labelledby="vpsProfileHeading">
          <div class="vps-card-head">
            <div>
              <h3 class="vps-card-title" id="vpsProfileHeading">Profil VPS</h3>
              <p class="vps-card-sub">Pilih profil server aktif atau ubah pengaturannya</p>
            </div>
            <div class="vps-card-tools" style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="vps-btn vps-btn-secondary vps-btn-sm" id="vpsBulkImportBtn" ${st.busy ? "disabled" : ""} title="Impor banyak IP proxy sekaligus untuk klaster akun">
                <span>Impor Proxy</span>
              </button>
              <button type="button" class="vps-btn vps-btn-secondary vps-btn-sm" id="vpsNewProfileBtn" ${st.busy ? "disabled" : ""}>
                ${ICO.plus}
                <span>Profil baru</span>
              </button>
            </div>
          </div>

          ${
            list.length === 0
              ? `
            <div class="vps-empty-box">
              <p>Belum ada profil VPS yang tersimpan. Buat profil pertama Anda untuk mulai menghubungkan server VPS.</p>
              <button type="button" class="vps-btn vps-btn-primary" id="vpsEmptyCreateBtn">
                ${ICO.plus}
                <span>Buat profil</span>
              </button>
            </div>
          `
              : `
            <div class="vps-select-wrap">
              <label class="vps-label" for="vpsDashProfileSelect">Profil aktif</label>
              <select class="vps-select" id="vpsDashProfileSelect" ${st.busy ? "disabled" : ""}>
                ${list
                  .map(
                    (p) =>
                      `<option value="${esc(p.id)}" ${p.id === d.activeVpsProfileId ? "selected" : ""}>${esc(p.name)}${
                        p.vpsIp ? ` (${esc(maskIp(p.vpsIp, reveal))})` : ""
                      }</option>`
                  )
                  .join("")}
              </select>
            </div>

            <div class="vps-summary-grid">
              <div class="vps-stat-box">
                <span>Mode koneksi</span>
                <strong id="vpsStatMode">${esc(modeLabel(prof.connectionMode || "ssh"))}</strong>
              </div>
              <div class="vps-stat-box">
                <span>Jendela Muse</span>
                <strong id="vpsStatMuse">${maxWin > 0 ? `${openCount} / ${maxWin} aktif` : `${openCount} aktif`}</strong>
              </div>
              <div class="vps-stat-box">
                <span>Status VPS</span>
                <strong id="vpsStatStatus">${proxyOn ? "Terhubung" : "Tidak terhubung"}</strong>
              </div>
              <div class="vps-stat-box">
                <span>Alamat server</span>
                <strong class="vps-mono" id="vpsStatServer">${esc(serverAddrDisplay)}</strong>
              </div>
            </div>

            <div class="vps-card-footer">
              <button type="button" class="vps-btn vps-btn-primary vps-btn-grow" id="vpsEditProfileBtn" ${st.busy ? "disabled" : ""}>
                ${ICO.sliders}
                <span>Edit pengaturan</span>
              </button>
              <button type="button" class="vps-btn vps-btn-secondary" id="vpsAppOptionsBtn" title="Opsi aplikasi lainnya" aria-label="Opsi aplikasi">
                ${ICO.more}
                <span>Opsi aplikasi</span>
              </button>
            </div>
          `
          }
        </section>
      </div>
    `;
  }

  // ==================== MODAL HELPER ====================
  function openModal({ title, bodyHtml, buttons }) {
    const dlg = $("vpsModal");
    if (!dlg) return;
    dlg.innerHTML = `
      <div class="vps-modal-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="vps-icon-close" data-modal-close aria-label="Tutup dialog">${ICO.close}</button>
      </div>
      <div class="vps-modal-body">${bodyHtml}</div>
      <div class="vps-modal-foot">
        ${(buttons || [])
          .map(
            (b, i) =>
              `<button type="button" class="vps-btn ${b.cls || "vps-btn-secondary"}" data-modal-btn="${i}" ${b.disabled ? "disabled" : ""}>${esc(b.label)}</button>`
          )
          .join("")}
      </div>
    `;
    dlg.querySelector("[data-modal-close]")?.addEventListener("click", () => dlg.close());
    (buttons || []).forEach((b, i) => {
      dlg.querySelector(`[data-modal-btn="${i}"]`)?.addEventListener("click", async () => {
        if (typeof b.onClick === "function") {
          await b.onClick(dlg);
        } else {
          dlg.close();
        }
      });
    });
    if (!dlg.open) dlg.showModal();
  }

  function showGuideModal() {
    openModal({
      title: "Cara membaca hasil pemeriksaan",
      bodyHtml: `
        <p><strong>IP komputer</strong> adalah alamat internet asli perangkat Anda tanpa melalui VPS.</p>
        <p><strong>IP koneksi VPS</strong> adalah alamat keluar yang dipakai setelah tunnel VPS aktif (bisa berbeda dari alamat server yang Anda ketik di pengaturan).</p>
        <p><strong>IP jendela Muse</strong> adalah alamat yang benar-benar terbaca dari dalam jendela browser Muse yang sedang terbuka.</p>
        <p>Jika status tertulis <strong>Cocok</strong>, artinya IP jendela Muse yang diperiksa sama dengan IP VPS. Pemeriksaan berlaku untuk jendela Muse yang diperiksa pada sesi tersebut.</p>
        <p>Secara default, alamat IP disamarkan agar aman saat berbagi layar. Gunakan tombol <strong>Tampilkan IP</strong> untuk melihat alamat lengkapnya.</p>
      `,
      buttons: [{ label: "Mengerti", cls: "vps-btn-primary" }],
    });
  }

  function showDisconnectConfirm() {
    const openCount = getOpenCount(st.appState);
    const museWarn =
      openCount > 0
        ? `Saat ini ada <strong>${openCount} jendela Muse</strong> yang terbuka. Memutuskan koneksi akan menutup seluruh jendela Muse tersebut agar tidak berjalan tanpa VPS.`
        : "Tidak ada jendela Muse yang terbuka saat ini.";
    openModal({
      title: "Putuskan koneksi VPS?",
      bodyHtml: `<p>${museWarn}</p><p>Anda dapat menghubungkan kembali kapan saja.</p>`,
      buttons: [
        { label: "Batal", cls: "vps-btn-secondary" },
        {
          label: "Ya, putuskan",
          cls: "vps-btn-danger-solid",
          onClick: async (dlg) => {
            dlg.close();
            await runDisconnect();
          },
        },
      ],
    });
  }

  function showSwitchProfileConfirm(targetId, targetName) {
    const openCount = getOpenCount(st.appState);
    openModal({
      title: "Ganti profil VPS?",
      bodyHtml: `
        <p>Anda akan beralih ke profil <strong>${esc(targetName)}</strong>.</p>
        <p>Koneksi VPS yang sedang aktif akan diputuskan${
          openCount > 0 ? ` dan <strong>${openCount} jendela Muse</strong> yang terbuka akan ditutup` : ""
        }.</p>
      `,
      buttons: [
        {
          label: "Batal",
          cls: "vps-btn-secondary",
          onClick: (dlg) => {
            dlg.close();
            renderDashboard(); // restore dropdown selection
          },
        },
        {
          label: "Putuskan & ganti profil",
          cls: "vps-btn-primary",
          onClick: async (dlg) => {
            dlg.close();
            await runSwitchProfile(targetId);
          },
        },
      ],
    });
  }

  function showAppOptionsModal() {
    const d = st.appState || {};
    const openCount = getOpenCount(d);
    const proxyOn = Boolean(d.proxyOn);
    openModal({
      title: "Opsi aplikasi",
      bodyHtml: `
        <p>Aksi pemeliharaan dipisahkan dari kontrol koneksi rutin agar tidak terklik tanpa sengaja.</p>
        <button type="button" class="vps-opt-item" id="vpsOptCloseMuse">
          <div>
            <strong>Tutup Semua Muse</strong>
            <small>${openCount > 0 ? `${openCount} jendela Muse sedang terbuka` : "Tidak ada jendela Muse yang terbuka"}</small>
          </div>
          <span class="vps-badge ${openCount > 0 ? "vps-badge-warn" : "vps-badge-neutral"}">${openCount} aktif</span>
        </button>
        <button type="button" class="vps-opt-item" id="vpsOptPruneCache" ${proxyOn ? "disabled" : ""}>
          <div>
            <strong>Bersihkan Cache Chromium</strong>
            <small>${proxyOn ? "Putuskan koneksi VPS terlebih dahulu untuk membersihkan cache" : "Hapus cache sementara tanpa menghapus login akun Muse"}</small>
          </div>
          <span class="vps-badge vps-badge-neutral">Pemeliharaan</span>
        </button>
      `,
      buttons: [{ label: "Tutup", cls: "vps-btn-secondary" }],
    });

    const dlg = $("vpsModal");
    dlg?.querySelector("#vpsOptCloseMuse")?.addEventListener("click", () => {
      dlg.close();
      openModal({
        title: "Tutup semua jendela Muse?",
        bodyHtml:
          openCount > 0
            ? `<p>Sebanyak <strong>${openCount} jendela Muse</strong> yang sedang terbuka akan ditutup. Proses atau percakapan yang belum tersimpan di jendela tersebut dapat terhenti.</p>`
            : `<p>Tidak ada jendela Muse yang sedang terbuka. Tetap jalankan pembersihan jendela?</p>`,
        buttons: [
          { label: "Batal", cls: "vps-btn-secondary" },
          {
            label: "Tutup Semua Muse",
            cls: "vps-btn-danger-solid",
            onClick: async (confirmDlg) => {
              confirmDlg.close();
              const res = await api.closeAllMuseWindows();
              showToast(res?.message || "Semua jendela Muse ditutup.");
              await refreshAll();
            },
          },
        ],
      });
    });

    dlg?.querySelector("#vpsOptPruneCache")?.addEventListener("click", async () => {
      dlg.close();
      const res = await api.pruneJunk();
      showToast(res?.message || "Pembersihan cache dimulai.");
    });
  }

  // ==================== ACTIONS ====================
  async function refreshAll() {
    if (typeof window.__arvaRefresh === "function") {
      await window.__arvaRefresh();
      return;
    }
    const d = await api.getState();
    onAppState(d);
  }

  async function runConnect() {
    if (st.busy) return;
    st.busy = "connecting";
    st.checkResult = null;
    renderDashboard();
    try {
      const r = await api.proxyStart();
      if (!r?.ok) {
        showToast(r?.message || "Gagal menghubungkan ke VPS.");
      } else {
        showToast(r.message || "VPS terhubung.");
      }
    } catch (e) {
      showToast(String(e?.message || "Gagal menghubungkan ke VPS."));
    } finally {
      st.busy = "";
      await refreshAll();
    }
  }

  async function runDisconnect() {
    if (st.busy) return;
    st.busy = "disconnecting";
    st.checkReqSeq += 1; // invalidate any in-flight check
    st.checkResult = null;
    renderDashboard();
    try {
      const r = await api.proxyStop();
      showToast(r?.message || "Koneksi VPS diputuskan.");
    } catch (e) {
      showToast(String(e?.message || "Gagal memutuskan koneksi."));
    } finally {
      st.busy = "";
      await refreshAll();
    }
  }

  async function runCheckIp() {
    if (st.busy) return;
    if (!st.appState?.proxyOn) {
      showToast("Hubungkan VPS terlebih dahulu sebelum memeriksa koneksi.");
      return;
    }
    const mySeq = ++st.checkReqSeq;
    const mySession = st.sessionKey;
    st.busy = "checking";
    renderDashboard();
    try {
      const r = await api.checkIp();
      // Discard late/stale response if session changed or newer request started
      if (mySeq !== st.checkReqSeq || mySession !== st.sessionKey) return;
      const viaOk = isValidIp(r?.viaProxy);
      st.checkResult = {
        local: r?.local || "—",
        viaProxy: r?.viaProxy || "—",
        museWindowIp: r?.museWindowIp || "—",
        geo: r?.geo || null,
        checkedAt: new Date(),
        failed: !viaOk,
        failReason: !viaOk ? "IP keluar VPS tidak terbaca. Pastikan server VPS aktif dan memiliki akses internet." : "",
        checkedOpenCount: getOpenCount(st.appState),
        museInvalidated: false,
      };
    } catch (e) {
      if (mySeq !== st.checkReqSeq || mySession !== st.sessionKey) return;
      st.checkResult = {
        local: "—",
        viaProxy: "—",
        museWindowIp: "—",
        geo: null,
        checkedAt: new Date(),
        failed: true,
        failReason: "Pemeriksaan gagal karena kesalahan jaringan atau batas waktu habis.",
        checkedOpenCount: getOpenCount(st.appState),
        museInvalidated: false,
      };
    } finally {
      if (mySeq === st.checkReqSeq) {
        st.busy = "";
        renderDashboard();
      }
    }
  }

  async function runOpenFirstMuse() {
    if (st.busy) return;
    const accounts = Array.isArray(st.appState?.accounts) ? st.appState.accounts : [];
    const target = accounts.find((a) => a.status === "ready") || accounts[0];
    if (!target) {
      if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("accounts");
      return;
    }
    st.busy = "opening_muse";
    renderDashboard();
    try {
      showToast(`Membuka jendela Muse (${target.label || "Akun"})…`);
      const r = await api.openMuseAccount(target.id);
      if (r?.message) showToast(r.message);
    } catch (e) {
      showToast(String(e?.message || "Gagal membuka jendela Muse."));
    } finally {
      st.busy = "";
      await refreshAll();
    }
  }

  async function runSwitchProfile(targetId) {
    if (st.busy) return;
    st.busy = "switching";
    st.checkReqSeq += 1;
    st.checkResult = null;
    renderDashboard();
    try {
      const r = await api.setActiveVpsProfile(targetId, null);
      if (r?.message) showToast(r.message);
    } catch (e) {
      showToast(String(e?.message || "Gagal mengganti profil VPS."));
    } finally {
      st.busy = "";
      await refreshAll();
    }
  }

  // ==================== SLIDE-OVER SETTINGS DRAWER ====================
  function readDrawerSnapshot() {
    const dlg = $("vpsDrawer");
    if (!dlg || !dlg.open) return "";
    const fields = [
      "vpsDName",
      "vpsDMode",
      "vpsDIp",
      "vpsDSshPort",
      "vpsDSshUser",
      "vpsDSshAuth",
      "vpsDSshPass",
      "vpsDKeyPath",
      "vpsDKeyPass",
      "vpsDUdpPort",
      "vpsDUdpUser",
      "vpsDUdpPass",
      "vpsDLocalPort",
      "vpsDMaxWin",
      "vpsDIdleMin",
      "vpsDSignupUrl",
    ];
    return JSON.stringify(fields.map((id) => $(id)?.value ?? ""));
  }

  function isDrawerDirty() {
    const dlg = $("vpsDrawer");
    if (!dlg || !dlg.open) return false;
    return readDrawerSnapshot() !== st.drawerInitialSnapshot;
  }

  function syncDrawerModeFields() {
    const mode = $("vpsDMode")?.value || "ssh";
    const auth = $("vpsDSshAuth")?.value || "password";
    const isUdp = mode === "socks5udp";
    const isKey = auth === "privateKey";

    document.querySelectorAll("#vpsDrawer .vps-ssh-only").forEach((el) => {
      el.classList.toggle("vps-hidden", isUdp);
    });
    document.querySelectorAll("#vpsDrawer .vps-udp-only").forEach((el) => {
      el.classList.toggle("vps-hidden", !isUdp);
    });
    if (!isUdp) {
      $("vpsWrapSshPass")?.classList.toggle("vps-hidden", isKey);
      $("vpsWrapKeyPath")?.classList.toggle("vps-hidden", !isKey);
      $("vpsWrapKeyPass")?.classList.toggle("vps-hidden", !isKey);
    }
  }

  function openSettingsDrawer(mode) {
    const dlg = $("vpsDrawer");
    if (!dlg) return;
    st.drawerMode = mode; // "edit" | "create"
    st.drawerError = "";
    st.drawerSaving = false;

    const d = st.appState || {};
    const prof = mode === "create" ? {} : d.profile || {};
    const { list, active } = getActiveProfileMeta(d);
    const isEdit = mode === "edit";

    const hasSavedSshPass = isEdit && Boolean(prof.sshPassword);
    const hasSavedKeyPass = isEdit && Boolean(prof.keyPassphrase);
    const hasSavedUdpPass = isEdit && Boolean(prof.udpPassword);

    const connMode = prof.connectionMode || "ssh";
    const sshAuth = prof.sshAuth || "password";

    dlg.innerHTML = `
      <div class="vps-drawer-head">
        <div>
          <h2 id="vpsDrawerTitle">${isEdit ? "Edit pengaturan VPS" : "Buat profil VPS baru"}</h2>
          <p>${isEdit ? `Mengubah profil "${esc(active?.name || prof.vpsProfileName || "Profil VPS")}"` : "Siapkan profil server VPS baru untuk koneksi Arva Nexmus"}</p>
        </div>
        <button type="button" class="vps-icon-close" id="vpsDrawerClose" aria-label="Tutup panel pengaturan">${ICO.close}</button>
      </div>

      <form id="vpsDrawerForm" class="vps-drawer-body" autocomplete="off" novalidate>
        <div id="vpsDrawerErr" class="vps-drawer-err vps-hidden" role="alert"></div>

        <div class="vps-form-sec">
          <p class="vps-form-sec-title">Identitas &amp; Mode Koneksi</p>
          <div class="vps-field">
            <label for="vpsDName">Nama profil</label>
            <input id="vpsDName" class="vps-input" type="text" placeholder="Misal: VPS Singapura Utama" value="${esc(isEdit ? prof.vpsProfileName || active?.name || "" : "")}" />
          </div>
          <div class="vps-field">
            <label for="vpsDMode">Mode koneksi</label>
            <select id="vpsDMode" class="vps-select">
              <option value="ssh" ${connMode === "ssh" ? "selected" : ""}>Tunnel standar (SSH SOCKS5)</option>
              <option value="socks5udp" ${connMode === "socks5udp" ? "selected" : ""}>Proxy SOCKS5 (Webshare atau relay UDP)</option>
            </select>
          </div>
          <details class="vps-details">
            <summary>Kapan memilih SSH atau Proxy SOCKS5?</summary>
            <div class="vps-details-body">
              <div><strong>Tunnel standar (SSH):</strong> Cocok untuk browsing, pendaftaran, dan chat Muse sehari-hari. Cukup menggunakan akses SSH standar VPS.</div>
              <div><strong>Proxy SOCKS5:</strong> Pilih untuk proxy seperti Webshare, atau VPS dengan relay UDP. Panggilan suara hanya berjalan jika servernya mendukung UDP; Webshare tidak mendukungnya.</div>
            </div>
          </details>
        </div>

        <div class="vps-form-sec">
          <p class="vps-form-sec-title">Server &amp; Autentikasi</p>
          <div class="vps-field">
            <label for="vpsDIp">Alamat server VPS</label>
            <input id="vpsDIp" class="vps-input vps-mono" type="text" placeholder="203.0.113.10 atau domain.com" value="${esc(isEdit ? prof.vpsIp || "" : "")}" />
          </div>

          <!-- SSH MODE FIELDS -->
          <div class="vps-field-row vps-ssh-only">
            <div class="vps-field">
              <label for="vpsDSshPort">Port SSH</label>
              <input id="vpsDSshPort" class="vps-input vps-mono" type="number" min="1" max="65535" value="${esc(isEdit ? prof.sshPort ?? 22 : 22)}" />
            </div>
            <div class="vps-field">
              <label for="vpsDSshUser">Username SSH</label>
              <input id="vpsDSshUser" class="vps-input vps-mono" type="text" value="${esc(isEdit ? prof.sshUser || "root" : "root")}" />
            </div>
          </div>

          <div class="vps-field vps-ssh-only">
            <label for="vpsDSshAuth">Metode login</label>
            <select id="vpsDSshAuth" class="vps-select">
              <option value="password" ${sshAuth === "password" ? "selected" : ""}>Kata sandi</option>
              <option value="privateKey" ${sshAuth === "privateKey" ? "selected" : ""}>File Private Key (.pem / .key)</option>
            </select>
          </div>

          <div class="vps-field vps-ssh-only" id="vpsWrapSshPass">
            <label for="vpsDSshPass">Kata sandi SSH</label>
            <input id="vpsDSshPass" class="vps-input" type="password" value="" placeholder="${hasSavedSshPass ? "Tersimpan — kosongkan jika tidak diubah" : "Masukkan kata sandi SSH"}" />
            ${hasSavedSshPass ? `<span class="vps-hint">Kata sandi sudah tersimpan dengan aman. Biarkan kosong jika tidak ingin mengubahnya.</span>` : ""}
          </div>

          <div class="vps-field vps-ssh-only" id="vpsWrapKeyPath">
            <label for="vpsDKeyPath">File Private Key</label>
            <div class="vps-input-group">
              <input id="vpsDKeyPath" class="vps-input vps-mono" type="text" placeholder="C:\\path\\id_rsa.pem" value="${esc(isEdit ? prof.privateKeyPath || "" : "")}" />
              <button type="button" class="vps-btn vps-btn-secondary vps-btn-sm" id="vpsPickKeyBtn">Pilih file…</button>
            </div>
          </div>

          <div class="vps-field vps-ssh-only" id="vpsWrapKeyPass">
            <label for="vpsDKeyPass">Passphrase kunci (opsional)</label>
            <input id="vpsDKeyPass" class="vps-input" type="password" value="" placeholder="${hasSavedKeyPass ? "Tersimpan — kosongkan jika tidak diubah" : "Kosongkan jika kunci tanpa passphrase"}" />
          </div>

          <!-- SOCKS5 UDP MODE FIELDS -->
          <div class="vps-field-row vps-udp-only">
            <div class="vps-field">
              <label for="vpsDUdpPort">Port proxy</label>
              <input id="vpsDUdpPort" class="vps-input vps-mono" type="number" min="1" max="65535" value="${esc(isEdit ? prof.udpPort ?? 10808 : 10808)}" />
            </div>
            <div class="vps-field">
              <label for="vpsDUdpUser">Username proxy</label>
              <input id="vpsDUdpUser" class="vps-input vps-mono" type="text" value="${esc(isEdit ? prof.udpUser || "arva" : "arva")}" />
            </div>
          </div>

          <div class="vps-field vps-udp-only">
            <label for="vpsDUdpPass">Kata sandi proxy</label>
            <input id="vpsDUdpPass" class="vps-input" type="password" value="" placeholder="${hasSavedUdpPass ? "Tersimpan — kosongkan jika tidak diubah" : "Masukkan kata sandi proxy"}" />
            ${hasSavedUdpPass ? `<span class="vps-hint">Kata sandi proxy sudah tersimpan. Biarkan kosong jika tidak ingin mengubahnya.</span>` : ""}
          </div>
        </div>

        <details class="vps-details">
          <summary>Pengaturan lanjutan</summary>
          <div class="vps-details-body">
            <div class="vps-field-row">
              <div class="vps-field">
                <label for="vpsDLocalPort">Port lokal SOCKS5</label>
                <input id="vpsDLocalPort" class="vps-input vps-mono" type="number" min="1024" max="65535" value="${esc(isEdit ? prof.localPort ?? 1080 : 1080)}" />
              </div>
              <div class="vps-field">
                <label for="vpsDMaxWin">Maksimal jendela Muse</label>
                <input id="vpsDMaxWin" class="vps-input" type="number" min="0" value="${esc(isEdit ? prof.museMaxWindows ?? 0 : d.profile?.museMaxWindows ?? 0)}" />
                <span class="vps-hint">Isi 0 untuk tanpa batas.</span>
              </div>
            </div>
            <div class="vps-field-row">
              <div class="vps-field">
                <label for="vpsDIdleMin">Tutup otomatis saat tidak aktif (menit)</label>
                <input id="vpsDIdleMin" class="vps-input" type="number" min="0" max="120" value="${esc(isEdit ? prof.museIdleMinutes ?? 10 : d.profile?.museIdleMinutes ?? 10)}" />
                <span class="vps-hint">Isi 0 untuk menonaktifkan tutup otomatis.</span>
              </div>
              <div class="vps-field">
                <label for="vpsDSignupUrl">URL pendaftaran Muse</label>
                <input id="vpsDSignupUrl" class="vps-input" type="url" value="${esc(isEdit ? prof.museSignupUrl || "https://muse.ai/join" : d.profile?.museSignupUrl || "https://muse.ai/join")}" />
              </div>
            </div>
          </div>
        </details>
      </form>

      <div class="vps-drawer-foot">
        ${
          isEdit && list.length > 1
            ? `<button type="button" class="vps-btn vps-btn-danger-soft vps-btn-sm" id="vpsDeleteProfileBtn" ${d.proxyOn ? 'title="Putuskan koneksi VPS terlebih dahulu untuk menghapus profil"' : ""}>Hapus profil</button>`
            : `<span></span>`
        }
        <div class="vps-drawer-foot-right">
          <button type="button" class="vps-btn vps-btn-secondary" id="vpsDrawerCancel">Batal</button>
          <button type="submit" form="vpsDrawerForm" class="vps-btn vps-btn-primary" id="vpsSaveProfileBtn">Simpan pengaturan</button>
        </div>
      </div>
    `;

    syncDrawerModeFields();
    if (!dlg.open) dlg.showModal();
    st.drawerInitialSnapshot = readDrawerSnapshot();

    $("vpsDMode")?.addEventListener("change", syncDrawerModeFields);
    $("vpsDSshAuth")?.addEventListener("change", syncDrawerModeFields);
    $("vpsPickKeyBtn")?.addEventListener("click", async () => {
      const r = await api.pickPrivateKeyFile();
      if (r?.ok && r.path && $("vpsDKeyPath")) {
        $("vpsDKeyPath").value = r.path;
      }
    });

    const tryClose = () => requestCloseDrawer();
    $("vpsDrawerClose")?.addEventListener("click", tryClose);
    $("vpsDrawerCancel")?.addEventListener("click", tryClose);

    $("vpsDeleteProfileBtn")?.addEventListener("click", () => {
      if (st.appState?.proxyOn) {
        showDrawerError("Putuskan koneksi VPS terlebih dahulu sebelum menghapus profil ini.");
        return;
      }
      const targetName = active?.name || prof.vpsProfileName || "Profil VPS";
      const targetId = active?.id || d.activeVpsProfileId;
      openModal({
        title: `Hapus profil "${targetName}"?`,
        bodyHtml: `<p>Profil <strong>${esc(targetName)}</strong> beserta pengaturannya akan dihapus permanen dari perangkat ini. Akun Muse dan lisensi Anda tidak terpengaruh.</p>`,
        buttons: [
          { label: "Batal", cls: "vps-btn-secondary" },
          {
            label: "Ya, hapus profil",
            cls: "vps-btn-danger-solid",
            onClick: async (confirmDlg) => {
              confirmDlg.close();
              const res = await api.deleteVpsProfile(targetId);
              if (!res?.ok) {
                showDrawerError(res?.message || "Gagal menghapus profil.");
                return;
              }
              dlg.close();
              showToast("Profil VPS dihapus.");
              await refreshAll();
            },
          },
        ],
      });
    });

    $("vpsDrawerForm")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      await saveDrawerForm();
    });
  }

  function showDrawerError(msg) {
    const el = $("vpsDrawerErr");
    if (!el) return;
    if (!msg) {
      el.classList.add("vps-hidden");
      el.textContent = "";
      return;
    }
    el.textContent = msg;
    el.classList.remove("vps-hidden");
  }

  function requestCloseDrawer() {
    const dlg = $("vpsDrawer");
    if (!dlg || !dlg.open) return;
    if (!isDrawerDirty()) {
      dlg.close();
      return;
    }
    openModal({
      title: "Ada perubahan yang belum disimpan",
      bodyHtml: `<p>Pengaturan VPS yang baru Anda ubah belum disimpan. Apa yang ingin Anda lakukan?</p>`,
      buttons: [
        { label: "Kembali edit", cls: "vps-btn-secondary" },
        {
          label: "Buang perubahan",
          cls: "vps-btn-danger-soft",
          onClick: (mDlg) => {
            mDlg.close();
            dlg.close();
          },
        },
        {
          label: "Simpan",
          cls: "vps-btn-primary",
          onClick: async (mDlg) => {
            mDlg.close();
            await saveDrawerForm();
          },
        },
      ],
    });
  }

  async function saveDrawerForm() {
    if (st.drawerSaving) return;
    showDrawerError("");

    const isCreate = st.drawerMode === "create";
    const existing = st.appState?.profile || {};
    const name = ($("vpsDName")?.value || "").trim() || "Profil VPS";
    const connectionMode = $("vpsDMode")?.value || "ssh";
    const vpsIp = ($("vpsDIp")?.value || "").trim();
    const sshPort = Number($("vpsDSshPort")?.value) || 22;
    const sshUser = ($("vpsDSshUser")?.value || "").trim();
    const sshAuth = $("vpsDSshAuth")?.value || "password";
    const sshPasswordRaw = $("vpsDSshPass")?.value || "";
    const privateKeyPath = ($("vpsDKeyPath")?.value || "").trim();
    const keyPassphraseRaw = $("vpsDKeyPass")?.value || "";
    const udpPort = Number($("vpsDUdpPort")?.value) || 10808;
    const udpUser = ($("vpsDUdpUser")?.value || "").trim();
    const udpPasswordRaw = $("vpsDUdpPass")?.value || "";
    const localPort = Number($("vpsDLocalPort")?.value) || 1080;
    const museMaxWindows = Math.max(0, Number($("vpsDMaxWin")?.value) || 0);
    const museIdleMinutes = Math.min(120, Math.max(0, Number($("vpsDIdleMin")?.value) || 0));
    const museSignupUrl = ($("vpsDSignupUrl")?.value || "").trim() || "https://muse.ai/join";

    if (!vpsIp) {
      showDrawerError("Alamat server VPS wajib diisi.");
      return;
    }
    if (connectionMode === "ssh") {
      if (!sshUser) {
        showDrawerError("Username SSH wajib diisi.");
        return;
      }
      if (sshAuth === "privateKey" && !privateKeyPath) {
        showDrawerError("Pilih file Private Key terlebih dahulu.");
        return;
      }
      if (sshAuth === "password" && !sshPasswordRaw && (isCreate || !existing.sshPassword)) {
        showDrawerError("Kata sandi SSH wajib diisi.");
        return;
      }
    } else {
      if (!udpPort) {
        showDrawerError("Port relay UDP/TCP wajib diisi.");
        return;
      }
      if (!udpUser) {
        showDrawerError("Username relay wajib diisi.");
        return;
      }
      if (!udpPasswordRaw && (isCreate || !existing.udpPassword)) {
        showDrawerError("Kata sandi relay wajib diisi.");
        return;
      }
    }

    const payload = {
      vpsProfileName: name,
      connectionMode,
      vpsIp,
      sshPort,
      sshUser: sshUser || "root",
      sshAuth,
      privateKeyPath,
      udpPort,
      udpUser: udpUser || "arva",
      localPort,
      museMaxWindows,
      museIdleMinutes,
      museSignupUrl,
    };
    // Secret hygiene: only include password fields if user explicitly typed a new value
    if (sshPasswordRaw) payload.sshPassword = sshPasswordRaw;
    if (keyPassphraseRaw) payload.keyPassphrase = keyPassphraseRaw;
    if (udpPasswordRaw) payload.udpPassword = udpPasswordRaw;

    st.drawerSaving = true;
    const saveBtn = $("vpsSaveProfileBtn");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Menyimpan…";
    }

    try {
      if (isCreate) {
        const cr = await api.createVpsProfile(name);
        if (!cr?.ok) {
          showDrawerError(cr?.message || "Gagal membuat profil VPS baru.");
          return;
        }
      }
      const res = await api.saveProxyProfile(payload);
      if (res && res.ok === false) {
        showDrawerError(res.message || "Gagal menyimpan pengaturan VPS.");
        return;
      }
      const dlg = $("vpsDrawer");
      if (dlg?.open) dlg.close();
      showToast(
        res?.disconnected
          ? "Pengaturan disimpan. Koneksi VPS diputuskan karena target server berubah."
          : isCreate
            ? `Profil "${name}" berhasil dibuat.`
            : "Pengaturan VPS disimpan."
      );
      await refreshAll();
    } catch (e) {
      showDrawerError(String(e?.message || "Gagal menyimpan pengaturan VPS."));
    } finally {
      st.drawerSaving = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "Simpan pengaturan";
      }
    }
  }

  // ==================== STATE SYNC ====================
  function onAppState(d) {
    if (!d) return;
    const prevKey = st.sessionKey;
    const nextKey = computeSessionKey(d);
    const nextOpenCount = getOpenCount(d);

    st.appState = d;
    st.sessionKey = nextKey;

    if (prevKey && prevKey !== nextKey) {
      // Session/profile/connection changed -> discard old check results & cancel busy checking state
      st.checkReqSeq += 1;
      st.checkResult = null;
      if (st.busy === "checking") st.busy = "";
    } else if (st.prevOpenCount > 0 && nextOpenCount === 0 && st.checkResult && isValidIp(st.checkResult.museWindowIp)) {
      // Muse window closed -> invalidate Muse IP without faking a new check timestamp
      st.checkResult = {
        ...st.checkResult,
        museWindowIp: "—",
        museInvalidated: true,
      };
    }

    st.prevOpenCount = nextOpenCount;
    renderDashboard();
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    const root = $("vpsDashRoot");
    if (root) {
      root.addEventListener("click", (ev) => {
        const btn = ev.target.closest("button");
        if (!btn || btn.disabled) return;

        if (btn.id === "vpsMaskToggle") {
          st.revealIps = !st.revealIps;
          renderDashboard();
          return;
        }
        if (btn.id === "vpsHelpBtn") {
          showGuideModal();
          return;
        }
        if (btn.id === "vpsGuideBtn") {
          const base = String(st.appState?.license?.serverUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/+$/, "");
          void api.openExternalUrl(`${base}/panduan-proxy`);
          return;
        }
        if (btn.id === "vpsBulkImportBtn") {
          showBulkImportProxyModal();
          return;
        }
        if (btn.id === "vpsNewProfileBtn" || btn.id === "vpsEmptyCreateBtn") {
          openSettingsDrawer("create");
          return;
        }
        if (btn.id === "vpsEditProfileBtn") {
          openSettingsDrawer("edit");
          return;
        }
        if (btn.id === "vpsAppOptionsBtn") {
          showAppOptionsModal();
          return;
        }

        const action = btn.dataset.action;
        if (action === "create_profile") openSettingsDrawer("create");
        else if (action === "edit_profile") openSettingsDrawer("edit");
        else if (action === "connect") void runConnect();
        else if (action === "disconnect") showDisconnectConfirm();
        else if (action === "check") void runCheckIp();
        else if (action === "open_muse") void runOpenFirstMuse();
        else if (action === "go_accounts" && typeof window.__arvaNavigate === "function") {
          window.__arvaNavigate("accounts");
        }
      });

      root.addEventListener("change", (ev) => {
        const sel = ev.target.closest("#vpsDashProfileSelect");
        if (!sel) return;
        const targetId = sel.value;
        const d = st.appState;
        if (!d || targetId === d.activeVpsProfileId) return;
        const targetProf = (d.vpsProfiles || []).find((p) => p.id === targetId);
        if (d.proxyOn) {
          showSwitchProfileConfirm(targetId, targetProf?.name || "Profil baru");
        } else {
          void runSwitchProfile(targetId);
        }
      });
    }

    const drawer = $("vpsDrawer");
    if (drawer) {
      drawer.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        requestCloseDrawer();
      });
      drawer.addEventListener("click", (ev) => {
        if (ev.target === drawer) requestCloseDrawer();
      });
    }

    const modal = $("vpsModal");
    if (modal) {
      modal.addEventListener("click", (ev) => {
        if (ev.target === modal) modal.close();
      });
    }
  }

  const COUNTRY_NAMES = {
    US: "United States",
    SG: "Singapore",
    ID: "Indonesia",
    GB: "United Kingdom",
    UK: "United Kingdom",
    DE: "Germany",
    NL: "Netherlands",
    FR: "France",
    JP: "Japan",
    AU: "Australia",
    CA: "Canada",
    HK: "Hong Kong",
    KR: "South Korea",
    IN: "India",
    BR: "Brazil",
    SE: "Sweden",
    CH: "Switzerland",
    FI: "Finland",
    PL: "Poland",
    ES: "Spain",
    IT: "Italy",
    MY: "Malaysia",
    TH: "Thailand",
    VN: "Vietnam",
    AE: "United Arab Emirates",
  };

  function getFlagSvg(code) {
    const c = String(code || "").toUpperCase();
    const wrap = (inner) =>
      `<svg width="18" height="12" viewBox="0 0 18 12" style="border-radius:2px; box-shadow:0 0 0 1px rgba(15,23,42,0.18); flex-shrink:0; display:inline-block; vertical-align:middle;" aria-hidden="true">${inner}</svg>`;
    if (c === "US") {
      return wrap(
        `<rect width="18" height="12" fill="#B22234"/>` +
          `<rect y="1.8" width="18" height="1.2" fill="#fff"/><rect y="4.2" width="18" height="1.2" fill="#fff"/>` +
          `<rect y="6.6" width="18" height="1.2" fill="#fff"/><rect y="9.0" width="18" height="1.2" fill="#fff"/>` +
          `<rect width="8" height="6.6" fill="#3C3B6E"/>` +
          `<circle cx="2" cy="1.8" r="0.55" fill="#fff"/><circle cx="4" cy="1.8" r="0.55" fill="#fff"/><circle cx="6" cy="1.8" r="0.55" fill="#fff"/>` +
          `<circle cx="3" cy="3.3" r="0.55" fill="#fff"/><circle cx="5" cy="3.3" r="0.55" fill="#fff"/>` +
          `<circle cx="2" cy="4.8" r="0.55" fill="#fff"/><circle cx="4" cy="4.8" r="0.55" fill="#fff"/><circle cx="6" cy="4.8" r="0.55" fill="#fff"/>`
      );
    }
    if (c === "ID") return wrap(`<rect width="18" height="6" fill="#CE1126"/><rect y="6" width="18" height="6" fill="#FFFFFF"/>`);
    if (c === "SG") {
      return wrap(
        `<rect width="18" height="6" fill="#EF3340"/><rect y="6" width="18" height="6" fill="#FFFFFF"/>` +
          `<circle cx="4.6" cy="3" r="1.9" fill="#FFFFFF"/><circle cx="5.3" cy="3" r="1.6" fill="#EF3340"/>`
      );
    }
    if (c === "DE") return wrap(`<rect width="18" height="4" fill="#000"/><rect y="4" width="18" height="4" fill="#DD0000"/><rect y="8" width="18" height="4" fill="#FFCE00"/>`);
    if (c === "NL") return wrap(`<rect width="18" height="4" fill="#AE1C28"/><rect y="4" width="18" height="4" fill="#FFFFFF"/><rect y="8" width="18" height="4" fill="#21468B"/>`);
    if (c === "FR") return wrap(`<rect width="6" height="12" fill="#002395"/><rect x="6" width="6" height="12" fill="#FFFFFF"/><rect x="12" width="6" height="12" fill="#ED2939"/>`);
    if (c === "IT") return wrap(`<rect width="6" height="12" fill="#009246"/><rect x="6" width="6" height="12" fill="#FFFFFF"/><rect x="12" width="6" height="12" fill="#CE2B37"/>`);
    if (c === "JP") return wrap(`<rect width="18" height="12" fill="#FFFFFF"/><circle cx="9" cy="6" r="3.4" fill="#BC002D"/>`);
    if (c === "GB" || c === "UK") {
      return wrap(
        `<rect width="18" height="12" fill="#012169"/>` +
          `<path d="M0 0L18 12M18 0L0 12" stroke="#fff" stroke-width="2.2"/><path d="M0 0L18 12M18 0L0 12" stroke="#C8102E" stroke-width="1"/>` +
          `<path d="M9 0V12M0 6H18" stroke="#fff" stroke-width="3.2"/><path d="M9 0V12M0 6H18" stroke="#C8102E" stroke-width="1.8"/>`
      );
    }
    if (c === "CA") return wrap(`<rect width="4.5" height="12" fill="#FF0000"/><rect x="4.5" width="9" height="12" fill="#fff"/><rect x="13.5" width="4.5" height="12" fill="#FF0000"/><circle cx="9" cy="6" r="2.2" fill="#FF0000"/>`);
    if (c === "AU") return wrap(`<rect width="18" height="12" fill="#00008B"/><rect width="8" height="6" fill="#012169"/><path d="M4 0V6M0 3H8" stroke="#fff" stroke-width="1.4"/><path d="M4 0V6M0 3H8" stroke="#C8102E" stroke-width="0.7"/><circle cx="13.5" cy="4" r="1" fill="#fff"/><circle cx="13.5" cy="8.5" r="1.2" fill="#fff"/>`);
    if (c === "KR") return wrap(`<rect width="18" height="12" fill="#FFFFFF"/><circle cx="9" cy="6" r="3" fill="#CD2E3A"/><path d="M6 6a3 3 0 0 0 6 0z" fill="#0047A0"/>`);
    if (c === "IN") return wrap(`<rect width="18" height="4" fill="#FF9933"/><rect y="4" width="18" height="4" fill="#fff"/><rect y="8" width="18" height="4" fill="#138808"/><circle cx="9" cy="6" r="1.4" fill="#000080"/>`);
    if (c === "PL") return wrap(`<rect width="18" height="6" fill="#FFFFFF"/><rect y="6" width="18" height="6" fill="#DC143C"/>`);
    if (c === "SE") return wrap(`<rect width="18" height="12" fill="#006AA7"/><rect x="5" width="2.4" height="12" fill="#FECC00"/><rect y="4.8" width="18" height="2.4" fill="#FECC00"/>`);
    if (c === "FI") return wrap(`<rect width="18" height="12" fill="#FFFFFF"/><rect x="5" width="2.6" height="12" fill="#003580"/><rect y="4.7" width="18" height="2.6" fill="#003580"/>`);
    if (c === "CH") return wrap(`<rect width="18" height="12" fill="#FF0000"/><rect x="7.6" y="2.5" width="2.8" height="7" fill="#fff"/><rect x="5.5" y="4.6" width="7" height="2.8" fill="#fff"/>`);
    if (c === "VN") return wrap(`<rect width="18" height="12" fill="#DA251D"/><circle cx="9" cy="6" r="2.2" fill="#FFFF00"/>`);
    if (c === "TH") return wrap(`<rect width="18" height="2" fill="#A51931"/><rect y="2" width="18" height="2" fill="#fff"/><rect y="4" width="18" height="4" fill="#2D2A4A"/><rect y="8" width="18" height="2" fill="#fff"/><rect y="10" width="18" height="2" fill="#A51931"/>`);
    if (c === "MY") return wrap(`<rect width="18" height="12" fill="#CC0001"/><rect y="2" width="18" height="1.5" fill="#fff"/><rect y="5" width="18" height="1.5" fill="#fff"/><rect y="8" width="18" height="1.5" fill="#fff"/><rect width="8" height="6.5" fill="#010066"/><circle cx="4" cy="3.2" r="1.7" fill="#FFCC00"/>`);
    if (c === "HK") return wrap(`<rect width="18" height="12" fill="#DE2910"/><circle cx="9" cy="6" r="2.4" fill="#fff"/>`);
    if (c === "BR") return wrap(`<rect width="18" height="12" fill="#009C3B"/><polygon points="9,1.5 16,6 9,10.5 2,6" fill="#FFDF00"/><circle cx="9" cy="6" r="2.2" fill="#002776"/>`);
    if (c === "ES") return wrap(`<rect width="18" height="3" fill="#AA151B"/><rect y="3" width="18" height="6" fill="#F1BF00"/><rect y="9" width="18" height="3" fill="#AA151B"/>`);
    if (c === "AE") return wrap(`<rect width="4.5" height="12" fill="#FF0000"/><rect x="4.5" width="13.5" height="4" fill="#00732F"/><rect x="4.5" y="4" width="13.5" height="4" fill="#fff"/><rect x="4.5" y="8" width="13.5" height="4" fill="#000"/>`);
    return wrap(
      `<rect width="18" height="12" fill="#1e293b"/>` +
        `<text x="9" y="8.8" text-anchor="middle" fill="#f8fafc" font-size="6.8" font-family="sans-serif" font-weight="700">${esc(c.slice(0, 2) || "IP")}</text>`
    );
  }

  function resolveCountryName(code, rawName) {
    const clean = String(rawName || "").trim();
    if (clean && clean !== "—") return clean;
    const c = String(code || "").toUpperCase();
    return COUNTRY_NAMES[c] || c || "";
  }

  function renderCountryFlagInline(code, rawName) {
    const name = resolveCountryName(code, rawName);
    if (!name && !code) return "";
    return `<span style="display:inline-flex; align-items:center; gap:6px;">${getFlagSvg(code)}<span style="opacity:0.45;">|</span><strong>${esc(name)}</strong></span>`;
  }

  function renderCountryFlagPill(code, rawName) {
    const name = resolveCountryName(code, rawName);
    if (!name && !code) return "";
    return `<span class="vps-hero-prof-tag" style="display:inline-flex; align-items:center; gap:6px; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.35); color:#ecfdf5;" title="Lokasi server VPS: ${esc(name)}${code ? ` (${esc(code)})` : ""}">${getFlagSvg(code)}<span style="opacity:0.55;">|</span><span>${esc(name)}</span></span>`;
  }

  function showBulkImportProxyModal() {
    const dlg = $("vpsModal");
    if (!dlg || typeof api?.bulkImportVpsProfiles !== "function") return;
    dlg.innerHTML = `
      <div class="vps-modal-head">
        <h3>Impor Massal IP Proxy (Klaster Akun)</h3>
        <button type="button" class="vps-icon-btn" id="vpsBulkClose" aria-label="Tutup">&times;</button>
      </div>
      <div class="vps-modal-body" style="display:flex; flex-direction:column; gap:10px;">
        <p style="margin:0; font-size:12.5px; opacity:0.85; line-height:1.5;">
          Tempel daftar proxy, satu baris per IP. Server yang sedang aktif tidak diubah; jika belum ada, proxy pertama langsung dipakai.
          Format didukung: <code>IP:Port:User:Pass</code> (ekspor Webshare), <code>Nama | IP:Port | User | Pass</code>, atau <code>socks5://user:pass@ip:port</code>.
        </p>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:12px; font-weight:600;">
          <span>Awalan Nama Klaster</span>
          <input id="vpsBulkPrefix" class="vps-input" type="text" value="IP-US" placeholder="Contoh: IP-US" />
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:12px; font-weight:600;">
          <span>Daftar Proxy (1 baris = 1 profil IP)</span>
          <textarea id="vpsBulkList" class="vps-input" rows="7" style="font-family:monospace; font-size:12px; resize:vertical;" placeholder="198.23.243.101:6361:user1:pass1&#10;198.23.243.102:6361:user2:pass2"></textarea>
        </label>
        <div id="vpsBulkMsg" style="font-size:12.5px;"></div>
      </div>
      <div class="vps-modal-foot" style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
        <button type="button" class="vps-btn vps-btn-secondary" id="vpsBulkCancel">Batal</button>
        <button type="button" class="vps-btn vps-btn-primary" id="vpsBulkSubmit">Impor Sekarang</button>
      </div>
    `;
    if (!dlg.open) dlg.showModal();
    dlg.querySelector("#vpsBulkClose")?.addEventListener("click", () => dlg.close());
    dlg.querySelector("#vpsBulkCancel")?.addEventListener("click", () => dlg.close());
    dlg.querySelector("#vpsBulkSubmit")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      const rawText = (dlg.querySelector("#vpsBulkList")?.value || "").trim();
      const prefix = (dlg.querySelector("#vpsBulkPrefix")?.value || "IP-US").trim();
      const msgEl = dlg.querySelector("#vpsBulkMsg");
      if (!rawText) {
        if (msgEl) msgEl.innerHTML = `<span style="color:#dc2626;">Tempel minimal 1 baris proxy terlebih dahulu.</span>`;
        return;
      }
      btn.disabled = true;
      btn.textContent = "Mengimpor…";
      try {
        const res = await api.bulkImportVpsProfiles({ rawText, prefix });
        if (!res?.ok) {
          if (msgEl) msgEl.innerHTML = `<span style="color:#dc2626;">${esc(res?.message || "Gagal mengimpor proxy.")}</span>`;
          btn.disabled = false;
          btn.textContent = "Impor Sekarang";
          return;
        }
        dlg.close();
        showToast(res.message || "Proxy berhasil diimpor.");
        if (typeof window.__arvaRefresh === "function") await window.__arvaRefresh();
      } catch (err) {
        if (msgEl) msgEl.innerHTML = `<span style="color:#dc2626;">${esc(err?.message || "Gagal mengimpor.")}</span>`;
        btn.disabled = false;
        btn.textContent = "Impor Sekarang";
      }
    });
  }

  window.__arvaVpsOnState = onAppState;
  window.__arvaOnShowConnection = () => {
    renderDashboard();
  };

  // Expose minimal test hook for isolated state verification (not shown in UI)
  window.__arvaVpsState = () => ({
    condition: st.appState ? deriveCondition(st.appState).code : null,
    revealIps: st.revealIps,
    hasCheckResult: Boolean(st.checkResult),
    checkedAt: st.checkResult?.checkedAt ? st.checkResult.checkedAt.toISOString() : null,
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindEvents);
  } else {
    bindEvents();
  }
})();
