(function () {
  const $ = (id) => document.getElementById(id);

  const portalState = {
    dashboard: null,
    adminOrders: [],
    initializedDefaultTab: false,
  };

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

  function notify(msg) {
    if (typeof window.showToast === "function") {
      window.showToast(msg);
      return;
    }
    const box = $("toastContainer");
    if (box) {
      const t = document.createElement("div");
      t.className = "toast";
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
    if (status === "awaiting_verification") return `<span class="badge badge-warning">Menunggu Verifikasi Admin</span>`;
    if (status === "rejected") return `<span class="badge badge-danger">Ditolak</span>`;
    return `<span class="badge badge-neutral">Menunggu Pembayaran</span>`;
  }

  function updateOrderCalculator() {
    const cat = portalState.dashboard?.catalog || { baseLicensePrice: 149000, androidAddonPrice: 50000 };
    const qty = Math.max(1, Math.min(20, parseInt($("orderQuantity")?.value, 10) || 1));
    const incAndroid = Boolean($("orderIncludeAndroid")?.checked);
    const total = (cat.baseLicensePrice + (incAndroid ? cat.androidAddonPrice : 0)) * qty;
    if ($("orderTotalDisplay")) $("orderTotalDisplay").textContent = formatIdr(total);
  }

  function renderMemberDashboard(d) {
    portalState.dashboard = d;
    const isAdmin = d.user?.role === "admin";
    const licenses = d.licenses || [];
    const orders = d.orders || [];
    const activeLicenses = licenses.filter((l) => l.active);
    const totalUsed = licenses.reduce((sum, l) => sum + (l.devices?.length || 0), 0);
    const totalSlots = licenses.reduce((sum, l) => sum + (l.maxDevices || 1), 0);

    // Role-based navigation visibility
    if ($("navAdminOrdersBtn")) $("navAdminOrdersBtn").classList.toggle("hidden", !isAdmin);
    if ($("workspaceNavGroup")) $("workspaceNavGroup").classList.toggle("hidden", !isAdmin);

    // Auto-open Member Area for regular customers on initial load
    if (!portalState.initializedDefaultTab) {
      portalState.initializedDefaultTab = true;
      if (!isAdmin) {
        const btn = document.querySelector('[data-nav="my-licenses"]');
        if (btn) btn.click();
      }
    }

    if ($("navMyLicenseCount")) $("navMyLicenseCount").textContent = isAdmin && !activeLicenses.length ? "∞" : activeLicenses.length;
    if ($("mKpiLicenses")) $("mKpiLicenses").textContent = isAdmin && !activeLicenses.length ? "Unlimited" : activeLicenses.length;
    if ($("mKpiDevices")) $("mKpiDevices").textContent = isAdmin && !totalSlots ? "Unlimited" : `${totalUsed} / ${totalSlots}`;
    if ($("mKpiStatus")) {
      $("mKpiStatus").textContent = isAdmin
        ? "Administrator (Akses Penuh)"
        : activeLicenses.length
          ? "Lifetime Aktif"
          : "Belum Ada Lisensi";
    }

    // 1. Render User's Licenses
    const licBox = $("memberLicensesList");
    if (licBox) {
      if (!licenses.length && isAdmin) {
        licBox.innerHTML = `
          <div style="padding:20px; border:1px solid var(--border); border-radius:12px; background:var(--surface-muted); display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px;">
            <div>
              <span class="badge badge-success" style="margin-bottom:6px; display:inline-block;">Akses Penuh Administrator</span>
              <p style="margin:4px 0 0; color:var(--text-secondary); font-size:13.5px;">Sebagai Administrator, seluruh akses Desktop, Android, 7 Bonus Eksklusif, dan manajemen lisensi terbuka penuh tanpa perlu membeli paket.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-nav="settings">Kelola Kunci Lisensi</button>
          </div>`;
      } else if (!licenses.length) {
        licBox.innerHTML = `
          <div style="padding:20px; text-align:center; border:1px dashed var(--border); border-radius:12px;">
            <p style="margin:0 0 12px; color:var(--text-secondary);">Anda belum memiliki kunci lisensi aktif. Beli lisensi Lifetime (Rp 149.000) untuk mulai menggunakan Arva Nexmus Desktop &amp; Bonus Eksklusif.</p>
            <button type="button" class="btn btn-primary btn-sm" data-nav="buy-license">Beli Lisensi Sekarang</button>
          </div>`;
      } else {
        licBox.innerHTML = licenses
          .map((lic) => {
            const devices = lic.devices || [];
            return `
              <div style="border:1px solid var(--border); border-radius:12px; padding:16px; background:var(--surface);">
                <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px;">
                  <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <code style="font-size:15px; font-weight:700; color:var(--primary);">${esc(lic.key)}</code>
                      <button type="button" class="btn btn-secondary btn-sm btn-copy-lic-key" data-key="${esc(lic.key)}">Salin Kunci</button>
                    </div>
                    <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
                      ${esc(lic.planName || "Arva Nexmus Lifetime")} · Slot: <strong>${devices.length}/${lic.maxDevices}</strong> · Masa berlaku: <strong>${lic.expiresAt ? formatDate(lic.expiresAt) : "Lifetime"}</strong>
                    </div>
                  </div>
                  <span class="badge ${lic.active ? "badge-success" : "badge-danger"}">${lic.active ? "Aktif" : "Nonaktif"}</span>
                </div>
                ${
                  devices.length
                    ? `<div style="margin-top:10px; padding-top:10px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:8px;">
                        <div style="font-size:12px; font-weight:600; color:var(--text-secondary);">Perangkat Terdaftar:</div>
                        ${devices
                          .map(
                            (dev) => `
                          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border-radius:8px; background:var(--surface-muted); font-size:12.5px;">
                            <div>
                              <strong>${esc(dev.deviceName || "Perangkat")}</strong> (${esc(dev.platform || "win32")})<br/>
                              <code style="font-size:11px; color:var(--text-secondary);">${esc(dev.deviceId)}</code>
                            </div>
                            <button type="button" class="btn btn-secondary btn-sm btn-unbind-my-device" data-lic="${esc(lic.id)}" data-dev="${esc(dev.deviceId)}">Lepas Perangkat</button>
                          </div>`
                          )
                          .join("")}
                      </div>`
                    : `<div style="font-size:12px; color:var(--text-secondary);">Belum ada perangkat yang diaktifkan. Masukkan kunci di atas pada aplikasi Arva Nexmus.</div>`
                }
              </div>`;
          })
          .join("");
      }
    }

    // 2. Render Official Downloads inside Member Portal
    const dlBox = $("memberDownloadsGrid");
    if (dlBox) {
      const rel = d.releases || {};
      const android = rel.android || {};
      const latestDesk = (rel.releases || [])[0] || {};
      const hasAndroidAddon = isAdmin || activeLicenses.some((l) => l.includeAndroid);
      dlBox.innerHTML = `
        <div style="border:1px solid var(--border); border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:10px;">
          <div>
            <span class="badge ${isAdmin ? "badge-success" : "badge-neutral"}">Windows Desktop · v${esc(latestDesk.version || "1.0.0")}</span>
            <h3 style="margin:8px 0 4px; font-size:16px;">Arva Nexmus Desktop (.exe Portable)</h3>
            <p style="margin:0; font-size:13px; color:var(--text-secondary);">Multi-jendela Muse ukuran mobile tanpa batas, SSH/UDP proxy lokal, bukti egress 3-lapis.</p>
          </div>
          <a href="${esc(latestDesk.downloadUrl || "/downloads/Arva-Nexmus-1.0.0-portable.exe")}" class="btn btn-primary btn-sm" download style="align-self:flex-start;">Unduh Windows Portable</a>
        </div>
        <div style="border:1px solid var(--border); border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:10px;">
          <div>
            <span class="badge ${hasAndroidAddon ? "badge-success" : "badge-neutral"}">Android · v${esc(android.version || "1.0.1")}</span>
            <h3 style="margin:8px 0 4px; font-size:16px;">Arva Nexmus Android (.apk)</h3>
            <p style="margin:0; font-size:13px; color:var(--text-secondary);">Pasang langsung tanpa Play Store. ${isAdmin ? "Akses penuh Administrator aktif." : hasAndroidAddon ? "Lisensi Anda mendukung akses Android." : "Memerlukan opsi add-on Android (+Rp 50.000)."}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <a href="${esc(android.downloadUrl || "/downloads/Arva-Nexmus-Android-1.0.1.apk")}" class="btn btn-primary btn-sm" download>Unduh APK Android</a>
            ${android.virusTotalUrl ? `<a href="${esc(android.virusTotalUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Cek VirusTotal</a>` : ""}
          </div>
        </div>`;
    }

    // 3. Render Payment Info & 7 Bonuses Preview on Buy Page
    const pay = d.paymentInfo || {};
    if ($("orderPaymentInfoBox")) {
      $("orderPaymentInfoBox").innerHTML = `
        <strong>Informasi Pembayaran:</strong><br/>
        Bank / Metode: <strong>${esc(pay.bankName || "—")}</strong><br/>
        Nomor Rekening: <code>${esc(pay.accountNumber || "—")}</code> (a.n. ${esc(pay.accountHolder || "Arva Kreasi Digital")})<br/>
        <span style="color:var(--text-secondary);">${esc(pay.instructions || "")}</span>
      `;
    }

    const bonuses = d.catalog?.bonuses || [];
    if ($("buyBonusPreviewList")) {
      $("buyBonusPreviewList").innerHTML = bonuses
        .map((b) => `<li><strong>${esc(b.title)}</strong><div style="color:var(--text-secondary); font-size:12.5px;">${esc(b.desc)}</div></li>`)
        .join("");
    }

    // 4. Render Member Orders List
    const ordBox = $("memberOrdersList");
    if (ordBox) {
      if (!orders.length) {
        ordBox.innerHTML = `<p style="margin:0; color:var(--text-secondary); font-size:13.5px;">Belum ada riwayat pesanan.</p>`;
      } else {
        ordBox.innerHTML = orders
          .map((o) => {
            const waNum = String(pay.whatsappNumber || "").replace(/[^0-9]/g, "");
            const waText = encodeURIComponent(
              `Halo Admin Arva Nexmus, saya sudah melakukan pembayaran pesanan ${o.orderCode} (${o.planName} x${o.quantity}) sebesar ${formatIdr(o.totalAmount)}.`
            );
            return `
              <div style="border:1px solid var(--border); border-radius:12px; padding:14px 16px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
                  <div>
                    <strong>${esc(o.orderCode)}</strong> · ${esc(o.planName)} (x${o.quantity})
                    <div style="font-size:12.5px; color:var(--text-secondary); margin-top:2px;">
                      Total: <strong>${formatIdr(o.totalAmount)}</strong> · Dibuat: ${formatDate(o.createdAt)}
                    </div>
                  </div>
                  ${statusBadge(o.status)}
                </div>
                ${
                  o.status === "pending_payment"
                    ? `<div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm btn-confirm-payment" data-id="${esc(o.id)}">Saya Sudah Bayar (Konfirmasi)</button>
                        ${waNum ? `<a href="https://wa.me/${waNum}?text=${waText}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Konfirmasi via WhatsApp</a>` : ""}
                      </div>`
                    : ""
                }
                ${
                  o.issuedLicenseKeys?.length
                    ? `<div style="margin-top:10px; font-size:12.5px; color:var(--success-text);">Kunci Lisensi Terbit: <code>${o.issuedLicenseKeys.map(esc).join(", ")}</code></div>`
                    : ""
                }
                ${
                  o.status === "rejected" && o.rejectReason
                    ? `<div style="margin-top:8px; font-size:12.5px; color:var(--danger-text);">Catatan Admin: ${esc(o.rejectReason)}</div>`
                    : ""
                }
              </div>`;
          })
          .join("");
      }
    }

    // 5. Render 7 Bonuses Page
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    if ($("bonusAccessNotice")) {
      $("bonusAccessNotice").textContent = hasAccess
        ? "Seluruh 7 modul bonus eksklusif terbuka untuk akun Anda."
        : "Bonus eksklusif terkunci — aktifkan minimal 1 lisensi Lifetime Arva Nexmus untuk membuka seluruh 7 modul.";
    }
    if ($("memberBonusesGrid")) {
      $("memberBonusesGrid").innerHTML = bonuses
        .map(
          (b) => `
          <article style="border:1px solid var(--border); border-radius:12px; padding:16px; background:var(--surface); opacity:${hasAccess ? "1" : "0.72"};">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <span class="badge ${hasAccess ? "badge-success" : "badge-neutral"}">Bonus #${b.number}</span>
              <span style="font-size:12px; color:var(--text-secondary);">${hasAccess ? "Terbuka" : "Terkunci"}</span>
            </div>
            <h3 style="margin:0 0 6px; font-size:15px;">${esc(b.title)}</h3>
            <p style="margin:0; font-size:13px; color:var(--text-secondary); line-height:1.55;">${esc(b.desc)}</p>
          </article>`
        )
        .join("");
    }

    updateOrderCalculator();
  }

  async function loadMemberDashboard() {
    try {
      const data = await apiJson("/api/member/dashboard");
      renderMemberDashboard(data);
      if (data.user?.role === "admin") {
        void loadAdminOrders();
        void loadAdminPortalConfig();
      }
    } catch {
      /* ignore if unauthenticated */
    }
  }

  async function loadAdminOrders() {
    try {
      const data = await apiJson("/api/admin/orders");
      const orders = data.orders || [];
      portalState.adminOrders = orders;
      const pendingCount = orders.filter((o) => o.status === "awaiting_verification" || o.status === "pending_payment").length;
      if ($("navPendingOrdersCount")) $("navPendingOrdersCount").textContent = pendingCount;

      const box = $("adminOrdersList");
      if (!box) return;
      if (!orders.length) {
        box.innerHTML = `<p style="margin:0; color:var(--text-secondary); font-size:13.5px;">Belum ada pesanan lisensi yang masuk.</p>`;
        return;
      }
      box.innerHTML = orders
        .map(
          (o) => `
          <div style="border:1px solid var(--border); border-radius:12px; padding:14px 16px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
              <div>
                <strong>${esc(o.orderCode)}</strong> — ${esc(o.userName)} ${o.userEmail ? `(${esc(o.userEmail)})` : ""}
                <div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;">
                  ${esc(o.planName)} × ${o.quantity} · Total: <strong>${formatIdr(o.totalAmount)}</strong> · ${formatDate(o.createdAt)}
                </div>
                ${
                  o.paymentSender || o.paymentNote
                    ? `<div style="font-size:12.5px; margin-top:4px;">Pengirim: <strong>${esc(o.paymentSender || "—")}</strong> · Catatan: ${esc(o.paymentNote || "—")}</div>`
                    : ""
                }
              </div>
              ${statusBadge(o.status)}
            </div>
            ${
              o.status !== "paid"
                ? `<div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-sm btn-admin-approve-order" data-id="${esc(o.id)}">Setujui &amp; Terbitkan Lisensi</button>
                    <button type="button" class="btn btn-secondary btn-sm btn-admin-reject-order" data-id="${esc(o.id)}">Tolak</button>
                  </div>`
                : `<div style="margin-top:8px; font-size:12px; color:var(--success-text);">Lisensi terbit: <code>${(o.issuedLicenseKeys || []).map(esc).join(", ")}</code></div>`
            }
          </div>`
        )
        .join("");
    } catch {
      /* ignore non-admin */
    }
  }

  async function loadAdminPortalConfig() {
    try {
      const data = await apiJson("/api/admin/portal-config");
      const cfg = data.config || {};
      if ($("cfgGoogleClientId")) $("cfgGoogleClientId").value = cfg.googleClientId || "";
      if ($("cfgBankName")) $("cfgBankName").value = cfg.paymentInfo?.bankName || "";
      if ($("cfgAccountNumber")) $("cfgAccountNumber").value = cfg.paymentInfo?.accountNumber || "";
      if ($("cfgAccountHolder")) $("cfgAccountHolder").value = cfg.paymentInfo?.accountHolder || "";
      if ($("cfgWhatsapp")) $("cfgWhatsapp").value = cfg.paymentInfo?.whatsappNumber || "";
      if ($("cfgPayInstructions")) $("cfgPayInstructions").value = cfg.paymentInfo?.instructions || "";
    } catch {
      /* ignore */
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("orderIncludeAndroid")?.addEventListener("change", updateOrderCalculator);
    $("orderQuantity")?.addEventListener("input", updateOrderCalculator);

    $("btnCreateOrder")?.addEventListener("click", async () => {
      const btn = $("btnCreateOrder");
      btn.disabled = true;
      btn.textContent = "Membuat pesanan…";
      try {
        const res = await apiJson("/api/member/orders", {
          method: "POST",
          body: JSON.stringify({
            quantity: parseInt($("orderQuantity").value, 10) || 1,
            includeAndroid: Boolean($("orderIncludeAndroid").checked),
          }),
        });
        notify(`Pesanan ${res.order.orderCode} dibuat. Silakan lakukan pembayaran lalu klik Konfirmasi.`);
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Buat Pesanan Lisensi";
      }
    });

    $("btnRefreshAdminOrders")?.addEventListener("click", () => void loadAdminOrders());

    $("adminPortalConfigForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiJson("/api/admin/portal-config", {
          method: "POST",
          body: JSON.stringify({
            googleClientId: $("cfgGoogleClientId").value.trim(),
            paymentInfo: {
              bankName: $("cfgBankName").value.trim(),
              accountNumber: $("cfgAccountNumber").value.trim(),
              accountHolder: $("cfgAccountHolder").value.trim(),
              whatsappNumber: $("cfgWhatsapp").value.trim(),
              instructions: $("cfgPayInstructions").value.trim(),
            },
            emailConfig: {
              resendApiKey: $("cfgResendKey").value.trim(),
            },
          }),
        });
        $("cfgResendKey").value = "";
        notify("Konfigurasi portal (Google Sign-In, Pembayaran & Email) berhasil disimpan.");
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message);
      }
    });

    document.addEventListener("click", async (e) => {
      const copyBtn = e.target.closest(".btn-copy-lic-key");
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.key || "");
          notify("Kunci lisensi disalin ke clipboard.");
        } catch {
          notify("Gagal menyalin kunci.");
        }
        return;
      }

      const unbindBtn = e.target.closest(".btn-unbind-my-device");
      if (unbindBtn) {
        if (!confirm("Lepas perangkat ini dari lisensi Anda agar slot bisa dipakai di perangkat lain?")) return;
        try {
          const res = await apiJson(`/api/member/licenses/${encodeURIComponent(unbindBtn.dataset.lic)}/unbind`, {
            method: "POST",
            body: JSON.stringify({ deviceId: unbindBtn.dataset.dev }),
          });
          notify(res.message || "Perangkat dilepas.");
          await loadMemberDashboard();
        } catch (err) {
          notify(err.message);
        }
        return;
      }

      const confirmBtn = e.target.closest(".btn-confirm-payment");
      if (confirmBtn) {
        const sender = prompt("Masukkan nama pengirim / rekening transfer Anda:", portalState.dashboard?.user?.name || "");
        if (sender === null) return;
        const note = prompt("Catatan tambahan (opsional, mis. jam transfer / bank):", "") || "";
        try {
          const res = await apiJson(`/api/member/orders/${encodeURIComponent(confirmBtn.dataset.id)}/confirm`, {
            method: "POST",
            body: JSON.stringify({ senderName: sender, paymentNote: note }),
          });
          notify(res.message);
          await loadMemberDashboard();
        } catch (err) {
          notify(err.message);
        }
        return;
      }

      const approveBtn = e.target.closest(".btn-admin-approve-order");
      if (approveBtn) {
        if (!confirm("Setujui pembayaran dan terbitkan kunci lisensi Lifetime otomatis ke akun pelanggan?")) return;
        try {
          const res = await apiJson(`/api/admin/orders/${encodeURIComponent(approveBtn.dataset.id)}/approve`, {
            method: "POST",
          });
          notify(res.message);
          await loadAdminOrders();
          await loadMemberDashboard();
        } catch (err) {
          notify(err.message);
        }
        return;
      }

      const rejectBtn = e.target.closest(".btn-admin-reject-order");
      if (rejectBtn) {
        const reason = prompt("Alasan penolakan pesanan:", "Pembayaran belum ditemukan");
        if (reason === null) return;
        try {
          const res = await apiJson(`/api/admin/orders/${encodeURIComponent(rejectBtn.dataset.id)}/reject`, {
            method: "POST",
            body: JSON.stringify({ reason }),
          });
          notify(res.message);
          await loadAdminOrders();
        } catch (err) {
          notify(err.message);
        }
      }
    });

    void loadMemberDashboard();
  });
})();
