/**
 * Ganti email akun Muse (Akun Meta) secara terpandu.
 * Email baru ditambahkan dan diverifikasi oleh pengguna; sistem hanya menghapus email lama.
 * Setiap langkah berhenti bila tombol tidak dikenali dengan pasti (tidak pernah menebak).
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (v) => String(v || "").trim().toLowerCase();

/** Dijalankan di halaman Meta. Disimpan sebagai teks agar tidak rusak saat kode diacak ketika build. */
const PAGE_STEP = String.raw`function (stage, oldEmail, newEmail) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const text = (el) => String(el.innerText || "").trim().toLowerCase();
  const dialogs = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter(visible);
  const scope = dialogs[dialogs.length - 1] || document.body;
  const page = text(document.body);
  const clickables = [...scope.querySelectorAll('button, a, [role="button"], [role="link"]')].filter(visible);
  // Ambil elemen terdalam saja agar pembungkus tidak ikut terhitung.
  const leaves = (list) => list.filter((el) => !list.some((o) => o !== el && el.contains(o)));

  if (stage === "check") return { removed: page.includes(newEmail) && !page.includes(oldEmail) };

  if (stage === "open") {
    if (!page.includes(newEmail)) return { stop: "Email baru belum terlihat di halaman Meta." };
    const hits = leaves(clickables.filter((el) => text(el).includes(oldEmail) && !text(el).includes(newEmail)));
    if (hits.length !== 1) return { stop: "Baris email lama tidak ditemukan secara pasti." };
    hits[0].click();
    return { clicked: true };
  }

  const scopeText = text(scope);
  if (!scopeText.includes(oldEmail) && stage === "delete") return { stop: "Panel ini bukan milik email lama." };
  if (scopeText.includes(newEmail)) return { stop: "Panel memuat email baru; dihentikan agar tidak salah hapus." };
  if (/delete (your )?account|hapus akun|deactivat|nonaktifkan akun/.test(scopeText)) {
    return { stop: "Halaman menyangkut penghapusan akun; dihentikan." };
  }
  const hits = leaves(clickables.filter((el) => /^(delete|remove|hapus)( (email|email address|alamat email))?$/.test(text(el))));
  if (hits.length !== 1) return { stop: "Tombol hapus email tidak ditemukan secara pasti." };
  hits[0].click();
  return { clicked: true };
}`;

function validateNewEmail(account, newEmail, allAccounts) {
  const oldEmail = clean(account?.email);
  const next = clean(newEmail);
  if (!oldEmail) return "Isi dulu email lama di Edit akun.";
  if (!EMAIL_RE.test(next) || next.length > 200) return "Format email baru tidak valid.";
  if (next === oldEmail) return "Email baru sama dengan email lama.";
  if ((allAccounts || []).some((a) => a.id !== account.id && clean(a.email) === next)) {
    return "Email itu sudah dipakai akun lain di aplikasi.";
  }
  return "";
}

/** `evaluate(expression)` mengembalikan { ok, value, message } dari tab Meta. */
async function removeOldEmail({ oldEmail, newEmail, evaluate, pause = 1800 }) {
  const before = clean(oldEmail);
  const after = clean(newEmail);
  if (!before || !after || before === after) return { ok: false, message: "Data email tidak lengkap." };
  // Bila satu alamat memuat yang lain, pencocokan teks tidak bisa membedakannya.
  if (before.includes(after) || after.includes(before)) {
    return { ok: false, message: "Kedua email terlalu mirip untuk dihapus otomatis. Hapus manual di halaman Meta." };
  }
  const run = (stage) =>
    evaluate(`(${PAGE_STEP})(${JSON.stringify(stage)}, ${JSON.stringify(before)}, ${JSON.stringify(after)})`);

  for (const stage of ["open", "delete", "confirm"]) {
    const res = await run(stage);
    if (!res?.ok) return { ok: false, message: res?.message || "Halaman Meta tidak bisa dibaca." };
    if (res.value?.stop) {
      // Sebagian halaman langsung menghapus tanpa dialog konfirmasi.
      if (stage === "confirm") break;
      return { ok: false, message: `${res.value.stop} Selesaikan penghapusan secara manual di halaman Meta.` };
    }
    await sleep(pause);
  }

  const check = await run("check");
  return check?.value?.removed
    ? { ok: true, message: "Email lama sudah dihapus dari Akun Meta." }
    : {
        ok: false,
        message: "Penghapusan belum bisa dipastikan. Periksa halaman Meta (mungkin diminta password atau kode).",
      };
}

/** Data akun setelah email diganti; akun wajib masuk ulang. */
function finishPatch(account) {
  const next = clean(account.pendingEmail);
  const patch = {
    email: next,
    previousEmail: clean(account.email),
    pendingEmail: "",
    needsRelogin: true,
    status: "draft",
    statusSource: "auto",
    statusReason: "Email diganti — perlu login ulang",
    statusVerifiedAt: new Date().toISOString(),
  };
  if (clean(account.label) === clean(account.email)) patch.label = next;
  return patch;
}

module.exports = { validateNewEmail, removeOldEmail, finishPatch };
