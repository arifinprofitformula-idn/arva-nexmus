/**
 * Native Guided Signup Wizard Engine for Arva Nexmus Desktop.
 *
 * Drives the isolated Muse BrowserWindow (routed through active VPS SOCKS5 proxy)
 * in the background while presenting a clean step-by-step native UI:
 *   1. Email / Mobile ("Log in or create an account")
 *   2. 6-Digit Security Code ("Enter your code...")
 *   3. Identity ("Finish creating your account": First name, Last name, Birthday)
 *   4. Live Ready (Chat composer detected -> auto-marks account ready for NexPool)
 *
 * Safety: Never attempts to solve/bypass CAPTCHA. If a CAPTCHA/human check appears,
 * immediately reveals the real browser window so the user can complete it directly.
 */

const museWindow = require("./muse-window");
const proxy = require("./proxy-core");
const accounts = require("./accounts-store");
const cardly = require("./cardly-client");

const activeSessions = new Map(); // accountId -> { timer, lastJson, email, browserVisible }
let stateEmitter = () => {};

function setStateEmitter(fn) {
  if (typeof fn === "function") stateEmitter = fn;
}

function getMuseWindowForAccount(accountId) {
  return museWindow.getOpenWindow(accountId);
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function trustedTypeIntoSelector(win, selector, text) {
  if (!win || win.isDestroyed()) throw new Error("Jendela pendaftaran sudah ditutup.");
  const wc = win.webContents;
  const ok = await wc.executeJavaScript(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.focus();
    el.click();
    if (typeof el.select === "function") {
      try { el.select(); } catch {}
    }
    return true;
  })()`, true);
  if (!ok) throw new Error(`Kolom input tidak ditemukan di halaman Muse (${selector}).`);
  await sleep(60);

  // Clear existing value cleanly via trusted Ctrl+A + Backspace
  wc.sendInputEvent({ type: "keyDown", keyCode: "A", modifiers: ["control"] });
  wc.sendInputEvent({ type: "keyUp", keyCode: "A", modifiers: ["control"] });
  wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" });
  wc.sendInputEvent({ type: "keyUp", keyCode: "Backspace" });
  await sleep(40);

  await wc.insertText(String(text || ""));
  await sleep(80);
}

async function clickButtonByText(win, regexSource, opts = {}) {
  if (!win || win.isDestroyed()) throw new Error("Jendela pendaftaran sudah ditutup.");
  const wc = win.webContents;
  const clicked = await wc.executeJavaScript(`(() => {
    const re = new RegExp(${JSON.stringify(regexSource)}, "i");
    const isVisible = (el) => {
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    };
    const list = Array.from(document.querySelectorAll(${JSON.stringify(opts.selector || "button, [role='button']")}));
    const btn = list.find((el) => {
      if (!isVisible(el)) return false;
      if (${opts.requireEnabled ? "true" : "false"} && (el.disabled || el.getAttribute("aria-disabled") === "true")) return false;
      const txt = String(el.innerText || el.getAttribute("aria-label") || "").trim();
      return re.test(txt);
    });
    if (!btn) return { ok: false };
    btn.scrollIntoView({ block: "center" });
    btn.click();
    return { ok: true, text: String(btn.innerText || "").trim() };
  })()`, true);
  return clicked;
}

async function probeWizardState(win) {
  if (!win || win.isDestroyed()) return { step: "closed", message: "Jendela pendaftaran ditutup." };
  const wc = win.webContents;
  if (!wc || wc.isDestroyed()) return { step: "closed", message: "Jendela pendaftaran ditutup." };
  const url = String(wc.getURL() || "").trim();
  if (!url || url.startsWith("data:") || url.startsWith("about:")) {
    return { step: "loading", message: "Membuka halaman pendaftaran Muse melalui VPS…" };
  }

  try {
    const snap = await wc.executeJavaScript(`(() => {
      const isVisible = (el) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
        if (el.offsetParent === null && st.position !== "fixed" && st.position !== "sticky") return false;
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) return true;
        return document.visibilityState === "hidden";
      };
      const clean = (s, max = 180) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, max);

      const headings = Array.from(document.querySelectorAll("h1, h2, h3, [role='heading']"))
        .filter(isVisible)
        .map((el) => clean(el.innerText, 120))
        .filter(Boolean);

      const hasCaptcha = Boolean(
        document.querySelector('iframe[src*="turnstile"], iframe[src*="recaptcha"], iframe[src*="hcaptcha"], [class*="captcha" i]')
      );

      const visibleButtons = Array.from(document.querySelectorAll("button"))
        .filter(isVisible)
        .map((b) => ({
          text: clean(b.innerText, 60),
          type: b.getAttribute("type") || "",
          disabled: Boolean(b.disabled),
        }));

      const submittingBtn = visibleButtons.find((b) =>
        /(sending code|creating account|confirming|verifying|loading)/i.test(b.text)
      );

      // Detect error dialog (e.g. "Something went wrong")
      const errorHeading = headings.find((h) => /(something went wrong|error|failed|unable|limit|try again|invalid)/i.test(h));
      let errorDetail = "";
      if (errorHeading) {
        const dlg = document.querySelector('[role="dialog"], [aria-modal="true"]');
        errorDetail = dlg ? clean(dlg.innerText, 240) : errorHeading;
      }

      // Check inline validation / alert error
      const alertEl = Array.from(document.querySelectorAll('[role="alert"], [aria-live="assertive"]')).find(isVisible);
      const inlineError = alertEl ? clean(alertEl.innerText, 180) : "";

      const hasEmailInput = Boolean(
        Array.from(document.querySelectorAll('input[aria-label="Mobile number or email"], input[placeholder*="email" i], input[inputmode="email"]')).find(isVisible)
      );
      const hasOtpInput = Boolean(
        Array.from(document.querySelectorAll('input[aria-label*="security code" i], input[autocomplete="one-time-code"], input[inputmode="numeric"]')).find(isVisible)
      );
      const hasFirstName = Boolean(
        Array.from(document.querySelectorAll('input[aria-label="First name"], input[autocomplete="given-name"]')).find(isVisible)
      );
      const hasLastName = Boolean(
        Array.from(document.querySelectorAll('input[aria-label="Last name"], input[autocomplete="family-name"]')).find(isVisible)
      );

      // Detect standalone "What's your birthday?" screen (Month / Day / Year + Confirm)
      const hasBirthdayHeading = headings.some((h) => /what['’]s your birthday|your birthday|date of birth|tanggal lahir/i.test(h));
      const dropdownEls = Array.from(document.querySelectorAll('select, button, [role="combobox"]')).filter(isVisible);
      const hasMonthField = dropdownEls.some((el) => /\b(month|january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(String(el.getAttribute("aria-label") || el.innerText || "")));
      const hasDayField = dropdownEls.some((el) => /\bday\b/i.test(String(el.getAttribute("aria-label") || el.innerText || "")));
      const hasYearField = dropdownEls.some((el) => /\byear\b/i.test(String(el.getAttribute("aria-label") || el.innerText || "")));
      const hasBirthdayOnly = Boolean(!hasFirstName && !hasLastName && (hasBirthdayHeading || (hasMonthField && hasDayField && hasYearField)));

      // Detect "Continue with your Meta Account" screen
      const bodyTextSample = clean(document.body?.innerText || "", 600);
      const hasMetaContinueHeading =
        headings.some((h) => /continue with your meta account|use muse with your existing account/i.test(h)) ||
        /we found a meta account associated with your info/i.test(bodyTextSample);
      const hasContinueBtn = visibleButtons.some((b) => /^continue$/i.test(b.text));
      const hasCreateNewBtn = Array.from(document.querySelectorAll("button, a, [role='button']"))
        .filter(isVisible)
        .some((el) => /create new account/i.test(clean(el.innerText, 60)));
      const hasMetaContinue = Boolean(hasMetaContinueHeading && hasContinueBtn && !hasEmailInput && !hasOtpInput && !hasFirstName);
      let metaAccountInfo = "";
      if (hasMetaContinue) {
        const emailMatch = bodyTextSample.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        metaAccountInfo = emailMatch ? emailMatch[0] : "";
      }

      // Detect "Confirm your age" verification screen (Video selfie / Upload ID / Credit card / IG / FB)
      const hasAgeConfirm = Boolean(
        headings.some((h) => /confirm your age|verify your age/i.test(h)) ||
        /take a video selfie|upload id photos|choose a secure way to confirm your age/i.test(bodyTextSample)
      );

      // Detect "Get started with Muse" onboarding/terms welcome screen (single Continue button before live chat)
      const hasMuseWelcomeHeading =
        headings.some((h) => /get started with muse|welcome to muse/i.test(h)) ||
        (/your personal ai agent/i.test(bodyTextSample) && /you['’]re in control|agree to the muse terms/i.test(bodyTextSample));
      const hasMuseWelcome = Boolean(
        hasMuseWelcomeHeading &&
        hasContinueBtn &&
        !hasEmailInput &&
        !hasOtpInput &&
        !hasFirstName &&
        !hasLastName &&
        !hasBirthdayOnly &&
        !hasMetaContinue &&
        !hasAgeConfirm
      );

      // Live chat composer detection (same logic as muse-window live status)
      const composerCandidates = Array.from(document.querySelectorAll(
        'textarea, [contenteditable="true"], [role="textbox"], input[type="text"], input:not([type])'
      ));
      const hasChatComposer = composerCandidates.some((el) => {
        if (!isVisible(el)) return false;
        const tag = el.tagName.toLowerCase();
        const type = String(el.getAttribute("type") || "").toLowerCase();
        if (type === "password" || type === "email" || type === "search" || type === "tel") return false;
        const ph = String(el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").toLowerCase();
        if (/email|password|mobile|security code|first name|last name|phone|otp|code|search/i.test(ph)) return false;
        if (tag === "textarea" || el.getAttribute("contenteditable") === "true" || el.getAttribute("role") === "textbox") return true;
        return /message|pesan|ketik|type|chat|ask|tanya|prompt/i.test(ph);
      });

      return {
        headings,
        hasCaptcha,
        submittingText: submittingBtn ? submittingBtn.text : "",
        errorHeading: errorHeading || "",
        errorDetail,
        inlineError,
        hasEmailInput,
        hasOtpInput,
        hasFirstName,
        hasLastName,
        hasBirthdayOnly,
        hasMetaContinue,
        hasCreateNewBtn,
        metaAccountInfo,
        hasAgeConfirm,
        hasMuseWelcome,
        hasChatComposer,
      };
    })()`, true);

    if (!snap) return { step: "loading", message: "Memuat halaman Muse…" };

    if (snap.hasCaptcha) {
      return {
        step: "captcha",
        message: "Muse meminta verifikasi manusia (CAPTCHA). Selesaikan langsung pada jendela browser yang ditampilkan.",
      };
    }

    if (snap.hasAgeConfirm) {
      return {
        step: "age_confirm",
        message: "Meta meminta verifikasi usia (Video Selfie, Foto ID, Kartu Kredit, atau tautkan Instagram/Facebook). Selesaikan langsung pada jendela Muse yang ditampilkan.",
      };
    }

    if (snap.hasMuseWelcome) {
      return {
        step: "muse_welcome",
        message: "Menyelesaikan layar sambutan Muse secara otomatis…",
      };
    }

    if (snap.hasChatComposer && !snap.hasEmailInput && !snap.hasOtpInput && !snap.hasFirstName && !snap.hasBirthdayOnly && !snap.hasMetaContinue) {
      return {
        step: "ready",
        message: "Akun Muse berhasil terdaftar dan sudah live! Siap digunakan di NexPool.",
      };
    }

    if (snap.errorHeading) {
      return {
        step: "error_modal",
        errorTitle: snap.errorHeading,
        errorDetail: snap.errorDetail || snap.errorHeading,
        underlyingStep: snap.hasFirstName ? "identity" : snap.hasBirthdayOnly ? "birthday" : snap.hasMetaContinue ? "meta_continue" : snap.hasOtpInput ? "otp" : "email",
      };
    }

    if (snap.submittingText) {
      return {
        step: "submitting",
        message: /sending/i.test(snap.submittingText)
          ? "Mengirim kode verifikasi ke email Anda…"
          : /creating/i.test(snap.submittingText)
            ? "Membuat akun Muse Anda…"
            : "Memproses ke server Muse…",
      };
    }

    if (snap.hasMetaContinue) {
      return {
        step: "meta_continue",
        metaAccountInfo: snap.metaAccountInfo || "",
        hasCreateNew: Boolean(snap.hasCreateNewBtn),
        inlineError: snap.inlineError || "",
        message: "Meta menemukan akun yang terhubung dengan email Anda. Pilih lanjutkan dengan akun tersebut atau buat akun baru.",
      };
    }

    if (snap.hasFirstName || snap.hasLastName) {
      return {
        step: "identity",
        inlineError: snap.inlineError || "",
        message: "Lengkapi nama dan tanggal lahir untuk menyelesaikan pembuatan akun Muse.",
      };
    }

    if (snap.hasBirthdayOnly) {
      return {
        step: "birthday",
        inlineError: snap.inlineError || "",
        message: "Masukkan tanggal lahir Anda untuk menyelesaikan pembuatan akun Muse.",
      };
    }

    if (snap.hasOtpInput) {
      return {
        step: "otp",
        inlineError: snap.inlineError || "",
        message: "Masukkan kode verifikasi 6 digit yang dikirim ke email Anda.",
      };
    }

    if (snap.hasEmailInput) {
      return {
        step: "email",
        inlineError: snap.inlineError || "",
        message: "Masukkan alamat email yang ingin didaftarkan ke Muse.",
      };
    }

    return {
      step: "loading",
      message: "Menyiapkan formulir pendaftaran Muse…",
    };
  } catch {
    return { step: "loading", message: "Menyinkronkan halaman Muse…" };
  }
}

function stopSession(accountId, { closeIfHidden = false } = {}) {
  const sess = activeSessions.get(accountId);
  if (sess?.timer) clearInterval(sess.timer);
  activeSessions.delete(accountId);
  if (closeIfHidden && sess && !sess.browserVisible) {
    museWindow.closeMuseForAccount(accountId, 0);
  }
}

async function startWizard(accountId, { onAccountUpdated } = {}) {
  if (!proxy.isConnected()) {
    return { ok: false, message: "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu sebelum mendaftar akun Muse." };
  }
  const relayMsg = await proxy.verifyRelayReady();
  if (relayMsg) return { ok: false, message: relayMsg };
  const leakMsg = await proxy.assertMuseLeakGuard();
  if (leakMsg) return { ok: false, message: leakMsg };

  const account = accounts.listAccounts().find((a) => a.id === accountId);
  if (!account) return { ok: false, message: "Akun tidak ditemukan." };

  stopSession(accountId);

  if (account.status === "draft") {
    accounts.updateAccount(accountId, {
      status: "registering",
      statusSource: "auto",
      statusReason: "Proses pendaftaran Muse sedang berjalan",
      statusVerifiedAt: new Date().toISOString(),
    });
    if (typeof onAccountUpdated === "function") onAccountUpdated({ accountId, status: "registering" });
  }

  const profile = proxy.loadProfile();
  const portalUrl = proxy.normalizeMusePortalUrl(profile.museSignupUrl);

  const sess = {
    timer: null,
    lastJson: "",
    email: account.email || "",
    browserVisible: false,
    loadingSince: Date.now(),
  };
  activeSessions.set(accountId, sess);

  const emit = (payload) => {
    const full = {
      accountId,
      accountLabel: account.label,
      email: sess.email,
      browserVisible: sess.browserVisible,
      ...payload,
    };
    const json = JSON.stringify(full);
    if (sess.lastJson === json) return;
    sess.lastJson = json;
    stateEmitter(full);
  };

  emit({ step: "loading", message: "Membuka sesi pendaftaran terisolasi melalui VPS…" });

  const pollOnce = async () => {
    const win = getMuseWindowForAccount(accountId);
    if (!win || win.isDestroyed()) return;
    const st = await probeWizardState(win);
    if (st.step === "muse_welcome") {
      sess.loadingSince = Date.now();
      const now = Date.now();
      if (!sess.lastWelcomeClickAt || now - sess.lastWelcomeClickAt > 2500) {
        sess.lastWelcomeClickAt = now;
        try {
          await win.webContents.executeJavaScript(`(() => {
            const isVisible = (el) => {
              if (!el) return false;
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
            };
            const btn = Array.from(document.querySelectorAll("button, [role='button']"))
              .filter(isVisible)
              .find((el) => /^continue$/i.test(String(el.innerText || el.textContent || "").trim()));
            if (btn && !btn.disabled) {
              btn.click();
              return true;
            }
            return false;
          })()`, true);
        } catch {}
      }
      emit({ step: "loading", message: "Menyelesaikan layar sambutan Muse secara otomatis…" });
      return;
    }
    if (st.step === "loading") {
      if (!sess.loadingSince) sess.loadingSince = Date.now();
      if (Date.now() - sess.loadingSince > 15000) {
        st.loadingSlow = true;
      }
    } else {
      sess.loadingSince = 0;
    }
    // Auto-reveal browser on CAPTCHA, or on age_confirm ONLY when Cardly is not configured
    const shouldAutoRevealAge = st.step === "age_confirm" && !cardly.getPublicConfig().configured;
    if ((st.step === "captcha" || shouldAutoRevealAge) && !sess.browserVisible) {
      try {
        win.show();
        win.focus();
        sess.browserVisible = true;
      } catch {}
    }
    if (st.step === "ready") {
      accounts.updateAccount(accountId, {
        ...(sess.email ? { email: sess.email } : {}),
        status: "ready",
        statusSource: "auto",
        statusReason: "Terdeteksi live & siap dipakai di Muse",
        statusVerifiedAt: new Date().toISOString(),
      });
      if (typeof onAccountUpdated === "function") {
        onAccountUpdated({ accountId, status: "ready", statusChanged: true });
      }
      stopSession(accountId);
    }
    emit(st);
  };

  // Start polling immediately so the wizard transitions the moment muse.ai renders (never blocked by 90s loadMainUrl)
  sess.timer = setInterval(() => {
    void pollOnce();
  }, 800);

  const existingWin = getMuseWindowForAccount(accountId);
  const existingUrl = existingWin ? String(existingWin.webContents.getURL() || "") : "";
  const alreadyOnMuse = /^https:\/\/([a-z0-9-]+\.)*muse\.ai\b/i.test(existingUrl);
  if (existingWin && !existingWin.isDestroyed()) {
    try { existingWin.hide(); } catch {}
    sess.browserVisible = false;
  }

  // Launch/reuse window in background without blocking the IPC return or the poll loop
  void museWindow
    .openMuseWindow({
      account,
      portalUrl,
      hideWindow: true,
      reuseWithoutReload: alreadyOnMuse,
    })
    .then((opened) => {
      if (!activeSessions.has(accountId)) return;
      if (!opened?.ok) {
        stopSession(accountId);
        emit({ step: "fatal", message: opened?.message || "Gagal membuka sesi pendaftaran Muse." });
        return;
      }
      void pollOnce();
    })
    .catch((err) => {
      if (!activeSessions.has(accountId)) return;
      stopSession(accountId);
      emit({ step: "fatal", message: String(err?.message || err || "Gagal membuka sesi pendaftaran Muse.") });
    });

  if (alreadyOnMuse) {
    void pollOnce();
  }

  return { ok: true, accountId, accountLabel: account.label, email: account.email || "" };
}

async function submitEmail({ accountId, email }) {
  const cleanEmail = String(email || "").trim();
  if (!cleanEmail) return { ok: false, message: "Masukkan alamat email terlebih dahulu." };
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Sesi pendaftaran tidak aktif." };

  const sess = activeSessions.get(accountId);
  if (sess) sess.email = cleanEmail;
  accounts.updateAccount(accountId, { email: cleanEmail });

  try {
    await trustedTypeIntoSelector(
      win,
      'input[aria-label="Mobile number or email"], input[placeholder*="email" i], input[inputmode="email"]',
      cleanEmail
    );
    await sleep(220);
    const clicked = await clickButtonByText(win, "^continue$", { selector: 'button[type="submit"], button' });
    if (!clicked?.ok) {
      // Fallback: press Enter
      win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Return" });
      win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Return" });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}

async function submitOtp({ accountId, code }) {
  const cleanCode = String(code || "").replace(/\s+/g, "").trim();
  if (!cleanCode) return { ok: false, message: "Masukkan kode verifikasi 6 digit." };
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Sesi pendaftaran tidak aktif." };

  try {
    await trustedTypeIntoSelector(
      win,
      'input[aria-label*="security code" i], input[autocomplete="one-time-code"], input[inputmode="numeric"]',
      cleanCode
    );
    await sleep(300);
    const clicked = await clickButtonByText(win, "^confirm$", { selector: 'button[type="submit"], button', requireEnabled: true });
    if (!clicked?.ok) {
      win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Return" });
      win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Return" });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}

async function selectCustomDropdownOption(win, labelName, valueMatcherRegex, optionText) {
  const wc = win.webContents;
  const targetVal = String(optionText || "").trim();

  // First try native <select> element if Meta renders native selects
  const setNative = await wc.executeJavaScript(`(() => {
    const labelRe = new RegExp(${JSON.stringify("\\b" + labelName + "\\b")}, "i");
    const valRe = new RegExp(${JSON.stringify(valueMatcherRegex)}, "i");
    const target = ${JSON.stringify(targetVal.toLowerCase())};
    const isVisible = (el) => {
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    };
    const selects = Array.from(document.querySelectorAll("select")).filter(isVisible);
    const sel = selects.find((s) => {
      const meta = [s.getAttribute("aria-label"), s.name, s.id, s.closest("label")?.innerText, s.parentElement?.innerText].join(" ");
      if (labelRe.test(meta)) return true;
      return Array.from(s.options).some((o) => valRe.test(String(o.text || o.value || "").trim()));
    });
    if (!sel) return false;
    const opt = Array.from(sel.options).find((o) => {
      const t = String(o.text || "").trim().toLowerCase();
      const v = String(o.value || "").trim().toLowerCase();
      return t === target || v === target || (target.length > 3 && t.startsWith(target.slice(0, 3)));
    });
    if (!opt) return false;
    sel.focus();
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
    if (nativeSetter) nativeSetter.call(sel, opt.value);
    else sel.value = opt.value;
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`, true);
  if (setNative) {
    await sleep(120);
    return true;
  }

  // Otherwise drive custom Meta combobox / button dropdown (handles "Month\nDecember", "Day\n19", "Year\n2026")
  const opened = await wc.executeJavaScript(`(() => {
    const labelRe = new RegExp(${JSON.stringify("\\b" + labelName + "\\b")}, "i");
    const valRe = new RegExp(${JSON.stringify(valueMatcherRegex)}, "i");
    const isVisible = (el) => {
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    };
    const triggers = Array.from(document.querySelectorAll('button, [role="combobox"], [role="button"]')).filter(isVisible);
    const btn =
      triggers.find((b) => labelRe.test(String(b.getAttribute("aria-label") || b.innerText || ""))) ||
      triggers.find((b) => {
        const lines = String(b.innerText || "").split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
        return lines.some((ln) => valRe.test(ln));
      });
    if (!btn) return false;
    btn.scrollIntoView({ block: "center" });
    btn.click();
    return true;
  })()`, true);
  if (!opened) return false;
  await sleep(220);

  const picked = await wc.executeJavaScript(`(() => {
    const target = ${JSON.stringify(targetVal.toLowerCase())};
    const isVisible = (el) => {
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    };
    const candidates = Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], [role="listbox"] button, [role="menu"] button, li, button'));
    const match = candidates.find((el) => {
      if (!isVisible(el)) return false;
      const t = String(el.innerText || "").trim().toLowerCase();
      return t === target;
    });
    if (!match) return false;
    match.scrollIntoView({ block: "center" });
    match.click();
    return true;
  })()`, true);
  await sleep(140);
  return Boolean(picked);
}

async function submitIdentity({ accountId, firstName, lastName, month, day, year, birthdayOnly = false }) {
  const fn = String(firstName || "").trim();
  const ln = String(lastName || "").trim();
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Sesi pendaftaran tidak aktif." };

  try {
    const hasNameInputs = !birthdayOnly && await win.webContents.executeJavaScript(`(() => {
      return Boolean(document.querySelector('input[aria-label="First name"], input[autocomplete="given-name"]'));
    })()`, true);

    if (hasNameInputs) {
      if (!fn || !ln) return { ok: false, message: "Nama depan dan nama belakang wajib diisi." };
      await trustedTypeIntoSelector(win, 'input[aria-label="First name"], input[autocomplete="given-name"]', fn);
      await trustedTypeIntoSelector(win, 'input[aria-label="Last name"], input[autocomplete="family-name"]', ln);
    }

    const monthRe = "^(January|February|March|April|May|June|July|August|September|October|November|December)$";
    const dayRe = "^([1-9]|[12][0-9]|3[01])$";
    const yearRe = "^(19|20)\\d{2}$";

    if (month) await selectCustomDropdownOption(win, "Month", monthRe, month);
    if (day) await selectCustomDropdownOption(win, "Day", dayRe, String(day));
    if (year) await selectCustomDropdownOption(win, "Year", yearRe, String(year));

    await sleep(250);
    const clicked = await clickButtonByText(win, "^(confirm|continue|next)$", { selector: 'button[type="submit"], button', requireEnabled: true });
    if (!clicked?.ok) {
      return { ok: false, message: "Tombol Confirm belum aktif. Pastikan tanggal lahir (minimal 18 tahun) sudah valid." };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}

async function chooseMetaAccount({ accountId, action = "continue" }) {
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Sesi pendaftaran tidak aktif." };
  try {
    const isCreateNew = String(action || "").toLowerCase() === "create_new";
    const clicked = isCreateNew
      ? await clickButtonByText(win, "create new account", { selector: "button, a, [role='button']" })
      : await clickButtonByText(win, "^continue$", { selector: 'button[type="submit"], button, [role="button"]' });
    if (!clicked?.ok) {
      return {
        ok: false,
        message: isCreateNew
          ? "Tombol 'Create new account' tidak ditemukan di halaman Muse."
          : "Tombol 'Continue' tidak ditemukan di halaman Muse.",
      };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}

async function fillCreditCardAcrossFrames(win, { pan, expiry, cvv, cardholderName, zipCode }) {
  if (!win || win.isDestroyed()) throw new Error("Jendela Muse sudah ditutup.");
  const wc = win.webContents;
  const frames = (wc.mainFrame && Array.isArray(wc.mainFrame.framesInSubtree))
    ? wc.mainFrame.framesInSubtree
    : [wc.mainFrame].filter(Boolean);

  const [expMonthRaw, expYearRaw] = String(expiry || "").split("/");
  const expMonth = String(expMonthRaw || "").trim().padStart(2, "0");
  const expYear2 = String(expYearRaw || "").trim().slice(-2);
  const expYear4 = expYear2 ? `20${expYear2}` : "";
  const expMmYy = expMonth && expYear2 ? `${expMonth}/${expYear2}` : String(expiry || "");
  const cleanPan = String(pan || "").replace(/\s+/g, "");
  const cleanCvv = String(cvv || "").trim();
  const cleanName = String(cardholderName || "").trim();
  const cleanZip = String(zipCode || "").trim();

  const filled = { pan: false, expiry: false, cvv: false, name: false, zip: false };

  for (const frame of frames) {
    if (!frame || frame.isDestroyed()) continue;
    try {
      const res = await frame.executeJavaScript(`(() => {
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 4 && r.height > 4;
        };
        const setInput = (el, val) => {
          if (!el || !val) return false;
          el.scrollIntoView({ block: "center" });
          el.focus();
          el.click();
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.dispatchEvent(new Event("blur", { bubbles: true }));
          return true;
        };
        const metaOf = (el) => [
          el.getAttribute("autocomplete"),
          el.getAttribute("name"),
          el.getAttribute("id"),
          el.getAttribute("placeholder"),
          el.getAttribute("aria-label"),
          el.closest("label")?.innerText,
        ].filter(Boolean).join(" ").toLowerCase();

        const inputs = Array.from(document.querySelectorAll("input")).filter((el) => {
          const t = String(el.type || "text").toLowerCase();
          return isVisible(el) && !el.disabled && !el.readOnly && ["text", "tel", "number", "password", ""].includes(t);
        });
        if (!inputs.length) return { pan: false, expiry: false, cvv: false, name: false, zip: false };

        const out = { pan: false, expiry: false, cvv: false, name: false, zip: false };

        const panEl = inputs.find((el) => /cc-number|card.?number|nomor kartu|cardnumber|pan|1234/.test(metaOf(el)));
        if (panEl && ${JSON.stringify(cleanPan)}) {
          out.pan = setInput(panEl, ${JSON.stringify(cleanPan)});
        }

        const expCombinedEl = inputs.find((el) => /cc-exp(?!-)|expir|mm\s*\/\s*yy|valid thru|masa berlaku/.test(metaOf(el)));
        if (expCombinedEl && ${JSON.stringify(expMmYy)}) {
          out.expiry = setInput(expCombinedEl, ${JSON.stringify(expMmYy)});
        } else {
          const expMEl = inputs.find((el) => /cc-exp-month|exp.?month|bulan/.test(metaOf(el)));
          const expYEl = inputs.find((el) => /cc-exp-year|exp.?year|tahun/.test(metaOf(el)));
          let okM = false, okY = false;
          if (expMEl && ${JSON.stringify(expMonth)}) okM = setInput(expMEl, ${JSON.stringify(expMonth)});
          if (expYEl && ${JSON.stringify(expYear2)}) {
            const maxLen = Number(expYEl.getAttribute("maxlength") || 0);
            okY = setInput(expYEl, maxLen === 4 ? ${JSON.stringify(expYear4)} : ${JSON.stringify(expYear2)});
          }
          if (okM && okY) out.expiry = true;
        }

        const cvvEl = inputs.find((el) => /cc-csc|cvv|cvc|security.?code|kode keamanan/.test(metaOf(el)));
        if (cvvEl && ${JSON.stringify(cleanCvv)}) {
          out.cvv = setInput(cvvEl, ${JSON.stringify(cleanCvv)});
        }

        const nameEl = inputs.find((el) => /cc-name|cardholder|name on card|nama di kartu/.test(metaOf(el)));
        if (nameEl && ${JSON.stringify(cleanName)}) {
          out.name = setInput(nameEl, ${JSON.stringify(cleanName)});
        }

        const zipEl = inputs.find((el) => /postal|zip|kode pos/.test(metaOf(el)));
        if (zipEl && ${JSON.stringify(cleanZip)}) {
          out.zip = setInput(zipEl, ${JSON.stringify(cleanZip)});
        }

        return out;
      })()`, true);

      if (res) {
        if (res.pan) filled.pan = true;
        if (res.expiry) filled.expiry = true;
        if (res.cvv) filled.cvv = true;
        if (res.name) filled.name = true;
        if (res.zip) filled.zip = true;
      }
    } catch {
      /* ignore cross-origin destroyed frame */
    }
  }
  return filled;
}

async function hasCreditCardFormReady(win) {
  if (!win || win.isDestroyed()) return false;
  const wc = win.webContents;
  const frames = (wc.mainFrame && Array.isArray(wc.mainFrame.framesInSubtree))
    ? wc.mainFrame.framesInSubtree
    : [wc.mainFrame].filter(Boolean);

  for (const frame of frames) {
    if (!frame || frame.isDestroyed()) continue;
    try {
      const found = await frame.executeJavaScript(`(() => {
        const isVisible = (el) => {
          if (!el) return false;
          const st = window.getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 4 && r.height > 4;
        };
        const inputs = Array.from(document.querySelectorAll("input")).filter((el) => isVisible(el) && !el.disabled);
        return inputs.some((el) => {
          const meta = [
            el.getAttribute("autocomplete"),
            el.getAttribute("name"),
            el.getAttribute("id"),
            el.getAttribute("placeholder"),
            el.getAttribute("aria-label"),
          ].filter(Boolean).join(" ").toLowerCase();
          return /cc-number|card.?number|nomor kartu|cardnumber|cvv|cvc|cc-csc|cc-exp|expir/.test(meta);
        });
      })()`, true);
      if (found) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

async function verifyAgeWithCardly({ accountId, cardId = "", cardholderName = "", zipCode = "" } = {}) {
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Sesi pendaftaran Muse tidak aktif." };
  const account = accounts.listAccounts().find((a) => a.id === accountId);
  const cfg = cardly.getPublicConfig();
  if (!cfg.configured) {
    return { ok: false, message: "API Key Cardly belum diatur. Simpan API Key di menu Lisensi & Pengaturan." };
  }

  const sess = activeSessions.get(accountId);
  const emitProgress = (msg) => {
    stateEmitter({
      accountId,
      accountLabel: account?.label || "Akun Muse",
      email: sess?.email || account?.email || "",
      browserVisible: Boolean(sess?.browserVisible),
      step: "age_confirm",
      cardlyStatus: msg,
    });
  };

  // STEP 1 (ANTI-BONCOS): Open Meta's credit card form FIRST before spending Rp500 on Cardly!
  let formReady = await hasCreditCardFormReady(win);
  if (!formReady) {
    emitProgress("Membuka formulir kartu kredit di Muse terlebih dahulu (saldo Cardly belum dipotong)…");
    await clickButtonByText(win, "use a credit card|credit card", { selector: "button, [role='button'], a, div" });
    const waitFormStart = Date.now();
    while (Date.now() - waitFormStart < 14000) {
      await sleep(800);
      formReady = await hasCreditCardFormReady(win);
      if (formReady) break;
    }
  }

  if (!formReady) {
    try {
      win.show();
      win.focus();
      if (sess) sess.browserVisible = true;
    } catch {}
    return {
      ok: false,
      message: "Formulir kartu kredit Meta belum terbuka (mungkin error atau butuh konfirmasi di layar Muse). Saldo Cardly Anda TIDAK dipotong.",
    };
  }

  // STEP 2: Now that Meta's card form is ready, provision/reuse Cardly card & reveal in memory
  const provisioned = await cardly.provisionAndRevealCard({
    accountLabel: account?.label || accountId,
    cardId,
    onProgress: emitProgress,
  });
  if (!provisioned.ok) {
    return {
      ok: false,
      cardId: provisioned.cardId || "",
      last4: provisioned.last4 || "",
      message: provisioned.message || "Gagal menyiapkan kartu virtual Cardly.",
    };
  }

  // Record non-sensitive card reference on account profile (never PAN/CVV!)
  accounts.updateAccount(accountId, {
    cardlyCardId: provisioned.cardId,
    cardlyLast4: provisioned.last4,
    cardlyAssignedAt: new Date().toISOString(),
  });

  // STEP 3: Immediately fill PAN / Expiry / CVV into the already-open Meta card form
  emitProgress(`Kartu Visa •••• ${provisioned.last4} aktif. Mengisi formulir kartu Meta…`);
  let filled = { pan: false, expiry: false, cvv: false, name: false, zip: false };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    filled = await fillCreditCardAcrossFrames(win, {
      pan: provisioned.pan,
      expiry: provisioned.expiry,
      cvv: provisioned.cvv,
      cardholderName: cardholderName || cfg.defaultCardholderName || account?.label || "Arva Member",
      zipCode: zipCode || cfg.defaultZipCode || "10001",
    });
    if (filled.pan && filled.expiry && filled.cvv) break;
    await sleep(600);
  }

  let submitted = false;
  if (filled.pan && filled.expiry && filled.cvv) {
    emitProgress(`Data kartu Visa •••• ${provisioned.last4} terisi otomatis. Mengirim verifikasi…`);
    await sleep(450);
    const clk = await clickButtonByText(win, "^(confirm|save|submit|continue|verify|add card|next)$", {
      selector: 'button[type="submit"], button, [role="button"]',
      requireEnabled: true,
    });
    submitted = Boolean(clk?.ok);
  }

  const filledCount = [filled.pan, filled.expiry, filled.cvv].filter(Boolean).length;
  // Keep browser hidden when all 3 fields were filled & submitted cleanly; only reveal if manual completion is needed
  if (!(filledCount === 3 && submitted)) {
    try {
      win.show();
      win.focus();
      if (sess) sess.browserVisible = true;
    } catch {}
  }
  return {
    ok: true,
    cardId: provisioned.cardId,
    last4: provisioned.last4,
    filledFields: filled,
    submitted,
    message:
      filledCount === 3
        ? submitted
          ? `Kartu Cardly Visa •••• ${provisioned.last4} berhasil diisi & dikirim otomatis! Jika Meta meminta 3DS, selesaikan di jendela Muse.`
          : `Kartu Cardly Visa •••• ${provisioned.last4} berhasil diisi otomatis. Klik tombol Konfirmasi/Simpan di jendela Muse untuk menyelesaikan.`
        : `Kartu Cardly Visa •••• ${provisioned.last4} berhasil diterbitkan, namun sebagian kolom kartu Meta berada di iframe terproteksi (${filledCount}/3 terisi). Periksa jendela Muse untuk melengkapi.`,
  };
}

async function dismissError(accountId) {
  const win = getMuseWindowForAccount(accountId);
  if (!win || win.isDestroyed()) return { ok: false };
  await clickButtonByText(win, "^(ok|close)$", { selector: "button" });
  return { ok: true };
}

function toggleBrowser({ accountId, show }) {
  const win = getMuseWindowForAccount(accountId);
  const sess = activeSessions.get(accountId);
  if (!win || win.isDestroyed()) return { ok: false, message: "Jendela browser tidak aktif." };
  const nextShow = show !== undefined ? Boolean(show) : !win.isVisible();
  if (nextShow) {
    win.show();
    win.focus();
  } else {
    win.hide();
  }
  if (sess) sess.browserVisible = nextShow;
  return { ok: true, browserVisible: nextShow };
}

function cancelWizard(accountId) {
  stopSession(accountId, { closeIfHidden: true });
  return { ok: true };
}

module.exports = {
  setStateEmitter,
  startWizard,
  submitEmail,
  submitOtp,
  submitIdentity,
  chooseMetaAccount,
  verifyAgeWithCardly,
  dismissError,
  toggleBrowser,
  cancelWizard,
};
