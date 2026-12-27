/* =====================================================================
   ARVA NEXMUS — NEXMUS ACADEMY & RUANG BELAJAR (v3)
   Production module — zero simulation data, server-enforced access,
   per-user server-persisted progress, resume position & private notes.
   ===================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    book: "M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15",
    users: "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 21v-3q1-6 7-6t7 6v3M17 4q6 3 0 7M18 13q5 1 4 8",
    mail: "M3 5h18v14H3zM3 6l9 7 9-7",
    check: "M5 3h14v18H5zM8 12l3 3 5-6",
    film: "M2 4h20v16H2zM6 4v16m12-16v16M2 9h4m-4 6h4m12-6h4m-4 6h4",
    audio: "M3 10v4M7 6v12M12 3v18M17 7v10M21 9v6",
    chart: "M3 3v18h18M7 16l4-5 3 2 6-8",
    video: "M3 5h12v14H3zM15 10l6-4v12l-6-4",
    play: "M6 3v18l15-9z",
    down: "M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5",
    edit: "M15 5l4 4M3 21l5-1L21 7l-4-4L4 16Z",
    eye: "M2 12Q12 -3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    crown: "M3 6l5 5 4-8 4 8 5-5-2 12H5zM6 21h12",
    plus: "M5 12h14M12 5v14",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
    x: "M5 5l14 14M5 19 19 5",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    back: "M15 5l-7 7 7 7",
    chev: "M9 5l7 7-7 7",
    yes: "M4 12l5 5L20 6",
    focus: "M3 9V4h6M15 4h6v5M3 15v5h6m6 0h6v-5M8 9h8v6H8z",
    note: "M14 3H4v18h16v-9M10 14l1-4 8-8 3 3-8 8Z",
    folder: "M2 6V4h8l2 2h10v14H2zM2 10h20",
    list: "M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1",
    bin: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7",
    moon: "M21 14A9 9 0 1 1 10 3a9 9 0 0 0 11 11Z",
    sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M12 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
    lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
    pause: "M6 4h4v16H6zM14 4h4v16h-4z",
    vol: "M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14",
    mute: "M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6",
    fs: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
    fsExit: "M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4",
    replay: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  };

  const TONES = ["blue", "green", "purple", "amber"];

  const ac = {
    dashboard: null,
    loadError: false,
    // Admin list & preview state
    adminMode: false,
    adminPreview: false,
    adminPreviewTier: "basic", // "basic" | "vip"
    filter: "Semua",
    query: "",
    catalogScrollY: 0,
    // Drawer state
    drawerKind: "", // "module" | "vip" | "viewVip"
    editModId: "",
    editTab: "Detail",
    editLessonIdx: -1,
    draft: null,
    initialJson: "",
    saving: false,
    // Ruang Belajar state
    roomOpen: false,
    roomModId: "",
    roomLessonId: "",
    roomTab: 0, // 0=Ringkasan, 1=Catatan, 2=Bahan belajar
    focusMode: false,
    speed: 1,
    activePlayer: null,
    ytApiPromise: null,
    ytMountSeq: 0,
    lastPosSaveAt: 0,
    noteDrafts: {}, // lessonKey -> string
    posReqSeq: 0,
  };

  function icon(k) {
    const p = ICONS[k] || ICONS.book;
    return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${p}"/></svg>`;
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function rp(v) {
    return "Rp " + Number(v || 0).toLocaleString("id-ID");
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function clock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function simpleHash(str) {
    let h = 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) | 0;
    }
    return String(h >>> 0);
  }

  function notify(msg, type = "info") {
    if (typeof window.showToast === "function") {
      window.showToast(msg, type);
    }
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  }

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function isModuleReady(mod) {
    if (!mod) return false;
    if (mod.status === "preparing") return false;
    const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
    if (mod.status === "ready") return lessons.length > 0;
    return !mod.isPreparing && lessons.length > 0;
  }

  function lessonKey(modId, lessonId) {
    return `${modId}::${lessonId}`;
  }

  function isLessonDone(completedSet, mod, lesson, idx) {
    if (!lesson) return false;
    if (completedSet.has(lessonKey(mod.id, lesson.id))) return true;
    if (idx === 0 && completedSet.has(mod.id)) return true;
    return false;
  }

  function topicTile(mod, idx) {
    const tone = TONES[idx % TONES.length];
    return `<span class="ac-tile ac-tone-${tone}">${icon(mod.icon || "book")}</span>`;
  }

  function tierTag(mod) {
    const isVip = mod.accessTier === "vip";
    return `<span class="ac-tiny ${isVip ? "ac-tone-purple" : "ac-tone-gray"}">${isVip ? icon("crown") : ""}${isVip ? "VIP" : "Basic"}</span>`;
  }

  function lessonTypeLabel(l) {
    if (!l) return "Materi";
    if (l.type === "download" || (!l.videoUrl && !l.contentText && (l.downloads || []).length)) return "Unduhan";
    if (l.type === "video" || (l.videoUrl && !l.contentText)) return "Video";
    if (l.type === "hybrid" || (l.videoUrl && l.contentText)) return "Video & Teks";
    return "Bacaan";
  }

  function lessonTypeIcon(l) {
    const lbl = lessonTypeLabel(l);
    if (lbl === "Unduhan") return "down";
    if (lbl === "Bacaan") return "book";
    return "play";
  }

  function extractYouTubeId(url) {
    const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/.exec(String(url || "").trim());
    return m ? m[1] : "";
  }

  function isDirectVideoUrl(url) {
    return /\.(mp4|webm|ogg)(\?.*)?$/i.test(String(url || "").trim());
  }

  function resolveModuleCover(mod) {
    const custom = String(mod?.thumbnailUrl || "").trim();
    if (/^https?:\/\/|^\//i.test(custom)) return custom;
    const firstVid = (mod?.lessons || []).find((l) => l.videoUrl)?.videoUrl || mod?.videoUrl || "";
    const yt = extractYouTubeId(firstVid);
    if (yt) return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
    return "";
  }

  function formatArticleHtml(raw) {
    const text = String(raw || "").trim();
    if (!text) return "";
    const lines = text.split(/\r?\n/);
    const out = [];
    let inList = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          out.push("</ul>");
          inList = false;
        }
        continue;
      }
      if (/^#{1,3}\s+/.test(line)) {
        if (inList) {
          out.push("</ul>");
          inList = false;
        }
        out.push(`<h4>${esc(line.replace(/^#{1,3}\s+/, ""))}</h4>`);
      } else if (/^[-*•]\s+/.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li>${esc(line.replace(/^[-*•]\s+/, ""))}</li>`);
      } else {
        if (inList) {
          out.push("</ul>");
          inList = false;
        }
        out.push(`<p>${esc(line)}</p>`);
      }
    }
    if (inList) out.push("</ul>");
    return out.join("");
  }

  function validHttpsUrl(v) {
    try {
      const u = new URL(String(v || "").trim());
      return (u.protocol === "https:" || u.protocol === "http:") && Boolean(u.hostname);
    } catch {
      return false;
    }
  }

  function validThumbnailUrl(v) {
    const s = String(v || "").trim();
    if (!s) return true;
    if (/^\/uploads\/[a-zA-Z0-9._\/-]+$/.test(s)) return true;
    return validHttpsUrl(s);
  }

  // ==================== PART 1: ACADEMY CATALOG & ADMIN ====================

  function getEffectiveContext() {
    const d = ac.dashboard;
    if (!d) return null;
    const isAdmin = d.user?.role === "admin";
    const isPreviewing = isAdmin && ac.adminPreview;
    const effectiveTier = isPreviewing ? ac.adminPreviewTier : d.hasAcademyVip || isAdmin ? "vip" : "basic";
    const hasAccess = isPreviewing ? true : Boolean(d.hasActiveLicense || d.hasAcademyModuleAccess || isAdmin);
    const modules = Array.isArray(d.catalog?.bonuses) ? d.catalog.bonuses : [];
    const vipCfg = d.academySettings || d.catalog?.academySettings || {
      vipTitle: "Nexmus Academy VIP",
      vipPrice: 199000,
      vipDescription: "Akses seluruh materi VIP di Nexmus Academy.",
    };
    const completedSet = new Set(d.lmsCompletedIds || []);
    const academyState = d.academyState || { lastOpened: null, positions: {}, notes: {} };
    return {
      d,
      isAdmin,
      isPreviewing,
      effectiveTier,
      hasAccess,
      modules,
      vipCfg,
      completedSet,
      academyState,
    };
  }

  function canOpenModule(mod, ctx) {
    if (!isModuleReady(mod)) return false;
    if (ctx.isPreviewing) {
      return mod.accessTier === "basic" || ctx.effectiveTier === "vip";
    }
    if (!ctx.hasAccess) return false;
    if (ctx.isAdmin) return true;
    return !mod.locked && (mod.accessTier === "basic" || ctx.effectiveTier === "vip");
  }

  function renderAcademy() {
    const mount = $("academyAppMount");
    if (!mount) return;

    if (ac.loadError) {
      mount.innerHTML = `
        <div class="ac-box ac-empty">
          <h3>Gagal memuat Nexmus Academy</h3>
          <p>Koneksi ke server terputus atau data tidak dapat dimuat.</p>
          <button type="button" class="ac-btn ac-btn-primary ac-gap" data-ac-retry>Coba lagi</button>
        </div>`;
      return;
    }

    const ctx = getEffectiveContext();
    if (!ctx) return;

    if (ctx.isAdmin && ac.adminMode && !ac.adminPreview) {
      renderAdminView(mount, ctx);
    } else {
      renderMemberView(mount, ctx);
    }
  }

  function renderMemberView(mount, ctx) {
    const { modules, vipCfg, effectiveTier, hasAccess, isAdmin, isPreviewing, academyState } = ctx;
    const live = modules.filter(isModuleReady);
    const pending = modules.filter((m) => !isModuleReady(m));
    const openable = modules.filter((m) => canOpenModule(m, ctx));
    const hasVipMods = modules.some((m) => m.accessTier === "vip");

    // Admin header controls (only visible to admin, never to regular members)
    let adminTopBar = "";
    if (isAdmin) {
      adminTopBar = isPreviewing
        ? `<div class="ac-pair ac-wrap ac-admin-head">
            <div class="ac-row ac-tight">
              <span class="ac-tiny ac-tone-blue">${icon("eye")} Pratinjau member</span>
              <div class="ac-seg" role="group" aria-label="Pilih level pratinjau">
                <button type="button" class="${effectiveTier === "basic" ? "is-selected" : ""}" data-ac-preview-tier="basic">Basic</button>
                <button type="button" class="${effectiveTier === "vip" ? "is-selected" : ""}" data-ac-preview-tier="vip">VIP</button>
              </div>
            </div>
            <button type="button" class="ac-btn ac-btn-border" data-ac-exit-preview>Kembali ke kelola</button>
          </div>`
        : `<div class="ac-pair ac-wrap" style="margin-bottom:14px;">
            <div></div>
            <button type="button" class="ac-btn ac-btn-border" data-ac-enter-admin>${icon("edit")} Kelola modul</button>
          </div>`;
    }

    const accessBadge = !hasAccess
      ? `<span class="ac-smbadge">Perlu lisensi</span>`
      : effectiveTier === "vip"
        ? `<span class="ac-smbadge is-vip">VIP aktif</span>`
        : `<span class="ac-smbadge">Basic</span>`;

    const vipLink =
      effectiveTier === "basic" && hasVipMods
        ? `<button type="button" class="ac-btn ac-btn-link ac-mhead-vip" data-ac-view-vip>${icon("crown")} Lihat paket VIP · ${rp(vipCfg.vipPrice)}</button>`
        : "";

    let subText = "";
    if (!modules.length) {
      subText = "Belum ada modul.";
    } else if (live.length === 0) {
      subText = "Semua materi masih disiapkan. Anda bisa melihat daftar topiknya di bawah.";
    } else if (!hasAccess) {
      subText = "Aktifkan lisensi untuk mulai membuka materi belajar.";
    } else if (openable.length === 0) {
      subText = "Materi untuk akses Basic masih disiapkan.";
    } else {
      subText = `${openable.length} modul bisa Anda buka sekarang.`;
    }

    let html = `<div class="ac-members">${adminTopBar}`;
    html += `
      <div class="ac-pair ac-wrap ac-mhead">
        <div>
          <h2>Materi belajar${accessBadge}</h2>
          <p>${esc(subText)}</p>
        </div>
        ${vipLink}
      </div>`;

    if (!modules.length) {
      html += `<div class="ac-box ac-empty"><h3>Belum ada modul</h3><p>Daftar modul akan tampil di sini setelah ditambahkan.</p></div></div>`;
      mount.innerHTML = html;
      return;
    }

    // Focus card ONLY when at least one module is openable by this user
    let focusMod = null;
    let isResume = false;
    let resumeLessonTitle = "";
    if (openable.length > 0) {
      const lastOp = !isPreviewing ? academyState.lastOpened : null;
      if (lastOp) {
        const found = openable.find((m) => m.id === lastOp.moduleId);
        if (found) {
          const foundL = (found.lessons || []).find((l) => l.id === lastOp.lessonId);
          if (foundL) {
            focusMod = found;
            isResume = true;
            resumeLessonTitle = foundL.title;
          }
        }
      }
      if (!focusMod) focusMod = openable[0];
      const modIdx = modules.indexOf(focusMod);
      html += `
        <div class="ac-feature">
          <div>
            <small>${isResume ? "Terakhir dibuka" : "Mulai di sini"} · Modul ${pad(focusMod.number || modIdx + 1)}</small>
            <h3>${esc(focusMod.title)}</h3>
            <p>${esc(isResume ? resumeLessonTitle : focusMod.desc || `${(focusMod.lessons || []).length} materi tersedia`)}</p>
          </div>
          <button type="button" class="ac-btn ac-feature-cta" data-ac-open-mod="${esc(focusMod.id)}" ${isResume && lastOp ? `data-ac-open-lsn="${esc(lastOp.lessonId)}"` : ""}>
            <span>${isResume ? "Lanjutkan" : "Mulai belajar"}</span>${icon("arrow")}
          </button>
        </div>`;
    }

    // Ready modules grid (excluding focus card module to avoid duplication)
    const otherLive = live.filter((m) => m !== focusMod);
    if (otherLive.length > 0) {
      html += `<div class="ac-mtitle"><h3>${focusMod ? "Materi lainnya" : "Materi tersedia"}</h3></div>`;
      html += `<div class="ac-catalog">`;
      for (const mod of otherLive) {
        const idx = modules.indexOf(mod);
        const canOpen = canOpenModule(mod, ctx);
        const cover = resolveModuleCover(mod);
        const lCount = (mod.lessons || []).length;
        const hasHistory =
          !isPreviewing &&
          academyState.lastOpened?.moduleId === mod.id;
        html += `
          <article class="ac-box ac-card ${canOpen ? "is-clickable" : ""}" ${canOpen ? `data-ac-open-mod="${esc(mod.id)}"` : ""}>
            <div class="ac-row" style="align-items:flex-start;">
              ${cover ? `<img class="ac-card-thumb" src="${esc(cover)}" alt="" loading="lazy" />` : topicTile(mod, idx)}
              <div style="min-width:0; flex:1;">
                <h3>${esc(mod.title)}</h3>
                <p>${esc(mod.desc || mod.category)}</p>
              </div>
            </div>
            <div class="ac-pair ac-wrap ac-card-foot">
              <div class="ac-row ac-tight">
                ${tierTag(mod)}
                <span style="font-size:12.5px; color:var(--ac-sub);">${lCount} materi</span>
              </div>
              ${
                canOpen
                  ? `<button type="button" class="ac-btn ac-btn-link" data-ac-open-mod="${esc(mod.id)}">${hasHistory ? "Lanjutkan" : "Buka modul"} ${icon("arrow")}</button>`
                  : !hasAccess
                    ? `<a href="/checkout" class="ac-btn ac-btn-link">Lihat lisensi</a>`
                    : `<button type="button" class="ac-btn ac-btn-link" data-ac-view-vip>${icon("crown")} Lihat paket VIP</button>`
              }
            </div>
          </article>`;
      }
      html += `</div>`;
    }

    // Sync sidebar Academy badge with actual ready module count
    const acNavBadge = document.getElementById("navAcademyCount");
    if (acNavBadge) {
      if (live.length > 0) {
        acNavBadge.textContent = `${live.length} siap`;
        acNavBadge.classList.remove("hidden");
      } else {
        acNavBadge.classList.add("hidden");
      }
    }

    // Compact collapsible roadmap list for preparing modules (so Academy spotlights ready modules cleanly)
    if (pending.length > 0) {
      html += `
        <details class="ac-upcoming-details" ${live.length === 0 ? "open" : ""} style="margin-top:18px;">
          <summary style="cursor:pointer; list-style:none; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 16px; border:1px solid var(--ac-border, var(--border)); border-radius:12px; background:var(--ac-surface, var(--surface)); font-weight:600; font-size:13.5px;">
            <span>${live.length > 0 ? "Roadmap Materi Berikutnya (Segera Hadir)" : "Daftar Topik Materi"} · <small style="font-weight:500; color:var(--ac-sub);">${pending.length} modul · gratis untuk member aktif saat rilis</small></span>
            <span style="font-size:12px; color:var(--ac-sub);">Lihat daftar &darr;</span>
          </summary>
          <div class="ac-box ac-board" style="margin-top:10px;">`;
      for (const mod of pending) {
        const idx = modules.indexOf(mod);
        html += `
          <div class="ac-track">
            <span class="ac-numid">${pad(mod.number || idx + 1)}</span>
            ${topicTile(mod, idx)}
            <div class="ac-track-text">
              <strong>${esc(mod.title)}</strong>
              <small>${esc(mod.desc || mod.category || "Materi belajar")} · <em>Rilis bertahap</em></small>
            </div>
            <div class="ac-push">${tierTag(mod)}</div>
          </div>`;
      }
      html += `</div></details>`;
    }

    html += `</div>`;
    mount.innerHTML = html;
  }

  function renderAdminView(mount, ctx) {
    const { modules, vipCfg } = ctx;
    const readyCount = modules.filter(isModuleReady).length;
    const pendingCount = modules.length - readyCount;
    const q = ac.query.trim().toLowerCase();

    const filtered = modules.filter((m) => {
      const ok = isModuleReady(m);
      if (ac.filter === "Tersedia" && !ok) return false;
      if (ac.filter === "Disiapkan" && ok) return false;
      if (q && !`${m.title} ${m.category || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const filterBtns = [
      { key: "Semua", count: modules.length },
      { key: "Tersedia", count: readyCount },
      { key: "Disiapkan", count: pendingCount },
    ]
      .map(
        (f) =>
          `<button type="button" class="${ac.filter === f.key ? "is-selected" : ""}" data-ac-filter="${f.key}">${f.key}<span>${f.count}</span></button>`
      )
      .join("");

    const rowsHtml = filtered.length
      ? filtered
          .map((m) => {
            const idx = modules.indexOf(m);
            const ok = isModuleReady(m);
            const lCount = (m.lessons || []).length;
            return `
              <div class="ac-tr">
                <div class="ac-tr-main">
                  ${topicTile(m, idx)}
                  <div style="min-width:0;">
                    <b>${esc(m.title)}</b>
                    <small>${pad(m.number || idx + 1)} · ${esc(m.category || "Umum")}${m.duration ? ` · ${esc(m.duration)}` : ""}</small>
                  </div>
                </div>
                <div class="ac-tier-cell">${tierTag(m)}</div>
                <button type="button" class="ac-btn ac-btn-link" data-ac-edit-mod="${esc(m.id)}" data-ac-edit-tab="Materi">
                  ${lCount > 0 ? `${lCount} materi` : "+ Isi materi"}
                </button>
                <div class="ac-stage-cell">
                  <span class="ac-stat ${ok ? "ac-tone-green" : "ac-tone-gray"}">${ok ? "Tersedia" : "Disiapkan"}</span>
                </div>
                <button type="button" class="ac-btn ac-btn-border" data-ac-edit-mod="${esc(m.id)}" data-ac-edit-tab="Detail">
                  ${icon("edit")}<span>Edit</span>
                </button>
              </div>`;
          })
          .join("")
      : `<div class="ac-empty">
          ${modules.length ? `Modul tidak ditemukan.<br><button type="button" class="ac-btn ac-btn-link" data-ac-reset-filter>Atur ulang</button>` : "Belum ada modul."}
        </div>`;

    mount.innerHTML = `
      <div class="ac-pair ac-wrap ac-admin-head">
        <div>
          <h2>Kelola modul</h2>
        </div>
        <div class="ac-row ac-wrap ac-tight">
          <button type="button" class="ac-btn ac-btn-border" data-ac-start-preview>${icon("eye")}<span>Pratinjau</span></button>
          <button type="button" class="ac-btn ac-btn-border ac-vip-btn" data-ac-edit-vip>${icon("crown")}Paket VIP <span>${rp(vipCfg.vipPrice)}</span></button>
          <button type="button" class="ac-btn ac-btn-primary" data-ac-add-mod>${icon("plus")}<span>Tambah modul</span></button>
          <button type="button" class="ac-btn ac-btn-link" data-ac-exit-admin>Selesai</button>
        </div>
      </div>

      <div class="ac-box ac-board">
        <div class="ac-pair ac-wrap ac-toolbar">
          <div class="ac-filters">${filterBtns}</div>
          <label class="ac-find">
            ${icon("search")}
            <input type="search" id="acAdminSearch" aria-label="Cari modul" placeholder="Cari judul atau kategori" value="${esc(ac.query)}" />
          </label>
        </div>
        <div class="ac-tr ac-th">
          <span>Modul</span>
          <span>Akses</span>
          <span>Materi</span>
          <span>Status</span>
          <span></span>
        </div>
        <div id="acAdminRows">${rowsHtml}</div>
      </div>`;
  }

  // ==================== RIGHT DRAWER (VIP DETAILS / ADMIN VIP / ADMIN MODULE) ====================

  function getDrawer() {
    return $("acDrawerDialog");
  }

  function hasUnsavedDrawerChanges() {
    if (ac.drawerKind !== "module" && ac.drawerKind !== "vip") return false;
    return JSON.stringify(ac.draft) !== ac.initialJson;
  }

  function closeDrawer(force = false) {
    const dlg = getDrawer();
    if (!dlg) return;
    if (!force && hasUnsavedDrawerChanges()) {
      if (!confirm("Tutup tanpa menyimpan perubahan?")) return;
    }
    ac.drawerKind = "";
    ac.draft = null;
    ac.editLessonIdx = -1;
    if (dlg.open) dlg.close();
  }

  function openDrawerShell(title, sub, bodyHtml, footerHtml = "", tabsHtml = "") {
    const dlg = getDrawer();
    if (!dlg) return;
    dlg.innerHTML = `
      <div class="ac-pair ac-dtop">
        <div style="min-width:0;">
          <small>${esc(sub)}</small>
          <h2 id="acDrawerHeading">${esc(title)}</h2>
        </div>
        <button type="button" class="ac-btn ac-btn-square" aria-label="Tutup panel" data-ac-close-drawer>${icon("x")}</button>
      </div>
      ${tabsHtml}
      <div class="ac-dinside" id="acDrawerInside">${bodyHtml}</div>
      <div class="ac-derror" id="acDrawerErr" role="alert"></div>
      ${footerHtml ? `<div class="ac-dfoot">${footerHtml}</div>` : ""}`;
    if (!dlg.open) dlg.showModal();
  }

  function showDrawerErr(msg, focusId = "") {
    const el = $("acDrawerErr");
    if (el) el.textContent = msg;
    if (focusId) $(focusId)?.focus();
    return false;
  }

  function openViewVipDrawer() {
    const ctx = getEffectiveContext();
    if (!ctx) return;
    ac.drawerKind = "viewVip";
    const { modules, vipCfg, d, isPreviewing } = ctx;
    const vipList = modules.filter((m) => m.accessTier === "vip");
    const liveVip = vipList.filter(isModuleReady);
    const openVipOrder = (d.orders || []).find(
      (o) =>
        o.orderType === "academy_vip_upgrade" &&
        ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
    );

    const body = `
      <div class="ac-cost ac-pair ac-wrap">
        <strong>${rp(vipCfg.vipPrice)}</strong>
        <span style="font-size:12.5px; color:var(--ac-sub);">Sekali bayar · Seumur hidup</span>
      </div>
      <p class="ac-gap" style="font-size:13.5px; color:var(--ac-sub); line-height:1.6;">${esc(vipCfg.vipDescription || "Akses penuh seluruh materi VIP di Nexmus Academy.")}</p>
      <h3 class="ac-gap" style="font-size:15px;">${liveVip.length} dari ${vipList.length} modul VIP tersedia</h3>
      <div style="margin-top:8px;">
        ${vipList
          .map(
            (m) => `
              <div class="ac-pair ac-preview-line">
                <b style="font-size:13.5px;">${esc(m.title)}</b>
                <span style="font-size:12px; color:${isModuleReady(m) ? "var(--ac-green)" : "var(--ac-sub)"}; white-space:nowrap;">${isModuleReady(m) ? "Tersedia" : "Disiapkan"}</span>
              </div>`
          )
          .join("")}
      </div>
      <p class="ac-gap" style="font-size:12.5px; color:var(--ac-sub);">
        ${
          liveVip.length === 0
            ? "Semua materi VIP saat ini masih dalam tahap persiapan. Jika Anda upgrade sekarang, akses akan otomatis terbuka begitu materi diterbitkan."
            : liveVip.length < vipList.length
              ? `${liveVip.length} modul VIP bisa langsung dipelajari setelah pembayaran lunas; sisanya otomatis terbuka saat selesai disiapkan.`
              : "Seluruh modul VIP siap dipelajari penuh setelah pembayaran lunas."
        }
      </p>`;

    const footer = isPreviewing
      ? `<button type="button" class="ac-btn ac-btn-border" data-ac-close-drawer>Tutup pratinjau</button>`
      : `<button type="button" class="ac-btn ac-btn-border" data-ac-close-drawer>Tutup</button>
         <button type="button" class="ac-btn ac-btn-primary" id="btnAcBuyVip">
           ${openVipOrder ? "Lanjutkan pembayaran VIP" : `Upgrade VIP · ${rp(vipCfg.vipPrice)}`}
         </button>`;

    openDrawerShell(vipCfg.vipTitle || "Paket VIP", "Rincian paket", body, footer);
  }

  function openAdminVipDrawer() {
    const ctx = getEffectiveContext();
    if (!ctx) return;
    ac.drawerKind = "vip";
    ac.draft = {
      vipTitle: ctx.vipCfg.vipTitle || "Nexmus Academy VIP",
      vipPrice: String(ctx.vipCfg.vipPrice || 199000),
      vipDescription: ctx.vipCfg.vipDescription || "",
    };
    ac.initialJson = JSON.stringify(ac.draft);

    const body = `
      <div class="ac-field">
        <label for="acVipName">Nama paket</label>
        <input id="acVipName" type="text" value="${esc(ac.draft.vipTitle)}" placeholder="Nexmus Academy VIP" />
      </div>
      <div class="ac-field">
        <label for="acVipPrice">Harga (Rp)</label>
        <input id="acVipPrice" type="text" inputmode="numeric" value="${esc(ac.draft.vipPrice)}" placeholder="199000" />
      </div>
      <div class="ac-field">
        <label for="acVipDesc">Deskripsi</label>
        <textarea id="acVipDesc" rows="3" placeholder="Manfaat utama paket VIP">${esc(ac.draft.vipDescription)}</textarea>
      </div>
      <div class="ac-cost ac-pair">
        <span style="font-size:13px; color:var(--ac-sub);">Harga untuk member</span>
        <strong id="acVipPricePreview">${rp(ac.draft.vipPrice)}</strong>
      </div>`;

    const footer = `
      <button type="button" class="ac-btn ac-btn-border" data-ac-close-drawer>Batal</button>
      <button type="button" class="ac-btn ac-btn-primary" id="btnAcSaveVip">Simpan paket</button>`;

    openDrawerShell("Paket VIP", "Pengaturan", body, footer);
  }

  function openAdminModuleDrawer(modId = "__new__", tab = "Detail") {
    const ctx = getEffectiveContext();
    if (!ctx) return;
    const isNew = !modId || modId === "__new__";
    const found = isNew ? null : ctx.modules.find((m) => m.id === modId);
    if (!isNew && !found) return;

    ac.drawerKind = "module";
    ac.thumbStatus = null;
    ac.uploadingThumb = false;
    ac.editModId = isNew ? "__new__" : found.id;
    ac.editTab = tab === "Materi" ? "Materi" : "Detail";
    ac.editLessonIdx = -1;
    ac.draft = isNew
      ? {
          title: "",
          category: "Dasar",
          duration: "",
          accessTier: "basic",
          status: "auto",
          desc: "",
          thumbnailUrl: "",
          lessons: [],
        }
      : clone({
          title: found.title || "",
          category: found.category || "",
          duration: found.duration || "",
          accessTier: found.accessTier === "vip" ? "vip" : "basic",
          status: found.status || "auto",
          desc: found.desc || "",
          thumbnailUrl: found.thumbnailUrl || "",
          lessons: (found.lessons || []).map((l) => ({
            id: l.id,
            title: l.title || "",
            type: l.type || (l.videoUrl ? "video" : l.downloads?.length && !l.contentText ? "download" : "text"),
            duration: l.duration || "",
            videoUrl: l.videoUrl || "",
            contentText: l.contentText || "",
            downloads: Array.isArray(l.downloads) ? l.downloads : [],
          })),
        });
    ac.initialJson = JSON.stringify(ac.draft);
    renderModuleDrawer();
  }

  function renderModuleDrawer() {
    const ctx = getEffectiveContext();
    const isNew = ac.editModId === "__new__";
    const orig = isNew ? null : ctx?.modules.find((m) => m.id === ac.editModId);
    const modTitle = isNew ? "Tambah modul" : `Edit modul ${pad(orig?.number || 1)}`;
    const modSub = isNew ? "Nexmus Academy" : orig?.title || "Modul";
    const d = ac.draft;

    const tabsHtml = `
      <div class="ac-dtabs" role="tablist">
        <button type="button" role="tab" class="${ac.editTab === "Detail" ? "is-selected" : ""}" data-ac-dtab="Detail">Detail</button>
        <button type="button" role="tab" class="${ac.editTab === "Materi" ? "is-selected" : ""}" data-ac-dtab="Materi">Materi (${d.lessons.length})</button>
      </div>`;

    let body = "";
    if (ac.editTab === "Detail") {
      const statusHelp =
        d.status === "preparing"
          ? "Member hanya melihat informasi modul di daftar sedang disiapkan."
          : d.status === "ready"
            ? "Modul ditampilkan siap selama berisi minimal satu materi."
            : "Otomatis tersedia setelah materi pertama disimpan.";
      body = `
        <div class="ac-field">
          <label for="acModTitle">Judul modul</label>
          <input id="acModTitle" type="text" value="${esc(d.title)}" placeholder="Contoh: Panduan praktis Arva Nexmus" />
        </div>
        <div class="ac-two">
          <div class="ac-field">
            <label for="acModCat">Kategori</label>
            <input id="acModCat" type="text" value="${esc(d.category)}" placeholder="Dasar" />
          </div>
          <div class="ac-field">
            <label for="acModDur">Durasi</label>
            <input id="acModDur" type="text" value="${esc(d.duration)}" placeholder="15 menit" />
          </div>
        </div>
        <div class="ac-field">
          <div class="ac-legend">Akses</div>
          <div class="ac-seg" style="width:100%;">
            <button type="button" class="${d.accessTier === "basic" ? "is-selected" : ""}" data-ac-set-tier="basic">Basic</button>
            <button type="button" class="${d.accessTier === "vip" ? "is-selected" : ""}" data-ac-set-tier="vip">VIP</button>
          </div>
          <div class="ac-help">${d.accessTier === "vip" ? "Khusus member VIP Premium." : "Termasuk dalam lisensi aktif."}</div>
        </div>
        <div class="ac-field">
          <div class="ac-legend">Status</div>
          <div class="ac-seg" style="width:100%;">
            <button type="button" class="${d.status === "auto" ? "is-selected" : ""}" data-ac-set-status="auto">Otomatis</button>
            <button type="button" class="${d.status === "preparing" ? "is-selected" : ""}" data-ac-set-status="preparing">Disiapkan</button>
            <button type="button" class="${d.status === "ready" ? "is-selected" : ""}" data-ac-set-status="ready">Siap</button>
          </div>
          <div class="ac-help">${statusHelp}</div>
        </div>
        <div class="ac-field">
          <label for="acModDesc">Deskripsi singkat</label>
          <textarea id="acModDesc" rows="2" placeholder="Manfaat singkat modul ini">${esc(d.desc)}</textarea>
        </div>
        <details ${d.thumbnailUrl || ac.uploadingThumb || ac.thumbStatus ? "open" : ""}>
          <summary>Sampul khusus <span style="font-weight:400; color:var(--ac-sub);">· Opsional</span></summary>
          <div class="ac-field" style="margin-top:8px;">
            ${
              d.thumbnailUrl
                ? `<div style="position:relative; margin-bottom:10px; border-radius:10px; overflow:hidden; border:1px solid var(--ac-border); background:var(--ac-soft);">
                     <img src="${esc(d.thumbnailUrl)}" alt="Preview sampul" style="display:block; width:100%; max-height:170px; object-fit:cover;" />
                     <button type="button" id="btnAcModThumbClear" class="ac-btn ac-btn-ghost" style="position:absolute; top:8px; right:8px; background:rgba(15,23,42,0.72); color:#fff; border:none; padding:4px 10px; font-size:12px;">Hapus gambar</button>
                   </div>`
                : ""
            }
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
              <button type="button" id="btnAcModThumbUpload" class="ac-btn ac-btn-secondary" ${ac.uploadingThumb ? "disabled" : ""}>
                ${ac.uploadingThumb ? "Mengunggah gambar…" : "📤 Upload gambar dari PC"}
              </button>
              <input id="acModThumbFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none !important;" />
              <span style="font-size:11.5px; color:var(--ac-sub);">PNG / JPG / WebP · otomatis dioptimalkan</span>
            </div>
            ${
              ac.thumbStatus
                ? `<div style="margin-bottom:8px; padding:8px 10px; border-radius:8px; font-size:12px; line-height:1.45; ${
                    ac.thumbStatus.ok
                      ? "background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); color:#059669;"
                      : "background:rgba(220,38,38,0.1); border:1px solid rgba(220,38,38,0.35); color:#dc2626;"
                  }">${esc(ac.thumbStatus.text)}</div>`
                : ""
            }
            <label for="acModThumb">Tautan gambar (URL atau hasil upload)</label>
            <input id="acModThumb" type="text" value="${esc(d.thumbnailUrl)}" placeholder="https://... atau klik Upload gambar di atas" />
          </div>
        </details>
        ${
          !isNew
            ? `<details>
                <summary>Opsi lainnya</summary>
                <div style="padding-top:8px;">
                  <button type="button" class="ac-btn ac-btn-danger" id="btnAcDeleteMod">${icon("bin")} Hapus modul…</button>
                </div>
              </details>`
            : ""
        }`;
    } else {
      // Materi tab — 1 open accordion item at a time
      const listHtml = d.lessons.length
        ? d.lessons
            .map((l, i) => {
              if (i === ac.editLessonIdx) {
                const isVid = l.type === "video" || l.type === "hybrid";
                const isTxt = l.type === "text" || l.type === "hybrid";
                const isDl = l.type === "download";
                const dls = Array.isArray(l.downloads) ? l.downloads : [];
                return `
                  <div class="ac-item-edit-box" data-lsn-edit="${i}">
                    <div class="ac-field">
                      <label for="acLsnTitle">Judul materi</label>
                      <input id="acLsnTitle" type="text" value="${esc(l.title)}" placeholder="Nama materi" />
                    </div>
                    <div class="ac-two">
                      <div class="ac-field">
                        <div class="ac-legend">Jenis</div>
                        <div class="ac-seg" style="width:100%;">
                          <button type="button" class="${l.type === "video" ? "is-selected" : ""}" data-ac-lsn-type="video">Video</button>
                          <button type="button" class="${l.type === "text" ? "is-selected" : ""}" data-ac-lsn-type="text">Teks</button>
                          <button type="button" class="${l.type === "download" ? "is-selected" : ""}" data-ac-lsn-type="download">Unduhan</button>
                        </div>
                      </div>
                      <div class="ac-field">
                        <label for="acLsnDur">Durasi</label>
                        <input id="acLsnDur" type="text" value="${esc(l.duration)}" placeholder="05:30" />
                      </div>
                    </div>
                    ${
                      isVid
                        ? `<div class="ac-field">
                            <label for="acLsnVideo">Tautan video</label>
                            <input id="acLsnVideo" type="url" value="${esc(l.videoUrl)}" placeholder="https://www.youtube.com/watch?v=... atau .mp4" />
                          </div>`
                        : ""
                    }
                    ${
                      isTxt || isVid
                        ? `<div class="ac-field">
                            <label for="acLsnText">${isTxt ? "Isi teks halaman" : "Ringkasan / catatan materi (opsional)"}</label>
                            <textarea id="acLsnText" rows="${isTxt ? 5 : 2}" placeholder="Tulis panduan di sini…">${esc(l.contentText)}</textarea>
                          </div>`
                        : ""
                    }
                    <div class="ac-field" style="margin-bottom:10px;">
                      <div class="ac-pair" style="margin-bottom:6px;">
                        <span class="ac-legend" style="margin:0;">${isDl ? "Tautan unduhan" : "Menu download pelengkap (opsional)"}</span>
                        <button type="button" class="ac-btn ac-btn-link" style="min-height:30px; font-size:12px;" data-ac-add-dl>+ Tambah link</button>
                      </div>
                      <div id="acLsnDlRows">
                        ${dls
                          .map(
                            (dl, di) => `
                              <div class="ac-dl-mini-row" data-dl-idx="${di}">
                                <input type="text" class="ac-dl-lbl" value="${esc(dl.label)}" placeholder="Nama file" />
                                <input type="url" class="ac-dl-url" value="${esc(dl.url)}" placeholder="https://drive.google.com/..." />
                                <input type="text" class="ac-dl-type" value="${esc(dl.fileType || "PDF")}" placeholder="PDF" />
                                <button type="button" class="ac-btn ac-btn-danger ac-btn-square" style="min-height:34px; width:34px;" data-ac-del-dl="${di}" aria-label="Hapus link">${icon("x")}</button>
                              </div>`
                          )
                          .join("")}
                      </div>
                    </div>
                    <div class="ac-pair ac-wrap">
                      <button type="button" class="ac-btn ac-btn-danger" data-ac-del-lsn="${i}">Hapus materi</button>
                      <button type="button" class="ac-btn ac-btn-border" data-ac-collapse-lsn>Tutup isian</button>
                    </div>
                  </div>`;
              }
              const tLbl = lessonTypeLabel(l);
              const tIco = lessonTypeIcon(l);
              return `
                <div class="ac-pair ac-item-row">
                  <div class="ac-row" style="min-width:0;">
                    <span class="ac-tile ac-tone-${TONES[i % 4]}" style="width:36px; height:36px;">${icon(tIco)}</span>
                    <div style="min-width:0;">
                      <b style="font-size:13.5px; display:block;">${esc(l.title || "Materi tanpa judul")}</b>
                      <small>${tLbl}${l.duration ? ` · ${esc(l.duration)}` : ""}${(l.downloads || []).length ? ` · ${l.downloads.length} unduhan` : ""}</small>
                    </div>
                  </div>
                  <div class="ac-row ac-tight">
                    <button type="button" class="ac-btn ac-btn-square" style="width:32px; min-height:32px;" data-ac-move-lsn="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""} aria-label="Geser naik">&uarr;</button>
                    <button type="button" class="ac-btn ac-btn-square" style="width:32px; min-height:32px;" data-ac-move-lsn="${i}" data-dir="1" ${i === d.lessons.length - 1 ? "disabled" : ""} aria-label="Geser turun">&darr;</button>
                    <button type="button" class="ac-btn ac-btn-link" style="min-height:34px;" data-ac-edit-lsn="${i}">Edit</button>
                  </div>
                </div>`;
            })
            .join("")
        : `<div class="ac-empty">${icon("book")}<h3>Belum ada materi</h3><p>Tambahkan video, teks panduan, atau tautan unduhan.</p></div>`;

      body = `
        ${listHtml}
        ${
          ac.editLessonIdx < 0
            ? `<div class="ac-row ac-wrap ac-gap">
                <button type="button" class="ac-btn ac-btn-border" data-ac-add-lsn="video">+ Video</button>
                <button type="button" class="ac-btn ac-btn-border" data-ac-add-lsn="text">+ Teks</button>
                <button type="button" class="ac-btn ac-btn-border" data-ac-add-lsn="download">+ Unduhan</button>
              </div>`
            : ""
        }`;
    }

    const footer = `
      <button type="button" class="ac-btn ac-btn-border" data-ac-close-drawer>Batal</button>
      <button type="button" class="ac-btn ac-btn-primary" id="btnAcSaveMod" ${ac.saving ? "disabled" : ""}>${ac.saving ? "Menyimpan…" : "Simpan modul"}</button>`;

    openDrawerShell(modTitle, modSub, body, footer, tabsHtml);
  }

  function syncActiveLessonFromDom() {
    if (ac.drawerKind !== "module" || ac.editTab !== "Materi" || ac.editLessonIdx < 0) return;
    const l = ac.draft?.lessons?.[ac.editLessonIdx];
    if (!l) return;
    if ($("acLsnTitle")) l.title = $("acLsnTitle").value;
    if ($("acLsnDur")) l.duration = $("acLsnDur").value;
    if ($("acLsnVideo")) l.videoUrl = $("acLsnVideo").value;
    if ($("acLsnText")) l.contentText = $("acLsnText").value;
    const dlRows = document.querySelectorAll("#acLsnDlRows .ac-dl-mini-row");
    if (dlRows.length || $("acLsnDlRows")) {
      l.downloads = Array.from(dlRows).map((row) => ({
        label: row.querySelector(".ac-dl-lbl")?.value || "",
        url: row.querySelector(".ac-dl-url")?.value || "",
        fileType: row.querySelector(".ac-dl-type")?.value || "LINK",
      }));
    }
  }

  function validateLessonItem(i) {
    const l = ac.draft.lessons[i];
    if (!String(l.title || "").trim()) {
      ac.editTab = "Materi";
      ac.editLessonIdx = i;
      renderModuleDrawer();
      return showDrawerErr("Isi judul materi.", "acLsnTitle");
    }
    if (l.type === "video") {
      if (!validHttpsUrl(l.videoUrl)) {
        ac.editTab = "Materi";
        ac.editLessonIdx = i;
        renderModuleDrawer();
        return showDrawerErr("Gunakan tautan video https:// yang lengkap.", "acLsnVideo");
      }
    } else if (l.type === "text") {
      if (!String(l.contentText || "").trim()) {
        ac.editTab = "Materi";
        ac.editLessonIdx = i;
        renderModuleDrawer();
        return showDrawerErr("Isi teks panduan materi.", "acLsnText");
      }
    } else if (l.type === "download") {
      const validDls = (l.downloads || []).filter((d) => validHttpsUrl(d.url));
      if (!validDls.length) {
        ac.editTab = "Materi";
        ac.editLessonIdx = i;
        renderModuleDrawer();
        return showDrawerErr("Tambahkan minimal satu tautan unduhan https:// yang valid.");
      }
    }
    return true;
  }

  async function saveModuleDrawer() {
    if (ac.saving) return;
    syncActiveLessonFromDom();
    const d = ac.draft;
    if (!String(d.title || "").trim()) {
      ac.editTab = "Detail";
      renderModuleDrawer();
      return showDrawerErr("Isi judul modul.", "acModTitle");
    }
    if (d.thumbnailUrl.trim() && !validThumbnailUrl(d.thumbnailUrl)) {
      ac.editTab = "Detail";
      renderModuleDrawer();
      return showDrawerErr("Periksa tautan sampul khusus (harus https:// atau hasil upload gambar).", "acModThumb");
    }
    for (let i = 0; i < d.lessons.length; i++) {
      if (!validateLessonItem(i)) return;
    }

    const ctx = getEffectiveContext();
    const isNew = ac.editModId === "__new__";
    const orig = isNew ? null : ctx?.modules.find((m) => m.id === ac.editModId);
    const willBeReady = d.status !== "preparing" && d.lessons.length > 0;
    const audienceExpanded =
      willBeReady &&
      (isNew || !isModuleReady(orig) || orig.accessTier !== d.accessTier);
    if (audienceExpanded) {
      const who = d.accessTier === "vip" ? "member VIP Premium" : "member Basic dan VIP";
      if (!confirm(`Setelah disimpan, modul ini dapat dibuka oleh ${who}. Lanjutkan?`)) return;
    }

    ac.saving = true;
    renderModuleDrawer();
    try {
      const cleanedLessons = d.lessons.map((l) => ({
        ...l,
        title: l.title.trim(),
        duration: l.duration.trim(),
        videoUrl: l.videoUrl.trim(),
        contentText: l.contentText.trim(),
        downloads: (l.downloads || [])
          .map((dl) => ({
            label: dl.label.trim() || "Unduh Materi",
            url: dl.url.trim(),
            fileType: dl.fileType.trim() || "LINK",
          }))
          .filter((dl) => dl.url),
      }));
      const url = isNew ? "/api/admin/bonuses" : `/api/admin/bonuses/${encodeURIComponent(ac.editModId)}`;
      const res = await apiJson(url, {
        method: "POST",
        body: JSON.stringify({
          title: d.title.trim(),
          category: d.category.trim() || "Materi",
          duration: d.duration.trim(),
          accessTier: d.accessTier,
          status: d.status,
          desc: d.desc.trim(),
          thumbnailUrl: d.thumbnailUrl.trim(),
          lessons: cleanedLessons,
        }),
      });
      notify(res.message || "Modul berhasil disimpan.", "success");
      ac.initialJson = JSON.stringify(ac.draft);
      closeDrawer(true);
      if (typeof window.__arvaRefreshMemberDashboard === "function") {
        await window.__arvaRefreshMemberDashboard();
      }
    } catch (err) {
      showDrawerErr(err.message || "Gagal menyimpan modul.");
    } finally {
      ac.saving = false;
      if (getDrawer()?.open && ac.drawerKind === "module") renderModuleDrawer();
    }
  }

  async function saveVipDrawer() {
    if (ac.saving) return;
    const name = String(ac.draft.vipTitle || "").trim();
    const rawPrice = String(ac.draft.vipPrice || "").replaceAll(".", "").trim();
    if (!name) return showDrawerErr("Isi nama paket.", "acVipName");
    if (!/^[0-9]+$/.test(rawPrice) || Number(rawPrice) < 10000) {
      return showDrawerErr("Masukkan harga valid minimal Rp 10.000.", "acVipPrice");
    }
    ac.saving = true;
    const btn = $("btnAcSaveVip");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menyimpan…";
    }
    try {
      const res = await apiJson("/api/admin/academy/settings", {
        method: "POST",
        body: JSON.stringify({
          vipTitle: name,
          vipPrice: Number(rawPrice),
          vipDescription: String(ac.draft.vipDescription || "").trim(),
        }),
      });
      notify(res.message || "Pengaturan Paket VIP disimpan.", "success");
      ac.initialJson = JSON.stringify(ac.draft);
      closeDrawer(true);
      if (typeof window.__arvaRefreshMemberDashboard === "function") {
        await window.__arvaRefreshMemberDashboard();
      }
    } catch (err) {
      showDrawerErr(err.message || "Gagal menyimpan paket VIP.");
    } finally {
      ac.saving = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Simpan paket";
      }
    }
  }

  async function triggerBuyVip() {
    const ctx = getEffectiveContext();
    if (!ctx) return;
    const openVipOrder = (ctx.d.orders || []).find(
      (o) =>
        o.orderType === "academy_vip_upgrade" &&
        ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
    );
    if (openVipOrder) {
      window.location.href = openVipOrder.paylinkUrl || `/payment/${encodeURIComponent(openVipOrder.orderCode)}`;
      return;
    }
    const btn = $("btnAcBuyVip");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menyiapkan tagihan…";
    }
    try {
      const res = await apiJson("/api/member/academy/upgrade-vip", {
        method: "POST",
        body: JSON.stringify({}),
      });
      notify("Mengarahkan ke halaman pembayaran VIP Premium…", "success");
      window.location.href = res.paymentUrl || `/payment/${encodeURIComponent(res.order.orderCode)}`;
    } catch (err) {
      showDrawerErr(err.message || "Gagal membuat pesanan Upgrade VIP.");
      if (btn) {
        btn.disabled = false;
        btn.textContent = `Upgrade VIP · ${rp(ctx.vipCfg.vipPrice)}`;
      }
    }
  }

  // ==================== PART 2: DEDICATED RUANG BELAJAR ====================

  function getRoomModAndLesson() {
    const ctx = getEffectiveContext();
    if (!ctx) return null;
    const mod = ctx.modules.find((m) => m.id === ac.roomModId);
    if (!mod) return null;
    const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
    let lIdx = lessons.findIndex((l) => l.id === ac.roomLessonId);
    if (lIdx < 0) lIdx = 0;
    const lesson = lessons[lIdx] || null;
    return { ctx, mod, lessons, lIdx, lesson };
  }

  function destroyActivePlayer() {
    ac.ytMountSeq += 1;
    if (ac.activePlayer) {
      try {
        ac.activePlayer.destroy?.();
      } catch {
        /* ignore */
      }
      ac.activePlayer = null;
    }
  }

  function loadYouTubeApi() {
    if (window.YT && typeof window.YT.Player === "function") {
      return Promise.resolve(window.YT);
    }
    if (ac.ytApiPromise) return ac.ytApiPromise;
    ac.ytApiPromise = new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        ac.ytApiPromise = null;
        reject(new Error("Waktu muat pemutar video habis. Periksa koneksi internet Anda."));
      }, 14000);

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        clearTimeout(timeoutId);
        if (typeof prevReady === "function") {
          try {
            prevReady();
          } catch {
            /* ignore */
          }
        }
        resolve(window.YT);
      };

      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        s.async = true;
        s.onerror = () => {
          clearTimeout(timeoutId);
          ac.ytApiPromise = null;
          reject(new Error("Gagal memuat pemutar YouTube. Periksa koneksi internet Anda."));
        };
        document.head.appendChild(s);
      }
    });
    return ac.ytApiPromise;
  }

  function saveCurrentPlaybackPosition(force = false) {
    const info = getRoomModAndLesson();
    if (!info || !info.lesson || info.ctx.isPreviewing) return;
    const p = ac.activePlayer;
    if (!p) return;
    const curTime = p.getCurrentTime();
    if (!Number.isFinite(curTime)) return;
    const now = Date.now();
    if (!force && now - ac.lastPosSaveAt < 10000) return;
    ac.lastPosSaveAt = now;

    const sec = p.isEnded() ? 0 : Math.floor(curTime);
    const durVal = p.getDuration();
    const dur = Number.isFinite(durVal) && durVal > 0 ? Math.floor(durVal) : 0;
    const videoHash = simpleHash(info.lesson.videoUrl);
    const key = lessonKey(info.mod.id, info.lesson.id);

    // Optimistically update local copy for instant resume
    if (ac.dashboard?.academyState) {
      ac.dashboard.academyState.lastOpened = {
        moduleId: info.mod.id,
        lessonId: info.lesson.id,
        updatedAt: new Date().toISOString(),
      };
      ac.dashboard.academyState.positions[key] = { seconds: sec, duration: dur, videoHash };
    }

    const seq = ++ac.posReqSeq;
    apiJson("/api/member/academy/position", {
      method: "POST",
      body: JSON.stringify({
        moduleId: info.mod.id,
        lessonId: info.lesson.id,
        seconds: sec,
        duration: dur,
        videoHash,
      }),
    }).catch(() => {
      if (seq === ac.posReqSeq) {
        /* non-blocking background save */
      }
    });
  }

  function pauseRoomVideo() {
    if (ac.activePlayer && !ac.activePlayer.isPaused()) {
      ac.activePlayer.pause();
      saveCurrentPlaybackPosition(true);
    }
  }

  function openLearningRoom(modId, lessonId = "", pushHash = true) {
    const ctx = getEffectiveContext();
    if (!ctx) return;
    const mod = ctx.modules.find((m) => m.id === modId);
    if (!mod) {
      notify("Modul tidak ditemukan.", "error");
      return;
    }
    if (!canOpenModule(mod, ctx)) {
      if (mod.accessTier === "vip" && ctx.effectiveTier === "basic" && !mod.isPreparing) {
        openViewVipDrawer();
      } else {
        notify("Anda belum memiliki akses ke modul ini.", "error");
      }
      return;
    }

    pauseRoomVideo();
    ac.catalogScrollY = window.scrollY;
    ac.roomOpen = true;
    ac.roomModId = mod.id;
    const lessons = mod.lessons || [];
    const targetLesson =
      lessons.find((l) => l.id === lessonId) ||
      (!ctx.isPreviewing && ctx.academyState.lastOpened?.moduleId === mod.id
        ? lessons.find((l) => l.id === ctx.academyState.lastOpened.lessonId)
        : null) ||
      lessons[0];
    ac.roomLessonId = targetLesson?.id || "";
    ac.roomTab = 0;

    if (pushHash && ac.roomLessonId) {
      const nextHash = `#bonuses/${encodeURIComponent(mod.id)}/${encodeURIComponent(ac.roomLessonId)}`;
      if (window.location.hash !== nextHash) {
        history.pushState({ arvaLearningRoom: true, modId: mod.id, lessonId: ac.roomLessonId }, "", nextHash);
      }
    }

    // Record lastOpened on server for non-preview members
    if (!ctx.isPreviewing && targetLesson) {
      if (ctx.academyState) {
        ctx.academyState.lastOpened = { moduleId: mod.id, lessonId: targetLesson.id, updatedAt: new Date().toISOString() };
      }
      const existingPos = ctx.academyState?.positions?.[lessonKey(mod.id, targetLesson.id)];
      apiJson("/api/member/academy/position", {
        method: "POST",
        body: JSON.stringify({
          moduleId: mod.id,
          lessonId: targetLesson.id,
          seconds: existingPos?.seconds || 0,
          duration: existingPos?.duration || 0,
          videoHash: simpleHash(targetLesson.videoUrl),
        }),
      }).catch(() => {});
    }

    const overlay = $("acLearningRoom");
    if (overlay) {
      overlay.classList.remove("hidden");
      document.documentElement.classList.add("lr-lock");
      document.body.classList.add("lr-lock");
    }
    renderLearningRoom();
  }

  function closeLearningRoom(fromPopState = false) {
    pauseRoomVideo();
    destroyActivePlayer();
    ac.roomOpen = false;
    ac.focusMode = false;
    const overlay = $("acLearningRoom");
    if (overlay) {
      overlay.classList.add("hidden");
      overlay.classList.remove("ac-cinema");
      const stage = $("lrStageMount");
      if (stage) stage.innerHTML = "";
    }
    document.documentElement.classList.remove("lr-lock");
    document.body.classList.remove("lr-lock");
    if (!fromPopState && window.location.hash.startsWith("#bonuses/")) {
      history.pushState(null, "", "#bonuses");
    }
    renderAcademy();
    window.scrollTo({ top: ac.catalogScrollY || 0, behavior: "instant" });
  }

  function switchRoomLesson(lessonId) {
    const info = getRoomModAndLesson();
    if (!info) return;
    if (info.lesson && info.lesson.id === lessonId) return;
    pauseRoomVideo();
    destroyActivePlayer();
    ac.roomLessonId = lessonId;
    ac.roomTab = 0;

    const modal = $("lrMobileModal");
    if (modal?.open) modal.close();

    const nextHash = `#bonuses/${encodeURIComponent(info.mod.id)}/${encodeURIComponent(lessonId)}`;
    if (window.location.hash !== nextHash) {
      history.replaceState({ arvaLearningRoom: true, modId: info.mod.id, lessonId }, "", nextHash);
    }

    if (!info.ctx.isPreviewing) {
      const target = info.lessons.find((l) => l.id === lessonId);
      if (target) {
        const existingPos = info.ctx.academyState?.positions?.[lessonKey(info.mod.id, lessonId)];
        apiJson("/api/member/academy/position", {
          method: "POST",
          body: JSON.stringify({
            moduleId: info.mod.id,
            lessonId,
            seconds: existingPos?.seconds || 0,
            duration: existingPos?.duration || 0,
            videoHash: simpleHash(target.videoUrl),
          }),
        }).catch(() => {});
      }
    }

    renderLearningRoom();
    $("acLearningRoom")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderLearningRoom() {
    const info = getRoomModAndLesson();
    if (!info) return;
    const { ctx, mod, lessons, lIdx, lesson } = info;
    const overlay = $("acLearningRoom");
    if (!overlay) return;

    // Header theme icon & focus button
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if ($("lrThemeBtn")) $("lrThemeBtn").innerHTML = icon(isDark ? "sun" : "moon");
    updateFocusBtnUi();

    // Breadcrumb
    if ($("lrCrumbMod")) $("lrCrumbMod").textContent = mod.title;

    // Meta & Title
    const lType = lessonTypeLabel(lesson);
    if ($("lrMeta")) {
      $("lrMeta").textContent = `Materi ${pad(lIdx + 1)} / ${pad(lessons.length)}  ·  ${lType}${lesson?.duration ? `  ·  ${lesson.duration}` : ""}`;
    }
    if ($("lrTitle")) $("lrTitle").textContent = lesson ? lesson.title : mod.title;

    // Stage (Video / Text / Download)
    renderRoomStage(info);
    // Sidebar + Mobile steps
    renderRoomSidebar(info);
    // Tabs below player
    renderRoomTabs(info);
  }

  function renderSpeedSelect(rateMount) {
    if (!rateMount) return;
    rateMount.innerHTML = `
      <select class="lr-rate-sel" id="lrSpeedSel" aria-label="Kecepatan video" title="Kecepatan video">
        ${[0.75, 1, 1.25, 1.5, 2]
          .map((r) => `<option value="${r}" ${r === ac.speed ? "selected" : ""}>${String(r).replace(".", ",")}×</option>`)
          .join("")}
      </select>`;
  }

  function mountYouTubeCustomPlayer(stageMount, rateMount, { ctx, mod, lesson, ytId, url }) {
    const key = lessonKey(mod.id, lesson.id);
    const saved = !ctx.isPreviewing ? ctx.academyState?.positions?.[key] : null;
    const hashNow = simpleHash(url);
    const validResume =
      saved &&
      saved.videoHash === hashNow &&
      saved.seconds > 2 &&
      (!saved.duration || saved.seconds < saved.duration - 1)
        ? saved.seconds
        : 0;
    const cover = resolveModuleCover(mod) || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;

    stageMount.innerHTML = `
      <div class="lr-yt-wrap" id="lrYtWrap">
        <div class="lr-stage lr-yt-stage" id="lrYtStage">
          <div class="lr-yt-frame-clip">
            <div id="lrYtMount"></div>
          </div>
          <div class="lr-yt-shield" id="lrYtShield" role="button" tabindex="0" aria-label="Putar atau jeda video">
            <div class="lr-yt-center-badge" id="lrYtCenterBadge" aria-hidden="true">${icon("play")}</div>
          </div>
          <div class="lr-yt-end-cover hidden" id="lrYtEndCover">
            <p>Materi video ini telah selesai diputar.</p>
            <button type="button" class="lr-start-pill" id="btnLrYtReplay">${icon("replay")}<span>Putar ulang</span></button>
          </div>
          <div class="lr-yt-error hidden" id="lrYtError"></div>
          <div class="lr-start-overlay" id="lrStartOverlay" ${cover ? `style="background-image:url('${esc(cover)}')"` : ""}>
            <button type="button" class="lr-play-orb" id="btnLrStartPlay" aria-label="${validResume ? `Lanjutkan video pada ${clock(validResume)}` : "Putar video"}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6,4 20,12 6,20" /></svg>
            </button>
            <div class="lr-start-actions">
              <button type="button" class="lr-start-pill" data-lr-start-play>
                <span>${validResume ? `Lanjutkan · ${clock(validResume)}` : "Putar video"}</span>
              </button>
              ${
                validResume
                  ? `<button type="button" class="lr-start-pill-alt" id="btnLrRestart">Ulangi dari awal</button>`
                  : ""
              }
            </div>
          </div>
        </div>
        <div class="lr-ctrl-bar" id="lrYtCtrlBar">
          <button type="button" class="lr-ctrl-btn" id="btnLrYtPlay" aria-label="Putar atau jeda" title="Putar / Jeda (Spasi)">${icon("play")}</button>
          <span class="lr-ctrl-time" id="lrYtTime">00:00 / 00:00</span>
          <input type="range" class="lr-ctrl-seek" id="lrYtSeek" min="0" max="100" step="0.5" value="0" aria-label="Posisi video" />
          <div class="lr-ctrl-vol">
            <button type="button" class="lr-ctrl-btn" id="btnLrYtMute" aria-label="Bisukan atau nyalakan suara" title="Suara (M)">${icon("vol")}</button>
            <input type="range" class="lr-ctrl-vol-range" id="lrYtVol" min="0" max="100" step="5" value="100" aria-label="Volume" />
          </div>
          <button type="button" class="lr-ctrl-btn lr-ctrl-speed" id="btnLrYtSpeed" aria-label="Kecepatan putar" title="Ganti kecepatan putar">${String(ac.speed).replace(".", ",")}×</button>
          <button type="button" class="lr-ctrl-btn" id="btnLrYtFs" aria-label="Layar penuh" title="Layar penuh (F)">${icon("fs")}</button>
        </div>
      </div>`;

    const wrap = $("lrYtWrap");
    const shield = $("lrYtShield");
    const badge = $("lrYtCenterBadge");
    const endCover = $("lrYtEndCover");
    const errBox = $("lrYtError");
    const startOverlay = $("lrStartOverlay");
    const btnPlay = $("btnLrYtPlay");
    const timeEl = $("lrYtTime");
    const seekEl = $("lrYtSeek");
    const btnMute = $("btnLrYtMute");
    const volEl = $("lrYtVol");
    const btnSpeed = $("btnLrYtSpeed");
    const btnFs = $("btnLrYtFs");
    const btnReplay = $("btnLrYtReplay");

    // Block right-click context menu on entire player wrapper
    wrap?.addEventListener("contextmenu", (e) => e.preventDefault());

    const mountToken = ++ac.ytMountSeq;
    let ytPlayer = null;
    let ytReady = false;
    let ytState = -1; // YT.PlayerState
    let pollTimer = null;
    let badgeTimer = null;
    let isSeeking = false;
    let pendingAction = null; // { play: true, sec: number|null }
    let hasStarted = false;

    const flashBadge = (icoName) => {
      if (!badge) return;
      badge.innerHTML = icon(icoName);
      badge.classList.add("show");
      clearTimeout(badgeTimer);
      badgeTimer = setTimeout(() => badge.classList.remove("show"), 520);
    };

    const showYtError = (title, desc) => {
      if (!errBox) return;
      errBox.innerHTML = `<strong>${esc(title)}</strong><p>${esc(desc)}</p>`;
      errBox.classList.remove("hidden");
      startOverlay?.classList.add("hidden");
      endCover?.classList.add("hidden");
    };

    const syncControlsUi = () => {
      if (!ytPlayer || !ytReady) return;
      let cur = 0;
      let dur = 0;
      try {
        cur = Number(ytPlayer.getCurrentTime?.() || 0);
        dur = Number(ytPlayer.getDuration?.() || 0);
      } catch {
        return;
      }
      const playing = ytState === 1 || ytState === 3;
      if (btnPlay) btnPlay.innerHTML = icon(playing ? "pause" : "play");
      if (timeEl) {
        const displayCur = isSeeking ? Number(seekEl?.value || cur) : cur;
        timeEl.textContent = `${clock(displayCur)} / ${clock(dur)}`;
      }
      if (seekEl && dur > 0 && !isSeeking) {
        seekEl.max = String(Math.floor(dur));
        seekEl.value = String(Math.min(dur, cur));
      }
      try {
        const muted = Boolean(ytPlayer.isMuted?.());
        const vol = Number(ytPlayer.getVolume?.() ?? 100);
        if (btnMute) btnMute.innerHTML = icon(muted || vol === 0 ? "mute" : "vol");
        if (volEl && document.activeElement !== volEl) volEl.value = String(muted ? 0 : vol);
      } catch {
        /* ignore */
      }
      if (btnSpeed) btnSpeed.textContent = `${String(ac.speed).replace(".", ",")}×`;
      const isFs = Boolean(document.fullscreenElement === wrap || document.webkitFullscreenElement === wrap);
      if (btnFs) btnFs.innerHTML = icon(isFs ? "fsExit" : "fs");
    };

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        if (ac.ytMountSeq !== mountToken) {
          clearInterval(pollTimer);
          pollTimer = null;
          return;
        }
        syncControlsUi();
        if (ytState === 1) saveCurrentPlaybackPosition(false);
      }, 500);
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const onFsChange = () => syncControlsUi();
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);

    const adapter = {
      kind: "youtube",
      play(sec = null) {
        errBox?.classList.add("hidden");
        endCover?.classList.add("hidden");
        startOverlay?.classList.add("hidden");
        const targetSec = sec !== null && Number.isFinite(sec) ? Math.max(0, sec) : !hasStarted && validResume ? validResume : null;
        if (!ytReady || !ytPlayer) {
          pendingAction = { play: true, sec: targetSec };
          return;
        }
        hasStarted = true;
        try {
          if (targetSec !== null) ytPlayer.seekTo(targetSec, true);
          ytPlayer.setPlaybackRate?.(ac.speed);
          ytPlayer.playVideo();
        } catch {
          /* ignore */
        }
      },
      pause() {
        if (!ytReady || !ytPlayer) {
          pendingAction = null;
          return;
        }
        try {
          ytPlayer.pauseVideo();
        } catch {
          /* ignore */
        }
      },
      togglePlay() {
        if (ytState === 1) {
          adapter.pause();
          flashBadge("pause");
        } else {
          adapter.play(null);
          flashBadge("play");
        }
      },
      seekTo(sec, autoPlay = false) {
        const s = Math.max(0, Number(sec) || 0);
        if (!ytReady || !ytPlayer) {
          pendingAction = { play: autoPlay, sec: s };
          return;
        }
        endCover?.classList.add("hidden");
        startOverlay?.classList.add("hidden");
        hasStarted = true;
        try {
          ytPlayer.seekTo(s, true);
          if (autoPlay) {
            ytPlayer.setPlaybackRate?.(ac.speed);
            ytPlayer.playVideo();
          }
          syncControlsUi();
        } catch {
          /* ignore */
        }
      },
      getCurrentTime() {
        if (!ytReady || !ytPlayer) return validResume || 0;
        try {
          return Number(ytPlayer.getCurrentTime?.() || 0);
        } catch {
          return 0;
        }
      },
      getDuration() {
        if (!ytReady || !ytPlayer) return 0;
        try {
          return Number(ytPlayer.getDuration?.() || 0);
        } catch {
          return 0;
        }
      },
      isPaused() {
        return ytState !== 1 && ytState !== 3;
      },
      isEnded() {
        return ytState === 0;
      },
      setPlaybackRate(rate) {
        const r = Number(rate) || 1;
        ac.speed = r;
        if (btnSpeed) btnSpeed.textContent = `${String(r).replace(".", ",")}×`;
        if ($("lrSpeedSel")) $("lrSpeedSel").value = String(r);
        if (ytReady && ytPlayer) {
          try {
            ytPlayer.setPlaybackRate?.(r);
          } catch {
            /* ignore */
          }
        }
      },
      toggleMute() {
        if (!ytReady || !ytPlayer) return;
        try {
          if (ytPlayer.isMuted?.()) {
            ytPlayer.unMute();
            if (Number(ytPlayer.getVolume?.() || 0) === 0) ytPlayer.setVolume(100);
          } else {
            ytPlayer.mute();
          }
          syncControlsUi();
        } catch {
          /* ignore */
        }
      },
      toggleFullscreen() {
        if (!wrap) return;
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
          (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
        } else {
          (wrap.requestFullscreen || wrap.webkitRequestFullscreen)?.call(wrap)?.catch?.(() => {
            notify("Browser tidak mengizinkan mode layar penuh.", "error");
          });
        }
      },
      destroy() {
        stopPolling();
        clearTimeout(badgeTimer);
        document.removeEventListener("fullscreenchange", onFsChange);
        document.removeEventListener("webkitfullscreenchange", onFsChange);
        if (ytPlayer) {
          try {
            ytPlayer.destroy();
          } catch {
            /* ignore */
          }
          ytPlayer = null;
        }
        ytReady = false;
      },
    };

    ac.activePlayer = adapter;

    // Wire custom player controls
    shield?.addEventListener("click", () => adapter.togglePlay());
    shield?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        adapter.togglePlay();
      }
    });
    btnPlay?.addEventListener("click", () => adapter.togglePlay());
    btnReplay?.addEventListener("click", () => adapter.play(0));
    btnMute?.addEventListener("click", () => adapter.toggleMute());
    btnFs?.addEventListener("click", () => adapter.toggleFullscreen());
    btnSpeed?.addEventListener("click", () => {
      const steps = [0.75, 1, 1.25, 1.5, 2];
      const nextIdx = (steps.indexOf(ac.speed) + 1) % steps.length;
      adapter.setPlaybackRate(steps[nextIdx]);
    });
    volEl?.addEventListener("input", () => {
      if (!ytReady || !ytPlayer) return;
      const v = Number(volEl.value) || 0;
      try {
        if (v <= 0) ytPlayer.mute();
        else {
          ytPlayer.unMute();
          ytPlayer.setVolume(v);
        }
        syncControlsUi();
      } catch {
        /* ignore */
      }
    });
    seekEl?.addEventListener("pointerdown", () => {
      isSeeking = true;
    });
    seekEl?.addEventListener("input", () => {
      isSeeking = true;
      if (timeEl) {
        timeEl.textContent = `${clock(Number(seekEl.value) || 0)} / ${clock(adapter.getDuration())}`;
      }
    });
    seekEl?.addEventListener("change", () => {
      isSeeking = false;
      adapter.seekTo(Number(seekEl.value) || 0, ytState === 1);
    });

    // Load YouTube IFrame API & mount player
    loadYouTubeApi()
      .then((YT) => {
        if (ac.ytMountSeq !== mountToken || !$("lrYtMount")) return;
        ytPlayer = new YT.Player("lrYtMount", {
          videoId: ytId,
          host: "https://www.youtube-nocookie.com",
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            fs: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (ac.ytMountSeq !== mountToken) return;
              ytReady = true;
              try {
                ytPlayer.setPlaybackRate?.(ac.speed);
              } catch {
                /* ignore */
              }
              syncControlsUi();
              if (pendingAction) {
                const act = pendingAction;
                pendingAction = null;
                if (act.play) adapter.play(act.sec);
                else if (act.sec !== null) adapter.seekTo(act.sec, false);
              }
            },
            onStateChange: (ev) => {
              if (ac.ytMountSeq !== mountToken) return;
              ytState = Number(ev.data);
              if (ytState === 1) {
                hasStarted = true;
                startOverlay?.classList.add("hidden");
                endCover?.classList.add("hidden");
                startPolling();
              } else if (ytState === 2) {
                stopPolling();
                saveCurrentPlaybackPosition(true);
              } else if (ytState === 0) {
                stopPolling();
                endCover?.classList.remove("hidden");
                saveCurrentPlaybackPosition(true);
                notify("Video selesai diputar. Klik 'Tandai selesai' jika sudah dipahami.");
              }
              syncControlsUi();
            },
            onError: (ev) => {
              if (ac.ytMountSeq !== mountToken) return;
              stopPolling();
              const code = Number(ev.data);
              if (code === 101 || code === 150) {
                showYtError(
                  "Video tidak mengizinkan penyematan",
                  "Pemilik video menonaktifkan opsi embed. Minta administrator mengaktifkan 'Izinkan penyematan (Allow embedding)' di YouTube Studio."
                );
              } else if (code === 100) {
                showYtError(
                  "Video tidak tersedia",
                  "Video mungkin berstatus Private atau telah dihapus. Pastikan video berstatus Unlisted atau Public."
                );
              } else {
                showYtError(
                  "Video gagal dimuat",
                  "Periksa koneksi internet Anda lalu muat ulang halaman ini."
                );
              }
            },
          },
        });
      })
      .catch((err) => {
        if (ac.ytMountSeq !== mountToken) return;
        showYtError("Pemutar video gagal dimuat", err?.message || "Periksa koneksi internet Anda.");
      });
  }

  function renderRoomStage({ ctx, mod, lesson }) {
    const stageMount = $("lrStageMount");
    const rateMount = $("lrRateMount");
    if (!stageMount) return;
    if (rateMount) rateMount.innerHTML = "";
    destroyActivePlayer();

    if (!lesson) {
      stageMount.innerHTML = `<div class="ac-box lr-lessonbody"><h2>Belum ada materi</h2><p>Materi untuk modul ini sedang disiapkan.</p></div>`;
      return;
    }

    const url = String(lesson.videoUrl || "").trim();
    if (url) {
      if (isDirectVideoUrl(url)) {
        const key = lessonKey(mod.id, lesson.id);
        const saved = !ctx.isPreviewing ? ctx.academyState?.positions?.[key] : null;
        const hashNow = simpleHash(url);
        const validResume =
          saved &&
          saved.videoHash === hashNow &&
          saved.seconds > 2 &&
          (!saved.duration || saved.seconds < saved.duration - 1)
            ? saved.seconds
            : 0;
        const cover = resolveModuleCover(mod);
        stageMount.innerHTML = `
          <div class="lr-stage">
            <video id="lrVideoEl" playsinline preload="metadata" controlsList="nodownload noplaybackrate" aria-label="${esc(lesson.title)}" ${cover ? `poster="${esc(cover)}"` : ""}></video>
            <div class="lr-start-overlay" id="lrStartOverlay" ${cover ? `style="background-image:url('${esc(cover)}')"` : ""}>
              <button type="button" class="lr-play-orb" id="btnLrStartPlay" aria-label="${validResume ? `Lanjutkan video pada ${clock(validResume)}` : "Putar video"}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6,4 20,12 6,20" /></svg>
              </button>
              <div class="lr-start-actions">
                <button type="button" class="lr-start-pill" data-lr-start-play>
                  <span>${validResume ? `Lanjutkan · ${clock(validResume)}` : "Putar video"}</span>
                </button>
                ${
                  validResume
                    ? `<button type="button" class="lr-start-pill-alt" id="btnLrRestart">Ulangi dari awal</button>`
                    : ""
                }
              </div>
            </div>
          </div>`;

        const v = $("lrVideoEl");
        v.src = url;
        v.addEventListener("contextmenu", (e) => e.preventDefault());
        renderSpeedSelect(rateMount);

        const html5Adapter = {
          kind: "html5",
          play(sec = null) {
            const run = () => {
              if (ac.activePlayer !== html5Adapter) return;
              if (sec !== null && Number.isFinite(sec)) v.currentTime = Math.max(0, sec);
              v.playbackRate = ac.speed;
              v.controls = true;
              $("lrStartOverlay")?.classList.add("hidden");
              v.play().catch(() => notify("Tekan tombol putar pada pemutar video."));
            };
            if (v.readyState >= 1) run();
            else v.addEventListener("loadedmetadata", run, { once: true });
          },
          pause() {
            v.pause();
          },
          togglePlay() {
            if (v.paused) html5Adapter.play(null);
            else v.pause();
          },
          seekTo(sec, autoPlay = false) {
            const s = Math.max(0, Number(sec) || 0);
            if (autoPlay) html5Adapter.play(s);
            else if (v.readyState >= 1) v.currentTime = s;
          },
          getCurrentTime() {
            return v.currentTime;
          },
          getDuration() {
            return v.duration;
          },
          isPaused() {
            return v.paused;
          },
          isEnded() {
            return v.ended;
          },
          setPlaybackRate(r) {
            ac.speed = Number(r) || 1;
            v.playbackRate = ac.speed;
          },
          toggleMute() {
            v.muted = !v.muted;
          },
          destroy() {
            try {
              v.pause();
              v.removeAttribute("src");
              v.load();
            } catch {
              /* ignore */
            }
          },
        };
        ac.activePlayer = html5Adapter;

        v.addEventListener("loadedmetadata", () => {
          if (ac.activePlayer !== html5Adapter) return;
          v.playbackRate = ac.speed;
          if (validResume && validResume < (v.duration || Infinity) - 1) {
            v.currentTime = validResume;
          }
        });
        v.addEventListener("play", () => {
          if (ac.activePlayer !== html5Adapter) return;
          $("lrStartOverlay")?.classList.add("hidden");
          v.controls = true;
        });
        v.addEventListener("pause", () => {
          if (ac.activePlayer === html5Adapter) saveCurrentPlaybackPosition(true);
        });
        v.addEventListener("timeupdate", () => {
          if (ac.activePlayer === html5Adapter && !v.paused) saveCurrentPlaybackPosition(false);
        });
        v.addEventListener("ended", () => {
          if (ac.activePlayer === html5Adapter) {
            saveCurrentPlaybackPosition(true);
            notify("Video selesai diputar. Klik 'Tandai selesai' jika sudah dipahami.");
          }
        });
        v.addEventListener("error", () => {
          if (ac.activePlayer === html5Adapter) notify("Video gagal dimuat. Periksa koneksi internet Anda.", "error");
        });
      } else {
        const ytId = extractYouTubeId(url);
        if (ytId) {
          mountYouTubeCustomPlayer(stageMount, rateMount, { ctx, mod, lesson, ytId, url });
          return;
        }
        // Other official iframe embeds (Google Drive / Vimeo / Loom / HTTPS)
        let iframeSrc = "";
        if (/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.test(url)) {
          const m = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url);
          iframeSrc = `https://drive.google.com/file/d/${m[1]}/preview`;
        } else if (/vimeo\.com\/(?:video\/)?(\d+)/.test(url)) {
          const m = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
          iframeSrc = `https://player.vimeo.com/video/${m[1]}`;
        } else if (/loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/.test(url)) {
          const m = /loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/.exec(url);
          iframeSrc = `https://www.loom.com/embed/${m[1]}`;
        } else if (/^https:\/\//i.test(url)) {
          iframeSrc = url;
        }
        stageMount.innerHTML = iframeSrc
          ? `<div class="lr-stage"><iframe src="${esc(iframeSrc)}" title="${esc(lesson.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
          : `<div class="ac-box lr-lessonbody"><h2>Video tidak dapat dimuat</h2><p>Format tautan video tidak dikenali. Hubungi administrator.</p></div>`;
      }
      return;
    }

    // Text or Download lesson primary stage
    const dls = Array.isArray(lesson.downloads) ? lesson.downloads : [];
    const proseHtml = formatArticleHtml(lesson.contentText);
    const dlHtml = dls.length
      ? `<div style="margin-top:18px;">
          ${dls
            .map(
              (dl) => `
                <div class="lr-file-row">
                  <span class="lr-ic">${icon("down")}</span>
                  <div style="min-width:0; flex:1;">
                    <strong style="display:block; font-size:14px;">${esc(dl.label || "Unduh Materi")}</strong>
                    <small style="color:var(--ac-sub);">${esc(dl.fileType || "LINK")}</small>
                  </div>
                  <a href="${esc(dl.url)}" target="_blank" rel="noopener noreferrer" class="ac-btn ac-btn-border">Unduh ${esc(dl.fileType || "")}</a>
                </div>`
            )
            .join("")}
        </div>`
      : "";

    stageMount.innerHTML = `
      <article class="ac-box lr-lessonbody">
        <div class="lr-eye">${esc(lessonTypeLabel(lesson))} · Modul ${pad(mod.number || 1)}</div>
        <h2>${esc(lesson.title)}</h2>
        ${proseHtml ? `<div class="lr-lessonbody-prose">${proseHtml}</div>` : ""}
        ${dlHtml}
      </article>`;
  }

  function buildPlaylistHtml(info) {
    const { ctx, mod, lessons, lesson } = info;
    return `<div class="lr-lessons">
      ${lessons
        .map((l, i) => {
          const isCur = lesson && l.id === lesson.id;
          const isDone = isLessonDone(ctx.completedSet, mod, l, i);
          return `
            <button type="button" class="lr-lesson-btn" data-lr-select="${esc(l.id)}" ${isCur ? 'aria-current="step"' : ""}>
              <span class="lr-ic">${icon(lessonTypeIcon(l))}</span>
              <span>
                <b>${esc(l.title)}</b>
                <small>${pad(i + 1)} · ${lessonTypeLabel(l)}${l.duration ? ` · ${esc(l.duration)}` : ""}</small>
              </span>
              ${isDone ? `<span class="lr-ok" aria-label="Selesai">${icon("yes")}</span>` : isCur ? `<span style="color:var(--ac-key);">${icon("chev")}</span>` : ""}
            </button>`;
        })
        .join("")}
    </div>`;
  }

  function buildProgressHeaderHtml(info) {
    const { ctx, mod, lessons } = info;
    const total = lessons.length;
    const doneCount = lessons.filter((l, i) => isLessonDone(ctx.completedSet, mod, l, i)).length;
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
    return `
      <div class="lr-course">
        <h2>${esc(mod.title)}</h2>
        <div class="ac-pair lr-course-meta">
          <span>${doneCount} dari ${total} materi selesai</span>
          ${total > 0 ? `<b>${pct}%</b>` : ""}
        </div>
        ${total > 0 ? `<div class="lr-bar"><div style="width:${pct}%"></div></div>` : ""}
      </div>`;
  }

  function renderRoomSidebar(info) {
    const { ctx, mod, lessons, lIdx, lesson } = info;
    const side = $("lrSide");
    const quick = $("lrMobileSteps");
    const doneCount = lessons.filter((l, i) => isLessonDone(ctx.completedSet, mod, l, i)).length;
    const isCurDone = lesson ? isLessonDone(ctx.completedSet, mod, lesson, lIdx) : false;
    const nextUnfinished = lessons.find((l, i) => i !== lIdx && !isLessonDone(ctx.completedSet, mod, l, i));

    const markBtn = lesson
      ? `<button type="button" class="ac-btn ac-btn-border ${isCurDone ? "lr-marked" : ""}" aria-pressed="${isCurDone}" data-lr-toggle-done>
          ${isCurDone ? `${icon("yes")} Selesai` : `${icon("check")} Tandai selesai`}
        </button>`
      : "";

    let nextBtn = "";
    if (lIdx < lessons.length - 1) {
      nextBtn = `<button type="button" class="ac-btn ac-btn-primary" data-lr-next>Berikutnya ${icon("arrow")}</button>`;
    } else if (nextUnfinished) {
      nextBtn = `<button type="button" class="ac-btn ac-btn-primary" data-lr-select="${esc(nextUnfinished.id)}">Ke materi belum selesai</button>`;
    } else {
      nextBtn = `<button type="button" class="ac-btn ac-btn-primary" data-lr-back>Kembali ke Academy</button>`;
    }

    if (side) {
      side.innerHTML = `${buildProgressHeaderHtml(info)}${buildPlaylistHtml(info)}<div class="lr-under">${markBtn}${nextBtn}</div>`;
    }
    if (quick) {
      quick.innerHTML = `
        <button type="button" class="ac-btn ac-btn-border" data-lr-open-mobile-list>${icon("list")} Materi · ${doneCount}/${lessons.length}</button>
        ${markBtn}
        ${nextBtn}`;
    }
  }

  function renderRoomTabs(info) {
    const { ctx, mod, lesson } = info;
    const tabBox = $("lrTabBox");
    const tabBar = $("lrTabBar");
    const panel = $("lrTabPanel");
    if (!tabBar || !panel || !lesson) return;

    const dls = Array.isArray(lesson.downloads) ? lesson.downloads : [];
    const hasExtraText = Boolean(lesson.videoUrl && lesson.contentText);
    const hasMaterials = dls.length > 0 || hasExtraText;

    const tabs = [
      { idx: 0, label: "Ringkasan", ico: "book" },
      { idx: 1, label: "Catatan", ico: "note" },
    ];
    if (hasMaterials) tabs.push({ idx: 2, label: "Bahan belajar", ico: "folder" });
    if (ac.roomTab === 2 && !hasMaterials) ac.roomTab = 0;

    if (tabBox) tabBox.classList.remove("hidden");
    tabBar.innerHTML = tabs
      .map(
        (t) =>
          `<button type="button" aria-pressed="${ac.roomTab === t.idx}" data-lr-tab="${t.idx}">${icon(t.ico)}<span>${t.label}</span></button>`
      )
      .join("");

    if (ac.roomTab === 0) {
      const summaryText =
        (lesson.videoUrl && lesson.contentText ? lesson.contentText : "") ||
        mod.desc ||
        mod.summary ||
        "Pelajari materi ini sesuai urutan modul.";
      panel.innerHTML = `<div class="lr-lessonbody-prose">${formatArticleHtml(summaryText)}</div>`;
    } else if (ac.roomTab === 1) {
      const key = lessonKey(mod.id, lesson.id);
      const notes = !ctx.isPreviewing ? ctx.academyState?.notes?.[key] || [] : [];
      const draft = ac.noteDrafts[key] || "";
      const hasTrackableVid = Boolean(ac.activePlayer);
      panel.innerHTML = `
        <div class="ac-pair ac-wrap">
          <label for="lrNoteInput" style="font-weight:700; font-size:13.5px;">Catatan pribadi</label>
          <span style="font-size:12px; color:var(--ac-sub);">${hasTrackableVid ? "Video dijeda saat mengetik · Waktu video dicatat otomatis" : "Tersimpan khusus untuk akun Anda"}</span>
        </div>
        <textarea id="lrNoteInput" class="lr-note-textarea" maxlength="2000" placeholder="Tulis poin penting yang ingin Anda ingat…">${esc(draft)}</textarea>
        <div class="ac-pair ac-wrap">
          <span style="font-size:12px; color:var(--ac-sub);">${ctx.isPreviewing ? "Mode pratinjau — catatan tidak disimpan." : "Tersimpan di akun Anda."}</span>
          <button type="button" class="ac-btn ac-btn-primary" id="btnLrAddNote" ${ctx.isPreviewing ? "disabled" : ""}>Simpan catatan</button>
        </div>
        <div id="lrNotesList">
          ${notes
            .map(
              (n) => `
                <div class="lr-note-item">
                  ${n.timestampSec !== null && n.timestampSec !== undefined && hasTrackableVid ? `<button type="button" class="lr-ts-btn" data-lr-seek="${Number(n.timestampSec)}">${clock(n.timestampSec)}</button>` : ""}
                  <p>${esc(n.text)}</p>
                  <button type="button" class="ac-btn ac-btn-square ac-btn-danger" style="min-height:32px; width:32px;" data-lr-del-note="${esc(n.id)}" aria-label="Hapus catatan">${icon("bin")}</button>
                </div>`
            )
            .join("")}
        </div>`;
    } else if (ac.roomTab === 2) {
      const dlHtml = dls
        .map(
          (dl) => `
            <div class="lr-file-row">
              <span class="lr-ic">${icon("down")}</span>
              <div style="min-width:0; flex:1;">
                <strong style="display:block; font-size:14px;">${esc(dl.label || "Unduh Materi")}</strong>
                <small style="color:var(--ac-sub);">${esc(dl.fileType || "LINK")}</small>
              </div>
              <a href="${esc(dl.url)}" target="_blank" rel="noopener noreferrer" class="ac-btn ac-btn-border">Unduh</a>
            </div>`
        )
        .join("");
      const extraTextHtml = hasExtraText
        ? `<div class="ac-gap lr-lessonbody-prose">${formatArticleHtml(lesson.contentText)}</div>`
        : "";
      panel.innerHTML = `${dlHtml}${extraTextHtml}`;
    }
  }

  function updateFocusBtnUi() {
    const btn = $("lrFocusBtn");
    if (!btn) return;
    btn.innerHTML = `${icon("focus")}<span class="lr-word">${ac.focusMode ? "Keluar fokus" : "Mode fokus"}</span>`;
    btn.setAttribute("aria-pressed", String(ac.focusMode));
  }

  function toggleFocusMode() {
    ac.focusMode = !ac.focusMode;
    $("acLearningRoom")?.classList.toggle("ac-cinema", ac.focusMode);
    updateFocusBtnUi();
    // Note: does NOT remount video element — playback, speed, volume & time stay intact!
  }

  function playActiveAt(sec = null) {
    const p = ac.activePlayer;
    if (!p) return;
    if (sec !== null && Number.isFinite(sec)) p.seekTo(sec, true);
    else p.play(null);
  }

  // ==================== EVENT WIRING ====================

  function wireEvents() {
    const dlg = getDrawer();
    dlg?.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeDrawer(false);
    });

    // Drawer live input updates
    dlg?.addEventListener("input", (e) => {
      const t = e.target;
      if ($("acDrawerErr")) $("acDrawerErr").textContent = "";
      if (ac.drawerKind === "vip" && ac.draft) {
        if (t.id === "acVipName") ac.draft.vipTitle = t.value;
        if (t.id === "acVipPrice") {
          ac.draft.vipPrice = t.value;
          const clean = t.value.replaceAll(".", "").trim();
          if ($("acVipPricePreview")) {
            $("acVipPricePreview").textContent = /^[0-9]+$/.test(clean) ? rp(Number(clean)) : "—";
          }
        }
        if (t.id === "acVipDesc") ac.draft.vipDescription = t.value;
      } else if (ac.drawerKind === "module" && ac.draft) {
        if (t.id === "acModTitle") ac.draft.title = t.value;
        else if (t.id === "acModCat") ac.draft.category = t.value;
        else if (t.id === "acModDur") ac.draft.duration = t.value;
        else if (t.id === "acModDesc") ac.draft.desc = t.value;
        else if (t.id === "acModThumb") ac.draft.thumbnailUrl = t.value;
        else syncActiveLessonFromDom();
      }
    });

    // Admin search input
    document.addEventListener("input", (e) => {
      if (e.target.id === "acAdminSearch") {
        ac.query = e.target.value;
        renderAcademy();
        const inp = $("acAdminSearch");
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      } else if (e.target.id === "lrNoteInput") {
        const info = getRoomModAndLesson();
        if (info?.lesson) {
          ac.noteDrafts[lessonKey(info.mod.id, info.lesson.id)] = e.target.value;
        }
      }
    });

    // Pause video when typing a note
    document.addEventListener("focusin", (e) => {
      if (e.target.id === "lrNoteInput") {
        pauseRoomVideo();
      }
    });

    function compressCoverImageToDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
        reader.onload = () => {
          const rawUrl = String(reader.result || "");
          if (/^image\/gif$/i.test(file.type || "")) {
            return resolve(rawUrl);
          }
          const img = new Image();
          img.onerror = () => resolve(rawUrl);
          img.onload = () => {
            try {
              const maxW = 1280;
              const maxH = 720;
              let w = img.naturalWidth || img.width || 1280;
              let h = img.naturalHeight || img.height || 720;
              const ratio = Math.min(1, maxW / w, maxH / h);
              w = Math.max(1, Math.round(w * ratio));
              h = Math.max(1, Math.round(h * ratio));
              const canvas = document.createElement("canvas");
              canvas.width = w;
              canvas.height = h;
              const ctx2d = canvas.getContext("2d");
              ctx2d.drawImage(img, 0, 0, w, h);
              const webp = canvas.toDataURL("image/webp", 0.85);
              if (webp && webp.startsWith("data:image/webp")) return resolve(webp);
              resolve(canvas.toDataURL("image/jpeg", 0.86));
            } catch {
              resolve(rawUrl);
            }
          };
          img.src = rawUrl;
        };
        reader.readAsDataURL(file);
      });
    }

    // Playback speed change & thumbnail file upload
    document.addEventListener("change", async (e) => {
      if (e.target.id === "acModThumbFile") {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || ac.drawerKind !== "module" || !ac.draft) return;
        if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type || "")) {
          ac.thumbStatus = { ok: false, text: "✕ Format file harus PNG, JPG, WebP, atau GIF." };
          renderModuleDrawer();
          return;
        }
        if (file.size > 10 * 1024 * 1024) {
          ac.thumbStatus = { ok: false, text: "✕ Ukuran file asli terlalu besar (maksimal 10 MB)." };
          renderModuleDrawer();
          return;
        }
        ac.uploadingThumb = true;
        ac.thumbStatus = null;
        renderModuleDrawer();
        try {
          const dataUrl = await compressCoverImageToDataUrl(file);
          const data = await apiJson("/api/admin/bonuses/upload-image", {
            method: "POST",
            body: JSON.stringify({ dataUrl, fileName: file.name }),
          });
          if (!data?.ok || !data?.url) {
            throw new Error(data?.message || "Server tidak mengembalikan URL gambar.");
          }
          ac.draft.thumbnailUrl = data.url;
          ac.thumbStatus = {
            ok: true,
            text: "✓ Gambar sampul berhasil diunggah! Klik Simpan modul di bawah untuk menyimpan.",
          };
          notify("Gambar sampul berhasil diunggah!", "success");
        } catch (err) {
          const msg = String(err?.message || "Gagal mengunggah gambar.");
          ac.thumbStatus = { ok: false, text: `✕ Gagal mengunggah: ${msg}` };
          notify(`Gagal mengunggah gambar: ${msg}`, "error");
        } finally {
          ac.uploadingThumb = false;
          renderModuleDrawer();
        }
        return;
      }
      if (e.target.id === "lrSpeedSel") {
        ac.speed = Number(e.target.value) || 1;
        ac.activePlayer?.setPlaybackRate(ac.speed);
      }
    });

    // Global delegated clicks
    document.addEventListener("click", async (e) => {
      const target = e.target;

      // Retry load
      if (target.closest("[data-ac-retry]")) {
        ac.loadError = false;
        if (typeof window.__arvaRefreshMemberDashboard === "function") {
          await window.__arvaRefreshMemberDashboard();
        }
        return;
      }

      // Admin mode & preview toggles
      if (target.closest("[data-ac-enter-admin]")) {
        ac.adminMode = true;
        ac.adminPreview = false;
        renderAcademy();
        return;
      }
      if (target.closest("[data-ac-exit-admin]")) {
        ac.adminMode = false;
        ac.adminPreview = false;
        renderAcademy();
        return;
      }
      if (target.closest("[data-ac-start-preview]")) {
        ac.adminPreview = true;
        ac.adminPreviewTier = "basic";
        renderAcademy();
        return;
      }
      if (target.closest("[data-ac-exit-preview]")) {
        ac.adminPreview = false;
        ac.adminMode = true;
        renderAcademy();
        return;
      }
      const pvTier = target.closest("[data-ac-preview-tier]");
      if (pvTier) {
        ac.adminPreviewTier = pvTier.dataset.acPreviewTier === "vip" ? "vip" : "basic";
        renderAcademy();
        return;
      }

      // Admin filters
      const flt = target.closest("[data-ac-filter]");
      if (flt) {
        ac.filter = flt.dataset.acFilter;
        renderAcademy();
        return;
      }
      if (target.closest("[data-ac-reset-filter]")) {
        ac.filter = "Semua";
        ac.query = "";
        renderAcademy();
        return;
      }

      // Drawers open/close
      if (target.closest("[data-ac-close-drawer]")) {
        closeDrawer(false);
        return;
      }
      if (target.closest("[data-ac-view-vip]")) {
        e.stopPropagation();
        openViewVipDrawer();
        return;
      }
      if (target.closest("[data-ac-edit-vip]")) {
        openAdminVipDrawer();
        return;
      }
      if (target.closest("[data-ac-add-mod]")) {
        openAdminModuleDrawer("__new__", "Detail");
        return;
      }
      const editMod = target.closest("[data-ac-edit-mod]");
      if (editMod) {
        openAdminModuleDrawer(editMod.dataset.acEditMod, editMod.dataset.acEditTab || "Detail");
        return;
      }

      // Drawer actions
      if (target.closest("#btnAcBuyVip")) {
        await triggerBuyVip();
        return;
      }
      if (target.closest("#btnAcSaveVip")) {
        await saveVipDrawer();
        return;
      }
      if (target.closest("#btnAcSaveMod")) {
        await saveModuleDrawer();
        return;
      }
      if (target.closest("#btnAcModThumbUpload")) {
        $("acModThumbFile")?.click();
        return;
      }
      if (target.closest("#btnAcModThumbClear")) {
        if (ac.draft) {
          ac.draft.thumbnailUrl = "";
          ac.thumbStatus = null;
          renderModuleDrawer();
        }
        return;
      }
      if (target.closest("#btnAcDeleteMod")) {
        const ctx = getEffectiveContext();
        const orig = ctx?.modules.find((m) => m.id === ac.editModId);
        if (!orig) return;
        if (!confirm(`Hapus modul "${orig.title}" beserta seluruh ${(orig.lessons || []).length} materinya? Tindakan ini tidak dapat dibatalkan.`)) {
          return;
        }
        try {
          const res = await apiJson(`/api/admin/bonuses/${encodeURIComponent(orig.id)}`, { method: "DELETE" });
          notify(res.message || "Modul dihapus.", "success");
          closeDrawer(true);
          if (typeof window.__arvaRefreshMemberDashboard === "function") {
            await window.__arvaRefreshMemberDashboard();
          }
        } catch (err) {
          showDrawerErr(err.message || "Gagal menghapus modul.");
        }
        return;
      }

      const dtab = target.closest("[data-ac-dtab]");
      if (dtab && ac.drawerKind === "module") {
        syncActiveLessonFromDom();
        ac.editTab = dtab.dataset.acDtab;
        renderModuleDrawer();
        return;
      }
      const setTier = target.closest("[data-ac-set-tier]");
      if (setTier && ac.drawerKind === "module") {
        ac.draft.accessTier = setTier.dataset.acSetTier === "vip" ? "vip" : "basic";
        renderModuleDrawer();
        return;
      }
      const setSt = target.closest("[data-ac-set-status]");
      if (setSt && ac.drawerKind === "module") {
        ac.draft.status = setSt.dataset.acSetStatus;
        renderModuleDrawer();
        return;
      }

      // Drawer Materi list actions
      const addLsn = target.closest("[data-ac-add-lsn]");
      if (addLsn && ac.drawerKind === "module") {
        const type = addLsn.dataset.acAddLsn || "video";
        ac.draft.lessons.push({
          id: `lsn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          title: "",
          type,
          duration: "",
          videoUrl: "",
          contentText: "",
          downloads: type === "download" ? [{ label: "", url: "", fileType: "PDF" }] : [],
        });
        ac.editLessonIdx = ac.draft.lessons.length - 1;
        renderModuleDrawer();
        $("acLsnTitle")?.focus();
        return;
      }
      const editLsn = target.closest("[data-ac-edit-lsn]");
      if (editLsn && ac.drawerKind === "module") {
        syncActiveLessonFromDom();
        ac.editLessonIdx = Number(editLsn.dataset.acEditLsn);
        renderModuleDrawer();
        $("acLsnTitle")?.focus();
        return;
      }
      const lsnTypeBtn = target.closest("[data-ac-lsn-type]");
      if (lsnTypeBtn && ac.drawerKind === "module" && ac.editLessonIdx >= 0) {
        syncActiveLessonFromDom();
        const l = ac.draft.lessons[ac.editLessonIdx];
        const nextType = lsnTypeBtn.dataset.acLsnType;
        if (l.type === nextType) return;
        const hasData = Boolean(l.videoUrl.trim() || l.contentText.trim());
        if (hasData && !confirm("Ganti jenis materi? Pastikan isian sesuai jenis baru.")) return;
        l.type = nextType;
        if (nextType === "download" && !l.downloads.length) {
          l.downloads.push({ label: "", url: "", fileType: "PDF" });
        }
        renderModuleDrawer();
        return;
      }
      if (target.closest("[data-ac-add-dl]") && ac.drawerKind === "module" && ac.editLessonIdx >= 0) {
        syncActiveLessonFromDom();
        ac.draft.lessons[ac.editLessonIdx].downloads.push({ label: "", url: "", fileType: "PDF" });
        renderModuleDrawer();
        return;
      }
      const delDl = target.closest("[data-ac-del-dl]");
      if (delDl && ac.drawerKind === "module" && ac.editLessonIdx >= 0) {
        syncActiveLessonFromDom();
        ac.draft.lessons[ac.editLessonIdx].downloads.splice(Number(delDl.dataset.acDelDl), 1);
        renderModuleDrawer();
        return;
      }
      if (target.closest("[data-ac-collapse-lsn]") && ac.drawerKind === "module" && ac.editLessonIdx >= 0) {
        syncActiveLessonFromDom();
        if (!validateLessonItem(ac.editLessonIdx)) return;
        ac.editLessonIdx = -1;
        renderModuleDrawer();
        return;
      }
      const delLsn = target.closest("[data-ac-del-lsn]");
      if (delLsn && ac.drawerKind === "module") {
        if (!confirm("Hapus materi ini dari modul?")) return;
        ac.draft.lessons.splice(Number(delLsn.dataset.acDelLsn), 1);
        ac.editLessonIdx = -1;
        renderModuleDrawer();
        return;
      }
      const moveLsn = target.closest("[data-ac-move-lsn]");
      if (moveLsn && ac.drawerKind === "module") {
        const idx = Number(moveLsn.dataset.acMoveLsn);
        const dir = Number(moveLsn.dataset.dir);
        const nextIdx = idx + dir;
        if (nextIdx >= 0 && nextIdx < ac.draft.lessons.length) {
          [ac.draft.lessons[idx], ac.draft.lessons[nextIdx]] = [ac.draft.lessons[nextIdx], ac.draft.lessons[idx]];
          renderModuleDrawer();
        }
        return;
      }

      // Open module -> Dedicated Ruang Belajar
      const openModBtn = target.closest("[data-ac-open-mod]");
      if (openModBtn && !target.closest("[data-ac-view-vip], a")) {
        openLearningRoom(openModBtn.dataset.acOpenMod, openModBtn.dataset.acOpenLsn || "", true);
        return;
      }

      // Ruang Belajar controls
      if (target.closest("[data-lr-back]")) {
        closeLearningRoom(false);
        return;
      }
      if (target.closest("#lrFocusBtn")) {
        toggleFocusMode();
        return;
      }
      if (target.closest("#lrThemeBtn")) {
        const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", cur);
        try { localStorage.setItem("arva_theme", cur); } catch {}
        $("lrThemeBtn").innerHTML = icon(cur === "dark" ? "sun" : "moon");
        return;
      }
      if (target.closest("#btnLrRestart")) {
        playActiveAt(0);
        return;
      }
      if (target.closest("#btnLrStartPlay, [data-lr-start-play], #lrStartOverlay")) {
        playActiveAt(null);
        return;
      }
      const seekBtn = target.closest("[data-lr-seek]");
      if (seekBtn) {
        playActiveAt(Number(seekBtn.dataset.lrSeek) || 0);
        return;
      }
      const selLsn = target.closest("[data-lr-select]");
      if (selLsn) {
        switchRoomLesson(selLsn.dataset.lrSelect);
        return;
      }
      if (target.closest("[data-lr-next]")) {
        const info = getRoomModAndLesson();
        if (info && info.lIdx < info.lessons.length - 1) {
          switchRoomLesson(info.lessons[info.lIdx + 1].id);
        }
        return;
      }
      if (target.closest("[data-lr-toggle-done]")) {
        const info = getRoomModAndLesson();
        if (!info || !info.lesson) return;
        if (info.ctx.isPreviewing) {
          notify("Mode pratinjau admin tidak menyimpan progres member.");
          return;
        }
        const key = lessonKey(info.mod.id, info.lesson.id);
        try {
          const res = await apiJson(`/api/member/bonuses/${encodeURIComponent(key)}/toggle-complete`, { method: "POST" });
          if (ac.dashboard) ac.dashboard.lmsCompletedIds = res.completedIds || [];
          renderRoomSidebar(getRoomModAndLesson());
          notify(res.completed ? "Materi ditandai selesai." : "Tanda selesai dibatalkan.", "success");
        } catch (err) {
          notify(err.message || "Gagal menyimpan progres.", "error");
        }
        return;
      }
      const tabBtn = target.closest("[data-lr-tab]");
      if (tabBtn) {
        ac.roomTab = Number(tabBtn.dataset.lrTab) || 0;
        const info = getRoomModAndLesson();
        if (info) renderRoomTabs(info);
        return;
      }
      if (target.closest("#btnLrAddNote")) {
        const info = getRoomModAndLesson();
        if (!info || !info.lesson || info.ctx.isPreviewing) return;
        const inp = $("lrNoteInput");
        const text = String(inp?.value || "").trim();
        if (!text) {
          inp?.focus();
          notify("Tulis catatan terlebih dahulu.");
          return;
        }
        const tsSec = ac.activePlayer ? Math.floor(ac.activePlayer.getCurrentTime() || 0) : null;
        const btn = $("btnLrAddNote");
        if (btn) btn.disabled = true;
        try {
          const res = await apiJson("/api/member/academy/notes", {
            method: "POST",
            body: JSON.stringify({
              moduleId: info.mod.id,
              lessonId: info.lesson.id,
              text,
              timestampSec: tsSec,
            }),
          });
          const key = lessonKey(info.mod.id, info.lesson.id);
          if (ac.dashboard?.academyState) {
            ac.dashboard.academyState.notes[key] = res.notes || [];
          }
          ac.noteDrafts[key] = "";
          renderRoomTabs(getRoomModAndLesson());
          notify("Catatan disimpan.", "success");
        } catch (err) {
          notify(err.message || "Gagal menyimpan catatan. Draf tetap aman.", "error");
        } finally {
          if (btn) btn.disabled = false;
        }
        return;
      }
      const delNote = target.closest("[data-lr-del-note]");
      if (delNote) {
        const info = getRoomModAndLesson();
        if (!info || !info.lesson || info.ctx.isPreviewing) return;
        if (!confirm("Hapus catatan ini?")) return;
        try {
          const res = await apiJson(
            `/api/member/academy/notes/${encodeURIComponent(delNote.dataset.lrDelNote)}?moduleId=${encodeURIComponent(info.mod.id)}&lessonId=${encodeURIComponent(info.lesson.id)}`,
            { method: "DELETE" }
          );
          const key = lessonKey(info.mod.id, info.lesson.id);
          if (ac.dashboard?.academyState) {
            ac.dashboard.academyState.notes[key] = res.notes || [];
          }
          renderRoomTabs(getRoomModAndLesson());
          notify("Catatan dihapus.");
        } catch (err) {
          notify(err.message || "Gagal menghapus catatan.", "error");
        }
        return;
      }
      if (target.closest("[data-lr-open-mobile-list]")) {
        const info = getRoomModAndLesson();
        const modal = $("lrMobileModal");
        if (!info || !modal) return;
        pauseRoomVideo();
        modal.innerHTML = `
          <div class="lr-modal-body">
            <div class="ac-pair">
              <h2 style="margin:0; font-size:17px;">Daftar materi</h2>
              <button type="button" class="ac-btn ac-btn-square" data-lr-close-mobile-list aria-label="Tutup">${icon("x")}</button>
            </div>
            ${buildProgressHeaderHtml(info)}
            ${buildPlaylistHtml(info)}
          </div>`;
        modal.showModal();
        return;
      }
      if (target.closest("[data-lr-close-mobile-list]")) {
        $("lrMobileModal")?.close();
        return;
      }
    });

    // Keyboard shortcuts for Ruang Belajar & Focus Mode
    window.addEventListener("keydown", (e) => {
      if (!ac.roomOpen) return;
      if (e.key === "Escape" && ac.focusMode && !$("lrMobileModal")?.open && !document.fullscreenElement) {
        toggleFocusMode();
        return;
      }
      const tag = String(e.target?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;
      const p = ac.activePlayer;
      if (!p || p.kind !== "youtube") return;
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        p.togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        p.seekTo(Math.max(0, p.getCurrentTime() - 10), !p.isPaused());
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        const dur = p.getDuration();
        const next = dur > 0 ? Math.min(dur, p.getCurrentTime() + 10) : p.getCurrentTime() + 10;
        p.seekTo(next, !p.isPaused());
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        p.toggleMute();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        p.toggleFullscreen();
      }
    });

    // Browser Back / Hash support
    window.addEventListener("popstate", () => {
      const hash = window.location.hash || "";
      if (ac.roomOpen && !hash.startsWith("#bonuses/")) {
        closeLearningRoom(true);
      } else if (hash.startsWith("#bonuses/")) {
        const parts = hash.replace(/^#bonuses\//, "").split("/");
        const mId = decodeURIComponent(parts[0] || "");
        const lId = decodeURIComponent(parts[1] || "");
        if (mId) openLearningRoom(mId, lId, false);
      }
    });

    window.addEventListener("pagehide", () => saveCurrentPlaybackPosition(true));
  }

  window.__arvaAcademyOnDashboard = function (d) {
    ac.dashboard = d;
    ac.loadError = false;
    renderAcademy();
    // Handle direct deep-link #bonuses/<moduleId>/<lessonId>
    const hash = window.location.hash || "";
    if (hash.startsWith("#bonuses/") && !ac.roomOpen) {
      const parts = hash.replace(/^#bonuses\//, "").split("/");
      const mId = decodeURIComponent(parts[0] || "");
      const lId = decodeURIComponent(parts[1] || "");
      if (mId) openLearningRoom(mId, lId, false);
    } else if (ac.roomOpen) {
      renderLearningRoom();
    }
  };

  window.__arvaAcademyOnError = function () {
    ac.loadError = true;
    renderAcademy();
  };

  document.addEventListener("DOMContentLoaded", wireEvents);
})();
