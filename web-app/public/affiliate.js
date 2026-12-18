/* =====================================================================
   ARVA NEXMUS — MEMBER AFFILIATE & ADMIN AFFILIATE CONTROLLER
   ===================================================================== */
(() => {
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatRp(num) {
    const n = Math.round(Number(num) || 0);
    return `Rp ${n.toLocaleString("id-ID")}`;
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function notify(msg, type = "info") {
    if (typeof window.toast === "function") {
      window.toast(msg, type);
    } else {
      alert(msg);
    }
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }));
    return { status: res.status, data };
  }

  // ==================== MEMBER AREA: AFFILIATE ====================

  let memberAffData = null;

  async function loadMemberAffiliate() {
    const wrap = $("memberAffiliateContent");
    if (!wrap) return;
    const { data } = await apiJson("/api/member/affiliate");
    if (!data?.ok) {
      wrap.innerHTML = `<div class="card"><p class="muted">${esc(data?.message || "Gagal memuat data affiliate.")}</p></div>`;
      return;
    }
    memberAffData = data;
    renderMemberAffiliate(data);
  }

  function renderMemberAffiliate(d) {
    const cfg = d.settings || {};
    const stats = d.stats || {};
    const prof = d.profile || {};
    const commLabel =
      cfg.commissionType === "fixed"
        ? `${formatRp(cfg.commissionValue)} per transaksi`
        : `${cfg.commissionValue}% dari harga jual bersih`;

    const lockBox = $("memberAffiliateLockBox");
    const mainBox = $("memberAffiliateMain");
    if (lockBox && mainBox) {
      const blocked = !cfg.enabled || !d.eligible;
      lockBox.classList.toggle("hidden", !blocked);
      mainBox.classList.toggle("hidden", blocked);
      if (blocked) {
        const msgEl = $("memberAffiliateLockMsg");
        if (msgEl) {
          msgEl.textContent = !cfg.enabled
            ? "Program Affiliate Arva Nexmus sedang dinonaktifkan sementara oleh Admin."
            : "Program Affiliate hanya terbuka bagi pengguna yang memiliki lisensi Arva Nexmus aktif. Aktifkan lisensi terlebih dahulu untuk mendapatkan link referral & komisi.";
        }
        return;
      }
    }

    if ($("affRuleSummary")) {
      $("affRuleSummary").textContent = `Komisi ${commLabel} (${
        cfg.includeUpgrades ? "pembelian baru & upgrade Android" : "pembelian baru"
      }) · Minimal pencairan ${formatRp(cfg.minWithdrawAmount)} · Cookie referral ${cfg.cookieDays || 30} hari`;
    }
    if ($("affRefLinkInput")) $("affRefLinkInput").value = d.referralUrl || "";
    if ($("affRefCodeBadge")) $("affRefCodeBadge").textContent = prof.code || "—";

    if ($("affStatClicks")) $("affStatClicks").textContent = String(stats.clicks || 0);
    if ($("affStatSales")) $("affStatSales").textContent = String(stats.totalSales || 0);
    if ($("affStatAvailable")) $("affStatAvailable").textContent = formatRp(stats.availableBalance || 0);
    if ($("affStatPaid")) $("affStatPaid").textContent = formatRp(stats.totalPaidOut || 0);
    if ($("affPendingNote")) {
      $("affPendingNote").textContent =
        (stats.pendingWithdraw || 0) > 0
          ? `Sedang diajukan: ${formatRp(stats.pendingWithdraw)}`
          : `Minimal pencairan: ${formatRp(cfg.minWithdrawAmount || 50000)}`;
    }

    if ($("affBankName") && !$("affBankName").value) $("affBankName").value = prof.bankName || "";
    if ($("affAccountNumber") && !$("affAccountNumber").value) $("affAccountNumber").value = prof.accountNumber || "";
    if ($("affAccountHolder") && !$("affAccountHolder").value) $("affAccountHolder").value = prof.accountHolder || "";
    if ($("affWithdrawAmount")) {
      $("affWithdrawAmount").min = String(cfg.minWithdrawAmount || 50000);
      $("affWithdrawAmount").placeholder = String(Math.max(cfg.minWithdrawAmount || 50000, stats.availableBalance || 0));
    }

    const commList = $("affCommissionsList");
    if (commList) {
      const items = d.commissions || [];
      commList.innerHTML = items.length
        ? items
            .map(
              (c) => `
          <div class="portal-row-item">
            <div class="portal-row-text">
              <strong>${esc(c.planName)} <span class="badge badge-success">+${formatRp(c.commissionAmount)}</span></strong>
              <small>${esc(c.orderCode)} · Pembeli ${esc(c.buyerEmailMasked)} · Nilai transaksi ${formatRp(c.orderAmount)} (${c.commissionType === "fixed" ? "Tetap" : `${c.commissionRate}%`}) · ${formatDate(c.createdAt)}</small>
            </div>
          </div>`
            )
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada komisi masuk. Bagikan link referral Anda untuk mulai mendapatkan komisi ${esc(commLabel)}.</p>`;
    }

    const wdList = $("affWithdrawalsList");
    if (wdList) {
      const items = d.withdrawals || [];
      wdList.innerHTML = items.length
        ? items
            .map((w) => {
              const badge =
                w.status === "paid"
                  ? `<span class="badge badge-success">Dibayar</span>`
                  : w.status === "rejected"
                    ? `<span class="badge badge-danger">Ditolak</span>`
                    : `<span class="badge badge-warning">Menunggu Transfer</span>`;
              return `
          <div class="portal-row-item">
            <div class="portal-row-text">
              <strong>${esc(w.code)} · ${formatRp(w.amount)} ${badge}</strong>
              <small>${esc(w.bankName)} · ${esc(w.accountNumber)} (a.n. ${esc(w.accountHolder)}) · ${formatDate(w.createdAt)}${w.transferRef ? ` · Ref: ${esc(w.transferRef)}` : ""}${w.adminNote ? ` · Catatan: ${esc(w.adminNote)}` : ""}</small>
            </div>
          </div>`;
            })
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada riwayat pencairan komisi.</p>`;
    }
  }

  // ==================== ADMIN: AFFILIATE SETTINGS & PAYOUTS ====================

  async function loadAdminAffiliate() {
    const { data } = await apiJson("/api/admin/affiliate");
    if (!data?.ok) {
      notify(data?.message || "Gagal memuat data affiliate admin.", "error");
      return;
    }
    renderAdminAffiliate(data);
  }

  function renderAdminAffiliate(d) {
    const cfg = d.settings || {};
    const sum = d.summary || {};

    if ($("navPendingWithdrawCount")) {
      $("navPendingWithdrawCount").textContent = String(sum.pendingWithdrawCount || 0);
    }
    if ($("admAffCount")) $("admAffCount").textContent = String(sum.totalAffiliates || 0);
    if ($("admAffSales")) $("admAffSales").textContent = `${sum.totalSales || 0} (${sum.totalClicks || 0} klik)`;
    if ($("admAffCommission")) $("admAffCommission").textContent = formatRp(sum.totalCommission || 0);
    if ($("admAffPendingWd")) {
      $("admAffPendingWd").textContent = `${formatRp(sum.pendingWithdrawAmount || 0)} (${sum.pendingWithdrawCount || 0})`;
    }

    if ($("admAffEnabled")) $("admAffEnabled").checked = Boolean(cfg.enabled);
    if ($("admAffRequireLicense")) $("admAffRequireLicense").checked = Boolean(cfg.requireActiveLicense);
    if ($("admAffIncludeUpgrades")) $("admAffIncludeUpgrades").checked = Boolean(cfg.includeUpgrades);
    if ($("admAffCommType")) $("admAffCommType").value = cfg.commissionType || "percent";
    if ($("admAffCommValue")) $("admAffCommValue").value = String(cfg.commissionValue ?? 30);
    if ($("admAffMinWithdraw")) $("admAffMinWithdraw").value = String(cfg.minWithdrawAmount ?? 50000);
    if ($("admAffCookieDays")) $("admAffCookieDays").value = String(cfg.cookieDays ?? 30);

    const wdBox = $("admAffWithdrawalsList");
    if (wdBox) {
      const list = d.withdrawals || [];
      wdBox.innerHTML = list.length
        ? list
            .map((w) => {
              const badge =
                w.status === "paid"
                  ? `<span class="badge badge-success">Dibayar</span>`
                  : w.status === "rejected"
                    ? `<span class="badge badge-danger">Ditolak</span>`
                    : `<span class="badge badge-warning">Menunggu Transfer</span>`;
              const actions =
                w.status === "pending"
                  ? `
                  <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
                    <button type="button" class="btn btn-primary btn-sm adm-wd-pay" data-id="${esc(w.id)}" data-code="${esc(w.code)}">Tandai Sudah Dibayar</button>
                    <button type="button" class="btn btn-secondary btn-sm adm-wd-reject" data-id="${esc(w.id)}" data-code="${esc(w.code)}">Tolak</button>
                  </div>`
                  : "";
              return `
          <div class="portal-row-item" style="flex-direction:column; align-items:stretch;">
            <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;">
              <div>
                <strong>${esc(w.code)} · ${formatRp(w.amount)} ${badge}</strong>
                <div class="muted" style="font-size:12.5px; margin-top:2px;">
                  ${esc(w.userName)} (${esc(w.userEmail)}) · Kode: <code>${esc(w.referralCode)}</code>
                </div>
                <div class="muted" style="font-size:12.5px; margin-top:2px;">
                  Tujuan: <strong>${esc(w.bankName)}</strong> · <code>${esc(w.accountNumber)}</code> a.n. ${esc(w.accountHolder)}
                </div>
                <div class="muted" style="font-size:12px; margin-top:2px;">
                  Diajukan: ${formatDate(w.createdAt)}${w.transferRef ? ` · Ref: ${esc(w.transferRef)}` : ""}${w.adminNote ? ` · Catatan: ${esc(w.adminNote)}` : ""}
                </div>
              </div>
            </div>
            ${actions}
          </div>`;
            })
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada pengajuan pencairan affiliate.</p>`;
    }

    const commBox = $("admAffCommissionsList");
    if (commBox) {
      const list = d.commissions || [];
      commBox.innerHTML = list.length
        ? list
            .map(
              (c) => `
          <div class="portal-row-item">
            <div class="portal-row-text">
              <strong>${esc(c.referrerName)} (<code>${esc(c.referrerCode)}</code>) → <span style="color:var(--success-text, #047857);">+${formatRp(c.commissionAmount)}</span></strong>
              <small>${esc(c.orderCode)} · ${esc(c.planName)} · Harga bayar ${formatRp(c.orderAmount)} (${c.commissionType === "fixed" ? "Tetap" : `${c.commissionRate}%`}) · Pembeli ${esc(c.buyerEmailMasked)} · ${formatDate(c.createdAt)}</small>
            </div>
          </div>`
            )
            .join("")
        : `<p class="muted" style="margin:0;">Belum ada transaksi referral tercatat.</p>`;
    }
  }

  // ==================== EVENT WIRING ====================

  document.addEventListener("DOMContentLoaded", () => {
    $("btnCopyAffLink")?.addEventListener("click", async () => {
      const val = $("affRefLinkInput")?.value || "";
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        notify("Link referral berhasil disalin!", "success");
      } catch {
        $("affRefLinkInput")?.select();
        document.execCommand("copy");
        notify("Link referral disalin!", "success");
      }
    });

    $("btnSaveAffBank")?.addEventListener("click", async () => {
      const bankName = $("affBankName")?.value.trim() || "";
      const accountNumber = $("affAccountNumber")?.value.trim() || "";
      const accountHolder = $("affAccountHolder")?.value.trim() || "";
      const { data } = await apiJson("/api/member/affiliate/payout-account", {
        method: "POST",
        body: JSON.stringify({ bankName, accountNumber, accountHolder }),
      });
      notify(data?.message || (data?.ok ? "Rekening disimpan." : "Gagal menyimpan rekening."), data?.ok ? "success" : "error");
      if (data?.ok) void loadMemberAffiliate();
    });

    $("formMemberAffWithdraw")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = Number($("affWithdrawAmount")?.value || 0);
      const bankName = $("affBankName")?.value.trim() || "";
      const accountNumber = $("affAccountNumber")?.value.trim() || "";
      const accountHolder = $("affAccountHolder")?.value.trim() || "";
      const { data } = await apiJson("/api/member/affiliate/withdraw", {
        method: "POST",
        body: JSON.stringify({ amount, bankName, accountNumber, accountHolder }),
      });
      notify(data?.message || (data?.ok ? "Pengajuan dikirim." : "Gagal mengajukan pencairan."), data?.ok ? "success" : "error");
      if (data?.ok) {
        if ($("affWithdrawAmount")) $("affWithdrawAmount").value = "";
        void loadMemberAffiliate();
      }
    });

    $("formAdminAffSettings")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        enabled: Boolean($("admAffEnabled")?.checked),
        requireActiveLicense: Boolean($("admAffRequireLicense")?.checked),
        includeUpgrades: Boolean($("admAffIncludeUpgrades")?.checked),
        commissionType: $("admAffCommType")?.value || "percent",
        commissionValue: Number($("admAffCommValue")?.value || 30),
        minWithdrawAmount: Number($("admAffMinWithdraw")?.value || 50000),
        cookieDays: Number($("admAffCookieDays")?.value || 30),
      };
      const { data } = await apiJson("/api/admin/affiliate/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      notify(data?.message || "Pengaturan affiliate disimpan.", data?.ok ? "success" : "error");
      if (data?.ok) void loadAdminAffiliate();
    });

    $("admAffWithdrawalsList")?.addEventListener("click", async (e) => {
      const payBtn = e.target.closest(".adm-wd-pay");
      const rejBtn = e.target.closest(".adm-wd-reject");
      if (!payBtn && !rejBtn) return;
      const btn = payBtn || rejBtn;
      const id = btn.dataset.id;
      const code = btn.dataset.code || "";
      const action = payBtn ? "paid" : "rejected";
      const transferRef = payBtn ? prompt(`Nomor referensi transfer untuk ${code} (opsional):`, "") : "";
      if (payBtn && transferRef === null) return;
      const adminNote = rejBtn
        ? prompt(`Alasan penolakan untuk ${code}:`, "Data rekening belum sesuai")
        : "";
      if (rejBtn && adminNote === null) return;

      const { data } = await apiJson(`/api/admin/affiliate/withdrawals/${encodeURIComponent(id)}/process`, {
        method: "POST",
        body: JSON.stringify({ action, transferRef: transferRef || "", adminNote: adminNote || "" }),
      });
      notify(data?.message || "Status pencairan diperbarui.", data?.ok ? "success" : "error");
      if (data?.ok) void loadAdminAffiliate();
    });
  });

  window.__arvaOnShowAffiliate = loadMemberAffiliate;
  window.__arvaAdminOnShowAffiliate = loadAdminAffiliate;
})();
