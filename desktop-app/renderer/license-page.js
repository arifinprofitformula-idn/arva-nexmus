/* ==================== ARVA NEXMUS DESKTOP — LISENSI & PENGATURAN ==================== */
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
    const box = $("toastBox");
    if (!box) return;
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = String(msg || "");
    box.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  const ICO = {
    key: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9a5 5 0 1 1 3 3l-9 9H3v-4l9-8Zm5-2h.1"/></svg>`,
    pc: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-5 0h10"/></svg>`,
    arrow: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>`,
    reset: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4v6h6"/><path d="M4 9a9 9 0 1 1 1 9"/></svg>`,
    down: `<svg class="lic-hist-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`,
    more: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>`,
    x: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  };

  const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

  function formatIndoDate(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) {
      const y = m[1];
      const mo = Number(m[2]) - 1;
      const d = Number(m[3]);
      if (mo >= 0 && mo < 12 && d >= 1 && d <= 31) {
        return `${d} ${MONTHS_ID[mo]} ${y}`;
      }
    }
    return s;
  }

  function maskSecret(raw) {
    const s = String(raw || "").trim();
    if (!s) return "—";
    if (s.length <= 4) return "••••";
    return `•••• •••• ${s.slice(-4)}`;
  }

  const st = {
    appState: null,
    licenseCheckState: "ready", // ready | checking | failed
    updateCheckState: "unchecked", // unchecked | checking | up_to_date | available | failed
    updateData: null, // { currentVersion, latestVersion, updateAvailable, latestRelease, releases, message }
    installing: false,
    progressShow: false,
    progressPercent: 0,
    progressText: "",
    deactivating: false,
    lastTriggerEl: null,
    localApiCfg: null,
  };

  function getInstalledReleaseSummary() {
    const ud = st.updateData;
    if (!ud || !Array.isArray(ud.releases) || !ud.releases.length) return "";
    const curVer = String(ud.currentVersion || "").trim();
    const match = ud.releases.find((r) => String(r.version || "").trim() === curVer) || ud.releases[0];
    if (!match) return "";
    const changes = Array.isArray(match.changes) ? match.changes.filter(Boolean) : [];
    if (changes.length) return String(changes[0]);
    return match.title ? String(match.title) : "";
  }

  function renderLicensePage() {
    const root = $("licensePageRoot");
    if (!root) return;

    const d = st.appState || {};
    const licWrap = d.license || {};
    const lic = licWrap.license || null;
    const activated = Boolean(licWrap.activated && lic);
    const openMuseCount = d.museRuntime?.openCount ?? (Array.isArray(d.museWindowsOpen) ? d.museWindowsOpen.length : 0);

    // Left Card: License status
    let licBadgeCls = "is-neutral";
    let licBadgeText = "Belum aktif";
    let licLead = "Belum teraktivasi";
    let licSub = "Aktifkan kunci lisensi untuk menggunakan Arva Nexmus di perangkat ini.";
    let quotaHtml = "";
    let leftFooterHtml = `<button type="button" class="lic-btn lic-btn-primary" id="lpRetryLicBtn">Periksa ulang lisensi</button>`;

    if (st.licenseCheckState === "checking") {
      licBadgeCls = "is-blue";
      licBadgeText = "Sedang diperiksa";
      licLead = lic?.ownerName || "Memeriksa lisensi…";
      licSub = "Menghubungi layanan lisensi untuk memverifikasi status perangkat.";
      leftFooterHtml = `<button type="button" class="lic-btn" disabled>Memeriksa…</button>`;
    } else if (st.licenseCheckState === "failed") {
      licBadgeCls = "is-err";
      licBadgeText = "Gagal diperiksa";
      licLead = lic?.ownerName || "Status belum terverifikasi";
      licSub = "Tidak dapat menghubungi server lisensi saat ini. Periksa koneksi internet lalu coba lagi.";
      leftFooterHtml = `
        <button type="button" class="lic-link" id="lpDetailBtn">Detail lisensi ${ICO.arrow}</button>
        <button type="button" class="lic-btn" id="lpRetryLicBtn">${ICO.reset}<span>Coba lagi</span></button>
      `;
    } else if (activated) {
      licBadgeCls = "is-green";
      licBadgeText = "Aktif";
      licLead = lic.ownerName || "Pengguna Arva Nexmus";
      licSub = "Lisensi aktif dan terikat ke perangkat ini.";

      const used = Number(lic.usedDevices);
      const max = Number(lic.maxDevices);
      if (Number.isFinite(used) && Number.isFinite(max) && max > 0) {
        const clampedMax = Math.min(max, 10);
        const segs = Array.from({ length: clampedMax }, (_, i) =>
          `<span class="lic-quota-seg ${i < used ? "is-used" : ""}"></span>`
        ).join("");
        quotaHtml = `
          <div class="lic-bodycopy">
            <strong>${used} dari ${max} perangkat terpakai</strong>
            <div class="lic-quota-bar" aria-hidden="true">${segs}</div>
          </div>
        `;
      } else if (max === 0) {
        quotaHtml = `<div class="lic-bodycopy"><strong>Kuota perangkat tanpa batas</strong></div>`;
      } else {
        quotaHtml = `<div class="lic-bodycopy"><strong>Kuota perangkat tidak tersedia</strong></div>`;
      }

      leftFooterHtml = `<button type="button" class="lic-link" id="lpDetailBtn">Detail lisensi ${ICO.arrow}</button>`;
    }

    // Right Card: App Updates
    const ud = st.updateData;
    const installedVer = ud?.currentVersion ? `Versi ${ud.currentVersion}` : "Versi terpasang";
    let updStatusText = "Belum diperiksa";
    let updStatusCls = "";
    if (st.updateCheckState === "checking") {
      updStatusText = "Memeriksa pembaruan…";
    } else if (st.updateCheckState === "up_to_date") {
      updStatusText = "Versi terbaru";
      updStatusCls = "color: var(--lp-emerald-text); font-weight: 600;";
    } else if (st.updateCheckState === "available" && ud?.latestVersion) {
      updStatusText = `Pembaruan v${ud.latestVersion} tersedia`;
      updStatusCls = "color: var(--lp-blue); font-weight: 600;";
    } else if (st.updateCheckState === "failed") {
      updStatusText = ud?.message || "Gagal memeriksa pembaruan.";
      updStatusCls = "color: var(--lp-err-text);";
    }

    const whatsNew = getInstalledReleaseSummary();
    const whatsNewHtml = whatsNew
      ? `<div class="lic-bodycopy"><strong>Yang baru</strong>${esc(whatsNew)}</div>`
      : `<div class="lic-bodycopy"></div>`;

    const progressHtml = st.progressShow
      ? `
        <div class="lic-progress" aria-live="polite">
          <div class="lic-progress-track">
            <div class="lic-progress-fill" style="width:${Math.max(0, Math.min(100, st.progressPercent))}%"></div>
          </div>
          <p class="lic-progress-text">${esc(st.progressText)}</p>
        </div>
      `
      : "";

    const checkBtnLabel =
      st.updateCheckState === "checking"
        ? "Memeriksa…"
        : st.updateCheckState === "failed"
          ? "Coba lagi"
          : "Periksa pembaruan";

    const installBtnHtml =
      st.updateCheckState === "available" && ud?.latestRelease?.downloadUrl
        ? `<button type="button" class="lic-btn lic-btn-primary" id="lpInstallBtn" ${st.installing ? "disabled" : ""}>${
            st.installing ? "Memperbarui…" : "Perbarui sekarang"
          }</button>`
        : "";

    root.innerHTML = `
      <div class="lic-cards">
        <!-- LEFT CARD: LISENSI PERANGKAT -->
        <section class="lic-box" aria-labelledby="lpCardLicTitle">
          <div class="lic-pair">
            <div class="lic-row">
              <span class="lic-tile is-green">${ICO.key}</span>
              <h2 id="lpCardLicTitle">Lisensi perangkat</h2>
            </div>
            <span class="lic-stat ${licBadgeCls}" role="status">${esc(licBadgeText)}</span>
          </div>
          <div class="lic-lead">${esc(licLead)}</div>
          <div class="lic-sub">${esc(licSub)}</div>
          ${quotaHtml}
          <div class="lic-end">${leftFooterHtml}</div>
        </section>

        <!-- RIGHT CARD: PEMBARUAN APLIKASI -->
        <section class="lic-box" aria-labelledby="lpCardUpdTitle">
          <div class="lic-pair">
            <div class="lic-row">
              <span class="lic-tile is-blue">${ICO.pc}</span>
              <h2 id="lpCardUpdTitle">Pembaruan aplikasi</h2>
            </div>
            <button type="button" class="lic-icon-btn" id="lpWorkspaceMenuBtn" title="Opsi ruang kerja" aria-label="Opsi ruang kerja (${openMuseCount} jendela Muse aktif)">
              ${ICO.more}
            </button>
          </div>
          <div class="lic-lead">${esc(installedVer)}</div>
          <div class="lic-sub" id="lpUpdateStatus" role="status" aria-live="polite" style="${updStatusCls}">${esc(updStatusText)}</div>
          ${whatsNewHtml}
          ${progressHtml}
          <div class="lic-end">
            <button type="button" class="lic-link" id="lpHistoryBtn">Riwayat versi ${ICO.arrow}</button>
            <div class="lic-btn-group">
              ${installBtnHtml}
              <button type="button" class="lic-btn" id="lpCheckUpdateBtn" ${st.updateCheckState === "checking" || st.installing ? "disabled" : ""}>
                ${ICO.reset}
                <span>${esc(checkBtnLabel)}</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- INTEGRASI CARDLY.DIGITAL (KARTU VIRTUAL VERIFIKASI MUSE) -->
      <section class="lic-box" style="margin-top:16px;" aria-labelledby="lpCardCardlyTitle">
        <div class="lic-pair">
          <div class="lic-row">
            <span class="lic-tile is-blue">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>
              </svg>
            </span>
            <div>
              <h2 id="lpCardCardlyTitle" style="margin:0;">Integrasi Cardly.digital (Kartu Virtual)</h2>
              <div class="lic-sub" style="margin-top:2px;">
                ${
                  st.cardlyCfg?.configured
                    ? `API Key tersimpan terenkripsi (${esc(st.cardlyCfg.maskedKey)})${st.cardlyBalance ? ` · Saldo sewa Rp ${Number(st.cardlyBalance.balance || 0).toLocaleString("id-ID")} · ${st.cardlyBalance.activeCards?.length || 0} kartu aktif` : ""}`
                    : "Hubungkan API Key Cardly Anda sendiri untuk pengisian otomatis kartu virtual saat verifikasi usia Muse."
                }
              </div>
            </div>
          </div>
          <div class="lic-btn-group">
            <span class="lic-stat ${st.cardlyCfg?.configured ? "is-ok" : "is-warn"}">${st.cardlyCfg?.configured ? "Terhubung" : "Belum diatur"}</span>
            <button type="button" class="lic-btn" id="lpCardlyConfigBtn">Atur Cardly</button>
          </div>
        </div>
      </section>

      <!-- PENGATURAN EMAIL & OTP GLOBAL (IMAP CATCH-ALL) -->
      <section class="lic-box" style="margin-top:16px;" aria-labelledby="lpCardImapTitle">
        <div class="lic-pair">
          <div class="lic-row">
            <span class="lic-tile is-green">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
              </svg>
            </span>
            <div>
              <h2 id="lpCardImapTitle" style="margin:0;">Email &amp; OTP Global (IMAP Catch-All)</h2>
              <div class="lic-sub" style="margin-top:2px;">
                ${
                  st.imapCfg?.host && st.imapCfg?.user && st.imapCfg?.hasPassword
                    ? `${esc(st.imapCfg.user)} (${esc(st.imapCfg.host)}:${st.imapCfg.port || 993})${st.imapCfg.catchAllDomain ? ` · Catch-All *@${esc(st.imapCfg.catchAllDomain)}` : ""}`
                    : "Atur 1 inbox IMAP global (Zoho/Gmail/Outlook/Catch-All) sekali di sini untuk membaca OTP semua akun di Kelola Akun."
                }
              </div>
            </div>
          </div>
          <div class="lic-btn-group">
            <span class="lic-stat ${st.imapCfg?.host && st.imapCfg?.user && st.imapCfg?.hasPassword ? "is-ok" : "is-warn"}">${st.imapCfg?.host && st.imapCfg?.user && st.imapCfg?.hasPassword ? "Aktif" : "Belum diatur"}</span>
            <button type="button" class="lic-btn" id="lpImapGuideBtn">Panduan Setup &#x2197;</button>
            <button type="button" class="lic-btn" id="lpImapConfigBtn">Atur Email &amp; Catch-All</button>
          </div>
        </div>
      </section>

      <!-- API LOKAL & MCP BRIDGE (AGENT / AUTOMASI EKSTERNAL) -->
      <section class="lic-box" style="margin-top:16px;" aria-labelledby="lpCardLocalApiTitle">
        <div class="lic-pair">
          <div class="lic-row">
            <span class="lic-tile is-green">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
              </svg>
            </span>
            <div>
              <h2 id="lpCardLocalApiTitle" style="margin:0;">Integrasi Agent AI (1-Klik MCP)</h2>
              <div class="lic-sub" style="margin-top:2px;">
                ${
                  st.localApiCfg?.running
                    ? "Aktif secara lokal · Siap dipakai di Antigravity, Cursor, dan Claude Desktop."
                    : "Hubungkan Arva Nexmus ke Antigravity, Cursor, atau Claude Desktop hanya dengan 1 klik."
                }
              </div>
            </div>
          </div>
          <div class="lic-btn-group">
            <span class="lic-stat ${st.localApiCfg?.running ? "is-green" : "is-neutral"}">${st.localApiCfg?.running ? "Aktif" : "Nonaktif"}</span>
            <button type="button" class="lic-btn" id="lpLocalApiConfigBtn">Hubungkan Agent</button>
          </div>
        </div>
      </section>
    `;
  }

  // ==================== DRAWER / MODAL ====================
  function openDrawer({ title, bodyHtml, centered = false, focusSelector = null, triggerEl = null }) {
    const dlg = $("licDrawer");
    if (!dlg) return;
    if (triggerEl) st.lastTriggerEl = triggerEl;

    dlg.className = `lic-drawer ${centered ? "is-centered" : "is-panel"}`;
    dlg.innerHTML = `
      <div class="lic-dhead">
        <h2 id="licDrawerTitle">${esc(title)}</h2>
        <button type="button" class="lic-icon-btn" id="licDrawerClose" aria-label="Tutup dialog">${ICO.x}</button>
      </div>
      <div class="lic-dmain">${bodyHtml}</div>
    `;

    dlg.querySelector("#licDrawerClose")?.addEventListener("click", () => dlg.close());
    if (!dlg.open) dlg.showModal();
    const body = dlg.querySelector(".lic-dmain");
    if (body) body.scrollTop = 0;

    const targetFocus = (focusSelector && dlg.querySelector(focusSelector)) || dlg.querySelector("#licDrawerClose");
    targetFocus?.focus();
  }

  function openLicenseDetailDrawer(triggerEl) {
    const licWrap = st.appState?.license || {};
    const lic = licWrap.license || {};
    const keyVal = String(lic.key || "").trim();
    const devIdVal = String(licWrap.deviceId || "").trim();
    const ownerName = lic.ownerName || "Pengguna Arva Nexmus";
    const used = Number(lic.usedDevices);
    const max = Number(lic.maxDevices);
    const quotaText =
      Number.isFinite(used) && Number.isFinite(max) && max > 0
        ? `${used} dari ${max} perangkat terpakai`
        : max === 0
          ? "Tanpa batas perangkat"
          : "Tidak tersedia";

    openDrawer({
      title: "Detail lisensi",
      triggerEl,
      bodyHtml: `
        <p>Lisensi ini terdaftar atas nama <strong>${esc(ownerName)}</strong> (${esc(quotaText)}).</p>
        <div class="lic-data-box">
          <div class="lic-data-label">Kunci lisensi</div>
          <div class="lic-secret-row">
            <code class="lic-secret-code" id="lpSecretKey">${esc(maskSecret(keyVal))}</code>
            ${
              keyVal
                ? `<button type="button" class="lic-link" id="lpRevealKey" aria-pressed="false">Tampilkan</button>`
                : ""
            }
          </div>
        </div>
        <div class="lic-data-box">
          <div class="lic-data-label">ID perangkat ini</div>
          <div class="lic-secret-row">
            <code class="lic-secret-code" id="lpSecretDev">${esc(maskSecret(devIdVal))}</code>
            ${
              devIdVal
                ? `<button type="button" class="lic-link" id="lpRevealDev" aria-pressed="false">Tampilkan</button>`
                : ""
            }
          </div>
        </div>
        <button type="button" class="lic-btn-warn-link" id="lpOpenDeactivateBtn">
          Lepas lisensi dari perangkat ini…
        </button>
      `,
    });

    const dlg = $("licDrawer");
    const wireReveal = (btnId, codeId, rawVal) => {
      const btn = dlg?.querySelector(`#${btnId}`);
      const code = dlg?.querySelector(`#${codeId}`);
      if (!btn || !code) return;
      btn.addEventListener("click", () => {
        const nextOn = btn.getAttribute("aria-pressed") !== "true";
        code.textContent = nextOn ? rawVal : maskSecret(rawVal);
        btn.setAttribute("aria-pressed", String(nextOn));
        btn.textContent = nextOn ? "Sembunyikan" : "Tampilkan";
      });
    };
    wireReveal("lpRevealKey", "lpSecretKey", keyVal);
    wireReveal("lpRevealDev", "lpSecretDev", devIdVal);

    dlg?.querySelector("#lpOpenDeactivateBtn")?.addEventListener("click", () => {
      openDeactivateConfirmModal();
    });
  }

  function openDeactivateConfirmModal() {
    const devMask = maskSecret(st.appState?.license?.deviceId || "");
    openDrawer({
      title: "Lepas lisensi dari perangkat ini?",
      centered: true,
      focusSelector: "#lpCancelDeactivate",
      bodyHtml: `
        <p>Lisensi pada perangkat <strong>${esc(devMask)}</strong> akan dilepas. Arva Nexmus di komputer ini perlu diaktifkan kembali sebelum digunakan, dan seluruh jendela Muse serta koneksi VPS akan ditutup.</p>
        <div class="lic-dialog-actions">
          <button type="button" class="lic-btn" id="lpCancelDeactivate">Batal</button>
          <button type="button" class="lic-btn lic-btn-danger" id="lpConfirmDeactivate">Lepas lisensi</button>
        </div>
      `,
    });

    const dlg = $("licDrawer");
    dlg?.querySelector("#lpCancelDeactivate")?.addEventListener("click", () => {
      openLicenseDetailDrawer(null);
    });
    dlg?.querySelector("#lpConfirmDeactivate")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      if (st.deactivating) return;
      st.deactivating = true;
      btn.disabled = true;
      btn.textContent = "Melepas…";
      try {
        const r = await api.deactivateLicense();
        if (r && r.ok === false) {
          showToast(r.message || "Gagal melepas lisensi.");
          btn.disabled = false;
          btn.textContent = "Lepas lisensi";
          return;
        }
        dlg.close();
        showToast(r?.message || "Lisensi dilepas dari perangkat ini.");
        if (typeof window.__arvaRefresh === "function") await window.__arvaRefresh();
      } catch (e) {
        showToast(String(e?.message || "Gagal melepas lisensi."));
        btn.disabled = false;
        btn.textContent = "Lepas lisensi";
      } finally {
        st.deactivating = false;
      }
    });
  }

  function openHistoryDrawer(triggerEl) {
    const releases = Array.isArray(st.updateData?.releases) ? st.updateData.releases : [];
    const bodyHtml = releases.length
      ? `
        <div class="lic-hist-list">
          ${releases
            .map((r) => {
              const ver = `v${String(r.version || "").replace(/^v/i, "")}`;
              const title = r.title || "Pembaruan";
              const dateStr = formatIndoDate(r.releaseDate);
              const items = Array.isArray(r.changes) && r.changes.length ? r.changes : ["Peningkatan stabilitas dan keamanan."];
              return `
                <details class="lic-hist-item" name="arva-versi">
                  <summary>
                    <span class="lic-hist-ver">${esc(ver)}</span>
                    <span class="lic-hist-title" title="${esc(title)}">${esc(title)}</span>
                    <span class="lic-hist-date">${esc(dateStr)}</span>
                    ${ICO.down}
                  </summary>
                  <ul class="lic-hist-notes">
                    ${items.map((c) => `<li>${esc(c)}</li>`).join("")}
                  </ul>
                </details>
              `;
            })
            .join("")}
        </div>
      `
      : `<p>Belum ada catatan riwayat versi yang tersedia. Klik <strong>Periksa pembaruan</strong> untuk memuat daftar versi.</p>`;

    openDrawer({
      title: "Riwayat versi",
      triggerEl,
      bodyHtml,
    });

    // Enforce single-open accordion even in engines without `details[name]` support
    const dlg = $("licDrawer");
    const items = Array.from(dlg?.querySelectorAll("details.lic-hist-item") || []);
    items.forEach((dt) => {
      dt.addEventListener("toggle", () => {
        if (!dt.open) return;
        items.forEach((other) => {
          if (other !== dt && other.open) other.open = false;
        });
      });
    });
  }

  function openWorkspaceOptionsModal(triggerEl) {
    const openCount = st.appState?.museRuntime?.openCount ?? (Array.isArray(st.appState?.museWindowsOpen) ? st.appState.museWindowsOpen.length : 0);
    openDrawer({
      title: "Opsi ruang kerja",
      centered: true,
      triggerEl,
      bodyHtml: `
        <p>Tutup seluruh jendela browser Muse yang sedang terbuka (${openCount} aktif saat ini).</p>
        <div class="lic-dialog-actions">
          <button type="button" class="lic-btn" id="lpCancelCloseAll">Batal</button>
          <button type="button" class="lic-btn lic-btn-danger" id="lpConfirmCloseAll">Tutup semua Muse</button>
        </div>
      `,
    });
    const dlg = $("licDrawer");
    dlg?.querySelector("#lpCancelCloseAll")?.addEventListener("click", () => dlg.close());
    dlg?.querySelector("#lpConfirmCloseAll")?.addEventListener("click", async () => {
      dlg.close();
      const r = await api.closeAllMuseWindows();
      showToast(r?.message || "Semua jendela Muse ditutup.");
      if (typeof window.__arvaRefresh === "function") await window.__arvaRefresh();
    });
  }

  async function refreshCardlyState() {
    if (!api?.cardly?.getConfig) return;
    try {
      st.cardlyCfg = await api.cardly.getConfig();
      renderLicensePage();
    } catch {
      /* ignore */
    }
  }

  async function refreshLocalApiState() {
    if (!api?.localApi?.getConfig) return;
    try {
      st.localApiCfg = await api.localApi.getConfig();
      renderLicensePage();
    } catch {
      /* ignore */
    }
  }

  async function copyToClipboard(text, okMsg) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast(okMsg || "Berhasil disalin ke clipboard.");
    } catch {
      showToast("Gagal menyalin ke clipboard.");
    }
  }

  async function openLocalApiDrawer(triggerEl) {
    if (!api?.localApi) return;
    const cfg = (await api.localApi.getConfig()) || { enabled: false, running: false, port: 47821 };
    st.localApiCfg = cfg;

    const portVal = Number(cfg.port) || 47821;
    const inst = cfg.installedAgents || {};
    const agentMeta = {
      antigravity: { name: "Antigravity", nextStep: "Muat ulang / restart Antigravity sekali, lalu langsung ketik perintah di chat." },
      cursor: { name: "Cursor", nextStep: "Restart Cursor sekali, lalu langsung ketik perintah di chat." },
      claude: { name: "Claude Desktop", nextStep: "Klik kanan ikon Claude di pojok kanan bawah taskbar → Quit, lalu buka lagi Claude Desktop dan langsung ketik di chat." },
    };

    const renderAgentBtnLabel = (id) => {
      const m = agentMeta[id];
      return inst[id] ? `✓ Terpasang di ${m.name} (Klik untuk perbarui)` : `⚡ Pasang ke ${m.name}`;
    };

    openDrawer({
      title: "Integrasi Agent AI (1-Klik MCP)",
      triggerEl,
      focusSelector: "#localApiToggle",
      bodyHtml: `
        <p style="margin:0 0 14px; font-size:13px; color:var(--text-secondary); line-height:1.55;">
          Hubungkan Arva Nexmus ke <strong>Antigravity, Cursor,</strong> atau <strong>Claude Desktop</strong> dengan <strong>1 klik</strong>. Semua berjalan aman di komputer lokal Anda — setelah terpasang, cukup ketik perintah biasa di chat Agent Anda.
        </p>
        <div style="display:flex; flex-direction:column; gap:14px;">
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border-radius:10px; border:1px solid var(--border); background:var(--surface-soft, rgba(148,163,184,0.08)); cursor:pointer;">
            <div>
              <strong style="display:block; font-size:13px;">Aktifkan Jembatan Agent Lokal</strong>
              <span style="font-size:12px; opacity:0.8;">Status saat ini: <strong id="localApiStatusLbl">${cfg.running ? "Aktif & Siap Dipakai" : "Nonaktif"}</strong></span>
            </div>
            <input id="localApiToggle" type="checkbox" ${cfg.enabled ? "checked" : ""} style="width:18px; height:18px; accent-color:var(--lp-blue, #2563eb);" />
          </label>

          <!-- 3 PROVIDER 1-KLIK -->
          <div class="lic-data-box">
            <div class="lic-data-label">Pilih Agent AI — Pasang 1-Klik</div>
            <p style="margin:4px 0 12px; font-size:12px; color:var(--text-secondary); line-height:1.45;">
              Klik salah satu tombol di bawah. Arva Nexmus otomatis menyalakan jembatan lokal dan menanamkan konfigurasi tanpa menghapus pengaturan Agent Anda yang lain.
            </p>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <button type="button" class="lic-btn ${inst.antigravity ? "" : "lic-btn-primary"} lp-install-agent" data-agent="antigravity" style="justify-content:center; ${inst.antigravity ? "border-color:rgba(16,185,129,0.5); color:var(--lp-emerald-text, #059669);" : ""}">${esc(renderAgentBtnLabel("antigravity"))}</button>
              <button type="button" class="lic-btn lp-install-agent" data-agent="cursor" style="justify-content:center; ${inst.cursor ? "border-color:rgba(16,185,129,0.5); color:var(--lp-emerald-text, #059669);" : ""}">${esc(renderAgentBtnLabel("cursor"))}</button>
              <button type="button" class="lic-btn lp-install-agent" data-agent="claude" style="justify-content:center; ${inst.claude ? "border-color:rgba(16,185,129,0.5); color:var(--lp-emerald-text, #059669);" : ""}">${esc(renderAgentBtnLabel("claude"))}</button>
            </div>
          </div>

          <div id="localApiDrawerMsg" role="status" aria-live="polite"></div>
        </div>
      `,
    });

    const dlg = $("licDrawer");
    const msgBox = dlg?.querySelector("#localApiDrawerMsg");
    const showDrawerMsg = (ok, title, detail = "") => {
      if (!msgBox) return;
      if (ok) {
        msgBox.innerHTML = `
          <div style="padding:12px 14px; border-radius:10px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.38); font-size:12.5px; line-height:1.5;">
            <div style="font-weight:700; color:var(--lp-emerald-text, #059669); margin-bottom:3px;">✓ ${esc(title)}</div>
            ${detail ? `<div style="opacity:0.9;">${esc(detail)}</div>` : ""}
          </div>`;
      } else {
        msgBox.innerHTML = `
          <div style="padding:12px 14px; border-radius:10px; background:rgba(220,38,38,0.1); border:1px solid rgba(220,38,38,0.35); font-size:12.5px; line-height:1.5;">
            <div style="font-weight:700; color:#dc2626; margin-bottom:3px;">✕ ${esc(title)}</div>
            ${detail ? `<div style="opacity:0.9;">${esc(detail)}</div>` : ""}
          </div>`;
      }
      msgBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    const syncDrawerFields = (nextCfg) => {
      if (!nextCfg || !dlg) return;
      st.localApiCfg = nextCfg;
      const lbl = dlg.querySelector("#localApiStatusLbl");
      if (lbl) lbl.textContent = nextCfg.running ? "Aktif & Siap Dipakai" : "Nonaktif";
      const tog = dlg.querySelector("#localApiToggle");
      if (tog && nextCfg.enabled !== undefined) tog.checked = Boolean(nextCfg.enabled);
      const nextInst = nextCfg.installedAgents || {};
      dlg.querySelectorAll(".lp-install-agent").forEach((b) => {
        const id = b.dataset.agent;
        const m = agentMeta[id];
        if (!m) return;
        const isDone = Boolean(nextInst[id]);
        b.textContent = isDone ? `✓ Terpasang di ${m.name} (Klik untuk perbarui)` : `⚡ Pasang ke ${m.name}`;
        if (isDone) {
          b.classList.remove("lic-btn-primary");
          b.style.borderColor = "rgba(16,185,129,0.5)";
          b.style.color = "var(--lp-emerald-text, #059669)";
        }
      });
      renderLicensePage();
    };

    dlg?.querySelector("#localApiToggle")?.addEventListener("change", async (ev) => {
      const enabled = Boolean(ev.currentTarget.checked);
      const res = await api.localApi.saveConfig({ enabled, port: portVal });
      if (!res?.ok) {
        ev.currentTarget.checked = !enabled;
        showDrawerMsg(false, "Gagal mengubah status jembatan Agent", res?.message || "Terjadi kesalahan saat memulai layanan lokal.");
        showToast("Gagal mengubah status jembatan Agent.");
        return;
      }
      syncDrawerFields(res.config || res);
      showDrawerMsg(
        true,
        enabled ? "Jembatan Agent Lokal Aktif" : "Jembatan Agent Lokal Dimatikan",
        enabled ? "Siap menerima perintah dari Antigravity, Cursor, atau Claude Desktop." : "Layanan lokal berhenti dengan aman."
      );
      showToast(enabled ? "Jembatan Agent Lokal aktif." : "Jembatan Agent Lokal dimatikan.");
    });

    dlg?.querySelectorAll(".lp-install-agent").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const agentId = btn.dataset.agent;
        const meta = agentMeta[agentId] || { name: agentId, nextStep: "" };
        btn.disabled = true;
        btn.textContent = `Memasang ke ${meta.name}…`;
        try {
          const res = await api.localApi.installToAgent(agentId);
          if (res?.config) syncDrawerFields(res.config);
          if (res?.ok) {
            showDrawerMsg(
              true,
              `Berhasil dipasang ke ${meta.name}!`,
              `${meta.nextStep}${res.configPath ? ` (Config tersimpan di: ${res.configPath})` : ""}`
            );
            showToast(`Berhasil dipasang ke ${meta.name}!`);
          } else {
            btn.textContent = `⚠ Gagal — Coba pasang ke ${meta.name} lagi`;
            showDrawerMsg(
              false,
              `Gagal memasang ke ${meta.name}`,
              res?.message || "Tidak dapat menulis file konfigurasi Agent. Pastikan aplikasi Agent tidak mengunci file config."
            );
            showToast(`Gagal memasang ke ${meta.name}.`);
          }
        } catch (err) {
          btn.textContent = `⚠ Gagal — Coba pasang ke ${meta.name} lagi`;
          showDrawerMsg(false, `Gagal memasang ke ${meta.name}`, String(err?.message || err));
          showToast(`Gagal memasang ke ${meta.name}.`);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function openCardlyDrawer(triggerEl) {
    if (!api?.cardly) return;
    const cfg = (await api.cardly.getConfig()) || {};
    st.cardlyCfg = cfg;

    const renderBalanceHtml = (bal) => {
      if (!bal) return "";
      if (!bal.ok) {
        return `<div class="lic-alert is-err" style="margin-top:12px;">${esc(bal.message || "Gagal memeriksa saldo Cardly.")}</div>`;
      }
      const cards = Array.isArray(bal.activeCards) ? bal.activeCards : [];
      return `
        <div style="margin-top:12px; padding:12px 14px; border-radius:10px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); font-size:12.5px;">
          <strong style="display:block; margin-bottom:4px;">Terhubung ke Cardly.digital</strong>
          <div>Saldo Sewa: <strong>Rp ${Number(bal.balance || 0).toLocaleString("id-ID")}</strong> · Biaya terbit: <strong>Rp ${Number(bal.cardPrice || 500).toLocaleString("id-ID")}/kartu</strong></div>
          <div style="margin-top:4px; opacity:0.85;">Kartu aktif: <strong>${cards.length}</strong>${cards.length ? ` (${cards.slice(0, 3).map((c) => `•••• ${esc(c.last4)}`).join(", ")}${cards.length > 3 ? ", …" : ""})` : ""}</div>
        </div>`;
    };

    openDrawer({
      title: "Integrasi Cardly.digital",
      triggerEl,
      focusSelector: "#cardlyApiKeyInp",
      bodyHtml: `
        <p style="margin:0 0 14px; font-size:13px; color:var(--text-secondary); line-height:1.55;">
          Masukkan <strong>API Key</strong> dari <strong>cardly.digital → Dashboard → Developer</strong>. Kunci disimpan terenkripsi lokal di Windows Anda dan tidak pernah dikirim ke server Arva Nexmus.
        </p>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div>
            <label for="cardlyApiKeyInp" style="display:block; font-size:12px; font-weight:600; margin-bottom:5px;">API Key Cardly (${cfg.configured ? `tersimpan: ${esc(cfg.maskedKey)}` : "cdl_live_..."})</label>
            <input id="cardlyApiKeyInp" type="password" class="input" placeholder="${cfg.configured ? "Kosongkan jika tidak ingin mengganti kunci" : "cdl_live_xxxxxxxxxxxxxxxx"}" autocomplete="off" style="width:100%;" />
          </div>
          <div>
            <label for="cardlyNameInp" style="display:block; font-size:12px; font-weight:600; margin-bottom:5px;">Nama Pemegang Kartu Default</label>
            <input id="cardlyNameInp" type="text" class="input" placeholder="Contoh: Budi Santoso" value="${esc(cfg.defaultCardholderName || "")}" style="width:100%;" />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div>
              <label for="cardlyZipInp" style="display:block; font-size:12px; font-weight:600; margin-bottom:5px;">Kode Pos (ZIP)</label>
              <input id="cardlyZipInp" type="text" class="input" placeholder="10001" value="${esc(cfg.defaultZipCode || "10001")}" style="width:100%;" />
            </div>
            <div>
              <label for="cardlyCatInp" style="display:block; font-size:12px; font-weight:600; margin-bottom:5px;">Kategori Kartu</label>
              <input id="cardlyCatInp" type="text" class="input" placeholder="Advertising & Marketing" value="${esc(cfg.defaultCategory || "Advertising & Marketing")}" style="width:100%;" />
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
            <button type="button" class="lic-btn lic-btn-primary" id="btnCardlySaveTest">Simpan &amp; Cek Saldo</button>
            ${cfg.configured ? `<button type="button" class="lic-btn" id="btnCardlyCheckOnly">Cek Saldo</button><button type="button" class="lic-btn" id="btnCardlyClearKey" style="color:#dc2626;">Hapus Key</button>` : ""}
          </div>
          <div id="cardlyDrawerResult">${renderBalanceHtml(st.cardlyBalance)}</div>
        </div>
      `,
    });

    const dlg = $("licDrawer");
    const resBox = dlg?.querySelector("#cardlyDrawerResult");

    dlg?.querySelector("#btnCardlySaveTest")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = "Menyimpan…";
      try {
        const apiKey = (dlg.querySelector("#cardlyApiKeyInp")?.value || "").trim();
        const defaultCardholderName = (dlg.querySelector("#cardlyNameInp")?.value || "").trim();
        const defaultZipCode = (dlg.querySelector("#cardlyZipInp")?.value || "").trim();
        const defaultCategory = (dlg.querySelector("#cardlyCatInp")?.value || "").trim();

        const saved = await api.cardly.saveConfig({
          ...(apiKey ? { apiKey } : {}),
          defaultCardholderName,
          defaultZipCode,
          defaultCategory,
        });
        if (!saved?.ok) {
          if (resBox) resBox.innerHTML = `<div class="lic-alert is-err" style="margin-top:12px;">${esc(saved?.message || "Gagal menyimpan.")}</div>`;
          return;
        }
        st.cardlyCfg = saved.config;
        if (saved.config?.configured) {
          btn.textContent = "Mengecek saldo…";
          const bal = await api.cardly.testAndBalance({});
          st.cardlyBalance = bal;
          if (resBox) resBox.innerHTML = renderBalanceHtml(bal);
          if (bal?.ok) showToast("Cardly berhasil terhubung & saldo terverifikasi!");
        } else {
          showToast("Pengaturan Cardly disimpan.");
        }
        renderLicensePage();
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan & Cek Saldo";
      }
    });

    dlg?.querySelector("#btnCardlyCheckOnly")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = "Mengecek…";
      try {
        const bal = await api.cardly.testAndBalance({});
        st.cardlyBalance = bal;
        if (resBox) resBox.innerHTML = renderBalanceHtml(bal);
        renderLicensePage();
      } finally {
        btn.disabled = false;
        btn.textContent = "Cek Saldo";
      }
    });

    dlg?.querySelector("#btnCardlyClearKey")?.addEventListener("click", async () => {
      if (!confirm("Hapus API Key Cardly dari perangkat ini?")) return;
      const r = await api.cardly.clearKey();
      st.cardlyCfg = r?.config || { configured: false };
      st.cardlyBalance = null;
      showToast("API Key Cardly dihapus dari perangkat.");
      dlg.close();
      renderLicensePage();
    });
  }

  async function refreshImapState() {
    try {
      const r = await api?.imapOtp?.getConfig?.();
      if (r?.config) {
        st.imapCfg = r.config;
        renderLicensePage();
      }
    } catch {
      /* ignore */
    }
  }

  function openImapConfigDrawer(triggerEl) {
    const cfg = st.imapCfg || {};
    const html = `
      <p style="font-size:13px; color:var(--lp-sub); margin:0 0 14px; line-height:1.5;">
        Setup 1× secara global untuk membaca kode OTP email semua akun Muse (mode <strong>read-only IMAP</strong>). Mendukung domain <strong>Catch-All</strong> agar alias <code>*@domainanda.com</code> bisa dibuat 1 klik di Kelola Akun.
        <button type="button" class="lic-link" id="btnLpImapOpenGuide" style="margin-left:4px;">Lihat panduan lengkap &#x2197;</button>
      </p>

      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px;">
        <button type="button" class="lic-btn" data-lp-imap-preset="zoho" style="min-height:30px; font-size:12px;">Zoho</button>
        <button type="button" class="lic-btn" data-lp-imap-preset="gmail" style="min-height:30px; font-size:12px;">Gmail</button>
        <button type="button" class="lic-btn" data-lp-imap-preset="outlook" style="min-height:30px; font-size:12px;">Outlook</button>
        <button type="button" class="lic-btn" data-lp-imap-preset="yandex" style="min-height:30px; font-size:12px;">Yandex</button>
      </div>

      <div style="display:grid; grid-template-columns:minmax(0,1.6fr) 90px; gap:10px; margin-bottom:12px;">
        <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600;">
          Host IMAP (TLS)
          <input id="lpImapHost" class="input" type="text" value="${esc(cfg.host || "")}" placeholder="imap.zoho.com" />
        </label>
        <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600;">
          Port
          <input id="lpImapPort" class="input" type="number" value="${esc(String(cfg.port || 993))}" />
        </label>
      </div>

      <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600; margin-bottom:12px;">
        Email / Username IMAP
        <input id="lpImapUser" class="input" type="email" value="${esc(cfg.user || "")}" placeholder="admin@domainanda.com" />
      </label>

      <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600; margin-bottom:12px;">
        App Password IMAP
        <input id="lpImapPass" class="input" type="password" autocomplete="off" placeholder="${cfg.hasPassword ? "Tersimpan — kosongkan jika tidak diubah" : "Masukkan App Password"}" />
      </label>

      <label style="display:grid; gap:5px; font-size:12.5px; font-weight:600; margin-bottom:14px;">
        Domain Catch-All (Opsional)
        <input id="lpImapDomain" class="input" type="text" value="${esc(cfg.catchAllDomain || "")}" placeholder="Contoh: domainanda.com (tanpa @)" />
        <small style="font-weight:400; color:var(--lp-sub);">Aktifkan Catch-All di Zoho/Cloudflare menuju inbox ini agar tombol buat alias otomatis muncul saat Tambah Akun.</small>
      </label>

      <div id="lpImapResult"></div>

      <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:16px;">
        ${cfg.hasPassword ? `<button type="button" class="lic-btn" id="btnLpImapClear" style="color:var(--lp-err-text);">Hapus Password</button>` : ""}
        <button type="button" class="lic-btn lic-btn-primary" id="btnLpImapSaveTest">Simpan &amp; Uji Koneksi</button>
      </div>
    `;

    openDrawer({ title: "Pengaturan Email & OTP Global", bodyHtml: html, triggerEl });
    const dlg = $("licDrawer");
    const hostInp = dlg?.querySelector("#lpImapHost");
    const portInp = dlg?.querySelector("#lpImapPort");
    const userInp = dlg?.querySelector("#lpImapUser");
    const passInp = dlg?.querySelector("#lpImapPass");
    const domInp = dlg?.querySelector("#lpImapDomain");
    const resBox = dlg?.querySelector("#lpImapResult");

    const PRESETS = {
      zoho: { host: "imap.zoho.com", port: 993 },
      gmail: { host: "imap.gmail.com", port: 993 },
      outlook: { host: "outlook.office365.com", port: 993 },
      yandex: { host: "imap.yandex.com", port: 993 },
    };

    const openImapGuideUrl = () => {
      const base = String(st.appState?.license?.serverUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/+$/, "");
      const url = `${base}/panduan-email-otp`;
      if (api?.openExternal) void api.openExternal(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    };
    dlg?.querySelector("#btnLpImapOpenGuide")?.addEventListener("click", openImapGuideUrl);

    dlg?.querySelectorAll("[data-lp-imap-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = PRESETS[btn.dataset.lpImapPreset];
        if (!p) return;
        if (hostInp) hostInp.value = p.host;
        if (portInp) portInp.value = String(p.port);
      });
    });

    dlg?.querySelector("#btnLpImapSaveTest")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = "Menyimpan…";
      try {
        const saved = await api.imapOtp.saveConfig({
          host: hostInp?.value.trim() || "",
          port: Number(portInp?.value || 993),
          user: userInp?.value.trim() || "",
          password: passInp?.value || "",
          catchAllDomain: domInp?.value.trim() || "",
        });
        st.imapCfg = saved?.config || st.imapCfg;
        if (typeof window.__arvaRefreshCatchAll === "function") {
          window.__arvaRefreshCatchAll(st.imapCfg?.catchAllDomain || "");
        }
        renderLicensePage();
        btn.textContent = "Menguji IMAP…";
        const testRes = await api.imapOtp.fetchOtps({ limit: 3 });
        if (resBox) {
          resBox.innerHTML = `<div class="lic-alert ${testRes?.ok ? "" : "is-err"}" style="margin-top:8px;">${esc(testRes?.message || (testRes?.ok ? "Koneksi IMAP berhasil!" : "Gagal terhubung ke IMAP."))}</div>`;
        }
        if (testRes?.ok) showToast("Email & OTP Global (IMAP) berhasil terhubung!");
      } catch (err) {
        if (resBox) resBox.innerHTML = `<div class="lic-alert is-err" style="margin-top:8px;">${esc(err?.message || "Gagal menyimpan.")}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan & Uji Koneksi";
      }
    });

    dlg?.querySelector("#btnLpImapClear")?.addEventListener("click", async () => {
      const saved = await api.imapOtp.saveConfig({ clearPassword: true });
      st.imapCfg = saved?.config || {};
      showToast("Password IMAP dihapus dari perangkat.");
      dlg.close();
      renderLicensePage();
    });
  }

  // ==================== HOOKS FROM APP.JS ====================
  function onAppState(d) {
    st.appState = d;
    if (d?.license) {
      st.licenseCheckState = d.license.activated ? "ready" : "ready";
    }
    renderLicensePage();
  }

  function onUpdateState(info) {
    if (!info) return;
    if (info.checking) {
      st.updateCheckState = "checking";
      renderLicensePage();
      return;
    }
    st.updateData = info;
    if (info.ok === false) {
      st.updateCheckState = "failed";
    } else if (info.updateAvailable) {
      st.updateCheckState = "available";
    } else {
      st.updateCheckState = "up_to_date";
    }
    renderLicensePage();
  }

  function onUpdateProgress({ show, percent, text, installing }) {
    if (installing !== undefined) st.installing = Boolean(installing);
    st.progressShow = Boolean(show);
    if (percent !== undefined) st.progressPercent = Number(percent) || 0;
    if (text !== undefined) st.progressText = String(text || "");
    renderLicensePage();
  }

  function bindEvents() {
    const root = $("licensePageRoot");
    if (root) {
      root.addEventListener("click", async (ev) => {
        const btn = ev.target.closest("button");
        if (!btn || btn.disabled) return;

        if (btn.id === "lpDetailBtn") {
          openLicenseDetailDrawer(btn);
        } else if (btn.id === "lpCardlyConfigBtn") {
          void openCardlyDrawer(btn);
        } else if (btn.id === "lpImapConfigBtn") {
          openImapConfigDrawer(btn);
        } else if (btn.id === "lpImapGuideBtn") {
          const base = String(st.appState?.license?.serverUrl || "https://nexmus.arvakreasidigital.tech").replace(/\/+$/, "");
          const url = `${base}/panduan-email-otp`;
          if (api?.openExternal) void api.openExternal(url);
          else window.open(url, "_blank", "noopener,noreferrer");
        } else if (btn.id === "lpLocalApiConfigBtn") {
          void openLocalApiDrawer(btn);
        } else if (btn.id === "lpHistoryBtn") {
          openHistoryDrawer(btn);
        } else if (btn.id === "lpWorkspaceMenuBtn") {
          openWorkspaceOptionsModal(btn);
        } else if (btn.id === "lpCheckUpdateBtn") {
          if (typeof window.__arvaCheckUpdate === "function") {
            void window.__arvaCheckUpdate(true);
          }
        } else if (btn.id === "lpInstallBtn") {
          if (typeof window.__arvaInstallUpdate === "function") {
            void window.__arvaInstallUpdate();
          }
        } else if (btn.id === "lpRetryLicBtn") {
          st.licenseCheckState = "checking";
          renderLicensePage();
          try {
            const lic = await api.getLicenseStatus();
            st.licenseCheckState = lic ? "ready" : "failed";
            if (st.appState) st.appState.license = lic;
            if (typeof window.__arvaRefresh === "function") await window.__arvaRefresh();
          } catch {
            st.licenseCheckState = "failed";
            renderLicensePage();
          }
        }
      });
    }

    const dlg = $("licDrawer");
    if (dlg) {
      dlg.addEventListener("click", (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      dlg.addEventListener("close", () => {
        // Auto re-mask secrets by clearing drawer DOM on close & restore focus to trigger
        dlg.innerHTML = "";
        const trig = st.lastTriggerEl;
        st.lastTriggerEl = null;
        if (trig && document.contains(trig)) {
          try { trig.focus(); } catch {}
        }
      });
    }
  }

  window.__arvaLicenseOnState = onAppState;
  window.__arvaLicenseOnUpdate = onUpdateState;
  window.__arvaLicenseOnProgress = onUpdateProgress;
  window.__arvaOpenImapSettings = () => {
    if (typeof window.__arvaNavigate === "function") window.__arvaNavigate("license");
    void refreshImapState().then(() => openImapConfigDrawer(null));
  };
  window.__arvaOnShowLicense = () => {
    void refreshCardlyState();
    void refreshLocalApiState();
    void refreshImapState();
    renderLicensePage();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindEvents();
      void refreshCardlyState();
      void refreshLocalApiState();
      void refreshImapState();
    });
  } else {
    bindEvents();
    void refreshCardlyState();
    void refreshLocalApiState();
    void refreshImapState();
  }
})();
