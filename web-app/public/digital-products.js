(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const rupiah = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n) || 0);
  let shopLoaded = false;
  let adminLoaded = false;
  let busy = false;

  async function request(url, options = {}) {
    const res = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.message || `Permintaan gagal (${res.status})`);
    return data;
  }

  async function loadMine() {
    const root = $("dpPurchasedList");
    root.innerHTML = '<div class="dp-empty">Memuat akses Anda…</div>';
    try {
      const data = await request("/api/digital-products/mine");
      if (!data.orders.length) { root.innerHTML = '<div class="dp-empty"><strong>Belum ada akses produk.</strong><span>Pembelian digital yang sudah dibayar akan muncul di sini.</span></div>'; return; }
      root.innerHTML = data.orders.map((order) => `<article class="card dp-purchase"><div class="dp-purchase-head"><div><span class="dp-status">Pembayaran berhasil</span><h3>${esc(order.productName)}</h3><p>${order.quantity} akses · ${new Date(order.paidAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p></div><span class="dp-purchase-total">${rupiah(order.totalAmount)}</span></div><div class="dp-access-grid">${order.accesses.map((a, i) => `<section class="dp-access"><strong>Akses ${i + 1}</strong><label>Email<span>${esc(a.email)}</span></label><label>Password<span>${esc(a.password)}</span></label><a class="btn btn-secondary btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Buka produk ↗</a></section>`).join("")}</div></article>`).join("");
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  async function loadShop() {
    const root = $("dpProductGrid");
    root.innerHTML = '<div class="dp-empty">Memuat katalog…</div>';
    try {
      const data = await request("/api/digital-products");
      shopLoaded = true;
      if (!data.products.length) { root.innerHTML = '<div class="dp-empty"><strong>Produk sedang disiapkan.</strong><span>Silakan cek kembali nanti.</span></div>'; return; }
      root.innerHTML = data.products.map((p) => `<article class="card dp-product"><div class="dp-product-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v14H3zM7 7V5a5 5 0 0 1 10 0v2M8 12h8M8 16h5" /></svg></div><span class="dp-stock ${p.stock ? "" : "soldout"}">${p.stock ? `${p.stock} akses tersedia` : "Stok habis"}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><div class="dp-product-bottom"><strong>${rupiah(p.price)} <small>/ akses</small></strong><label class="dp-phone-label">Nomor WhatsApp untuk tagihan Scalev<input class="input" data-dp-phone="${esc(p.id)}" type="tel" inputmode="tel" placeholder="08xxxxxxxxxx" ${p.stock ? "" : "disabled"}></label><div class="dp-buy-row"><label class="dp-qty-label">Jumlah<input data-dp-qty="${esc(p.id)}" type="number" min="1" max="${Math.max(1, Math.min(20, p.stock))}" value="1" ${p.stock ? "" : "disabled"}></label><button type="button" class="btn btn-primary" data-dp-buy="${esc(p.id)}" ${p.stock ? "" : "disabled"}>${p.stock ? "Beli akses" : "Stok habis"}</button></div></div></article>`).join("");
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  function setTab(tab) {
    document.querySelectorAll("[data-dp-tab]").forEach((b) => b.classList.toggle("active", b.dataset.dpTab === tab));
    $("dpShopPanel").classList.toggle("hidden", tab !== "shop");
    $("dpMinePanel").classList.toggle("hidden", tab !== "mine");
    if (tab === "mine") void loadMine();
    else if (!shopLoaded) void loadShop();
  }

  function adminMessage(text, error = false) {
    const root = $("dpAdminMessage"); if (!root) return;
    root.textContent = text; root.classList.toggle("error", error);
  }

  async function loadAdmin() {
    const root = $("dpAdminProducts");
    root.innerHTML = '<div class="dp-empty">Memuat produk dan stok…</div>';
    try {
      const data = await request("/api/admin/digital-products");
      adminLoaded = true;
      if (!data.products.length) root.innerHTML = '<div class="dp-empty"><strong>Belum ada produk.</strong><span>Tambahkan produk lalu isi stok akses satu per satu.</span></div>';
      else root.innerHTML = data.products.map((p) => `<article class="card dp-admin-product"><div class="dp-admin-product-top"><div><h3>${esc(p.name)}</h3><span class="dp-stock">${p.stock} akses siap dijual</span></div><button type="button" class="btn btn-secondary btn-sm" data-dp-toggle="${esc(p.id)}" data-active="${p.active}">${p.active ? "Nonaktifkan" : "Aktifkan"}</button></div><form class="dp-edit-form" data-dp-edit="${esc(p.id)}"><label>Nama<input class="input" name="name" required value="${esc(p.name)}"></label><label>Harga (Rp)<input class="input" name="price" type="number" min="1" required value="${p.price}"></label><label>Variant Scalev<input class="input" name="variantUniqueId" required value="${esc(p.variantUniqueId)}"></label><label class="dp-span-all">Deskripsi<textarea class="input" name="description" rows="2" required>${esc(p.description)}</textarea></label><button class="btn btn-secondary btn-sm" type="submit">Simpan perubahan produk</button></form><form class="dp-stock-form" data-dp-stock="${esc(p.id)}"><div><strong>Tambah satu akses ke stok</strong><span>Unit ini akan dibagikan ke satu pembeli setelah lunas.</span></div><label>Email<input class="input" name="email" type="email" required></label><label>Password<input class="input" name="password" required></label><label>Link akses<input class="input" name="url" type="url" placeholder="https://" required></label><button class="btn btn-primary btn-sm" type="submit">Tambah stok</button></form></article>`).join("");
      const orders = $("dpAdminOrders");
      orders.innerHTML = data.orders.length ? data.orders.slice(0, 40).map((o) => `<div class="dp-order-row"><div><strong>${esc(o.productName)}</strong><span>${esc(o.buyerEmail)} · ${o.quantity} akses · ${rupiah(o.totalAmount)}</span><small>${new Date(o.createdAt).toLocaleString("id-ID")}</small></div><span class="dp-order-status ${o.status === "paid" ? "paid" : ""}">${o.status === "paid" ? "Lunas" : o.status === "pending_payment" ? "Menunggu pembayaran" : "Stok dilepas"}</span>${o.status === "pending_payment" ? `<button type="button" class="btn btn-secondary btn-sm" data-dp-release="${esc(o.id)}">Lepas stok</button>` : ""}</div>`).join("") : '<div class="dp-empty">Belum ada pesanan produk.</div>';
    } catch (err) { root.innerHTML = `<div class="dp-empty dp-error">${esc(err.message)}</div>`; }
  }

  document.addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-dp-tab]");
    if (tab) return setTab(tab.dataset.dpTab);
    const buy = event.target.closest("[data-dp-buy]");
    if (buy) {
      if (busy) return;
      const qty = Number(document.querySelector(`[data-dp-qty="${CSS.escape(buy.dataset.dpBuy)}"]`)?.value || 1);
      const phone = document.querySelector(`[data-dp-phone="${CSS.escape(buy.dataset.dpBuy)}"]`)?.value || "";
      busy = true; buy.disabled = true; buy.textContent = "Menyiapkan pembayaran…";
      try {
        const data = await request("/api/digital-products/checkout", { method: "POST", body: JSON.stringify({ productId: buy.dataset.dpBuy, quantity: qty, phone }) });
        window.location.href = data.paymentUrl;
      } catch (err) { alert(err.message); buy.disabled = false; buy.textContent = "Beli akses"; busy = false; void loadShop(); }
      return;
    }
    const toggle = event.target.closest("[data-dp-toggle]");
    if (toggle) { try { await request(`/api/admin/digital-products/${toggle.dataset.dpToggle}`, { method: "PATCH", body: JSON.stringify({ active: toggle.dataset.active !== "true" }) }); await loadAdmin(); } catch (err) { alert(err.message); } return; }
    const release = event.target.closest("[data-dp-release]");
    if (release) { if (confirm("Lepaskan akses yang dicadangkan untuk pesanan ini? Pastikan tagihan Scalev sudah tidak dapat dibayar.")) { try { await request(`/api/admin/digital-products/orders/${release.dataset.dpRelease}/release`, { method: "POST", body: "{}" }); await loadAdmin(); } catch (err) { alert(err.message); } } }
  });

  document.addEventListener("submit", async (event) => {
    const create = event.target.closest("#dpCreateForm");
    if (create) {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(create).entries()); body.price = Number(body.price);
      try { const result = await request("/api/admin/digital-products", { method: "POST", body: JSON.stringify(body) }); create.reset(); adminMessage(`Produk “${result.product.name}” berhasil ditambahkan.`); await loadAdmin(); } catch (err) { adminMessage(err.message, true); }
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
    }
  });

  window.__arvaDigitalProductsOnShow = () => { shopLoaded = false; setTab(document.querySelector("[data-dp-tab].active")?.dataset.dpTab || "shop"); };
  window.__arvaAdminProductsOnShow = () => { adminLoaded = false; void loadAdmin(); };
  if (window.location.hash === "#digital-products") window.__arvaDigitalProductsOnShow();
  if (window.location.hash === "#admin-products") window.__arvaAdminProductsOnShow();
})();
