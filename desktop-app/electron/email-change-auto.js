/**
 * Ganti email otomatis: mengamati halaman Chrome akun tiap beberapa detik lalu bertindak sesuai isinya.
 * Halaman yang tidak dikenali dibiarkan; pengguna cukup membukanya sendiri dan proses berlanjut.
 * CAPTCHA dan permintaan password selalu diselesaikan pengguna.
 */
const { DOM_HELPERS } = require("./account-automation");
const { removeOldEmail } = require("./email-change");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (v) => String(v || "").trim().toLowerCase();

/** Menu menuju halaman Contact info, dari yang paling spesifik. */
const NAV = [
  "^(add|tambah(kan)?) (new |a new )?(contact( info| information)?|info kontak|email( address)?)( baru)?$",
  "^(contact info|contact information|info kontak)$",
  "^(log ?in|password) (and|&) security$|^(login|kata sandi) (dan|&) keamanan$",
  "^(meta account|manage meta account|accounts? cent(er|re)|akun meta)$",
  "^(general|umum)$",
  "^(settings|pengaturan)$",
];

/** Teks fungsi halaman (bukan function.toString) agar tidak rusak saat kode diacak ketika build. */
const PAGE = String.raw`
  const scopeEl = () => {
    const d = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter(isVisible);
    return d[d.length - 1] || document.body;
  };
  const scope = scopeEl();
  const text = String(scope.innerText || "").toLowerCase();
  const inputs = [...scope.querySelectorAll("input")].filter(isVisible);
  const hint = (i) => [i.name, i.id, i.placeholder, i.getAttribute("aria-label"), i.autocomplete,
    i.labels && i.labels[0] && i.labels[0].innerText].join(" ").toLowerCase();
  const typed = inputs.filter((i) => ["text", "tel", "number", "email", ""].includes(i.getAttribute("type") || ""));
  const codeInput = inputs.filter((i) => i.maxLength === 1).length >= 6 ||
    typed.some((i) => i.autocomplete === "one-time-code" || /code|otp|kode|digit/.test(hint(i))) ||
    (typed.length === 1 && /(enter|masukkan)[^.]{0,30}(code|kode)|confirmation code|login code/.test(text));
  const addContext = /add (a |an )?(new )?(contact|email)|new email|tambah(kan)? (info kontak|email)/.test(text);
  const emailInput = codeInput ? null : (typed.find((i) => i.type === "email" || /email|e-mail|contact/.test(hint(i))) ||
    (addContext && typed.length === 1 ? typed[0] : null));
  const clickOne = (source) => {
    const rx = new RegExp(source, "i");
    const all = [...scope.querySelectorAll('button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"]')]
      .filter(isVisible)
      .filter((el) => rx.test(String(el.innerText || el.getAttribute("aria-label") || "").trim().split("\n")[0].trim()));
    const leaves = all.filter((el) => !all.some((o) => o !== el && el.contains(o)));
    if (leaves.length !== 1 || leaves[0].disabled || leaves[0].getAttribute("aria-disabled") === "true") return false;
    leaves[0].click();
    return true;
  };
`;

const wrap = (body) => `(async function(){ ${DOM_HELPERS}\n${PAGE}\n${body} })()`;

const inspectScript = (oldEmail, newEmail) =>
  wrap(`return {
    captcha: hasCaptcha(),
    password: inputs.some((i) => i.type === "password"),
    codeInput,
    emailInput: Boolean(emailInput),
    emailEmpty: Boolean(emailInput) && !emailInput.value,
    addContext,
    loginContext: /log ?in|sign ?in|continue with email|masuk/.test(text),
    unverified: /unverified|not verified|pending|confirm (your )?email|belum diverifikasi|menunggu/.test(text),
    mentionsOld: text.includes(${JSON.stringify(oldEmail)}),
    mentionsNew: text.includes(${JSON.stringify(newEmail)}),
  };`);

const codeScript = (code) =>
  wrap(`if (!codeInput || hasCaptcha()) return false;
    if (!fillOtpDigits(${JSON.stringify(code)})) return false;
    await new Promise((r) => setTimeout(r, 500));
    clickOne("^(verify|continue|confirm|submit|next|done|log ?in|lanjut(kan)?|verifikasi|konfirmasi|selesai)$");
    return true;`);

const emailScript = (value) =>
  wrap(`if (!emailInput || emailInput.value || hasCaptcha()) return false;
    emailInput.focus();
    setNativeValue(emailInput, ${JSON.stringify(value)});
    await new Promise((r) => setTimeout(r, 500));
    clickOne("^(next|add|add email|continue|save|confirm|log ?in|lanjut(kan)?|tambah(kan)?|simpan)$");
    return true;`);

const navScript = (source) => wrap(`return clickOne(${JSON.stringify(source)});`);

/** Email notifikasi Meta bahwa alamat lama sudah dilepas; dikirim ke alamat baru. */
function isRemovalNotice(item, oldEmail, newEmail, since) {
  if (!item) return false;
  const body = clean(`${item.subject} ${item.text}`);
  if (!clean(item.to).includes(newEmail)) return false;
  if (!/meta|muse|facebook/i.test(item.from || "")) return false;
  if (!body.includes(`${oldEmail} was just removed`)) return false;
  const at = Date.parse(item.date || "");
  return Number.isFinite(at) && at >= since;
}

/** Kode terbaru untuk satu alamat; hanya email Meta/Muse yang memang dikirim ke alamat itu. */
function pickCode(items, { address, minTime, used, preferSubject }) {
  const fit = (items || []).filter((m) => {
    if (!m?.otpCode || used.has(m.otpCode)) return false;
    if (!clean(m.to).includes(address) || !/meta|muse|facebook/i.test(m.from || "")) return false;
    const at = Date.parse(m.date || "");
    return Number.isFinite(at) && at >= minTime;
  });
  return (fit.find((m) => preferSubject.test(m.subject || "")) || fit[0])?.otpCode || "";
}

/**
 * Jalankan sampai selesai, dihentikan, atau habis waktu.
 * deps: evaluate(js), isAlive(), fetchMail(address), inboxReady, onStatus(text), isStopped()
 * Hasil: { done, removed, message }
 */
async function runEmailChange(
  { oldEmail, newEmail, autoDelete, since },
  { evaluate, isAlive, fetchMail, inboxReady, onStatus, isStopped },
  { tickMs = 3000, maxMs = 10 * 60_000, removePause = 1800 } = {}
) {
  const before = clean(oldEmail);
  const after = clean(newEmail);
  const startedAt = Date.now();
  const used = new Set();
  const navClicks = new Map();
  const screenSeen = new Map();
  let addedByCode = false;
  let deleteNote = "";
  let emailFills = 0;

  for (let tick = 0; Date.now() - startedAt < maxMs; tick += 1) {
    if (isStopped()) return { done: false, message: "Dihentikan." };
    if (!isAlive()) return { done: false, message: "Jendela Chrome akun ini sudah ditutup." };

    if (inboxReady && tick % 3 === 0) {
      const mail = await fetchMail(after);
      if ((mail || []).some((m) => isRemovalNotice(m, before, after, since))) {
        return { done: true, removed: true, message: "Meta mengonfirmasi email lama sudah dihapus." };
      }
    }

    const res = await evaluate(inspectScript(before, after));
    const page = res?.ok ? res.value : null;

    if (!page) {
      onStatus("Menunggu halaman Muse/Meta di Chrome akun ini…");
    } else if (page.captcha) {
      onStatus("Ada CAPTCHA. Selesaikan di Chrome, proses lanjut sendiri.");
    } else if (page.password) {
      onStatus("Halaman meminta password. Isi sendiri di Chrome, proses lanjut sendiri.");
    } else if (page.codeInput) {
      const address = page.mentionsNew && !page.mentionsOld ? after : page.mentionsOld && !page.mentionsNew ? before : "";
      if (!address) {
        onStatus("Halaman meminta kode, tetapi alamat tujuannya tidak terbaca. Isi kode sendiri.");
      } else if (!inboxReady) {
        onStatus(`Inbox IMAP belum diatur. Isi kode untuk ${address} sendiri.`);
      } else {
        if (!screenSeen.has(address)) screenSeen.set(address, Date.now());
        const seen = screenSeen.get(address);
        // 30 detik pertama hanya kode yang baru dikirim; sesudahnya boleh kode 10 menit terakhir.
        const minTime = seen - (Date.now() - seen < 30_000 ? 120_000 : 600_000);
        const code = pickCode(await fetchMail(address), {
          address,
          minTime,
          used,
          preferSubject: page.addContext || address === after ? /confirm/i : /log ?in/i,
        });
        if (!code) {
          onStatus(`Menunggu kode untuk ${address}… (bila tidak masuk, klik kirim ulang di Chrome)`);
        } else if ((await evaluate(codeScript(code)))?.value) {
          used.add(code);
          if (address === after) addedByCode = true;
          onStatus(`Kode untuk ${address} diisi otomatis.`);
        }
      }
    } else if (page.emailInput && page.emailEmpty && (page.addContext || page.loginContext) && emailFills < 3) {
      const value = page.addContext ? after : before;
      if ((await evaluate(emailScript(value)))?.value) {
        emailFills += 1;
        screenSeen.clear();
        onStatus(`Email ${value} diisi otomatis.`);
      }
    } else if (page.mentionsNew && (page.mentionsOld || addedByCode) && !page.unverified && !page.emailInput) {
      if (!autoDelete) return { done: true, removed: false, message: "Email baru sudah terpasang di Akun Meta." };
      if (deleteNote) {
        onStatus(deleteNote);
      } else if (page.mentionsOld) {
        onStatus("Email baru terpasang. Menghapus email lama…");
        const out = await removeOldEmail({ oldEmail: before, newEmail: after, evaluate, pause: removePause });
        if (out.ok) return { done: true, removed: true, message: out.message };
        deleteNote = out.message;
        onStatus(deleteNote);
      }
    } else if (!page.mentionsNew && !page.emailInput) {
      let clicked = false;
      for (const source of NAV) {
        if ((navClicks.get(source) || 0) >= 2) continue;
        if ((await evaluate(navScript(source)))?.value) {
          navClicks.set(source, (navClicks.get(source) || 0) + 1);
          clicked = true;
          onStatus("Membuka menu Akun Meta…");
          break;
        }
      }
      if (!clicked) onStatus("Buka Settings → General → Meta Account → Login and security → tambah kontak. Sisanya otomatis.");
    }

    await sleep(tickMs);
  }
  return { done: false, message: "Waktu habis (10 menit). Klik Jalankan Otomatis untuk melanjutkan." };
}

module.exports = { runEmailChange, pickCode, isRemovalNotice };
