/* =====================================================================
   ARVA NEXMUS DESKTOP — NEXPOOL CHAT & WORKSPACE CONTROLLER
   5 Preserved Tabs:
   1. Grup Chat & Pool (Primary zero-scroll WhatsApp-style multi-account AI chat)
   2. Video Panjang
   3. Soul Skill
   4. Media Vault
   5. Pengaturan
   ===================================================================== */
(() => {
  const api = window.arvaDesktop;
  const mp = api?.musepool;
  if (!mp) return;

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatTime(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return "";
    }
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function toFileUrl(filePath) {
    if (!filePath) return "";
    const norm = String(filePath).replace(/\\/g, "/");
    return norm.startsWith("/") ? `file://${encodeURI(norm)}` : `file:///${encodeURI(norm)}`;
  }

  function notify(msg) {
    if (typeof window.toast === "function") window.toast(msg);
    else {
      const box = $("toastBox");
      if (!box) return;
      const el = document.createElement("div");
      el.className = "toast";
      el.textContent = msg;
      box.appendChild(el);
      setTimeout(() => el.remove(), 3200);
    }
  }

  const TECH_AVATARS = ["siera", "arka", "lyra", "nova"];

  function hashString(str) {
    let h = 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function resolveTechAvatarSrc(avatar) {
    if (typeof window.__arvaResolveAvatar === "function") {
      return window.__arvaResolveAvatar(avatar).src;
    }
    const raw = String(avatar || "muse").trim();
    if (raw.startsWith("data:image/")) return raw;
    if (TECH_AVATARS.includes(raw)) return `assets/avatar_${raw}.webp`;
    return "assets/muse-mascot.png";
  }

  function normalizeToken(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function mentionTagFor(label) {
    const clean = String(label || "Muse").replace(/[^a-zA-Z0-9_-]/g, "");
    return `@${clean || "Muse"}`;
  }

  function extractMentionsClient(text) {
    const rawText = String(text || "");
    const tokens = [];
    let hasAll = false;
    let hasAuto = false;
    const re = /(?:^|[\s(\[.,;:])@([a-zA-Z0-9_-]+)/g;
    let m;
    while ((m = re.exec(rawText)) !== null) {
      const raw = m[1];
      const norm = normalizeToken(raw);
      if (!norm) continue;
      if (norm === "semua" || norm === "all" || norm === "everyone") hasAll = true;
      else if (norm === "auto" || norm === "otomatis") hasAuto = true;
      else tokens.push({ raw, norm });
    }
    return { hasAll, hasAuto, tokens };
  }

  function pickBestAccountClient(eligibleInGroup) {
    const busyIds = new Set((mpState?.activeWorkers || []).map((w) => w.accountId));
    const sorted = [...eligibleInGroup].sort((a, b) => {
      const ab = busyIds.has(a.id) ? 1 : 0;
      const bb = busyIds.has(b.id) ? 1 : 0;
      if (ab !== bb) return ab - bb;
      const aq = typeof a.usageInfo?.percentRemaining === "number" ? a.usageInfo.percentRemaining : 50;
      const bq = typeof b.usageInfo?.percentRemaining === "number" ? b.usageInfo.percentRemaining : 50;
      if (aq !== bq) return bq - aq;
      return String(a.lastUsedAt || "").localeCompare(String(b.lastUsedAt || ""));
    });
    return sorted[0];
  }

  function previewTargetsForText(text, eligibleInGroup, allInGroup) {
    const trimmed = String(text || "").trim();
    if (!eligibleInGroup.length) {
      return { ok: false, mode: "none", targets: [], text: "Belum ada akun siap di grup ini." };
    }
    if (!trimmed) {
      const autoAcc = pickBestAccountClient(eligibleInGroup);
      return {
        ok: true,
        mode: "idle",
        targets: [autoAcc],
        text: `Ketik @ untuk memilih akun (@auto = kuota tertinggi), atau kirim langsung ke ${autoAcc.label}`,
      };
    }

    const { hasAll, hasAuto, tokens } = extractMentionsClient(trimmed);
    if (hasAll) {
      return {
        ok: true,
        mode: "all",
        targets: eligibleInGroup,
        text: `Kepada semua akun siap (${eligibleInGroup.length} akun)`,
      };
    }

    if (hasAuto && tokens.length === 0) {
      const pick = pickBestAccountClient(eligibleInGroup);
      const qStr = typeof pick.usageInfo?.percentRemaining === "number" ? ` · kuota ${pick.usageInfo.percentRemaining}%` : "";
      return {
        ok: true,
        mode: "auto",
        targets: [pick],
        text: `Smart Auto-Router → ${pick.label}${qStr}`,
      };
    }

    if (tokens.length > 0) {
      const matched = [];
      const seen = new Set();
      const bad = [];
      for (const t of tokens) {
        let hits = eligibleInGroup.filter(
          (a) => normalizeToken(a.poolHandle) === t.norm || normalizeToken(a.label) === t.norm
        );
        if (!hits.length) {
          hits = eligibleInGroup.filter((a) => {
            const nl = normalizeToken(a.label);
            const nh = normalizeToken(a.poolHandle);
            return (nh && (nh.startsWith(t.norm) || nh.includes(t.norm))) || (nl && (nl.startsWith(t.norm) || nl.includes(t.norm)));
          });
        }
        if (hits.length) {
          for (const h of hits) {
            if (!seen.has(h.id)) {
              seen.add(h.id);
              matched.push(h);
            }
          }
        } else {
          const inactive = allInGroup.find((a) => {
            const nl = normalizeToken(a.label);
            const nh = normalizeToken(a.poolHandle);
            return (nh && nh === t.norm) || (nl && (nl === t.norm || nl.startsWith(t.norm)));
          });
          bad.push(inactive ? `@${t.raw} (belum siap)` : `@${t.raw}`);
        }
      }
      if (bad.length) {
        return {
          ok: false,
          mode: "invalid",
          targets: [],
          text: `Mention tidak ditemukan / belum siap di grup: ${bad.join(", ")}`,
        };
      }
      return {
        ok: true,
        mode: "mention",
        targets: matched,
        text: `Kepada ${matched.map((a) => a.label).join(", ")} · ${matched.length} akun`,
      };
    }

    // Auto-route to 1 idle account with highest remaining quota (matches backend)
    const pick = pickBestAccountClient(eligibleInGroup);
    const qStr = typeof pick.usageInfo?.percentRemaining === "number" ? ` · kuota ${pick.usageInfo.percentRemaining}%` : "";
    return {
      ok: true,
      mode: "auto",
      targets: [pick],
      text: `Otomatis ke akun terbaik (${pick.label}${qStr})`,
    };
  }

  function highlightMessageText(rawText) {
    const escaped = esc(rawText);
    return escaped.replace(/(^|[\s(\[.,;:])(@[a-zA-Z0-9_-]+)/g, '$1<span class="mp-bubble-mention">$2</span>');
  }

  // ==================== STATE ====================
  let mpState = null;
  let isLoading = false;
  let isSubmitting = false;
  let activeTab = "pool"; // pool | longvideo | skills | vault | settings
  let selectedGroupId = "grp_default";
  let vaultKindFilter = "all";
  let selectedClipIds = new Set();
  let ffmpegStatus = null;

  // Session-only per-group drafts, attachments, autonomous toggle & unread tracking
  const draftsByGroup = Object.create(null);
  const skillByGroup = Object.create(null);
  const attachmentsByGroup = Object.create(null);
  const autonomousByGroup = Object.create(null);
  const lastSeenCountByGroup = Object.create(null);
  const unreadByGroup = Object.create(null);

  // @mention picker state
  let pickerOpen = false;
  let pickerStartIdx = -1;
  let pickerItems = [];
  let pickerActiveIdx = 0;

  // ==================== DIALOG HELPER ====================
  function openDialog({ title, bodyHtml, footHtml, onMount }) {
    const dlg = $("mpDialog");
    if (!dlg) return;
    dlg.innerHTML = `
      <div class="mp-dlg-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="mp-btn mp-btn-icon" id="mpDlgClose" aria-label="Tutup">&times;</button>
      </div>
      <div class="mp-dlg-body">${bodyHtml}</div>
      ${footHtml ? `<div class="mp-dlg-foot">${footHtml}</div>` : ""}
    `;
    if (dlg.open) dlg.close();
    dlg.showModal();
    $("mpDlgClose")?.addEventListener("click", () => dlg.close());
    dlg.onclick = (e) => {
      if (e.target === dlg) dlg.close();
    };
    if (typeof onMount === "function") onMount(dlg);
  }

  function closeDialog() {
    const dlg = $("mpDialog");
    if (dlg?.open) dlg.close();
  }

  // ==================== DATA LOADING ====================
  function syncUnreadCounters(nextState) {
    const msgsMap = nextState?.messagesByGroup || {};
    for (const g of nextState?.groups || []) {
      const count = (msgsMap[g.id] || []).length;
      if (lastSeenCountByGroup[g.id] === undefined) {
        lastSeenCountByGroup[g.id] = count;
        unreadByGroup[g.id] = 0;
      } else if (g.id === selectedGroupId && activeTab === "pool") {
        lastSeenCountByGroup[g.id] = count;
        unreadByGroup[g.id] = 0;
      } else if (count > lastSeenCountByGroup[g.id]) {
        unreadByGroup[g.id] = (unreadByGroup[g.id] || 0) + (count - lastSeenCountByGroup[g.id]);
        lastSeenCountByGroup[g.id] = count;
      }
    }
  }

  async function loadMusePool({ soft = false } = {}) {
    if (!mpState && !soft) {
      isLoading = true;
      renderLoadingShell();
    }
    const res = await mp.getState();
    isLoading = false;
    if (!res?.ok) {
      const root = $("musepoolRoot");
      if (root) {
        root.innerHTML = `<div class="mp-shell"><div class="mp-tab-scroll"><div class="mp-card"><p class="muted">${esc(res?.message || "Gagal memuat NexPool.")}</p></div></div></div>`;
      }
      return;
    }
    mpState = res;
    if (!mpState.groups.some((g) => g.id === selectedGroupId)) {
      selectedGroupId = mpState.groups[0]?.id || "grp_default";
    }
    syncUnreadCounters(mpState);
    updateSidebarBadge();

    // If soft refresh while on chat tab and user is typing, patch only dynamic zones without disturbing composer focus!
    if (soft && activeTab === "pool" && $("mpChatFeed") && $("mpChatInput")) {
      patchChatWorkspaceInPlace();
    } else {
      renderMusePool();
    }
  }

  function renderLoadingShell() {
    const root = $("musepoolRoot");
    if (!root) return;
    root.innerHTML = `
      <div class="mp-shell">
        <div class="mp-header">
          <div class="mp-head-left">
            <div class="mp-brand"><span class="mp-brand-mark">N</span><span>Nex<span class="mp-brand-accent">Pool</span></span></div>
          </div>
        </div>
        <div class="mp-tabs"></div>
        <div class="mp-body">
          <div class="mp-feed">
            <div class="mp-state-card">
              <div class="mp-typing"><span class="mp-typing-dots"><i></i><i></i><i></i></span></div>
              <h3>Memuat NexPool…</h3>
              <p>Menyiapkan daftar grup, akun Muse, dan riwayat percakapan lokal.</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function updateSidebarBadge() {
    const badge = $("navPoolCount");
    if (!badge || !mpState) return;
    const readyCount = (mpState.poolAccounts || []).filter((a) => a.poolEligible).length;
    badge.textContent = String(readyCount);
  }

  // ==================== MAIN SHELL RENDER ====================
  function renderMusePool() {
    const root = $("musepoolRoot");
    if (!root || !mpState) return;

    const poolAccounts = mpState.poolAccounts || [];
    const eligibleCount = poolAccounts.filter((a) => a.poolEligible).length;
    const mediaCount = (mpState.media || []).length;
    const totalUnreadOther = Object.entries(unreadByGroup).reduce(
      (sum, [gid, n]) => (gid === selectedGroupId ? sum : sum + (n || 0)),
      0
    );

    const tabs = [
      { id: "pool", label: "Grup Chat & Pool", badge: eligibleCount },
      { id: "longvideo", label: "Video Panjang", badge: selectedClipIds.size || "" },
      { id: "skills", label: "Soul Skill", badge: (mpState.skills || []).length },
      { id: "vault", label: "Media Vault", badge: mediaCount },
      { id: "settings", label: "Pengaturan", badge: "" },
    ];

    root.innerHTML = `
      <div class="mp-shell">
        <header class="mp-header">
          <div class="mp-head-left">
            <div class="mp-brand">
              <span class="mp-brand-mark" aria-hidden="true">N</span>
              <span>Nex<span class="mp-brand-accent">Pool</span></span>
            </div>
            <button type="button" class="mp-vps-pill ${mpState.proxyConnected ? "" : "is-off"}" id="mpVpsPill" title="Klik untuk membuka pengaturan Koneksi VPS">
              <span class="mp-vps-dot" aria-hidden="true"></span>
              <span>${mpState.proxyConnected ? "VPS terhubung" : "VPS terputus"}</span>
            </button>
          </div>
          <div class="mp-head-right">
            <button type="button" class="mp-btn" id="mpBtnPoolStatus">Status Pool</button>
            <button type="button" class="mp-btn mp-btn-icon" id="mpBtnHeaderMore" title="Menu opsi NexPool" aria-label="Menu opsi NexPool">&#8943;</button>
          </div>
        </header>

        <nav class="mp-tabs" role="tablist" aria-label="Menu NexPool">
          ${tabs
            .map(
              (t) => `
            <button type="button" class="mp-tab ${activeTab === t.id ? "is-active" : ""}" data-mp-tab="${t.id}" role="tab" aria-selected="${activeTab === t.id}">
              <span>${esc(t.label)}</span>
              ${t.badge !== "" ? `<span class="mp-tab-badge">${esc(String(t.badge))}</span>` : ""}
              ${t.id === "pool" && totalUnreadOther > 0 ? `<span class="mp-unread-pill">+${totalUnreadOther}</span>` : ""}
            </button>`
            )
            .join("")}
        </nav>

        <div class="mp-body" id="mpTabBody"></div>
      </div>
    `;

    $("mpVpsPill")?.addEventListener("click", () => {
      if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("connection");
    });
    $("mpBtnPoolStatus")?.addEventListener("click", openPoolStatusDialog);
    $("mpBtnHeaderMore")?.addEventListener("click", openHeaderOptionsDialog);

    root.querySelectorAll("[data-mp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.mpTab;
        if (activeTab === "pool") {
          unreadByGroup[selectedGroupId] = 0;
        }
        renderMusePool();
      });
    });

    if (activeTab === "pool") renderTabPool();
    else if (activeTab === "longvideo") renderTabLongVideo();
    else if (activeTab === "skills") renderTabSkills();
    else if (activeTab === "vault") renderTabVault();
    else if (activeTab === "settings") renderTabSettings();
  }

  // ==================== DIALOGS ====================
  function openPoolStatusDialog() {
    if (!mpState) return;
    const poolAccounts = mpState.poolAccounts || [];
    const eligibleCount = poolAccounts.filter((a) => a.poolEligible).length;
    const activeWorkerCount = (mpState.activeWorkers || []).length;
    const queuedCount = (mpState.jobs || []).filter((j) => j.status === "queued" || j.status === "running").length;
    const mediaCount = (mpState.media || []).length;

    openDialog({
      title: "Status Pool",
      bodyHtml: `
        <div class="mp-stat-grid">
          <div class="mp-stat-box"><span>Akun Siap di Pool</span><strong>${eligibleCount} / ${poolAccounts.length}</strong></div>
          <div class="mp-stat-box"><span>Worker Aktif</span><strong>${activeWorkerCount}</strong></div>
          <div class="mp-stat-box"><span>Antrean Render</span><strong>${queuedCount}</strong></div>
          <div class="mp-stat-box"><span>Video di Media Vault</span><strong>${mediaCount}</strong></div>
        </div>
        <div class="mp-row-meta">
          Status VPS: <strong>${mpState.proxyConnected ? "Terhubung (siap kirim pesan)" : "Terputus (hubungkan VPS dahulu)"}</strong>
        </div>
      `,
      footHtml: `
        <button type="button" class="mp-btn" id="mpDlgOpenVault">Buka Folder Vault</button>
        <button type="button" class="mp-btn mp-btn-primary" id="mpDlgRefresh">Muat Ulang</button>
      `,
      onMount: () => {
        $("mpDlgOpenVault")?.addEventListener("click", () => {
          void mp.openVaultFolder();
          closeDialog();
        });
        $("mpDlgRefresh")?.addEventListener("click", () => {
          closeDialog();
          void loadMusePool();
        });
      },
    });
  }

  function openHeaderOptionsDialog() {
    openDialog({
      title: "Opsi NexPool",
      bodyHtml: `
        <div class="mp-menu-list">
          <button type="button" class="mp-menu-item" id="mpOptRefresh"><span>Muat ulang status Pool</span><span>↻</span></button>
          <button type="button" class="mp-menu-item" id="mpOptVault"><span>Buka folder Media Vault</span><span>↗</span></button>
          <button type="button" class="mp-menu-item" id="mpOptVps"><span>Pengaturan Koneksi VPS</span><span>→</span></button>
          <button type="button" class="mp-menu-item is-danger" id="mpOptCloseAllMuse"><span>Tutup Semua Jendela Muse…</span><span>✕</span></button>
        </div>
      `,
      footHtml: `<button type="button" class="mp-btn" id="mpOptCancel">Tutup</button>`,
      onMount: () => {
        $("mpOptCancel")?.addEventListener("click", closeDialog);
        $("mpOptRefresh")?.addEventListener("click", () => {
          closeDialog();
          void loadMusePool();
        });
        $("mpOptVault")?.addEventListener("click", () => {
          closeDialog();
          void mp.openVaultFolder();
        });
        $("mpOptVps")?.addEventListener("click", () => {
          closeDialog();
          if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("connection");
        });
        $("mpOptCloseAllMuse")?.addEventListener("click", openConfirmCloseAllMuseDialog);
      },
    });
  }

  function openConfirmCloseAllMuseDialog() {
    const activeWorkers = (mpState?.activeWorkers || []).length;
    openDialog({
      title: "Tutup Semua Jendela Muse?",
      bodyHtml: `
        <p style="margin:0; font-size:13.5px; line-height:1.55;">
          Tindakan ini akan menutup seluruh jendela akun Muse yang sedang terbuka di latar belakang.
          ${activeWorkers > 0 ? `<br><br><strong>Perhatian:</strong> Saat ini ada <strong>${activeWorkers} worker aktif</strong> yang sedang memproses balasan atau render.` : ""}
        </p>
      `,
      footHtml: `
        <button type="button" class="mp-btn" id="mpConfirmCancel" autofocus>Batal</button>
        <button type="button" class="mp-btn mp-btn-danger" id="mpConfirmDo">Tutup Semua Muse</button>
      `,
      onMount: () => {
        $("mpConfirmCancel")?.addEventListener("click", closeDialog);
        $("mpConfirmDo")?.addEventListener("click", async () => {
          closeDialog();
          if (typeof api.closeAllMuseWindows === "function") {
            const r = await api.closeAllMuseWindows();
            notify(r?.message || "Semua jendela Muse ditutup.");
          }
          void loadMusePool();
        });
      },
    });
  }

  function openConfirmClearChatDialog(activeGroup) {
    const msgCount = ((mpState?.messagesByGroup && mpState.messagesByGroup[activeGroup.id]) || []).length;
    openDialog({
      title: `Bersihkan chat "${activeGroup.name}"?`,
      bodyHtml: `
        <p style="margin:0; font-size:13.5px; line-height:1.55;">
          Riwayat <strong>${msgCount} pesan</strong> di grup <strong>${esc(activeGroup.name)}</strong> akan dihapus secara lokal.
          Grup lain, daftar akun, dan video di Media Vault tidak ikut terhapus.
        </p>
      `,
      footHtml: `
        <button type="button" class="mp-btn" id="mpClearCancel" autofocus>Batal</button>
        <button type="button" class="mp-btn mp-btn-danger" id="mpClearConfirm">Hapus riwayat grup ini</button>
      `,
      onMount: () => {
        $("mpClearCancel")?.addEventListener("click", closeDialog);
        $("mpClearConfirm")?.addEventListener("click", async () => {
          closeDialog();
          await mp.clearChat(activeGroup.id);
          lastSeenCountByGroup[activeGroup.id] = 0;
          unreadByGroup[activeGroup.id] = 0;
          notify(`Riwayat chat "${activeGroup.name}" dibersihkan.`);
          void loadMusePool();
        });
      },
    });
  }

  function openManageMembersDialog() {
    if (!mpState) return;
    const allAccounts = mpState.poolAccounts || [];
    const groups = mpState.groups || [];
    const skills = mpState.skills || [];

    const rowsHtml = allAccounts.length
      ? allAccounts
          .map((acc) => {
            const grpOpts = groups
              .map((g) => `<option value="${esc(g.id)}" ${acc.poolGroupId === g.id ? "selected" : ""}>${esc(g.name)}</option>`)
              .join("");
            const skillOpts = [`<option value="">Tanpa peran khusus</option>`]
              .concat(skills.map((s) => `<option value="${esc(s.id)}" ${acc.poolSkillId === s.id ? "selected" : ""}>${esc(s.name)}</option>`))
              .join("");
            return `
          <div class="mp-manage-row">
            <div class="mp-manage-top">
              <span class="mp-avatar is-sm">
                <img src="${esc(resolveTechAvatarSrc(acc.avatar, acc.id || acc.label))}" alt="" />
                <span class="mp-avatar-dot ${acc.poolEligible ? "is-ready" : ""}"></span>
              </span>
              <div style="flex:1; min-width:0;">
                <strong style="font-size:13px; display:block;">${esc(acc.label)}</strong>
                <span class="mp-row-meta">${acc.status === "ready" ? "Status: Siap Pakai" : `Status: ${esc(acc.status || "draft")} (ubah di Kelola Akun)`}</span>
              </div>
              <label class="mp-check-chip">
                <input type="checkbox" class="mp-dlg-toggle" data-id="${esc(acc.id)}" ${acc.poolEnabled ? "checked" : ""} />
                <span>Aktif</span>
              </label>
            </div>
            <div class="mp-manage-controls">
              <select class="mp-select mp-dlg-group" data-id="${esc(acc.id)}" aria-label="Grup untuk ${esc(acc.label)}">${grpOpts}</select>
              <select class="mp-select mp-dlg-skill" data-id="${esc(acc.id)}" aria-label="Soul Skill untuk ${esc(acc.label)}">${skillOpts}</select>
            </div>
            <div style="display:grid; grid-template-columns:130px 1fr; gap:8px; margin-top:8px;">
              <input type="text" class="input mp-dlg-handle" data-id="${esc(acc.id)}" value="${esc(acc.poolHandle || "")}" placeholder="@handle (opsional)" style="font-size:12px; padding:6px 9px;" title="Alias panggilan singkat, misal: editor atau sutradara" />
              <input type="text" class="input mp-dlg-memory" data-id="${esc(acc.id)}" value="${esc(acc.poolMemoryNotes || "")}" placeholder="Memori tetap karyawan (gaya bahasa, format, preferensi)..." style="font-size:12px; padding:6px 9px;" title="Catatan memori yang otomatis disisipkan di setiap tugas akun ini" />
            </div>
          </div>`;
          })
          .join("")
      : `<div class="mp-empty">Belum ada akun Muse. Tambahkan akun terlebih dahulu di menu <strong>Kelola Akun</strong>.</div>`;

    openDialog({
      title: "Kelola Anggota & Peran Grup",
      bodyHtml: rowsHtml,
      footHtml: `
        <button type="button" class="mp-btn" id="mpDlgGoAccounts">Buka Kelola Akun</button>
        <button type="button" class="mp-btn mp-btn-primary" id="mpDlgDone">Selesai</button>
      `,
      onMount: (dlg) => {
        $("mpDlgDone")?.addEventListener("click", closeDialog);
        $("mpDlgGoAccounts")?.addEventListener("click", () => {
          closeDialog();
          if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("accounts");
        });
        dlg.querySelectorAll(".mp-dlg-toggle").forEach((chk) => {
          chk.addEventListener("change", async () => {
            await mp.setPoolMember(chk.dataset.id, { enabled: chk.checked });
            notify(chk.checked ? "Akun diaktifkan di NexPool." : "Akun dinonaktifkan dari NexPool.");
            await loadMusePool({ soft: true });
          });
        });
        dlg.querySelectorAll(".mp-dlg-group").forEach((sel) => {
          sel.addEventListener("change", async () => {
            await mp.setPoolMember(sel.dataset.id, { groupId: sel.value });
            notify("Grup akun diperbarui.");
            await loadMusePool({ soft: true });
          });
        });
        dlg.querySelectorAll(".mp-dlg-skill").forEach((sel) => {
          sel.addEventListener("change", async () => {
            await mp.setPoolMember(sel.dataset.id, { skillId: sel.value });
            notify("Soul Skill akun diperbarui.");
            await loadMusePool({ soft: true });
          });
        });
        dlg.querySelectorAll(".mp-dlg-handle").forEach((inp) => {
          inp.addEventListener("change", async () => {
            const clean = String(inp.value || "").trim().replace(/^@+/, "");
            inp.value = clean;
            await mp.setPoolMember(inp.dataset.id, { handle: clean });
            notify(clean ? `Handle @${clean} disimpan.` : "Handle akun dihapus.");
            await loadMusePool({ soft: true });
          });
        });
        dlg.querySelectorAll(".mp-dlg-memory").forEach((inp) => {
          inp.addEventListener("change", async () => {
            await mp.setPoolMember(inp.dataset.id, { memoryNotes: String(inp.value || "").trim() });
            notify("Memori karyawan disimpan.");
            await loadMusePool({ soft: true });
          });
        });
      },
    });
  }

  function openMobileGroupSheet() {
    if (!mpState) return;
    const groups = mpState.groups || [];
    const activeGroup = groups.find((g) => g.id === selectedGroupId) || groups[0] || { id: "grp_default", name: "Muse Group Utama" };
    const allInGroup = (mpState.poolAccounts || []).filter((a) => a.poolGroupId === activeGroup.id);
    const busyIds = new Set((mpState.activeWorkers || []).map((w) => w.accountId));

    const groupOpts = groups
      .map((g) => {
        const u = unreadByGroup[g.id] || 0;
        return `<option value="${esc(g.id)}" ${g.id === activeGroup.id ? "selected" : ""}>${esc(g.name)}${u > 0 ? ` (${u} baru)` : ""}</option>`;
      })
      .join("");

    openDialog({
      title: "Grup & Anggota",
      bodyHtml: `
        <div class="mp-rail-group-row">
          <select id="mpSheetGroup" class="mp-select">${groupOpts}</select>
          <button type="button" class="mp-btn mp-btn-sm" id="mpSheetNewGroup">+ Grup</button>
        </div>
        <div class="mp-list" style="margin-top:4px;">
          ${renderMemberListHtml(allInGroup, busyIds)}
        </div>
      `,
      footHtml: `
        <button type="button" class="mp-btn" id="mpSheetManage">Kelola anggota</button>
        <button type="button" class="mp-btn mp-btn-primary" id="mpSheetClose">Tutup</button>
      `,
      onMount: (dlg) => {
        $("mpSheetClose")?.addEventListener("click", closeDialog);
        $("mpSheetManage")?.addEventListener("click", openManageMembersDialog);
        $("mpSheetGroup")?.addEventListener("change", (e) => {
          selectedGroupId = e.target.value;
          unreadByGroup[selectedGroupId] = 0;
          closeDialog();
          renderMusePool();
        });
        $("mpSheetNewGroup")?.addEventListener("click", () => {
          closeDialog();
          void handleCreateGroup();
        });
        dlg.querySelectorAll(".mp-member").forEach((btn) => {
          btn.addEventListener("click", () => {
            const tag = btn.dataset.mention;
            closeDialog();
            if (tag) insertMentionAtCursor(tag);
            else openManageMembersDialog();
          });
        });
      },
    });
  }

  function openChatMenuDialog(activeGroup) {
    openDialog({
      title: `Opsi — ${activeGroup.name}`,
      bodyHtml: `
        <div class="mp-menu-list">
          <button type="button" class="mp-menu-item" id="mpMenuMembers"><span>Grup &amp; kelola anggota</span><span>→</span></button>
          <button type="button" class="mp-menu-item" id="mpMenuStatus"><span>Status Pool &amp; Media Vault</span><span>→</span></button>
          <button type="button" class="mp-menu-item" id="mpMenuExamples"><span>Contoh pesan (isi ke draf)</span><span>→</span></button>
          <button type="button" class="mp-menu-item is-danger" id="mpMenuClear"><span>Bersihkan chat grup ini…</span><span>✕</span></button>
        </div>
      `,
      footHtml: `<button type="button" class="mp-btn" id="mpMenuClose">Tutup</button>`,
      onMount: () => {
        $("mpMenuClose")?.addEventListener("click", closeDialog);
        $("mpMenuMembers")?.addEventListener("click", openManageMembersDialog);
        $("mpMenuStatus")?.addEventListener("click", openPoolStatusDialog);
        $("mpMenuExamples")?.addEventListener("click", openExamplesDialog);
        $("mpMenuClear")?.addEventListener("click", () => openConfirmClearChatDialog(activeGroup));
      },
    });
  }

  function openExamplesDialog() {
    const examples = getStarterExamples();
    openDialog({
      title: "Contoh Pesan (Isi ke Draf)",
      bodyHtml: `
        <p class="mp-row-meta" style="margin:0;">Klik salah satu contoh untuk mengisi kolom pesan tanpa langsung mengirim.</p>
        <div class="mp-examples">
          ${examples
            .map(
              (ex) => `
            <button type="button" class="mp-example-btn mp-dlg-example" data-prompt="${esc(ex.prompt)}">
              <span>${esc(ex.label)}</span>
              <span class="mp-example-tag">${esc(ex.tag)}</span>
            </button>`
            )
            .join("")}
        </div>
      `,
      footHtml: `<button type="button" class="mp-btn" id="mpExClose">Tutup</button>`,
      onMount: (dlg) => {
        $("mpExClose")?.addEventListener("click", closeDialog);
        dlg.querySelectorAll(".mp-dlg-example").forEach((b) => {
          b.addEventListener("click", () => {
            closeDialog();
            fillDraftText(b.dataset.prompt || "");
          });
        });
      },
    });
  }

  function getStarterExamples() {
    return [
      {
        tag: "Perkenalan",
        label: "@semua Halo, perkenalkan diri kalian singkat dalam 1 kalimat!",
        prompt: "@semua Halo, perkenalkan diri kalian singkat dalam 1 kalimat!",
      },
      {
        tag: "Ide konten",
        label: "@semua Berikan 3 ide hook konten pendek untuk promosi produk digital.",
        prompt: "@semua Berikan 3 ide hook konten pendek untuk promosi produk digital.",
      },
      {
        tag: "Buat video",
        label: "Buatkan video sinematik 5 detik tentang ruang kerja modern yang rapi dan futuristik.",
        prompt: "Buatkan video sinematik 5 detik tentang ruang kerja modern yang rapi dan futuristik.",
      },
    ];
  }

  async function handleCreateGroup() {
    const name = typeof window.openInputModal === "function"
      ? await window.openInputModal({
          title: "Buat Grup NexPool Baru",
          desc: "Kelompokkan akun Muse berdasarkan proyek, peran, atau gaya konten.",
          label: "Nama Grup",
          placeholder: "Contoh: Tim Konten & Video",
          submitText: "Buat Grup",
        })
      : prompt("Nama grup NexPool baru:");
    if (!name) return;
    const r = await mp.createGroup(name, "");
    notify(r.ok ? `Grup "${r.group.name}" dibuat.` : r.message);
    if (r.ok) {
      selectedGroupId = r.group.id;
      void loadMusePool();
    }
  }

  // ==================== TAB 1: GRUP CHAT & POOL ====================
  function renderMemberListHtml(groupAccounts, busyIds) {
    if (!groupAccounts.length) {
      return `<div class="mp-empty" style="padding:14px;">Belum ada anggota di grup ini. Klik <strong>Kelola anggota</strong> untuk menambahkan akun.</div>`;
    }
    return groupAccounts
      .map((acc) => {
        const isBusy = busyIds.has(acc.id);
        const dotCls = isBusy ? "is-busy" : acc.poolEligible ? "is-ready" : "";
        const subCls = isBusy ? "is-busy" : acc.poolEligible ? "is-ready" : "";
        const statusText = isBusy
          ? "Sedang merespons…"
          : acc.poolEligible
            ? "Siap di grup"
            : acc.status !== "ready"
              ? `Belum siap (${acc.status || "draft"})`
              : "Nonaktif di pool";
        const tag = acc.poolEligible
          ? acc.poolHandle
            ? `@${String(acc.poolHandle).replace(/^@+/, "")}`
            : mentionTagFor(acc.label)
          : "";
        return `
          <button type="button" class="mp-member ${acc.poolEligible ? "" : "is-dim"}" data-id="${esc(acc.id)}" data-mention="${esc(tag)}" title="${tag ? `Sisipkan ${tag} ke pesan` : "Klik untuk kelola anggota"}">
            <span class="mp-avatar">
              <img src="${esc(resolveTechAvatarSrc(acc.avatar, acc.id || acc.label))}" alt="" />
              <span class="mp-avatar-dot ${dotCls}"></span>
            </span>
            <span class="mp-member-info">
              <span class="mp-member-name">${esc(acc.label)}</span>
              <span class="mp-member-sub ${subCls}">${esc(statusText)}</span>
            </span>
            ${tag ? `<span class="mp-member-at">${esc(tag)}</span>` : ""}
          </button>`;
      })
      .join("");
  }

  function renderFeedContentHtml(activeGroup, allAccounts, groupAccounts, eligibleInGroup, messages, skills) {
    // 1. No accounts at all
    if (!allAccounts.length) {
      return `
        <div class="mp-state-card">
          <div class="mp-state-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
          </div>
          <h3>Tambahkan akun pertama</h3>
          <p>Belum ada akun Muse di aplikasi. Tambahkan minimal satu akun lalu ubah statusnya menjadi <strong>Siap Pakai</strong>.</p>
          <button type="button" class="mp-btn mp-btn-primary mp-go-accounts">Buka Kelola Akun</button>
        </div>`;
    }

    // 2. Existing messages (even if VPS disconnected — history stays readable!)
    if (messages.length > 0) {
      return messages
        .map((m) => {
          const isUser = m.senderType === "user";
          const isErr = m.status === "error";
          const isThinking = m.status === "thinking";
          const skillObj = m.skillId ? skills.find((s) => s.id === m.skillId) : null;
          const videoHtml = m.mediaPath
            ? `<div class="mp-bubble-video">
                 <video src="${esc(toFileUrl(m.mediaPath))}" controls preload="metadata"></video>
                 <div class="mp-bubble-video-bar">
                   <button type="button" class="mp-btn mp-btn-sm mp-chat-stitch" data-media-id="${esc(m.mediaId || "")}">+ Video Panjang</button>
                   <button type="button" class="mp-btn mp-btn-sm mp-reveal-video" data-path="${esc(m.mediaPath)}">Buka Folder</button>
                 </div>
               </div>`
            : "";
          const retryHtml = !isUser && isErr && m.senderId
            ? `<button type="button" class="mp-btn mp-btn-sm mp-retry-one" data-msg-id="${esc(m.id)}" data-account-id="${esc(m.senderId)}" data-skill-id="${esc(m.skillId || "")}" data-prompt="${esc(m.originalPrompt || "")}">Coba ulang ${esc(m.senderName)}</button>`
            : "";

          const liveSenderAcc = !isUser && m.senderId ? allAccounts.find((a) => a.id === m.senderId) : null;
          const liveAvatarVal = liveSenderAcc && liveSenderAcc.avatar !== undefined ? liveSenderAcc.avatar : m.senderAvatar;
          const liveSenderName = liveSenderAcc?.label || m.senderName;

          return `
            <div class="mp-msg ${isUser ? "is-user" : "is-muse"} ${isErr ? "is-error" : ""}">
              ${
                !isUser
                  ? `<button type="button" class="mp-avatar is-sm mp-open-private-muse" data-account-id="${esc(m.senderId)}" title="Buka browser private ${esc(liveSenderName)}">
                       <img src="${esc(resolveTechAvatarSrc(liveAvatarVal))}" alt="${esc(liveSenderName)}" />
                       <span class="mp-avatar-dot ${isThinking ? "is-busy" : isErr ? "is-err" : "is-ready"}"></span>
                     </button>`
                  : ""
              }
              <div class="mp-bubble">
                ${
                  !isUser
                    ? `<div class="mp-bubble-head">
                         <button type="button" class="mp-bubble-sender mp-open-private-muse" data-account-id="${esc(m.senderId)}" title="Buka browser private ${esc(liveSenderName)}">${esc(liveSenderName)}</button>
                         ${skillObj ? `<span class="mp-bubble-skill">${esc(skillObj.name)}</span>` : ""}
                       </div>`
                    : ""
                }
                ${
                  isThinking
                    ? `<div class="mp-typing"><span class="mp-typing-dots"><i></i><i></i><i></i></span><span>${esc(m.text || "Sedang merespons…")}</span></div>`
                    : `<div class="mp-bubble-text">${highlightMessageText(m.text)}</div>`
                }
                ${videoHtml}
                <div class="mp-bubble-foot">
                  ${retryHtml}
                  <span class="mp-bubble-time">${esc(formatTime(m.updatedAt || m.createdAt))}</span>
                </div>
              </div>
            </div>`;
        })
        .join("");
    }

    // 3. Empty chat + Group has 0 members
    if (!groupAccounts.length) {
      return `
        <div class="mp-state-card">
          <div class="mp-state-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </div>
          <h3>Pilih anggota grup</h3>
          <p>Grup <strong>${esc(activeGroup.name)}</strong> belum memiliki anggota. Pindahkan akun Muse ke grup ini untuk mulai mengobrol.</p>
          <button type="button" class="mp-btn mp-btn-primary mp-open-manage">Kelola anggota</button>
        </div>`;
    }

    // 4. Empty chat + Group has members, but none are ready/enabled
    if (!eligibleInGroup.length) {
      return `
        <div class="mp-state-card">
          <div class="mp-state-icon is-warn" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <h3>Anggota grup belum siap</h3>
          <p>Ada ${groupAccounts.length} akun di grup ini, tetapi belum ada yang berstatus <strong>Siap Pakai</strong> &amp; aktif di Pool.</p>
          <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
            <button type="button" class="mp-btn mp-btn-primary mp-open-manage">Kelola anggota</button>
            <button type="button" class="mp-btn mp-go-accounts">Buka Kelola Akun</button>
          </div>
        </div>`;
    }

    // 5. Empty chat + VPS disconnected
    if (!mpState.proxyConnected) {
      return `
        <div class="mp-state-card">
          <div class="mp-state-icon is-warn" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </div>
          <h3>Hubungkan VPS untuk mengobrol</h3>
          <p>Koneksi proxy VPS belum aktif. Anda tetap bisa menulis draf pesan di bawah, lalu kirim setelah VPS terhubung.</p>
          <button type="button" class="mp-btn mp-btn-primary mp-go-vps">Buka Koneksi VPS</button>
        </div>`;
    }

    // 6. Ready & empty chat
    const examples = getStarterExamples();
    return `
      <div class="mp-state-card">
        <div class="mp-state-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </div>
        <h3>Mulai obrolan grup</h3>
        <p>Panggil satu akun dengan <code>@handle</code>, beberapa akun sekaligus, atau <code>@semua</code>. Klik contoh di bawah untuk mengisi kolom pesan:</p>
        <div class="mp-examples">
          ${examples
            .map(
              (ex) => `
            <button type="button" class="mp-example-btn mp-starter-btn" data-prompt="${esc(ex.prompt)}">
              <span>${esc(ex.label)}</span>
              <span class="mp-example-tag">${esc(ex.tag)}</span>
            </button>`
            )
            .join("")}
        </div>
      </div>`;
  }

  function renderTabPool() {
    const body = $("mpTabBody");
    if (!body || !mpState) return;

    const groups = mpState.groups || [];
    const skills = mpState.skills || [];
    const allAccounts = mpState.poolAccounts || [];
    const activeGroup = groups.find((g) => g.id === selectedGroupId) || groups[0] || { id: "grp_default", name: "Muse Group Utama" };
    selectedGroupId = activeGroup.id;
    unreadByGroup[activeGroup.id] = 0;

    const groupAccounts = allAccounts.filter((a) => a.poolGroupId === activeGroup.id);
    const eligibleInGroup = groupAccounts.filter((a) => a.poolEligible);
    const messages = (mpState.messagesByGroup && mpState.messagesByGroup[activeGroup.id]) || [];
    const busyIds = new Set((mpState.activeWorkers || []).map((w) => w.accountId));
    const draftText = draftsByGroup[activeGroup.id] || "";
    const draftSkill = skillByGroup[activeGroup.id] || "";

    const otherUnreadTotal = Object.entries(unreadByGroup).reduce(
      (sum, [gid, n]) => (gid === activeGroup.id ? sum : sum + (n || 0)),
      0
    );

    const groupOpts = groups
      .map((g) => {
        const u = unreadByGroup[g.id] || 0;
        return `<option value="${esc(g.id)}" ${g.id === activeGroup.id ? "selected" : ""}>${esc(g.name)}${u > 0 ? ` (${u} baru)` : ""}</option>`;
      })
      .join("");

    const skillOpts = [`<option value="">Soul Skill otomatis per akun</option>`]
      .concat(skills.map((s) => `<option value="${esc(s.id)}" ${draftSkill === s.id ? "selected" : ""}>${esc(s.name)}</option>`))
      .join("");

    const showDisconnectedBanner = !mpState.proxyConnected && messages.length > 0;

    body.innerHTML = `
      <div class="mp-desk">
        <aside class="mp-rail" aria-label="Grup dan anggota">
          <div class="mp-rail-head">
            <div class="mp-rail-group-row">
              <select id="mpFilterGroup" class="mp-select" aria-label="Pilih grup">${groupOpts}</select>
              <button type="button" class="mp-btn mp-btn-sm" id="mpBtnNewGroup" title="Buat grup baru">+ Grup</button>
            </div>
            <div class="mp-rail-meta">
              <span id="mpRailCount">${eligibleInGroup.length} dari ${groupAccounts.length} akun siap</span>
              ${otherUnreadTotal > 0 ? `<span class="mp-unread-pill">${otherUnreadTotal} baru</span>` : ""}
            </div>
          </div>
          <div class="mp-members" id="mpMembersList">
            ${renderMemberListHtml(groupAccounts, busyIds)}
          </div>
          <div class="mp-rail-foot">
            <button type="button" class="mp-btn mp-btn-sm" id="mpBtnManageMembers">Kelola anggota</button>
          </div>
        </aside>

        <section class="mp-chat" aria-label="Ruang obrolan grup">
          <div class="mp-chat-head">
            <div class="mp-chat-title-wrap">
              <strong class="mp-chat-title" id="mpChatTitle">${esc(activeGroup.name)}</strong>
              <span class="mp-chat-sub" id="mpChatSub">${
                eligibleInGroup.length
                  ? `${eligibleInGroup.length} akun siap · ${eligibleInGroup.slice(0, 3).map((a) => a.label).join(", ")}${eligibleInGroup.length > 3 ? ` +${eligibleInGroup.length - 3}` : ""}`
                  : "Belum ada akun siap di grup ini"
              }</span>
            </div>
            <div class="mp-chat-actions">
              <button type="button" class="mp-btn mp-btn-sm mp-btn-groups-mobile" id="mpBtnGroupsMobile">Grup (${eligibleInGroup.length})</button>
              <button type="button" class="mp-btn mp-btn-icon" id="mpBtnChatMenu" title="Opsi obrolan" aria-label="Opsi obrolan">&#8943;</button>
            </div>
          </div>

          <div class="mp-feed-wrap">
            ${
              showDisconnectedBanner
                ? `<div class="mp-inline-banner" id="mpVpsWarnBanner">
                     <span>VPS terputus — riwayat &amp; draf tetap aman, hubungkan VPS untuk mengirim pesan baru.</span>
                     <button type="button" class="mp-btn mp-btn-sm mp-go-vps">Hubungkan VPS</button>
                   </div>`
                : ""
            }
            <div class="mp-feed" id="mpChatFeed" role="log" aria-live="polite">
              ${renderFeedContentHtml(activeGroup, allAccounts, groupAccounts, eligibleInGroup, messages, skills)}
            </div>
            <button type="button" class="mp-jump-latest hidden" id="mpJumpLatest">Pesan terbaru ↓</button>
          </div>

          <form class="mp-composer" id="mpChatForm" autocomplete="off">
            <div class="mp-picker hidden" id="mpPicker" role="listbox" aria-label="Pilih akun untuk disebut"></div>

            <div class="mp-composer-tools">
              <button type="button" class="mp-chip" id="mpChipAuto" title="Pilih otomatis akun idle dengan sisa kuota tertinggi">@auto</button>
              <button type="button" class="mp-chip" id="mpChipAll">@semua</button>
              <button type="button" class="mp-chip" id="mpChipPick">@ Pilih akun</button>
              <button type="button" class="mp-chip" id="mpBtnAttachRef" title="Lampirkan foto atau file referensi ke composer Muse">📎 Referensi</button>
              <label class="mp-chip" style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; user-select:none;" title="Mode Otonom: pilih otomatis tombol opsi lanjutan dari Muse hingga selesai (maks 4 putaran)">
                <input type="checkbox" id="mpChatAutoOpt" ${autonomousByGroup[activeGroup.id] ? "checked" : ""} style="margin:0; width:13px; height:13px;" />
                <span>Otonom</span>
              </label>
              <select id="mpChatSkill" class="mp-skill-select" aria-label="Soul Skill untuk pesan ini">${skillOpts}</select>
            </div>

            <div id="mpAttachStrip" style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px; ${(attachmentsByGroup[activeGroup.id] || []).length ? "" : "display:none;"}"></div>

            <div class="mp-composer-box">
              <textarea
                id="mpChatInput"
                class="mp-input"
                rows="1"
                placeholder="Tulis pesan atau ketik @ untuk memilih akun…"
              >${esc(draftText)}</textarea>
              <button type="submit" class="mp-send-btn" id="mpSendBtn">Kirim</button>
            </div>

            <div class="mp-composer-foot">
              <span id="mpTargetPreview" class="mp-target-preview"></span>
              <span class="mp-hint-kbd">Enter kirim · Shift+Enter baris baru</span>
            </div>
          </form>
        </section>
      </div>
    `;

    bindChatWorkspaceEvents(activeGroup);
    renderAttachmentStrip();
    autoResizeComposer();
    refreshComposerState();

    const feed = $("mpChatFeed");
    if (feed) {
      feed.scrollTop = feed.scrollHeight;
    }
  }

  function patchChatWorkspaceInPlace() {
    if (!mpState) return;
    const groups = mpState.groups || [];
    const skills = mpState.skills || [];
    const allAccounts = mpState.poolAccounts || [];
    const activeGroup = groups.find((g) => g.id === selectedGroupId) || groups[0] || { id: "grp_default", name: "Muse Group Utama" };
    const groupAccounts = allAccounts.filter((a) => a.poolGroupId === activeGroup.id);
    const eligibleInGroup = groupAccounts.filter((a) => a.poolEligible);
    const messages = (mpState.messagesByGroup && mpState.messagesByGroup[activeGroup.id]) || [];
    const busyIds = new Set((mpState.activeWorkers || []).map((w) => w.accountId));

    // Update header VPS pill
    const pill = $("mpVpsPill");
    if (pill) {
      pill.classList.toggle("is-off", !mpState.proxyConnected);
      pill.innerHTML = `<span class="mp-vps-dot" aria-hidden="true"></span><span>${mpState.proxyConnected ? "VPS terhubung" : "VPS terputus"}</span>`;
    }

    // Update members list
    const memEl = $("mpMembersList");
    if (memEl) {
      memEl.innerHTML = renderMemberListHtml(groupAccounts, busyIds);
      bindMemberListEvents(memEl);
    }
    const cntEl = $("mpRailCount");
    if (cntEl) cntEl.textContent = `${eligibleInGroup.length} dari ${groupAccounts.length} akun siap`;

    // Update chat sub
    const subEl = $("mpChatSub");
    if (subEl) {
      subEl.textContent = eligibleInGroup.length
        ? `${eligibleInGroup.length} akun siap · ${eligibleInGroup.slice(0, 3).map((a) => a.label).join(", ")}${eligibleInGroup.length > 3 ? ` +${eligibleInGroup.length - 3}` : ""}`
        : "Belum ada akun siap di grup ini";
    }

    // Update feed preserving user scroll position if reading older messages
    const feed = $("mpChatFeed");
    if (feed) {
      const wasNearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
      const prevTop = feed.scrollTop;
      feed.innerHTML = renderFeedContentHtml(activeGroup, allAccounts, groupAccounts, eligibleInGroup, messages, skills);
      bindFeedActionEvents(feed, activeGroup);
      if (wasNearBottom) {
        feed.scrollTop = feed.scrollHeight;
        $("mpJumpLatest")?.classList.add("hidden");
      } else {
        feed.scrollTop = prevTop;
        $("mpJumpLatest")?.classList.remove("hidden");
      }
    }

    refreshComposerState();
  }

  function autoResizeComposer() {
    const ta = $("mpChatInput");
    if (!ta) return;
    ta.style.height = "auto";
    const nextH = Math.min(ta.scrollHeight, 112);
    ta.style.height = `${Math.max(nextH, 28)}px`;
  }

  function refreshComposerState() {
    const ta = $("mpChatInput");
    const btn = $("mpSendBtn");
    const prev = $("mpTargetPreview");
    if (!ta || !btn || !prev || !mpState) return;

    const allAccounts = mpState.poolAccounts || [];
    const groupAccounts = allAccounts.filter((a) => a.poolGroupId === selectedGroupId);
    const eligibleInGroup = groupAccounts.filter((a) => a.poolEligible);
    const val = ta.value;
    const trimmed = val.trim();

    const p = previewTargetsForText(val, eligibleInGroup, groupAccounts);

    prev.classList.remove("is-error", "is-ok");
    if (!mpState.proxyConnected) {
      prev.textContent = "VPS terputus — draf tetap tersimpan, hubungkan VPS untuk mengirim";
      prev.classList.add("is-error");
      btn.disabled = true;
      return;
    }

    prev.textContent = p.text;
    if (!p.ok) {
      prev.classList.add("is-error");
    } else if (trimmed) {
      prev.classList.add("is-ok");
    }

    btn.disabled = isSubmitting || !trimmed || !p.ok || !eligibleInGroup.length;
  }

  function fillDraftText(promptText) {
    const ta = $("mpChatInput");
    if (!ta) return;
    ta.value = promptText;
    draftsByGroup[selectedGroupId] = promptText;
    autoResizeComposer();
    refreshComposerState();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function insertMentionAtCursor(tag) {
    const ta = $("mpChatInput");
    if (!ta || !tag) return;
    const val = ta.value;
    const start = ta.selectionStart ?? val.length;
    const end = ta.selectionEnd ?? val.length;
    const before = val.slice(0, start);
    const after = val.slice(end);
    const needSpaceBefore = before.length > 0 && !/\s$/.test(before);
    const insert = `${needSpaceBefore ? " " : ""}${tag} `;
    ta.value = before + insert + after;
    const nextPos = before.length + insert.length;
    draftsByGroup[selectedGroupId] = ta.value;
    autoResizeComposer();
    refreshComposerState();
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
  }

  // ==================== INTERACTIVE @MENTION PICKER ====================
  function getPickerCandidates(query) {
    if (!mpState) return [];
    const eligible = (mpState.poolAccounts || []).filter(
      (a) => a.poolGroupId === selectedGroupId && a.poolEligible
    );
    const q = normalizeToken(query);
    const items = [];
    if (eligible.length > 0 && (!q || "auto".includes(q) || "otomatis".includes(q))) {
      const best = pickBestAccountClient(eligible);
      const qStr = typeof best?.usageInfo?.percentRemaining === "number" ? ` · kuota ${best.usageInfo.percentRemaining}%` : "";
      items.push({
        kind: "auto",
        tag: "@auto",
        label: "Pilih Akun Terbaik",
        meta: best ? `Otomatis ke ${best.label}${qStr}` : "Akun idle kuota tertinggi",
        avatar: "",
      });
    }
    if (eligible.length > 0 && (!q || "semua".includes(q) || "all".includes(q))) {
      items.push({
        kind: "all",
        tag: "@semua",
        label: "Semua akun siap",
        meta: `${eligible.length} akun di grup ini`,
        avatar: "",
      });
    }
    for (const acc of eligible) {
      const tag = acc.poolHandle ? `@${String(acc.poolHandle).replace(/^@+/, "")}` : mentionTagFor(acc.label);
      const norm = normalizeToken(acc.label);
      const normHandle = normalizeToken(acc.poolHandle);
      if (!q || norm.includes(q) || (normHandle && normHandle.includes(q)) || normalizeToken(tag).includes(q)) {
        const qMeta = typeof acc.usageInfo?.percentRemaining === "number" ? `Kuota ${acc.usageInfo.percentRemaining}%` : "Siap di grup";
        items.push({
          kind: "account",
          id: acc.id,
          tag,
          label: acc.label,
          meta: qMeta,
          avatar: resolveTechAvatarSrc(acc.avatar, acc.id || acc.label),
        });
      }
    }
    return items;
  }

  function renderPicker() {
    const el = $("mpPicker");
    if (!el) return;
    if (!pickerOpen || !pickerItems.length) {
      el.classList.add("hidden");
      el.innerHTML = "";
      return;
    }
    el.classList.remove("hidden");
    el.innerHTML = pickerItems
      .map(
        (it, idx) => `
      <button type="button" class="mp-picker-item ${idx === pickerActiveIdx ? "is-active" : ""}" data-idx="${idx}" role="option" aria-selected="${idx === pickerActiveIdx}">
        ${
          it.avatar
            ? `<span class="mp-avatar is-sm"><img src="${esc(it.avatar)}" alt="" /></span>`
            : `<span class="mp-brand-mark" style="width:32px; height:32px; border-radius:50%;">@</span>`
        }
        <span style="min-width:0; flex:1;">
          <span class="mp-picker-handle" style="display:block;">${esc(it.tag)}</span>
          <span class="mp-picker-meta">${esc(it.label)} · ${esc(it.meta)}</span>
        </span>
      </button>`
      )
      .join("");

    el.querySelectorAll(".mp-picker-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applyPickerSelection(Number(btn.dataset.idx));
      });
    });
  }

  function closePicker() {
    pickerOpen = false;
    pickerStartIdx = -1;
    pickerItems = [];
    pickerActiveIdx = 0;
    const el = $("mpPicker");
    if (el) {
      el.classList.add("hidden");
      el.innerHTML = "";
    }
  }

  function detectMentionTrigger() {
    const ta = $("mpChatInput");
    if (!ta) return;
    const pos = ta.selectionStart ?? ta.value.length;
    const before = ta.value.slice(0, pos);
    // Match '@' ONLY at start or after whitespace/opening punctuation (never inside email!)
    const match = before.match(/(?:^|[\s(\[.,;:])@([a-zA-Z0-9_-]*)$/);
    if (!match) {
      closePicker();
      return;
    }
    const query = match[1] || "";
    const atOffset = before.lastIndexOf("@");
    const list = getPickerCandidates(query);
    if (!list.length) {
      closePicker();
      return;
    }
    pickerOpen = true;
    pickerStartIdx = atOffset;
    pickerItems = list;
    pickerActiveIdx = Math.min(pickerActiveIdx, list.length - 1);
    renderPicker();
  }

  function applyPickerSelection(idx) {
    const ta = $("mpChatInput");
    const item = pickerItems[idx];
    if (!ta || !item) return closePicker();
    const pos = ta.selectionStart ?? ta.value.length;
    const before = pickerStartIdx >= 0 ? ta.value.slice(0, pickerStartIdx) : ta.value.slice(0, pos);
    const after = ta.value.slice(pos);
    const insert = `${item.tag} `;
    ta.value = before + insert + after;
    const nextPos = before.length + insert.length;
    draftsByGroup[selectedGroupId] = ta.value;
    closePicker();
    autoResizeComposer();
    refreshComposerState();
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
  }

  function bindMemberListEvents(container) {
    container.querySelectorAll(".mp-member").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tag = btn.dataset.mention;
        if (tag) insertMentionAtCursor(tag);
        else openManageMembersDialog();
      });
    });
  }

  function bindFeedActionEvents(feed, activeGroup) {
    feed.querySelectorAll(".mp-go-accounts").forEach((b) =>
      b.addEventListener("click", () => {
        if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("accounts");
      })
    );
    feed.querySelectorAll(".mp-go-vps").forEach((b) =>
      b.addEventListener("click", () => {
        if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("connection");
      })
    );
    feed.querySelectorAll(".mp-open-manage").forEach((b) =>
      b.addEventListener("click", openManageMembersDialog)
    );
    feed.querySelectorAll(".mp-starter-btn").forEach((b) =>
      b.addEventListener("click", () => fillDraftText(b.dataset.prompt || ""))
    );
    feed.querySelectorAll(".mp-chat-stitch").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.dataset.mediaId) selectedClipIds.add(b.dataset.mediaId);
        activeTab = "longvideo";
        renderMusePool();
        notify("Video ditambahkan ke daftar gabung Video Panjang.");
      })
    );
    feed.querySelectorAll(".mp-reveal-video").forEach((b) =>
      b.addEventListener("click", () => void mp.revealMedia(b.dataset.path))
    );
    feed.querySelectorAll(".mp-open-private-muse").forEach((b) =>
      b.addEventListener("click", async () => {
        const accountId = b.dataset.accountId;
        if (!accountId || typeof api?.openMuseAccount !== "function") return;
        const r = await api.openMuseAccount(accountId);
        if (!r?.ok) notify(r?.message || "Gagal membuka jendela browser private akun Muse.");
      })
    );
    feed.querySelectorAll(".mp-retry-one").forEach((b) =>
      b.addEventListener("click", async () => {
        if (isSubmitting) return;
        const accountId = b.dataset.accountId;
        const msgId = b.dataset.msgId;
        const promptText = b.dataset.prompt || "Lanjutkan balasan sebelumnya.";
        const skillId = b.dataset.skillId || "";
        b.disabled = true;
        const r = await mp.sendChat({
          groupId: activeGroup.id,
          text: promptText,
          targetAccountIds: [accountId],
          skillId,
          retryMsgId: msgId,
        });
        notify(r?.message || (r?.ok ? "Mencoba ulang…" : "Gagal mencoba ulang."));
        if (r?.ok) void loadMusePool({ soft: true });
        else b.disabled = false;
      })
    );
  }

  function bindChatWorkspaceEvents(activeGroup) {
    $("mpFilterGroup")?.addEventListener("change", (e) => {
      selectedGroupId = e.target.value;
      unreadByGroup[selectedGroupId] = 0;
      closePicker();
      renderMusePool();
    });
    $("mpBtnNewGroup")?.addEventListener("click", () => void handleCreateGroup());
    $("mpBtnManageMembers")?.addEventListener("click", openManageMembersDialog);
    $("mpBtnGroupsMobile")?.addEventListener("click", openMobileGroupSheet);
    $("mpBtnChatMenu")?.addEventListener("click", () => openChatMenuDialog(activeGroup));

    const memEl = $("mpMembersList");
    if (memEl) bindMemberListEvents(memEl);

    const feed = $("mpChatFeed");
    if (feed) {
      bindFeedActionEvents(feed, activeGroup);
      feed.addEventListener("scroll", () => {
        const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
        $("mpJumpLatest")?.classList.toggle("hidden", nearBottom);
      });
    }
    $("mpVpsWarnBanner")?.querySelector(".mp-go-vps")?.addEventListener("click", () => {
      if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("connection");
    });

    $("mpJumpLatest")?.addEventListener("click", () => {
      if (feed) feed.scrollTop = feed.scrollHeight;
      $("mpJumpLatest")?.classList.add("hidden");
    });

    const ta = $("mpChatInput");
    ta?.addEventListener("input", () => {
      draftsByGroup[selectedGroupId] = ta.value;
      autoResizeComposer();
      refreshComposerState();
      detectMentionTrigger();
    });
    ta?.addEventListener("click", detectMentionTrigger);
    ta?.addEventListener("keydown", (e) => {
      // IME composition guard
      if (e.isComposing || e.keyCode === 229) return;

      if (pickerOpen && pickerItems.length) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          pickerActiveIdx = (pickerActiveIdx + 1) % pickerItems.length;
          renderPicker();
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          pickerActiveIdx = (pickerActiveIdx - 1 + pickerItems.length) % pickerItems.length;
          renderPicker();
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          applyPickerSelection(pickerActiveIdx);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          closePicker();
          return;
        }
      }

      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        $("mpChatForm")?.requestSubmit();
      }
    });

    $("mpChatSkill")?.addEventListener("change", (e) => {
      skillByGroup[selectedGroupId] = e.target.value;
    });

    $("mpChatAutoOpt")?.addEventListener("change", (e) => {
      autonomousByGroup[selectedGroupId] = Boolean(e.target.checked);
    });

    $("mpBtnAttachRef")?.addEventListener("click", async () => {
      if (typeof mp.pickReferenceImage !== "function") return;
      const r = await mp.pickReferenceImage();
      if (!r?.ok || !Array.isArray(r.files) || !r.files.length) return;
      const cur = Array.isArray(attachmentsByGroup[selectedGroupId]) ? attachmentsByGroup[selectedGroupId] : [];
      const merged = [...new Set([...cur, ...r.files])].slice(0, 4);
      attachmentsByGroup[selectedGroupId] = merged;
      renderAttachmentStrip();
      notify(`${r.files.length} file referensi dilampirkan.`);
    });

    $("mpChipAuto")?.addEventListener("click", () => {
      insertMentionAtCursor("@auto");
      closePicker();
    });

    $("mpChipAll")?.addEventListener("click", () => {
      insertMentionAtCursor("@semua");
      closePicker();
    });

    $("mpChipPick")?.addEventListener("click", () => {
      if (!ta) return;
      const list = getPickerCandidates("");
      if (!list.length) {
        notify("Belum ada akun siap di grup ini.");
        return;
      }
      ta.focus();
      const pos = ta.selectionStart ?? ta.value.length;
      const before = ta.value.slice(0, pos);
      const after = ta.value.slice(pos);
      const needSpace = before.length > 0 && !/\s$/.test(before);
      const insert = `${needSpace ? " " : ""}@`;
      ta.value = before + insert + after;
      const nextPos = before.length + insert.length;
      ta.setSelectionRange(nextPos, nextPos);
      draftsByGroup[selectedGroupId] = ta.value;
      autoResizeComposer();
      refreshComposerState();
      detectMentionTrigger();
    });

    $("mpChatForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const text = (ta?.value || "").trim();
      if (!text) return;

      const allAccounts = mpState?.poolAccounts || [];
      const groupAccounts = allAccounts.filter((a) => a.poolGroupId === selectedGroupId);
      const eligibleInGroup = groupAccounts.filter((a) => a.poolEligible);
      const check = previewTargetsForText(text, eligibleInGroup, groupAccounts);
      if (!mpState?.proxyConnected || !check.ok) {
        notify(check.text || "Tidak dapat mengirim pesan.");
        return;
      }

      isSubmitting = true;
      closePicker();
      refreshComposerState();
      try {
        const skillId = $("mpChatSkill")?.value || "";
        const attachments = Array.isArray(attachmentsByGroup[selectedGroupId]) ? [...attachmentsByGroup[selectedGroupId]] : [];
        const autonomous = Boolean(autonomousByGroup[selectedGroupId]);
        const r = await mp.sendChat({ groupId: selectedGroupId, text, skillId, attachments, autonomous });
        if (!r?.ok) {
          notify(r?.message || "Gagal mengirim pesan ke grup.");
          return;
        }
        draftsByGroup[selectedGroupId] = "";
        attachmentsByGroup[selectedGroupId] = [];
        renderAttachmentStrip();
        if (ta) {
          ta.value = "";
          autoResizeComposer();
        }
        notify(r.message || "Pesan dikirim.");
        await loadMusePool({ soft: true });
        const f = $("mpChatFeed");
        if (f) f.scrollTop = f.scrollHeight;
      } finally {
        isSubmitting = false;
        refreshComposerState();
      }
    });
  }

  function renderAttachmentStrip() {
    const strip = $("mpAttachStrip");
    if (!strip) return;
    const files = Array.isArray(attachmentsByGroup[selectedGroupId]) ? attachmentsByGroup[selectedGroupId] : [];
    if (!files.length) {
      strip.style.display = "none";
      strip.innerHTML = "";
      return;
    }
    strip.style.display = "flex";
    strip.innerHTML = files
      .map((fp, idx) => {
        const base = String(fp).split(/[\\/]/).pop() || fp;
        return `<span class="mp-pill mp-pill-blue" style="display:inline-flex; align-items:center; gap:6px; font-size:11.5px; padding:3px 9px;">
          <span>📎 ${esc(base)}</span>
          <button type="button" class="mp-rm-attach" data-idx="${idx}" aria-label="Hapus lampiran" style="border:none; background:none; color:inherit; cursor:pointer; font-weight:700; padding:0 2px;">×</button>
        </span>`;
      })
      .join("");
    strip.querySelectorAll(".mp-rm-attach").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.idx);
        const list = Array.isArray(attachmentsByGroup[selectedGroupId]) ? [...attachmentsByGroup[selectedGroupId]] : [];
        list.splice(i, 1);
        attachmentsByGroup[selectedGroupId] = list;
        renderAttachmentStrip();
      });
    });
  }

  // ==================== TAB 2: VIDEO PANJANG (PRESERVED) ====================
  function renderTabLongVideo() {
    const body = $("mpTabBody");
    if (!body) return;
    const groups = mpState.groups || [];
    const skills = mpState.skills || [];
    const media = (mpState.media || []).filter((m) => m.exists);

    const groupOpts = groups
      .map((g) => `<option value="${esc(g.id)}" ${g.id === selectedGroupId ? "selected" : ""}>${esc(g.name)}</option>`)
      .join("");
    const skillOpts = [`<option value="">Tanpa Soul Skill</option>`]
      .concat(skills.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`))
      .join("");

    body.innerHTML = `
      <div class="mp-tab-scroll">
        <div class="mp-split">
          <div class="mp-card">
            <div class="mp-card-head">
              <h3>1. Pecah &amp; Render Multi-Scene ke Pool</h3>
              <span class="mp-pill mp-pill-blue">Distribusi Otomatis</span>
            </div>
            <form id="mpLongBatchForm">
              <label class="field" style="margin-bottom:10px;">
                <span>Judul Proyek Video Panjang</span>
                <input id="mpLongTitle" class="input" type="text" placeholder="Contoh: Video Explainer Produk 60 Detik" required />
              </label>
              <div class="mp-form-row">
                <label class="field">
                  <span>Muse Group</span>
                  <select id="mpLongGroup" class="input">${groupOpts}</select>
                </label>
                <label class="field">
                  <span>Soul Skill</span>
                  <select id="mpLongSkill" class="input">${skillOpts}</select>
                </label>
              </div>
              <label class="field" style="margin-bottom:12px;">
                <span>Daftar Scene (1 baris = 1 klip yang dibagi ke akun aktif)</span>
                <textarea id="mpLongScenes" class="mp-textarea" style="min-height:130px;" placeholder="Scene 1: Pembukaan suasana kantor modern yang rapi&#10;Scene 2: Seseorang menata banyak akun dengan tenang di layar&#10;Scene 3: Grafik pertumbuhan bisnis meningkat stabil"></textarea>
              </label>
              <button type="submit" class="btn btn-primary" style="width:100%;">Jalankan Batch Render ke Pool</button>
            </form>
          </div>

          <div class="mp-card">
            <div class="mp-card-head">
              <h3>2. Gabungkan Klip Media Vault (FFmpeg)</h3>
              <span class="mp-pill mp-pill-green">${selectedClipIds.size} klip dipilih</span>
            </div>
            <p class="muted" style="margin:0 0 12px; font-size:12.5px;">Pilih minimal 2 klip dari Media Vault di bawah sesuai urutan untuk digabungkan menjadi satu Video Panjang (.mp4).</p>
            <label class="field" style="margin-bottom:10px;">
              <span>Nama Output Video Panjang</span>
              <input id="mpStitchTitle" class="input" type="text" placeholder="Video Panjang Final" value="Video Panjang NexPool" />
            </label>
            <div class="mp-list" style="max-height:240px; overflow-y:auto; margin-bottom:12px;">
              ${
                media.length
                  ? media
                      .map(
                        (m) => `
                    <label class="mp-row-card" style="cursor:pointer;">
                      <div style="display:flex; gap:10px; align-items:center;">
                        <input type="checkbox" class="mp-stitch-chk" value="${esc(m.id)}" ${selectedClipIds.has(m.id) ? "checked" : ""} />
                        <div>
                          <strong style="font-size:13px;">${esc(m.title)}</strong>
                          <div class="mp-row-meta">${esc(m.accountLabel)} · ${esc(formatBytes(m.sizeBytes))}</div>
                        </div>
                      </div>
                    </label>`
                      )
                      .join("")
                  : `<div class="mp-empty">Belum ada klip video di Media Vault. Render lewat Pool atau impor klip lokal di tab Media Vault.</div>`
              }
            </div>
            <button type="button" class="btn btn-primary" id="mpBtnStitch" style="width:100%;" ${selectedClipIds.size < 2 ? "disabled" : ""}>
              Gabungkan ${selectedClipIds.size} Klip Jadi Video Panjang
            </button>
          </div>
        </div>
      </div>
    `;

    $("mpLongBatchForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = ($("mpLongTitle")?.value || "").trim();
      const groupId = $("mpLongGroup")?.value || "grp_default";
      const skillId = $("mpLongSkill")?.value || "";
      const scenes = ($("mpLongScenes")?.value || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await mp.enqueueLongVideo({ title, groupId, skillId, scenes });
      notify(r.message || (r.ok ? "Batch render dikirim." : "Gagal menjalankan batch."));
      if (r.ok) {
        activeTab = "pool";
        void loadMusePool();
      }
    });

    body.querySelectorAll(".mp-stitch-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        if (chk.checked) selectedClipIds.add(chk.value);
        else selectedClipIds.delete(chk.value);
        renderTabLongVideo();
      });
    });

    $("mpBtnStitch")?.addEventListener("click", async () => {
      const btn = $("mpBtnStitch");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Menggabungkan video dengan FFmpeg…";
      }
      const r = await mp.stitchClips({
        mediaIds: [...selectedClipIds],
        title: ($("mpStitchTitle")?.value || "Video Panjang NexPool").trim(),
        groupId: selectedGroupId,
      });
      notify(r.message || (r.ok ? "Video panjang selesai digabungkan." : "Gagal menggabungkan klip."));
      if (r.ok) {
        selectedClipIds.clear();
        activeTab = "vault";
        void loadMusePool();
      } else {
        renderTabLongVideo();
      }
    });
  }

  // ==================== TAB 3: SOUL SKILL (PRESERVED) ====================
  function renderTabSkills() {
    const body = $("mpTabBody");
    if (!body) return;
    const skills = mpState.skills || [];

    body.innerHTML = `
      <div class="mp-tab-scroll">
        <div class="mp-split" style="grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr);">
          <div class="mp-card">
            <div class="mp-card-head"><h3>Tambah Soul Skill Baru</h3></div>
            <form id="mpSkillForm">
              <label class="field" style="margin-bottom:10px;">
                <span>Nama Skill</span>
                <input id="mpSkillName" class="input" type="text" placeholder="Contoh: Gaya Dokumenter Sinematik" required />
              </label>
              <label class="field" style="margin-bottom:10px;">
                <span>Kategori</span>
                <input id="mpSkillCat" class="input" type="text" placeholder="Produk / Edukasi / Reels" value="Umum" />
              </label>
              <label class="field" style="margin-bottom:10px;">
                <span>Deskripsi Singkat</span>
                <input id="mpSkillDesc" class="input" type="text" placeholder="Kapan skill ini dipakai?" />
              </label>
              <label class="field" style="margin-bottom:10px;">
                <span>Instruksi Pembuka (Prefix Prompt)</span>
                <textarea id="mpSkillPrefix" class="mp-textarea" style="min-height:70px;" placeholder="Gaya kamera, pencahayaan, atau suasana..."></textarea>
              </label>
              <label class="field" style="margin-bottom:12px;">
                <span>Instruksi Penutup (Suffix Prompt)</span>
                <textarea id="mpSkillSuffix" class="mp-textarea" style="min-height:70px;" placeholder="Kualitas output, warna, aturan anti-watermark..."></textarea>
              </label>
              <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Soul Skill</button>
            </form>
          </div>

          <div class="mp-card">
            <div class="mp-card-head"><h3>Pustaka Soul Skill (${skills.length})</h3></div>
            <div class="mp-grid-3">
              ${skills
                .map(
                  (s) => `
                <div class="mp-skill-card">
                  <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
                    <strong>${esc(s.name)}</strong>
                    <span class="mp-pill mp-pill-blue">${esc(s.category || "Umum")}</span>
                  </div>
                  <p class="muted" style="margin:0; font-size:12.5px;">${esc(s.description || "Preset prompt reusable.")}</p>
                  <div class="mp-row-meta" style="padding:6px 0; font-size:11.5px;">
                    <div><strong>Prefix:</strong> ${esc(s.prefix || "—")}</div>
                    <div style="margin-top:4px;"><strong>Suffix:</strong> ${esc(s.suffix || "—")}</div>
                  </div>
                  <div style="margin-top:auto; display:flex; gap:8px;">
                    <button type="button" class="mp-btn mp-btn-sm mp-use-skill" data-id="${esc(s.id)}">Pakai di Chat</button>
                    <button type="button" class="mp-btn mp-btn-sm mp-del-skill" data-id="${esc(s.id)}" style="color:#DC2626;">Hapus</button>
                  </div>
                </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    $("mpSkillForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await mp.saveSkill({
        name: ($("mpSkillName")?.value || "").trim(),
        category: ($("mpSkillCat")?.value || "Umum").trim(),
        description: ($("mpSkillDesc")?.value || "").trim(),
        prefix: ($("mpSkillPrefix")?.value || "").trim(),
        suffix: ($("mpSkillSuffix")?.value || "").trim(),
      });
      notify(r.ok ? `Soul Skill "${r.skill.name}" disimpan.` : r.message);
      if (r.ok) void loadMusePool();
    });

    body.querySelectorAll(".mp-use-skill").forEach((btn) => {
      btn.addEventListener("click", () => {
        skillByGroup[selectedGroupId] = btn.dataset.id;
        activeTab = "pool";
        renderMusePool();
        notify("Soul Skill dipilih untuk obrolan Grup NexPool.");
      });
    });

    body.querySelectorAll(".mp-del-skill").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const r = await mp.deleteSkill(btn.dataset.id);
        notify(r.ok ? "Soul Skill dihapus." : r.message);
        if (r.ok) void loadMusePool();
      });
    });
  }

  // ==================== TAB 4: MEDIA VAULT (PRESERVED) ====================
  function renderTabVault() {
    const body = $("mpTabBody");
    if (!body) return;
    const allMedia = mpState.media || [];
    const filtered = vaultKindFilter === "all" ? allMedia : allMedia.filter((m) => m.kind === vaultKindFilter);

    body.innerHTML = `
      <div class="mp-tab-scroll">
        <div class="mp-card">
          <div class="mp-card-head">
            <div>
              <h3>Media Vault Lokal (${filtered.length})</h3>
              <div class="mp-row-meta">Lokasi: <code>${esc(mpState.settings?.vaultDir || "")}</code></div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <select id="mpVaultFilter" class="mp-select" style="width:auto;">
                <option value="all" ${vaultKindFilter === "all" ? "selected" : ""}>Semua Video</option>
                <option value="clip" ${vaultKindFilter === "clip" ? "selected" : ""}>Klip Akun Muse</option>
                <option value="long_video" ${vaultKindFilter === "long_video" ? "selected" : ""}>Video Panjang</option>
                <option value="imported" ${vaultKindFilter === "imported" ? "selected" : ""}>Impor Lokal</option>
              </select>
              <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" id="mpBtnImportVideo">+ Impor Video</button>
              <button type="button" class="mp-btn mp-btn-sm" id="mpBtnVaultDir">Buka Folder</button>
            </div>
          </div>

          ${
            filtered.length
              ? `<div class="mp-grid-3">
                  ${filtered
                    .map((m) => {
                      const kindLabel = m.kind === "long_video" ? "Video Panjang" : m.kind === "imported" ? "Impor" : "Klip Muse";
                      const kindCls = m.kind === "long_video" ? "mp-pill-green" : "mp-pill-blue";
                      return `
                    <div class="mp-vault-card">
                      <div class="mp-vault-thumb mp-play-video" data-id="${esc(m.id)}" title="Putar video">
                        ${m.exists ? `<video src="${esc(toFileUrl(m.filePath))}" preload="metadata" muted></video>` : ""}
                        <span class="mp-vault-play">▶</span>
                      </div>
                      <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
                        <strong style="font-size:13.5px;">${esc(m.title)}</strong>
                        <span class="mp-pill ${kindCls}">${esc(kindLabel)}</span>
                      </div>
                      <div class="mp-row-meta">${esc(m.accountLabel)} · ${esc(formatBytes(m.sizeBytes))} · ${esc(formatDate(m.createdAt))}</div>
                      ${m.prompt ? `<div class="mp-row-meta" style="font-style:italic;">“${esc(m.prompt.slice(0, 90))}”</div>` : ""}
                      <div style="margin-top:auto; display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="mp-btn mp-btn-sm mp-play-video" data-id="${esc(m.id)}">Putar</button>
                        ${m.exists ? `<button type="button" class="mp-btn mp-btn-sm mp-extend-video" data-id="${esc(m.id)}" title="Perpanjang video otomatis menggunakan frame terakhir (1–4 langkah)">Perpanjang</button>` : ""}
                        <button type="button" class="mp-btn mp-btn-sm mp-reveal-video" data-path="${esc(m.filePath)}">Folder</button>
                        <button type="button" class="mp-btn mp-btn-sm mp-add-stitch" data-id="${esc(m.id)}">+ Gabung</button>
                        <button type="button" class="mp-btn mp-btn-sm mp-del-video" data-id="${esc(m.id)}" style="color:#DC2626;">Hapus</button>
                      </div>
                    </div>`;
                    })
                    .join("")}
                </div>`
              : `<div class="mp-empty">Media Vault masih kosong. Video yang diunduh dari sesi akun Muse akan otomatis tersimpan di sini, atau klik <strong>+ Impor Video</strong> untuk memasukkan klip lokal.</div>`
          }
        </div>
      </div>
    `;

    $("mpVaultFilter")?.addEventListener("change", (e) => {
      vaultKindFilter = e.target.value;
      renderTabVault();
    });
    $("mpBtnImportVideo")?.addEventListener("click", async () => {
      const r = await mp.importMedia(selectedGroupId);
      if (r?.ok) {
        notify(r.message);
        void loadMusePool();
      }
    });
    $("mpBtnVaultDir")?.addEventListener("click", () => void mp.openVaultFolder());

    body.querySelectorAll(".mp-play-video").forEach((el) => {
      el.addEventListener("click", () => {
        const item = allMedia.find((m) => m.id === el.dataset.id);
        if (!item || !item.exists) return notify("File video tidak ditemukan di disk.");
        openVideoPlayerModal(item);
      });
    });
    body.querySelectorAll(".mp-extend-video").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = allMedia.find((m) => m.id === btn.dataset.id);
        if (!item || !item.exists) return notify("File video tidak ditemukan di disk.");
        openExtendVideoDialog(item);
      });
    });
    body.querySelectorAll(".mp-reveal-video").forEach((btn) =>
      btn.addEventListener("click", () => void mp.revealMedia(btn.dataset.path))
    );
    body.querySelectorAll(".mp-add-stitch").forEach((btn) =>
      btn.addEventListener("click", () => {
        selectedClipIds.add(btn.dataset.id);
        notify("Klip ditambahkan ke daftar gabung Video Panjang.");
        activeTab = "longvideo";
        renderMusePool();
      })
    );
    body.querySelectorAll(".mp-del-video").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const r = await mp.deleteMedia(btn.dataset.id);
        selectedClipIds.delete(btn.dataset.id);
        notify(r.ok ? "Video dihapus dari Media Vault." : r.message);
        if (r.ok) void loadMusePool();
      })
    );
  }

  function openExtendVideoDialog(item) {
    const readyAccs = (mpState?.poolAccounts || []).filter((a) => a.status === "ready");
    const accOpts = [`<option value="auto">Otomatis (Akun idle kuota tertinggi)</option>`]
      .concat(
        readyAccs.map(
          (a) => `<option value="${esc(a.id)}">${esc(a.label)}${typeof a.usageInfo?.percentRemaining === "number" ? ` (${a.usageInfo.percentRemaining}% kuota)` : ""}</option>`
        )
      )
      .join("");

    openDialog({
      title: `Perpanjang Video — ${item.title}`,
      bodyHtml: `
        <p class="mp-row-meta" style="margin:0 0 12px; line-height:1.5;">
          Sistem akan mengambil frame terakhir dari klip ini dengan FFmpeg, melampirkannya ke Muse sebagai referensi lanjutan, lalu menggabungkan hasilnya menjadi satu video utuh di Media Vault.
        </p>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <label class="field">
            <span>Instruksi Lanjutan Adegan</span>
            <textarea id="mpExtDirective" class="mp-textarea" style="min-height:76px;" placeholder="Contoh: Lanjutkan pergerakan kamera perlahan ke kanan dengan pencahayaan hangat dan konsisten"></textarea>
          </label>
          <div class="mp-form-row">
            <label class="field">
              <span>Jumlah Langkah Perpanjangan (1–4)</span>
              <input id="mpExtSteps" class="input" type="number" min="1" max="4" value="1" />
            </label>
            <label class="field">
              <span>Akun Muse Target</span>
              <select id="mpExtAccount" class="input">${accOpts}</select>
            </label>
          </div>
          <div id="mpExtStatus" class="mp-row-meta"></div>
        </div>
      `,
      footHtml: `
        <button type="button" class="mp-btn" id="mpExtCancel">Batal</button>
        <button type="button" class="mp-btn mp-btn-primary" id="mpExtStart">Mulai Perpanjang</button>
      `,
      onMount: () => {
        $("mpExtCancel")?.addEventListener("click", closeDialog);
        $("mpExtStart")?.addEventListener("click", async (ev) => {
          const btn = ev.currentTarget;
          const directive = ($("mpExtDirective")?.value || "").trim();
          const steps = Math.max(1, Math.min(4, Number($("mpExtSteps")?.value) || 1));
          const accountId = $("mpExtAccount")?.value || "auto";
          const statusEl = $("mpExtStatus");
          btn.disabled = true;
          btn.textContent = "Memproses perpanjangan…";
          if (statusEl) statusEl.textContent = `Menjalankan rantai perpanjangan (${steps} langkah)… proses ini membutuhkan waktu beberapa menit.`;
          try {
            const r = await mp.extendVideo({
              mediaId: item.id,
              directive,
              steps,
              accountId,
              groupId: selectedGroupId,
            });
            if (!r?.ok) {
              if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626;">${esc(r?.message || "Gagal memperpanjang video.")}</span>`;
              btn.disabled = false;
              btn.textContent = "Mulai Perpanjang";
              return;
            }
            notify(r.message || "Video berhasil diperpanjang dan disimpan ke Media Vault!");
            closeDialog();
            void loadMusePool();
          } catch (err) {
            if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626;">${esc(err?.message || "Terjadi kesalahan saat memperpanjang video.")}</span>`;
            btn.disabled = false;
            btn.textContent = "Mulai Perpanjang";
          }
        });
      },
    });
  }

  function openVideoPlayerModal(item) {
    openDialog({
      title: item.title,
      bodyHtml: `
        <video src="${esc(toFileUrl(item.filePath))}" controls autoplay style="width:100%; max-height:55vh; border-radius:10px; background:#000;"></video>
        <div class="mp-row-meta">Akun: <strong>${esc(item.accountLabel)}</strong> · ${esc(formatBytes(item.sizeBytes))} · ${esc(formatDate(item.createdAt))}</div>
      `,
      footHtml: `<button type="button" class="mp-btn" id="mpVidClose">Tutup</button>`,
      onMount: () => {
        $("mpVidClose")?.addEventListener("click", closeDialog);
      },
    });
  }

  // ==================== TAB 5: PENGATURAN (PRESERVED) ====================
  function renderTabSettings() {
    const body = $("mpTabBody");
    if (!body) return;
    const s = mpState.settings || {};

    body.innerHTML = `
      <div class="mp-tab-scroll">
        <div class="mp-card" style="max-width:720px;">
          <div class="mp-card-head"><h3>Pengaturan NexPool &amp; Penyimpanan Lokal</h3></div>
          <form id="mpSettingsForm" style="display:flex; flex-direction:column; gap:14px;">
            <div class="field">
              <span>Folder Penyimpanan Media Vault (Disk Lokal)</span>
              <div style="display:flex; gap:8px;">
                <input id="mpSetVaultDir" class="input mono" type="text" value="${esc(s.vaultDir || "")}" readonly style="flex:1;" />
                <button type="button" class="btn btn-secondary btn-sm" id="mpBtnPickVault">Pilih Folder</button>
              </div>
            </div>

            <div class="mp-form-row">
              <label class="field">
                <span>Maksimum Worker Paralel (1–4)</span>
                <input id="mpSetMaxWorkers" class="input" type="number" min="1" max="4" value="${esc(String(s.maxConcurrentWorkers ?? 2))}" />
              </label>
              <label class="field">
                <span>Jeda Natural Antar Prompt (Detik)</span>
                <input id="mpSetPacing" class="input" type="number" min="2" max="120" value="${esc(String(s.pacingDelaySec ?? 8))}" />
              </label>
            </div>

            <div class="field">
              <span>Path FFmpeg Lokal (untuk gabung Video Panjang)</span>
              <div style="display:flex; gap:8px;">
                <input id="mpSetFfmpeg" class="input mono" type="text" value="${esc(s.ffmpegPath || "ffmpeg")}" style="flex:1;" />
                <button type="button" class="btn btn-secondary btn-sm" id="mpBtnCheckFfmpeg">Cek FFmpeg</button>
              </div>
              <div id="mpFfmpegStatus" class="mp-row-meta" style="margin-top:4px;">${
                ffmpegStatus
                  ? ffmpegStatus.available
                    ? `Tersedia: ${esc(ffmpegStatus.version)}`
                    : `FFmpeg tidak ditemukan di "${esc(ffmpegStatus.bin)}".`
                  : "Klik Cek FFmpeg untuk memastikan fitur gabung Video Panjang siap dipakai."
              }</div>
            </div>

            <label class="mp-check-chip">
              <input type="checkbox" id="mpSetShowWorker" ${s.showWorkerWindow !== false ? "checked" : ""} />
              <span>Tampilkan jendela sesi Muse saat worker bekerja (disarankan agar mudah dipantau)</span>
            </label>

            <label class="mp-check-chip">
              <input type="checkbox" id="mpSetAutoCapture" ${s.autoCaptureDownloads !== false ? "checked" : ""} />
              <span>Otomatis tangkap &amp; simpan semua video unduhan dari sesi Muse ke Media Vault</span>
            </label>

            <div>
              <button type="submit" class="btn btn-primary">Simpan Pengaturan NexPool</button>
            </div>
          </form>
        </div>
      </div>
    `;

    $("mpBtnPickVault")?.addEventListener("click", async () => {
      const r = await mp.pickVaultFolder();
      if (r?.ok) {
        notify("Folder Media Vault diperbarui.");
        void loadMusePool();
      }
    });

    $("mpBtnCheckFfmpeg")?.addEventListener("click", async () => {
      ffmpegStatus = await mp.checkFfmpeg();
      notify(ffmpegStatus.available ? "FFmpeg terdeteksi & siap!" : "FFmpeg belum ditemukan di path tersebut.");
      renderTabSettings();
    });

    $("mpSettingsForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await mp.updateSettings({
        maxConcurrentWorkers: Number($("mpSetMaxWorkers")?.value || 2),
        pacingDelaySec: Number($("mpSetPacing")?.value || 8),
        ffmpegPath: ($("mpSetFfmpeg")?.value || "ffmpeg").trim(),
        showWorkerWindow: Boolean($("mpSetShowWorker")?.checked),
        autoCaptureDownloads: Boolean($("mpSetAutoCapture")?.checked),
      });
      notify(r.message || "Pengaturan NexPool disimpan.");
      if (r.ok) void loadMusePool();
    });
  }

  // Subscribe to real-time main process worker/vault events
  mp.onEvent(() => {
    const page = $("page-musepool");
    if (page && page.classList.contains("active")) {
      void loadMusePool({ soft: true });
    } else {
      void mp.getState().then((res) => {
        if (res?.ok) {
          mpState = res;
          syncUnreadCounters(mpState);
          updateSidebarBadge();
        }
      });
    }
  });

  window.__arvaOnShowMusePool = () => loadMusePool({ soft: false });
})();
