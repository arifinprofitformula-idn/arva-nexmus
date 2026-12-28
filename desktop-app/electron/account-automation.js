/**
 * Otomasi aman berbasis Chrome CDP (lewat tunnel VPS masing-masing akun):
 * 1. Priority-1 Restore Login: coba Password + 2FA TOTP lokal dulu (tanpa beban email),
 *    lalu fallback otomatis ke IMAP OTP Catch-All bila dibutuhkan.
 * 2. Redeem +1B Muse Tokens dengan Smart Guard (lewati >48 jam & akun yang sudah 1B+).
 *
 * Catatan keamanan: tidak pernah mencoba melewati CAPTCHA/anti-bot. Jika verifikasi
 * manusia muncul, proses berhenti aman agar pengguna menyelesaikannya di Chrome.
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DOM_HELPERS = `
  const setNativeValue = (el, val) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const isVisible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 4 && r.height > 4 && st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0;
  };
  const hasCaptcha = () => {
    const txt = (document.body?.innerText || "").toLowerCase();
    if (/verify you are human|captcha|turnstile|i'm not a robot|i am not a robot/.test(txt)) return true;
    const iframes = [...document.querySelectorAll("iframe")];
    return iframes.some((f) => /captcha|turnstile|hcaptcha|recaptcha|arkose/i.test((f.src || "") + " " + (f.title || "")));
  };
  const isLoggedInMuse = () => {
    const txt = (document.body?.innerText || "");
    const lower = txt.toLowerCase();
    const hasPw = [...document.querySelectorAll('input[type="password"]')].some(isVisible);
    if (hasPw) return false;
    const onAuthPath = /\\/(login|signin|sign-in|auth|verify|otp)/i.test(location.pathname);
    if (onAuthPath) return false;
    const hasChatUi = Boolean(
      document.querySelector('textarea, [contenteditable="true"], [aria-label*="Message" i], [placeholder*="Message" i]')
    );
    const hasMuseNav = /\\b(chats|invite|connected|scheduled task|settings)\\b/i.test(lower);
    const hasSignInPrompt = /\\b(sign in|log in|continue with email|enter verification code)\\b/i.test(lower);
    return (hasChatUi || hasMuseNav) && !hasSignInPrompt;
  };
  const clickButtonByText = (rx) => {
    const btns = [...document.querySelectorAll('button, [role="button"], a')].filter(isVisible);
    const hit = btns.find((b) => rx.test((b.innerText || b.getAttribute("aria-label") || "").trim()));
    if (hit) { hit.click(); return true; }
    return false;
  };
  const fillOtpDigits = (code) => {
    const digits = String(code || "").replace(/\\D/g, "");
    if (!digits) return false;
    const inputs = [...document.querySelectorAll("input")].filter(isVisible);
    const singleChars = inputs.filter((i) => i.maxLength === 1 || /digit|otp|pin|code/i.test((i.name || "") + " " + (i.autocomplete || "") + " " + (i.ariaLabel || "")));
    if (singleChars.length >= 6) {
      for (let idx = 0; idx < Math.min(digits.length, singleChars.length); idx++) {
        singleChars[idx].focus();
        setNativeValue(singleChars[idx], digits[idx]);
      }
      return true;
    }
    const codeInput = inputs.find((i) =>
      i.autocomplete === "one-time-code" ||
      /code|otp|totp|authenticator|verif|6-digit|token/i.test((i.name || "") + " " + (i.id || "") + " " + (i.placeholder || "") + " " + (i.ariaLabel || ""))
    ) || inputs.find((i) => i.type === "tel" || i.type === "number" || i.type === "text");
    if (!codeInput) return false;
    codeInput.focus();
    setNativeValue(codeInput, digits);
    return true;
  };
`;

function has1BillionTokens(account) {
  if (!account) return false;
  if (account.redeemBonusClaimed) return true;
  const raw = [
    account.usageSummary,
    account.usageText,
    account.tokensLeft,
    account.usage?.summary,
    account.usage?.text,
  ]
    .filter(Boolean)
    .join(" ");
  if (/\b([1-9]\d*(?:\.\d+)?)\s*b(?:illion)?\b/i.test(raw)) return true;
  if (/\b([1-9]\d{3,})\s*m\b/i.test(raw)) return true;
  return false;
}

function isPast48Hours(account) {
  const createdMs = Date.parse(account?.createdAt || "");
  if (!Number.isFinite(createdMs)) return false;
  return Date.now() - createdMs > 48 * 3600 * 1000;
}

async function waitForTabReady(chromeLauncher, accountId, maxMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const res = await chromeLauncher.evalInMuseTab(
      accountId,
      `(function(){ return { ready: document.readyState, href: location.href, len: (document.body?.innerText || "").trim().length }; })()`
    );
    if (res?.ok && res.value?.ready === "complete" && res.value?.len > 0) {
      return res.value;
    }
    await sleep(600);
  }
  return null;
}

/**
 * Priority-1 Restore Login:
 * 1. Buka profil Chrome akun via tunnel VPS-nya.
 * 2. Jika sudah login -> selesai.
 * 3. Prioritas 1: isi Email + Password tersimpan + kode 6-digit 2FA TOTP lokal (tanpa beban inbox email).
 * 4. Prioritas 2 (Fallback): jika butuh kode email, minta OTP lalu baca otomatis dari IMAP Catch-All.
 */
async function restoreAccountLogin(
  account,
  { openChromeForAccount, chromeLauncher, totpHelper, imapOtp, accounts }
) {
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };

  const opened = await openChromeForAccount(account.id);
  if (!opened?.ok) return opened || { ok: false, message: "Gagal membuka Chrome akun ini." };

  await waitForTabReady(chromeLauncher, account.id, 7000);

  const inspectPage = async () =>
    chromeLauncher.evalInMuseTab(
      account.id,
      `(function(){
        ${DOM_HELPERS}
        return {
          captcha: hasCaptcha(),
          loggedIn: isLoggedInMuse(),
          hasPasswordInput: [...document.querySelectorAll('input[type="password"]')].some(isVisible),
          hasEmailInput: [...document.querySelectorAll('input[type="email"], input[name*="email" i], input[placeholder*="email" i]')].some(isVisible),
          href: location.href
        };
      })()`
    );

  let st = await inspectPage();
  if (!st?.ok) return { ok: false, message: st?.message || "Gagal memeriksa halaman Chrome." };
  if (st.value?.captcha) {
    return {
      ok: false,
      stage: "captcha",
      message: "Terdeteksi verifikasi keamanan (CAPTCHA). Selesaikan langsung di jendela Chrome yang terbuka.",
    };
  }
  if (st.value?.loggedIn) {
    if (account.status !== "ready") accounts.updateAccount(account.id, { status: "ready" });
    return { ok: true, method: "already_active", message: `Sesi "${account.label}" sudah aktif di Chrome.` };
  }

  const email = String(account.email || "").trim();
  const password = String(account.accountPassword || "");
  const totpSecret = String(account.totpSecret || "").trim();

  // Langkah awal: jika halaman masih landing/welcome, klik tombol Sign in / Log in
  await chromeLauncher.evalInMuseTab(
    account.id,
    `(function(){
      ${DOM_HELPERS}
      const hasInput = [...document.querySelectorAll('input')].some(isVisible);
      if (!hasInput) clickButtonByText(/^(sign in|log in|masuk|continue with email)$/i);
    })()`
  );
  await sleep(900);

  // ==================== PRIORITAS 1: PASSWORD + 2FA TOTP ====================
  if (password) {
    const pwStep = await chromeLauncher.evalInMuseTab(
      account.id,
      `(async function(){
        ${DOM_HELPERS}
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const emailVal = ${JSON.stringify(email)};
        const passVal = ${JSON.stringify(password)};
        const emailEl = [...document.querySelectorAll('input[type="email"], input[name*="email" i], input[placeholder*="email" i], input[autocomplete="username"]')].find(isVisible);
        if (emailEl && emailVal && !emailEl.value) {
          emailEl.focus();
          setNativeValue(emailEl, emailVal);
        }
        let pwEl = [...document.querySelectorAll('input[type="password"]')].find(isVisible);
        if (!pwEl && emailEl) {
          clickButtonByText(/^(continue|next|lanjut|use password|log in with password|sign in with password)$/i);
          await sleep(1400);
          pwEl = [...document.querySelectorAll('input[type="password"]')].find(isVisible);
          if (!pwEl) {
            clickButtonByText(/password/i);
            await sleep(900);
            pwEl = [...document.querySelectorAll('input[type="password"]')].find(isVisible);
          }
        }
        if (!pwEl) return { filledPassword: false, captcha: hasCaptcha() };
        pwEl.focus();
        setNativeValue(pwEl, passVal);
        const submitted = clickButtonByText(/^(log in|sign in|continue|masuk|submit|next)$/i);
        if (!submitted) {
          pwEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
        }
        return { filledPassword: true, captcha: hasCaptcha() };
      })()`
    );

    if (pwStep?.value?.captcha) {
      return {
        ok: false,
        stage: "captcha",
        message: "Terdeteksi CAPTCHA saat login. Selesaikan langsung di jendela Chrome.",
      };
    }

    if (pwStep?.value?.filledPassword) {
      await sleep(2400);
      st = await inspectPage();
      if (st?.value?.captcha) {
        return {
          ok: false,
          stage: "captcha",
          message: "Terdeteksi CAPTCHA setelah kirim password. Selesaikan langsung di Chrome.",
        };
      }
      if (st?.value?.loggedIn) {
        accounts.updateAccount(account.id, { status: "ready" });
        return {
          ok: true,
          method: "password",
          message: `Login "${account.label}" dipulihkan lewat Password tersimpan (tanpa OTP email).`,
        };
      }

      // Cek apakah diminta kode 2FA Authenticator
      if (totpSecret) {
        const totp = totpHelper.generateTotp(totpSecret);
        if (totp?.ok && totp.code) {
          const totpStep = await chromeLauncher.evalInMuseTab(
            account.id,
            `(function(){
              ${DOM_HELPERS}
              const ok = fillOtpDigits(${JSON.stringify(totp.code)});
              if (ok) clickButtonByText(/^(verify|continue|confirm|submit|log in|sign in|next)$/i);
              return { filledTotp: ok, captcha: hasCaptcha() };
            })()`
          );
          if (totpStep?.value?.filledTotp) {
            await sleep(2600);
            st = await inspectPage();
            if (st?.value?.loggedIn) {
              accounts.updateAccount(account.id, { status: "ready" });
              return {
                ok: true,
                method: "pw_2fa",
                message: `Login "${account.label}" dipulihkan lewat Priority-1 (Password + 2FA TOTP).`,
              };
            }
          }
        }
      }
    }
  }

  // ==================== PRIORITAS 2: FALLBACK IMAP OTP ====================
  const imapCfg = imapOtp.getSafeConfig();
  if (!email || !(imapCfg?.host && imapCfg?.user && imapCfg?.hasPassword)) {
    return {
      ok: false,
      stage: "manual",
      message: !password
        ? `Chrome "${account.label}" sudah dibuka. Simpan Password/2FA di Edit Akun atau aktifkan IMAP Catch-All untuk pulihkan otomatis.`
        : `Password dicoba tetapi sesi belum masuk penuh. Selesaikan di Chrome atau aktifkan IMAP Catch-All untuk fallback OTP.`,
    };
  }

  const reqStartMs = Date.now() - 120_000;
  // Jika masih di kolom email, isi & kirim permintaan kode OTP
  await chromeLauncher.evalInMuseTab(
    account.id,
    `(function(){
      ${DOM_HELPERS}
      const emailEl = [...document.querySelectorAll('input[type="email"], input[name*="email" i], input[placeholder*="email" i]')].find(isVisible);
      if (emailEl) {
        emailEl.focus();
        setNativeValue(emailEl, ${JSON.stringify(email)});
        clickButtonByText(/^(continue|send code|next|email code|sign in|log in)$/i);
      } else {
        clickButtonByText(/^(send code|email code|use email|resend)$/i);
      }
    })()`
  );

  let matchedOtp = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await sleep(3500);
    const fetched = await imapOtp.fetchRecentOtps({ emailFilter: email, limit: 6 });
    const list = Array.isArray(fetched?.items) ? fetched.items : [];
    const fresh = list.find((item) => {
      if (!item?.otpCode) return false;
      const t = Date.parse(item.date || "");
      return !Number.isFinite(t) || t >= reqStartMs;
    });
    if (fresh) {
      matchedOtp = fresh.otpCode;
      break;
    }
  }

  if (!matchedOtp) {
    return {
      ok: false,
      stage: "otp_timeout",
      message: `Kode OTP email untuk "${email}" belum masuk ke IMAP Catch-All. Coba cek di menu Inbox OTP.`,
    };
  }

  const otpFill = await chromeLauncher.evalInMuseTab(
    account.id,
    `(function(){
      ${DOM_HELPERS}
      if (hasCaptcha()) return { captcha: true };
      const ok = fillOtpDigits(${JSON.stringify(matchedOtp)});
      if (ok) clickButtonByText(/^(verify|continue|confirm|submit|log in|sign in|next)$/i);
      return { filled: ok, captcha: false };
    })()`
  );
  if (otpFill?.value?.captcha) {
    return { ok: false, stage: "captcha", message: "Terdeteksi CAPTCHA. Selesaikan langsung di jendela Chrome." };
  }

  await sleep(2600);
  st = await inspectPage();
  if (st?.value?.loggedIn) {
    accounts.updateAccount(account.id, { status: "ready" });
    return {
      ok: true,
      method: "imap_otp",
      code: matchedOtp,
      message: `Login "${account.label}" dipulihkan lewat fallback IMAP OTP (${matchedOtp}).`,
    };
  }

  return {
    ok: false,
    stage: "manual_check",
    message: `Kode OTP (${matchedOtp}) sudah diisi di Chrome "${account.label}". Periksa jendela Chrome untuk menyelesaikan masuk.`,
  };
}

/**
 * Redeem +1B Muse Tokens untuk 1 akun lewat profil Chrome + tunnel VPS-nya,
 * dengan Smart Guard 48 jam dan guard akun yang sudah memiliki 1B+ token.
 */
async function redeemInviteCodeForAccount(
  account,
  rawCode,
  { openChromeForAccount, chromeLauncher, accounts, skipIfAlready1B = true, skipIfExpired48h = true }
) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!account) return { ok: false, reason: "not_found", message: "Akun tidak ditemukan." };
  if (!code || code.length < 4) return { ok: false, reason: "invalid_code", message: "Kode referral tidak valid." };

  if (skipIfExpired48h && isPast48Hours(account)) {
    return {
      ok: false,
      skipped: true,
      reason: "expired_48h",
      code,
      message: `Dilewati: masa redeem 48 jam "${account.label}" sudah lewat.`,
    };
  }
  if (skipIfAlready1B && has1BillionTokens(account)) {
    return {
      ok: false,
      skipped: true,
      reason: "already_1b",
      code,
      message: `Dilewati: "${account.label}" sudah tercatat memiliki bonus 1B+ token.`,
    };
  }

  const opened = await openChromeForAccount(account.id);
  if (!opened?.ok) {
    return {
      ok: false,
      reason: "chrome_failed",
      code,
      message: opened?.message || `Gagal membuka Chrome untuk "${account.label}".`,
    };
  }

  await waitForTabReady(chromeLauncher, account.id, 7000);

  const run = await chromeLauncher.evalInMuseTab(
    account.id,
    `(async function(){
      ${DOM_HELPERS}
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const codeVal = ${JSON.stringify(code)};

      if (hasCaptcha()) return { status: "captcha", detail: "Terdeteksi verifikasi keamanan (CAPTCHA)." };
      if (!isLoggedInMuse()) return { status: "not_logged_in", detail: "Akun belum login di Chrome." };

      const findRedeemInput = () => {
        const inputs = [...document.querySelectorAll("input")].filter(isVisible);
        return inputs.find((i) =>
          /redeem|referral|invite|promo|code/i.test(
            (i.placeholder || "") + " " + (i.name || "") + " " + (i.id || "") + " " + (i.ariaLabel || "")
          )
        );
      };

      let inputEl = findRedeemInput();
      if (!inputEl) {
        // Buka Settings (ikon/tombol Settings di sidebar/header)
        const openedSettings =
          clickButtonByText(/^(settings|pengaturan|account|billing|redeem|referral)$/i) ||
          (() => {
            const candidates = [...document.querySelectorAll('button, [role="button"], a')].filter(isVisible);
            const gear = candidates.find((el) => /settings|pengaturan/i.test((el.getAttribute("aria-label") || "") + " " + (el.title || "")));
            if (gear) { gear.click(); return true; }
            return false;
          })();
        if (openedSettings) await sleep(1200);
        inputEl = findRedeemInput();
        if (!inputEl) {
          clickButtonByText(/redeem|referral|invite code|claim/i);
          await sleep(1000);
          inputEl = findRedeemInput();
        }
      }

      if (!inputEl) {
        return {
          status: "input_not_found",
          detail: "Kolom Redeem di Settings tidak ditemukan otomatis. Buka Settings di Chrome akun ini lalu tempel kode.",
        };
      }

      inputEl.focus();
      setNativeValue(inputEl, codeVal);
      await sleep(300);

      const scope = inputEl.closest("form, section, [role='dialog'], div") || document;
      const submitBtn = [...scope.querySelectorAll('button, [role="button"]')].filter(isVisible).find((b) =>
        /^(redeem|apply|claim|submit|tukar|gunakan|confirm)$/i.test((b.innerText || "").trim())
      );
      if (submitBtn) submitBtn.click();
      else inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));

      await sleep(2500);
      const bodyText = (document.body?.innerText || "").slice(-1600);
      if (/1\\s*billion|redeemed|bonus.*added|tokens?\\s*added|successfully\\s*applied|berhasil/i.test(bodyText)) {
        return { status: "redeemed", detail: "Berhasil redeem +1B token." };
      }
      if (/already\\s*redeem|already\\s*used|sudah\\s*digunakan|sudah\\s*diklaim/i.test(bodyText)) {
        return { status: "already_redeemed", detail: "Akun ini sudah pernah redeem kode sebelumnya." };
      }
      if (/48\\s*hours?|expired|window\\s*passed|kadaluarsa/i.test(bodyText)) {
        return { status: "expired_48h", detail: "Masa 48 jam redeem akun ini sudah lewat." };
      }
      if (/invalid|not\\s*found|no\\s*uses\\s*left|limit\\s*reached|tidak\\s*valid/i.test(bodyText)) {
        return { status: "invalid_or_exhausted", detail: "Kode tidak valid atau kuota kode sudah habis." };
      }
      return { status: "submitted", detail: "Kode sudah dikirim ke Muse. Periksa notifikasi di jendela Chrome." };
    })()`
  );

  if (!run?.ok) {
    return { ok: false, reason: "eval_error", code, message: run?.message || "Gagal menjalankan redeem di Chrome." };
  }

  const st = run.value?.status || "unknown";
  const detail = run.value?.detail || "";

  if (st === "redeemed" || st === "already_redeemed") {
    accounts.updateAccount(account.id, {
      redeemBonusClaimed: true,
      redeemBonusCode: code,
      redeemBonusAt: new Date().toISOString(),
    });
    return {
      ok: st === "redeemed",
      skipped: st === "already_redeemed",
      reason: st,
      code,
      message: `${account.label}: ${detail}`,
    };
  }

  if (st === "submitted") {
    return { ok: true, reason: "submitted", code, message: `${account.label}: ${detail}` };
  }

  return {
    ok: false,
    skipped: st === "expired_48h",
    reason: st,
    code,
    message: `${account.label}: ${detail || "Redeem belum berhasil."}`,
  };
}

module.exports = {
  DOM_HELPERS,
  restoreAccountLogin,
  redeemInviteCodeForAccount,
  has1BillionTokens,
  isPast48Hours,
};
