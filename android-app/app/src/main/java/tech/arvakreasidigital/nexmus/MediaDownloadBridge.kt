package tech.arvakreasidigital.nexmus

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Menghubungkan unduhan WebView ke MediaSaver.
 * File blob: hanya ada di dalam halaman, jadi isinya dikirim bertahap lewat pesan
 * yang dibatasi ke origin Muse dan diberi token sekali pakai.
 * Harus dibuat di dalam onCreate (registrasi izin).
 */
class MediaDownloadBridge(private val activity: AppCompatActivity) {

    private class Transfer(val token: String, val file: File, val name: String, var type: String = "")

    private var transfer: Transfer? = null
    private var pendingAfterPermission: (() -> Unit)? = null

    private val storagePermission = activity.registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val action = pendingAfterPermission
        pendingAfterPermission = null
        if (granted) action?.invoke()
        else MediaSaver.toast(activity, "Izin penyimpanan diperlukan untuk menyimpan file.")
    }

    @SuppressLint("RequiresFeature")
    fun attach(webView: WebView, cookies: CookieManager) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView, BRIDGE, ORIGINS) { _, message, _, isMainFrame, reply ->
                if (isMainFrame) onMessage(message.data, reply)
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, CAPTURE_JS, ORIGINS)
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            withStorageAccess {
                when (Uri.parse(url).scheme?.lowercase()) {
                    "https" -> MediaSaver.saveFromUrl(
                        activity, url, userAgent, contentDisposition, mimeType, cookies
                    )
                    "data" -> MediaSaver.saveFromDataUrl(activity, url, null)
                    "blob" -> requestBlob(webView, url)
                    else -> MediaSaver.toast(activity, "Jenis unduhan ini belum didukung.")
                }
            }
        }

        // Cadangan bila halaman tidak punya tombol unduh: tekan lama pada gambar.
        webView.setOnLongClickListener {
            val hit = webView.hitTestResult
            val isImage = hit.type == WebView.HitTestResult.IMAGE_TYPE ||
                hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
            val url = hit.extra
            if (!isImage || url == null || !(url.startsWith("https://") || url.startsWith("data:"))) {
                return@setOnLongClickListener false
            }
            AlertDialog.Builder(activity)
                .setTitle("Simpan gambar ke ponsel?")
                .setPositiveButton("Simpan") { _, _ ->
                    withStorageAccess {
                        if (url.startsWith("data:")) {
                            MediaSaver.saveFromDataUrl(activity, url, null)
                        } else {
                            MediaSaver.saveFromUrl(
                                activity, url, webView.settings.userAgentString, null, null, cookies
                            )
                        }
                    }
                }
                .setNegativeButton("Batal", null)
                .show()
            true
        }
    }

    fun release() {
        transfer?.file?.delete()
        transfer = null
    }

    // Android 8 dan 9 butuh izin untuk menulis ke folder publik.
    private fun withStorageAccess(action: () -> Unit) {
        val needsPermission = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        if (needsPermission) {
            pendingAfterPermission = action
            storagePermission.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        } else {
            action()
        }
    }

    private fun requestBlob(webView: WebView, url: String) {
        if (transfer != null) {
            MediaSaver.toast(activity, "Tunggu unduhan sebelumnya selesai.")
            return
        }
        val token = UUID.randomUUID().toString()
        MediaSaver.toast(activity, "Menyimpan…")
        val script = "window.__arvaSendBlob ? window.__arvaSendBlob(" +
            "${JSONObject.quote(url)}, ${JSONObject.quote(token)}) : false"
        transfer = Transfer(token, File.createTempFile("media", null, activity.cacheDir), "")
        webView.evaluateJavascript(script) { result ->
            if (result != "true" && transfer?.token == token) {
                release()
                MediaSaver.toast(activity, "Gagal menyimpan file. Muat ulang halaman lalu coba lagi.")
            }
        }
    }

    private fun onMessage(data: String?, reply: JavaScriptReplyProxy) {
        val active = transfer ?: return
        val message = runCatching { JSONObject(data ?: return) }.getOrNull() ?: return
        if (message.optString("token") != active.token) return
        try {
            when (message.optString("kind")) {
                "start" -> {
                    active.type = message.optString("type")
                    transfer = Transfer(active.token, active.file, message.optString("name"), active.type)
                    reply.postMessage("next")
                }
                "chunk" -> {
                    active.file.appendBytes(Base64.decode(message.getString("data"), Base64.DEFAULT))
                    reply.postMessage("next")
                }
                "end" -> {
                    transfer = null
                    Thread {
                        try {
                            MediaSaver.publish(activity, active.file, active.name, active.type)
                        } catch (e: Exception) {
                            MediaSaver.fail(activity, e)
                        } finally {
                            active.file.delete()
                        }
                    }.start()
                }
                else -> {
                    release()
                    MediaSaver.toast(activity, "Gagal membaca file dari halaman.")
                }
            }
        } catch (e: Exception) {
            release()
            MediaSaver.fail(activity, e)
        }
    }

    private companion object {
        const val BRIDGE = "arvaMedia"

        val ORIGINS = setOf(
            "https://muse.ai",
            "https://*.muse.ai",
            "https://meta.ai",
            "https://*.meta.ai"
        )

        // Simpan referensi blob (halaman sering mencabut URL-nya segera) dan nama file-nya.
        const val CAPTURE_JS = """
            (function() {
              if (window.__arvaSendBlob) return;
              var blobs = new Map(), names = new Map();
              var create = URL.createObjectURL.bind(URL);
              URL.createObjectURL = function(obj) {
                var url = create(obj);
                if (obj instanceof Blob) {
                  blobs.set(url, obj);
                  if (blobs.size > 8) blobs.delete(blobs.keys().next().value);
                }
                return url;
              };
              function remember(a) {
                if (a && a.href && a.getAttribute('download')) names.set(a.href, a.getAttribute('download'));
              }
              var click = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function() { remember(this); return click.apply(this, arguments); };
              document.addEventListener('click', function(e) {
                remember(e.target && e.target.closest ? e.target.closest('a[download]') : null);
              }, true);

              window.__arvaSendBlob = function(url, token) {
                var port = window.arvaMedia;
                var blob = blobs.get(url);
                if (!port || !blob) return false;
                var offset = 0, size = 524288;
                function post(o) { o.token = token; port.postMessage(JSON.stringify(o)); }
                port.onmessage = function() {
                  if (offset >= blob.size) { post({ kind: 'end' }); return; }
                  var reader = new FileReader();
                  reader.onload = function() {
                    var s = String(reader.result);
                    post({ kind: 'chunk', data: s.slice(s.indexOf(',') + 1) });
                  };
                  reader.onerror = function() { post({ kind: 'error' }); };
                  var part = blob.slice(offset, offset + size);
                  offset += size;
                  reader.readAsDataURL(part);
                };
                post({ kind: 'start', type: blob.type || '', name: names.get(url) || '' });
                return true;
              };
            })();
        """
    }
}
