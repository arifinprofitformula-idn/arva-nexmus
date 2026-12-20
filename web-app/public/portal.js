/* =====================================================================
   ARVA NEXMUS — MEMBER PORTAL CLIENT (Portal v2)
   Handles: Produk & Lisensi, Beli Lisensi, Nexmus Academy, Pusat Instalasi
   ===================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);

  const portalState = {
    dashboard: null,
    initializedDefaultTab: false,
    // Produk & Lisensi
    selectedLicenseId: null,
    revealedKeys: {},
    // Beli Lisensi
    buyTab: "plans",
    buyPlan: "desktop", // "desktop" | "bundle"
    buyQty: 1,
    submittingOrder: false,
    // Nexmus Academy
    activeBonusId: null,
    activeLessonId: null,
    lmsTheater: false,
    academyAdminMode: false,
    editorLessons: [],
  };

  const ACADEMY_THEMES = [
    { tone: "#027e7c", cat: "Dasar", icon: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>' },
    { tone: "#3151bd", cat: "Akun", icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' },
    { tone: "#724fb2", cat: "Akun", icon: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>' },
    { tone: "#8b532d", cat: "Akun", icon: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>' },
    { tone: "#1560a5", cat: "Produksi", icon: '<path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2"/>' },
    { tone: "#a93b71", cat: "Produksi", icon: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>' },
    { tone: "#18765d", cat: "Distribusi", icon: '<rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>' },
  ];

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatIdr(n) {
    return "Rp " + Number(n || 0).toLocaleString("id-ID");
  }

  function formatSize(bytes) {
    const b = Number(bytes || 0);
    if (!b || Number.isNaN(b)) return "";
    return b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  function maskLicenseKey(key) {
    const raw = String(key || "").trim();
    if (!raw) return "••••-••••-••••";
    const parts = raw.split("-");
    if (parts.length >= 2) {
      const last = parts[parts.length - 1];
      const prefix = parts[0].length <= 5 ? parts[0] : "••••";
      return `${prefix}-••••-••••-${last}`;
    }
    return raw.length > 4 ? `••••-••••-${raw.slice(-4)}` : "••••";
  }

  function notify(msg, type = "info") {
    if (typeof window.showToast === "function") {
      window.showToast(msg, type);
      return;
    }
    const box = $("toastContainer");
    if (box) {
      const t = document.createElement("div");
      t.className = `toast toast-${type}`;
      t.textContent = msg;
      box.appendChild(t);
      setTimeout(() => t.remove(), 3200);
    }
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  function statusBadge(status) {
    if (status === "paid") return `<span class="badge badge-success">Lunas · Lisensi Aktif</span>`;
    if (status === "awaiting_verification") return `<span class="badge badge-warning">Menunggu Verifikasi</span>`;
    if (status === "needs_followup") return `<span class="badge badge-warning">Perlu Tindak Lanjut</span>`;
    if (status === "rejected") return `<span class="badge badge-error">Perlu Perbaikan</span>`;
    return `<span class="badge badge-warning">Menunggu Pembayaran</span>`;
  }

  function getOpenOrder(orders) {
    const list = Array.isArray(orders) ? orders : [];
    return (
      list.find((o) => o.status === "pending_payment") ||
      list.find((o) => o.status === "awaiting_verification") ||
      list.find((o) => o.status === "needs_followup") ||
      list.find((o) => o.status === "rejected") ||
      null
    );
  }

  function goToPage(pageName, extra = {}) {
    if (typeof window.navigate === "function") {
      window.navigate(pageName, extra);
      return;
    }
    const btn = document.querySelector(`[data-nav="${pageName}"]`);
    if (btn) btn.click();
  }

  function goToInstallTab(tabKey) {
    goToPage("install");
    if (typeof window.__arvaSelectInstallTab === "function") {
      window.__arvaSelectInstallTab(tabKey);
    }
  }

  function setBuyTab(tab) {
    portalState.buyTab = tab === "history" ? "history" : "plans";
    document.querySelectorAll("[data-buy-tab]").forEach((btn) => {
      const active = btn.dataset.buyTab === portalState.buyTab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $("buyTabPlans")?.classList.toggle("hidden", portalState.buyTab !== "plans");
    $("buyTabHistory")?.classList.toggle("hidden", portalState.buyTab !== "history");
  }

  function updateOrderCalculator() {
    const cat = portalState.dashboard?.catalog || { baseLicensePrice: 149000, androidAddonPrice: 50000 };
    const base = Number(cat.baseLicensePrice || 149000);
    const addon = Number(cat.androidAddonPrice || 50000);
    const bundle = base + addon;

    if ($("planPriceDesktop")) $("planPriceDesktop").textContent = formatIdr(base);
    if ($("planPriceBundle")) $("planPriceBundle").textContent = formatIdr(bundle);

    const isBundle = portalState.buyPlan === "bundle";
    const unit = isBundle ? bundle : base;
    const qty = [1, 2, 3, 5].includes(portalState.buyQty) ? portalState.buyQty : 1;
    const subtotal = unit * qty;

    $("planCardDesktop")?.setAttribute("aria-pressed", String(!isBundle));
    $("planCardBundle")?.setAttribute("aria-pressed", String(isBundle));

    document.querySelectorAll("[data-buy-qty]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.buyQty) === qty));
    });

    if ($("buySummaryPlanName")) $("buySummaryPlanName").textContent = isBundle ? "Windows + Android" : "Windows";
    if ($("buySummaryCalc")) $("buySummaryCalc").textContent = `${qty} × ${formatIdr(unit)}`;
    if ($("buySummaryDevices")) {
      $("buySummaryDevices").textContent = isBundle
        ? `${qty} PC Windows + ${qty} HP Android (${qty * 2} slot perangkat)`
        : `${qty} PC Windows (${qty} slot perangkat)`;
    }
    if ($("orderTotalDisplay")) $("orderTotalDisplay").textContent = formatIdr(subtotal);
  }

  function renderOrdersHtml(orders, pay) {
    if (!orders.length) {
      return `
        <div style="padding:20px; text-align:center; border:1px dashed var(--border); border-radius:12px;">
          <p style="margin:0 0 10px; color:var(--text-secondary); font-size:13.5px;">
            Belum ada riwayat pesanan. Setelah Anda memesan, rincian dan status pembayaran akan muncul di sini.
          </p>
          <button type="button" class="btn btn-secondary btn-sm" id="btnEmptyOrdersSeePlans">Lihat paket</button>
        </div>`;
    }
    const waNum = String(pay?.whatsappNumber || "").replace(/[^0-9]/g, "");
    return orders
      .map((o) => {
        const payable = Number(o.payableAmount || o.totalAmount || 0);
        const waText = encodeURIComponent(
          `Halo Admin Arva Nexmus, konfirmasi pesanan ${o.orderCode} (${o.planName} x${o.quantity}) sebesar ${formatIdr(payable)}.`
        );
        const isPending = o.status === "pending_payment";
        const isVerify = o.status === "awaiting_verification";
        const isRejected = o.status === "rejected" || o.status === "needs_followup";
        return `
          <div style="border:1px solid var(--border); border-radius:14px; padding:16px; background:var(--surface);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
              <div>
                <strong style="font-family:var(--font-display);">${esc(o.orderCode)}</strong> · ${esc(o.planName)} (×${o.quantity})
                <div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;">
                  Tagihan: <strong class="portal-num">${formatIdr(payable)}</strong> · ${formatDate(o.createdAt)}
                </div>
              </div>
              ${statusBadge(o.status)}
            </div>
            <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
              ${
                isPending
                  ? o.orderType === "android_upgrade" && o.targetLicenseId && !o.paylinkUrl
                    ? `<button type="button" class="btn btn-primary btn-sm btn-upgrade-android-lic" data-lic="${esc(o.targetLicenseId)}">Bayar via QRIS &rarr;</button>`
                    : `<a href="${esc(o.paylinkUrl || `/payment/${encodeURIComponent(o.orderCode)}`)}" class="btn btn-primary btn-sm">Lanjutkan pembayaran &rarr;</a>`
                  : isRejected
                    ? `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-primary btn-sm">Perbaiki bukti pembayaran &rarr;</a>`
                    : isVerify
                      ? `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-secondary btn-sm">Lihat status pesanan</a>`
                      : `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-secondary btn-sm">Detail pesanan</a>`
              }
              <a href="/api/orders/${encodeURIComponent(o.orderCode)}/agreement.pdf" class="btn btn-secondary btn-sm" download>Unduh PDF</a>
              ${isPending && waNum ? `<a href="https://wa.me/${waNum}?text=${waText}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Bantuan Admin</a>` : ""}
            </div>
            ${
              o.issuedLicenseKeys?.length
                ? `<div style="margin-top:10px; font-size:12.5px; color:var(--success-text);">Lisensi terbit: <code>${o.issuedLicenseKeys.map(maskLicenseKey).map(esc).join(", ")}</code></div>`
                : ""
            }
            ${
              isRejected && o.rejectReason
                ? `<div style="margin-top:8px; font-size:12.5px; color:var(--danger-text);">Catatan Admin: ${esc(o.rejectReason)}</div>`
                : ""
            }
          </div>`;
      })
      .join("");
  }

  function renderMemberHero(d) {
    const box = $("memberHeroContainer");
    if (!box) return;

    const isAdmin = d.user?.role === "admin";
    const licenses = d.licenses || [];
    const activeLicenses = licenses.filter((l) => l.active);
    const orders = d.orders || [];
    const openOrder = getOpenOrder(orders);

    let eyebrow = "";
    let heading = "";
    let desc = "";
    let actions = "";
    let passCode = "MEMBER";
    let passMeta = "Arva Nexmus";

    if (isAdmin) {
      eyebrow = "Akses administrator";
      heading = "Akses penuh";
      desc = "Anda dapat mengelola lisensi, meninjau pesanan masuk, dan mengunduh aplikasi Windows serta Android tanpa perlu membeli paket.";
      actions = `
        <button type="button" class="btn btn-primary" id="btnHeroAdminManageLic">Kelola lisensi</button>
        <button type="button" class="btn-hero-ghost" id="btnHeroInstallHub">Pusat Instalasi</button>
      `;
      passCode = "ADMIN · FULL";
      passMeta = "Administrator";
    } else if (activeLicenses.length > 0) {
      const selected =
        activeLicenses.find((l) => l.id === portalState.selectedLicenseId) || activeLicenses[0];
      portalState.selectedLicenseId = selected.id;
      const used = (selected.devices || []).length;
      const cap = Number(selected.maxDevices || 1);
      const remaining = Math.max(0, cap - used);
      const isFull = remaining === 0;
      const planLabel = selected.includeAndroid ? "Windows + Android" : selected.planName || "Windows";

      eyebrow = `Lisensi aktif · ${selected.expiresAt ? "Berjangka" : "Sekali bayar"}`;
      heading = planLabel;
      desc = isFull
        ? `${used} dari ${cap} perangkat terdaftar. Kuota perangkat penuh — lepas salah satu perangkat di bawah untuk memindahkan akses.`
        : `${used} dari ${cap} perangkat terdaftar. Tersisa ${remaining} slot perangkat siap diaktifkan.`;
      actions = isFull
        ? `
          <button type="button" class="btn btn-primary" id="btnHeroManageDevices">Kelola perangkat</button>
          <button type="button" class="btn-hero-ghost" id="btnHeroInstallHub">Pusat Instalasi</button>
        `
        : `
          <button type="button" class="btn btn-primary" id="btnHeroInstallHub">Pasang aplikasi</button>
          <button type="button" class="btn-hero-ghost" id="btnHeroActivation">Cara aktivasi</button>
        `;
      passCode = maskLicenseKey(selected.key);
      passMeta = `${used}/${cap} perangkat`;
    } else if (openOrder && openOrder.status === "pending_payment") {
      const payable = Number(openOrder.payableAmount || openOrder.totalAmount || 0);
      eyebrow = "Pesanan menunggu pembayaran";
      heading = "Selesaikan pembayaran Anda";
      desc = `Pesanan ${esc(openOrder.orderCode)} (${esc(openOrder.planName)} ×${openOrder.quantity}) senilai ${formatIdr(payable)} menunggu pelunasan agar akses produk terbuka otomatis.`;
      actions = `
        <a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary">Lanjutkan pembayaran &rarr;</a>
        <a href="/api/orders/${encodeURIComponent(openOrder.orderCode)}/agreement.pdf" class="btn-hero-ghost" download>Unduh PDF</a>
      `;
      passCode = esc(openOrder.orderCode);
      passMeta = "Menunggu bayar";
    } else if (openOrder && openOrder.status === "awaiting_verification") {
      eyebrow = "Pesanan dalam pemeriksaan";
      heading = "Pembayaran sedang diverifikasi";
      desc = `Bukti pembayaran untuk pesanan ${esc(openOrder.orderCode)} sudah kami terima dan sedang diperiksa. Anda tidak perlu melakukan transfer ulang.`;
      actions = `
        <a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary">Lihat status pesanan</a>
        <a href="/api/orders/${encodeURIComponent(openOrder.orderCode)}/agreement.pdf" class="btn-hero-ghost" download>Unduh PDF</a>
      `;
      passCode = esc(openOrder.orderCode);
      passMeta = "Sedang diverifikasi";
    } else if (openOrder && (openOrder.status === "rejected" || openOrder.status === "needs_followup")) {
      eyebrow = "Perlu tindak lanjut";
      heading = "Perbaiki bukti pembayaran";
      desc = `Pesanan ${esc(openOrder.orderCode)} memerlukan perbaikan bukti transfer sebelum lisensi diterbitkan.`;
      actions = `
        <a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary">Unggah ulang bukti &rarr;</a>
      `;
      passCode = esc(openOrder.orderCode);
      passMeta = "Perlu perbaikan";
    } else {
      eyebrow = "Member baru";
      heading = "Pilih perangkat Anda";
      desc = "Aktifkan lisensi sekali bayar untuk mengunduh aplikasi Windows atau tambahkan akses Smartphone Android dalam satu paket.";
      actions = `
        <a href="/checkout" class="btn btn-primary">Bandingkan paket &rarr;</a>
      `;
      passCode = "BELUM AKTIF";
      passMeta = "Lifetime License";
    }

    box.innerHTML = `
      <section class="portal-hero">
        <div>
          <div class="portal-hero-eyebrow">${eyebrow}</div>
          <h2>${heading}</h2>
          <p>${desc}</p>
          <div class="portal-hero-actions">${actions}</div>
        </div>
        <div class="license-pass-3d" aria-hidden="true">
          <div class="license-pass-top">
            <span class="license-pass-brand">ARVA NEXMUS</span>
            <img src="/brand/arva-nexmus-logo-square.png" alt="" class="license-pass-logo" width="34" height="34" />
          </div>
          <div>
            <div class="license-pass-code">${passCode}</div>
            <div class="license-pass-meta">${passMeta}</div>
          </div>
        </div>
      </section>`;
  }

  function renderMemberLicensesSection(d) {
    const card = $("memberLicensesCard");
    const listBox = $("memberLicensesList");
    const selector = $("memberLicenseSelector");
    if (!card || !listBox) return;

    const licenses = d.licenses || [];
    const orders = d.orders || [];

    if (!licenses.length) {
      card.classList.add("hidden");
      listBox.innerHTML = "";
      return;
    }

    card.classList.remove("hidden");

    if (selector) {
      if (licenses.length > 1) {
        selector.classList.remove("hidden");
        if (!licenses.some((l) => l.id === portalState.selectedLicenseId)) {
          portalState.selectedLicenseId = licenses[0].id;
        }
        selector.innerHTML = licenses
          .map(
            (l, idx) =>
              `<option value="${esc(l.id)}" ${l.id === portalState.selectedLicenseId ? "selected" : ""}>Lisensi ${idx + 1} · ${esc(l.planName || "Lifetime")} (${maskLicenseKey(l.key)})</option>`
          )
          .join("");
      } else {
        selector.classList.add("hidden");
        portalState.selectedLicenseId = licenses[0].id;
      }
    }

    const visibleLicenses =
      licenses.length > 1
        ? licenses.filter((l) => l.id === portalState.selectedLicenseId)
        : licenses;

    listBox.innerHTML = visibleLicenses
      .map((lic) => {
        const devices = lic.devices || [];
        const cap = Number(lic.maxDevices || 1);
        const revealed = Boolean(portalState.revealedKeys[lic.id]);
        const displayedKey = revealed ? lic.key : maskLicenseKey(lic.key);

        const canUpgradeAndroid = Boolean(lic.active && lic.includeAndroid === false);
        const openUpgrade = canUpgradeAndroid
          ? orders.find(
              (o) =>
                o.orderType === "android_upgrade" &&
                o.targetLicenseId === lic.id &&
                ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
            )
          : null;

        const upgradeBlock = canUpgradeAndroid
          ? openUpgrade
            ? `<div style="margin-top:14px; padding:12px 14px; border-radius:12px; background:var(--primary-soft); border:1px solid var(--border); display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;">
                 <div style="font-size:13px;">
                   <strong>Upgrade Smartphone Android (${esc(openUpgrade.orderCode)})</strong><br/>
                   <span style="color:var(--text-secondary);">${
                     openUpgrade.status === "pending_payment"
                       ? "Menunggu pembayaran Rp 50.000 untuk mengaktifkan akses Android."
                       : "Bukti pembayaran upgrade sedang diverifikasi admin."
                   }</span>
                 </div>
                 ${
                   openUpgrade.status === "pending_payment" && !openUpgrade.paylinkUrl
                     ? `<button type="button" class="btn btn-primary btn-sm btn-upgrade-android-lic" data-lic="${esc(lic.id)}">Bayar via QRIS &rarr;</button>`
                     : `<a href="${esc(openUpgrade.paylinkUrl || `/payment/${encodeURIComponent(openUpgrade.orderCode)}`)}" class="btn btn-primary btn-sm">${openUpgrade.status === "pending_payment" ? "Bayar via QRIS &rarr;" : "Lihat status upgrade"}</a>`
                 }
               </div>`
            : `<div style="margin-top:14px; padding:12px 14px; border-radius:12px; background:var(--surface-muted); border:1px dashed var(--border-strong); display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;">
                 <div style="font-size:13px;">
                   <strong>Tambah akses Smartphone Android</strong><br/>
                   <span style="color:var(--text-secondary);">Upgrade kunci ini ke Windows + Android (+1 slot perangkat · Lifetime · kunci tetap sama).</span>
                 </div>
                 <button type="button" class="btn btn-primary btn-sm btn-upgrade-android-lic" data-lic="${esc(lic.id)}">
                   + Upgrade Android (Rp 50.000)
                 </button>
               </div>`
          : "";

        return `
          <div>
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px;">
              <div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <code class="license-key-code">${esc(displayedKey)}</code>
                  <span class="badge ${lic.active ? "badge-success" : "badge-error"}">${lic.active ? "Aktif" : "Nonaktif"}</span>
                </div>
                <div style="font-size:12.5px; color:var(--text-secondary); margin-top:6px;">
                  ${esc(lic.planName || "Arva Nexmus Lifetime")} · Terdaftar <strong class="portal-num">${devices.length} / ${cap}</strong> perangkat · Masa berlaku: <strong>${lic.expiresAt ? formatDate(lic.expiresAt) : "Seumur hidup"}</strong>
                </div>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost btn-sm btn-toggle-lic-mask" data-lic="${esc(lic.id)}">
                  ${revealed ? "Sembunyikan" : "Tampilkan"}
                </button>
                <button type="button" class="btn btn-secondary btn-sm btn-copy-lic-key" data-key="${esc(lic.key)}">
                  Salin kunci
                </button>
              </div>
            </div>

            <div style="margin-top:14px; padding-top:14px; border-top:1px solid var(--border);">
              ${
                devices.length
                  ? devices
                      .map(
                        (dev) => `
                        <div class="portal-row-item">
                          <div class="portal-row-text">
                            <strong>${esc(dev.deviceName || "Perangkat")} · ${esc(dev.platform || "Windows")}</strong>
                            <small>ID: <code>${esc(dev.deviceId)}</code></small>
                          </div>
                          <div style="display:flex; align-items:center; gap:8px;">
                            <span class="badge badge-success">Terdaftar</span>
                            <button type="button" class="btn btn-secondary btn-xs btn-unbind-my-device" data-lic="${esc(lic.id)}" data-dev="${esc(dev.deviceId)}">Lepas perangkat</button>
                          </div>
                        </div>`
                      )
                      .join("")
                  : `<p style="margin:0; font-size:13px; color:var(--text-secondary);">Belum ada perangkat yang terdaftar pada kunci ini. Tempel kunci saat membuka aplikasi Arva Nexmus.</p>`
              }
            </div>
            ${upgradeBlock}
          </div>`;
      })
      .join("");
  }

  function formatReleaseDate(raw) {
    if (!raw) return "";
    const str = String(raw).trim();
    if (!str) return "";
    // Parse YYYY-MM-DD as local date to avoid timezone day shift
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    const dt = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(str);
    if (Number.isNaN(dt.getTime())) return str;
    try {
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(dt);
    } catch {
      return str.slice(0, 10);
    }
  }

  function resolveReleasesMeta(d) {
    const rel = d?.releases || {};
    const allRels = Array.isArray(rel.releases) ? rel.releases : [];
    const latestDesk =
      rel.desktop ||
      allRels.find((r) => /\.exe$/i.test(r.fileName || r.downloadUrl || "")) ||
      allRels.find((r) => r.version === rel.latest) ||
      {};
    const android = rel.android || {};

    const deskFile = latestDesk.fileName || "Arva-Nexmus-1.0.0-portable.exe";
    const apkFile = android.fileName || "Arva-Nexmus-Android-1.1.0.apk";

    return {
      desktop: {
        version: latestDesk.version || rel.latest || "1.0.0",
        size: formatSize(latestDesk.sizeBytes),
        updatedDate: formatReleaseDate(latestDesk.releaseDate || latestDesk.updatedAt),
        fileName: deskFile,
        href: `/downloads/${encodeURIComponent(deskFile)}`,
        available: latestDesk.available !== false,
      },
      android: {
        version: android.version || "1.1.0",
        size: formatSize(android.sizeBytes),
        updatedDate: formatReleaseDate(android.releaseDate || android.updatedAt),
        fileName: apkFile,
        href: `/downloads/${encodeURIComponent(apkFile)}`,
        available: android.available !== false,
        sha256: android.sha256 || "",
        virusTotalUrl: android.virusTotalUrl || "",
      },
    };
  }

  function renderMemberAppsAndInstallHub(d) {
    const isAdmin = d.user?.role === "admin";
    const activeLicenses = (d.licenses || []).filter((l) => l.active);
    const hasAccess = isAdmin || activeLicenses.length > 0;
    const hasAndroid = isAdmin || activeLicenses.some((l) => l.includeAndroid);
    const meta = resolveReleasesMeta(d);

    // 1. Produk & Lisensi -> Aplikasi Anda
    const dlCard = $("memberDownloadsCard");
    const dlBox = $("memberDownloadsGrid");
    if (dlCard && dlBox) {
      dlCard.classList.toggle("hidden", !hasAccess);
      if ($("memberDownloadsTitle")) $("memberDownloadsTitle").textContent = hasAccess ? "Aplikasi Anda" : "Pilihan aplikasi";
      if ($("memberDownloadsDesc")) {
        $("memberDownloadsDesc").textContent = hasAccess
          ? "Unduh aplikasi resmi Arva Nexmus atau buka panduan pemasangan"
          : "Aktifkan lisensi untuk mengunduh aplikasi Windows atau Android";
      }

      dlBox.innerHTML = `
        <div class="portal-row-item">
          <div class="portal-row-left">
            <span class="portal-tile blue">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" />
              </svg>
            </span>
            <div class="portal-row-text">
              <strong>Arva Nexmus untuk Windows</strong>
              <small>EXE portabel · v${esc(meta.desktop.version)}${meta.desktop.size ? ` · ${esc(meta.desktop.size)}` : ""}${meta.desktop.updatedDate ? ` · Update terakhir ${esc(meta.desktop.updatedDate)}` : ""}</small>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${
              hasAccess && meta.desktop.available
                ? `<a href="${esc(meta.desktop.href)}" class="btn btn-primary btn-sm" download="${esc(meta.desktop.fileName)}">Unduh EXE</a>`
                : ""
            }
            <button type="button" class="btn btn-secondary btn-sm" data-goto-install="windows">Panduan</button>
          </div>
        </div>

        <div class="portal-row-item">
          <div class="portal-row-left">
            <span class="portal-tile green">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
                <rect width="14" height="20" x="5" y="2" rx="2" /><path d="M12 18h.01" />
              </svg>
            </span>
            <div class="portal-row-text">
              <strong>Arva Nexmus untuk Android</strong>
              <small>APK · v${esc(meta.android.version)}${meta.android.size ? ` · ${esc(meta.android.size)}` : ""}${meta.android.updatedDate ? ` · Update terakhir ${esc(meta.android.updatedDate)}` : ""}${!hasAndroid ? " · Perlu paket Windows + Android" : ""}</small>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${
              hasAndroid && meta.android.available
                ? `<a href="${esc(meta.android.href)}" class="btn btn-primary btn-sm" download="${esc(meta.android.fileName)}">Unduh APK</a>`
                : ""
            }
            <button type="button" class="btn btn-secondary btn-sm" data-goto-install="android-apk">Panduan</button>
          </div>
        </div>

        <div class="portal-row-item">
          <div class="portal-row-left">
            <span class="portal-tile gray">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            </span>
            <div class="portal-row-text">
              <strong>Versi Web (Android &amp; iPhone / iPad)</strong>
              <small>Tambahkan portal resmi ke layar utama ponsel tanpa mengunduh APK.</small>
            </div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-goto-install="web-android">Cara pasang &rarr;</button>
        </div>`;
    }

    // 2. Pusat Instalasi -> Windows EXE panel
    const winPanel = $("installWindowsMain");
    if (winPanel) {
      winPanel.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px;">
          <span class="portal-tile blue">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" />
            </svg>
          </span>
          <div>
            <h3 style="margin:0; font-family:var(--font-display); font-size:16px;">Windows Portabel (.exe)</h3>
            <small style="color:var(--text-secondary);">Versi ${esc(meta.desktop.version)}${meta.desktop.size ? ` · ${esc(meta.desktop.size)}` : ""}${meta.desktop.updatedDate ? ` · Update terakhir ${esc(meta.desktop.updatedDate)}` : ""} · Sumber resmi Arva Nexmus</small>
          </div>
        </div>
        <ol class="step-list">
          <li>Unduh berkas EXE portabel dari tombol resmi di bawah.</li>
          <li>Buka berkas di PC Windows Anda (tidak perlu proses instalasi rumit).</li>
          <li>Masukkan kunci lisensi aktif Anda pada layar aktivasi.</li>
        </ol>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          ${
            !hasAccess
              ? `<a href="/checkout" class="btn btn-primary">Lihat paket lisensi &rarr;</a>`
              : meta.desktop.available
                ? `<a href="${esc(meta.desktop.href)}" class="btn btn-primary" download="${esc(meta.desktop.fileName)}">Unduh EXE Windows</a>`
                : `<span class="badge badge-warning">Berkas Windows (.exe) sedang disiapkan di server</span>`
          }
        </div>`;
    }

    // 3. Pusat Instalasi -> Android APK panel
    const apkPanel = $("installAndroidApkMain");
    if (apkPanel) {
      const shaText = String(meta.android.sha256 || "").trim();
      apkPanel.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px;">
          <span class="portal-tile green">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
              <rect width="14" height="20" x="5" y="2" rx="2" /><path d="M12 18h.01" />
            </svg>
          </span>
          <div>
            <h3 style="margin:0; font-family:var(--font-display); font-size:16px;">Aplikasi Android (.apk)</h3>
            <small style="color:var(--text-secondary);">Versi ${esc(meta.android.version)}${meta.android.size ? ` · ${esc(meta.android.size)}` : ""}${meta.android.updatedDate ? ` · Update terakhir ${esc(meta.android.updatedDate)}` : ""} · Resmi Arva Kreasi Digital</small>
          </div>
        </div>
        <div class="install-trust-box">
          <div class="install-trust-head">
            <span class="install-trust-badge">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              Berkas Resmi &amp; Terverifikasi Aman
            </span>
            ${
              meta.android.virusTotalUrl
                ? `<a href="${esc(meta.android.virusTotalUrl)}" target="_blank" rel="noopener noreferrer" class="install-trust-vt">Cek Laporan VirusTotal &rarr;</a>`
                : ""
            }
          </div>
          <p class="install-trust-desc">
            Karena <strong>Arva Nexmus</strong> didistribusikan secara privat khusus member (di luar Play Store publik), Android akan otomatis menampilkan pesan standar <em>Google Play Protect</em>. Berkas ini 100% resmi dari <strong>Arva Kreasi Digital</strong> dan telah dipindai antivirus global.
          </p>
          ${
            shaText
              ? `<div class="install-trust-sha"><span>SHA-256:</span> <code>${esc(shaText)}</code></div>`
              : ""
          }
        </div>
        <ol class="step-list">
          <li>Unduh berkas APK resmi di ponsel Android Anda lewat tombol di bawah.</li>
          <li>Bila muncul layar <strong>Google Play Protect</strong>, ketuk <strong>Detail selengkapnya</strong> lalu pilih <strong>Tetap instal</strong>.</li>
          <li>Buka aplikasi <strong>Arva Nexmus</strong> dan masukkan kunci lisensi Windows + Android Anda.</li>
        </ol>
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          ${
            !hasAccess
              ? `<a href="/checkout?plan=bundle" class="btn btn-primary">Pilih paket Windows + Android &rarr;</a>`
              : !hasAndroid
                ? `<button type="button" class="btn btn-primary" data-nav="my-licenses">Upgrade ke Android (+Rp 50.000)</button>`
                : meta.android.available
                  ? `<a href="${esc(meta.android.href)}" class="btn btn-primary" download="${esc(meta.android.fileName)}">Unduh APK Android (v${esc(meta.android.version)})</a>`
                  : `<span class="badge badge-warning">Berkas APK Android sedang disiapkan di server</span>`
          }
          ${
            meta.android.virusTotalUrl
              ? `<a href="${esc(meta.android.virusTotalUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Lihat hasil pindai VirusTotal</a>`
              : ""
          }
        </div>`;
    }
  }

  function renderBuyPaymentInfo(pay) {
    const box = $("orderPaymentInfoBox");
    if (!box) return;
    const bankName = String(pay?.bankName || "").trim();
    const accNum = String(pay?.accountNumber || "").trim();
    const holder = String(pay?.accountHolder || "").trim();
    const hasValidBank = Boolean(bankName && accNum && accNum !== "—" && accNum !== "-");
    const waNum = String(pay?.whatsappNumber || "").replace(/[^0-9]/g, "");

    if (hasValidBank) {
      box.innerHTML = `
        <div style="padding:12px 14px; border-radius:12px; background:var(--surface-muted); border:1px solid var(--border);">
          <strong style="display:block; margin-bottom:4px;">Metode pembayaran tersedia</strong>
          <div>QRIS / Virtual Account (otomatis) atau transfer <strong>${esc(bankName)}</strong> · <code>${esc(accNum)}</code>${holder ? ` (a.n. ${esc(holder)})` : ""}</div>
        </div>`;
    } else {
      box.innerHTML = `
        <div style="padding:12px 14px; border-radius:12px; background:var(--surface-muted); border:1px solid var(--border); color:var(--text-secondary);">
          Metode pembayaran otomatis (QRIS / Virtual Account / E-Wallet) ditampilkan langsung di halaman checkout resmi.${
            waNum
              ? ` Butuh bantuan? <a href="https://wa.me/${waNum}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:600;">Hubungi admin</a>.`
              : ""
          }
        </div>`;
    }
  }

  function renderMemberWelcome(d) {
    const root = $("memberWelcomeRoot");
    if (!root || !d) return;

    const user = d.user || {};
    const isAdmin = user.role === "admin";
    const displayName = user.name || (user.email ? user.email.split("@")[0] : "Member");
    const licenses = Array.isArray(d.licenses) ? d.licenses : [];
    const activeLicenses = licenses.filter((l) => l.active);
    const hasLicense = isAdmin || activeLicenses.length > 0;
    const primaryLic = activeLicenses[0] || licenses[0] || null;
    const orders = Array.isArray(d.orders) ? d.orders : [];
    const openOrder = getOpenOrder(orders);

    const bonuses = Array.isArray(d.catalog?.bonuses) ? d.catalog.bonuses : [];
    const readyModulesCount = bonuses.filter((m) => {
      if (m.status === "preparing") return false;
      const lessons = Array.isArray(m.lessons) ? m.lessons : [];
      return lessons.length > 0 || m.status === "ready";
    }).length;
    const academyTier = isAdmin || d.hasAcademyVip ? "VIP Premium" : "Basic";

    const desktopVer = d.releases?.latest ? `v${d.releases.latest}` : "Terbaru";
    const androidVer = d.releases?.android?.version ? `v${d.releases.android.version}` : "Terbaru";

    // Calculate onboarding readiness progress
    const usedDevices = activeLicenses.reduce((sum, l) => sum + (Number(l.usedDevices) || 0), 0);
    let completedSteps = 0;
    if (hasLicense) completedSteps += 1;
    if (usedDevices > 0 || isAdmin) completedSteps += 1;
    const completedLessons = Array.isArray(d.academyState?.completedLessons) ? d.academyState.completedLessons.length : 0;
    if (completedLessons > 0) completedSteps += 1;
    const progressPct = Math.round((completedSteps / 3) * 100);

    const maskedPrimaryKey = primaryLic?.key
      ? `${primaryLic.key.slice(0, 9)}••••••${primaryLic.key.slice(-4)}`
      : "";

    const waRaw = String(d.paymentInfo?.adminWhatsapp || "").replace(/[^0-9]/g, "");
    const waUrl = waRaw ? `https://wa.me/${waRaw}?text=${encodeURIComponent("Halo Admin Arva Nexmus, saya butuh bantuan aktivasi/penggunaan.")}` : "";

    const primaryHeroCta = !hasLicense
      ? openOrder
        ? `<button type="button" class="wl-btn-glow" data-nav="my-licenses">Lihat Status Pesanan →</button>`
        : `<button type="button" class="wl-btn-glow" data-nav="my-licenses">Aktifkan / Beli Lisensi →</button>`
      : usedDevices === 0
        ? `<button type="button" class="wl-btn-glow" data-nav="install">Unduh Aplikasi Sekarang →</button>`
        : `<button type="button" class="wl-btn-glow" data-nav="bonuses">Buka Nexmus Academy →</button>`;

    root.innerHTML = `
      <!-- FUTURISTIC WELCOME HERO -->
      <section class="wl-hero" aria-label="Selamat datang di Arva Nexmus">
        <div class="wl-hero-copy">
          <div class="wl-eyebrow">
            <span class="wl-pulse-dot" aria-hidden="true"></span>
            <span>Onboarding Member · Arva Nexmus</span>
          </div>
          <h2 class="wl-hero-title">Selamat datang, ${esc(displayName)}</h2>
          <p class="wl-hero-sub">
            Ikuti 4 langkah singkat di bawah ini untuk mengambil kunci lisensi, memasang aplikasi di Windows atau Android, serta memahami alur lengkap pengelolaan banyak akun Muse secara rapi dan terpisah.
          </p>
          <div class="wl-hero-actions">
            ${primaryHeroCta}
            ${
              hasLicense
                ? `<button type="button" class="wl-btn-glass" data-nav="my-licenses">Lihat Kunci Lisensi</button>
                   <button type="button" class="wl-btn-glass" data-nav="bonuses">Panduan Video</button>`
                : `<button type="button" class="wl-btn-glass" data-nav="settings">Pengaturan Akun</button>`
            }
          </div>
        </div>

        <aside class="wl-hero-status" aria-label="Ringkasan status akun">
          <div class="wl-stat-head">
            <span>Kesiapan Setup Anda</span>
            <span style="color:#67e8f9;">${completedSteps}/3 inti</span>
          </div>
          <div class="wl-progress-track" aria-hidden="true">
            <div class="wl-progress-fill" style="width:${Math.max(12, progressPct)}%"></div>
          </div>
          <div class="wl-stat-rows">
            <div class="wl-stat-row">
              <span>Status Lisensi</span>
              <strong style="color:${hasLicense ? "#34d399" : "#fbbf24"};">${
                isAdmin ? "Administrator" : activeLicenses.length ? `Aktif (${activeLicenses.length})` : openOrder ? "Menunggu Proses" : "Belum Aktif"
              }</strong>
            </div>
            <div class="wl-stat-row">
              <span>Perangkat Teraktivasi</span>
              <strong>${usedDevices > 0 ? `${usedDevices} perangkat` : "Belum diaktivasi"}</strong>
            </div>
            <div class="wl-stat-row">
              <span>Akses Nexmus Academy</span>
              <strong>${hasLicense ? esc(academyTier) : "Terkunci (Butuh Lisensi)"}</strong>
            </div>
          </div>
        </aside>
      </section>

      <!-- 4-STEP INTERACTIVE ROADMAP -->
      <div class="wl-section-head">
        <div>
          <h3>Alur Mulai Cepat (4 Langkah Praktis)</h3>
          <p>Kerjakan berurutan dari langkah 01 sampai 04 agar semua akses &amp; perangkat Anda siap dalam 5 menit.</p>
        </div>
      </div>

      <div class="wl-steps-grid">
        <!-- STEP 01: LISENSI -->
        <article class="wl-step-card ${hasLicense ? "is-done" : ""}">
          <div class="wl-step-top">
            <span class="wl-step-num">01</span>
            <span class="wl-pill ${hasLicense ? "is-ok" : "is-warn"}">${hasLicense ? "✓ Lisensi Aktif" : openOrder ? "Sedang Diproses" : "Langkah Wajib"}</span>
          </div>
          <h4 class="wl-step-title">Ambil &amp; Salin Kunci Lisensi</h4>
          <p class="wl-step-desc">
            ${
              hasLicense
                ? "Lisensi Anda sudah aktif. Salin kunci lisensi di bawah ini untuk dimasukkan saat pertama kali membuka aplikasi Arva Nexmus di Windows atau Android."
                : "Selesaikan pembelian atau verifikasi pesanan lisensi terlebih dahulu untuk membuka akses aplikasi Desktop/Android dan Nexmus Academy."
            }
          </p>
          ${
            maskedPrimaryKey
              ? `<div class="wl-key-chip">
                   <span>${esc(maskedPrimaryKey)}</span>
                   <button type="button" class="btn btn-secondary btn-xs" id="btnWlCopyKey" data-key="${esc(primaryLic.key)}">Salin Kunci</button>
                 </div>`
              : ""
          }
          <div class="wl-step-foot">
            <button type="button" class="btn btn-primary btn-sm" data-nav="my-licenses">${hasLicense ? "Kelola Produk & Lisensi" : "Beli / Cek Pesanan"}</button>
          </div>
        </article>

        <!-- STEP 02: INSTALASI -->
        <article class="wl-step-card ${usedDevices > 0 ? "is-done" : ""}">
          <div class="wl-step-top">
            <span class="wl-step-num">02</span>
            <span class="wl-pill ${usedDevices > 0 ? "is-ok" : hasLicense ? "is-next" : "is-opt"}">${
              usedDevices > 0 ? "✓ Perangkat Aktif" : hasLicense ? "Langkah Berikutnya" : "Setelah Langkah 01"
            }</span>
          </div>
          <h4 class="wl-step-title">Pasang Aplikasi di Windows atau Android</h4>
          <p class="wl-step-desc">
            Arva Nexmus dijalankan langsung melalui aplikasi <strong>Windows Desktop (${esc(desktopVer)})</strong> atau <strong>Android (${esc(androidVer)})</strong> — bukan di browser web — agar setiap akun Muse terisolasi aman, ringan, dan bebas bentrok.
          </p>
          <div class="wl-step-foot">
            <button type="button" class="btn ${hasLicense ? "btn-primary" : "btn-secondary"} btn-sm" data-nav="install" ${hasLicense ? "" : "disabled"}>Buka Pusat Instalasi</button>
          </div>
        </article>

        <!-- STEP 03: NEXMUS ACADEMY -->
        <article class="wl-step-card ${completedLessons > 0 ? "is-done" : ""}">
          <div class="wl-step-top">
            <span class="wl-step-num">03</span>
            <span class="wl-pill ${completedLessons > 0 ? "is-ok" : hasLicense ? "is-next" : "is-opt"}">${
              completedLessons > 0 ? `✓ ${completedLessons} materi selesai` : `${readyModulesCount} modul siap dipelajari`
            }</span>
          </div>
          <h4 class="wl-step-title">Pelajari Panduan di Nexmus Academy</h4>
          <p class="wl-step-desc">
            Tonton panduan singkat (3–5 menit/video) mulai dari aktivasi lisensi, pengaturan koneksi VPS anti-bocor IP, membuat banyak akun Muse terisolasi, hingga produksi cepat di NexPool.
          </p>
          <div class="wl-step-foot">
            <button type="button" class="btn ${hasLicense ? "btn-primary" : "btn-secondary"} btn-sm" data-nav="bonuses" ${hasLicense ? "" : "disabled"}>Mulai Belajar di Academy</button>
          </div>
        </article>

        <!-- STEP 04: AFFILIATE & UPGRADE -->
        <article class="wl-step-card">
          <div class="wl-step-top">
            <span class="wl-step-num">04</span>
            <span class="wl-pill is-opt">Opsional · Bonus</span>
          </div>
          <h4 class="wl-step-title">Komisi Affiliate 30% &amp; Akses VIP</h4>
          <p class="wl-step-desc">
            Bagikan link referral pribadi Anda untuk mendapatkan <strong>komisi 30%</strong> dari setiap pembelian lisensi. Anda juga bisa membuka seluruh modul lanjutan lewat akses <strong>VIP Premium Academy</strong>.
          </p>
          <div class="wl-step-foot">
            <button type="button" class="btn btn-secondary btn-sm" data-nav="affiliate" ${hasLicense ? "" : "disabled"}>Buka Program Affiliate</button>
            ${hasLicense && !d.hasAcademyVip && !isAdmin ? `<button type="button" class="btn btn-ghost btn-sm" data-nav="bonuses">Lihat Akses VIP</button>` : ""}
          </div>
        </article>
      </div>

      <!-- BOTTOM: FAQ PEMULA & BANTUAN -->
      <div class="wl-bottom-grid">
        <section class="wl-box" aria-label="Pertanyaan yang sering diajukan">
          <h3>Pertanyaan Cepat Pengguna Baru</h3>
          <div class="wl-faq-list">
            <details class="wl-faq-item">
              <summary>Kenapa Arva Nexmus dipakai lewat aplikasi Desktop / Android, bukan di browser web?</summary>
              <p>Aplikasi Desktop &amp; Android menyediakan sesi browser terisolasi per akun langsung di perangkat Anda, sehingga performa jauh lebih ringan, sesi tidak mudah logout, dan koneksi VPS/proxy lebih stabil.</p>
            </details>
            <details class="wl-faq-item">
              <summary>Bagaimana jika muncul peringatan Windows SmartScreen atau Play Protect saat instalasi?</summary>
              <p>Itu notifikasi wajar untuk aplikasi baru yang diunduh langsung dari situs resmi. Di Windows klik <strong>More info → Run anyway</strong>; di Android pilih <strong>Tetap instal</strong>. Panduan visualnya juga tersedia di Pusat Instalasi.</p>
            </details>
            <details class="wl-faq-item">
              <summary>Apa yang perlu disiapkan sebelum membuka akun Muse di aplikasi?</summary>
              <p>Siapkan <strong>Kunci Lisensi aktif</strong> dari menu <em>Produk &amp; Lisensi</em> dan <strong>koneksi VPS / Proxy (US)</strong>. Semua langkah pengaturannya sudah dibahas tuntas di <em>Nexmus Academy</em>.</p>
            </details>
          </div>
        </section>

        <section class="wl-box wl-help-box" aria-label="Bantuan dan pintasan">
          <div>
            <h3>Butuh Bantuan atau Tambah Lisensi?</h3>
            <p>
              Jika mengalami kendala saat aktivasi, instalasi, atau membutuhkan tambahan lisensi perangkat untuk tim Anda, gunakan pintasan cepat di bawah ini.
            </p>
          </div>
          <div class="wl-quick-links">
            ${
              waUrl
                ? `<a class="btn btn-primary btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" style="text-align:center; justify-content:center;">Hubungi Admin via WhatsApp</a>`
                : ""
            }
            ${
              hasLicense
                ? `<button type="button" class="btn btn-secondary btn-sm" data-nav="buy-license" style="justify-content:center;">Tambah / Beli Lisensi Baru</button>`
                : ""
            }
            <button type="button" class="btn btn-ghost btn-sm" data-nav="settings" style="justify-content:center;">Pengaturan Akun &amp; Tema</button>
          </div>
        </section>
      </div>
    `;

    root.querySelector("#btnWlCopyKey")?.addEventListener("click", async (ev) => {
      const k = ev.currentTarget.dataset.key || "";
      if (!k) return;
      try {
        await navigator.clipboard.writeText(k);
        notify("Kunci lisensi berhasil disalin!", "success");
      } catch {
        notify("Gagal menyalin otomatis. Buka menu Produk & Lisensi untuk menyalin manual.", "info");
      }
    });
  }

  function renderMemberDashboard(d) {
    portalState.dashboard = d;
    const isAdmin = d.user?.role === "admin";
    const licenses = d.licenses || [];
    const orders = d.orders || [];
    const activeLicenses = licenses.filter((l) => l.active);
    const openOrder = getOpenOrder(orders);
    const openOrderCount = orders.filter((o) =>
      ["pending_payment", "awaiting_verification", "needs_followup", "rejected"].includes(o.status)
    ).length;

    const isRestricted = !isAdmin && !activeLicenses.length;
    const allowedPages = isRestricted ? ["welcome", "my-licenses", "settings"] : null;
    window.__arvaMemberAccess = {
      restricted: isRestricted,
      allowedPages: allowedPages || [],
    };

    // Role & license-based navigation visibility
    $("adminNavGroup")?.classList.toggle("hidden", !isAdmin);
    $("workspaceNavGroup")?.classList.toggle("hidden", !isAdmin);
    $("navBuyLicenseBtn")?.classList.toggle("hidden", isRestricted);
    $("navBonusesBtn")?.classList.toggle("hidden", isRestricted);
    $("navAffiliateBtn")?.classList.toggle("hidden", isRestricted);
    $("navBackupBtn")?.classList.toggle("hidden", isRestricted);
    $("navInstallBtn")?.classList.toggle("hidden", isRestricted);
    $("memberAcademyTeaser")?.classList.toggle("hidden", isRestricted);

    const activeHash = window.location.hash.replace(/^#/, "");
    const onAdminPage =
      activeHash === "admin-orders" || activeHash === "admin-portal" || activeHash === "admin-affiliate";
    $("sidebarFooterConn")?.classList.toggle("hidden", !isAdmin || onAdminPage);

    // Auto-open Welcome Onboarding page for regular customers (honor valid deep-link hash like #bonuses or #install)
    const currentHash = window.location.hash.replace(/^#/, "");
    const baseHash = currentHash.split("/")[0];
    const validMemberPages = ["welcome", "my-licenses", "buy-license", "bonuses", "affiliate", "install", "backup", "settings"];
    if (!portalState.initializedDefaultTab) {
      portalState.initializedDefaultTab = true;
      if (!isAdmin) {
        const target = isRestricted
          ? allowedPages.includes(baseHash)
            ? baseHash
            : "welcome"
          : validMemberPages.includes(baseHash)
            ? baseHash
            : "welcome";
        goToPage(target, { silent: true });
      }
    } else if (isRestricted && baseHash && !allowedPages.includes(baseHash)) {
      goToPage("welcome", { silent: true });
    }

    // Sidebar badges
    if ($("navMyLicenseCount")) {
      $("navMyLicenseCount").textContent = isAdmin && !activeLicenses.length ? "∞" : String(activeLicenses.length);
    }

    // Buy page badges & admin notice
    $("buyAdminOptionalNotice")?.classList.toggle("hidden", !isAdmin);
    const histBadge = $("buyHistoryOpenBadge");
    if (histBadge) {
      histBadge.textContent = String(openOrderCount);
      histBadge.classList.toggle("hidden", openOrderCount === 0);
    }

    // Render Welcome Onboarding + Produk & Lisensi
    renderMemberWelcome(d);
    renderMemberHero(d);
    renderMemberLicensesSection(d);
    renderMemberAppsAndInstallHub(d);

    // Render Buy License page details
    const pay = d.paymentInfo || {};
    renderBuyPaymentInfo(pay);

    const bonuses = d.catalog?.bonuses || [];
    if ($("navAcademyCount")) $("navAcademyCount").textContent = String(bonuses.length || 7);
    if ($("buyBonusPreviewList")) {
      $("buyBonusPreviewList").innerHTML = bonuses
        .map((b) => `<li><strong>${esc(b.title)}</strong></li>`)
        .join("");
    }

    // Render Orders Lists
    const ordersHtml = renderOrdersHtml(orders, pay);
    const recentOrdersCard = $("memberRecentOrdersCard");
    const myOrdersBox = $("memberMyOrdersList");
    if (recentOrdersCard && myOrdersBox) {
      recentOrdersCard.classList.toggle("hidden", !orders.length);
      myOrdersBox.innerHTML = ordersHtml;
    }
    if ($("memberOrdersList")) {
      $("memberOrdersList").innerHTML = ordersHtml;
    }

    // Render Nexmus Academy (v3 dedicated module)
    if (typeof window.__arvaAcademyOnDashboard === "function") {
      window.__arvaAcademyOnDashboard(d);
    } else {
      renderLms(d);
    }
    updateOrderCalculator();

    // Update Academy teaser count on Produk & Lisensi
    const readyModCount = bonuses.filter((b) => !b.isPreparing && (b.lessons || []).length > 0).length;
    if ($("memberAcademyTeaserSub")) {
      $("memberAcademyTeaserSub").textContent =
        readyModCount > 0
          ? `${readyModCount} dari ${bonuses.length} modul tersedia · ${d.hasAcademyVip ? "VIP Premium Aktif" : "Level Basic"}`
          : `${bonuses.length} modul dalam katalog · Materi sedang disiapkan`;
    }
  }

  function extractYouTubeId(url) {
    const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/.exec(
      String(url || "").trim()
    );
    return m ? m[1] : "";
  }

  function resolveBonusThumbnail(bonus) {
    const custom = String(bonus?.thumbnailUrl || "").trim();
    if (/^https?:\/\/|^\//i.test(custom)) return custom;
    const ytId = extractYouTubeId(bonus?.videoUrl || "");
    if (ytId) return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    return "";
  }

  function buildVideoEmbedHtml(rawUrl, title) {
    const url = String(rawUrl || "").trim();
    if (!url) {
      return `
        <div class="lms-video-empty">
          <h3>Materi sedang disiapkan</h3>
          <p>Video untuk modul <strong>${esc(title)}</strong> belum tersedia saat ini.</p>
        </div>`;
    }

    if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
      return `<video class="lms-video-el" controls playsinline controlsList="nodownload" preload="metadata" src="${esc(url)}"></video>`;
    }

    const ytId = extractYouTubeId(url);
    if (ytId) {
      return `
        <div class="lms-yt-wrap">
          <iframe
            class="lms-video-iframe"
            src="https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&fs=1"
            title="${esc(title)}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowfullscreen
          ></iframe>
          <div class="lms-yt-shield-top" aria-hidden="true"></div>
          <div class="lms-yt-shield-logo" aria-hidden="true"></div>
        </div>`;
    }

    const gdMatch = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url);
    if (gdMatch) {
      return `<iframe class="lms-video-iframe" src="https://drive.google.com/file/d/${gdMatch[1]}/preview" title="${esc(title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    const vmMatch = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
    if (vmMatch) {
      return `<iframe class="lms-video-iframe" src="https://player.vimeo.com/video/${vmMatch[1]}" title="${esc(title)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    }

    const lmMatch = /loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/.exec(url);
    if (lmMatch) {
      return `<iframe class="lms-video-iframe" src="https://www.loom.com/embed/${lmMatch[1]}" title="${esc(title)}" allow="fullscreen" allowfullscreen></iframe>`;
    }

    if (/^https:\/\//i.test(url)) {
      return `<iframe class="lms-video-iframe" src="${esc(url)}" title="${esc(title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    return `
      <div class="lms-video-empty">
        <h3>Video gagal dimuat</h3>
        <p>Format tautan video tidak dikenali. Silakan hubungi admin atau coba beberapa saat lagi.</p>
      </div>`;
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

  function lessonProgressKey(modId, lessonId) {
    return `${modId}::${lessonId}`;
  }

  function isLessonDone(completedSet, mod, lesson, idx) {
    if (!lesson) return false;
    if (completedSet.has(lessonProgressKey(mod.id, lesson.id))) return true;
    if (idx === 0 && completedSet.has(mod.id)) return true;
    return false;
  }

  function summarizeModuleLessons(mod) {
    const lessons = Array.isArray(mod?.lessons) ? mod.lessons : [];
    let videoCount = 0;
    let textCount = 0;
    let downloadCount = 0;
    for (const l of lessons) {
      if (l.hasVideo || l.videoUrl) videoCount += 1;
      if (l.hasText || l.contentText) textCount += 1;
      downloadCount += Number(l.downloadCount || (Array.isArray(l.downloads) ? l.downloads.length : 0));
    }
    return { total: lessons.length, videoCount, textCount, downloadCount };
  }

  function renderLms(d) {
    const isAdmin = d.user?.role === "admin";
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    const hasVip = Boolean(d.hasAcademyVip || isAdmin);
    const bonuses = d.catalog?.bonuses || [];
    const acSettings = d.academySettings || d.catalog?.academySettings || {
      vipTitle: "Upgrade VIP Premium — NEXMUS Academy",
      vipPrice: 199000,
      vipDescription: "Buka akses penuh seluruh modul VIP Premium NEXMUS Academy sekali bayar seumur hidup.",
    };
    const orders = d.orders || [];
    const openOrder = getOpenOrder(orders);
    const openVipOrder = orders.find(
      (o) =>
        o.orderType === "academy_vip_upgrade" &&
        ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
    );
    const completedSet = new Set(d.lmsCompletedIds || []);

    const vipModules = bonuses.filter((b) => b.accessTier === "vip");
    const readyModules = bonuses.filter((b) => !b.isPreparing && (b.lessons || []).length > 0);
    const unlockedReadyModules = readyModules.filter((b) => !b.locked || isAdmin);

    let totalUnlockedLessons = 0;
    let doneUnlockedLessons = 0;
    for (const mod of unlockedReadyModules) {
      const ls = mod.lessons || [];
      totalUnlockedLessons += ls.length;
      ls.forEach((l, i) => {
        if (isLessonDone(completedSet, mod, l, i)) doneUnlockedLessons += 1;
      });
    }
    const pct = totalUnlockedLessons > 0 ? Math.round((doneUnlockedLessons / totalUnlockedLessons) * 100) : 0;

    // Admin manage toggle button & Admin bar
    const adminToggleBtn = $("btnToggleAcademyAdmin");
    if (adminToggleBtn) {
      adminToggleBtn.classList.toggle("hidden", !isAdmin);
      adminToggleBtn.setAttribute("aria-pressed", String(portalState.academyAdminMode));
      adminToggleBtn.textContent = portalState.academyAdminMode ? "Selesai kelola" : "Kelola materi";
    }
    const adminBar = $("academyAdminBar");
    if (adminBar) {
      adminBar.classList.toggle("hidden", !(isAdmin && portalState.academyAdminMode));
      if (isAdmin && portalState.academyAdminMode) {
        if ($("adminVipTitle") && document.activeElement !== $("adminVipTitle")) {
          $("adminVipTitle").value = acSettings.vipTitle || "";
        }
        if ($("adminVipPrice") && document.activeElement !== $("adminVipPrice")) {
          $("adminVipPrice").value = String(acSettings.vipPrice || 199000);
        }
        if ($("adminVipDesc") && document.activeElement !== $("adminVipDesc")) {
          $("adminVipDesc").value = acSettings.vipDescription || "";
        }
      }
    }

    // VIP Premium Upgrade Banner (for active Basic members when VIP modules exist)
    const vipBanner = $("academyVipBanner");
    if (vipBanner) {
      const showVipBanner = hasAccess && !hasVip && vipModules.length > 0 && !portalState.activeBonusId;
      vipBanner.classList.toggle("hidden", !showVipBanner);
      if (showVipBanner) {
        if ($("academyVipBannerTitle")) $("academyVipBannerTitle").textContent = acSettings.vipTitle || "Upgrade VIP Premium — NEXMUS Academy";
        if ($("academyVipBannerDesc")) {
          $("academyVipBannerDesc").textContent =
            acSettings.vipDescription ||
            `Buka ${vipModules.length} modul lanjutan VIP Premium berisi multi-video panduan, teks langkah-langkah, dan file download pelengkap.`;
        }
        if ($("academyVipPriceText")) $("academyVipPriceText").textContent = formatIdr(acSettings.vipPrice || 199000);
        const upBtn = $("btnUpgradeAcademyVip");
        if (upBtn) {
          upBtn.textContent = openVipOrder
            ? openVipOrder.status === "pending_payment"
              ? "Lanjutkan Pembayaran VIP →"
              : "Lihat Status Upgrade VIP →"
            : "Upgrade VIP Premium →";
        }
      }
    }

    // Header copy
    if ($("academyEyebrow")) {
      const tierTxt = hasVip ? "Akses VIP Premium Aktif" : hasAccess ? "Akses Basic (Termasuk Lisensi)" : "Belum Aktif";
      $("academyEyebrow").textContent = `Nexmus Academy · ${bonuses.length} modul · ${tierTxt}`;
    }

    const progBox = $("lmsProgressBox");
    const ctaBox = $("academyHeaderCta");

    if (readyModules.length === 0) {
      if ($("academyHeading")) $("academyHeading").textContent = "Materi sedang disiapkan";
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent =
          "Daftar topik modul sudah dapat dilihat di bawah. Video panduan, teks halaman, dan file download sedang dalam tahap persiapan.";
      }
      progBox?.classList.add("hidden");
      if (ctaBox) {
        ctaBox.innerHTML = !hasAccess ? `<a href="/checkout" class="btn btn-primary btn-sm">Lihat paket</a>` : "";
      }
    } else if (!hasAccess) {
      if ($("academyHeading")) $("academyHeading").textContent = "Buka materi dengan lisensi aktif";
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent = openOrder
          ? `Tersedia ${readyModules.length} modul. Akses level Basic terbuka otomatis setelah pembayaran pesanan ${openOrder.orderCode} lunas.`
          : `Tersedia ${readyModules.length} modul. Aktifkan lisensi sekali bayar untuk membuka modul Basic.`;
      }
      progBox?.classList.add("hidden");
      if (ctaBox) {
        ctaBox.innerHTML = openOrder
          ? `<a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary btn-sm">${openOrder.status === "pending_payment" ? "Lanjutkan pembayaran" : "Lihat status pesanan"}</a>`
          : `<a href="/checkout" class="btn btn-primary btn-sm">Lihat paket</a>`;
      }
    } else {
      const nextMod =
        unlockedReadyModules.find((m) => (m.lessons || []).some((l, i) => !isLessonDone(completedSet, m, l, i))) ||
        unlockedReadyModules[0];
      if ($("academyHeading")) {
        $("academyHeading").textContent =
          totalUnlockedLessons > 0 && doneUnlockedLessons === totalUnlockedLessons
            ? `Seluruh ${doneUnlockedLessons} materi tersedia selesai`
            : doneUnlockedLessons > 0
              ? `Lanjutkan belajar (${doneUnlockedLessons}/${totalUnlockedLessons} materi selesai)`
              : "Mulai belajar dari modul tersedia";
      }
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent = hasVip
          ? `Akses VIP Premium aktif — ${unlockedReadyModules.length} modul siap dipelajari penuh.`
          : `${unlockedReadyModules.length} modul Basic terbuka untuk lisensi Anda · ${vipModules.length} modul lanjutan tersedia di VIP Premium.`;
      }
      progBox?.classList.toggle("hidden", totalUnlockedLessons === 0);
      if ($("lmsProgressText")) $("lmsProgressText").textContent = `${doneUnlockedLessons} / ${totalUnlockedLessons} Selesai (${pct}%)`;
      if ($("lmsProgressFill")) $("lmsProgressFill").style.width = `${pct}%`;
      if (ctaBox) {
        ctaBox.innerHTML = nextMod
          ? `<button type="button" class="btn btn-primary btn-sm" data-open-bonus-btn="${esc(nextMod.id)}">${doneUnlockedLessons > 0 ? "Lanjutkan belajar" : "Mulai belajar"}</button>`
          : "";
      }
    }

    // 1. Render Module Catalog Grid (3 distinct visual states: Preparing / Locked VIP / Ready)
    const grid = $("memberBonusesGrid");
    if (grid) {
      grid.innerHTML = bonuses
        .map((b, idx) => {
          const theme = ACADEMY_THEMES[idx % ACADEMY_THEMES.length];
          const isPreparing = Boolean(b.isPreparing || (b.lessons || []).length === 0);
          const isVipMod = b.accessTier === "vip";
          const isLocked = Boolean(b.locked) && !isAdmin;
          const isLockedVip = !isPreparing && isVipMod && isLocked && hasAccess;
          const counts = summarizeModuleLessons(b);
          const lessons = b.lessons || [];
          const doneInMod = !isLocked && !isPreparing
            ? lessons.filter((l, i) => isLessonDone(completedSet, b, l, i)).length
            : 0;
          const modPct = counts.total > 0 ? Math.round((doneInMod / counts.total) * 100) : 0;
          const isDone = !isPreparing && !isLocked && counts.total > 0 && doneInMod === counts.total;
          const thumbUrl = !isPreparing ? resolveBonusThumbnail(b) : "";
          const canOpen = (hasAccess && !isPreparing && !isLocked) || (isAdmin && !isPreparing);
          const modNum = String(b.number || idx + 1).padStart(2, "0");

          const tierBadge = isVipMod
            ? `<span class="academy-tier-pill tier-vip">VIP Premium</span>`
            : `<span class="academy-tier-pill tier-basic">Basic</span>`;

          const countChips = [];
          if (counts.videoCount > 0) countChips.push(`<span>${counts.videoCount} Video</span>`);
          if (counts.textCount > 0) countChips.push(`<span>${counts.textCount} Panduan</span>`);
          if (counts.downloadCount > 0) countChips.push(`<span>${counts.downloadCount} Download</span>`);

          let previewHtml = "";
          if (!isPreparing && lessons.length > 0) {
            const topLessons = lessons.slice(0, 2);
            const moreCount = Math.max(0, lessons.length - 2);
            previewHtml = `
              <ul class="academy-card-preview-list">
                ${topLessons
                  .map(
                    (l, i) =>
                      `<li>${isLocked ? "🔒 " : `${i + 1}. `}${esc(l.title)}</li>`
                  )
                  .join("")}
                ${moreCount > 0 ? `<li style="color:var(--primary); font-weight:600;">+${moreCount} materi lainnya di dalam modul</li>` : ""}
              </ul>`;
          }

          let footAction = "";
          if (isPreparing) {
            footAction = `<span class="badge badge-neutral">⏳ Sedang disiapkan</span>`;
          } else if (!hasAccess) {
            footAction = `<span class="badge badge-warning">Perlu lisensi</span>`;
          } else if (isLockedVip) {
            footAction = `<button type="button" class="btn btn-primary btn-sm btn-upgrade-academy-vip">🔒 Upgrade VIP</button>`;
          } else if (isDone) {
            footAction = `<button type="button" class="btn btn-secondary btn-sm" data-open-bonus-btn="${esc(b.id)}">Tonton ulang</button>`;
          } else if (doneInMod > 0) {
            footAction = `<button type="button" class="btn btn-primary btn-sm" data-open-bonus-btn="${esc(b.id)}">Lanjutkan (${doneInMod}/${counts.total})</button>`;
          } else {
            footAction = `<button type="button" class="btn btn-primary btn-sm" data-open-bonus-btn="${esc(b.id)}">Buka modul</button>`;
          }

          const cardCls = [
            "academy-card",
            canOpen ? "is-clickable" : "",
            isPreparing ? "is-preparing" : "",
            isLockedVip ? "is-locked-vip" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return `
            <article class="${cardCls}" ${canOpen ? `data-open-bonus="${esc(b.id)}"` : ""}>
              <div class="academy-cover" style="--tone:${theme.tone};">
                ${thumbUrl ? `<img class="academy-cover-img" src="${esc(thumbUrl)}" alt="" loading="lazy" />` : ""}
                <div class="academy-cover-top">
                  <div class="academy-cover-badges">
                    <span class="academy-cover-cat">${esc(b.category || theme.cat)}</span>
                    ${tierBadge}
                  </div>
                  ${
                    isPreparing
                      ? `<span class="badge badge-neutral" style="font-size:10.5px;">Coming Soon</span>`
                      : isDone
                        ? `<span class="badge badge-success" style="font-size:11px;">Selesai</span>`
                        : isLockedVip
                          ? `<span class="badge badge-warning" style="font-size:11px;">Terkunci</span>`
                          : b.duration
                            ? `<span style="font-size:11.5px; font-weight:600; color:rgba(255,255,255,0.9); z-index:2;">${esc(b.duration)}</span>`
                            : ""
                  }
                </div>
                <div class="academy-cover-num">${modNum}</div>
                <svg class="academy-cover-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  ${isPreparing ? '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' : isLockedVip ? '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' : theme.icon}
                </svg>
              </div>

              <div class="academy-card-body">
                <h3>${esc(b.title)}</h3>
                <p>${esc(b.desc)}</p>
                ${
                  !isPreparing && countChips.length
                    ? `<div class="academy-card-counts">${countChips.join("")}</div>`
                    : ""
                }
                ${previewHtml}
                ${
                  !isPreparing && !isLocked && counts.total > 0
                    ? `<div class="academy-mod-prog"><div class="academy-mod-prog-fill" style="width:${modPct}%;"></div></div>`
                    : ""
                }
                <div class="academy-card-foot">
                  ${footAction}
                  ${
                    isAdmin && portalState.academyAdminMode
                      ? `<button type="button" class="btn btn-ghost btn-xs btn-admin-edit-bonus" data-id="${esc(b.id)}">Kelola (${counts.total})</button>`
                      : ""
                  }
                </div>
              </div>
            </article>`;
        })
        .join("");
    }

    // 2. Render Active Multi-Lesson Course Player if open
    const showingPlayer = Boolean(portalState.activeBonusId && hasAccess);
    $("lmsCatalogView")?.classList.toggle("hidden", showingPlayer);
    $("lmsPlayerView")?.classList.toggle("hidden", !showingPlayer);

    if (showingPlayer) {
      const modIdx = bonuses.findIndex((b) => b.id === portalState.activeBonusId);
      const mod = bonuses[modIdx >= 0 ? modIdx : 0];
      if (!mod) return;
      const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
      let lIdx = lessons.findIndex((l) => l.id === portalState.activeLessonId);
      if (lIdx < 0) lIdx = 0;
      const lesson = lessons[lIdx] || null;
      if (lesson) portalState.activeLessonId = lesson.id;

      const doneInMod = lessons.filter((l, i) => isLessonDone(completedSet, mod, l, i)).length;
      const isCurDone = lesson ? isLessonDone(completedSet, mod, lesson, lIdx) : false;

      if ($("lmsPlayerCounter")) {
        $("lmsPlayerCounter").textContent = `Modul ${mod.number || modIdx + 1}: ${mod.title} · Materi ${lessons.length ? lIdx + 1 : 0}/${lessons.length}`;
      }

      // Video Stage (hide completely when lesson is text-only with no videoUrl)
      const videoStage = $("lmsVideoStage");
      if (videoStage) {
        if (lesson && lesson.videoUrl) {
          videoStage.classList.remove("hidden");
          videoStage.innerHTML = buildVideoEmbedHtml(lesson.videoUrl, lesson.title);
        } else if (!lesson) {
          videoStage.classList.remove("hidden");
          videoStage.innerHTML = buildVideoEmbedHtml("", mod.title);
        } else {
          videoStage.classList.add("hidden");
          videoStage.innerHTML = "";
        }
      }

      if ($("lmsLessonCategory")) $("lmsLessonCategory").textContent = mod.category || "Materi";
      const tierEl = $("lmsLessonTierBadge");
      if (tierEl) {
        const isVip = mod.accessTier === "vip";
        tierEl.textContent = isVip ? "VIP Premium" : "Basic";
        tierEl.className = `academy-tier-pill ${isVip ? "tier-vip" : "tier-basic"}`;
      }
      const typeEl = $("lmsLessonTypeBadge");
      if (typeEl && lesson) {
        const typeLabel =
          lesson.videoUrl && lesson.contentText
            ? "Video + Panduan Teks"
            : lesson.videoUrl
              ? "Video Panduan"
              : "Teks Halaman";
        typeEl.textContent = typeLabel;
      }
      if ($("lmsLessonDuration")) $("lmsLessonDuration").textContent = lesson?.duration || "";
      if ($("lmsLessonTitle")) $("lmsLessonTitle").textContent = lesson ? `${lIdx + 1}. ${lesson.title}` : mod.title;
      if ($("lmsLessonDesc")) $("lmsLessonDesc").textContent = mod.desc || "";

      // Article Text Guide
      const contentBox = $("lmsLessonContent");
      if (contentBox) {
        const html = formatArticleHtml(lesson?.contentText || (!lesson ? mod.summary : ""));
        contentBox.innerHTML = html;
        contentBox.classList.toggle("hidden", !html);
      }

      // Download Menu
      const dlBox = $("lmsDownloadsBox");
      const dlList = $("lmsDownloadsList");
      const dlCount = $("lmsDownloadsCount");
      const downloads = Array.isArray(lesson?.downloads) ? lesson.downloads : [];
      if (dlBox && dlList) {
        dlBox.classList.toggle("hidden", downloads.length === 0);
        if (dlCount) dlCount.textContent = `${downloads.length} file`;
        dlList.innerHTML = downloads
          .map(
            (dl) => `
              <a class="lms-download-item" href="${esc(dl.url)}" target="_blank" rel="noopener noreferrer">
                <span class="lms-download-item-left">
                  <span class="lms-download-type">${esc(dl.fileType || "FILE")}</span>
                  <span class="lms-download-label">${esc(dl.label || "Unduh Materi")}</span>
                </span>
                <span class="btn btn-secondary btn-xs">Download &darr;</span>
              </a>`
          )
          .join("");
      }

      if ($("btnLmsPrev")) $("btnLmsPrev").disabled = lIdx <= 0;
      if ($("btnLmsNext")) $("btnLmsNext").disabled = lIdx >= lessons.length - 1;

      const compBtn = $("btnLmsToggleComplete");
      if (compBtn) {
        compBtn.classList.toggle("hidden", !lesson);
        compBtn.textContent = isCurDone ? "✓ Sudah selesai" : "Tandai selesai";
        compBtn.classList.toggle("btn-secondary", isCurDone);
        compBtn.classList.toggle("btn-primary", !isCurDone);
      }

      const editCurrBtn = $("btnLmsAdminEditCurrent");
      if (editCurrBtn) {
        editCurrBtn.classList.toggle("hidden", !isAdmin);
        editCurrBtn.dataset.id = mod.id;
      }

      $("lmsWorkspace")?.classList.toggle("is-theater", Boolean(portalState.lmsTheater));
      if ($("btnLmsTheaterMode")) {
        $("btnLmsTheaterMode").textContent = portalState.lmsTheater ? "Tampilkan Daftar" : "Mode Penuh";
      }

      if ($("lmsPlaylistHeading")) $("lmsPlaylistHeading").textContent = `Materi dalam Modul (${lessons.length})`;
      if ($("lmsPlaylistDone")) $("lmsPlaylistDone").textContent = `${doneInMod}/${lessons.length}`;

      const pl = $("lmsPlaylistItems");
      if (pl) {
        pl.innerHTML = lessons.length
          ? lessons
              .map((l, i) => {
                const active = lesson && l.id === lesson.id;
                const done = isLessonDone(completedSet, mod, l, i);
                const tags = [];
                if (l.videoUrl) tags.push("Video");
                if (l.contentText) tags.push("Teks");
                if ((l.downloads || []).length > 0) tags.push(`${l.downloads.length} Download`);
                if (l.duration) tags.push(l.duration);
                return `
                  <button type="button" class="lms-pl-item ${active ? "is-active" : ""} ${done ? "is-done" : ""}" data-select-lesson="${esc(l.id)}">
                    <span class="lms-pl-num">${done ? "✓" : String(i + 1).padStart(2, "0")}</span>
                    <span class="lms-pl-text">
                      <strong>${esc(l.title)}</strong>
                      <small>${esc(tags.join(" · ") || "Materi")}</small>
                    </span>
                  </button>`;
              })
              .join("")
          : `<p class="muted" style="font-size:12.5px; padding:8px;">Belum ada materi di dalam modul ini.</p>`;
      }
    }
  }

  function openBonusLesson(bonusId, lessonId = null) {
    const d = portalState.dashboard;
    if (!d) return;
    const isAdmin = d.user?.role === "admin";
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    if (!hasAccess) {
      notify("Aktifkan minimal 1 lisensi untuk membuka materi Nexmus Academy.");
      return;
    }
    const item = (d.catalog?.bonuses || []).find((b) => b.id === bonusId);
    if (!item) return;
    if (item.isPreparing && !isAdmin) {
      notify("Modul ini sedang disiapkan dan belum tersedia.");
      return;
    }
    if (item.locked && !isAdmin) {
      void triggerUpgradeAcademyVip();
      return;
    }
    const lessons = item.lessons || [];
    portalState.activeBonusId = bonusId;
    portalState.activeLessonId = lessonId || lessons[0]?.id || null;
    renderLms(d);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function triggerUpgradeAcademyVip() {
    const d = portalState.dashboard;
    const acSettings = d?.academySettings || d?.catalog?.academySettings || {};
    const openVipOrder = (d?.orders || []).find(
      (o) =>
        o.orderType === "academy_vip_upgrade" &&
        ["pending_payment", "awaiting_verification", "needs_followup"].includes(o.status)
    );
    if (openVipOrder) {
      window.location.href = openVipOrder.paylinkUrl || `/payment/${encodeURIComponent(openVipOrder.orderCode)}`;
      return;
    }
    const priceStr = formatIdr(acSettings.vipPrice || 199000);
    const ok =
      typeof window.openConfirmModal === "function"
        ? await window.openConfirmModal({
            title: acSettings.vipTitle || "Upgrade VIP Premium — NEXMUS Academy",
            desc: `Buka akses penuh seluruh modul VIP Premium (${priceStr} · sekali bayar Lifetime). Pembayaran dapat dilakukan langsung di halaman tagihan resmi.`,
            okLabel: `Lanjut Bayar (${priceStr})`,
            variant: "primary",
          })
        : confirm(`Upgrade ke VIP Premium NEXMUS Academy (${priceStr} · Lifetime)?`);
    if (!ok) return;
    try {
      const res = await apiJson("/api/member/academy/upgrade-vip", {
        method: "POST",
        body: JSON.stringify({}),
      });
      notify(res.existing ? "Mengarahkan ke tagihan VIP Premium…" : "Tagihan Upgrade VIP Premium dibuat!", "success");
      window.location.href = res.paymentUrl || `/payment/${encodeURIComponent(res.order.orderCode)}`;
    } catch (err) {
      notify(err.message || "Gagal membuat pesanan Upgrade VIP.", "error");
    }
  }

  function collectLessonsFromEditorDom() {
    const cards = Array.from(document.querySelectorAll("#bonusLessonsEditorList .academy-lesson-editor-card"));
    return cards.map((card, i) => {
      const dlRows = Array.from(card.querySelectorAll(".academy-dl-row"));
      const downloads = dlRows
        .map((row) => ({
          label: row.querySelector(".dl-label")?.value.trim() || "",
          url: row.querySelector(".dl-url")?.value.trim() || "",
          fileType: row.querySelector(".dl-type")?.value.trim() || "LINK",
        }))
        .filter((dl) => dl.url);
      return {
        id: card.dataset.lessonId || `lsn_${Date.now().toString(36)}_${i}`,
        title: card.querySelector(".lsn-title")?.value.trim() || `Materi ${i + 1}`,
        type: card.querySelector(".lsn-type")?.value || "video",
        duration: card.querySelector(".lsn-duration")?.value.trim() || "",
        videoUrl: card.querySelector(".lsn-video")?.value.trim() || "",
        contentText: card.querySelector(".lsn-content")?.value.trim() || "",
        downloads,
      };
    });
  }

  function renderLessonsEditor() {
    const box = $("bonusLessonsEditorList");
    if (!box) return;
    const list = portalState.editorLessons || [];
    if (!list.length) {
      box.innerHTML = `<div style="padding:14px; text-align:center; border:1px dashed var(--border); border-radius:10px; color:var(--text-secondary); font-size:12.5px;">Belum ada materi di modul ini. Klik <strong>+ Tambah Materi</strong> di atas untuk menambah video, teks halaman, atau menu download.</div>`;
      return;
    }
    box.innerHTML = list
      .map((l, idx) => {
        const dls = Array.isArray(l.downloads) ? l.downloads : [];
        return `
          <div class="academy-lesson-editor-card" data-lesson-idx="${idx}" data-lesson-id="${esc(l.id || "")}">
            <div class="academy-lesson-editor-head">
              <strong>Materi #${idx + 1}</strong>
              <div class="academy-lesson-editor-tools">
                <button type="button" class="btn btn-ghost btn-xs btn-lsn-up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""} title="Geser naik">&uarr;</button>
                <button type="button" class="btn btn-ghost btn-xs btn-lsn-down" data-idx="${idx}" ${idx === list.length - 1 ? "disabled" : ""} title="Geser turun">&darr;</button>
                <button type="button" class="btn btn-ghost btn-xs btn-lsn-del" data-idx="${idx}" style="color:var(--danger-text);" title="Hapus materi">Hapus</button>
              </div>
            </div>
            <div style="display:grid; grid-template-columns:1.5fr 1fr 0.8fr; gap:8px;">
              <input class="input lsn-title" type="text" value="${esc(l.title || "")}" placeholder="Judul materi / video" required />
              <select class="input select lsn-type">
                <option value="video" ${l.type === "video" ? "selected" : ""}>Video Panduan</option>
                <option value="text" ${l.type === "text" ? "selected" : ""}>Teks Halaman</option>
                <option value="hybrid" ${l.type === "hybrid" ? "selected" : ""}>Video + Teks</option>
              </select>
              <input class="input lsn-duration" type="text" value="${esc(l.duration || "")}" placeholder="Durasi" />
            </div>
            <input class="input lsn-video" type="url" value="${esc(l.videoUrl || "")}" placeholder="Link Video (YouTube / Google Drive / Vimeo / Loom / MP4) — opsional" />
            <textarea class="input textarea lsn-content" rows="3" placeholder="Teks halaman panduan (opsional). Gunakan '## Judul' untuk subjudul dan '- poin' untuk daftar.">${esc(l.contentText || "")}</textarea>
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <small style="font-weight:600; color:var(--text-secondary);">Menu Download Pelengkap (Link URL)</small>
                <button type="button" class="btn btn-ghost btn-xs btn-lsn-add-dl" data-idx="${idx}">+ Tambah Link Download</button>
              </div>
              <div class="academy-dl-editor-list">
                ${dls
                  .map(
                    (dl, dIdx) => `
                      <div class="academy-dl-row">
                        <input class="input dl-label" type="text" value="${esc(dl.label || "")}" placeholder="Nama tombol (mis. Template PDF)" />
                        <input class="input dl-url" type="url" value="${esc(dl.url || "")}" placeholder="https://drive.google.com/..." />
                        <input class="input dl-type" type="text" value="${esc(dl.fileType || "LINK")}" placeholder="PDF/ZIP" />
                        <button type="button" class="btn btn-ghost btn-xs btn-lsn-del-dl" data-idx="${idx}" data-didx="${dIdx}" style="color:var(--danger-text);">&times;</button>
                      </div>`
                  )
                  .join("")}
              </div>
            </div>
          </div>`;
      })
      .join("");
  }

  function openBonusEditDrawer(bonusId) {
    const isNew = !bonusId || bonusId === "__new__";
    const bonuses = portalState.dashboard?.catalog?.bonuses || [];
    const item = isNew ? null : bonuses.find((b) => b.id === bonusId);
    if (!isNew && !item) return;

    $("adminBonusDrawerTitle").textContent = isNew ? "Tambah Modul Baru" : `Kelola Modul #${item.number || ""}`;
    $("bonusEditId").value = isNew ? "__new__" : item.id;
    $("bonusEditTitle").value = item?.title || "";
    $("bonusEditTier").value = item?.accessTier === "vip" ? "vip" : "basic";
    $("bonusEditStatus").value = item?.status || "auto";
    $("bonusEditCategory").value = item?.category || "Materi";
    $("bonusEditDuration").value = item?.duration || "";
    if ($("bonusEditThumbUrl")) $("bonusEditThumbUrl").value = item?.thumbnailUrl || "";
    $("bonusEditDesc").value = item?.desc || "";
    $("btnDeleteBonusModule")?.classList.toggle("hidden", isNew);

    portalState.editorLessons = Array.isArray(item?.lessons)
      ? item.lessons.map((l) => ({
          ...l,
          downloads: Array.isArray(l.downloads) ? l.downloads.map((d) => ({ ...d })) : [],
        }))
      : [];
    renderLessonsEditor();
    $("adminBonusDrawerBackdrop")?.classList.remove("hidden");
  }

  function closeBonusEditDrawer() {
    $("adminBonusDrawerBackdrop")?.classList.add("hidden");
  }

  function showActivationGuide() {
    if (typeof window.openConfirmModal === "function") {
      window.openConfirmModal({
        title: "Cara Aktivasi Lisensi",
        desc: "1) Salin kunci lisensi di halaman Produk & Lisensi. 2) Unduh & buka aplikasi Arva Nexmus di perangkat sesuai paket Anda. 3) Tempel kunci pada layar aktivasi lalu klik Aktifkan.",
        okLabel: "Buka Pusat Instalasi",
        variant: "primary",
      }).then((ok) => {
        if (ok) goToPage("install");
      });
    } else {
      notify("Salin kunci lisensi, buka aplikasi Arva Nexmus, lalu tempel kunci di layar aktivasi.");
    }
  }

  async function loadMemberDashboard() {
    try {
      const data = await apiJson("/api/member/dashboard");
      renderMemberDashboard(data);
      if (data.user?.role === "admin" && typeof window.__arvaAdminBootstrap === "function") {
        window.__arvaAdminBootstrap(data.user);
      }
    } catch {
      /* ignore if unauthenticated */
    }
  }

  window.__arvaRefreshMemberDashboard = loadMemberDashboard;
  window.__arvaOpenBuyHistoryTab = () => {
    goToPage("buy-license");
    setBuyTab("history");
  };

  document.addEventListener("DOMContentLoaded", () => {
    // Multi-license selector
    $("memberLicenseSelector")?.addEventListener("change", (e) => {
      portalState.selectedLicenseId = e.target.value;
      if (portalState.dashboard) {
        renderMemberHero(portalState.dashboard);
        renderMemberLicensesSection(portalState.dashboard);
      }
    });

    $("btnShowActivationGuide")?.addEventListener("click", showActivationGuide);

    // Buy License tabs
    document.querySelectorAll("[data-buy-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setBuyTab(btn.dataset.buyTab));
    });
    $("btnBackToBuyPlans")?.addEventListener("click", () => setBuyTab("plans"));

    // Plan cards
    document.querySelectorAll("[data-select-plan]").forEach((btn) => {
      btn.addEventListener("click", () => {
        portalState.buyPlan = btn.dataset.selectPlan === "bundle" ? "bundle" : "desktop";
        updateOrderCalculator();
      });
    });

    // Qty pills
    document.querySelectorAll("[data-buy-qty]").forEach((btn) => {
      btn.addEventListener("click", () => {
        portalState.buyQty = Number(btn.dataset.buyQty) || 1;
        updateOrderCalculator();
      });
    });

    // Review / Checkout CTA with double-click guard
    $("btnCreateOrder")?.addEventListener("click", () => {
      if (portalState.submittingOrder) return;
      portalState.submittingOrder = true;
      const btn = $("btnCreateOrder");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Membuka halaman checkout…";
      }
      const plan = portalState.buyPlan === "bundle" ? "bundle" : "desktop";
      const qty = [1, 2, 3, 5].includes(portalState.buyQty) ? portalState.buyQty : 1;
      window.location.href = `/checkout?plan=${plan}&qty=${qty}`;
    });

    // Admin toggle on Academy
    $("btnToggleAcademyAdmin")?.addEventListener("click", () => {
      portalState.academyAdminMode = !portalState.academyAdminMode;
      if (portalState.dashboard) renderLms(portalState.dashboard);
    });

    // LMS Player & Admin Video Editor Controls
    $("btnLmsBackToGrid")?.addEventListener("click", () => {
      portalState.activeBonusId = null;
      portalState.activeLessonId = null;
      if ($("lmsVideoStage")) $("lmsVideoStage").innerHTML = "";
      if (portalState.dashboard) renderLms(portalState.dashboard);
    });

    $("btnLmsTheaterMode")?.addEventListener("click", () => {
      portalState.lmsTheater = !portalState.lmsTheater;
      if (portalState.dashboard) renderLms(portalState.dashboard);
    });

    $("btnLmsPrev")?.addEventListener("click", () => {
      const mod = (portalState.dashboard?.catalog?.bonuses || []).find((b) => b.id === portalState.activeBonusId);
      const lessons = mod?.lessons || [];
      const idx = lessons.findIndex((l) => l.id === portalState.activeLessonId);
      if (idx > 0) openBonusLesson(mod.id, lessons[idx - 1].id);
    });

    $("btnLmsNext")?.addEventListener("click", () => {
      const mod = (portalState.dashboard?.catalog?.bonuses || []).find((b) => b.id === portalState.activeBonusId);
      const lessons = mod?.lessons || [];
      const idx = lessons.findIndex((l) => l.id === portalState.activeLessonId);
      if (idx >= 0 && idx < lessons.length - 1) openBonusLesson(mod.id, lessons[idx + 1].id);
    });

    $("btnLmsToggleComplete")?.addEventListener("click", async () => {
      if (!portalState.activeBonusId || !portalState.activeLessonId) return;
      const key = lessonProgressKey(portalState.activeBonusId, portalState.activeLessonId);
      try {
        const res = await apiJson(
          `/api/member/bonuses/${encodeURIComponent(key)}/toggle-complete`,
          { method: "POST" }
        );
        if (portalState.dashboard) {
          portalState.dashboard.lmsCompletedIds = res.completedIds || [];
          renderLms(portalState.dashboard);
        }
        notify(res.completed ? "Materi ditandai selesai." : "Tanda selesai dibatalkan.", "success");
      } catch (err) {
        notify(err.message, "error");
      }
    });

    $("btnUpgradeAcademyVip")?.addEventListener("click", () => {
      void triggerUpgradeAcademyVip();
    });

    $("btnAdminAddBonusModule")?.addEventListener("click", () => {
      openBonusEditDrawer("__new__");
    });

    $("adminAcademyVipForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("btnSaveAdminVipSettings");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Menyimpan…";
      }
      try {
        const res = await apiJson("/api/admin/academy/settings", {
          method: "POST",
          body: JSON.stringify({
            vipTitle: $("adminVipTitle")?.value.trim() || "",
            vipPrice: Number($("adminVipPrice")?.value || 199000),
            vipDescription: $("adminVipDesc")?.value.trim() || "",
          }),
        });
        notify(res.message || "Pengaturan VIP Premium disimpan.", "success");
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message, "error");
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Simpan Pengaturan VIP";
        }
      }
    });

    $("btnAddLessonRow")?.addEventListener("click", () => {
      portalState.editorLessons = collectLessonsFromEditorDom();
      portalState.editorLessons.push({
        id: `lsn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title: `Materi ${portalState.editorLessons.length + 1}`,
        type: "video",
        duration: "",
        videoUrl: "",
        contentText: "",
        downloads: [],
      });
      renderLessonsEditor();
    });

    $("bonusLessonsEditorList")?.addEventListener("click", (e) => {
      const upBtn = e.target.closest(".btn-lsn-up");
      if (upBtn) {
        const idx = Number(upBtn.dataset.idx);
        const list = collectLessonsFromEditorDom();
        if (idx > 0) {
          [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
          portalState.editorLessons = list;
          renderLessonsEditor();
        }
        return;
      }
      const downBtn = e.target.closest(".btn-lsn-down");
      if (downBtn) {
        const idx = Number(downBtn.dataset.idx);
        const list = collectLessonsFromEditorDom();
        if (idx >= 0 && idx < list.length - 1) {
          [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
          portalState.editorLessons = list;
          renderLessonsEditor();
        }
        return;
      }
      const delBtn = e.target.closest(".btn-lsn-del");
      if (delBtn) {
        const idx = Number(delBtn.dataset.idx);
        const list = collectLessonsFromEditorDom();
        list.splice(idx, 1);
        portalState.editorLessons = list;
        renderLessonsEditor();
        return;
      }
      const addDl = e.target.closest(".btn-lsn-add-dl");
      if (addDl) {
        const idx = Number(addDl.dataset.idx);
        const list = collectLessonsFromEditorDom();
        if (list[idx]) {
          list[idx].downloads = Array.isArray(list[idx].downloads) ? list[idx].downloads : [];
          list[idx].downloads.push({ label: "", url: "", fileType: "PDF" });
          portalState.editorLessons = list;
          renderLessonsEditor();
        }
        return;
      }
      const delDl = e.target.closest(".btn-lsn-del-dl");
      if (delDl) {
        const idx = Number(delDl.dataset.idx);
        const dIdx = Number(delDl.dataset.didx);
        const list = collectLessonsFromEditorDom();
        if (list[idx] && Array.isArray(list[idx].downloads)) {
          list[idx].downloads.splice(dIdx, 1);
          portalState.editorLessons = list;
          renderLessonsEditor();
        }
      }
    });

    $("btnDeleteBonusModule")?.addEventListener("click", async () => {
      const id = $("bonusEditId").value;
      if (!id || id === "__new__") return;
      const ok =
        typeof window.openConfirmModal === "function"
          ? await window.openConfirmModal({
              title: "Hapus Modul Ini?",
              desc: "Seluruh daftar materi di dalam modul ini akan dihapus permanen dari NEXMUS Academy.",
              okLabel: "Ya, Hapus Modul",
              variant: "danger",
            })
          : confirm("Hapus modul ini beserta seluruh materinya?");
      if (!ok) return;
      try {
        const res = await apiJson(`/api/admin/bonuses/${encodeURIComponent(id)}`, { method: "DELETE" });
        notify(res.message || "Modul dihapus.", "success");
        if (portalState.activeBonusId === id) {
          portalState.activeBonusId = null;
          portalState.activeLessonId = null;
        }
        closeBonusEditDrawer();
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message, "error");
      }
    });

    $("btnLmsAdminEditCurrent")?.addEventListener("click", (e) => {
      const id = e.currentTarget.dataset.id || portalState.activeBonusId;
      if (id) openBonusEditDrawer(id);
    });

    $("btnCloseBonusDrawer")?.addEventListener("click", closeBonusEditDrawer);
    $("btnCancelBonusDrawer")?.addEventListener("click", closeBonusEditDrawer);
    $("adminBonusDrawerBackdrop")?.addEventListener("click", (e) => {
      if (e.target === $("adminBonusDrawerBackdrop")) closeBonusEditDrawer();
    });

    $("adminBonusForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("bonusEditId").value;
      const isNew = !id || id === "__new__";
      const btn = $("btnSaveBonusDrawer");
      btn.disabled = true;
      btn.textContent = "Menyimpan…";
      const lessons = collectLessonsFromEditorDom();
      const payload = {
        title: $("bonusEditTitle").value.trim(),
        accessTier: $("bonusEditTier")?.value === "vip" ? "vip" : "basic",
        status: $("bonusEditStatus")?.value || "auto",
        thumbnailUrl: $("bonusEditThumbUrl")?.value.trim() || "",
        category: $("bonusEditCategory").value.trim(),
        duration: $("bonusEditDuration").value.trim(),
        desc: $("bonusEditDesc").value.trim(),
        lessons,
      };
      try {
        const url = isNew ? "/api/admin/bonuses" : `/api/admin/bonuses/${encodeURIComponent(id)}`;
        const res = await apiJson(url, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        notify(res.message || "Modul & daftar materi berhasil disimpan.", "success");
        closeBonusEditDrawer();
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan Modul";
      }
    });

    // Global delegated clicks for portal components
    document.addEventListener("click", async (e) => {
      if (e.target.closest("#btnHeroAdminManageLic")) {
        goToPage("settings", { settingsTab: "licenses" });
        return;
      }
      if (e.target.closest("#btnHeroInstallHub")) {
        goToPage("install");
        return;
      }
      if (e.target.closest("#btnHeroActivation")) {
        showActivationGuide();
        return;
      }
      if (e.target.closest("#btnHeroManageDevices")) {
        $("memberLicensesCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (e.target.closest("#btnEmptyOrdersSeePlans")) {
        setBuyTab("plans");
        return;
      }

      const gotoInstallBtn = e.target.closest("[data-goto-install]");
      if (gotoInstallBtn) {
        goToInstallTab(gotoInstallBtn.dataset.gotoInstall);
        return;
      }

      const maskBtn = e.target.closest(".btn-toggle-lic-mask");
      if (maskBtn) {
        const licId = maskBtn.dataset.lic;
        if (licId) {
          portalState.revealedKeys[licId] = !portalState.revealedKeys[licId];
          if (portalState.dashboard) renderMemberLicensesSection(portalState.dashboard);
        }
        return;
      }

      const copyBtn = e.target.closest(".btn-copy-lic-key");
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.key || "");
          notify("Kunci lisensi disalin ke clipboard.", "success");
        } catch {
          notify("Gagal menyalin kunci.", "error");
        }
        return;
      }

      const editBonusBtn = e.target.closest(".btn-admin-edit-bonus");
      if (editBonusBtn) {
        e.stopPropagation();
        openBonusEditDrawer(editBonusBtn.dataset.id);
        return;
      }

      const openBonusBtn = e.target.closest("[data-open-bonus-btn]");
      if (openBonusBtn) {
        e.stopPropagation();
        openBonusLesson(openBonusBtn.dataset.openBonusBtn);
        return;
      }

      const openBonusCard = e.target.closest("[data-open-bonus]");
      if (openBonusCard && !e.target.closest("button, a")) {
        openBonusLesson(openBonusCard.dataset.openBonus);
        return;
      }

      const selectLesson = e.target.closest("[data-select-lesson]");
      if (selectLesson && portalState.activeBonusId) {
        openBonusLesson(portalState.activeBonusId, selectLesson.dataset.selectLesson);
        return;
      }

      const upgradeVipBtn = e.target.closest(".btn-upgrade-academy-vip");
      if (upgradeVipBtn) {
        e.stopPropagation();
        void triggerUpgradeAcademyVip();
        return;
      }

      const selectPl = e.target.closest("[data-select-bonus]");
      if (selectPl) {
        openBonusLesson(selectPl.dataset.selectBonus);
        return;
      }

      const upgradeBtn = e.target.closest(".btn-upgrade-android-lic");
      if (upgradeBtn) {
        const licId = upgradeBtn.dataset.lic;
        if (!licId) return;
        const ok =
          typeof window.openConfirmModal === "function"
            ? await window.openConfirmModal({
                title: "Upgrade ke Android",
                desc: "Tambah 1 slot Smartphone Android (+Rp 50.000 · Lifetime). Kunci lama dan perangkat Windows tetap aktif.",
                okLabel: "Bayar via QRIS",
                variant: "primary",
              })
            : confirm("Tambah 1 slot Smartphone Android (+Rp 50.000 · Lifetime)?");
        if (!ok) return;
        upgradeBtn.disabled = true;
        const prevText = upgradeBtn.textContent;
        upgradeBtn.textContent = "Membuat tagihan…";
        try {
          const res = await apiJson(`/api/member/licenses/${encodeURIComponent(licId)}/upgrade-android`, {
            method: "POST",
            body: JSON.stringify({}),
          });
          notify(res.existing ? "Mengarahkan ke tagihan upgrade…" : "Mengarahkan ke pembayaran QRIS…");
          window.location.href = res.paymentUrl || `/payment/${encodeURIComponent(res.order.orderCode)}`;
        } catch (err) {
          notify(err.message, "error");
          upgradeBtn.disabled = false;
          upgradeBtn.textContent = prevText;
        }
        return;
      }

      const unbindBtn = e.target.closest(".btn-unbind-my-device");
      if (unbindBtn) {
        const ok =
          typeof window.openConfirmModal === "function"
            ? await window.openConfirmModal({
                title: "Lepas Perangkat?",
                desc: "Perangkat ini akan dilepas agar slot bisa digunakan di perangkat lain.",
                okLabel: "Ya, Lepas",
                variant: "danger",
              })
            : confirm("Lepas perangkat ini agar slot bisa dipakai di perangkat lain?");
        if (!ok) return;
        try {
          const res = await apiJson(`/api/member/licenses/${encodeURIComponent(unbindBtn.dataset.lic)}/unbind`, {
            method: "POST",
            body: JSON.stringify({ deviceId: unbindBtn.dataset.dev }),
          });
          notify(res.message || "Perangkat dilepas.", "success");
          await loadMemberDashboard();
        } catch (err) {
          notify(err.message, "error");
        }
        return;
      }
    });

    void loadMemberDashboard();
  });
})();
