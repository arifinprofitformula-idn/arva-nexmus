const api = window.arvaDesktop;
const $ = (id) => document.getElementById(id);

const state = {
  data: null,
  search: "",
  filter: "all",
};

function toast(msg) {
  const box = $("toastBox");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function navigate(page) {
  const titles = {
    overview: ["Ringkasan", "Kelola akun Muse multi-session secara lokal lewat proxy VPS"],
    accounts: ["Kelola Akun", "Buka jendela Muse ukuran mobile terisolasi per akun"],
    connection: ["Koneksi VPS", "Hubungkan SSH SOCKS5 ke VPS & verifikasi bukti egress 3-lapis"],
    license: ["Lisensi & Pengaturan", "Informasi lisensi perangkat aktif"],
  };
  const [t, s] = titles[page] || titles.overview;
  $("pageTitle").textContent = t;
  $("pageSub").textContent = s;
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.dataset.page === page));
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.nav === page));
}

function renderLicenseGate(licStatus) {
  $("gateDeviceId").textContent = licStatus.deviceId || "—";
  $("gateServerUrl").textContent = licStatus.serverUrl || "—";
  if (licStatus.lastError) {
    $("gateError").textContent = licStatus.lastError;
    $("gateError").classList.remove("hidden");
  }
  const active = Boolean(licStatus.activated);
  $("licenseGate").classList.toggle("hidden", active);
  $("desktopApp").classList.toggle("hidden", !active);
}

function renderState(d) {
  state.data = d;
  const list = d.accounts || [];
  const openSet = new Set(d.museWindowsOpen || []);
  const rt = d.museRuntime || { openCount: 0, maxWindows: 4 };

  $("kpiTotal").textContent = list.length;
  $("kpiReady").textContent = list.filter((a) => a.status === "ready").length;
  $("kpiOpen").textContent = `${rt.openCount}/${rt.maxWindows}`;
  $("kpiConn").textContent = d.proxyOn ? "Terhubung" : "Tidak Terhubung";
  $("navAccCount").textContent = list.length;
  $("navConnDot").classList.toggle("on", Boolean(d.proxyOn));
  $("sideDot").classList.toggle("on", Boolean(d.proxyOn));
  $("sideConnText").textContent = d.proxyOn ? "Terhubung" : "Tidak Terhubung";
  $("sideRuntimeText").textContent = `Muse ${rt.openCount}/${rt.maxWindows}`;

  const proxyBtn = $("btnToggleProxy");
  proxyBtn.textContent = d.proxyOn ? "Putuskan Koneksi" : "Hubungkan";
  proxyBtn.classList.toggle("btn-danger", Boolean(d.proxyOn));
  proxyBtn.classList.toggle("btn-primary", !d.proxyOn);

  // License page info
  const lic = d.license?.license;
  $("licKey").textContent = lic?.key || "—";
  $("licOwner").textContent = lic?.ownerName || "—";
  $("licDevices").textContent = lic ? `${lic.usedDevices} / ${lic.maxDevices} perangkat` : "—";
  $("licDeviceId").textContent = d.license?.deviceId || "—";

  // Recent list
  const recent = list.slice(0, 5);
  $("recentAccountsList").innerHTML = recent.length
    ? recent
        .map(
          (a) => `
      <div class="list-row">
        <div><strong>${escapeHtml(a.label)}</strong><div class="muted">${escapeHtml(a.email || "Email belum diisi")}</div></div>
        <button type="button" class="btn btn-primary btn-sm btn-open-muse" data-id="${escapeHtml(a.id)}">Buka Muse</button>
      </div>`
        )
        .join("")
    : `<p class="muted">Belum ada akun. Klik "+ Tambah Akun" untuk mulai.</p>`;

  // VPS profile dropdown & form
  const sel = $("vpsProfileSelect");
  sel.innerHTML = (d.vpsProfiles || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === d.activeVpsProfileId ? "selected" : ""}>${escapeHtml(p.name)}${p.vpsIp ? ` (${escapeHtml(p.vpsIp)})` : ""}</option>`)
    .join("");

  const prof = d.profile || {};
  $("vpsProfileName").value = prof.vpsProfileName || "";
  $("vpsIp").value = prof.vpsIp || "";
  $("sshPort").value = prof.sshPort ?? 22;
  $("sshUser").value = prof.sshUser || "root";
  $("sshAuth").value = prof.sshAuth || "password";
  $("sshPassword").value = prof.sshPassword || "";
  $("privateKeyPath").value = prof.privateKeyPath || "";
  $("keyPassphrase").value = prof.keyPassphrase || "";
  $("localPort").value = prof.localPort ?? 1080;
  $("museMaxWindows").value = prof.museMaxWindows ?? 4;
  $("museIdleMinutes").value = prof.museIdleMinutes ?? 10;
  $("museSignupUrl").value = prof.museSignupUrl || "https://muse.ai/join";
  syncAuth();

  renderAccounts(list, openSet);
}

function renderAccounts(list, openSet) {
  const q = state.search.toLowerCase();
  const filtered = list.filter((a) => {
    if (state.filter !== "all" && a.status !== state.filter) return false;
    if (q && !`${a.label} ${a.email}`.toLowerCase().includes(q)) return false;
    return true;
  });

  $("accountsList").innerHTML = filtered.length
    ? filtered
        .map(
          (a) => `
      <article class="acc-card">
        <div class="acc-top">
          <strong>${escapeHtml(a.label)} ${openSet.has(a.id) ? `<span class="badge badge-success">Terbuka</span>` : ""}</strong>
          <select class="input acc-status-sel" data-id="${escapeHtml(a.id)}" style="width:auto; height:28px; font-size:12px;">
            <option value="draft" ${a.status === "draft" ? "selected" : ""}>Draft</option>
            <option value="registering" ${a.status === "registering" ? "selected" : ""}>Sedang Daftar</option>
            <option value="ready" ${a.status === "ready" ? "selected" : ""}>Siap Pakai</option>
            <option value="blocked" ${a.status === "blocked" ? "selected" : ""}>Diblokir</option>
          </select>
        </div>
        <div style="display:flex; gap:6px;">
          <input class="input acc-email-inp" data-id="${escapeHtml(a.id)}" type="email" value="${escapeHtml(a.email || "")}" placeholder="email@domain.com" style="height:32px;" />
          <button type="button" class="btn btn-secondary btn-sm btn-save-acc" data-id="${escapeHtml(a.id)}">Simpan</button>
        </div>
        <div class="acc-actions">
          <button type="button" class="btn btn-primary btn-sm btn-open-muse" data-id="${escapeHtml(a.id)}">Buka Muse</button>
          <button type="button" class="btn btn-secondary btn-sm btn-open-signup" data-id="${escapeHtml(a.id)}">Buka Daftar</button>
          <button type="button" class="btn btn-secondary btn-sm btn-reset-sess" data-id="${escapeHtml(a.id)}">Reset Session</button>
          <button type="button" class="btn btn-danger-ghost btn-sm btn-del-acc" data-id="${escapeHtml(a.id)}">Hapus</button>
        </div>
      </article>`
        )
        .join("")
    : `<p class="muted">Belum ada akun yang cocok.</p>`;
}

function syncAuth() {
  const isKey = $("sshAuth").value === "privateKey";
  $("wrapPass").classList.toggle("hidden", isKey);
  $("wrapKey").classList.toggle("hidden", !isKey);
  $("wrapKeyPass").classList.toggle("hidden", !isKey);
}

function readProxyForm() {
  return {
    vpsProfileName: $("vpsProfileName").value.trim(),
    vpsIp: $("vpsIp").value.trim(),
    sshPort: Number($("sshPort").value) || 22,
    sshUser: $("sshUser").value.trim() || "root",
    sshAuth: $("sshAuth").value,
    sshPassword: $("sshPassword").value,
    privateKeyPath: $("privateKeyPath").value.trim(),
    keyPassphrase: $("keyPassphrase").value,
    localPort: Number($("localPort").value) || 1080,
    museMaxWindows: Number($("museMaxWindows").value) || 4,
    museIdleMinutes: Number($("museIdleMinutes").value) || 10,
    museSignupUrl: $("museSignupUrl").value.trim() || "https://muse.ai/join",
  };
}

async function refresh() {
  const d = await api.getState();
  renderLicenseGate(d.license);
  if (d.license?.activated) renderState(d);
}

document.addEventListener("DOMContentLoaded", async () => {
  const lic = await api.getLicenseStatus();
  renderLicenseGate(lic);
  if (lic.activated) await refresh();

  $("licenseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("gateError").classList.add("hidden");
    const btn = $("btnActivateLicense");
    btn.disabled = true;
    btn.textContent = "Memverifikasi...";
    const res = await api.activateLicense($("licenseKeyInput").value);
    btn.disabled = false;
    btn.textContent = "Aktivasi Perangkat Ini";
    if (!res.ok) {
      $("gateError").textContent = res.message;
      $("gateError").classList.remove("hidden");
      return;
    }
    toast(res.message);
    await refresh();
  });

  $("btnDeactivateLicense").addEventListener("click", async () => {
    if (!confirm("Lepas lisensi dari perangkat ini agar bisa dipakai di komputer lain?")) return;
    const res = await api.deactivateLicense();
    toast(res.message);
    renderLicenseGate(res.status);
  });

  $("btnThemeToggle").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    $("btnThemeToggle").textContent = `Tema: ${next === "dark" ? "Dark" : "Light"}`;
  });

  $("sshAuth").addEventListener("change", syncAuth);

  $("btnPickKey").addEventListener("click", async () => {
    const r = await api.pickPrivateKeyFile();
    if (r.ok && r.path) $("privateKeyPath").value = r.path;
  });

  $("proxyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await api.saveProxyProfile(readProxyForm());
    toast(res.message || "Disimpan.");
    await refresh();
  });

  $("btnToggleProxy").addEventListener("click", async () => {
    if (!state.data?.proxyOn) {
      await api.saveProxyProfile(readProxyForm());
      toast("Menghubungkan SSH ke VPS...");
      const r = await api.proxyStart();
      toast(r.message);
    } else {
      const r = await api.proxyStop();
      toast(r.message);
    }
    await refresh();
  });

  $("btnCheckIp").addEventListener("click", async () => {
    toast("Memeriksa IP 3-lapis...");
    const r = await api.checkIp();
    $("ipLocal").textContent = r.local || "—";
    $("ipProxy").textContent = r.viaProxy || "—";
    $("ipCountry").textContent = r.geo?.countryCode ? `${r.geo.countryCode} (${r.geo.country || ""})` : "—";
    $("ipMuse").textContent = r.museWindowIp || "—";
    const box = $("egressBox");
    if (r.egressProof) {
      box.className = `egress-box ${r.egressProof.verdict}`;
      box.innerHTML = `<strong>${escapeHtml(r.egressProof.title)}</strong><br/>${(r.egressProof.lines || []).map(escapeHtml).join("<br/>")}`;
    }
  });

  $("vpsProfileSelect").addEventListener("change", async () => {
    const r = await api.setActiveVpsProfile($("vpsProfileSelect").value, readProxyForm());
    toast(r.message);
    await refresh();
  });

  $("btnNewVps").addEventListener("click", async () => {
    const name = prompt("Nama profil VPS baru:", "VPS Singapura");
    if (name === null) return;
    const r = await api.createVpsProfile(name);
    toast(r.message);
    await refresh();
  });

  $("btnDelVps").addEventListener("click", async () => {
    if (!confirm("Hapus profil VPS aktif?")) return;
    const r = await api.deleteVpsProfile($("vpsProfileSelect").value);
    toast(r.message);
    await refresh();
  });

  const addAcc = async () => {
    const label = prompt("Nama label akun baru (kosongkan = otomatis):", "");
    if (label === null) return;
    const r = await api.createAccount(label);
    toast(r.ok ? `Akun "${r.account.label}" dibuat.` : r.message);
    await refresh();
  };
  $("btnNewAccount").addEventListener("click", addAcc);
  $("btnQuickAdd").addEventListener("click", addAcc);

  $("btnCloseAllMuse").addEventListener("click", async () => {
    const r = await api.closeAllMuseWindows();
    toast(r.message);
    await refresh();
  });

  const prune = async () => {
    const r = await api.pruneJunk();
    toast(r.message);
  };
  $("btnPruneCache").addEventListener("click", prune);
  $("btnQuickPrune").addEventListener("click", prune);

  $("accSearch").addEventListener("input", (e) => { state.search = e.target.value.trim(); renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || [])); });
  $("accFilter").addEventListener("change", (e) => { state.filter = e.target.value; renderAccounts(state.data?.accounts || [], new Set(state.data?.museWindowsOpen || [])); });

  document.addEventListener("click", async (e) => {
    const nav = e.target.closest("[data-nav]");
    if (nav) return navigate(nav.dataset.nav);

    const openMuse = e.target.closest(".btn-open-muse");
    if (openMuse) {
      toast("Membuka jendela Muse terisolasi...");
      const r = await api.openMuseAccount(openMuse.dataset.id);
      toast(r.message);
      return refresh();
    }
    const openSign = e.target.closest(".btn-open-signup");
    if (openSign) {
      toast("Membuka pendaftaran Muse terisolasi...");
      const r = await api.openMuseSignup(openSign.dataset.id);
      toast(r.message);
      return refresh();
    }
    const saveAcc = e.target.closest(".btn-save-acc");
    if (saveAcc) {
      const id = saveAcc.dataset.id;
      const email = document.querySelector(`.acc-email-inp[data-id="${id}"]`)?.value.trim() || "";
      const status = document.querySelector(`.acc-status-sel[data-id="${id}"]`)?.value || "draft";
      await api.updateAccount(id, { email, status });
      toast("Akun disimpan.");
      return refresh();
    }
    const resetSess = e.target.closest(".btn-reset-sess");
    if (resetSess) {
      if (!confirm("Reset session & cookie akun ini?")) return;
      const r = await api.resetMuseSession(resetSess.dataset.id);
      toast(r.message);
      return refresh();
    }
    const delAcc = e.target.closest(".btn-del-acc");
    if (delAcc) {
      if (!confirm("Hapus akun ini?")) return;
      await api.deleteAccount(delAcc.dataset.id);
      toast("Akun dihapus.");
      return refresh();
    }
  });
});
