package tech.arvakreasidigital.nexmus

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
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
    }

    private lateinit var binding: ActivityMuseBrowserBinding
    private var pendingAudioRequest: PermissionRequest? = null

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
        binding = ActivityMuseBrowserBinding.inflate(layoutInflater)
        setContentView(binding.root)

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
        binding.tvBrowserSubtitle.text = if (SshSocksProxy.isConnected()) {
            "Terisolasi · Server ${SshSocksProxy.maskAddress(SshSocksProxy.getActiveVpsIp())}"
        } else {
            "Terisolasi · Koneksi Lokal"
        }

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

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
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
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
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
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        runCatching {
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = false
            audioManager?.mode = AudioManager.MODE_NORMAL
        }
        CookieManager.getInstance().flush()
        binding.museWebView.destroy()
        super.onDestroy()
    }
}
