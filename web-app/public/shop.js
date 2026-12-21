(() => {
  const root = document.getElementById("shopRoot");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const rupiah = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n) || 0);
  const LABELS = { account: "Akses Akun", ecourse: "E-course", ebook: "Ebook", license: "Lisensi" };
  const BENEFITS = {
    account: "Detail login tampil di Member Area",
    ecourse: "Materi dibuka di Nexmus Academy",
    ebook: "Tautan ebook tersedia di Member Area",
    license: "Kode lisensi tampil di Member Area",
  };

  document.documentElement.setAttribute("data-theme", localStorage.getItem("tm_theme") === "dark" ? "dark" : "light");

  async function request(url, options = {}) {
    const res = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...options });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw Object.assign(new Error(data.message || `Permintaan gagal (${res.status})`), { code: data.code });
    return data;
  }

  const isInventory = (p) => ["account", "license"].includes(p.category);
  const soldOut = (p) => isInventory(p) && !p.stock;
  const discount = (p) => (p.compareAtPrice ? Math.round((1 - p.price / p.compareAtPrice) * 100) : 0);
  const price = (p) => `<div class="shop-price"><strong>${rupiah(p.price)}</strong>${p.compareAtPrice ? `<s>${rupiah(p.compareAtPrice)}</s>` : ""}</div>`;
  const cover = (p) => `<div class="shop-cover">${p.coverImageUrl ? `<img src="${esc(p.coverImageUrl)}" alt="Cover ${esc(p.name)}" loading="lazy">` : "<span>ARVA NEXMUS</span>"}</div>`;
  const badges = (p) => `<div class="shop-badges"><span class="shop-badge">${esc(LABELS[p.category] || "Produk digital")}</span>${discount(p) ? `<span class="shop-badge sale">-${discount(p)}%</span>` : ""}${soldOut(p) ? '<span class="shop-badge out">Stok habis</span>' : ""}</div>`;

  function renderList(products) {
    const active = new URLSearchParams(location.search).get("type") || "";
    const types = Object.keys(LABELS).filter((key) => products.some((p) => p.category === key));
    const shown = active ? products.filter((p) => p.category === active) : products;
    const tab = (key, label) => `<a class="shop-tab${key === active ? " active" : ""}" href="/products${key ? `?type=${key}` : ""}">${esc(label)}</a>`;
    root.innerHTML = `
      <section class="shop-hero">
        <span class="shop-eyebrow">Produk digital</span>
        <h1>Produk Arva Nexmus</h1>
        <p>Akses akun, e-course, ebook, dan lisensi tambahan.</p>
        <ul class="shop-trust"><li>Pembayaran lewat Scalev</li><li>Akses setelah pembayaran terkonfirmasi</li><li>Tersimpan di Member Area</li></ul>
      </section>
      <nav class="shop-tabs" aria-label="Kategori produk">${tab("", "Semua")}${types.map((t) => tab(t, LABELS[t])).join("")}</nav>
      <p class="shop-count">${shown.length} produk tersedia</p>
      ${shown.length ? `<div class="shop-grid">${shown.map((p) => `
        <article class="shop-card">
          <a href="/products/${esc(p.slug)}" tabindex="-1" aria-hidden="true">${cover(p)}</a>
          <div class="shop-card-body">
            ${badges(p)}
            <h3><a href="/products/${esc(p.slug)}">${esc(p.name)}</a></h3>
            <p class="shop-excerpt">${esc(p.description)}</p>
            ${price(p)}
            <a class="btn btn-primary btn-block" href="/products/${esc(p.slug)}">Beli Sekarang</a>
          </div>
        </article>`).join("")}</div>` : '<p class="shop-empty">Produk sedang disiapkan. Silakan cek kembali nanti.</p>'}`;
  }

  function renderDetail(p) {
    document.title = `${p.name} — Arva Nexmus`;
    const buy = soldOut(p) ? '<button class="btn btn-primary btn-block btn-lg" disabled>Stok habis</button>' : `<a class="btn btn-primary btn-block btn-lg" href="/order/${esc(p.slug)}">Beli Sekarang</a>`;
    root.innerHTML = `
      <nav class="shop-crumbs"><a href="/products">Produk</a> › <span>${esc(p.name)}</span></nav>
      <div class="shop-split">
        <article>
          ${cover(p)}
          ${badges(p)}
          <h1>${esc(p.name)}</h1>
          <p class="shop-desc">${esc(p.description)}</p>
        </article>
        <aside class="shop-panel">
          ${price(p)}
          ${buy}
          <h2>Yang kamu dapat</h2>
          <ul class="shop-check">
            <li>${esc(BENEFITS[p.category] || "Akses produk digital")}</li>
            <li>Akses dibuka setelah pembayaran terkonfirmasi</li>
            ${isInventory(p) ? `<li>${p.stock} akses tersedia</li>` : ""}
          </ul>
          <button type="button" class="btn btn-secondary btn-block" id="shopCopy">Salin link</button>
        </aside>
      </div>`;
    document.getElementById("shopCopy").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      try { await navigator.clipboard.writeText(location.href); button.textContent = "Link tersalin"; }
      catch { button.textContent = "Salin dari bilah alamat"; }
    });
  }

  function renderOrder(p, user) {
    document.title = `Order ${p.name} — Arva Nexmus`;
    if (soldOut(p)) return renderDetail(p);
    const loginUrl = `/login?next=${encodeURIComponent(location.pathname)}`;
    const account = user
      ? `<p class="shop-note">Membeli sebagai <strong>${esc(user.name || user.username)}</strong>${user.email ? ` (${esc(user.email)})` : ""}.</p>`
      : `<p class="shop-note">Sudah punya akun? <a href="${esc(loginUrl)}"><strong>Masuk</strong></a></p>
         <div id="shopGoogle" class="hidden"><div id="shopGoogleSlot"></div><p class="shop-divider">atau isi manual</p></div>`;
    const newAccount = user ? "" : `
      <div class="field"><label for="ordName">Nama Lengkap</label><input class="input" id="ordName" name="name" autocomplete="name" required minlength="2" maxlength="100"></div>
      <div class="field"><label for="ordEmail">Email</label><input class="input" id="ordEmail" name="email" type="email" autocomplete="email" required></div>`;
    const password = user ? "" : `
      <div class="field"><label for="ordPassword">Buat kata sandi akun (min. 6 karakter)</label><input class="input" id="ordPassword" name="password" type="password" autocomplete="new-password" required minlength="6"></div>
      <p class="shop-note">Akun Member Area dibuat otomatis dengan email ini untuk menyimpan produk yang kamu beli.</p>`;
    root.innerHTML = `
      <section class="shop-hero small"><h1>Selesaikan Pesananmu</h1><p>Isi data di bawah untuk melanjutkan.</p></section>
      <div class="shop-split">
        <section class="shop-panel">
          ${account}
          <form id="orderForm" class="auth-form">
            <div id="orderError" class="auth-alert hidden" role="alert"></div>
            ${newAccount}
            <div class="field"><label for="ordPhone">No. WhatsApp</label><input class="input" id="ordPhone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="08xxxxxxxxxx" required></div>
            ${password}
            ${isInventory(p) ? `<div class="field"><label for="ordQty">Jumlah</label><input class="input" id="ordQty" name="quantity" type="number" min="1" max="${Math.min(20, p.stock)}" value="1" required></div>` : ""}
            <button type="submit" class="btn btn-primary btn-block btn-lg" id="ordSubmit"></button>
          </form>
        </section>
        <aside class="shop-panel">
          <h2>Ringkasan Pesanan</h2>
          ${cover(p)}
          <h3>${esc(p.name)}</h3>
          ${price(p)}
          <div class="shop-total"><span>Total Bayar</span><strong id="ordTotal"></strong></div>
          <p class="shop-note">Metode pembayaran (QRIS, Virtual Account, dan lainnya) dipilih di halaman berikutnya.${isInventory(p) ? " Selesaikan pembayaran dalam 1 jam, setelah itu pesanan otomatis batal." : ""}</p>
        </aside>
      </div>`;

    const form = document.getElementById("orderForm");
    const submit = document.getElementById("ordSubmit");
    const errorBox = document.getElementById("orderError");
    const showError = (message) => { errorBox.textContent = message; errorBox.classList.remove("hidden"); };
    const quantity = () => Math.max(1, Math.floor(Number(form.elements.quantity?.value) || 1));
    const refreshTotal = () => {
      const total = rupiah(p.price * quantity());
      document.getElementById("ordTotal").textContent = total;
      submit.textContent = `Bayar ${total}`;
    };
    form.addEventListener("input", refreshTotal);
    refreshTotal();

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      errorBox.classList.add("hidden");
      submit.disabled = true;
      submit.textContent = "Menyiapkan pembayaran…";
      try {
        const body = { ...Object.fromEntries(new FormData(form)), productId: p.id };
        const data = await request("/api/public/checkout", { method: "POST", body: JSON.stringify(body) });
        location.href = data.paymentUrl;
      } catch (err) {
        // Akun bisa saja sudah terbuat walau pembayaran gagal; muat ulang tampilan sebagai member.
        const me = user ? null : await request("/api/auth/me").catch(() => null);
        if (me?.user) { renderOrder(p, me.user); const box = document.getElementById("orderError"); box.textContent = err.message; box.classList.remove("hidden"); return; }
        showError(err.message);
        submit.disabled = false;
        refreshTotal();
      }
    });

    if (!user) void setupGoogle(showError);
  }

  async function setupGoogle(showError) {
    const config = await fetch("/api/auth/public-config").then((r) => r.json()).catch(() => null);
    if (!config?.googleSignInEnabled || !config.googleClientId || config.allowSelfRegister === false) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const slot = document.getElementById("shopGoogleSlot");
      if (!slot || !window.google?.accounts?.id) return;
      document.getElementById("shopGoogle").classList.remove("hidden");
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: async (response) => {
          try { await request("/api/auth/google", { method: "POST", body: JSON.stringify({ credential: response.credential }) }); location.reload(); }
          catch (err) { showError(err.message); }
        },
      });
      window.google.accounts.id.renderButton(slot, { size: "large", text: "continue_with", locale: "id", width: Math.max(200, Math.min(400, slot.clientWidth || 320)) });
    };
    document.head.appendChild(script);
  }

  async function start() {
    const [, section, slug] = location.pathname.split("/");
    try {
      const [{ products }, me] = await Promise.all([request("/api/public/products"), request("/api/auth/me")]);
      if (me.user) {
        document.getElementById("shopRegister").classList.add("hidden");
        const link = document.getElementById("shopLogin");
        link.textContent = "Member Area";
        link.href = "/app#digital-products";
      }
      if (!slug) return renderList(products);
      const product = products.find((p) => p.slug === slug);
      if (!product) { root.innerHTML = '<p class="shop-empty">Produk tidak ditemukan. <a href="/products">Kembali ke katalog</a></p>'; return; }
      if (section === "order") return renderOrder(product, me.user);
      renderDetail(product);
    } catch (err) {
      root.innerHTML = `<p class="shop-empty">${esc(err.message)}</p>`;
    }
  }

  void start();
})();
