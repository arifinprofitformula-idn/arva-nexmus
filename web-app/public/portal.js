(function () {
  const $ = (id) => document.getElementById(id);

  const portalState = {
    dashboard: null,
    adminOrders: [],
    initializedDefaultTab: false,
    activeBonusId: null,
    lmsTheater: false,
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

  function renderOrdersHtml(orders, pay) {
    if (!orders.length) {
      return `<p style="margin:0; color:var(--text-secondary); font-size:13.5px;">Belum ada riwayat pesanan.</p>`;
    }
    const waNum = String(pay?.whatsappNumber || "").replace(/[^0-9]/g, "");
    return orders
      .map((o) => {
        const payable = Number(o.payableAmount || o.totalAmount || 0);
        const waText = encodeURIComponent(
          `Halo Admin Arva Nexmus, konfirmasi pesanan ${o.orderCode} (${o.planName} x${o.quantity}) sebesar ${formatIdr(payable)}.`
        );
        const isPending = o.status === "pending_payment";
        const isRejected = o.status === "rejected";
        return `
          <div style="border:1px solid var(--border); border-radius:12px; padding:14px 16px; background:var(--surface);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
              <div>
                <strong>${esc(o.orderCode)}</strong> · ${esc(o.planName)} (x${o.quantity})
                <div style="font-size:12.5px; color:var(--text-secondary); margin-top:2px;">
                  Total transfer: <strong>${formatIdr(payable)}</strong> · ${formatDate(o.createdAt)}
                </div>
              </div>
              ${statusBadge(o.status)}
            </div>
            <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
              ${
                isPending
                  ? `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-primary btn-sm">Selesaikan Pembayaran →</a>`
                  : isRejected
                    ? `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-primary btn-sm">Unggah Ulang Bukti →</a>`
                    : `<a href="/payment/${encodeURIComponent(o.orderCode)}" class="btn btn-secondary btn-sm">Detail Pembayaran</a>`
              }
              <a href="/api/orders/${encodeURIComponent(o.orderCode)}/agreement.pdf" class="btn btn-secondary btn-sm" download>Unduh PDF</a>
              ${isPending && waNum ? `<a href="https://wa.me/${waNum}?text=${waText}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Chat Admin</a>` : ""}
            </div>
            ${
              o.issuedLicenseKeys?.length
                ? `<div style="margin-top:10px; font-size:12.5px; color:var(--success-text);">Kunci Lisensi Terbit: <code>${o.issuedLicenseKeys.map(esc).join(", ")}</code></div>`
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

  function renderMemberDashboard(d) {
    portalState.dashboard = d;
    const isAdmin = d.user?.role === "admin";
    const licenses = d.licenses || [];
    const orders = d.orders || [];
    const activeLicenses = licenses.filter((l) => l.active);
    const totalUsed = licenses.reduce((sum, l) => sum + (l.devices?.length || 0), 0);
    const totalSlots = licenses.reduce((sum, l) => sum + (l.maxDevices || 1), 0);

    const pendingOrder = orders.find((o) => o.status === "pending_payment") || null;
    const verifyOrder = orders.find((o) => o.status === "awaiting_verification") || null;
    const rejectedOrder = orders.find((o) => o.status === "rejected") || null;
    const openOrder = pendingOrder || verifyOrder || rejectedOrder;

    const isRestricted = !isAdmin && !activeLicenses.length;
    const allowedPages = isRestricted ? ["my-licenses", "settings"] : null;
    window.__arvaMemberAccess = {
      restricted: isRestricted,
      allowedPages: allowedPages || [],
    };

    // Role & license-based navigation visibility
    if ($("navAdminOrdersBtn")) $("navAdminOrdersBtn").classList.toggle("hidden", !isAdmin);
    if ($("workspaceNavGroup")) $("workspaceNavGroup").classList.toggle("hidden", !isAdmin);
    if ($("navBuyLicenseBtn")) $("navBuyLicenseBtn").classList.toggle("hidden", isRestricted);
    if ($("navBonusesBtn")) $("navBonusesBtn").classList.toggle("hidden", isRestricted);
    if ($("navBackupBtn")) $("navBackupBtn").classList.toggle("hidden", isRestricted);
    if ($("navInstallBtn")) $("navInstallBtn").classList.toggle("hidden", isRestricted);
    if ($("sidebarFooterConn")) $("sidebarFooterConn").classList.toggle("hidden", !isAdmin);
    if ($("memberDownloadsCard")) $("memberDownloadsCard").classList.toggle("hidden", isRestricted);

    // Auto-open Member Area for regular customers (and enforce restriction if on a blocked hash)
    const currentHash = window.location.hash.replace(/^#/, "");
    if (!portalState.initializedDefaultTab) {
      portalState.initializedDefaultTab = true;
      if (!isAdmin) {
        const target = isRestricted && currentHash === "settings" ? "settings" : "my-licenses";
        const btn = document.querySelector(`[data-nav="${target}"]`);
        if (btn) btn.click();
      }
    } else if (isRestricted && currentHash && !allowedPages.includes(currentHash)) {
      const btn = document.querySelector('[data-nav="my-licenses"]');
      if (btn) btn.click();
    }

    if ($("navMyLicenseCount")) $("navMyLicenseCount").textContent = isAdmin && !activeLicenses.length ? "∞" : activeLicenses.length;
    if ($("mKpiLicenses")) $("mKpiLicenses").textContent = isAdmin && !activeLicenses.length ? "Unlimited" : activeLicenses.length;
    if ($("mKpiDevices")) $("mKpiDevices").textContent = isAdmin && !totalSlots ? "Unlimited" : `${totalUsed} / ${totalSlots}`;
    if ($("mKpiStatus")) {
      $("mKpiStatus").textContent = isAdmin
        ? "Administrator (Akses Penuh)"
        : activeLicenses.length
          ? "Lifetime Aktif"
          : pendingOrder
            ? "Menunggu Pembayaran"
            : verifyOrder
              ? "Menunggu Verifikasi"
              : rejectedOrder
                ? "Perlu Perbaikan"
                : "Belum Ada Lisensi";
    }

    // 0. Priority Pending / Verification Banner at top of Member Area
    const pendingCard = $("memberPendingOrderCard");
    if (pendingCard) {
      if (!isAdmin && openOrder) {
        const payable = Number(openOrder.payableAmount || openOrder.totalAmount || 0);
        const payUrl = `/payment/${encodeURIComponent(openOrder.orderCode)}`;
        const pdfUrl = `/api/orders/${encodeURIComponent(openOrder.orderCode)}/agreement.pdf`;
        const isPending = openOrder.status === "pending_payment";
        const isVerify = openOrder.status === "awaiting_verification";
        const isRej = openOrder.status === "rejected";

        pendingCard.classList.remove("hidden");
        pendingCard.innerHTML = `
          <div class="card" style="border-color: ${isRej ? "#FECACA" : isPending ? "#FDE68A" : "#BFDBFE"}; background: ${isRej ? "rgba(254, 242, 242, 0.7)" : isPending ? "rgba(255, 251, 235, 0.85)" : "rgba(239, 246, 255, 0.85)"};">
            <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:14px;">
              <div>
                ${statusBadge(openOrder.status)}
                <h2 style="margin:8px 0 4px; font-size:18px; color:#0F172A;">
                  ${isPending ? "Selesaikan Pembayaran Pesanan Anda" : isVerify ? "Bukti Transfer Sedang Diverifikasi Admin" : "Perbaiki Bukti Transfer Pesanan Anda"}
                </h2>
                <p style="margin:0; font-size:13.5px; color:#334155;">
                  Pesanan <strong>${esc(openOrder.orderCode)}</strong> · ${esc(openOrder.planName)} (x${openOrder.quantity}) · Total transfer <strong>${formatIdr(payable)}</strong>
                </p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <a href="${payUrl}" class="btn btn-primary btn-sm">
                  ${isPending ? "Selesaikan Pembayaran →" : isRej ? "Unggah Ulang Bukti →" : "Lihat Status Pembayaran →"}
                </a>
                <a href="${pdfUrl}" class="btn btn-secondary btn-sm" download>Unduh PDF</a>
              </div>
            </div>
          </div>`;
      } else {
        pendingCard.classList.add("hidden");
        pendingCard.innerHTML = "";
      }
    }

    // Update header action button on Kunci Lisensi Saya
    const hdrBtn = $("btnMyLicHeaderAction");
    if (hdrBtn) {
      if (!isAdmin && !licenses.length && openOrder) {
        hdrBtn.href = `/payment/${encodeURIComponent(openOrder.orderCode)}`;
        hdrBtn.textContent =
          openOrder.status === "pending_payment"
            ? "Selesaikan Pembayaran →"
            : openOrder.status === "rejected"
              ? "Perbaiki Bukti →"
              : "Lihat Status Pembayaran";
      } else {
        hdrBtn.href = "/checkout";
        hdrBtn.textContent = "+ Beli Lisensi Baru";
      }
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
      } else if (!licenses.length && openOrder) {
        const payUrl = `/payment/${encodeURIComponent(openOrder.orderCode)}`;
        const payable = Number(openOrder.payableAmount || openOrder.totalAmount || 0);
        const isPending = openOrder.status === "pending_payment";
        const isVerify = openOrder.status === "awaiting_verification";
        licBox.innerHTML = `
          <div style="padding:20px; text-align:center; border:1px dashed var(--border); border-radius:12px;">
            <p style="margin:0 0 12px; color:var(--text-secondary);">
              ${
                isPending
                  ? `Pesanan <strong>${esc(openOrder.orderCode)}</strong> (${formatIdr(payable)}) belum dibayar. Selesaikan pembayaran agar kunci lisensi Anda segera diterbitkan.`
                  : isVerify
                    ? `Bukti transfer untuk pesanan <strong>${esc(openOrder.orderCode)}</strong> sedang diperiksa admin. Kunci lisensi akan muncul otomatis di sini setelah diverifikasi.`
                    : `Pesanan <strong>${esc(openOrder.orderCode)}</strong> perlu perbaikan bukti transfer sebelum lisensi dapat diaktifkan.`
              }
            </p>
            <a href="${payUrl}" class="btn btn-primary btn-sm">
              ${isPending ? "Selesaikan Pembayaran →" : isVerify ? "Lihat Detail Pembayaran" : "Unggah Ulang Bukti →"}
            </a>
          </div>`;
      } else if (!licenses.length) {
        licBox.innerHTML = `
          <div style="padding:20px; text-align:center; border:1px dashed var(--border); border-radius:12px;">
            <p style="margin:0 0 12px; color:var(--text-secondary);">Anda belum memiliki kunci lisensi aktif.</p>
            <a href="/checkout" class="btn btn-primary btn-sm">Beli Lisensi Sekarang</a>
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

    // 4. Render Member Orders List (both on Member Area main page and Buy License page)
    const ordersHtml = renderOrdersHtml(orders, pay);
    const recentOrdersCard = $("memberRecentOrdersCard");
    const myOrdersBox = $("memberMyOrdersList");
    if (recentOrdersCard && myOrdersBox) {
      recentOrdersCard.classList.toggle("hidden", !orders.length);
      myOrdersBox.innerHTML = ordersHtml;
    }
    const ordBox = $("memberOrdersList");
    if (ordBox) {
      ordBox.innerHTML = ordersHtml;
    }

    // 5. Render Simple LMS (Catalog Cards + Active Video Player)
    renderLms(d);

    updateOrderCalculator();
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
          <div class="lms-empty-play-icon">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="6 3 20 12 6 21 6 3" />
            </svg>
          </div>
          <h3>Video tutorial segera hadir</h3>
          <p>Admin belum menautkan URL video untuk modul <strong>${esc(title)}</strong>. Jika Anda Admin, klik <strong>Edit Video</strong> di atas untuk menempelkan link YouTube, Google Drive, Vimeo, atau MP4.</p>
        </div>`;
    }

    // Direct MP4 / WebM
    if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
      return `<video class="lms-video-el" controls playsinline controlsList="nodownload" preload="metadata" src="${esc(url)}"></video>`;
    }

    // YouTube (privacy-enhanced + top/watermark click shields so users stay inside LMS)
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

    // Google Drive (/file/d/<ID>/...)
    const gdMatch = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url);
    if (gdMatch) {
      return `<iframe class="lms-video-iframe" src="https://drive.google.com/file/d/${gdMatch[1]}/preview" title="${esc(title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    // Vimeo
    const vmMatch = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
    if (vmMatch) {
      return `<iframe class="lms-video-iframe" src="https://player.vimeo.com/video/${vmMatch[1]}" title="${esc(title)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    }

    // Loom
    const lmMatch = /loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/.exec(url);
    if (lmMatch) {
      return `<iframe class="lms-video-iframe" src="https://www.loom.com/embed/${lmMatch[1]}" title="${esc(title)}" allow="fullscreen" allowfullscreen></iframe>`;
    }

    // Generic HTTPS iframe fallback
    if (/^https:\/\//i.test(url)) {
      return `<iframe class="lms-video-iframe" src="${esc(url)}" title="${esc(title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    return `<div class="lms-video-empty"><p>Format tautan video tidak dikenali.</p></div>`;
  }

  function renderLms(d) {
    const isAdmin = d.user?.role === "admin";
    const hasAccess = Boolean(d.hasActiveLicense || isAdmin);
    const bonuses = d.catalog?.bonuses || [];
    const orders = d.orders || [];
    const openOrder =
      orders.find((o) => o.status === "pending_payment") ||
      orders.find((o) => o.status === "awaiting_verification") ||
      orders.find((o) => o.status === "rejected") ||
      null;
    const completedSet = new Set(d.lmsCompletedIds || []);
    const doneCount = bonuses.filter((b) => completedSet.has(b.id)).length;
    const pct = bonuses.length ? Math.round((doneCount / bonuses.length) * 100) : 0;

    if ($("bonusAccessNotice")) {
      $("bonusAccessNotice").textContent = hasAccess
        ? "Klik salah satu kartu modul di bawah untuk memutar video tutorial secara penuh di laptop maupun smartphone."
        : openOrder
          ? `Materi video akan terbuka otomatis setelah pembayaran pesanan ${openOrder.orderCode} diverifikasi admin.`
          : "Materi video terkunci — aktifkan minimal 1 lisensi Lifetime Arva Nexmus untuk membuka seluruh 7 video tutorial.";
    }
    if ($("lmsProgressText")) $("lmsProgressText").textContent = `${doneCount} / ${bonuses.length} Selesai (${pct}%)`;
    if ($("lmsProgressFill")) $("lmsProgressFill").style.width = `${pct}%`;
    if ($("lmsPlaylistDone")) $("lmsPlaylistDone").textContent = `${doneCount}/${bonuses.length}`;

    // 1. Render Catalog Grid
    const grid = $("memberBonusesGrid");
    if (grid) {
      grid.innerHTML = bonuses
        .map((b) => {
          const isDone = completedSet.has(b.id);
          const hasVideo = Boolean(b.videoUrl);
          const thumbUrl = resolveBonusThumbnail(b);
          return `
            <article class="lms-card ${hasAccess ? "is-unlocked" : "is-locked"}" data-open-bonus="${esc(b.id)}" tabindex="${hasAccess ? "0" : "-1"}" role="button" aria-label="Buka video ${esc(b.title)}">
              <div class="lms-thumb ${thumbUrl ? "has-image" : ""}">
                ${thumbUrl ? `<img class="lms-thumb-img" src="${esc(thumbUrl)}" alt="" loading="lazy" />` : ""}
                <div class="lms-thumb-overlay" aria-hidden="true"></div>
                <div class="lms-thumb-top">
                  <span class="lms-mod-pill">Modul ${String(b.number).padStart(2, "0")}</span>
                  ${
                    isDone
                      ? `<span class="lms-done-pill">✓ Selesai</span>`
                      : `<span class="lms-dur-pill">${esc(b.duration || "Video")}</span>`
                  }
                </div>
                <div class="lms-play-circle ${hasAccess ? "" : "is-locked"}">
                  ${
                    hasAccess
                      ? `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4" /></svg>`
                      : `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`
                  }
                </div>
                <div class="lms-thumb-bottom">
                  <span>${esc(b.category || "Materi")}</span>
                  <span>${hasVideo ? "Video Siap" : "Segera Hadir"}</span>
                </div>
              </div>

              <div class="lms-card-body">
                <h3>${esc(b.title)}</h3>
                <p>${esc(b.desc)}</p>
                <div class="lms-card-foot">
                  ${
                    hasAccess
                      ? `<span class="lms-watch-cta">${isDone ? "Tonton Ulang &rarr;" : "Tonton Video &rarr;"}</span>`
                      : openOrder
                        ? `<a href="/payment/${encodeURIComponent(openOrder.orderCode)}" class="btn btn-primary btn-sm" onclick="event.stopPropagation()">${openOrder.status === "pending_payment" ? "Selesaikan Pembayaran" : "Lihat Status Pesanan"}</a>`
                        : `<a href="/checkout" class="btn btn-primary btn-sm" onclick="event.stopPropagation()">Buka dengan Lisensi</a>`
                  }
                  ${
                    isAdmin
                      ? `<button type="button" class="btn btn-secondary btn-sm btn-admin-edit-bonus" data-id="${esc(b.id)}">Edit Video</button>`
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
      if ($("lmsLessonDuration")) $("lmsLessonDuration").textContent = current.duration || "Video Tutorial";
      if ($("lmsLessonTitle")) $("lmsLessonTitle").textContent = `${current.number}. ${current.title}`;
      if ($("lmsLessonDesc")) $("lmsLessonDesc").textContent = current.desc || "";
      if ($("lmsLessonSummary")) {
        $("lmsLessonSummary").textContent = current.summary || "";
        $("lmsLessonSummary").classList.toggle("hidden", !current.summary);
      }

      const prevBtn = $("btnLmsPrev");
      const nextBtn = $("btnLmsNext");
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx >= bonuses.length - 1;

      const compBtn = $("btnLmsToggleComplete");
      if (compBtn) {
        compBtn.textContent = isDone ? "✓ Sudah Selesai" : "Tandai Selesai";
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

      // Render Right / Bottom Playlist
      const pl = $("lmsPlaylistItems");
      if (pl) {
        pl.innerHTML = bonuses
          .map((b) => {
            const active = b.id === current.id;
            const done = completedSet.has(b.id);
            return `
              <button type="button" class="lms-pl-item ${active ? "is-active" : ""} ${done ? "is-done" : ""}" data-select-bonus="${esc(b.id)}">
                <span class="lms-pl-num">${done ? "✓" : String(b.number).padStart(2, "0")}</span>
                <span class="lms-pl-text">
                  <strong>${esc(b.title)}</strong>
                  <small>${esc(b.category || "Materi")} · ${esc(b.duration || "Video")}</small>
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
    const hasAccess = Boolean(d.hasActiveLicense || d.user?.role === "admin");
    if (!hasAccess) {
      notify("Aktifkan minimal 1 lisensi Lifetime terlebih dahulu untuk membuka video tutorial.");
      return;
    }
    portalState.activeBonusId = bonusId;
    renderLms(d);
    document.querySelector(".content")?.scrollTo({ top: 0, behavior: "smooth" });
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
    $("adminBonusDrawerBackdrop").classList.remove("hidden");
  }

  function closeBonusEditDrawer() {
    $("adminBonusDrawerBackdrop")?.classList.add("hidden");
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
                <strong>${esc(o.orderCode)}</strong> — ${esc(o.userName)} ${o.userEmail ? `(${esc(o.userEmail)})` : ""} ${o.userPhone ? `· WA: ${esc(o.userPhone)}` : ""}
                <div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;">
                  ${esc(o.planName)} × ${o.quantity} · Total Bayar: <strong>${formatIdr(o.payableAmount || o.totalAmount)}</strong> ${o.uniqueCode ? `(Kode unik ${o.uniqueCode})` : ""} · ${formatDate(o.createdAt)}
                </div>
                ${
                  o.paymentSender || o.paymentNote
                    ? `<div style="font-size:12.5px; margin-top:4px;">Pengirim: <strong>${esc(o.paymentSender || "—")}</strong> · Catatan: ${esc(o.paymentNote || "—")}</div>`
                    : ""
                }
                <div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap;">
                  <a href="/api/orders/${encodeURIComponent(o.orderCode)}/agreement.pdf?view=1" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Lihat PDF Persetujuan</a>
                  ${
                    o.proofFile
                      ? `<a href="/api/orders/${encodeURIComponent(o.orderCode)}/proof-image" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Lihat Bukti Transfer</a>`
                      : ""
                  }
                </div>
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
      if ($("cfgDemoDesktop")) $("cfgDemoDesktop").value = cfg.demoVideos?.desktopUrl || "";
      if ($("cfgDemoMobile")) $("cfgDemoMobile").value = cfg.demoVideos?.mobileUrl || "";
    } catch {
      /* ignore */
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("orderIncludeAndroid")?.addEventListener("change", updateOrderCalculator);
    $("orderQuantity")?.addEventListener("input", updateOrderCalculator);

    $("btnCreateOrder")?.addEventListener("click", () => {
      const qty = Math.max(1, Math.min(20, parseInt($("orderQuantity")?.value, 10) || 1));
      const plan = $("orderIncludeAndroid")?.checked ? "bundle" : "desktop";
      window.location.href = `/checkout?plan=${plan}&qty=${qty}`;
    });

    $("btnRefreshAdminOrders")?.addEventListener("click", () => void loadAdminOrders());

    // LMS Player & Admin Video Editor Controls
    $("btnLmsBackToGrid")?.addEventListener("click", () => {
      portalState.activeBonusId = null;
      if ($("lmsVideoStage")) $("lmsVideoStage").innerHTML = ""; // Stop video playback cleanly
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
        const res = await apiJson(`/api/member/bonuses/${encodeURIComponent(portalState.activeBonusId)}/toggle-complete`, {
          method: "POST",
        });
        if (portalState.dashboard) {
          portalState.dashboard.lmsCompletedIds = res.completedIds || [];
          renderLms(portalState.dashboard);
        }
        notify(res.completed ? "Modul ditandai selesai." : "Tanda selesai dibatalkan.");
      } catch (err) {
        notify(err.message);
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
        notify(res.message || "Video modul berhasil disimpan.");
        closeBonusEditDrawer();
        await loadMemberDashboard();
      } catch (err) {
        notify(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan Video";
      }
    });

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
            demoVideos: {
              desktopUrl: $("cfgDemoDesktop")?.value.trim() || "",
              mobileUrl: $("cfgDemoMobile")?.value.trim() || "",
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
      const editBonusBtn = e.target.closest(".btn-admin-edit-bonus");
      if (editBonusBtn) {
        e.stopPropagation();
        openBonusEditDrawer(editBonusBtn.dataset.id);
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
