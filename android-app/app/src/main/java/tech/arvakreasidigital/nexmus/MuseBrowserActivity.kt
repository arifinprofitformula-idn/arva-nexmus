package tech.arvakreasidigital.nexmus

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ArrayAdapter
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import tech.arvakreasidigital.nexmus.databinding.ActivityMuseBrowserBinding

class MuseBrowserActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_ACCOUNT_ID = "account_id"
        const val EXTRA_ACCOUNT_LABEL = "account_label"
        const val EXTRA_ACCOUNT_AVATAR = "account_avatar"
        const val EXTRA_ACCOUNT_EMAIL = "account_email"
        const val EXTRA_TARGET_URL = "target_url"
        const val EXTRA_DESKTOP_MODE = "desktop_mode"
        const val EXTRA_GUIDED_WIZARD = "guided_wizard"

        private val WIZARD_MONTHS_EN = listOf(
            "January", "February", "March", "April", "May", "June",
            "July", "August", "September", "October", "November", "December"
        )
        private val WIZARD_MONTHS_ID = listOf(
            "Januari", "Februari", "Maret", "April", "Mei", "Juni",
            "Juli", "Agustus", "September", "Oktober", "November", "Desember"
        )

        private const val CHROME_MOBILE_UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        private const val CHROME_DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        private val BLOCKED_STORE_HOSTS = setOf(
            "play.google.com",
            "apps.apple.com",
            "itunes.apple.com"
        )

        private const val DESKTOP_SPOOF_JS = """
            (function() {
              if (window.__arvaDesktopSpoofInstalled) return;
              window.__arvaDesktopSpoofInstalled = true;
              try {
                Object.defineProperty(navigator, 'platform', { get: function() { return 'Win32'; }, configurable: true });
              } catch (_) {}
              try {
                Object.defineProperty(navigator, 'maxTouchPoints', { get: function() { return 0; }, configurable: true });
              } catch (_) {}
              try {
                var brands = [
                  { brand: 'Google Chrome', version: '131' },
                  { brand: 'Chromium', version: '131' },
                  { brand: 'Not_A Brand', version: '24' }
                ];
                var uaData = {
                  brands: brands,
                  mobile: false,
                  platform: 'Windows',
                  getHighEntropyValues: function(hints) {
                    return Promise.resolve({
                      brands: brands,
                      mobile: false,
                      platform: 'Windows',
                      platformVersion: '15.0.0',
                      architecture: 'x86',
                      bitness: '64',
                      model: '',
                      uaFullVersion: '131.0.6778.200',
                      fullVersionList: brands.map(function(b) { return { brand: b.brand, version: b.version + '.0.0.0' }; })
                    });
                  },
                  toJSON: function() { return { brands: brands, mobile: false, platform: 'Windows' }; }
                };
                Object.defineProperty(navigator, 'userAgentData', { get: function() { return uaData; }, configurable: true });
              } catch (_) {}
            })();
        """

        private val ALLOWED_SUFFIXES = listOf(
            "muse.ai",
            "meta.ai",
            "meta.com",
            "facebook.com",
            "facebook.net",
            "fbcdn.net",
            "instagram.com",
            "cdninstagram.com",
            "fb.com",
            "google.com",
            "gstatic.com",
            "whatsapp.com",
            "oculus.com",
            "stripe.com",
            "stripecdn.com",
            "paypal.com",
            "braintreegateway.com",
            "adyen.com",
            "yoti.com",
            "withpersona.com",
            "veriff.com",
            "apple.com"
        )

        /**
         * WebRTC Relay-Only Guard:
         * Paksa RTCPeerConnection hanya memakai kandidat TURN/relay agar IP asli HP (host/srflx)
         * tidak bocor keluar jalur SOCKS5 WebView.
         */
        private const val WEBRTC_RELAY_GUARD_JS = """
            (function() {
              if (window.__arvaWebRtcGuardInstalled) return;
              window.__arvaWebRtcGuardInstalled = true;
              var NativePC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
              if (!NativePC) return;
              function isSafeCandidate(cand) {
                if (!cand || !cand.candidate) return true;
                var s = String(cand.candidate);
                if (s === '') return true;
                return /\btyp\s+relay\b/i.test(s);
              }
              function GuardedPC(config, constraints) {
                var cfg = Object.assign({}, config || {});
                cfg.iceTransportPolicy = 'relay';
                var pc = new NativePC(cfg, constraints);
                var origAddEventListener = pc.addEventListener.bind(pc);
                pc.addEventListener = function(type, listener, options) {
                  if (type === 'icecandidate' && typeof listener === 'function') {
                    return origAddEventListener(type, function(ev) {
                      if (ev && ev.candidate && !isSafeCandidate(ev.candidate)) return;
                      return listener.call(this, ev);
                    }, options);
                  }
                  return origAddEventListener(type, listener, options);
                };
                try {
                  var desc = Object.getOwnPropertyDescriptor(NativePC.prototype, 'onicecandidate');
                  if (desc && desc.set) {
                    Object.defineProperty(pc, 'onicecandidate', {
                      configurable: true,
                      get: function() { return desc.get ? desc.get.call(pc) : null; },
                      set: function(fn) {
                        if (typeof fn !== 'function') return desc.set.call(pc, fn);
                        return desc.set.call(pc, function(ev) {
                          if (ev && ev.candidate && !isSafeCandidate(ev.candidate)) return;
                          return fn.call(this, ev);
                        });
                      }
                    });
                  }
                } catch (_) {}
                return pc;
              }
              GuardedPC.prototype = NativePC.prototype;
              Object.setPrototypeOf(GuardedPC, NativePC);
              window.RTCPeerConnection = GuardedPC;
              if (window.webkitRTCPeerConnection) {
                window.webkitRTCPeerConnection = GuardedPC;
              }
            })();
        """
    }

    private lateinit var binding: ActivityMuseBrowserBinding
    private lateinit var appStore: AppStore
    private var currentAccountId: String = "default"
    private var currentAccountEmail: String = ""
    private var guidedWizardMode: Boolean = false
    private var sessionIsolated: Boolean = false
    private var wizardOverlayVisible: Boolean = false
    private var lastWizardStep: String = ""
    private var lastDetectedAccountStatus: String = ""
    private var blankConsecutiveTicks: Int = 0
    private var blankRecoveryRetries: Int = 0
    private var lastBlankReloadAt: Long = 0L
    private var lastAutoApproveAt: Long = 0L
    private var lastUsageSavedAt: Long = 0L
    private var networkErrorRetries: Int = 0
    private var wizardLoadingSince: Long = 0L
    private var submittedFrom: String = ""
    private var browserAutoShown: Boolean = false
    private var lastPageFailedError: String = ""
    private val probeHandler = Handler(Looper.getMainLooper())
    private val probeRunnable = object : Runnable {
        override fun run() {
            if (!isFinishing && !isDestroyed && ::binding.isInitialized) {
                probeLivePageState()
                val autoOn = appStore.listAccounts().find { it.id == currentAccountId }?.autoApprove == true
                val nextDelay = when {
                    guidedWizardMode -> 1500L
                    autoOn -> 3000L
                    lastDetectedAccountStatus == "ready" -> 10000L
                    else -> 2000L
                }
                probeHandler.postDelayed(this, nextDelay)
            }
        }
    }
    private var pendingAudioRequest: PermissionRequest? = null
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var closingDueToDrop: Boolean = false
    private val mediaBridge = MediaDownloadBridge(this)

    private val proxyDropListener: (String) -> Unit = { _ ->
        runOnUiThread {
            if (!closingDueToDrop && !isFinishing && !isDestroyed) {
                closingDueToDrop = true
                runCatching {
                    binding.museWebView.stopLoading()
                    binding.museWebView.loadUrl("about:blank")
                }
                Toast.makeText(
                    this,
                    "Koneksi VPS terputus. Browser ditutup otomatis agar IP tidak bocor.",
                    Toast.LENGTH_LONG
                ).show()
                finish()
            }
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileUploadCallback
        fileUploadCallback = null
        if (callback == null) return@registerForActivityResult

        val uris: Array<Uri>? = if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val data = result.data!!
            val clip = data.clipData
            if (clip != null && clip.itemCount > 0) {
                Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
            } else {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, data)
                    ?: data.data?.let { arrayOf(it) }
            }
        } else {
            null
        }
        callback.onReceiveValue(uris)
    }

    private val requestMicLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val req = pendingAudioRequest
        pendingAudioRequest = null
        if (req != null) {
            if (granted) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            else req.deny()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Fail-closed: jangan pernah buka WebView jika proxy VPS belum aktif & ter-override
        if (!SshSocksProxy.isConnected()) {
            Toast.makeText(
                this,
                "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar IP tidak bocor.",
                Toast.LENGTH_LONG
            ).show()
            finish()
            return
        }

        binding = ActivityMuseBrowserBinding.inflate(layoutInflater)
        setContentView(binding.root)
        SshSocksProxy.addDropListener(proxyDropListener)

        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = false
        val topBase = binding.browserTopBar.paddingTop
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { _, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            binding.browserTopBar.setPadding(
                binding.browserTopBar.paddingLeft,
                topBase + sys.top,
                binding.browserTopBar.paddingRight,
                binding.browserTopBar.paddingBottom
            )
            binding.museWebView.setPadding(0, 0, 0, sys.bottom)
            insets
        }

        appStore = AppStore(this)
        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID) ?: "default"
        val accountLabel = intent.getStringExtra(EXTRA_ACCOUNT_LABEL) ?: "Muse"
        val accountAvatar = intent.getStringExtra(EXTRA_ACCOUNT_AVATAR) ?: AvatarManager.DEFAULT_AVATAR
        val accountEmail = intent.getStringExtra(EXTRA_ACCOUNT_EMAIL) ?: ""
        val targetUrl = intent.getStringExtra(EXTRA_TARGET_URL) ?: "https://muse.ai/"
        val desktopMode = intent.getBooleanExtra(EXTRA_DESKTOP_MODE, false)
        guidedWizardMode = intent.getBooleanExtra(EXTRA_GUIDED_WIZARD, false)
        currentAccountId = accountId
        currentAccountEmail = accountEmail

        setupGuidedWizardUi(accountEmail)

        AvatarManager.bindCircularAvatar(binding.ivBrowserAvatar, this, accountAvatar)
        binding.tvBrowserTitle.text = accountLabel
        binding.tvBrowserSubtitle.text = if (desktopMode) {
            "Mode Daftar Desktop · Anti-Bocor · Server ${SshSocksProxy.maskAddress(SshSocksProxy.getActiveVpsIp())}"
        } else {
            "Terisolasi · Anti-Bocor · Server ${SshSocksProxy.maskAddress(SshSocksProxy.getActiveVpsIp())}"
        }

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        runCatching {
            audioManager?.mode = AudioManager.MODE_IN_COMMUNICATION
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = true
        }

        val webView = binding.museWebView

        // Per-account isolated cookie & storage profile on AndroidX WebKit (WebView 119+)
        // Gagal tertutup: tanpa profil terpisah, halaman apa pun tidak boleh dimuat.
        val isolated = SessionIsolation.isSupported() &&
            runCatching { WebViewCompat.setProfile(webView, "muse_$accountId") }.isSuccess
        if (!isolated) {
            SessionIsolation.showUnsupportedDialog(this) { finish() }
            return
        }
        sessionIsolated = true

        // Pasang WebRTC Relay-Only Guard sebelum script halaman berjalan
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            runCatching {
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    WEBRTC_RELAY_GUARD_JS,
                    setOf("*")
                )
            }
            if (desktopMode) {
                runCatching {
                    WebViewCompat.addDocumentStartJavaScript(
                        webView,
                        DESKTOP_SPOOF_JS,
                        setOf("*")
                    )
                }
            }
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowContentAccess = true
            allowFileAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            loadWithOverviewMode = true
            useWideViewPort = true
            if (desktopMode) {
                setSupportZoom(true)
                builtInZoomControls = true
                displayZoomControls = false
            }
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = if (desktopMode) CHROME_DESKTOP_UA else CHROME_MOBILE_UA
        }

        // Native Chromium Client Hints (Sec-CH-UA-Mobile: ?0, Sec-CH-UA-Platform: "Windows") khusus mode daftar desktop
        if (desktopMode && WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
            runCatching {
                val meta = UserAgentMetadata.Builder()
                    .setMobile(false)
                    .setPlatform("Windows")
                    .setPlatformVersion("15.0.0")
                    .setArchitecture("x86")
                    .setBitness(64)
                    .setModel("")
                    .setFullVersion("131.0.6778.200")
                    .build()
                WebSettingsCompat.setUserAgentMetadata(webView.settings, meta)
            }
        }

        val activeCookieManager = if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            runCatching { WebViewCompat.getProfile(webView).cookieManager }.getOrNull()
        } else {
            null
        } ?: CookieManager.getInstance()

        activeCookieManager.apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }
        mediaBridge.attach(webView, activeCookieManager)

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                binding.pbBrowser.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                binding.pbBrowser.progress = newProgress
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                if (!SshSocksProxy.isConnected()) {
                    proxyDropListener("Koneksi VPS tidak aktif.")
                    return false
                }
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@MuseBrowserActivity)
                tempWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        v: WebView?,
                        request: WebResourceRequest?
                    ): Boolean {
                        val uri = request?.url ?: return true
                        if (isBlockedStoreUri(uri)) {
                            Toast.makeText(
                                this@MuseBrowserActivity,
                                "Pengalihan ke Play Store diblokir agar proses tetap di web.",
                                Toast.LENGTH_SHORT
                            ).show()
                        } else if (isNavigableUri(uri)) {
                            binding.museWebView.loadUrl(uri.toString())
                        }
                        runCatching { v?.destroy() }
                        return true
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback

                val acceptTypes = fileChooserParams?.acceptTypes
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    ?: emptyList()

                val primaryType = when {
                    acceptTypes.isEmpty() -> "*/*"
                    acceptTypes.size == 1 -> acceptTypes.first()
                    acceptTypes.all { it.startsWith("image/") } -> "image/*"
                    acceptTypes.all { it.startsWith("video/") } -> "video/*"
                    else -> "*/*"
                }

                val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = primaryType
                    if (acceptTypes.size > 1) {
                        putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                    }
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }

                val chooser = Intent.createChooser(contentIntent, "Pilih foto atau berkas")
                return try {
                    fileChooserLauncher.launch(chooser)
                    true
                } catch (_: Exception) {
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val originAllowed = isAllowedUri(request.origin)
                val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (!originAllowed || !wantsAudio) {
                    request.deny()
                    return
                }
                val hasMic = ContextCompat.checkSelfPermission(
                    this@MuseBrowserActivity,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
                if (hasMic) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingAudioRequest?.deny()
                    pendingAudioRequest = request
                    requestMicLauncher.launch(Manifest.permission.RECORD_AUDIO)
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                mediaBridge.release()
                if (!SshSocksProxy.isConnected()) {
                    proxyDropListener("Koneksi VPS tidak aktif.")
                    return
                }
                view?.evaluateJavascript(WEBRTC_RELAY_GUARD_JS, null)
                if (desktopMode) {
                    view?.evaluateJavascript(DESKTOP_SPOOF_JS, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                probeLivePageState()
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (!SshSocksProxy.isConnected()) {
                    proxyDropListener("Koneksi VPS tidak aktif.")
                    return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                if (!SshSocksProxy.isConnected()) {
                    proxyDropListener("Koneksi VPS tidak aktif.")
                    return true
                }
                val uri = request?.url ?: return false
                if (isBlockedStoreUri(uri)) {
                    Toast.makeText(
                        this@MuseBrowserActivity,
                        "Pengalihan ke Play Store diblokir agar pendaftaran tetap di web.",
                        Toast.LENGTH_SHORT
                    ).show()
                    return true
                }
                return !isNavigableUri(uri)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: android.webkit.WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame != true) return
                val desc = error?.description?.toString().orEmpty().ifBlank { "Koneksi gagal" }
                lastPageFailedError = desc
                val isTransient = desc.contains("SOCKS", ignoreCase = true) ||
                    desc.contains("RESET", ignoreCase = true) ||
                    desc.contains("TIMED_OUT", ignoreCase = true)
                if (isTransient && networkErrorRetries < 3 && SshSocksProxy.isConnected()) {
                    networkErrorRetries += 1
                    if (guidedWizardMode) {
                        showWizardStep("loading", "Menyambung ulang jalur VPS ($desc)…")
                    }
                    probeHandler.postDelayed({
                        if (!isFinishing && !isDestroyed && ::binding.isInitialized) {
                            binding.museWebView.reload()
                        }
                    }, 1500L * networkErrorRetries)
                    return
                }
                if (guidedWizardMode) {
                    showWizardStep(
                        "error_modal",
                        "Gagal memuat halaman Muse ($desc). Periksa koneksi VPS Anda lalu ketuk Coba Lagi atau Muat Ulang."
                    )
                }
            }
        }

        binding.btnBrowserReload.setOnClickListener { webView.reload() }
        binding.btnBrowserClose.setOnClickListener { finish() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        if (desktopMode) {
            webView.loadUrl(targetUrl, mapOf("Accept-Language" to "en-US,en;q=0.9"))
        } else {
            webView.loadUrl(targetUrl)
        }
        probeHandler.postDelayed(probeRunnable, 1200L)
    }

    private fun setupGuidedWizardUi(initialEmail: String) {
        if (!guidedWizardMode) {
            binding.wizardOverlay.visibility = View.GONE
            binding.btnToggleWizard.visibility = View.GONE
            return
        }
        wizardOverlayVisible = true
        binding.wizardOverlay.visibility = View.VISIBLE
        binding.btnToggleWizard.visibility = View.VISIBLE
        binding.btnToggleWizard.text = "Lihat Browser"
        if (initialEmail.isNotBlank()) binding.etWzEmail.setText(initialEmail)

        binding.spWzMonth.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, WIZARD_MONTHS_ID)
        binding.spWzMonth.setSelection(8) // September
        val days = (1..31).map { it.toString() }
        binding.spWzDay.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, days)
        binding.spWzDay.setSelection(11) // 12
        val years = (2007 downTo 1955).map { it.toString() }
        binding.spWzYear.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, years)
        val idx1995 = years.indexOf("1995")
        if (idx1995 >= 0) binding.spWzYear.setSelection(idx1995)

        binding.btnToggleWizard.setOnClickListener {
            browserAutoShown = false
            wizardOverlayVisible = !wizardOverlayVisible
            binding.wizardOverlay.visibility = if (wizardOverlayVisible) View.VISIBLE else View.GONE
            binding.btnToggleWizard.text = if (wizardOverlayVisible) "Lihat Browser" else "Kembali ke Wizard"
        }

        binding.btnWzSubmitEmail.setOnClickListener {
            val email = binding.etWzEmail.text?.toString()?.trim().orEmpty()
            if (email.isEmpty()) {
                Toast.makeText(this, "Masukkan alamat email terlebih dahulu.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            currentAccountEmail = email
            appStore.updateAccountStatusAuto(currentAccountId, "registering", email)
            binding.tvWzOtpDesc.text = "Cek kotak masuk $email lalu masukkan kode 6 digit dari Muse."
            showWizardStep("submitting", "Mengirim kode verifikasi ke $email…")
            injectReactInputAndClick(
                selectors = listOf(
                    "input[aria-label=\"Mobile number or email\"]",
                    "input[inputmode=\"email\"], input[type=\"email\"]",
                    "input[aria-label*=\"email\" i], input[placeholder*=\"email\" i]"
                ),
                value = email,
                buttonRegex = "^(continue|next|lanjut|lanjutkan|berikutnya)$"
            )
        }

        binding.btnWzSubmitOtp.setOnClickListener {
            val code = binding.etWzOtp.text?.toString()?.replace("\\s+".toRegex(), "")?.trim().orEmpty()
            if (code.length < 4) {
                Toast.makeText(this, "Masukkan kode verifikasi 6 digit.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            showWizardStep("submitting", "Memverifikasi kode OTP…")
            injectReactInputAndClick(
                selectors = listOf(
                    "input[aria-label*=\"security code\" i], input[autocomplete=\"one-time-code\"]",
                    "input[inputmode=\"numeric\"], input[type=\"tel\"], input[type=\"number\"]",
                    "input:not([type=\"hidden\"]):not([type=\"email\"]):not([type=\"checkbox\"])"
                ),
                value = code,
                buttonRegex = "^(confirm|continue|next|verify|konfirmasi|verifikasi|lanjutkan)$"
            )
        }

        binding.btnWzSubmitIdentity.setOnClickListener {
            val fn = binding.etWzFirstName.text?.toString()?.trim().orEmpty()
            val ln = binding.etWzLastName.text?.toString()?.trim().orEmpty()
            if (fn.isEmpty() || ln.isEmpty()) {
                Toast.makeText(this, "Nama depan dan belakang wajib diisi.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            val monthEn = WIZARD_MONTHS_EN.getOrElse(binding.spWzMonth.selectedItemPosition) { "September" }
            val dayStr = binding.spWzDay.selectedItem?.toString() ?: "12"
            val yearStr = binding.spWzYear.selectedItem?.toString() ?: "1995"
            showWizardStep("submitting", "Membuat akun Muse Anda…")
            injectIdentityAndConfirm(fn, ln, monthEn, dayStr, yearStr)
        }

        binding.btnWzRetryError.setOnClickListener {
            if (lastPageFailedError.isNotBlank()) {
                lastPageFailedError = ""
                networkErrorRetries = 0
                wizardLoadingSince = System.currentTimeMillis()
                showWizardStep("loading", "Memuat ulang halaman Muse melalui VPS…")
                binding.museWebView.reload()
                return@setOnClickListener
            }
            binding.museWebView.evaluateJavascript(
                "(function(){var b=Array.from(document.querySelectorAll('button')).find(function(x){return /^(ok|close)$/i.test((x.innerText||'').trim());}); if(b) b.click();})();",
                null
            )
        }

        binding.btnWzOpenBrowserErr.setOnClickListener {
            wizardOverlayVisible = false
            binding.wizardOverlay.visibility = View.GONE
            binding.btnToggleWizard.text = "Kembali ke Wizard"
        }

        showWizardStep("loading", "Membuka sesi pendaftaran terisolasi melalui VPS…")
    }

    private fun showWizardStep(step: String, detail: String = "") {
        if (!guidedWizardMode) return
        if (step == "submitting" && lastWizardStep != "submitting") submittedFrom = lastWizardStep
        lastWizardStep = step
        binding.wzBoxLoading.visibility = if (step == "loading" || step == "submitting") View.VISIBLE else View.GONE
        binding.wzBoxEmail.visibility = if (step == "email") View.VISIBLE else View.GONE
        binding.wzBoxOtp.visibility = if (step == "otp") View.VISIBLE else View.GONE
        binding.wzBoxIdentity.visibility = if (step == "identity") View.VISIBLE else View.GONE
        binding.wzBoxError.visibility = if (step == "error_modal") View.VISIBLE else View.GONE

        binding.tvWizardStepTag.text = when (step) {
            "email", "loading" -> "Langkah 1 dari 3 · Email"
            "otp" -> "Langkah 2 dari 3 · Verifikasi OTP"
            "identity" -> "Langkah 3 dari 3 · Identitas"
            "error_modal" -> "Proses terhenti"
            else -> "Memproses…"
        }
        if (step == "loading" || step == "submitting") {
            if (wizardLoadingSince == 0L) wizardLoadingSince = System.currentTimeMillis()
            binding.tvWzLoadingTitle.text = if (step == "submitting") "Memproses ke Muse…" else "Menyiapkan Pendaftaran…"
            if (detail.isNotBlank()) binding.tvWzLoadingDesc.text = detail
        } else {
            wizardLoadingSince = 0L
        }
        if (step == "error_modal" && detail.isNotBlank()) {
            binding.tvWzErrorDetail.text = detail
            // Saran soal Gmail tidak relevan untuk gangguan jaringan.
            binding.tvWzErrorHint.visibility = if (detail.contains("net::ERR")) View.GONE else View.VISIBLE
        }
    }

    private fun injectReactInputAndClick(selectors: List<String>, value: String, buttonRegex: String) {
        val js = """
            (function() {
              var el = null;
              var sels = ${JSONArray(selectors)};
              for (var i = 0; i < sels.length && !el; i++) {
                el = Array.from(document.querySelectorAll(sels[i])).find(function(x) { return x.getClientRects().length > 0; });
              }
              if (!el) return;
              el.focus();
              var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
              setter.call(el, ${JSONObject.quote(value)});
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              setTimeout(function() {
                var re = new RegExp(${JSONObject.quote(buttonRegex)}, 'i');
                var btn = Array.from(document.querySelectorAll('button[type="submit"], button')).find(function(b) {
                  return !b.disabled && re.test((b.innerText || '').trim());
                });
                if (btn) btn.click();
              }, 260);
            })();
        """.trimIndent()
        binding.museWebView.evaluateJavascript(js, null)
    }

    private fun injectIdentityAndConfirm(fn: String, ln: String, monthEn: String, dayStr: String, yearStr: String) {
        val js = """
            (function() {
              function setVal(sel, v) {
                var el = document.querySelector(sel);
                if (!el) return;
                el.focus();
                var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                setter.call(el, v);
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
              }
              function pickBtn(reStr, targetText, next) {
                var re = new RegExp(reStr, 'i');
                var btn = Array.from(document.querySelectorAll('button')).find(function(b) { return re.test((b.innerText || '').trim()); });
                if (!btn) { next(); return; }
                btn.click();
                setTimeout(function() {
                  var tgt = String(targetText).toLowerCase();
                  var opt = Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], li, button')).find(function(x) {
                    return (x.innerText || '').trim().toLowerCase() === tgt;
                  });
                  if (opt) opt.click();
                  setTimeout(next, 180);
                }, 220);
              }
              setVal('input[aria-label="First name"], input[aria-label="Nama depan"], input[autocomplete="given-name"]', ${JSONObject.quote(fn)});
              setVal('input[aria-label="Last name"], input[aria-label="Nama belakang"], input[autocomplete="family-name"]', ${JSONObject.quote(ln)});
              pickBtn('^(January|February|March|April|May|June|July|August|September|October|November|December)$', ${JSONObject.quote(monthEn)}, function() {
                pickBtn('^([1-9]|[12][0-9]|3[01])$', ${JSONObject.quote(dayStr)}, function() {
                  pickBtn('^(19|20)\\d{2}$', ${JSONObject.quote(yearStr)}, function() {
                    setTimeout(function() {
                      var btn = Array.from(document.querySelectorAll('button[type="submit"], button')).find(function(b) {
                        return !b.disabled && /^(confirm|konfirmasi)$/i.test((b.innerText || '').trim());
                      });
                      if (btn) btn.click();
                    }, 220);
                  });
                });
              });
            })();
        """.trimIndent()
        binding.museWebView.evaluateJavascript(js, null)
    }

    private fun probeLivePageState() {
        val url = binding.museWebView.url.orEmpty()
        if (url.isBlank() || url.startsWith("about:")) return
        val accObj = appStore.listAccounts().find { it.id == currentAccountId }
        val autoApproveOn = accObj?.autoApprove == true
        val canAutoApproveNow = autoApproveOn && (System.currentTimeMillis() - lastAutoApproveAt > 2500L)
        val probeJs = """
            (function() {
              try {
                var isVis = function(el) {
                  if (!el) return false;
                  var r = el.getBoundingClientRect();
                  var s = getComputedStyle(el);
                  return r.width > 12 && r.height > 12 && s.display !== 'none' && s.visibility !== 'hidden';
                };
                var body = String(document.body && document.body.innerText || '').slice(0, 3000);
                var lower = body.toLowerCase();
                var interactiveCount = Array.from(document.querySelectorAll('input,textarea,button,a,[contenteditable="true"]')).filter(isVis).length;
                var mediaCount = Array.from(document.querySelectorAll('img,svg,canvas,video')).filter(isVis).length;
                var isBlank = body.trim().length < 8 && interactiveCount === 0 && mediaCount === 0;
                if (isBlank) {
                  return JSON.stringify({ accountStatus: '', step: 'blank', detail: '', isBlank: true });
                }
                if (/(account\s+(has\s+been\s+)?(suspended|disabled|banned|locked)|akun\s+(anda\s+)?(ditangguhkan|diblokir))/i.test(lower)) {
                  return JSON.stringify({ accountStatus: 'blocked', step: 'error_modal', detail: 'Akun terdeteksi dibatasi atau diblokir.' });
                }
                var hasCaptcha = !!document.querySelector('iframe[src*="turnstile"], iframe[src*="recaptcha"], iframe[src*="hcaptcha"]');
                if (hasCaptcha) return JSON.stringify({ accountStatus: 'registering', step: 'captcha', detail: '' });
                var headings = Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"]')).map(function(h){ return (h.innerText || '').trim(); });
                var errH = headings.find(function(h){ return /(something went wrong|error|failed|unable)/i.test(h); });
                // Hanya kotak yang benar-benar tampil; sisa kotak email tersembunyi tidak dihitung.
                var shown = function(el) {
                  var s = getComputedStyle(el);
                  return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
                };
                var fields = Array.from(document.querySelectorAll('input')).filter(function(el) {
                  return !/^(hidden|checkbox|radio|submit|button|search|password)$/i.test(el.type || '') && shown(el);
                });
                var hasEmail = Array.from(document.querySelectorAll('input[aria-label="Mobile number or email"], input[inputmode="email"], input[type="email"], input[aria-label*="email" i]')).some(shown);
                var otpRe = /security code|verification code|confirmation code|one.?time|otp|kode (keamanan|verifikasi|konfirmasi)|enter (the |your )?(6.digit )?code|masukkan kode/i;
                var hasOtp = !!document.querySelector('input[aria-label*="security code" i], input[autocomplete="one-time-code"]')
                  || fields.some(function(el) {
                       return otpRe.test((el.getAttribute('aria-label') || '') + ' ' + (el.placeholder || '') + ' ' + (el.name || ''));
                     })
                  || (!hasEmail && fields.length > 0 && otpRe.test(lower));
                var hasFirst = !!document.querySelector('input[aria-label="First name"], input[aria-label="Nama depan"], input[autocomplete="given-name"]');
                var subBtn = Array.from(document.querySelectorAll('button')).find(function(b){ return /(sending code|creating account|confirming)/i.test((b.innerText||'').trim()); });
                var hasComposer = Array.from(document.querySelectorAll('textarea,[contenteditable="true"],[role="textbox"],input[placeholder*="Message" i],input[placeholder*="Pesan" i]')).some(function(el){
                  var ph = String(el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').toLowerCase();
                  return !/email|mobile|security code|first name|last name|password|search/i.test(ph);
                });

                // Auto-advance "Get started with Muse" welcome screen
                var isWelcome = headings.some(function(h){ return /get started with muse|welcome to muse/i.test(h); });
                if (isWelcome && !hasEmail && !hasOtp && !hasFirst) {
                  var contBtn = Array.from(document.querySelectorAll('button,[role="button"]')).filter(isVis).find(function(b){ return /^continue$/i.test((b.innerText||'').trim()); });
                  if (contBtn && !contBtn.disabled) contBtn.click();
                  return JSON.stringify({ accountStatus: '', step: 'loading', detail: '' });
                }

                // Passive Usage/Token reader when Settings/Usage dialog is open
                var usagePct = -1;
                var usageText = '';
                var dialogs = Array.from(document.querySelectorAll('[role="dialog"],[aria-modal="true"],aside,section')).filter(isVis);
                for (var i = 0; i < dialogs.length; i++) {
                  var dt = String(dialogs[i].innerText || '').replace(/\s+/g, ' ').trim();
                  if (/\b(usage|penggunaan|token|credits?|kuota|quota)\b/i.test(dt)) {
                    var remM = /(\d{1,3})\s*%\s*(?:left|remaining|tersisa|sisa)/i.exec(dt);
                    var usedM = /(\d{1,3})\s*%\s*(?:used|terpakai|digunakan)/i.exec(dt);
                    if (remM) { usagePct = Math.max(0, Math.min(100, Number(remM[1]))); usageText = usagePct + '% tersisa'; break; }
                    if (usedM) { usagePct = Math.max(0, Math.min(100, 100 - Number(usedM[1]))); usageText = usagePct + '% tersisa'; break; }
                  }
                }

                // Safe Auto-Approve when enabled & chat composer active
                var autoClicked = '';
                if (${if (canAutoApproveNow) "true" else "false"} && hasComposer) {
                  var dangerRe = /delete|hapus|remove|logout|sign\s*out|keluar|pay|bayar|purchase|beli|cancel|batal|reset|disconnect/i;
                  var approveRe = /^(approve|allow|allow\s+once|allow\s+always|confirm\s+action|run\s+tool|setujui|izinkan)$/i;
                  var btns = Array.from(document.querySelectorAll('button,[role="button"]')).filter(isVis);
                  for (var j = 0; j < btns.length; j++) {
                    if (btns[j].disabled) continue;
                    var bt = String(btns[j].innerText || btns[j].textContent || '').replace(/\s+/g, ' ').trim();
                    if (!approveRe.test(bt)) continue;
                    var ctxTxt = String((btns[j].closest('[role="dialog"],article,section,div') || {}).innerText || '').slice(0, 240);
                    if (dangerRe.test(ctxTxt)) continue;
                    btns[j].click();
                    autoClicked = bt;
                    break;
                  }
                }

                if (hasComposer && !hasEmail && !hasOtp && !hasFirst) {
                  return JSON.stringify({ accountStatus: 'ready', step: 'ready', detail: '', usagePct: usagePct, usageText: usageText, autoClicked: autoClicked });
                }
                if (errH) return JSON.stringify({ accountStatus: 'registering', step: 'error_modal', detail: errH });
                if (subBtn) return JSON.stringify({ accountStatus: 'registering', step: 'submitting', detail: (subBtn.innerText||'').trim() });
                if (hasFirst) return JSON.stringify({ accountStatus: 'registering', step: 'identity', detail: '' });
                if (hasOtp) return JSON.stringify({ accountStatus: 'registering', step: 'otp', detail: '' });
                if (hasEmail) return JSON.stringify({ accountStatus: 'registering', step: 'email', detail: '' });
                return JSON.stringify({ accountStatus: '', step: 'loading', detail: '', usagePct: usagePct, usageText: usageText });
              } catch (e) {
                return '';
              }
            })();
        """.trimIndent()
        binding.museWebView.evaluateJavascript(probeJs) { raw ->
            if (raw.isNullOrBlank() || raw == "null") return@evaluateJavascript
            runCatching {
                val unquoted = JSONObject("{\"v\":$raw}").optString("v", "")
                if (unquoted.isBlank()) return@runCatching
                val obj = JSONObject(unquoted)

                // #3 Blank Page Auto-Recovery (max 2 auto-reloads per session)
                if (obj.optBoolean("isBlank", false)) {
                    blankConsecutiveTicks += 1
                    val now = System.currentTimeMillis()
                    if (blankConsecutiveTicks >= 2 && blankRecoveryRetries < 2 && now - lastBlankReloadAt > 8000L) {
                        blankRecoveryRetries += 1
                        blankConsecutiveTicks = 0
                        lastBlankReloadAt = now
                        Toast.makeText(this, "Halaman kosong terdeteksi, memuat ulang otomatis…", Toast.LENGTH_SHORT).show()
                        binding.museWebView.reload()
                    }
                    return@runCatching
                } else {
                    blankConsecutiveTicks = 0
                }

                // #2 Track Auto-Approve click throttle
                if (obj.optString("autoClicked", "").isNotBlank()) {
                    lastAutoApproveAt = System.currentTimeMillis()
                }

                // #1 Save captured Usage/Token snapshot (throttled to avoid noisy disk writes)
                val usagePct = obj.optInt("usagePct", -1)
                val usageText = obj.optString("usageText", "")
                if (usagePct in 0..100 && System.currentTimeMillis() - lastUsageSavedAt > 30000L) {
                    lastUsageSavedAt = System.currentTimeMillis()
                    appStore.updateAccountUsage(currentAccountId, usagePct, usageText)
                }

                val accStatus = obj.optString("accountStatus", "")
                val step = obj.optString("step", "")
                val detail = obj.optString("detail", "")

                if (accStatus.isNotEmpty() && accStatus != lastDetectedAccountStatus) {
                    lastDetectedAccountStatus = accStatus
                    appStore.updateAccountStatusAuto(currentAccountId, accStatus, currentAccountEmail)
                    if (accStatus == "ready") {
                        Toast.makeText(this, "Akun terdeteksi Siap Pakai (Live)!", Toast.LENGTH_SHORT).show()
                    }
                }

                if (guidedWizardMode) {
                    if (step == "loading" && wizardLoadingSince > 0L && System.currentTimeMillis() - wizardLoadingSince > 15000L && lastWizardStep == "loading") {
                        binding.tvWzLoadingDesc.text = "Halaman membutuhkan waktu lebih lama. Ketuk 'Lihat Browser' atau 'Muat Ulang' di atas."
                    }
                    // Halaman tidak dikenali terlalu lama: tampilkan browser agar pengguna tidak terjebak.
                    if (wizardOverlayVisible && (lastWizardStep == "loading" || lastWizardStep == "submitting") &&
                        wizardLoadingSince > 0L && System.currentTimeMillis() - wizardLoadingSince > 45000L
                    ) {
                        browserAutoShown = true
                        wizardOverlayVisible = false
                        binding.wizardOverlay.visibility = View.GONE
                        binding.btnToggleWizard.text = "Kembali ke Wizard"
                        Toast.makeText(this, "Lanjutkan langsung di halaman Muse di bawah ini.", Toast.LENGTH_LONG).show()
                    }
                    when (step) {
                        "ready" -> {
                            guidedWizardMode = false
                            wizardOverlayVisible = false
                            binding.wizardOverlay.visibility = View.GONE
                            binding.btnToggleWizard.visibility = View.GONE
                        }
                        "captcha" -> {
                            wizardOverlayVisible = false
                            binding.wizardOverlay.visibility = View.GONE
                            binding.btnToggleWizard.text = "Kembali ke Wizard"
                            Toast.makeText(this, "Selesaikan verifikasi keamanan pada browser.", Toast.LENGTH_LONG).show()
                        }
                        "email", "otp", "identity", "error_modal", "submitting" -> {
                            // Sesaat setelah dikirim, halaman lama masih tampil: jangan kembali ke form yang sama.
                            val stillSubmitting = lastWizardStep == "submitting" && step == submittedFrom &&
                                System.currentTimeMillis() - wizardLoadingSince < 20000L
                            if (!stillSubmitting) {
                                if (browserAutoShown) {
                                    browserAutoShown = false
                                    wizardOverlayVisible = true
                                    binding.wizardOverlay.visibility = View.VISIBLE
                                    binding.btnToggleWizard.text = "Lihat Browser"
                                }
                                if (wizardOverlayVisible && step != lastWizardStep) {
                                    showWizardStep(step, detail)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun isBlockedStoreUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme == "market" || scheme == "intent") return true
        val host = uri.host?.lowercase() ?: return false
        return BLOCKED_STORE_HOSTS.any { host == it || host.endsWith(".$it") }
    }

    private fun isNavigableUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme == "about") return true
        if (scheme != "https") return false
        return !isBlockedStoreUri(uri)
    }

    private fun isAllowedUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme == "about") return true
        if (scheme != "https") return false
        if (isBlockedStoreUri(uri)) return false
        val host = uri.host?.lowercase() ?: return false
        return ALLOWED_SUFFIXES.any { host == it || host.endsWith(".$it") }
    }

    override fun onPause() {
        probeHandler.removeCallbacks(probeRunnable)
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (sessionIsolated && !isFinishing && !isDestroyed && ::binding.isInitialized) {
            probeHandler.removeCallbacks(probeRunnable)
            probeHandler.postDelayed(probeRunnable, 900L)
        }
    }

    override fun onDestroy() {
        probeHandler.removeCallbacks(probeRunnable)
        mediaBridge.release()
        SshSocksProxy.removeDropListener(proxyDropListener)
        fileUploadCallback?.onReceiveValue(null)
        fileUploadCallback = null
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        runCatching {
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = false
            audioManager?.mode = AudioManager.MODE_NORMAL
        }
        runCatching {
            if (::binding.isInitialized && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                WebViewCompat.getProfile(binding.museWebView).cookieManager.flush()
            }
        }
        CookieManager.getInstance().flush()
        if (::binding.isInitialized) {
            binding.museWebView.destroy()
        }
        super.onDestroy()
    }
}
