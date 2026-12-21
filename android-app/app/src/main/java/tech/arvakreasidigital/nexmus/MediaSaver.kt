package tech.arvakreasidigital.nexmus

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.widget.Toast
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Menyimpan media dari browser Muse ke ponsel.
 * Unduhan jaringan selalu lewat proxy lokal ke VPS; tidak pernah langsung.
 */
object MediaSaver {
    private const val TAG = "MediaSaver"
    private const val FOLDER = "Arva Nexmus"
    private const val MAX_REDIRECTS = 5

    private val executor = Executors.newFixedThreadPool(2)
    private val main = Handler(Looper.getMainLooper())

    fun toast(context: Context, message: String) {
        val app = context.applicationContext
        main.post { Toast.makeText(app, message, Toast.LENGTH_SHORT).show() }
    }

    /** Unduh tautan https memakai sesi (cookie) akun yang sedang dibuka saja. */
    fun saveFromUrl(
        context: Context,
        url: String,
        userAgent: String,
        contentDisposition: String?,
        mimeType: String?,
        cookies: CookieManager
    ) {
        val app = context.applicationContext
        val server = SshSocksProxy.getActiveVpsIp()
        toast(app, "Mengunduh…")
        executor.execute {
            var temp: File? = null
            try {
                var current = URL(url)
                var hops = 0
                while (true) {
                    check(current.protocol == "https") { "Tautan tidak aman." }
                    check(SshSocksProxy.isConnected() && SshSocksProxy.getActiveVpsIp() == server) {
                        "Koneksi VPS terputus."
                    }
                    val proxy = Proxy(
                        Proxy.Type.SOCKS,
                        InetSocketAddress("127.0.0.1", SshSocksProxy.getActivePort())
                    )
                    val conn = current.openConnection(proxy) as HttpURLConnection
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 20000
                    conn.readTimeout = 60000
                    conn.setRequestProperty("User-Agent", userAgent)
                    cookies.getCookie(current.toString())?.let { conn.setRequestProperty("Cookie", it) }
                    try {
                        val code = conn.responseCode
                        if (code in 300..399) {
                            val next = conn.getHeaderField("Location") ?: error("Pengalihan tidak lengkap.")
                            check(++hops <= MAX_REDIRECTS) { "Terlalu banyak pengalihan." }
                            current = URL(current, next)
                            continue
                        }
                        check(code in 200..299) { "Server menjawab $code." }
                        val type = conn.contentType?.substringBefore(';')?.trim()
                            ?.takeIf { it.isNotEmpty() } ?: mimeType.orEmpty()
                        val name = URLUtil.guessFileName(
                            current.toString(),
                            conn.getHeaderField("Content-Disposition") ?: contentDisposition,
                            type
                        )
                        val file = File.createTempFile("media", null, app.cacheDir).also { temp = it }
                        conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
                        publish(app, file, name, type)
                        break
                    } finally {
                        conn.disconnect()
                    }
                }
            } catch (e: Exception) {
                fail(app, e)
            } finally {
                temp?.delete()
            }
        }
    }

    /** Untuk tautan data: yang isinya sudah ada di dalam alamat. */
    fun saveFromDataUrl(context: Context, url: String, suggestedName: String?) {
        val app = context.applicationContext
        executor.execute {
            var temp: File? = null
            try {
                val header = url.substringBefore(',')
                check(header.endsWith(";base64")) { "Format data tidak didukung." }
                val type = header.removePrefix("data:").substringBefore(';')
                val bytes = Base64.decode(url.substringAfter(','), Base64.DEFAULT)
                val file = File.createTempFile("media", null, app.cacheDir).also { temp = it }
                file.writeBytes(bytes)
                publish(app, file, suggestedName.orEmpty(), type)
            } catch (e: Exception) {
                fail(app, e)
            } finally {
                temp?.delete()
            }
        }
    }

    fun fail(context: Context, e: Exception) {
        // Alamat unduhan sengaja tidak dicatat.
        Log.w(TAG, "Gagal menyimpan media: ${e.javaClass.simpleName}")
        val detail = if (e is IllegalStateException) " ${e.message}" else ""
        toast(context, "Gagal menyimpan file.$detail")
    }

    /** Pindahkan file sementara ke Galeri/Unduhan, folder "Arva Nexmus". */
    fun publish(context: Context, source: File, rawName: String, rawType: String) {
        val app = context.applicationContext
        val map = MimeTypeMap.getSingleton()
        var name = rawName.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().trimStart('.').takeLast(120)
        var type = rawType.lowercase(Locale.US)
        if (type.isBlank() || type == "application/octet-stream") {
            type = map.getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase(Locale.US)) ?: type
        }
        val extension = map.getExtensionFromMimeType(type)
        if (name.isBlank() || name.startsWith("downloadfile")) {
            name = "muse_" + SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        }
        if (extension != null && (!name.contains('.') || name.endsWith(".bin"))) {
            name = name.removeSuffix(".bin") + ".$extension"
        }

        val (directory, label) = when {
            type.startsWith("image/") -> Environment.DIRECTORY_PICTURES to "Galeri"
            type.startsWith("video/") -> Environment.DIRECTORY_MOVIES to "Galeri"
            type.startsWith("audio/") -> Environment.DIRECTORY_MUSIC to "Musik"
            else -> Environment.DIRECTORY_DOWNLOADS to "Unduhan"
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val collection = when (directory) {
                Environment.DIRECTORY_PICTURES -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                Environment.DIRECTORY_MOVIES -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                Environment.DIRECTORY_MUSIC -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
            }
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                if (type.isNotBlank()) put(MediaStore.MediaColumns.MIME_TYPE, type)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "$directory/$FOLDER")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val resolver = app.contentResolver
            val uri = resolver.insert(collection, values) ?: error("Penyimpanan menolak file.")
            try {
                resolver.openOutputStream(uri)!!.use { out -> source.inputStream().use { it.copyTo(out) } }
                resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        } else {
            @Suppress("DEPRECATION")
            val folder = File(Environment.getExternalStoragePublicDirectory(directory), FOLDER)
            folder.mkdirs()
            var target = File(folder, name)
            if (target.exists()) target = File(folder, "${System.currentTimeMillis()}_$name")
            source.copyTo(target)
            MediaScannerConnection.scanFile(app, arrayOf(target.path), arrayOf(type.ifBlank { null }), null)
        }
        toast(app, "Tersimpan di $label (folder $FOLDER)")
    }
}
