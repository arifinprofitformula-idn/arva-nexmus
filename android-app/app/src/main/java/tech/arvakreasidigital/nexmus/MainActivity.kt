package tech.arvakreasidigital.nexmus

import android.content.Intent
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewFeature
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.launch
import tech.arvakreasidigital.nexmus.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var store: AppStore
    private lateinit var licenseClient: LicenseClient
    private var searchQuery: String = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        // Ensure light status bar icons on Midnight Navy header & safe Android 15 edge-to-edge insets
        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = false
        val headerBaseTop = binding.headerBar.paddingTop
        val navBaseBottom = binding.bottomNav.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { _, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            binding.headerBar.setPadding(
                binding.headerBar.paddingLeft,
                headerBaseTop + sys.top,
                binding.headerBar.paddingRight,
                binding.headerBar.paddingBottom
            )
            binding.bottomNav.setPadding(
                binding.bottomNav.paddingLeft,
                binding.bottomNav.paddingTop,
                binding.bottomNav.paddingRight,
                navBaseBottom + sys.bottom
            )
            insets
        }

        store = AppStore(this)
        licenseClient = LicenseClient(this)

        if (!licenseClient.isActivatedLocally()) {
            startActivity(Intent(this, ActivationActivity::class.java))
            finish()
            return
        }

        setupNavigation()
        setupActions()
        loadVpsForm()
        refreshUi()
    }

    override fun onResume() {
        super.onResume()
        refreshUi()
    }

    private fun setupNavigation() {
        binding.bottomNav.setOnItemSelectedListener { item ->
            binding.tabOverview.visibility = if (item.itemId == R.id.nav_overview) View.VISIBLE else View.GONE
            binding.tabAccounts.visibility = if (item.itemId == R.id.nav_accounts) View.VISIBLE else View.GONE
            binding.tabConnection.visibility = if (item.itemId == R.id.nav_connection) View.VISIBLE else View.GONE
            binding.tabLicense.visibility = if (item.itemId == R.id.nav_license) View.VISIBLE else View.GONE
            refreshUi()
            true
        }
    }

    private fun setupActions() {
        binding.btnHeaderQuickAdd.setOnClickListener { showAddAccountDialog() }
        binding.btnOverviewAdd.setOnClickListener { showAddAccountDialog() }
        binding.btnOverviewConn.setOnClickListener {
            binding.bottomNav.selectedItemId = R.id.nav_connection
        }

        binding.etSearchAccount.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                searchQuery = s?.toString()?.trim().orEmpty()
                renderAccounts()
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        binding.btnSaveVps.setOnClickListener {
            val profile = readVpsForm()
            store.saveVpsProfile(profile)
            Toast.makeText(this, "Pengaturan server disimpan.", Toast.LENGTH_SHORT).show()
        }

        binding.btnToggleProxy.setOnClickListener {
            if (SshSocksProxy.isConnected()) {
                SshSocksProxy.disconnect()
                Toast.makeText(this, "Koneksi VPS diputuskan.", Toast.LENGTH_SHORT).show()
                refreshUi()
            } else {
                val profile = readVpsForm()
                store.saveVpsProfile(profile)
                binding.btnToggleProxy.isEnabled = false
                binding.btnToggleProxy.text = "Menghubungkan…"
                lifecycleScope.launch {
                    val res = SshSocksProxy.connect(profile)
                    binding.btnToggleProxy.isEnabled = true
                    Toast.makeText(this@MainActivity, res.message, Toast.LENGTH_LONG).show()
                    refreshUi()
                }
            }
        }

        binding.btnCheckIp.setOnClickListener {
            binding.btnCheckIp.isEnabled = false
            binding.tvIpResult.visibility = View.VISIBLE
            binding.tvIpResult.text = "Memeriksa IP HP & IP Tunnel VPS…"
            lifecycleScope.launch {
                val r = SshSocksProxy.checkIps()
                binding.btnCheckIp.isEnabled = true
                binding.tvIpResult.text = buildString {
                    appendLine(r.summary)
                    appendLine("IP HP (Lokal)    : ${r.localIp}")
                    appendLine("IP Tunnel SOCKS5 : ${r.proxyIp}")
                    append("Negara Keluar    : ${r.country}")
                }
                binding.tvIpResult.setBackgroundColor(
                    ContextCompat.getColor(
                        this@MainActivity,
                        if (r.safe) R.color.brand_success_bg else R.color.brand_muted_bg
                    )
                )
            }
        }

        binding.btnDeactivateLicense.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("Lepas Lisensi?")
                .setMessage("Lisensi akan dilepas dari HP ini agar bisa dipakai di perangkat lain.")
                .setNegativeButton("Batal", null)
                .setPositiveButton("Lepas Lisensi") { _, _ ->
                    SshSocksProxy.disconnect()
                    lifecycleScope.launch {
                        val res = licenseClient.deactivate()
                        Toast.makeText(this@MainActivity, res.message, Toast.LENGTH_SHORT).show()
                        startActivity(Intent(this@MainActivity, ActivationActivity::class.java))
                        finish()
                    }
                }
                .show()
        }
    }

    private fun loadVpsForm() {
        val p = store.loadVpsProfile()
        val isUdp = p.connectionMode == "socks5udp"
        binding.swUdpMode.isChecked = isUdp
        binding.etVpsIp.setText(p.vpsIp)
        binding.etSshPort.setText((if (isUdp) p.udpPort else p.sshPort).toString())
        binding.etSshUser.setText(if (isUdp) p.udpUser else p.sshUser)
        binding.etSshPassword.setText(if (isUdp) p.udpPassword else p.sshPassword)
        binding.etLocalPort.setText(p.localPort.toString())

        binding.swUdpMode.setOnCheckedChangeListener { _, checked ->
            val cur = store.loadVpsProfile()
            binding.etSshPort.setText((if (checked) cur.udpPort else cur.sshPort).toString())
            binding.etSshUser.setText(if (checked) cur.udpUser else cur.sshUser)
            binding.etSshPassword.setText(if (checked) cur.udpPassword else cur.sshPassword)
        }
    }

    private fun readVpsForm(): VpsProfile {
        val prev = store.loadVpsProfile()
        val isUdp = binding.swUdpMode.isChecked
        val ip = binding.etVpsIp.text?.toString()?.trim().orEmpty()
        val portNum = binding.etSshPort.text?.toString()?.toIntOrNull() ?: if (isUdp) 10808 else 22
        val userStr = binding.etSshUser.text?.toString()?.trim().orEmpty()
        val passStr = binding.etSshPassword.text?.toString().orEmpty()
        val localPort = binding.etLocalPort.text?.toString()?.toIntOrNull() ?: 1080
        return if (isUdp) {
            prev.copy(
                connectionMode = "socks5udp",
                vpsIp = ip,
                udpPort = portNum,
                udpUser = userStr.ifEmpty { "arva" },
                udpPassword = passStr,
                localPort = localPort
            )
        } else {
            prev.copy(
                connectionMode = "ssh",
                vpsIp = ip,
                sshPort = portNum,
                sshUser = userStr.ifEmpty { "root" },
                sshPassword = passStr,
                localPort = localPort
            )
        }
    }

    private fun refreshUi() {
        val accounts = store.listAccounts()
        val connected = SshSocksProxy.isConnected()

        binding.tvKpiTotal.text = accounts.size.toString()
        binding.tvKpiConn.text = if (connected) "Terhubung" else "Offline"
        binding.tvHeaderProxyStatus.text = if (connected) {
            "Terhubung · VPS ${SshSocksProxy.getActiveVpsIp()}"
        } else {
            "Tidak Terhubung"
        }
        binding.tvHeaderProxyStatus.setTextColor(
            ContextCompat.getColor(
                this,
                if (connected) R.color.brand_emerald else R.color.brand_text_muted_light
            )
        )

        binding.btnToggleProxy.text = if (connected) "Putuskan Koneksi" else "Hubungkan"
        binding.btnToggleProxy.setBackgroundColor(
            ContextCompat.getColor(this, if (connected) R.color.brand_danger else R.color.brand_primary)
        )
        binding.tvProxySummary.text = if (connected) {
            "Terhubung ke VPS ${SshSocksProxy.getActiveVpsIp()} lewat SOCKS5 lokal :${SshSocksProxy.getActivePort()}."
        } else {
            "Tidak Terhubung — atur server VPS lalu ketuk Hubungkan."
        }

        val lic = licenseClient.getCachedLicense()
        binding.tvLicenseInfo.text = buildString {
            appendLine("Kunci Lisensi : ${lic?.key ?: "—"}")
            appendLine("Pemilik       : ${lic?.ownerName ?: "—"}")
            appendLine("Kuota         : ${lic?.usedDevices ?: 0} / ${lic?.maxDevices ?: 1} perangkat")
            appendLine("ID Perangkat  : ${licenseClient.getDeviceId()}")
            append("Versi Aplikasi: v${BuildConfig.VERSION_NAME}")
        }

        renderAccounts()
    }

    private fun renderAccounts() {
        val all = store.listAccounts()
        renderAccountList(binding.listOverviewAccounts, all.take(5))

        val q = searchQuery.lowercase()
        val filtered = if (q.isEmpty()) all else all.filter {
            it.label.lowercase().contains(q) || it.email.lowercase().contains(q)
        }
        renderAccountList(binding.listAllAccounts, filtered)
    }

    private fun renderAccountList(container: LinearLayout, list: List<MuseAccount>) {
        container.removeAllViews()
        if (list.isEmpty()) {
            val empty = TextView(this).apply {
                text = "Belum ada akun. Ketuk \"+ Tambah Akun\" untuk mulai."
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.brand_text_secondary))
                textSize = 13f
                setPadding(8, 16, 8, 16)
            }
            container.addView(empty)
            return
        }

        val dp = resources.displayMetrics.density
        for (acc in list) {
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_surface_card)
                setPadding((14 * dp).toInt(), (14 * dp).toInt(), (14 * dp).toInt(), (14 * dp).toInt())
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = (10 * dp).toInt() }
            }

            val title = TextView(this).apply {
                text = acc.label
                textSize = 15f
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.brand_text))
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val sub = TextView(this).apply {
                text = acc.email.ifBlank { "Email belum diisi" }
                textSize = 12.5f
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.brand_text_secondary))
            }

            val actions = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (10 * dp).toInt() }
            }

            val btnOpen = MaterialButton(this).apply {
                text = "Buka Muse"
                isAllCaps = false
                textSize = 12f
                setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.brand_primary))
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.brand_surface))
                setOnClickListener { openMuse(acc, signup = false) }
            }

            val btnSignup = MaterialButton(this, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
                text = "Daftar"
                isAllCaps = false
                textSize = 12f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginStart = (6 * dp).toInt() }
                setOnClickListener { openMuse(acc, signup = true) }
            }

            val btnMore = MaterialButton(this, null, com.google.android.material.R.attr.borderlessButtonStyle).apply {
                text = "Lainnya"
                isAllCaps = false
                textSize = 12f
                setOnClickListener { showAccountOptions(acc) }
            }

            actions.addView(btnOpen)
            actions.addView(btnSignup)
            actions.addView(btnMore)

            card.addView(title)
            card.addView(sub)
            card.addView(actions)
            container.addView(card)
        }
    }

    private fun openMuse(acc: MuseAccount, signup: Boolean) {
        val profile = store.loadVpsProfile()
        val url = if (signup) profile.museSignupUrl else profile.museHomeUrl
        val intent = Intent(this, MuseBrowserActivity::class.java).apply {
            putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_ID, acc.id)
            putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_LABEL, acc.label)
            putExtra(MuseBrowserActivity.EXTRA_TARGET_URL, url)
        }
        startActivity(intent)
    }

    private fun showAddAccountDialog() {
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val p = (18 * resources.displayMetrics.density).toInt()
            setPadding(p, p / 2, p, 0)
        }
        val etLabel = EditText(this).apply { hint = "Nama akun (kosong = Muse 01, dst.)" }
        val etEmail = EditText(this).apply { hint = "Email akun (opsional)" }
        wrap.addView(etLabel)
        wrap.addView(etEmail)

        AlertDialog.Builder(this)
            .setTitle("Tambah Akun Baru")
            .setView(wrap)
            .setNegativeButton("Batal", null)
            .setPositiveButton("Tambah") { _, _ ->
                val acc = store.createAccount(etLabel.text.toString(), etEmail.text.toString())
                Toast.makeText(this, "Akun \"${acc.label}\" dibuat.", Toast.LENGTH_SHORT).show()
                refreshUi()
            }
            .show()
    }

    private fun showAccountOptions(acc: MuseAccount) {
        val items = arrayOf("Edit Akun", "Reset Session & Cookie", "Hapus Akun")
        AlertDialog.Builder(this)
            .setTitle(acc.label)
            .setItems(items) { _, which ->
                when (which) {
                    0 -> showEditAccountDialog(acc)
                    1 -> resetAccountSession(acc)
                    2 -> {
                        store.deleteAccount(acc.id)
                        resetAccountSession(acc, silent = true)
                        Toast.makeText(this, "Akun \"${acc.label}\" dihapus.", Toast.LENGTH_SHORT).show()
                        refreshUi()
                    }
                }
            }
            .show()
    }

    private fun showEditAccountDialog(acc: MuseAccount) {
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val p = (18 * resources.displayMetrics.density).toInt()
            setPadding(p, p / 2, p, 0)
        }
        val etLabel = EditText(this).apply { setText(acc.label); hint = "Nama akun" }
        val etEmail = EditText(this).apply { setText(acc.email); hint = "Email akun" }
        wrap.addView(etLabel)
        wrap.addView(etEmail)

        AlertDialog.Builder(this)
            .setTitle("Edit Akun")
            .setView(wrap)
            .setNegativeButton("Batal", null)
            .setPositiveButton("Simpan") { _, _ ->
                store.updateAccount(acc.id, etLabel.text.toString(), etEmail.text.toString(), acc.status)
                Toast.makeText(this, "Perubahan disimpan.", Toast.LENGTH_SHORT).show()
                refreshUi()
            }
            .show()
    }

    private fun resetAccountSession(acc: MuseAccount, silent: Boolean = false) {
        runCatching {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                ProfileStore.getInstance().deleteProfile("muse_${acc.id}")
            }
        }
        if (!silent) {
            Toast.makeText(this, "Session & cookie \"${acc.label}\" dibersihkan.", Toast.LENGTH_SHORT).show()
        }
    }
}
