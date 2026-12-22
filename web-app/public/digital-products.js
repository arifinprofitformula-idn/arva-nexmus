(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const rupiah = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n) || 0);
  const categoryLabel = { account: "Akses Akun", ecourse: "E-course · Nexmus Academy", ebook: "Ebook", license: "Lisensi tambahan produk" };
  const coverUrl = (value) => {
    const url = String(value || "").trim();
    return /^https?:\/\//i.test(url) || /^\/uploads\/digital-products\/[a-zA-Z0-9._-]+$/.test(url) ? url : "";
  };
  const productCover = (url, name) => coverUrl(url)
    ? `<div class="dp-product-cover"><img src="${esc(coverUrl(url))}" alt="Cover ${esc(name)}" loading="lazy"></div>`
    : `<div class="dp-product-cover dp-product-cover-empty"><div class="dp-product-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v14H3zM7 7V5a5 5 0 0 1 10 0v2M8 12h8M8 16h5" /></svg></div><span>ARVA NEXMUS</span></div>`;
  let shopLoaded = false;
  let academyModules = [];
  let busy = false;

  async function request(url, options = {}) {
    const res = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.message || `Permintaan gagal (${res.status})`);
    return data;
  }

  async function loadMine() {
    const root = $("dpPurchasedList"); root.innerHTML = '<div class="dp-empty">Memuat akses Anda…</div>';
    try {
      const data = await request("/api/digital-products/mine");
      if (!data.orders.length) { root.innerHTML = '<div class="dp-empty"><strong>Belum ada akses produk.</strong><span>Pembelian yang sudah dibayar akan muncul di sini.</span></div>'; return; }
      root.innerHTML = data.orders.map((order) => {
        let detail = "";
        if (order.category === "ecourse") detail = `<div class="dp-delivery-note">E-course ini menggunakan materi Nexmus Academy. Akses modul tersedia pada akun Anda setelah pembayaran.</div><button type="button" class="btn btn-primary btn-sm" data-dp-open-course="${esc(order.academyModuleId)}">Buka e-course di Academy ↗</button>`;
        else if (order.category === "ebook") detail = `<a class="btn btn-primary btn-sm" href="${esc(order.deliverableUrl)}" target="_blank" rel="noopener noreferrer">Buka / unduh ebook ↗</a>`;
        else if (order.category === "license") detail = `<div class="dp-access-grid">${order.accesses.map((a, i) => `<section class="dp-access"><strong>Lisensi ${i + 1}</strong><label>Kode lisensi<span>${esc(a.licenseKey)}</span></label>${a.url ? `<a class="btn btn-secondary btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Petunjuk aktivasi ↗</a>` : ""}</section>`).join("")}</div>`;
        else detail = `<div class="dp-access-grid">${order.accesses.map((a, i) => `<section class="dp-access"><strong>Akses ${i + 1}</strong><label>Email<span>${esc(a.email)}</span></label><label>Password<span>${esc(a.password)}</span></label><a class="btn btn-secondary btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Buka produk ↗</a>${a.expiresAt ? `<small class="dp-expiry">Berlaku sampai ${esc(new Date(a.expiresAt).toLocaleDateString("id-ID"))}</small>` : ""}</section>`).join("")}</div>`;
        return `<article class="card dp-purchase"><div class="dp-purchase-head"><div><span class="dp-status">Pembayaran berhasil · ${esc(categoryLabel[order.category] || "Produk digital")}</span><h3>${esc(order.productName)}</h3><p>${order.quantity} unit · ${new Date(order.paidAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p></div><span class="dp-purchase-total">${rupiah(order.totalAmount)}</span></div>${detail}</article>`;
      }).join("");
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  async function loadShop() {
    const root = $("dpProductGrid"); root.innerHTML = '<div class="dp-empty">Memuat katalog…</div>';
    try {
      const data = await request("/api/digital-products"); shopLoaded = true;
      if (!data.products.length) { root.innerHTML = '<div class="dp-empty"><strong>Produk sedang disiapkan.</strong><span>Silakan cek kembali nanti.</span></div>'; return; }
      root.innerHTML = data.products.map((p) => {
        const inventory = ["account", "license"].includes(p.category);
        const stockText = inventory ? `${p.stock} akses tersedia` : p.category === "ecourse" ? "Akses langsung melalui Nexmus Academy" : "File digital siap diakses";
        const unavailable = inventory && !p.stock;
        return `<article class="card dp-product">${productCover(p.coverImageUrl, p.name)}<div class="dp-product-content"><div class="dp-product-meta"><span class="dp-category-pill">${esc(categoryLabel[p.category] || "Produk digital")}</span><span class="dp-stock ${unavailable ? "soldout" : ""}">${esc(stockText)}</span></div><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><div class="dp-product-bottom"><strong>${rupiah(p.price)} <small>${inventory ? "/ unit" : "/ produk"}</small></strong><label class="dp-phone-label">Nomor WhatsApp untuk tagihan Scalev<input class="input" data-dp-phone="${esc(p.id)}" type="tel" inputmode="tel" placeholder="08xxxxxxxxxx" ${unavailable ? "disabled" : ""}></label><div class="dp-buy-row"><label class="dp-qty-label">Jumlah<input data-dp-qty="${esc(p.id)}" type="number" min="1" max="${inventory ? Math.max(1, Math.min(20, p.stock)) : 1}" value="1" ${unavailable ? "disabled" : ""}></label><button type="button" class="btn btn-primary" data-dp-buy="${esc(p.id)}" ${unavailable ? "disabled" : ""}>${unavailable ? "Stok habis" : "Beli akses"}</button></div></div></div></article>`;
      }).join("");
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  function setTab(tab) {
    tab = ["shop", "mine", "license"].includes(tab) ? tab : "shop";
    document.querySelectorAll("[data-dp-tab]").forEach((b) => {
      const active = b.dataset.dpTab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    $("dpShopPanel").classList.toggle("hidden", tab !== "shop");
    $("dpMinePanel").classList.toggle("hidden", tab !== "mine");
    $("dpLicensePanel").classList.toggle("hidden", tab !== "license");
    if (tab === "mine") void loadMine(); else if (tab === "shop" && !shopLoaded) void loadShop();
  }
  function setCoverPreview(form, value) {
    const img = form?.querySelector("[data-dp-cover-preview]");
    if (!img) return;
    const url = coverUrl(value);
    img.hidden = !url;
    if (url) img.src = url;
    else img.removeAttribute("src");
    const empty = form?.querySelector("[data-dp-cover-empty]");
    if (empty) empty.hidden = Boolean(url);
    const clearBtn = form?.querySelector("[data-dp-cover-clear]");
    if (clearBtn) clearBtn.classList.toggle("hidden", !url);
  }
  function setCreateFormOpen(open) {
    const form = $("dpCreateForm");
    const btn = $("dpToggleCreateBtn");
    const label = $("dpToggleCreateLabel");
    if (!form) return;
    form.classList.toggle("hidden", !open);
    if (btn) btn.setAttribute("aria-expanded", String(open));
    if (label) label.textContent = open ? "Tutup form tambah" : "Tambah produk";
  }
  async function uploadCover(fileInput) {
    const file = fileInput.files?.[0];
    const form = fileInput.closest("form");
    if (!file || !form) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      adminMessage("Gunakan gambar PNG, JPG, atau WebP.", true); fileInput.value = ""; return;
    }
    if (file.size > 4 * 1024 * 1024) {
      adminMessage("Ukuran cover maksimal 4 MB.", true); fileInput.value = ""; return;
    }
    const status = form.querySelector("[data-dp-cover-status]");
    if (status) status.textContent = "Mengunggah cover…";
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Gambar tidak dapat dibaca."));
        reader.readAsDataURL(file);
      });
      const result = await request("/api/admin/digital-products/upload-cover", { method: "POST", body: JSON.stringify({ dataUrl }) });
      const field = form.querySelector('[name="coverImageUrl"]');
      if (field) field.value = result.url;
      setCoverPreview(form, result.url);
      if (status) status.textContent = "Cover siap disimpan bersama produk.";
      adminMessage("Cover berhasil diunggah.");
    } catch (err) {
      if (status) status.textContent = err.message;
      adminMessage(err.message, true);
    } finally { fileInput.value = ""; }
  }
  function setCreateFields() {
    const category = $("dpCreateCategory")?.value || "account";
    document.querySelector(".dp-create-module")?.classList.toggle("hidden", category !== "ecourse");
    document.querySelector(".dp-create-ebook")?.classList.toggle("hidden", category !== "ebook");
    const priceText = $("dpCreatePriceText");
    if (priceText) priceText.textContent = ["account", "license"].includes(category) ? "Harga per akses (Rp)" : "Harga produk (Rp)";
  }
  function moduleOptions(selected = "") {
    return `<option value="">Pilih modul siap terbit</option>${academyModules.map((m) => `<option value="${esc(m.id)}" ${m.id === selected ? "selected" : ""}>${esc(m.title)}${m.accessTier === "vip" ? " · VIP" : ""}</option>`).join("")}`;
  }

  const adminState = {
    products: [],
    orders: [],
    activeTab: "catalog",
    search: "",
    category: "all",
    stateFilter: "all",
    orderSearch: "",
    orderStatus: "all",
    openDrawer: {},
    stockMode: {},
    unitFilter: {},
    initialized: false,
    bannerTimer: null,
  };

  function getUnitStatus(a) {
    if (a.status === "sold") return "sold";
    if (a.status === "reserved") return "reserved";
    if (a.status === "expired") return "expired";
    if (a.expiresAt) {
      const endOfDay = Date.parse(`${String(a.expiresAt).slice(0, 10)}T23:59:59.999`);
      if (Number.isFinite(endOfDay) && endOfDay < Date.now()) return "expired";
    }
    return "available";
  }

  const unitStatusMeta = {
    available: { label: "Siap dijual", badge: "badge-success" },
    reserved: { label: "Dicadangkan", badge: "badge-warning" },
    sold: { label: "Terjual", badge: "badge-neutral" },
    expired: { label: "Kedaluwarsa", badge: "badge-error" },
  };

  function showAdminBanner(text, error = false) {
    const el = $("dpAdminToast");
    if (!el) return;
    if (adminState.bannerTimer) clearTimeout(adminState.bannerTimer);
    if (!text) { el.classList.add("hidden"); el.textContent = ""; return; }
    el.textContent = text;
    el.classList.toggle("error", error);
    el.classList.remove("hidden");
    adminState.bannerTimer = setTimeout(() => { el.classList.add("hidden"); }, 4500);
  }

  function setAdminTab(tab) {
    adminState.activeTab = tab === "orders" ? "orders" : "catalog";
    document.querySelectorAll("[data-dp-admin-tab]").forEach((btn) => {
      const active = btn.dataset.dpAdminTab === adminState.activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $("dpAdminCatalogPanel")?.classList.toggle("hidden", adminState.activeTab !== "catalog");
    $("dpAdminOrdersPanel")?.classList.toggle("hidden", adminState.activeTab !== "orders");
  }

  function syncCatalogFilterControls() {
    const searchEl = $("dpAdminSearch");
    const catEl = $("dpAdminFilterCategory");
    const stateEl = $("dpAdminFilterState");
    const resetBtn = $("dpAdminFilterReset");
    if (searchEl && searchEl.value !== adminState.search) searchEl.value = adminState.search;
    if (catEl && catEl.value !== adminState.category) catEl.value = adminState.category;
    if (stateEl && stateEl.value !== adminState.stateFilter) stateEl.value = adminState.stateFilter;
    const hasFilter = Boolean(adminState.search.trim() || adminState.category !== "all" || adminState.stateFilter !== "all");
    if (resetBtn) resetBtn.classList.toggle("hidden", !hasFilter);
  }

  function renderAdminKpis() {
    const root = $("dpAdminKpis");
    if (!root) return;
    const products = adminState.products;
    const orders = adminState.orders;
    const lowStockCount = products.filter((p) => p.active && ["account", "license"].includes(p.category || "account") && !p.stock).length;
    const activeCount = products.filter((p) => p.active).length;
    const totalUnits = products.reduce((sum, p) => sum + (["account", "license"].includes(p.category || "account") ? Number(p.stock || 0) : 0), 0);
    const paidOrders = orders.filter((o) => o.status === "paid");
    const paidRevenue = paidOrders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);

    const kpis = [
      {
        key: "low_stock",
        priority: true,
        pressed: adminState.activeTab === "catalog" && adminState.stateFilter === "low_stock",
        label: "Stok habis",
        value: String(lowStockCount),
        sub: lowStockCount ? "Produk aktif perlu isi stok" : "Semua stok aman",
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>',
      },
      {
        key: "active",
        priority: false,
        pressed: adminState.activeTab === "catalog" && adminState.stateFilter === "active",
        label: "Produk aktif",
        value: `${activeCount} / ${products.length}`,
        sub: "Tayang di Member Area",
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
      },
      {
        key: "all",
        priority: false,
        pressed: adminState.activeTab === "catalog" && adminState.stateFilter === "all" && adminState.category === "all" && !adminState.search,
        label: "Unit siap jual",
        value: String(totalUnits),
        sub: "Total kredensial & lisensi",
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 7a4 4 0 1 0-4 4"/><path d="M15 7h6v4h-2v2h-2v2h-2"/><circle cx="7" cy="15" r="4"/></svg>',
      },
      {
        key: "orders_paid",
        priority: false,
        pressed: adminState.activeTab === "orders" && adminState.orderStatus === "paid",
        label: "Pesanan lunas",
        value: String(paidOrders.length),
        sub: paidRevenue ? rupiah(paidRevenue) : "Belum ada transaksi lunas",
        icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
      },
    ];

    root.innerHTML = kpis.map((k) => `
      <button type="button" class="admin-kpi-card ${k.priority ? "is-priority" : ""}" data-dp-kpi="${k.key}" aria-pressed="${k.pressed}">
        <div class="admin-kpi-copy">
          <span>${esc(k.label)}</span>
          <strong>${esc(k.value)}</strong>
          <small>${esc(k.sub)}</small>
        </div>
        <span class="admin-kpi-ico" aria-hidden="true">${k.icon}</span>
      </button>
    `).join("");

    const catCount = $("dpTabCatalogCount");
    const ordCount = $("dpTabOrdersCount");
    if (catCount) catCount.textContent = String(products.length);
    if (ordCount) ordCount.textContent = String(orders.length);
  }

  function parseBulkLines(rawText, category, defaults = {}) {
    const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const items = [];
    for (const line of lines) {
      const parts = line.split("|").map((s) => s.trim());
      if (category === "license") {
        if (!parts[0]) continue;
        items.push({
          licenseKey: parts[0],
          url: parts[1] || defaults.url || "",
          expiresAt: parts[2] || defaults.expiresAt || "",
        });
      } else {
        if (!parts[0] || !parts[1]) continue;
        items.push({
          email: parts[0],
          password: parts[1],
          url: parts[2] || defaults.url || "",
          expiresAt: parts[3] || defaults.expiresAt || "",
        });
      }
    }
    return items;
  }

  function accessEditor(p, a) {
    const date = a.expiresAt ? String(a.expiresAt).slice(0, 10) : "";
    const statusKey = getUnitStatus(a);
    const meta = unitStatusMeta[statusKey] || unitStatusMeta.available;
    const isLicense = p.category === "license";
    const copyPayload = isLicense
      ? `Kode Lisensi: ${a.licenseKey || ""}${a.url ? `\nPetunjuk: ${a.url}` : ""}`
      : `Email: ${a.email || ""}\nPassword: ${a.password || ""}\nLink: ${a.url || ""}${date ? `\nBerlaku sampai: ${date}` : ""}`;
    const fields = isLicense
      ? `<label>Kode lisensi<input class="input" name="licenseKey" required value="${esc(a.licenseKey)}"></label><label>Link petunjuk (opsional)<input class="input" name="url" type="url" value="${esc(a.url)}" placeholder="https://"></label>`
      : `<label>Email<input class="input" name="email" type="email" required value="${esc(a.email)}"></label><label>Password<input class="input" name="password" value="${esc(a.password)}" required></label><label>Link akses<input class="input" name="url" type="url" required value="${esc(a.url)}"></label>`;
    return `
      <form class="dp-access-edit ${isLicense ? "is-license" : ""}" data-dp-access="${esc(p.id)}" data-dp-access-id="${esc(a.id)}">
        <div class="dp-access-edit-head">
          <div class="dp-access-edit-meta">
            <span class="badge ${meta.badge}">${esc(meta.label)}</span>
            ${a.userId ? `<small>Terikat pada pembeli ${esc(a.userId)}</small>` : ""}
          </div>
          <div class="dp-access-edit-actions">
            <button type="button" class="btn btn-ghost btn-xs" data-dp-copy="${esc(copyPayload)}">Salin</button>
          </div>
        </div>
        ${fields}
        <label>Berlaku sampai (opsional)<input class="input" name="expiresAt" type="date" value="${esc(date)}"></label>
        <div class="dp-access-edit-save">
          <button class="btn btn-secondary btn-xs" type="submit">Simpan detail akses</button>
        </div>
      </form>`;
  }

  function renderStockDrawer(p) {
    const category = p.category || "account";
    if (!["account", "license"].includes(category)) {
      return `
        <div class="dp-prod-drawer">
          <div class="dp-nostock-note" style="margin:0;">${category === "ecourse" ? "Modul dipilih dari Nexmus Academy dan akses akan diberikan otomatis ke akun pembeli." : "File atau tautan ebook akan diberikan setelah pembayaran; stok tidak dibatasi per kredensial."}</div>
        </div>`;
    }
    const isLicense = category === "license";
    const mode = adminState.stockMode[p.id] || "single";
    const unitFilter = adminState.unitFilter[p.id] || "all";
    const accesses = p.accesses || [];
    const counts = { all: accesses.length, available: 0, reserved: 0, sold: 0, expired: 0 };
    accesses.forEach((a) => { counts[getUnitStatus(a)] = (counts[getUnitStatus(a)] || 0) + 1; });
    const filteredAccesses = unitFilter === "all" ? accesses : accesses.filter((a) => getUnitStatus(a) === unitFilter);

    const singleFields = isLicense
      ? `<label>Kode lisensi<input class="input" name="licenseKey" required placeholder="XXXX-XXXX-XXXX"></label><label>Link petunjuk (opsional)<input class="input" name="url" type="url" placeholder="https://"></label>`
      : `<label>Email<input class="input" name="email" type="email" required placeholder="akun@domain.com"></label><label>Password<input class="input" name="password" required placeholder="Kata sandi"></label><label>Link akses<input class="input" name="url" type="url" placeholder="https://" required></label>`;

    const addPanel = mode === "bulk"
      ? `
        <form class="dp-bulk-form" data-dp-bulk="${esc(p.id)}" data-dp-bulk-cat="${esc(category)}">
          <div class="dp-bulk-defaults">
            <label>${isLicense ? "Link petunjuk bawaan (opsional)" : "Link akses bawaan (opsional jika sudah ditulis per baris)"}<input class="input" name="defaultUrl" type="url" placeholder="https://"></label>
            <label>Berlaku sampai bawaan (opsional)<input class="input" name="defaultExpiresAt" type="date"></label>
          </div>
          <label>
            <span>Daftar unit massal (1 unit per baris)</span>
            <textarea class="input" name="lines" rows="5" placeholder="${isLicense ? "KEY-001 | https://panduan.id | 2027-01-31\nKEY-002" : "akun1@mail.com | pass123 | https://app.example.com | 2027-01-31\nakun2@mail.com | pass456 | https://app.example.com"}"></textarea>
          </label>
          <div class="dp-bulk-guide">
            Format pisahkan dengan tanda <code>|</code>: ${isLicense ? "<code>kode_lisensi | link (opsional) | YYYY-MM-DD (opsional)</code>" : "<code>email | password | link_akses | YYYY-MM-DD (opsional)</code>"}. Maksimal 500 unit sekali kirim.
          </div>
          <div class="dp-bulk-footer">
            <span class="dp-bulk-counter" data-dp-bulk-counter>0 unit siap ditambahkan</span>
            <button class="btn btn-primary btn-sm" type="submit">Tambahkan stok massal</button>
          </div>
        </form>`
      : `
        <form class="dp-stock-form ${isLicense ? "is-license" : ""}" data-dp-stock="${esc(p.id)}">
          <div><strong>Tambah unit satuan</strong><span>Satu unit unik diberikan kepada satu pembeli setelah pembayaran.</span></div>
          ${singleFields}
          <label>Berlaku sampai (opsional)<input class="input" name="expiresAt" type="date"></label>
          <button class="btn btn-primary btn-sm" type="submit">Tambah stok</button>
        </form>`;

    const filterPills = [
      { key: "all", label: `Semua (${counts.all})` },
      { key: "available", label: `Siap dijual (${counts.available})` },
      { key: "reserved", label: `Dicadangkan (${counts.reserved})` },
      { key: "sold", label: `Terjual (${counts.sold})` },
      { key: "expired", label: `Kedaluwarsa (${counts.expired})` },
    ];

    return `
      <div class="dp-prod-drawer">
        <div class="dp-drawer-head">
          <div>
            <h4>Kelola stok · ${esc(p.name)}</h4>
            <p>${p.stock} unit siap dijual dari total ${accesses.length} unit tercatat.</p>
          </div>
          <div class="dp-stock-mode-tabs" role="tablist" aria-label="Mode tambah stok">
            <button type="button" class="dp-stock-mode-btn ${mode === "single" ? "active" : ""}" data-dp-stock-mode="${esc(p.id)}" data-mode="single">Tambah Satuan</button>
            <button type="button" class="dp-stock-mode-btn ${mode === "bulk" ? "active" : ""}" data-dp-stock-mode="${esc(p.id)}" data-mode="bulk">Tambah Massal</button>
          </div>
        </div>
        ${addPanel}
        <div class="dp-units-section">
          <div class="dp-units-head">
            <strong>Daftar unit (${accesses.length})</strong>
            ${accesses.length ? `<div class="dp-unit-filters">${filterPills.map((f) => `<button type="button" class="dp-unit-pill ${unitFilter === f.key ? "active" : ""}" data-dp-unit-filter="${esc(p.id)}" data-filter="${f.key}">${esc(f.label)}</button>`).join("")}</div>` : ""}
          </div>
          <div class="dp-unit-list">
            ${filteredAccesses.length ? filteredAccesses.map((a) => accessEditor(p, a)).join("") : `<div class="dp-empty">${accesses.length ? "Tidak ada unit dengan status ini." : "Belum ada unit stok. Tambahkan lewat form satuan atau massal di atas."}</div>`}
          </div>
        </div>
      </div>`;
  }

  function renderEditDrawer(p) {
    const category = p.category || "account";
    const editCategory = `<input class="input" readonly value="${esc(categoryLabel[category])}">`;
    const detailConfig = category === "ecourse"
      ? `<label>Modul Academy<select class="input" name="academyModuleId">${moduleOptions(p.academyModuleId)}</select></label>`
      : category === "ebook" ? `<label>Link ebook<input class="input" name="deliverableUrl" type="url" required value="${esc(p.deliverableUrl)}"></label>` : "";
    const productCoverUrl = coverUrl(p.coverImageUrl);
    const coverControl = `
      <div class="dp-cover-control dp-span-all">
        <label>Cover image URL<input class="input" name="coverImageUrl" value="${esc(productCoverUrl)}" placeholder="https:// atau unggah dari perangkat"></label>
        <label class="dp-cover-upload">Unggah cover<input type="file" data-dp-cover-file accept="image/png,image/jpeg,image/webp"></label>
        <img class="dp-cover-preview" data-dp-cover-preview ${productCoverUrl ? `src="${esc(productCoverUrl)}"` : "hidden"} alt="Pratinjau cover">
        <small data-dp-cover-status>PNG, JPG, atau WebP · maksimal 4 MB</small>
      </div>`;
    return `
      <div class="dp-prod-drawer">
        <div class="dp-drawer-head">
          <div>
            <h4>Edit detail produk · ${esc(p.name)}</h4>
            <p>Perubahan nama, harga, deskripsi, atau cover akan langsung memperbarui katalog Member Area.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-dp-drawer-close="${esc(p.id)}">Tutup</button>
        </div>
        <form class="dp-edit-form" data-dp-edit="${esc(p.id)}">
          <label>Kategori${editCategory}</label>
          <label>Nama<input class="input" name="name" required value="${esc(p.name)}"></label>
          <label>Harga (Rp)<input class="input" name="price" type="number" min="1" required value="${p.price}"></label>
          <label>Harga coret (opsional)<input class="input" name="compareAtPrice" type="number" min="0" value="${p.compareAtPrice || ""}"></label>
          <label>Variant Scalev<input class="input" name="variantUniqueId" required value="${esc(p.variantUniqueId)}"></label>
          ${detailConfig}
          ${coverControl}
          <label class="dp-span-all">Deskripsi<textarea class="input" name="description" rows="2" required>${esc(p.description)}</textarea></label>
          <div class="dp-edit-footer">
            <button type="button" class="btn btn-secondary btn-sm" data-dp-drawer-close="${esc(p.id)}">Batal</button>
            <button class="btn btn-primary btn-sm" type="submit">Simpan perubahan</button>
          </div>
        </form>
      </div>`;
  }

  function renderAdminProducts() {
    const root = $("dpAdminProducts");
    if (!root) return;
    syncCatalogFilterControls();
    const q = adminState.search.trim().toLowerCase();
    const list = adminState.products.filter((p) => {
      const cat = p.category || "account";
      if (adminState.category !== "all" && cat !== adminState.category) return false;
      if (adminState.stateFilter === "active" && !p.active) return false;
      if (adminState.stateFilter === "inactive" && p.active) return false;
      if (adminState.stateFilter === "low_stock" && !(p.active && ["account", "license"].includes(cat) && !p.stock)) return false;
      if (q && !`${p.name} ${p.description} ${p.variantUniqueId}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (!adminState.products.length) {
      root.innerHTML = '<div class="dp-empty"><strong>Belum ada produk digital.</strong><span>Gunakan form Tambah produk di atas untuk membuat produk pertama Anda.</span></div>';
      return;
    }
    if (!list.length) {
      root.innerHTML = '<div class="dp-empty"><strong>Tidak ada produk yang cocok dengan filter.</strong><span>Coba ubah kata kunci pencarian atau atur ulang filter aktif.</span></div>';
      return;
    }

    root.innerHTML = list.map((p) => {
      const category = p.category || "account";
      const isInventory = ["account", "license"].includes(category);
      const productCoverUrl = coverUrl(p.coverImageUrl);
      const drawer = adminState.openDrawer[p.id] || "";
      const thumb = productCoverUrl
        ? `<img src="${esc(productCoverUrl)}" alt="Cover ${esc(p.name)}" loading="lazy">`
        : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v14H3zM7 7V5a5 5 0 0 1 10 0v2M8 12h8M8 16h5" /></svg>`;
      const stockBadge = isInventory
        ? (p.stock > 0
          ? `<span class="badge badge-success">${p.stock} unit siap dijual</span>`
          : `<span class="badge badge-warning">0 unit · Stok habis</span>`)
        : `<span class="badge badge-neutral">Deliverable digital</span>`;
      const activeBadge = p.active
        ? `<span class="badge badge-success">Aktif</span>`
        : `<span class="badge badge-neutral">Nonaktif</span>`;
      const compareHtml = Number(p.compareAtPrice) > Number(p.price)
        ? `<span class="dp-prod-compare">${rupiah(p.compareAtPrice)}</span>`
        : "";
      const drawerHtml = drawer === "stock" ? renderStockDrawer(p) : drawer === "edit" ? renderEditDrawer(p) : "";

      return `
        <article class="card dp-admin-product ${drawer ? "is-open" : ""} ${p.active ? "" : "is-inactive"}">
          <div class="dp-prod-summary">
            <div class="dp-prod-thumb">${thumb}</div>
            <div class="dp-prod-info">
              <div class="dp-prod-title-row">
                <h3>${esc(p.name)}</h3>
                ${activeBadge}
                <span class="dp-category-pill">${esc(categoryLabel[category] || "Produk digital")}</span>
                ${stockBadge}
              </div>
              <div class="dp-prod-meta-row">
                <span class="dp-prod-price">${rupiah(p.price)}${compareHtml}</span>
                <span class="dp-variant-chip" title="Scalev Variant Unique ID">${esc(p.variantUniqueId)}</span>
              </div>
              <p class="dp-prod-desc">${esc(p.description)}</p>
            </div>
            <div class="dp-prod-actions">
              ${isInventory ? `<button type="button" class="btn btn-secondary btn-sm ${drawer === "stock" ? "is-active-panel" : ""}" data-dp-drawer="${esc(p.id)}" data-panel="stock">Kelola Stok (${p.accesses?.length || 0})</button>` : ""}
              <button type="button" class="btn btn-secondary btn-sm ${drawer === "edit" ? "is-active-panel" : ""}" data-dp-drawer="${esc(p.id)}" data-panel="edit">Edit</button>
              <button type="button" class="btn btn-ghost btn-sm" data-dp-toggle="${esc(p.id)}" data-active="${p.active}">${p.active ? "Nonaktifkan" : "Aktifkan"}</button>
            </div>
          </div>
          ${drawerHtml}
        </article>`;
    }).join("");
  }

  function renderAdminOrders() {
    const root = $("dpAdminOrders");
    if (!root) return;
    const q = adminState.orderSearch.trim().toLowerCase();
    const list = adminState.orders.filter((o) => {
      if (adminState.orderStatus !== "all" && o.status !== adminState.orderStatus) return false;
      if (q && !`${o.productName} ${o.buyerEmail} ${o.id || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (!adminState.orders.length) {
      root.innerHTML = '<div class="dp-empty"><strong>Belum ada pesanan produk.</strong><span>Transaksi produk digital dari Member Area akan muncul di sini.</span></div>';
      return;
    }
    if (!list.length) {
      root.innerHTML = '<div class="dp-empty"><strong>Tidak ada pesanan yang cocok.</strong><span>Coba ubah filter status atau kata kunci pencarian.</span></div>';
      return;
    }

    const statusBadge = (s) => s === "paid"
      ? '<span class="badge badge-success">Lunas</span>'
      : s === "pending_payment"
        ? '<span class="badge badge-warning">Menunggu pembayaran</span>'
        : '<span class="badge badge-neutral">Stok dilepas</span>';

    root.innerHTML = `
      <div class="dp-orders-table-wrap">
        <table class="dp-orders-table" aria-label="Daftar pesanan produk digital">
          <thead>
            <tr>
              <th>Produk</th>
              <th>Pembeli</th>
              <th>Qty</th>
              <th class="text-right">Total</th>
              <th>Tanggal</th>
              <th>Status</th>
              <th class="text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody>
            ${list.slice(0, 60).map((o) => `
              <tr>
                <td>
                  <div class="dp-order-cell-main">
                    <strong>${esc(o.productName)}</strong>
                    <small>${esc(categoryLabel[o.category] || "Produk digital")}</small>
                  </div>
                </td>
                <td>${esc(o.buyerEmail)}</td>
                <td class="dp-num">${o.quantity} unit</td>
                <td class="text-right dp-num"><strong>${rupiah(o.totalAmount)}</strong></td>
                <td class="dp-num">${new Date(o.createdAt).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                <td>${statusBadge(o.status)}</td>
                <td class="text-right">
                  ${o.status === "pending_payment" ? `<button type="button" class="btn btn-secondary btn-xs" data-dp-release="${esc(o.id)}">Lepas stok</button>` : '<span style="color:var(--text-secondary);font-size:12px;">—</span>'}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function adminMessage(text, error = false) { const root = $("dpAdminMessage"); if (root) { root.textContent = text; root.classList.toggle("error", error); } }

  async function loadAdmin() {
    const root = $("dpAdminProducts");
    if (root && !adminState.products.length) root.innerHTML = '<div class="dp-empty">Memuat produk dan stok…</div>';
    try {
      const data = await request("/api/admin/digital-products");
      academyModules = data.academyModules || [];
      adminState.products = data.products || [];
      adminState.orders = data.orders || [];
      const createModule = $("dpCreateModule");
      if (createModule) createModule.innerHTML = moduleOptions();
      setCreateFields();
      if (!adminState.initialized) {
        adminState.initialized = true;
        setCreateFormOpen(adminState.products.length === 0);
      }
      renderAdminKpis();
      renderAdminProducts();
      renderAdminOrders();
    } catch (err) {
      if (root) root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`;
    }
  }

  document.addEventListener("change", (event) => {
    if (event.target.id === "dpCreateCategory") setCreateFields();
    if (event.target.matches("[data-dp-cover-file]")) void uploadCover(event.target);
    if (event.target.id === "dpAdminFilterCategory") { adminState.category = event.target.value; renderAdminKpis(); renderAdminProducts(); }
    if (event.target.id === "dpAdminFilterState") { adminState.stateFilter = event.target.value; renderAdminKpis(); renderAdminProducts(); }
    if (event.target.id === "dpAdminOrderStatus") { adminState.orderStatus = event.target.value; renderAdminKpis(); renderAdminOrders(); }
  });
  document.addEventListener("input", (event) => {
    if (event.target.name === "coverImageUrl") setCoverPreview(event.target.form, event.target.value);
    if (event.target.id === "dpAdminSearch") { adminState.search = event.target.value; renderAdminKpis(); renderAdminProducts(); }
    if (event.target.id === "dpAdminOrderSearch") { adminState.orderSearch = event.target.value; renderAdminOrders(); }
    const bulkForm = event.target.closest("[data-dp-bulk]");
    if (bulkForm) {
      const counter = bulkForm.querySelector("[data-dp-bulk-counter]");
      if (counter) {
        const fd = new FormData(bulkForm);
        const parsed = parseBulkLines(fd.get("lines"), bulkForm.dataset.dpBulkCat, { url: fd.get("defaultUrl"), expiresAt: fd.get("defaultExpiresAt") });
        counter.textContent = `${parsed.length} unit siap ditambahkan`;
      }
    }
  });
  document.addEventListener("click", async (event) => {
    const refreshBtn = event.target.closest("#dpRefreshAdminBtn");
    if (refreshBtn) { void loadAdmin(); return; }
    const toggleCreate = event.target.closest("#dpToggleCreateBtn");
    if (toggleCreate) {
      const form = $("dpCreateForm");
      setCreateFormOpen(form ? form.classList.contains("hidden") : true);
      return;
    }
    const closeCreate = event.target.closest("#dpCloseCreateBtn");
    if (closeCreate) { setCreateFormOpen(false); return; }
    const clearCover = event.target.closest("[data-dp-cover-clear]");
    if (clearCover) {
      const form = clearCover.closest("form");
      const field = form?.querySelector('[name="coverImageUrl"]');
      if (field) field.value = "";
      setCoverPreview(form, "");
      const status = form?.querySelector("[data-dp-cover-status]");
      if (status) status.textContent = "PNG, JPG, atau WebP · maksimal 4 MB";
      return;
    }
    const adminTab = event.target.closest("[data-dp-admin-tab]");
    if (adminTab) { setAdminTab(adminTab.dataset.dpAdminTab); renderAdminKpis(); return; }
    const kpiBtn = event.target.closest("[data-dp-kpi]");
    if (kpiBtn) {
      const key = kpiBtn.dataset.dpKpi;
      if (key === "orders_paid") {
        adminState.orderStatus = "paid";
        const sel = $("dpAdminOrderStatus"); if (sel) sel.value = "paid";
        setAdminTab("orders");
        renderAdminOrders();
      } else {
        setAdminTab("catalog");
        adminState.stateFilter = key === "all" ? "all" : key;
        if (key === "all") { adminState.category = "all"; adminState.search = ""; }
        renderAdminProducts();
      }
      renderAdminKpis();
      return;
    }
    const resetFilter = event.target.closest("#dpAdminFilterReset");
    if (resetFilter) {
      adminState.search = "";
      adminState.category = "all";
      adminState.stateFilter = "all";
      renderAdminKpis();
      renderAdminProducts();
      return;
    }
    const drawerBtn = event.target.closest("[data-dp-drawer]");
    if (drawerBtn) {
      const pid = drawerBtn.dataset.dpDrawer;
      const panel = drawerBtn.dataset.panel;
      adminState.openDrawer[pid] = adminState.openDrawer[pid] === panel ? "" : panel;
      renderAdminProducts();
      return;
    }
    const drawerClose = event.target.closest("[data-dp-drawer-close]");
    if (drawerClose) {
      adminState.openDrawer[drawerClose.dataset.dpDrawerClose] = "";
      renderAdminProducts();
      return;
    }
    const modeBtn = event.target.closest("[data-dp-stock-mode]");
    if (modeBtn) {
      adminState.stockMode[modeBtn.dataset.dpStockMode] = modeBtn.dataset.mode;
      renderAdminProducts();
      return;
    }
    const unitFilterBtn = event.target.closest("[data-dp-unit-filter]");
    if (unitFilterBtn) {
      adminState.unitFilter[unitFilterBtn.dataset.dpUnitFilter] = unitFilterBtn.dataset.filter;
      renderAdminProducts();
      return;
    }
    const copyBtn = event.target.closest("[data-dp-copy]");
    if (copyBtn) {
      const text = copyBtn.dataset.dpCopy || "";
      try {
        await navigator.clipboard.writeText(text);
        const orig = copyBtn.textContent;
        copyBtn.textContent = "Tersalin ✓";
        setTimeout(() => { copyBtn.textContent = orig; }, 1600);
      } catch {
        showAdminBanner("Gagal menyalin ke clipboard.", true);
      }
      return;
    }
    const tab = event.target.closest("[data-dp-tab]"); if (tab) return setTab(tab.dataset.dpTab);
    const course = event.target.closest("[data-dp-open-course]");
    if (course) {
      document.querySelector('[data-nav="bonuses"]')?.click();
      history.replaceState(null, "", `#bonuses/${encodeURIComponent(course.dataset.dpOpenCourse)}`);
      window.dispatchEvent(new PopStateEvent("popstate")); return;
    }
    const buy = event.target.closest("[data-dp-buy]");
    if (buy) {
      if (busy) return;
      const id = buy.dataset.dpBuy; const qty = Number(document.querySelector(`[data-dp-qty="${CSS.escape(id)}"]`)?.value || 1);
      const phone = document.querySelector(`[data-dp-phone="${CSS.escape(id)}"]`)?.value || "";
      busy = true; buy.disabled = true; buy.textContent = "Menyiapkan pembayaran…";
      try { const data = await request("/api/digital-products/checkout", { method: "POST", body: JSON.stringify({ productId: id, quantity: qty, phone }) }); window.location.href = data.paymentUrl; }
      catch (err) { alert(err.message); busy = false; buy.disabled = false; buy.textContent = "Beli akses"; void loadShop(); }
      return;
    }
    const toggle = event.target.closest("[data-dp-toggle]");
    if (toggle) {
      try {
        const nextActive = toggle.dataset.active !== "true";
        await request(`/api/admin/digital-products/${toggle.dataset.dpToggle}`, { method: "PATCH", body: JSON.stringify({ active: nextActive }) });
        showAdminBanner(nextActive ? "Produk diaktifkan kembali." : "Produk dinonaktifkan dari katalog.");
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
      return;
    }
    const release = event.target.closest("[data-dp-release]");
    if (release && confirm("Lepaskan akses yang dicadangkan? Pastikan tagihan Scalev sudah tidak dapat dibayar.")) {
      try {
        await request(`/api/admin/digital-products/orders/${release.dataset.dpRelease}/release`, { method: "POST", body: "{}" });
        showAdminBanner("Stok cadangan berhasil dilepaskan.");
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
    }
  });
  document.addEventListener("reset", (event) => {
    const create = event.target.closest("#dpCreateForm");
    if (!create) return;
    requestAnimationFrame(() => {
      setCoverPreview(create, "");
      const coverStatus = create.querySelector("[data-dp-cover-status]");
      if (coverStatus) coverStatus.textContent = "PNG, JPG, atau WebP · maksimal 4 MB";
      setCreateFields();
      adminMessage("");
    });
  });
  document.addEventListener("submit", async (event) => {
    const create = event.target.closest("#dpCreateForm");
    if (create) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(create).entries()); body.price = Number(body.price);
      try {
        const result = await request("/api/admin/digital-products", { method: "POST", body: JSON.stringify(body) });
        create.reset(); setCoverPreview(create, "");
        const coverStatus = create.querySelector("[data-dp-cover-status]");
        if (coverStatus) coverStatus.textContent = "PNG, JPG, atau WebP · maksimal 4 MB";
        setCreateFields();
        adminMessage(`Produk “${result.product.name}” berhasil ditambahkan.`);
        showAdminBanner(`Produk “${result.product.name}” berhasil ditambahkan.`);
        await loadAdmin();
      } catch (err) { adminMessage(err.message, true); }
      return;
    }
    const edit = event.target.closest("[data-dp-edit]");
    if (edit) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(edit).entries()); body.price = Number(body.price);
      try {
        await request(`/api/admin/digital-products/${edit.dataset.dpEdit}`, { method: "PATCH", body: JSON.stringify(body) });
        adminState.openDrawer[edit.dataset.dpEdit] = "";
        showAdminBanner("Perubahan produk berhasil disimpan.");
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
      return;
    }
    const stock = event.target.closest("[data-dp-stock]");
    if (stock) {
      event.preventDefault(); const access = Object.fromEntries(new FormData(stock).entries());
      try {
        await request(`/api/admin/digital-products/${stock.dataset.dpStock}/accesses`, { method: "POST", body: JSON.stringify({ accesses: [access] }) });
        stock.reset();
        showAdminBanner("1 unit stok berhasil ditambahkan.");
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
      return;
    }
    const bulk = event.target.closest("[data-dp-bulk]");
    if (bulk) {
      event.preventDefault();
      const fd = new FormData(bulk);
      const accesses = parseBulkLines(fd.get("lines"), bulk.dataset.dpBulkCat, { url: fd.get("defaultUrl"), expiresAt: fd.get("defaultExpiresAt") });
      if (!accesses.length) { showAdminBanner("Tidak ada baris valid yang dapat ditambahkan. Periksa format pemisah |.", true); return; }
      try {
        const res = await request(`/api/admin/digital-products/${bulk.dataset.dpBulk}/accesses`, { method: "POST", body: JSON.stringify({ accesses }) });
        bulk.reset();
        showAdminBanner(`${res.added ?? accesses.length} unit stok berhasil ditambahkan sekaligus.`);
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
      return;
    }
    const access = event.target.closest("[data-dp-access]");
    if (access) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(access).entries());
      try {
        await request(`/api/admin/digital-products/${access.dataset.dpAccess}/accesses/${access.dataset.dpAccessId}`, { method: "PATCH", body: JSON.stringify(body) });
        showAdminBanner("Detail unit akses berhasil diperbarui.");
        await loadAdmin();
      } catch (err) { showAdminBanner(err.message, true); }
    }
  });

  window.__arvaSelectDigitalProductTab = setTab;
  window.__arvaDigitalProductsOnShow = () => { shopLoaded = false; setTab(document.querySelector("[data-dp-tab].active")?.dataset.dpTab || "shop"); };
  window.__arvaAdminProductsOnShow = () => { void loadAdmin(); };
  if (window.location.hash === "#digital-products") window.__arvaDigitalProductsOnShow();
  if (window.location.hash === "#admin-products") window.__arvaAdminProductsOnShow();
})();
