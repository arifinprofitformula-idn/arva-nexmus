package tech.arvakreasidigital.nexmus

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import tech.arvakreasidigital.nexmus.databinding.ActivityMuseBrowserBinding

class MuseBrowserActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_ACCOUNT_ID = "account_id"
        const val EXTRA_ACCOUNT_LABEL = "account_label"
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

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMuseBrowserBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID) ?: "default"
        val accountLabel = intent.getStringExtra(EXTRA_ACCOUNT_LABEL) ?: "Muse"
        val targetUrl = intent.getStringExtra(EXTRA_TARGET_URL) ?: "https://muse.ai/"

        binding.tvBrowserTitle.text = accountLabel
        binding.tvBrowserSubtitle.text = if (SshSocksProxy.isConnected()) {
            "Terisolasi · VPS ${SshSocksProxy.getActiveVpsIp()}"
        } else {
            "Terisolasi · Koneksi Lokal"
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
        CookieManager.getInstance().flush()
        binding.museWebView.destroy()
        super.onDestroy()
    }
}
