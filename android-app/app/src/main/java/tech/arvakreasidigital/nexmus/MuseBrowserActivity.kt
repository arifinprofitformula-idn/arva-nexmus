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
import android.widget.Toast
import java.io.ByteArrayInputStream
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import tech.arvakreasidigital.nexmus.databinding.ActivityMuseBrowserBinding

class MuseBrowserActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_ACCOUNT_ID = "account_id"
        const val EXTRA_ACCOUNT_LABEL = "account_label"
        const val EXTRA_ACCOUNT_AVATAR = "account_avatar"
        const val EXTRA_TARGET_URL = "target_url"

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
    private var pendingAudioRequest: PermissionRequest? = null
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var closingDueToDrop: Boolean = false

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

        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID) ?: "default"
        val accountLabel = intent.getStringExtra(EXTRA_ACCOUNT_LABEL) ?: "Muse"
        val accountAvatar = intent.getStringExtra(EXTRA_ACCOUNT_AVATAR) ?: AvatarManager.DEFAULT_AVATAR
        val targetUrl = intent.getStringExtra(EXTRA_TARGET_URL) ?: "https://muse.ai/"

        AvatarManager.bindCircularAvatar(binding.ivBrowserAvatar, this, accountAvatar)
        binding.tvBrowserTitle.text = accountLabel
        binding.tvBrowserSubtitle.text =
            "Terisolasi · Anti-Bocor · Server ${SshSocksProxy.maskAddress(SshSocksProxy.getActiveVpsIp())}"

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        runCatching {
            audioManager?.mode = AudioManager.MODE_IN_COMMUNICATION
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = true
        }

        val webView = binding.museWebView

        // Per-account isolated cookie & storage profile on AndroidX WebKit (WebView 119+)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            runCatching {
                WebViewCompat.setProfile(webView, "muse_$accountId")
            }
        }

        // Pasang WebRTC Relay-Only Guard sebelum script halaman berjalan
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            runCatching {
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    WEBRTC_RELAY_GUARD_JS,
                    setOf("*")
                )
            }
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowContentAccess = true
            allowFileAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            loadWithOverviewMode = true
            useWideViewPort = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString =
                "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                binding.pbBrowser.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                binding.pbBrowser.progress = newProgress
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
                if (!SshSocksProxy.isConnected()) {
                    proxyDropListener("Koneksi VPS tidak aktif.")
                    return
                }
                view?.evaluateJavascript(WEBRTC_RELAY_GUARD_JS, null)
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
                return !isAllowedUri(uri)
            }
        }

        binding.btnBrowserReload.setOnClickListener { webView.reload() }
        binding.btnBrowserClose.setOnClickListener { finish() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        webView.loadUrl(targetUrl)
    }

    private fun isAllowedUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme == "about") return true
        if (scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        return ALLOWED_SUFFIXES.any { host == it || host.endsWith(".$it") }
    }

    override fun onDestroy() {
        SshSocksProxy.removeDropListener(proxyDropListener)
        fileUploadCallback?.onReceiveValue(null)
        fileUploadCallback = null
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        runCatching {
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = false
            audioManager?.mode = AudioManager.MODE_NORMAL
        }
        CookieManager.getInstance().flush()
        if (::binding.isInitialized) {
            binding.museWebView.destroy()
        }
        super.onDestroy()
    }
}
