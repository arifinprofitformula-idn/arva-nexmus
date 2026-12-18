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
    lmsTheater: false,
    academyAdminMode: false,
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
      apkPanel.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px;">
          <span class="portal-tile green">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
              <rect width="14" height="20" x="5" y="2" rx="2" /><path d="M12 18h.01" />
            </svg>
          </span>
          <div>
            <h3 style="margin:0; font-family:var(--font-display); font-size:16px;">Aplikasi Android (.apk)</h3>
            <small style="color:var(--text-secondary);">Versi ${esc(meta.android.version)}${meta.android.size ? ` · ${esc(meta.android.size)}` : ""}${meta.android.updatedDate ? ` · Update terakhir ${esc(meta.android.updatedDate)}` : ""} · Sumber resmi Arva Nexmus</small>
          </div>
        </div>
        <ol class="step-list">
          <li>Unduh berkas APK resmi di ponsel Android Anda.</li>
          <li>Periksa nama berkas dan izinkan pemasangan aplikasi dari browser bila diminta sistem.</li>
          <li>Buka aplikasi Arva Nexmus dan masukkan kunci lisensi paket Windows + Android Anda.</li>
        </ol>
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          ${
            !hasAccess
              ? `<a href="/checkout?plan=bundle" class="btn btn-primary">Pilih paket Windows + Android &rarr;</a>`
              : !hasAndroid
                ? `<button type="button" class="btn btn-primary" data-nav="my-licenses">Upgrade ke Android (+Rp 50.000)</button>`
                : meta.android.available
                  ? `<a href="${esc(meta.android.href)}" class="btn btn-primary" download="${esc(meta.android.fileName)}">Unduh APK Android</a>`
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
    const allowedPages = isRestricted ? ["my-licenses", "settings"] : null;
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

    // Auto-open Member Area for regular customers (and enforce restriction if on blocked hash)
    const currentHash = window.location.hash.replace(/^#/, "");
    if (!portalState.initializedDefaultTab) {
      portalState.initializedDefaultTab = true;
      if (!isAdmin) {
        const target = isRestricted && currentHash === "settings" ? "settings" : "my-licenses";
        goToPage(target, { silent: true });
      }
    } else if (isRestricted && currentHash && !allowedPages.includes(currentHash)) {
      goToPage("my-licenses", { silent: true });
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

    // Render Produk & Lisensi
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

    // Render Nexmus Academy
    renderLms(d);
    updateOrderCalculator();

    // Update Academy teaser count on Produk & Lisensi
    const playableCount = bonuses.filter((b) => Boolean(String(b.videoUrl || "").trim())).length;
    if ($("memberAcademyTeaserSub")) {
      $("memberAcademyTeaserSub").textContent =
        playableCount > 0
          ? `${playableCount} dari ${bonuses.length} materi tersedia · Lanjutkan belajar`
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

  function renderLms(d) {
    const isAdmin = d.user?.role === "admin";
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    const bonuses = d.catalog?.bonuses || [];
    const openOrder = getOpenOrder(d.orders || []);
    const completedSet = new Set(d.lmsCompletedIds || []);

    const playableList = bonuses.filter((b) => Boolean(String(b.videoUrl || "").trim()));
    const playableCount = playableList.length;
    const donePlayable = playableList.filter((b) => completedSet.has(b.id)).length;
    const pct = playableCount > 0 ? Math.round((donePlayable / playableCount) * 100) : 0;

    // Admin manage toggle button
    const adminToggleBtn = $("btnToggleAcademyAdmin");
    if (adminToggleBtn) {
      adminToggleBtn.classList.toggle("hidden", !isAdmin);
      adminToggleBtn.setAttribute("aria-pressed", String(portalState.academyAdminMode));
      adminToggleBtn.textContent = portalState.academyAdminMode ? "Selesai kelola" : "Kelola materi";
    }

    // Header copy & state honesty (6 states: unpublished, locked, available, in progress, completed, error)
    if ($("academyEyebrow")) {
      $("academyEyebrow").textContent = `Nexmus Academy · Bonus Member · ${bonuses.length} modul`;
    }

    const progBox = $("lmsProgressBox");
    const ctaBox = $("academyHeaderCta");

    if (playableCount === 0) {
      // ALL UNPUBLISHED — hide progress bar, hide play CTA
      if ($("academyHeading")) $("academyHeading").textContent = "Materi sedang disiapkan";
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent =
          "Daftar topik sudah dapat dilihat di bawah. Video panduan sedang dalam tahap persiapan dan akan segera tersedia.";
      }
      progBox?.classList.add("hidden");
      if (ctaBox) {
        ctaBox.innerHTML = !hasAccess
          ? `<a href="/checkout" class="btn btn-primary btn-sm">Lihat paket</a>`
          : "";
      }
    } else if (!hasAccess) {
      // LOCKED
      if ($("academyHeading")) $("academyHeading").textContent = "Buka materi dengan lisensi aktif";
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent = openOrder
          ? `Tersedia ${playableCount} dari ${bonuses.length} materi. Akses terbuka otomatis setelah pembayaran pesanan ${openOrder.orderCode} lunas.`
          : `Tersedia ${playableCount} dari ${bonuses.length} materi. Aktifkan lisensi sekali bayar untuk mulai belajar.`;
      }
      progBox?.classList.add("hidden");
      if (ctaBox) {
        ctaBox.innerHTML = openOrder
          ? `<a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary btn-sm">${openOrder.status === "pending_payment" ? "Lanjutkan pembayaran" : "Lihat status pesanan"}</a>`
          : `<a href="/checkout" class="btn btn-primary btn-sm">Lihat paket</a>`;
      }
    } else {
      // AVAILABLE / IN PROGRESS / COMPLETED
      const nextLesson = playableList.find((b) => !completedSet.has(b.id)) || playableList[0];
      if ($("academyHeading")) {
        $("academyHeading").textContent =
          donePlayable === playableCount
            ? `${donePlayable} dari ${playableCount} materi tersedia selesai`
            : donePlayable > 0
              ? `Lanjutkan belajar (${donePlayable}/${playableCount} selesai)`
              : "Mulai belajar dari modul tersedia";
      }
      if ($("bonusAccessNotice")) {
        $("bonusAccessNotice").textContent =
          playableCount < bonuses.length
            ? `${playableCount} dari ${bonuses.length} modul sudah tersedia dan siap dipelajari.`
            : `Seluruh ${playableCount} modul siap dipelajari kapan saja.`;
      }
      progBox?.classList.remove("hidden");
      if ($("lmsProgressText")) $("lmsProgressText").textContent = `${donePlayable} / ${playableCount} Selesai (${pct}%)`;
      if ($("lmsProgressFill")) $("lmsProgressFill").style.width = `${pct}%`;
      if (ctaBox && nextLesson) {
        ctaBox.innerHTML = `<button type="button" class="btn btn-primary btn-sm" data-open-bonus-btn="${esc(nextLesson.id)}">${donePlayable > 0 && donePlayable < playableCount ? "Lanjutkan" : "Mulai belajar"}</button>`;
      }
    }

    if ($("lmsPlaylistDone")) $("lmsPlaylistDone").textContent = `${donePlayable}/${playableCount}`;
    if ($("lmsPlaylistHeading")) $("lmsPlaylistHeading").textContent = `Daftar Materi (${playableCount} tersedia)`;

    // 1. Render Catalog Grid
    const grid = $("memberBonusesGrid");
    if (grid) {
      grid.innerHTML = bonuses
        .map((b, idx) => {
          const theme = ACADEMY_THEMES[idx % ACADEMY_THEMES.length];
          const hasVideo = Boolean(String(b.videoUrl || "").trim());
          const isDone = hasVideo && completedSet.has(b.id);
          const thumbUrl = hasVideo ? resolveBonusThumbnail(b) : "";
          const canOpen = hasAccess && hasVideo;
          const modNum = String(b.number || idx + 1).padStart(2, "0");

          let footAction = "";
          if (!hasVideo) {
            footAction = `<span class="badge badge-neutral">Segera hadir</span>`;
          } else if (!hasAccess) {
            footAction = `<span class="badge badge-warning">Perlu lisensi</span>`;
          } else if (isDone) {
            footAction = `<button type="button" class="btn btn-secondary btn-sm" data-open-bonus-btn="${esc(b.id)}">Tonton ulang</button>`;
          } else {
            footAction = `<button type="button" class="btn btn-primary btn-sm" data-open-bonus-btn="${esc(b.id)}">Buka materi</button>`;
          }

          return `
            <article class="academy-card ${canOpen ? "is-clickable" : ""}" ${canOpen ? `data-open-bonus="${esc(b.id)}"` : ""}>
              <div class="academy-cover" style="--tone:${theme.tone};">
                ${thumbUrl ? `<img class="academy-cover-img" src="${esc(thumbUrl)}" alt="" loading="lazy" />` : ""}
                <div class="academy-cover-top">
                  <span class="academy-cover-cat">${esc(b.category || theme.cat)}</span>
                  ${
                    isDone
                      ? `<span class="badge badge-success" style="font-size:11px;">Selesai</span>`
                      : hasVideo && b.duration
                        ? `<span style="font-size:11.5px; font-weight:600; color:rgba(255,255,255,0.9);">${esc(b.duration)}</span>`
                        : ""
                  }
                </div>
                <div class="academy-cover-num">${modNum}</div>
                <svg class="academy-cover-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  ${theme.icon}
                </svg>
              </div>

              <div class="academy-card-body">
                <h3>${esc(b.title)}</h3>
                <p>${esc(b.desc)}</p>
                <div class="academy-card-foot">
                  ${footAction}
                  ${
                    isAdmin && portalState.academyAdminMode
                      ? `<button type="button" class="btn btn-ghost btn-xs btn-admin-edit-bonus" data-id="${esc(b.id)}">Edit</button>`
                      : ""
                  }
                </div>
              </div>
            </article>`;
        })
        .join("");
    }

    // 2. Render Active Video Player if open
    const showingPlayer = Boolean(portalState.activeBonusId && hasAccess);
    $("lmsCatalogView")?.classList.toggle("hidden", showingPlayer);
    $("lmsPlayerView")?.classList.toggle("hidden", !showingPlayer);

    if (showingPlayer) {
      const idx = bonuses.findIndex((b) => b.id === portalState.activeBonusId);
      const current = bonuses[idx >= 0 ? idx : 0];
      if (!current) return;

      const isDone = completedSet.has(current.id);
      if ($("lmsPlayerCounter")) $("lmsPlayerCounter").textContent = `Modul ${idx + 1} dari ${bonuses.length}`;
      if ($("lmsVideoStage")) $("lmsVideoStage").innerHTML = buildVideoEmbedHtml(current.videoUrl, current.title);
      if ($("lmsLessonCategory")) $("lmsLessonCategory").textContent = current.category || "Materi";
      if ($("lmsLessonDuration")) $("lmsLessonDuration").textContent = current.videoUrl && current.duration ? current.duration : "";
      if ($("lmsLessonTitle")) $("lmsLessonTitle").textContent = `${current.number || idx + 1}. ${current.title}`;
      if ($("lmsLessonDesc")) $("lmsLessonDesc").textContent = current.desc || "";
      if ($("lmsLessonSummary")) {
        $("lmsLessonSummary").textContent = current.summary || "";
        $("lmsLessonSummary").classList.toggle("hidden", !current.summary);
      }

      if ($("btnLmsPrev")) $("btnLmsPrev").disabled = idx <= 0;
      if ($("btnLmsNext")) $("btnLmsNext").disabled = idx >= bonuses.length - 1;

      const compBtn = $("btnLmsToggleComplete");
      if (compBtn) {
        compBtn.classList.toggle("hidden", !current.videoUrl);
        compBtn.textContent = isDone ? "✓ Sudah selesai" : "Tandai selesai";
        compBtn.classList.toggle("btn-secondary", isDone);
        compBtn.classList.toggle("btn-primary", !isDone);
      }

      const resBtn = $("btnLmsResource");
      if (resBtn) {
        resBtn.classList.toggle("hidden", !current.resourceUrl);
        if (current.resourceUrl) resBtn.href = current.resourceUrl;
      }

      const editCurrBtn = $("btnLmsAdminEditCurrent");
      if (editCurrBtn) {
        editCurrBtn.classList.toggle("hidden", !isAdmin);
        editCurrBtn.dataset.id = current.id;
      }

      $("lmsWorkspace")?.classList.toggle("is-theater", Boolean(portalState.lmsTheater));
      if ($("btnLmsTheaterMode")) {
        $("btnLmsTheaterMode").textContent = portalState.lmsTheater ? "Tampilkan Daftar" : "Mode Penuh";
      }

      const pl = $("lmsPlaylistItems");
      if (pl) {
        pl.innerHTML = bonuses
          .map((b, i) => {
            const active = b.id === current.id;
            const hasVid = Boolean(String(b.videoUrl || "").trim());
            const done = hasVid && completedSet.has(b.id);
            return `
              <button type="button" class="lms-pl-item ${active ? "is-active" : ""} ${done ? "is-done" : ""}" data-select-bonus="${esc(b.id)}" ${!hasVid && !isAdmin ? "disabled" : ""}>
                <span class="lms-pl-num">${done ? "✓" : String(b.number || i + 1).padStart(2, "0")}</span>
                <span class="lms-pl-text">
                  <strong>${esc(b.title)}</strong>
                  <small>${hasVid ? `${esc(b.category || "Materi")}${b.duration ? ` · ${esc(b.duration)}` : ""}` : "Segera hadir"}</small>
                </span>
              </button>`;
          })
          .join("");
      }
    }
  }

  function openBonusLesson(bonusId) {
    const d = portalState.dashboard;
    if (!d) return;
    const isAdmin = d.user?.role === "admin";
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    if (!hasAccess) {
      notify("Aktifkan minimal 1 lisensi untuk membuka materi Nexmus Academy.");
      return;
    }
    const item = (d.catalog?.bonuses || []).find((b) => b.id === bonusId);
    if (!item || (!String(item.videoUrl || "").trim() && !isAdmin)) {
      notify("Materi ini sedang disiapkan dan belum tersedia.");
      return;
    }
    portalState.activeBonusId = bonusId;
    renderLms(d);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openBonusEditDrawer(bonusId) {
    const bonuses = portalState.dashboard?.catalog?.bonuses || [];
    const item = bonuses.find((b) => b.id === bonusId);
    if (!item) return;
    $("bonusEditId").value = item.id;
    $("bonusEditTitle").value = item.title || "";
    $("bonusEditVideoUrl").value = item.videoUrl || "";
    if ($("bonusEditThumbUrl")) $("bonusEditThumbUrl").value = item.thumbnailUrl || "";
    $("bonusEditCategory").value = item.category || "";
    $("bonusEditDuration").value = item.duration || "";
    $("bonusEditDesc").value = item.desc || "";
    $("bonusEditSummary").value = item.summary || "";
    $("bonusEditResourceUrl").value = item.resourceUrl || "";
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
      if ($("lmsVideoStage")) $("lmsVideoStage").innerHTML = "";
      if (portalState.dashboard) renderLms(portalState.dashboard);
    });

    $("btnLmsTheaterMode")?.addEventListener("click", () => {
      portalState.lmsTheater = !portalState.lmsTheater;
      if (portalState.dashboard) renderLms(portalState.dashboard);
    });

    $("btnLmsPrev")?.addEventListener("click", () => {
      const list = portalState.dashboard?.catalog?.bonuses || [];
      const idx = list.findIndex((b) => b.id === portalState.activeBonusId);
      if (idx > 0) openBonusLesson(list[idx - 1].id);
    });

    $("btnLmsNext")?.addEventListener("click", () => {
      const list = portalState.dashboard?.catalog?.bonuses || [];
      const idx = list.findIndex((b) => b.id === portalState.activeBonusId);
      if (idx >= 0 && idx < list.length - 1) openBonusLesson(list[idx + 1].id);
    });

    $("btnLmsToggleComplete")?.addEventListener("click", async () => {
      if (!portalState.activeBonusId) return;
      try {
        const res = await apiJson(
          `/api/member/bonuses/${encodeURIComponent(portalState.activeBonusId)}/toggle-complete`,
          { method: "POST" }
        );
        if (portalState.dashboard) {
          portalState.dashboard.lmsCompletedIds = res.completedIds || [];
          renderLms(portalState.dashboard);
        }
        notify(res.completed ? "Modul ditandai selesai." : "Tanda selesai dibatalkan.", "success");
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
      const btn = $("btnSaveBonusDrawer");
      btn.disabled = true;
      btn.textContent = "Menyimpan…";
      try {
        const res = await apiJson(`/api/admin/bonuses/${encodeURIComponent(id)}`, {
          method: "POST",
          body: JSON.stringify({
            title: $("bonusEditTitle").value.trim(),
            videoUrl: $("bonusEditVideoUrl").value.trim(),
            thumbnailUrl: $("bonusEditThumbUrl")?.value.trim() || "",
            category: $("bonusEditCategory").value.trim(),
            duration: $("bonusEditDuration").value.trim(),
            desc: $("bonusEditDesc").value.trim(),
            summary: $("bonusEditSummary").value.trim(),
            resourceUrl: $("bonusEditResourceUrl").value.trim(),
          }),
        });
        notify(res.message || "Materi modul berhasil disimpan.", "success");
        closeBonusEditDrawer();
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan Video";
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
