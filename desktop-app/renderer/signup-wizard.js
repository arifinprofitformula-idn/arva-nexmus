/* ==================== ARVA NEXMUS — NATIVE GUIDED SIGNUP WIZARD UI ==================== */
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

  const MONTHS = [
    ["January", "Januari"],
    ["February", "Februari"],
    ["March", "Maret"],
    ["April", "April"],
    ["May", "Mei"],
    ["June", "Juni"],
    ["July", "Juli"],
    ["August", "Agustus"],
    ["September", "September"],
    ["October", "Oktober"],
    ["November", "November"],
    ["December", "Desember"],
  ];

  const wz = {
    accountId: "",
    accountLabel: "",
    step: "idle", // loading | email | otp | meta_continue | birthday | identity | age_confirm | submitting | error_modal | captcha | ready | fatal | closed
    message: "",
    inlineError: "",
    errorTitle: "",
    errorDetail: "",
    metaAccountInfo: "",
    hasCreateNew: true,
    loadingSlow: false,
    browserVisible: false,
    busy: false,
    cardlyLoaded: false,
    cardlyConfigured: false,
    cardlyBalance: null,
    cardlyCards: [],
    cardlySelectedId: "", // "" = create new card automatically
    cardlyStatus: "",
    cardlyResultMsg: "",
    cardlyResultOk: false,
    draft: {
      email: "",
      otp: "",
      firstName: "",
      lastName: "",
      month: "September",
      day: "12",
      year: "1995",
    },
  };

  function stepIndex(step) {
    if (step === "email" || step === "loading") return 1;
    if (step === "otp") return 2;
    if (step === "meta_continue" || step === "birthday" || step === "identity" || step === "age_confirm" || step === "error_modal") return 3;
    if (step === "ready") return 4;
    return 1;
  }

  function renderWizard() {
    const dlg = $("signupWizardModal");
    if (!dlg || !dlg.open) return;

    const idx = stepIndex(wz.step);
    const stepCls = (n) => (wz.step === "ready" || n < idx ? "is-done" : n === idx ? "is-active" : "");

    let bodyHtml = "";

    if (wz.step === "loading" || wz.step === "submitting") {
      bodyHtml = `
        <div class="sw-center-box">
          <div class="sw-spinner" aria-hidden="true"></div>
          <h4 class="sw-title">${wz.step === "submitting" ? "Memproses ke Muse…" : "Menyiapkan Pendaftaran…"}</h4>
          <p class="sw-desc">${esc(wz.message || "Mohon tunggu sebentar…")}</p>
          ${
            wz.step === "loading" && wz.loadingSlow
              ? `<div class="sw-alert is-warn" style="margin-top:14px; text-align:left;">
                   Halaman Muse membutuhkan waktu lebih lama atau menampilkan langkah khusus. Klik <strong>Tampilkan Browser</strong> untuk memeriksa langsung.
                 </div>
                 <div class="sw-actions" style="margin-top:12px;">
                   <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>
                   <button type="button" class="sw-btn sw-btn-primary" id="swShowBrowserErr">Tampilkan Browser</button>
                 </div>`
              : ""
          }
        </div>
      `;
    } else if (wz.step === "meta_continue") {
      const detectedEmail = wz.metaAccountInfo || wz.draft.email || "Akun Meta Anda";
      bodyHtml = `
        <h4 class="sw-title">Akun Meta Ditemukan</h4>
        <p class="sw-desc" style="margin-top:4px; margin-bottom:14px;">Meta menemukan akun yang sudah terhubung dengan informasi Anda. Anda dapat langsung menggunakan Muse dengan akun ini atau membuat akun baru.</p>
        ${wz.inlineError ? `<div class="sw-alert is-err" style="margin-bottom:12px;">${esc(wz.inlineError)}</div>` : ""}
        <div class="sw-tip" style="margin-bottom:16px; align-items:center;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <div>
            <strong>${esc(detectedEmail)}</strong><br/>
            <span style="opacity:0.85;">Akun Meta terdeteksi · 1 profil akan mendapat akses ke Muse</span>
          </div>
        </div>
        <div class="sw-actions" style="flex-wrap:wrap;">
          ${
            wz.hasCreateNew
              ? `<button type="button" class="sw-btn sw-btn-secondary" id="swMetaCreateNewBtn" ${wz.busy ? "disabled" : ""}>Buat Akun Baru</button>`
              : `<button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>`
          }
          <button type="button" class="sw-btn sw-btn-primary" id="swMetaContinueBtn" ${wz.busy ? "disabled" : ""}>${wz.busy ? "Melanjutkan…" : "Lanjutkan dengan Akun Ini"}</button>
        </div>
      `;
    } else if (wz.step === "age_confirm") {
      const cardlySection = wz.cardlyConfigured
        ? `
          <div style="margin:12px 0 14px; padding:12px 14px; border-radius:12px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
              <strong style="font-size:13px;">Verifikasi Otomatis via Cardly.digital</strong>
              ${
                wz.cardlyBalance
                  ? `<span style="font-size:11.5px; opacity:0.85;">Saldo: Rp ${Number(wz.cardlyBalance.balance || 0).toLocaleString("id-ID")}</span>`
                  : ""
              }
            </div>
            <div class="sw-field" style="margin-bottom:10px;">
              <label for="swCardlySel" style="font-size:12px;">Pilih sumber kartu virtual Visa</label>
              <select id="swCardlySel" class="sw-select" ${wz.busy ? "disabled" : ""}>
                <option value="" ${!wz.cardlySelectedId ? "selected" : ""}>Buat kartu baru otomatis${wz.cardlyBalance?.cardPrice ? ` (Rp ${Number(wz.cardlyBalance.cardPrice).toLocaleString("id-ID")})` : ""}</option>
                ${(wz.cardlyCards || [])
                  .map(
                    (c) =>
                      `<option value="${esc(c.id)}" ${wz.cardlySelectedId === c.id ? "selected" : ""}>Kartu aktif · ${esc(String(c.brand || "Visa").toUpperCase())} •••• ${esc(c.last4)} (${esc(c.title || c.id)})</option>`
                  )
                  .join("")}
              </select>
            </div>
            ${wz.cardlyStatus ? `<div style="font-size:12px; color:#047857; margin-bottom:8px;">${esc(wz.cardlyStatus)}</div>` : ""}
            ${
              wz.cardlyResultMsg
                ? `<div class="sw-alert ${wz.cardlyResultOk ? "is-ok" : "is-err"}" style="margin-bottom:8px;">${esc(wz.cardlyResultMsg)}</div>`
                : ""
            }
            <button type="button" class="sw-btn sw-btn-emerald" id="swCardlyVerifyBtn" style="width:100%;" ${wz.busy ? "disabled" : ""}>
              ${wz.busy ? "Memproses Kartu Cardly…" : "Verifikasi Otomatis dengan Cardly"}
            </button>
          </div>
        `
        : `
          <div class="sw-tip" style="margin-bottom:14px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
            <div><strong>Ingin isi kartu otomatis?</strong> Hubungkan API Key <strong>Cardly.digital</strong> di menu <em>Lisensi &amp; Pengaturan</em>.</div>
          </div>
        `;

      bodyHtml = `
        <h4 class="sw-title">Verifikasi Usia Diperlukan oleh Meta</h4>
        <div class="sw-alert is-warn" style="margin-bottom:12px;">
          Meta meminta konfirmasi usia (Video Selfie, Foto ID, Kartu Kredit, atau tautkan Instagram/Facebook). Anda dapat menggunakan <strong>Cardly.digital</strong> otomatis di bawah atau selesaikan langsung di jendela Muse.
        </div>
        ${cardlySection}
        <p class="sw-desc" style="margin-bottom:14px;">Setelah verifikasi selesai dan masuk ke halaman chat Muse, wizard akan otomatis menandai akun ini <strong>Siap Pakai (Live)</strong>.</p>
        <div class="sw-actions">
          <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Tutup Wizard</button>
          <button type="button" class="sw-btn sw-btn-primary" id="swShowBrowserErr">Fokus ke Jendela Muse</button>
        </div>
      `;
    } else if (wz.step === "birthday") {
      const years = [];
      for (let y = 2007; y >= 1955; y--) years.push(y);
      const days = [];
      for (let d = 1; d <= 31; d++) days.push(d);

      bodyHtml = `
        <form id="swFormBirthday" autocomplete="off">
          <h4 class="sw-title">Tanggal Lahir Anda</h4>
          <p class="sw-desc" style="margin-top:4px; margin-bottom:14px;">Muse meminta konfirmasi tanggal lahir untuk membuat akun Meta Anda (informasi ini tidak bersifat publik).</p>
          ${wz.inlineError ? `<div class="sw-alert is-err" style="margin-bottom:12px;">${esc(wz.inlineError)}</div>` : ""}
          <div class="sw-field" style="margin-bottom:16px;">
            <label>Tanggal Lahir</label>
            <div class="sw-row-3">
              <select id="swMonth" class="sw-select">
                ${MONTHS.map(([val, lbl]) => `<option value="${val}" ${wz.draft.month === val ? "selected" : ""}>${lbl}</option>`).join("")}
              </select>
              <select id="swDay" class="sw-select">
                ${days.map((d) => `<option value="${d}" ${String(wz.draft.day) === String(d) ? "selected" : ""}>${d}</option>`).join("")}
              </select>
              <select id="swYear" class="sw-select">
                ${years.map((y) => `<option value="${y}" ${String(wz.draft.year) === String(y) ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="sw-actions">
            <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>
            <button type="submit" class="sw-btn sw-btn-emerald" ${wz.busy ? "disabled" : ""}>${wz.busy ? "Mengonfirmasi…" : "Konfirmasi & Buat Akun"}</button>
          </div>
        </form>
      `;
    } else if (wz.step === "email") {
      bodyHtml = `
        <form id="swFormEmail" autocomplete="off">
          <h4 class="sw-title">Masuk atau Daftar Akun Muse</h4>
          <p class="sw-desc" style="margin-top:4px; margin-bottom:14px;">Masukkan email Anda. Jika email sudah terdaftar cukup verifikasi OTP untuk langsung masuk; jika akun baru, lanjut lengkapi identitas.</p>
          ${wz.inlineError ? `<div class="sw-alert is-err" style="margin-bottom:12px;">${esc(wz.inlineError)}</div>` : ""}
          <div class="sw-field" style="margin-bottom:12px;">
            <label for="swEmailInp">Alamat Email</label>
            <input id="swEmailInp" class="sw-input" type="email" placeholder="nama@gmail.com" value="${esc(wz.draft.email)}" required autofocus />
          </div>
          <div class="sw-tip" style="margin-bottom:16px;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
            <div><strong>Tips:</strong> Gunakan alamat <strong>Gmail (@gmail.com)</strong> agar kode OTP cepat masuk dan pendaftaran lebih lancar tanpa pembatasan.</div>
          </div>
          <div class="sw-actions">
            <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>
            <button type="submit" class="sw-btn sw-btn-primary" ${wz.busy ? "disabled" : ""}>${wz.busy ? "Mengirim…" : "Kirim Kode Verifikasi"}</button>
          </div>
        </form>
      `;
    } else if (wz.step === "otp") {
      bodyHtml = `
        <form id="swFormOtp" autocomplete="off">
          <h4 class="sw-title">Masukkan Kode Verifikasi (OTP)</h4>
          <p class="sw-desc" style="margin-top:4px; margin-bottom:14px;">Cek kotak masuk <strong>${esc(wz.draft.email || "email Anda")}</strong> lalu masukkan kode 6 digit dari Muse.</p>
          ${wz.inlineError ? `<div class="sw-alert is-err" style="margin-bottom:12px;">${esc(wz.inlineError)}</div>` : ""}
          <div class="sw-field" style="margin-bottom:16px;">
            <label for="swOtpInp">Kode Verifikasi 6 Digit</label>
            <input id="swOtpInp" class="sw-input sw-otp-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" value="${esc(wz.draft.otp)}" required autofocus />
          </div>
          <div class="sw-actions">
            <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>
            <button type="submit" class="sw-btn sw-btn-primary" ${wz.busy ? "disabled" : ""}>${wz.busy ? "Memverifikasi…" : "Verifikasi Kode"}</button>
          </div>
        </form>
      `;
    } else if (wz.step === "identity") {
      const years = [];
      for (let y = 2007; y >= 1955; y--) years.push(y);
      const days = [];
      for (let d = 1; d <= 31; d++) days.push(d);

      bodyHtml = `
        <form id="swFormIdentity" autocomplete="off">
          <h4 class="sw-title">Lengkapi Identitas Akun</h4>
          <p class="sw-desc" style="margin-top:4px; margin-bottom:14px;">Langkah terakhir — isi nama dan tanggal lahir untuk membuat akun Muse Anda.</p>
          ${wz.inlineError ? `<div class="sw-alert is-err" style="margin-bottom:12px;">${esc(wz.inlineError)}</div>` : ""}
          <div class="sw-row-2" style="margin-bottom:12px;">
            <div class="sw-field">
              <label for="swFirstName">Nama Depan</label>
              <input id="swFirstName" class="sw-input" type="text" placeholder="Contoh: Raka" value="${esc(wz.draft.firstName)}" required autofocus />
            </div>
            <div class="sw-field">
              <label for="swLastName">Nama Belakang</label>
              <input id="swLastName" class="sw-input" type="text" placeholder="Contoh: Pratama" value="${esc(wz.draft.lastName)}" required />
            </div>
          </div>
          <div class="sw-field" style="margin-bottom:16px;">
            <label>Tanggal Lahir</label>
            <div class="sw-row-3">
              <select id="swMonth" class="sw-select">
                ${MONTHS.map(([val, lbl]) => `<option value="${val}" ${wz.draft.month === val ? "selected" : ""}>${lbl}</option>`).join("")}
              </select>
              <select id="swDay" class="sw-select">
                ${days.map((d) => `<option value="${d}" ${String(wz.draft.day) === String(d) ? "selected" : ""}>${d}</option>`).join("")}
              </select>
              <select id="swYear" class="sw-select">
                ${years.map((y) => `<option value="${y}" ${String(wz.draft.year) === String(y) ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="sw-actions">
            <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Batal</button>
            <button type="submit" class="sw-btn sw-btn-emerald" ${wz.busy ? "disabled" : ""}>${wz.busy ? "Membuat akun…" : "Buat Akun Muse"}</button>
          </div>
        </form>
      `;
    } else if (wz.step === "error_modal") {
      bodyHtml = `
        <h4 class="sw-title">Pendaftaran Belum Berhasil</h4>
        <div class="sw-alert is-err">
          <strong>${esc(wz.errorTitle || "Terjadi kendala di server Muse")}</strong><br/>
          ${esc(wz.errorDetail || "Server Muse menolak permintaan pendaftaran saat ini.")}
        </div>
        <p class="sw-desc">Pastikan menggunakan alamat <strong>Gmail (@gmail.com)</strong> atau coba ganti profil VPS lain jika terkena batas pendaftaran Muse. Anda juga bisa membuka tampilan browser asli untuk memeriksa detailnya.</p>
        <div class="sw-actions">
          <button type="button" class="sw-btn sw-btn-secondary" id="swShowBrowserErr">Tampilkan Browser</button>
          <button type="button" class="sw-btn sw-btn-primary" id="swDismissErrBtn">Coba Lagi</button>
        </div>
      `;
    } else if (wz.step === "captcha") {
      bodyHtml = `
        <h4 class="sw-title">Verifikasi Manusia Diperlukan</h4>
        <div class="sw-alert is-warn">
          Muse menampilkan pemeriksaan keamanan (CAPTCHA). Jendela browser Muse sudah ditampilkan ke depan — silakan selesaikan langsung di sana, wizard akan otomatis melanjutkan setelah selesai.
        </div>
        <div class="sw-actions">
          <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Tutup Wizard</button>
        </div>
      `;
    } else if (wz.step === "ready") {
      bodyHtml = `
        <div class="sw-center-box">
          <div class="sw-alert is-ok" style="width:100%;">
            <strong>Akun ${esc(wz.accountLabel)} Siap Pakai (Live)!</strong><br/>
            Status akun sudah diperbarui otomatis dan langsung siap digunakan di <strong>NexPool</strong>.
          </div>
        </div>
        <div class="sw-actions">
          <button type="button" class="sw-btn sw-btn-secondary" data-sw-close>Selesai</button>
          <button type="button" class="sw-btn sw-btn-emerald" id="swOpenMuseNow">Buka Muse Sekarang</button>
        </div>
      `;
    } else {
      bodyHtml = `
        <h4 class="sw-title">Sesi Pendaftaran Berhenti</h4>
        <div class="sw-alert is-err">${esc(wz.message || "Gagal menjalankan sesi pendaftaran.")}</div>
        <div class="sw-actions">
          <button type="button" class="sw-btn sw-btn-primary" data-sw-close>Tutup</button>
        </div>
      `;
    }

    dlg.innerHTML = `
      <div class="sw-head">
        <div class="sw-head-left">
          <h3>Masuk / Daftar Muse — ${esc(wz.accountLabel)}</h3>
          <p>Terhubung melalui jalur VPS terisolasi</p>
        </div>
        <div class="sw-head-actions">
          ${
            wz.step !== "ready" && wz.step !== "fatal" && wz.step !== "closed"
              ? `<button type="button" class="sw-btn-ghost-dark" id="swToggleBrowserBtn">${wz.browserVisible ? "Sembunyikan Browser" : "Tampilkan Browser"}</button>`
              : ""
          }
          <button type="button" class="sw-close" data-sw-close aria-label="Tutup">&times;</button>
        </div>
      </div>

      <div class="sw-stepper" aria-label="Tahapan pendaftaran">
        <div class="sw-step ${stepCls(1)}"><span class="sw-step-num">1</span><span>Email</span></div>
        <div class="sw-step ${stepCls(2)}"><span class="sw-step-num">2</span><span>OTP</span></div>
        <div class="sw-step ${stepCls(3)}"><span class="sw-step-num">3</span><span>Identitas</span></div>
        <div class="sw-step ${stepCls(4)}"><span class="sw-step-num">4</span><span>Selesai</span></div>
      </div>

      <div class="sw-body">${bodyHtml}</div>
    `;

    bindWizardEvents(dlg);
  }

  function closeWizard() {
    const dlg = $("signupWizardModal");
    if (wz.accountId && wz.step !== "ready") {
      void api.signupWizard?.cancel(wz.accountId);
    }
    wz.step = "idle";
    wz.busy = false;
    if (dlg?.open) dlg.close();
  }

  function bindWizardEvents(dlg) {
    dlg.querySelectorAll("[data-sw-close]").forEach((btn) => {
      btn.addEventListener("click", closeWizard);
    });

    dlg.querySelector("#swToggleBrowserBtn")?.addEventListener("click", async () => {
      const r = await api.signupWizard.toggleBrowser({ accountId: wz.accountId });
      if (r?.ok) {
        wz.browserVisible = Boolean(r.browserVisible);
        renderWizard();
      }
    });

    dlg.querySelector("#swShowBrowserErr")?.addEventListener("click", async () => {
      const r = await api.signupWizard.toggleBrowser({ accountId: wz.accountId, show: true });
      if (r?.ok) {
        wz.browserVisible = true;
        renderWizard();
      }
    });

    dlg.querySelector("#swDismissErrBtn")?.addEventListener("click", async () => {
      await api.signupWizard.dismissError(wz.accountId);
    });

    dlg.querySelector("#swOpenMuseNow")?.addEventListener("click", async () => {
      const id = wz.accountId;
      closeWizard();
      await api.openMuseAccount(id);
      if (typeof window.__arvaRefresh === "function") await window.__arvaRefresh();
    });

    dlg.querySelector("#swFormEmail")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (wz.busy) return;
      const email = ($("swEmailInp")?.value || "").trim();
      wz.draft.email = email;
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.submitEmail({ accountId: wz.accountId, email });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal mengirim email.";
        renderWizard();
      }
    });

    dlg.querySelector("#swFormOtp")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (wz.busy) return;
      const code = ($("swOtpInp")?.value || "").trim();
      wz.draft.otp = code;
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.submitOtp({ accountId: wz.accountId, code });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal memverifikasi kode.";
        renderWizard();
      }
    });

    dlg.querySelector("#swCardlySel")?.addEventListener("change", (ev) => {
      wz.cardlySelectedId = String(ev.target?.value || "");
    });

    dlg.querySelector("#swCardlyVerifyBtn")?.addEventListener("click", async () => {
      if (wz.busy || !api?.signupWizard?.verifyAgeWithCardly) return;
      wz.busy = true;
      wz.cardlyResultMsg = "";
      wz.cardlyStatus = "Menyiapkan kartu virtual Cardly…";
      renderWizard();
      try {
        const r = await api.signupWizard.verifyAgeWithCardly({
          accountId: wz.accountId,
          cardId: wz.cardlySelectedId || "",
        });
        // Anti-double-charge: if Cardly already created a card (even if reveal failed), auto-select it for free retry!
        if (r?.cardId) {
          wz.cardlySelectedId = r.cardId;
          if (!(wz.cardlyCards || []).some((c) => c.id === r.cardId)) {
            wz.cardlyCards = [
              { id: r.cardId, brand: "visa", last4: r.last4 || "baru", title: "Kartu baru (siap pakai ulang)" },
              ...(wz.cardlyCards || []),
            ];
          }
        }
        wz.cardlyResultOk = Boolean(r?.ok);
        wz.cardlyResultMsg = r?.message || (r?.ok ? "Kartu berhasil diterapkan." : "Gagal memproses kartu Cardly.");
        wz.cardlyStatus = "";
      } catch (err) {
        wz.cardlyResultOk = false;
        wz.cardlyResultMsg = String(err?.message || err || "Gagal memproses kartu Cardly.");
        wz.cardlyStatus = "";
      } finally {
        wz.busy = false;
        renderWizard();
      }
    });

    dlg.querySelector("#swMetaContinueBtn")?.addEventListener("click", async () => {
      if (wz.busy) return;
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.chooseMetaAccount({ accountId: wz.accountId, action: "continue" });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal melanjutkan dengan akun Meta.";
        renderWizard();
      }
    });

    dlg.querySelector("#swMetaCreateNewBtn")?.addEventListener("click", async () => {
      if (wz.busy) return;
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.chooseMetaAccount({ accountId: wz.accountId, action: "create_new" });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal memilih buat akun baru.";
        renderWizard();
      }
    });

    dlg.querySelector("#swFormBirthday")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (wz.busy) return;
      wz.draft.month = $("swMonth")?.value || "September";
      wz.draft.day = $("swDay")?.value || "12";
      wz.draft.year = $("swYear")?.value || "1995";
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.submitIdentity({
        accountId: wz.accountId,
        birthdayOnly: true,
        month: wz.draft.month,
        day: wz.draft.day,
        year: wz.draft.year,
      });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal mengirim tanggal lahir.";
        renderWizard();
      }
    });

    dlg.querySelector("#swFormIdentity")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (wz.busy) return;
      wz.draft.firstName = ($("swFirstName")?.value || "").trim();
      wz.draft.lastName = ($("swLastName")?.value || "").trim();
      wz.draft.month = $("swMonth")?.value || "September";
      wz.draft.day = $("swDay")?.value || "12";
      wz.draft.year = $("swYear")?.value || "1995";
      wz.busy = true;
      wz.inlineError = "";
      renderWizard();
      const r = await api.signupWizard.submitIdentity({
        accountId: wz.accountId,
        firstName: wz.draft.firstName,
        lastName: wz.draft.lastName,
        month: wz.draft.month,
        day: wz.draft.day,
        year: wz.draft.year,
      });
      wz.busy = false;
      if (!r?.ok) {
        wz.inlineError = r?.message || "Gagal mengirim identitas.";
        renderWizard();
      }
    });
  }

  async function openSignupWizard(account) {
    const dlg = $("signupWizardModal");
    if (!dlg || !api?.signupWizard) return false;

    wz.accountId = account.id;
    wz.accountLabel = account.label || "Akun Muse";
    wz.step = "loading";
    wz.message = "Menghubungkan sesi pendaftaran terisolasi melalui VPS…";
    wz.inlineError = "";
    wz.errorTitle = "";
    wz.errorDetail = "";
    wz.browserVisible = false;
    wz.busy = false;
    wz.cardlyLoaded = false;
    wz.cardlyStatus = "";
    wz.cardlyResultMsg = "";
    wz.cardlyResultOk = false;
    wz.cardlySelectedId = "";
    wz.draft = {
      email: account.email || "",
      otp: "",
      firstName: "",
      lastName: "",
      month: "September",
      day: "12",
      year: "1995",
    };

    if (!dlg.open) dlg.showModal();
    renderWizard();

    const r = await api.signupWizard.start(account.id);
    if (!r?.ok) {
      wz.step = "fatal";
      wz.message = r?.message || "Gagal memulai pendaftaran.";
      renderWizard();
    }
    return true;
  }

  function init() {
    const dlg = $("signupWizardModal");
    if (dlg) {
      dlg.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        closeWizard();
      });
    }
    if (api?.signupWizard?.onState) {
      api.signupWizard.onState((payload) => {
        if (!payload || payload.accountId !== wz.accountId) return;
        const prevStep = wz.step;
        wz.step = payload.step || wz.step;
        wz.message = payload.message || "";
        wz.inlineError = payload.inlineError || "";
        wz.errorTitle = payload.errorTitle || "";
        wz.errorDetail = payload.errorDetail || "";
        wz.metaAccountInfo = payload.metaAccountInfo || "";
        wz.hasCreateNew = payload.hasCreateNew !== false;
        wz.loadingSlow = Boolean(payload.loadingSlow);
        if (payload.cardlyStatus !== undefined) wz.cardlyStatus = payload.cardlyStatus || "";
        if (payload.browserVisible !== undefined) wz.browserVisible = Boolean(payload.browserVisible);
        if (payload.email && !wz.draft.email) wz.draft.email = payload.email;
        if (prevStep !== wz.step) wz.busy = false;
        if (wz.step === "age_confirm" && !wz.cardlyLoaded && api?.cardly?.getConfig) {
          wz.cardlyLoaded = true;
          void api.cardly.getConfig().then(async (cfg) => {
            wz.cardlyConfigured = Boolean(cfg?.configured);
            if (wz.cardlyConfigured && api.cardly.testAndBalance) {
              const bal = await api.cardly.testAndBalance({});
              if (bal?.ok) {
                wz.cardlyBalance = bal;
                wz.cardlyCards = bal.activeCards || [];
              }
            }
            renderWizard();
          });
        }
        renderWizard();
      });
    }
  }

  window.__arvaOpenSignupWizard = openSignupWizard;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
