package tech.arvakreasidigital.nexmus

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.appcompat.app.AlertDialog
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * Sesi tiap akun hanya terpisah bila WebView mendukung MULTI_PROFILE.
 * Tanpa itu semua akun berbagi satu sesi, sehingga akun TIDAK boleh dibuka.
 */
object SessionIsolation {
    fun isSupported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    fun showUnsupportedDialog(activity: Activity, onDismiss: () -> Unit = {}) {
        val current = WebViewCompat.getCurrentWebViewPackage(activity)
        val pkg = current?.packageName ?: "com.google.android.webview"
        val version = current?.versionName ?: "tidak diketahui"
        AlertDialog.Builder(activity)
            .setTitle("Perbarui Android System WebView")
            .setMessage(
                "Perangkat ini belum bisa memisahkan sesi tiap akun, sehingga akun lain yang sudah login " +
                    "bisa tampil. Demi keamanan, akun tidak dibuka.\n\n" +
                    "Versi WebView saat ini: $version\n" +
                    "Perbarui Android System WebView lewat Play Store, lalu buka aplikasi lagi."
            )
            .setPositiveButton("Perbarui") { _, _ ->
                try {
                    activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")))
                } catch (_: ActivityNotFoundException) {
                    activity.startActivity(
                        Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg"))
                    )
                }
            }
            .setNegativeButton("Tutup", null)
            .setOnDismissListener { onDismiss() }
            .show()
    }
}
