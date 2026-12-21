package tech.arvakreasidigital.nexmus

import android.graphics.Typeface
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/** Daftar server di tab Koneksi beserta import massal. */
class ServerListController(
    private val activity: AppCompatActivity,
    private val store: AppStore,
    private val list: LinearLayout,
    private val onSelect: (serverId: String) -> Unit,
    private val onChanged: (message: String) -> Unit
) {
    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density).toInt()
    private fun color(id: Int) = ContextCompat.getColor(activity, id)

    private fun text(value: String, size: Float, colorId: Int, bold: Boolean = false) =
        TextView(activity).apply {
            text = value
            textSize = size
            setTextColor(color(colorId))
            if (bold) setTypeface(null, Typeface.BOLD)
        }

    fun render() {
        list.removeAllViews()
        val servers = store.listServers()
        val activeId = store.loadVpsProfile().id
        val usage = store.listAccounts().groupingBy { store.serverFor(it).id }.eachCount()
        for (server in servers) {
            val selected = server.id == activeId
            val address = if (server.vpsIp.isBlank()) "Belum diisi" else SshSocksProxy.maskAddress(server.vpsIp)
            val detail = "$address · ${usage[server.id] ?: 0} akun"

            val row = LinearLayout(activity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(52)
                isClickable = true
                isFocusable = true
                contentDescription = "${server.displayProfileName()}, $detail" + if (selected) ", dipilih" else ""
                setOnClickListener { if (!selected) onSelect(server.id) }
            }
            row.addView(
                text(if (selected) "●" else "○", 18f, if (selected) R.color.brand_emerald else R.color.color_text_secondary),
                LinearLayout.LayoutParams(dp(28), WRAP_CONTENT)
            )
            row.addView(
                LinearLayout(activity).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(text(server.displayProfileName(), 14f, R.color.color_text_primary, bold = selected))
                    addView(text(detail, 12f, R.color.color_text_secondary))
                },
                LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f)
            )
            if (selected && servers.size > 1) {
                row.addView(text("Hapus", 13f, R.color.color_danger_text, bold = true).apply {
                    setPadding(dp(12), dp(14), 0, dp(14))
                    setOnClickListener { confirmDelete(server, usage[server.id] ?: 0) }
                })
            }
            list.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
    }

    private fun confirmDelete(server: VpsProfile, accountCount: Int) {
        val fallback = store.listServers().first { it.id != server.id }.displayProfileName()
        val note = if (accountCount > 0) " $accountCount akun akan dipindah ke $fallback." else ""
        AlertDialog.Builder(activity)
            .setTitle("Hapus ${server.displayProfileName()}?")
            .setMessage("Server ini dihapus dari daftar.$note")
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton("Hapus") { _, _ ->
                if (SshSocksProxy.getActiveProfile()?.id == server.id) SshSocksProxy.disconnect()
                store.deleteServer(server.id)
                onChanged("Server dihapus.")
            }
            .show()
    }

    fun showImportDialog() {
        val prefix = EditText(activity).apply {
            hint = "Awalan nama, contoh: IP-US"
            setText("IP-US")
            isSingleLine = true
        }
        val input = EditText(activity).apply {
            hint = "IP:Port:User:Pass\n(satu baris per server)"
            minLines = 6
            maxLines = 10
            gravity = Gravity.TOP
            typeface = Typeface.MONOSPACE
            textSize = 13f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        }
        val distribute = CheckBox(activity).apply { text = "Bagikan ke semua akun secara berurutan" }
        val body = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(8), dp(22), 0)
            addView(text("Format: IP:Port:User:Pass, Nama|IP:Port|User|Pass, atau socks5://user:pass@ip:port", 12f, R.color.color_text_secondary))
            addView(prefix)
            addView(input)
            addView(distribute)
        }
        val dialog = AlertDialog.Builder(activity)
            .setTitle("Import massal server")
            .setView(ScrollView(activity).apply { addView(body) })
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton("Import", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val result = store.importSocksServers(input.text.toString(), prefix.text.toString())
                if (result.added.isEmpty()) {
                    input.error = "Tidak ada baris baru yang valid."
                    return@setOnClickListener
                }
                if (distribute.isChecked) store.distributeServers(result.added)
                val skipped = if (result.skipped > 0) " (${result.skipped} baris dilewati)" else ""
                dialog.dismiss()
                onChanged("${result.added.size} server diimport$skipped.")
            }
        }
        dialog.show()
    }
}
