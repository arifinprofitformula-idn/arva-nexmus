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
  function accessEditor(p, a) {
    const date = a.expiresAt ? String(a.expiresAt).slice(0, 10) : "";
    const state = a.status === "sold" ? "Sudah terjual" : a.status === "reserved" ? "Dicadangkan untuk pembayaran" : a.status === "expired" || (a.expiresAt && Date.parse(a.expiresAt) <= Date.now()) ? "Kedaluwarsa" : "Siap dijual";
    const fields = p.category === "license"
      ? `<label>Kode lisensi<input class="input" name="licenseKey" required value="${esc(a.licenseKey)}"></label><label>Link petunjuk (opsional)<input class="input" name="url" type="url" value="${esc(a.url)}" placeholder="https://"></label>`
      : `<label>Email<input class="input" name="email" type="email" required value="${esc(a.email)}"></label><label>Password<input class="input" name="password" value="${esc(a.password)}" required></label><label>Link akses<input class="input" name="url" type="url" required value="${esc(a.url)}"></label>`;
    return `<form class="dp-access-edit" data-dp-access="${esc(p.id)}" data-dp-access-id="${esc(a.id)}"><div class="dp-access-edit-head"><strong>${esc(state)}</strong>${a.userId ? `<small>Terikat pada pembeli ${esc(a.userId)}</small>` : ""}</div>${fields}<label>Berlaku sampai (opsional)<input class="input" name="expiresAt" type="date" value="${esc(date)}"></label><button class="btn btn-secondary btn-sm" type="submit">Simpan detail akses</button></form>`;
  }
  function stockEditor(p) {
    if (!["account", "license"].includes(p.category)) return `<div class="dp-nostock-note">${p.category === "ecourse" ? "Modul dipilih dari Nexmus Academy dan akses akan diberikan otomatis ke akun pembeli." : p.category === "ebook" ? "File atau tautan ebook akan diberikan setelah pembayaran; stok tidak dibatasi per kredensial." : ""}</div>`;
    const fields = p.category === "license"
      ? `<label>Kode lisensi<input class="input" name="licenseKey" required></label><label>Link petunjuk (opsional)<input class="input" name="url" type="url" placeholder="https://"></label>`
      : `<label>Email<input class="input" name="email" type="email" required></label><label>Password<input class="input" name="password" required></label><label>Link akses<input class="input" name="url" type="url" placeholder="https://" required></label>`;
    return `<form class="dp-stock-form" data-dp-stock="${esc(p.id)}"><div><strong>Tambah unit stok</strong><span>Satu unit unik diberikan kepada satu pembeli setelah pembayaran.</span></div>${fields}<label>Berlaku sampai (opsional)<input class="input" name="expiresAt" type="date"></label><button class="btn btn-primary btn-sm" type="submit">Tambah stok</button></form>`;
  }
  function adminMessage(text, error = false) { const root = $("dpAdminMessage"); if (root) { root.textContent = text; root.classList.toggle("error", error); } }

  async function loadAdmin() {
    const root = $("dpAdminProducts"); root.innerHTML = '<div class="dp-empty">Memuat produk dan stok…</div>';
    try {
      const data = await request("/api/admin/digital-products"); academyModules = data.academyModules || [];
      const createModule = $("dpCreateModule"); if (createModule) createModule.innerHTML = moduleOptions(); setCreateFields();
      if (!data.products.length) root.innerHTML = '<div class="dp-empty"><strong>Belum ada produk.</strong><span>Tambahkan produk dan pilih cara deliverable diberikan.</span></div>';
      else root.innerHTML = data.products.map((p) => {
        const category = p.category || "account";
        const editCategory = `<input class="input" readonly value="${esc(categoryLabel[category])}">`;
        const detailConfig = category === "ecourse"
          ? `<label>Modul Academy<select class="input" name="academyModuleId">${moduleOptions(p.academyModuleId)}</select></label>`
          : category === "ebook" ? `<label>Link ebook<input class="input" name="deliverableUrl" type="url" required value="${esc(p.deliverableUrl)}"></label>` : "";
        const productCoverUrl = coverUrl(p.coverImageUrl);
        const coverControl = `<div class="dp-cover-control dp-span-all"><label>Cover image URL<input class="input" name="coverImageUrl" value="${esc(productCoverUrl)}" placeholder="https:// atau unggah dari perangkat"></label><label class="dp-cover-upload">Unggah cover<input type="file" data-dp-cover-file accept="image/png,image/jpeg,image/webp"></label><img class="dp-cover-preview" data-dp-cover-preview ${productCoverUrl ? `src="${esc(productCoverUrl)}"` : "hidden"} alt="Pratinjau cover"><small data-dp-cover-status>PNG, JPG, atau WebP · maksimal 4 MB</small></div>`;
        const accessList = ["account", "license"].includes(category) && p.accesses.length
          ? `<details class="dp-access-list"><summary>Kelola detail setiap unit (${p.accesses.length})</summary><div>${p.accesses.map((a) => accessEditor(p, a)).join("")}</div></details>`
          : "";
        return `<article class="card dp-admin-product"><div class="dp-admin-product-top"><div><h3>${esc(p.name)}</h3><span class="dp-category-pill">${esc(categoryLabel[category])}</span><span class="dp-stock">${["account", "license"].includes(category) ? `${p.stock} unit siap dijual` : "Deliverable digital"}</span></div><button type="button" class="btn btn-secondary btn-sm" data-dp-toggle="${esc(p.id)}" data-active="${p.active}">${p.active ? "Nonaktifkan" : "Aktifkan"}</button></div><form class="dp-edit-form" data-dp-edit="${esc(p.id)}"><label>Kategori${editCategory}</label><label>Nama<input class="input" name="name" required value="${esc(p.name)}"></label><label>Harga (Rp)<input class="input" name="price" type="number" min="1" required value="${p.price}"></label><label>Harga coret (opsional)<input class="input" name="compareAtPrice" type="number" min="0" value="${p.compareAtPrice || ""}"></label><label>Variant Scalev<input class="input" name="variantUniqueId" required value="${esc(p.variantUniqueId)}"></label>${detailConfig}${coverControl}<label class="dp-span-all">Deskripsi<textarea class="input" name="description" rows="2" required>${esc(p.description)}</textarea></label><button class="btn btn-secondary btn-sm" type="submit">Simpan perubahan produk</button></form>${stockEditor(p)}${accessList}</article>`;
      }).join("");
      const orders = $("dpAdminOrders");
      orders.innerHTML = data.orders.length ? data.orders.slice(0, 40).map((o) => `<div class="dp-order-row"><div><strong>${esc(o.productName)} · ${esc(categoryLabel[o.category] || "Produk digital")}</strong><span>${esc(o.buyerEmail)} · ${o.quantity} unit · ${rupiah(o.totalAmount)}</span><small>${new Date(o.createdAt).toLocaleString("id-ID")}</small></div><span class="dp-order-status ${o.status === "paid" ? "paid" : ""}">${o.status === "paid" ? "Lunas" : o.status === "pending_payment" ? "Menunggu pembayaran" : "Stok dilepas"}</span>${o.status === "pending_payment" ? `<button type="button" class="btn btn-secondary btn-sm" data-dp-release="${esc(o.id)}">Lepas stok</button>` : ""}</div>`).join("") : '<div class="dp-empty">Belum ada pesanan produk.</div>';
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  document.addEventListener("change", (event) => {
    if (event.target.id === "dpCreateCategory") setCreateFields();
    if (event.target.matches("[data-dp-cover-file]")) void uploadCover(event.target);
  });
  document.addEventListener("input", (event) => {
    if (event.target.name === "coverImageUrl") setCoverPreview(event.target.form, event.target.value);
  });
  document.addEventListener("click", async (event) => {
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
    if (toggle) { try { await request(`/api/admin/digital-products/${toggle.dataset.dpToggle}`, { method: "PATCH", body: JSON.stringify({ active: toggle.dataset.active !== "true" }) }); await loadAdmin(); } catch (err) { alert(err.message); } return; }
    const release = event.target.closest("[data-dp-release]");
    if (release && confirm("Lepaskan akses yang dicadangkan? Pastikan tagihan Scalev sudah tidak dapat dibayar.")) { try { await request(`/api/admin/digital-products/orders/${release.dataset.dpRelease}/release`, { method: "POST", body: "{}" }); await loadAdmin(); } catch (err) { alert(err.message); } }
  });
  document.addEventListener("submit", async (event) => {
    const create = event.target.closest("#dpCreateForm");
    if (create) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(create).entries()); body.price = Number(body.price);
      try { const result = await request("/api/admin/digital-products", { method: "POST", body: JSON.stringify(body) }); create.reset(); setCoverPreview(create, ""); const coverStatus = create.querySelector("[data-dp-cover-status]"); if (coverStatus) coverStatus.textContent = "PNG, JPG, atau WebP · maksimal 4 MB"; setCreateFields(); adminMessage(`Produk “${result.product.name}” berhasil ditambahkan.`); await loadAdmin(); }
      catch (err) { adminMessage(err.message, true); }
      return;
    }
    const edit = event.target.closest("[data-dp-edit]");
    if (edit) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(edit).entries()); body.price = Number(body.price);
      try { await request(`/api/admin/digital-products/${edit.dataset.dpEdit}`, { method: "PATCH", body: JSON.stringify(body) }); await loadAdmin(); } catch (err) { alert(err.message); }
      return;
    }
    const stock = event.target.closest("[data-dp-stock]");
    if (stock) {
      event.preventDefault(); const access = Object.fromEntries(new FormData(stock).entries());
      try { await request(`/api/admin/digital-products/${stock.dataset.dpStock}/accesses`, { method: "POST", body: JSON.stringify({ accesses: [access] }) }); stock.reset(); await loadAdmin(); } catch (err) { alert(err.message); }
      return;
    }
    const access = event.target.closest("[data-dp-access]");
    if (access) {
      event.preventDefault(); const body = Object.fromEntries(new FormData(access).entries());
      try { await request(`/api/admin/digital-products/${access.dataset.dpAccess}/accesses/${access.dataset.dpAccessId}`, { method: "PATCH", body: JSON.stringify(body) }); await loadAdmin(); } catch (err) { alert(err.message); }
    }
  });

  window.__arvaSelectDigitalProductTab = setTab;
  window.__arvaDigitalProductsOnShow = () => { shopLoaded = false; setTab(document.querySelector("[data-dp-tab].active")?.dataset.dpTab || "shop"); };
  window.__arvaAdminProductsOnShow = () => { void loadAdmin(); };
  if (window.location.hash === "#digital-products") window.__arvaDigitalProductsOnShow();
  if (window.location.hash === "#admin-products") window.__arvaAdminProductsOnShow();
})();
