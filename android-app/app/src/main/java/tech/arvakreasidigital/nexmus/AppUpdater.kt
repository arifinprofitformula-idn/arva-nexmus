package tech.arvakreasidigital.nexmus

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

data class AndroidUpdateInfo(
    val currentVersion: String,
    val latestVersion: String,
    val releaseDate: String,
    val title: String,
    val downloadUrl: String,
    val fileName: String,
    val changes: List<String>,
    val updateAvailable: Boolean
)

object AppUpdater {

    private fun compareSemver(a: String, b: String): Int {
        val pa = a.trim().removePrefix("v").split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.trim().removePrefix("v").split(".").map { it.toIntOrNull() ?: 0 }
        val len = maxOf(pa.size, pb.size)
        for (i in 0 until len) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }

    suspend fun checkUpdate(): Result<AndroidUpdateInfo> = withContext(Dispatchers.IO) {
        runCatching {
            val baseUrl = BuildConfig.LICENSE_SERVER_URL.trimEnd('/')
            val url = URL("$baseUrl/api/desktop/releases")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 12000
                readTimeout = 12000
                setRequestProperty("User-Agent", "ArvaNexmus-Android/${BuildConfig.VERSION_NAME}")
            }
            val body = try {
                if (conn.responseCode >= 400) {
                    throw IllegalStateException("Server mengembalikan HTTP ${conn.responseCode}")
                }
                conn.inputStream.bufferedReader().use { it.readText() }
            } finally {
                conn.disconnect()
            }

            val root = JSONObject(body)
            val androidObj = root.optJSONObject("android")
                ?: throw IllegalStateException("Data rilis Android belum tersedia.")
            val latestVersion = androidObj.optString("version", BuildConfig.VERSION_NAME).trim()
            val fileName = androidObj.optString("fileName", "Arva-Nexmus-Android-$latestVersion.apk").trim()
            val rawUrl = androidObj.optString("downloadUrl", "").trim()
            val downloadUrl = when {
                rawUrl.startsWith("https://") -> rawUrl
                rawUrl.startsWith("/") -> "$baseUrl$rawUrl"
                else -> "$baseUrl/downloads/$fileName"
            }
            var releaseDate = androidObj.optString("releaseDate", "").trim()
            var title = "Arva Nexmus Android v$latestVersion"
            val changes = mutableListOf<String>()

            val releasesArr: JSONArray? = root.optJSONArray("releases")
            if (releasesArr != null) {
                var matched: JSONObject? = null
                for (i in 0 until releasesArr.length()) {
                    val item = releasesArr.optJSONObject(i) ?: continue
                    val v = item.optString("version", "").trim()
                    val fn = item.optString("fileName", "").trim()
                    if (v == latestVersion && (fn.endsWith(".apk", ignoreCase = true) || fn.isEmpty())) {
                        matched = item
                        break
                    }
                }
                if (matched == null) {
                    for (i in 0 until releasesArr.length()) {
                        val item = releasesArr.optJSONObject(i) ?: continue
                        if (item.optString("fileName", "").endsWith(".apk", ignoreCase = true)) {
                            matched = item
                            break
                        }
                    }
                }
                if (matched != null) {
                    if (releaseDate.isEmpty()) releaseDate = matched.optString("releaseDate", "").trim()
                    val t = matched.optString("title", "").trim()
                    if (t.isNotEmpty()) title = t
                    val ch = matched.optJSONArray("changes")
                    if (ch != null) {
                        for (j in 0 until ch.length()) {
                            val line = ch.optString(j, "").trim()
                            if (line.isNotEmpty()) changes.add(line)
                        }
                    }
                }
            }

            val currentVersion = BuildConfig.VERSION_NAME
            AndroidUpdateInfo(
                currentVersion = currentVersion,
                latestVersion = latestVersion,
                releaseDate = releaseDate,
                title = title,
                downloadUrl = downloadUrl,
                fileName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), ""),
                changes = changes,
                updateAvailable = compareSemver(latestVersion, currentVersion) > 0
            )
        }
    }

    suspend fun downloadApk(
        context: Context,
        info: AndroidUpdateInfo,
        onProgress: (percent: Int, label: String) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val baseUrl = BuildConfig.LICENSE_SERVER_URL.trimEnd('/')
            if (!info.downloadUrl.startsWith("$baseUrl/downloads/")) {
                throw IllegalArgumentException("Sumber unduhan pembaruan tidak valid.")
            }
            val dir = File(context.cacheDir, "updates").apply { mkdirs() }
            // Bersihkan APK lama di cache
            dir.listFiles()?.forEach { runCatching { it.delete() } }

            val outFile = File(dir, info.fileName.ifBlank { "Arva-Nexmus-Android-${info.latestVersion}.apk" })
            val conn = (URL(info.downloadUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 20000
                readTimeout = 30000
                setRequestProperty("User-Agent", "ArvaNexmus-Android/${BuildConfig.VERSION_NAME}")
            }
            try {
                if (conn.responseCode >= 400) {
                    throw IllegalStateException("Gagal mengunduh APK (HTTP ${conn.responseCode}).")
                }
                val total = conn.contentLengthLong
                var received = 0L
                var lastEmit = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buf = ByteArray(16384)
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            output.write(buf, 0, n)
                            received += n
                            val now = System.currentTimeMillis()
                            if (now - lastEmit >= 120L || (total > 0 && received >= total)) {
                                lastEmit = now
                                val pct = if (total > 0) ((received * 100L) / total).toInt().coerceIn(0, 100) else 0
                                val recMb = String.format("%.1f", received / (1024.0 * 1024.0))
                                val totMb = if (total > 0) String.format("%.1f", total / (1024.0 * 1024.0)) else "?"
                                onProgress(pct, "Mengunduh v${info.latestVersion}… $pct% ($recMb / $totMb MB)")
                            }
                        }
                        output.flush()
                    }
                }
                if (outFile.length() <= 0L) {
                    throw IllegalStateException("Berkas APK kosong.")
                }
                onProgress(100, "Unduhan selesai. Membuka pemasang Android…")
                outFile
            } finally {
                conn.disconnect()
            }
        }
    }

    /**
     * Membuka installer APK resmi Android via FileProvider.
     * Mengembalikan false jika izin "Install unknown apps" perlu diaktifkan dulu oleh pengguna.
     */
    fun launchApkInstaller(activity: Activity, apkFile: File): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(settingsIntent)
            return false
        }

        val apkUri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(installIntent)
        return true
    }
}
