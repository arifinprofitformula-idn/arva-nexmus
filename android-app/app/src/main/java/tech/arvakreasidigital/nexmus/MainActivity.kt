package tech.arvakreasidigital.nexmus

import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.util.Patterns
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.view.inputmethod.InputMethodManager
import android.widget.ArrayAdapter
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewFeature
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import tech.arvakreasidigital.nexmus.databinding.ActivityMainBinding
import tech.arvakreasidigital.nexmus.databinding.ItemAccountCardBinding
import tech.arvakreasidigital.nexmus.databinding.SheetAccountEditorBinding
import tech.arvakreasidigital.nexmus.databinding.SheetAccountOptionsBinding
import tech.arvakreasidigital.nexmus.databinding.SheetAvatarPickerBinding
import tech.arvakreasidigital.nexmus.databinding.SheetMuseNetworkBinding
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val STATE_TAB_ID = "state_tab_id"
        private const val STATE_SEARCH_QUERY = "state_search_query"
        private const val STATE_SERVER_EXPANDED = "state_server_expanded"
        private const val STATE_TECH_EXPANDED = "state_tech_expanded"
        private const val STATE_MANAGE_EXPANDED = "state_manage_expanded"
        private const val STATE_REVEAL_IP = "state_reveal_ip"
        private const val ACADEMY_URL = "https://nexmus.arvakreasidigital.tech/app#bonuses"
    }

    private lateinit var binding: ActivityMainBinding
    private lateinit var store: AppStore
    private lateinit var licenseClient: LicenseClient

    private var activeTabId: Int = R.id.nav_overview
    private var keyboardOpen = false
    private var searchQuery: String = ""
    private var isServerExpanded: Boolean = false
    private var isTechExpanded: Boolean = false
    private var isManageExpanded: Boolean = false
    private var revealFullIp: Boolean = false

    private var loadingVpsForm: Boolean = false
    private var isVpsFormDirty: Boolean = false
    private var suppressNavSelection: Boolean = false

    // Double-tap guards for async operations
    private var isConnectingProxy: Boolean = false
    private var isCheckingConnection: Boolean = false
    private var isDeactivatingLicense: Boolean = false
    private var isUploadingAvatar: Boolean = false
    private var isOpeningBrowser: Boolean = false
    private var isCheckingUpdate: Boolean = false
    private var isDownloadingUpdate: Boolean = false
    private var updateBannerDismissed: Boolean = false
    private var latestUpdateInfo: AndroidUpdateInfo? = null
    private var pendingInstallApk: java.io.File? = null

    private var activeBottomSheet: BottomSheetDialog? = null
    private val serverList by lazy {
        ServerListController(this, store, binding.listServers, ::selectServer) { message ->
            loadVpsForm()
            showToast(message)
            refreshUi()
        }
    }
    private var pendingAvatarUploadCallback: ((CustomAvatarUploadResult) -> Unit)? = null

    private val avatarImagePicker = registerForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        val callback = pendingAvatarUploadCallback ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        if (isUploadingAvatar) return@registerForActivityResult
        isUploadingAvatar = true
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                AvatarManager.importCustomImage(this@MainActivity, uri)
            }
            isUploadingAvatar = false
            callback(result)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        ThemePref.applySavedTheme(this)
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        store = AppStore(this)
        licenseClient = LicenseClient(this)

        if (!licenseClient.isActivatedLocally() || licenseClient.isExpired()) {
            startActivity(Intent(this, ActivationActivity::class.java))
            finish()
            return
        }

        setupSystemBarsAndInsets()

        val savedProfile = store.loadVpsProfile()
        if (savedInstanceState != null) {
            activeTabId = savedInstanceState.getInt(STATE_TAB_ID, R.id.nav_overview)
            searchQuery = savedInstanceState.getString(STATE_SEARCH_QUERY, "")
            isServerExpanded = savedInstanceState.getBoolean(STATE_SERVER_EXPANDED, !savedProfile.isComplete())
            isTechExpanded = savedInstanceState.getBoolean(STATE_TECH_EXPANDED, false)
            isManageExpanded = savedInstanceState.getBoolean(STATE_MANAGE_EXPANDED, false)
            revealFullIp = savedInstanceState.getBoolean(STATE_REVEAL_IP, false)
        } else {
            activeTabId = ThemePref.getLastTab(this, R.id.nav_overview)
            isServerExpanded = !savedProfile.isComplete()
        }

        setupHeader()
        setupNavigation()
        setupOverviewActions()
        setupAccountsActions()
        setupConnectionActions()
        setupLicenseActions()
        setupUpdateActions()
        setupBackNavigation()

        if (searchQuery.isNotEmpty()) {
            binding.etSearchAccount.setText(searchQuery)
            binding.etSearchAccount.setSelection(searchQuery.length)
            binding.btnClearSearch.visibility = View.VISIBLE
        }

        loadVpsForm()
        applyCollapsibleStates(animate = false)

        suppressNavSelection = true
        binding.bottomNav.selectedItemId = activeTabId
        suppressNavSelection = false
        switchToTab(activeTabId, animate = false)
        refreshUi()
        checkAppUpdate(manual = false)
    }

    override fun onResume() {
        super.onResume()
        refreshUi()
        val pending = pendingInstallApk
        if (pending != null && pending.exists()) {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O ||
                packageManager.canRequestPackageInstalls()
            ) {
                pendingInstallApk = null
                runCatching { AppUpdater.launchApkInstaller(this, pending) }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(STATE_TAB_ID, activeTabId)
        outState.putString(STATE_SEARCH_QUERY, searchQuery)
        outState.putBoolean(STATE_SERVER_EXPANDED, isServerExpanded)
        outState.putBoolean(STATE_TECH_EXPANDED, isTechExpanded)
        outState.putBoolean(STATE_MANAGE_EXPANDED, isManageExpanded)
        outState.putBoolean(STATE_REVEAL_IP, revealFullIp)
    }

    override fun onDestroy() {
        activeBottomSheet?.dismiss()
        activeBottomSheet = null
        pendingAvatarUploadCallback = null
        super.onDestroy()
    }

    // ==================== SYSTEM BARS, INSETS & BACK HANDLING ====================

    private fun setupSystemBarsAndInsets() {
        val dark = ThemePref.isDarkMode(this)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }

        val headerBaseTop = binding.headerBar.paddingTop
        val headerBaseStart = binding.headerBar.paddingStart
        val headerBaseEnd = binding.headerBar.paddingEnd
        val navBaseBottom = binding.navWrapper.paddingBottom
        val navBaseStart = binding.navWrapper.paddingStart
        val navBaseEnd = binding.navWrapper.paddingEnd
        // Jarak navigasi sistem ditaruh di luar kapsul, bukan di dalamnya.
        ViewCompat.setOnApplyWindowInsetsListener(binding.bottomNav) { _, insets -> insets }

        ViewCompat.setOnApplyWindowInsetsListener(binding.mainRoot) { _, insets ->
            val sys = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val imeOpen = insets.isVisible(WindowInsetsCompat.Type.ime())

            binding.headerBar.setPaddingRelative(
                headerBaseStart + sys.left,
                headerBaseTop + sys.top,
                headerBaseEnd + sys.right,
                binding.headerBar.paddingBottom
            )

            // Hide bottom navigation cleanly while IME keyboard is open so Save buttons are never covered
            binding.bottomNav.visibility = if (imeOpen) View.GONE else View.VISIBLE
            keyboardOpen = imeOpen
            updateAddAccountFab()

            binding.navWrapper.visibility = if (imeOpen) View.GONE else View.VISIBLE
            binding.navWrapper.setPaddingRelative(
                navBaseStart + sys.left,
                binding.navWrapper.paddingTop,
                navBaseEnd + sys.right,
                navBaseBottom + sys.bottom
            )

            binding.tabContainer.setPadding(
                sys.left,
                0,
                sys.right,
                if (imeOpen) ime.bottom else 0
            )
            insets
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (hideKeyboardIfVisible()) return
                val sheet = activeBottomSheet
                if (sheet != null && sheet.isShowing) {
                    sheet.dismiss()
                    return
                }
                if (activeTabId == R.id.nav_connection && isVpsFormDirty) {
                    confirmDiscardUnsavedVpsChanges {
                        switchToTab(R.id.nav_overview, animate = true)
                    }
                    return
                }
                if (activeTabId != R.id.nav_overview) {
                    suppressNavSelection = true
                    binding.bottomNav.selectedItemId = R.id.nav_overview
                    suppressNavSelection = false
                    switchToTab(R.id.nav_overview, animate = true)
                    return
                }
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
            }
        })
    }

    private fun hideKeyboardIfVisible(): Boolean {
        val focused = currentFocus ?: return false
        val rootInsets = ViewCompat.getRootWindowInsets(binding.mainRoot) ?: return false
        if (!rootInsets.isVisible(WindowInsetsCompat.Type.ime())) return false
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.hideSoftInputFromWindow(focused.windowToken, 0)
        focused.clearFocus()
        return true
    }

    // ==================== SHARED CHROME: HEADER & BOTTOM NAV ====================

    private fun setupHeader() {
        updateThemeToggleIcon()
        binding.btnOpenAcademy.setOnClickListener {
            openAcademyPortal()
        }
        binding.btnThemeToggle.setOnClickListener {
            ThemePref.saveLastTab(this, activeTabId)
            ThemePref.toggleTheme(this)
            recreate()
        }
    }

    private fun openAcademyPortal() {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(ACADEMY_URL))
            startActivity(intent)
        } catch (_: Exception) {
            showToast("Tidak dapat membuka browser untuk Nexmus Academy.")
        }
    }

    private fun updateThemeToggleIcon() {
        val dark = ThemePref.isDarkMode(this)
        binding.btnThemeToggle.setImageResource(
            if (dark) R.drawable.ic_theme_sun else R.drawable.ic_theme_moon
        )
        binding.btnThemeToggle.contentDescription = getString(
            if (dark) R.string.cd_theme_to_light else R.string.cd_theme_to_dark
        )
    }

    // Saat belum ada akun, kartu kosong sudah punya tombol sendiri.
    private fun updateAddAccountFab() {
        val show = activeTabId == R.id.nav_accounts && !keyboardOpen && store.listAccounts().isNotEmpty()
        if (show) binding.fabAddAccount.show() else binding.fabAddAccount.hide()
    }

    private fun updateHeaderForTab(tabId: Int, accountCount: Int) {
        updateAddAccountFab()
        // Tab Akun hanya menampilkan pil jumlah, tanpa judul.
        val isAccountsTab = tabId == R.id.nav_accounts
        binding.tvHeaderTitle.visibility = if (isAccountsTab) View.GONE else View.VISIBLE
        binding.headerSpacer.visibility = if (isAccountsTab) View.VISIBLE else View.GONE
        when (tabId) {
            R.id.nav_overview -> {
                binding.ivHeaderMonogram.visibility = View.VISIBLE
                binding.tvHeaderTitle.text = getString(R.string.app_name)
                binding.tvHeaderTitle.textSize = 21f
                binding.tvHeaderCount.visibility = View.GONE
            }
            R.id.nav_accounts -> {
                binding.ivHeaderMonogram.visibility = View.GONE
                val connected = store.listAccounts().count { it.status == "ready" }
                binding.tvHeaderCount.text = "$connected Muse Terhubung"
                binding.tvHeaderCount.visibility = View.VISIBLE
            }
            R.id.nav_connection -> {
                binding.ivHeaderMonogram.visibility = View.GONE
                binding.tvHeaderTitle.text = getString(R.string.nav_connection)
                binding.tvHeaderTitle.textSize = 26f
                binding.tvHeaderCount.visibility = View.GONE
            }
            R.id.nav_license -> {
                binding.ivHeaderMonogram.visibility = View.GONE
                binding.tvHeaderTitle.text = getString(R.string.nav_license)
                binding.tvHeaderTitle.textSize = 26f
                binding.tvHeaderCount.visibility = View.GONE
            }
        }
    }

    private fun setupNavigation() {
        binding.bottomNav.setOnItemSelectedListener { item ->
            if (suppressNavSelection) return@setOnItemSelectedListener true
            if (item.itemId == activeTabId) return@setOnItemSelectedListener true

            if (activeTabId == R.id.nav_connection && isVpsFormDirty) {
                confirmDiscardUnsavedVpsChanges {
                    suppressNavSelection = true
                    binding.bottomNav.selectedItemId = item.itemId
                    suppressNavSelection = false
                    switchToTab(item.itemId, animate = true)
                }
                return@setOnItemSelectedListener false
            }

            switchToTab(item.itemId, animate = true)
            true
        }
    }

    private fun navigateToTab(tabId: Int, openServerSettings: Boolean = false) {
        if (openServerSettings) {
            isServerExpanded = true
            applyCollapsibleStates(animate = false)
        }
        if (activeTabId == tabId) {
            refreshUi()
            return
        }
        suppressNavSelection = true
        binding.bottomNav.selectedItemId = tabId
        suppressNavSelection = false
        switchToTab(tabId, animate = true)
    }

    private fun switchToTab(tabId: Int, animate: Boolean) {
        activeTabId = tabId
        ThemePref.saveLastTab(this, tabId)

        val targetView = when (tabId) {
            R.id.nav_accounts -> binding.scrollAccounts
            R.id.nav_connection -> binding.scrollConnection
            R.id.nav_license -> binding.scrollLicense
            else -> binding.scrollOverview
        }

        val allTabs = listOf(
            binding.scrollOverview,
            binding.scrollAccounts,
            binding.scrollConnection,
            binding.scrollLicense
        )
        for (v in allTabs) {
            v.visibility = if (v === targetView) View.VISIBLE else View.GONE
        }

        if (animate && ValueAnimator.areAnimatorsEnabled()) {
            val dy = 6f * resources.displayMetrics.density
            targetView.alpha = 0.25f
            targetView.translationY = dy
            targetView.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(180L)
                .setInterpolator(DecelerateInterpolator())
                .start()
        } else {
            targetView.alpha = 1f
            targetView.translationY = 0f
        }

        if (tabId == R.id.nav_overview) {
            binding.heroGlobeOverview.playEntranceOnce()
        } else if (tabId == R.id.nav_connection) {
            binding.heroGlobeConnection.playEntranceOnce()
        }

        refreshUi()
    }

    // ==================== TAB 1: RINGKASAN ACTIONS ====================

    private fun setupOverviewActions() {
        binding.btnOverviewConnAction.setOnClickListener {
            val status = SshSocksProxy.getStatus()
            val profile = store.loadVpsProfile()
            val shouldOpenSettings = status == ConnectionStatus.FAILED || !profile.isComplete()
            navigateToTab(R.id.nav_connection, openServerSettings = shouldOpenSettings)
        }

        binding.btnOverviewAllAccounts.setOnClickListener {
            navigateToTab(R.id.nav_accounts)
        }

        binding.btnOverviewLicenseStrip.setOnClickListener {
            navigateToTab(R.id.nav_license)
        }
    }

    // ==================== TAB 2: AKUN ACTIONS ====================

    private fun setupAccountsActions() {
        binding.fabAddAccount.setOnClickListener {
            showAccountEditorSheet(editingAccount = null)
        }

        binding.etSearchAccount.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                searchQuery = s?.toString()?.trim().orEmpty()
                binding.btnClearSearch.visibility = if (searchQuery.isEmpty()) View.GONE else View.VISIBLE
                renderAccountsLists()
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        binding.btnClearSearch.setOnClickListener {
            binding.etSearchAccount.setText("")
            binding.etSearchAccount.requestFocus()
        }
    }

    // ==================== TAB 3: KONEKSI ACTIONS ====================

    // Ganti server pilihan. Jika sedang terhubung, langsung pindah ke server baru.
    private fun selectServer(serverId: String) {
        if (isConnectingProxy || isOpeningBrowser) return
        val proceed = {
            store.setActiveServer(serverId)
            loadVpsForm()
            val server = store.loadVpsProfile()
            if (SshSocksProxy.isConnected()) {
                SshSocksProxy.disconnect()
                if (server.isComplete()) connectProxy(server)
            }
            refreshUi()
        }
        if (isVpsFormDirty) confirmDiscardUnsavedVpsChanges(proceed) else proceed()
    }

    private fun setupConnectionActions() {
        binding.btnCheckConnection.setOnClickListener { runConnectionCheck() }

        binding.btnAddServer.setOnClickListener {
            if (isConnectingProxy) return@setOnClickListener
            val proceed = {
                SshSocksProxy.disconnect()
                store.addServer()
                loadVpsForm()
                isServerExpanded = true
                applyCollapsibleStates(animate = true)
                refreshUi()
                binding.etVpsIp.requestFocus()
                Unit
            }
            if (isVpsFormDirty) confirmDiscardUnsavedVpsChanges(proceed) else proceed()
        }

        binding.btnImportServers.setOnClickListener {
            if (!isConnectingProxy) serverList.showImportDialog()
        }

        binding.btnPrimaryConnAction.setOnClickListener {
            val profile = store.loadVpsProfile()
            if (!profile.isComplete()) {
                isServerExpanded = true
                applyCollapsibleStates(animate = true)
                focusFirstMissingServerField()
                return@setOnClickListener
            }
            connectProxy(profile)
        }

        binding.btnDisconnectProxy.setOnClickListener {
            val profile = store.loadVpsProfile()
            AlertDialog.Builder(this)
                .setTitle("Putuskan koneksi?")
                .setMessage("Koneksi ke ${profile.displayProfileName()} akan dihentikan. Sesi browser baru tidak lagi melalui server ini.")
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton(R.string.action_disconnect) { _, _ ->
                    SshSocksProxy.disconnect()
                    showToast("Koneksi diputuskan.")
                    refreshUi()
                }
                .show()
        }

        binding.btnToggleServerSettings.setOnClickListener {
            isServerExpanded = !isServerExpanded
            applyCollapsibleStates(animate = true)
        }

        binding.btnToggleTechDetails.setOnClickListener {
            isTechExpanded = !isTechExpanded
            applyCollapsibleStates(animate = true)
        }

        binding.btnToggleMaskIp.setOnClickListener {
            revealFullIp = !revealFullIp
            refreshConnectionUi()
        }

        binding.swUdpMode.setOnCheckedChangeListener { _, checked ->
            if (loadingVpsForm) return@setOnCheckedChangeListener
            val saved = store.loadVpsProfile()
            loadingVpsForm = true
            binding.etSshPort.setText((if (checked) saved.udpPort else saved.sshPort).toString())
            binding.etSshUser.setText(if (checked) saved.udpUser else saved.sshUser)
            binding.etSshPassword.setText("")
            updateServerModeLabels(checked, saved)
            loadingVpsForm = false
            updateServerDirtyState()
        }

        val watcher = object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                if (!loadingVpsForm) {
                    clearServerErrors()
                    updateServerDirtyState()
                }
            }
            override fun afterTextChanged(s: Editable?) {}
        }
        binding.etProfileName.addTextChangedListener(watcher)
        binding.etVpsIp.addTextChangedListener(watcher)
        binding.etSshPort.addTextChangedListener(watcher)
        binding.etSshUser.addTextChangedListener(watcher)
        binding.etSshPassword.addTextChangedListener(watcher)
        binding.etLocalPort.addTextChangedListener(watcher)

        binding.btnSaveVps.setOnClickListener { saveServerSettings() }
    }

    private fun updateServerModeLabels(isUdp: Boolean, saved: VpsProfile) {
        binding.tvLabelServerPort.text = if (isUdp) "Port proxy" else "Port SSH"
        binding.etSshPort.hint = if (isUdp) "Default 10808" else "Default 22"
        binding.tvLabelServerUser.text = if (isUdp) "Username proxy" else "Username SSH"
        binding.etSshUser.hint = if (isUdp) "Default arva" else "Default root"
        binding.tvLabelServerPassword.text = if (isUdp) "Password proxy" else "Password SSH"

        if (saved.hasSavedPassword(isUdp)) {
            binding.etSshPassword.hint = "Tersimpan · kosongkan jika tidak diubah"
            binding.tvPasswordHelper.text = "Password sudah tersimpan aman. Kosongkan jika tidak ingin mengganti."
            binding.tvPasswordHelper.visibility = View.VISIBLE
        } else {
            binding.etSshPassword.hint = if (isUdp) "Password proxy (opsional)" else "Masukkan password SSH"
            binding.tvPasswordHelper.visibility = View.GONE
        }
    }

    private fun loadVpsForm() {
        val saved = store.loadVpsProfile()
        val isUdp = saved.connectionMode == "socks5udp"
        loadingVpsForm = true
        binding.etProfileName.setText(saved.displayProfileName())
        binding.swUdpMode.isChecked = isUdp
        binding.etVpsIp.setText(saved.vpsIp)
        binding.etSshPort.setText((if (isUdp) saved.udpPort else saved.sshPort).toString())
        binding.etSshUser.setText(if (isUdp) saved.udpUser else saved.sshUser)
        // Security: never prefill stored secret back into UI input field
        binding.etSshPassword.setText("")
        binding.etLocalPort.setText(saved.localPort.toString())
        updateServerModeLabels(isUdp, saved)
        loadingVpsForm = false
        clearServerErrors()
        isVpsFormDirty = false
        binding.btnSaveVps.visibility = View.GONE
    }

    private fun updateServerDirtyState() {
        val saved = store.loadVpsProfile()
        val isUdp = binding.swUdpMode.isChecked
        val curName = binding.etProfileName.text?.toString()?.trim().orEmpty().ifEmpty { "Profil utama" }
        val curIp = binding.etVpsIp.text?.toString()?.trim().orEmpty()
        val curPort = binding.etSshPort.text?.toString()?.trim().orEmpty()
        val curUser = binding.etSshUser.text?.toString()?.trim().orEmpty()
        val curPass = binding.etSshPassword.text?.toString().orEmpty()
        val curLocalPort = binding.etLocalPort.text?.toString()?.trim().orEmpty()

        val savedModeUdp = saved.connectionMode == "socks5udp"
        val savedPort = (if (isUdp) saved.udpPort else saved.sshPort).toString()
        val savedUser = if (isUdp) saved.udpUser else saved.sshUser

        isVpsFormDirty = curName != saved.displayProfileName() ||
            isUdp != savedModeUdp ||
            curIp != saved.vpsIp ||
            curPort != savedPort ||
            curUser != savedUser ||
            curPass.isNotEmpty() ||
            curLocalPort != saved.localPort.toString()

        binding.btnSaveVps.visibility = if (isVpsFormDirty) View.VISIBLE else View.GONE
    }

    private fun clearServerErrors() {
        binding.tvErrVpsIp.visibility = View.GONE
        binding.tvErrServerPort.visibility = View.GONE
        binding.tvErrServerPassword.visibility = View.GONE
        binding.tvErrLocalPort.visibility = View.GONE
    }

    private fun saveServerSettings(): Boolean {
        clearServerErrors()
        val saved = store.loadVpsProfile()
        val isUdp = binding.swUdpMode.isChecked
        val profileName = binding.etProfileName.text?.toString()?.trim().orEmpty().ifEmpty { "Profil utama" }
        val ip = binding.etVpsIp.text?.toString()?.trim().orEmpty()
        val portNum = binding.etSshPort.text?.toString()?.trim()?.toIntOrNull()
        val userStr = binding.etSshUser.text?.toString()?.trim().orEmpty()
        val passInput = binding.etSshPassword.text?.toString().orEmpty()
        val localPortNum = binding.etLocalPort.text?.toString()?.trim()?.toIntOrNull()

        var valid = true
        if (ip.isEmpty()) {
            binding.tvErrVpsIp.text = "Alamat server wajib diisi."
            binding.tvErrVpsIp.visibility = View.VISIBLE
            valid = false
        }
        if (portNum == null || portNum !in 1..65535) {
            binding.tvErrServerPort.text = "Masukkan nomor port antara 1 sampai 65535."
            binding.tvErrServerPort.visibility = View.VISIBLE
            valid = false
        }
        if (!isUdp && passInput.isEmpty() && !saved.hasSavedPassword(isUdp = false)) {
            binding.tvErrServerPassword.text = "Password SSH wajib diisi."
            binding.tvErrServerPassword.visibility = View.VISIBLE
            valid = false
        }
        if (localPortNum == null || localPortNum !in 1024..65535) {
            binding.tvErrLocalPort.text = "Port lokal harus antara 1024 sampai 65535."
            binding.tvErrLocalPort.visibility = View.VISIBLE
            valid = false
        }
        if (!valid) return false

        store.saveVpsProfilePreservingSecrets(
            profileName = profileName,
            isUdpMode = isUdp,
            vpsIp = ip,
            port = portNum!!,
            username = userStr,
            newPasswordOrBlank = passInput,
            localPort = localPortNum!!
        )
        hideKeyboardIfVisible()
        loadVpsForm()
        showToast("Pengaturan server disimpan.")
        refreshUi()
        return true
    }

    private fun confirmDiscardUnsavedVpsChanges(onProceed: () -> Unit) {
        AlertDialog.Builder(this)
            .setTitle("Perubahan belum disimpan")
            .setMessage("Pengaturan server yang Anda ubah belum disimpan. Tetap tinggalkan halaman ini?")
            .setNegativeButton("Tetap di sini", null)
            .setPositiveButton("Buang perubahan") { _, _ ->
                loadVpsForm()
                onProceed()
            }
            .show()
    }

    private fun focusFirstMissingServerField() {
        val saved = store.loadVpsProfile()
        val isUdp = binding.swUdpMode.isChecked
        when {
            binding.etVpsIp.text.isNullOrBlank() -> binding.etVpsIp.requestFocus()
            !isUdp && !saved.hasSavedPassword(false) && binding.etSshPassword.text.isNullOrEmpty() ->
                binding.etSshPassword.requestFocus()
            else -> binding.etVpsIp.requestFocus()
        }
    }

    private fun connectProxy(profile: VpsProfile) {
        if (isConnectingProxy) return
        if (isVpsFormDirty) {
            if (!saveServerSettings()) return
        }
        val activeProfile = store.loadVpsProfile()
        isConnectingProxy = true
        binding.btnPrimaryConnAction.isEnabled = false
        binding.btnPrimaryConnAction.text = getString(R.string.action_connecting)
        binding.btnCheckConnection.isEnabled = false

        lifecycleScope.launch {
            val res = SshSocksProxy.connect(activeProfile)
            isConnectingProxy = false
            binding.btnPrimaryConnAction.isEnabled = true
            binding.btnCheckConnection.isEnabled = true
            showToast(res.message)
            refreshUi()
            // Periksa negara keluar agar bendera langsung tampil.
            if (res.ok) runConnectionCheck()
        }
    }

    private fun runConnectionCheck() {
        if (isCheckingConnection || isConnectingProxy) return
        isCheckingConnection = true
        binding.btnCheckConnection.isEnabled = false
        binding.tvConnHeroStatus.text = getString(R.string.status_checking)
        binding.tvOverviewConnStatus.text = getString(R.string.status_checking)

        lifecycleScope.launch {
            val res = SshSocksProxy.checkIps()
            isCheckingConnection = false
            binding.btnCheckConnection.isEnabled = true
            showToast(res.summary)
            refreshUi()
        }
    }

    // ==================== TAB 4: LISENSI ACTIONS ====================

    private fun setupLicenseActions() {
        binding.btnToggleManageDevice.setOnClickListener {
            isManageExpanded = !isManageExpanded
            applyCollapsibleStates(animate = true)
        }

        binding.btnDeactivateLicense.setOnClickListener {
            if (isDeactivatingLicense) return@setOnClickListener
            val deviceName = licenseClient.getDeviceName()
            AlertDialog.Builder(this)
                .setTitle("Lepas lisensi dari perangkat ini?")
                .setMessage(
                    "Perangkat $deviceName akan kehilangan akses Arva Nexmus sampai Anda mengaktifkan ulang dengan kunci lisensi. Slot perangkat ini akan dikosongkan."
                )
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton("Lepas lisensi") { _, _ ->
                    isDeactivatingLicense = true
                    binding.btnDeactivateLicense.isEnabled = false
                    SshSocksProxy.disconnect()
                    lifecycleScope.launch {
                        val res = licenseClient.deactivate()
                        isDeactivatingLicense = false
                        showToast(res.message)
                        startActivity(Intent(this@MainActivity, ActivationActivity::class.java))
                        finish()
                    }
                }
                .show()
        }
    }

    private fun applyCollapsibleStates(animate: Boolean) {
        applyCollapsible(binding.boxServerSettings, binding.ivChevronServer, isServerExpanded, animate)
        applyCollapsible(binding.boxTechDetails, binding.ivChevronTech, isTechExpanded, animate)
        applyCollapsible(binding.boxManageDevice, binding.ivChevronManage, isManageExpanded, animate)
    }

    private fun applyCollapsible(content: View, chevron: ImageView, expanded: Boolean, animate: Boolean) {
        content.visibility = if (expanded) View.VISIBLE else View.GONE
        val targetRot = if (expanded) 180f else 0f
        if (animate && ValueAnimator.areAnimatorsEnabled()) {
            chevron.animate().rotation(targetRot).setDuration(180L).start()
        } else {
            chevron.rotation = targetRot
        }
    }

    // ==================== REFRESH ALL UI SURFACES ====================

    private fun refreshUi() {
        val accounts = store.listAccounts()
        updateHeaderForTab(activeTabId, accounts.size)
        refreshOverviewUi(accounts)
        renderAccountsLists(accounts)
        refreshConnectionUi()
        serverList.render()
        refreshLicenseUi()
    }

    private fun statusDisplay(status: ConnectionStatus): Triple<String, Int, Boolean> {
        return when (status) {
            ConnectionStatus.CONNECTED -> Triple(
                getString(R.string.status_connected),
                ContextCompat.getColor(this, R.color.brand_emerald),
                true
            )
            ConnectionStatus.CHECKING -> Triple(
                getString(R.string.status_checking),
                ContextCompat.getColor(this, R.color.color_dot_warn),
                false
            )
            ConnectionStatus.FAILED -> Triple(
                getString(R.string.status_failed),
                ContextCompat.getColor(this, R.color.color_dot_fail),
                false
            )
            ConnectionStatus.DISCONNECTED -> Triple(
                getString(R.string.status_disconnected),
                ContextCompat.getColor(this, R.color.color_dot_off),
                false
            )
            ConnectionStatus.UNCHECKED -> Triple(
                getString(R.string.status_unchecked),
                ContextCompat.getColor(this, R.color.color_dot_off),
                false
            )
        }
    }

    // "US (United States)" menjadi "<bendera> United States".
    private fun countryWithFlag(raw: String): String {
        val code = raw.substringBefore(' ')
        if (code.length != 2 || code.any { it !in 'A'..'Z' }) return raw
        val flag = code.map { String(Character.toChars(0x1F1E6 + (it - 'A'))) }.joinToString("")
        val name = raw.substringAfter('(', code).removeSuffix(")")
        return "$flag $name"
    }

    private fun buildConnectionSubtitle(profile: VpsProfile): String {
        val check = SshSocksProxy.getLastCheckResult()
        val verifiedCountry = if (SshSocksProxy.isConnected() && check != null && check.verifiedRouted && check.country != "—") {
            check.country
        } else null
        return if (verifiedCountry != null) {
            "${profile.displayProfileName()} · ${countryWithFlag(verifiedCountry)}"
        } else {
            profile.displayProfileName()
        }
    }

    private fun refreshOverviewUi(accounts: List<MuseAccount>) {
        val profile = store.loadVpsProfile()
        val status = if (isCheckingConnection || isConnectingProxy) {
            ConnectionStatus.CHECKING
        } else {
            SshSocksProxy.getStatus()
        }
        val (statusLabel, dotColor, isConnected) = statusDisplay(status)

        binding.tvOverviewConnStatus.text = statusLabel
        binding.dotOverviewConn.backgroundTintList = ColorStateList.valueOf(dotColor)
        binding.tvOverviewConnSub.text = buildConnectionSubtitle(profile)
        binding.heroGlobeOverview.setConnected(isConnected)

        binding.btnOverviewConnAction.text = when {
            status == ConnectionStatus.FAILED -> getString(R.string.action_fix_connection)
            !profile.isComplete() -> getString(R.string.action_complete_settings)
            else -> getString(R.string.action_connection_detail)
        }

        // Contextual notice ONLY when license or server configuration genuinely requires attention
        when {
            LicenseClient.lastSessionOfflineGrace -> {
                binding.cardOverviewNotice.visibility = View.VISIBLE
                binding.tvOverviewNoticeText.text = "Lisensi berjalan dalam mode offline sementara. Ketuk untuk detail."
                binding.cardOverviewNotice.setOnClickListener { navigateToTab(R.id.nav_license) }
            }
            !profile.isComplete() -> {
                binding.cardOverviewNotice.visibility = View.VISIBLE
                binding.tvOverviewNoticeText.text = "Pengaturan server belum lengkap. Lengkapi agar dapat terhubung."
                binding.cardOverviewNotice.setOnClickListener {
                    navigateToTab(R.id.nav_connection, openServerSettings = true)
                }
            }
            else -> {
                binding.cardOverviewNotice.visibility = View.GONE
            }
        }

        val (_, hasTimestamps) = store.listRecentAccounts(3)
        binding.tvOverviewAccountsHeading.text = if (hasTimestamps) "Akun terkini" else "Akun saya"
        binding.tvOverviewAccountCount.text = accounts.size.toString()
        binding.btnOverviewAllAccounts.visibility = if (accounts.isEmpty()) View.GONE else View.VISIBLE

        val lic = licenseClient.getCachedLicense()
        val licTitle = if ((lic?.maxAccounts ?: 0) > 0) "Paket gratis (${lic?.maxAccounts} akun)" else "Lisensi aktif"
        binding.tvOverviewLicTitle.text = if (LicenseClient.lastSessionOfflineGrace) "Mode offline" else licTitle
        binding.tvOverviewLicSub.text = if (lic != null) {
            "${lic.usedDevices} dari ${lic.maxDevices} perangkat digunakan"
        } else {
            "Lihat informasi lisensi"
        }
    }

    private fun refreshConnectionUi() {
        val profile = store.loadVpsProfile()
        val status = if (isCheckingConnection || isConnectingProxy) {
            ConnectionStatus.CHECKING
        } else {
            SshSocksProxy.getStatus()
        }
        val (statusLabel, dotColor, isConnected) = statusDisplay(status)

        binding.tvConnHeroStatus.text = statusLabel
        binding.dotConnHero.backgroundTintList = ColorStateList.valueOf(dotColor)
        binding.tvConnHeroSub.text = buildConnectionSubtitle(profile)
        binding.heroGlobeConnection.setConnected(isConnected)

        val check = SshSocksProxy.getLastCheckResult()
        binding.tvConnLastChecked.text = if (check != null) {
            val fmt = SimpleDateFormat("HH:mm", Locale.getDefault())
            "Diperiksa pukul ${fmt.format(Date(check.checkedAt))}"
        } else {
            "Belum diperiksa"
        }

        // Action hierarchy: Connected -> Putuskan (clear secondary); Disconnected -> Hubungkan or Lengkapi pengaturan
        if (isConnected) {
            binding.btnDisconnectProxy.visibility = View.VISIBLE
            binding.btnPrimaryConnAction.visibility = View.GONE
        } else {
            binding.btnDisconnectProxy.visibility = View.GONE
            binding.btnPrimaryConnAction.visibility = View.VISIBLE
            binding.btnPrimaryConnAction.text = when {
                isConnectingProxy -> getString(R.string.action_connecting)
                profile.isComplete() -> getString(R.string.action_connect)
                else -> getString(R.string.action_complete_settings)
            }
        }

        val lastErr = SshSocksProxy.getLastError()
        when {
            status == ConnectionStatus.FAILED && !lastErr.isNullOrBlank() -> {
                binding.cardCheckResult.visibility = View.VISIBLE
                binding.tvCheckResultSummary.text = "Gagal terhubung ke server"
                binding.tvCheckResultSummary.setTextColor(ContextCompat.getColor(this, R.color.color_danger_text))
                binding.tvCheckResultDetail.text = lastErr
            }
            check != null -> {
                binding.cardCheckResult.visibility = View.VISIBLE
                binding.tvCheckResultSummary.text = check.summary
                binding.tvCheckResultSummary.setTextColor(
                    ContextCompat.getColor(
                        this,
                        if (check.verifiedRouted) R.color.color_success_text else R.color.color_text_primary
                    )
                )
                binding.tvCheckResultDetail.text = if (check.country != "—") {
                    "Lokasi keluar terverifikasi: ${check.country}"
                } else {
                    "Buka Detail teknis untuk melihat informasi alamat."
                }
            }
            else -> {
                binding.cardCheckResult.visibility = View.GONE
            }
        }

        // Detail teknis (masked sensitive addresses by default)
        val isUdp = profile.connectionMode == "socks5udp"
        binding.tvTechMode.text = if (isUdp) "Proxy SOCKS5" else "SSH SOCKS5 (TCP)"
        val serverRaw = profile.vpsIp.ifBlank { "—" }
        binding.tvTechServerAddr.text = if (revealFullIp || serverRaw == "—") {
            serverRaw
        } else {
            SshSocksProxy.maskAddress(serverRaw)
        }
        binding.tvTechLocalPort.text = "127.0.0.1:${profile.localPort}"
        binding.tvTechCountry.text = check?.country?.takeIf { it != "—" } ?: "Belum diperiksa"
        val proxyIpRaw = check?.proxyIp ?: "—"
        binding.tvTechProxyIp.text = if (revealFullIp || proxyIpRaw == "—") {
            proxyIpRaw
        } else {
            SshSocksProxy.maskAddress(proxyIpRaw)
        }
        binding.btnToggleMaskIp.text = if (revealFullIp) "Samarkan alamat" else "Tampilkan alamat lengkap"
    }

    private fun refreshLicenseUi() {
        val lic = licenseClient.getCachedLicense()
        val offline = LicenseClient.lastSessionOfflineGrace

        val licTitle = if ((lic?.maxAccounts ?: 0) > 0) "Paket gratis (${lic?.maxAccounts} akun)" else "Lisensi aktif"
        binding.tvLicenseStatusTitle.text = if (offline) "Mode offline" else licTitle
        binding.tvLicenseQuota.text = if (lic != null) {
            "${lic.usedDevices} dari ${lic.maxDevices} perangkat digunakan"
        } else {
            "Perangkat belum aktif"
        }
        binding.viewLicenseRail.visibility = if (lic != null) View.VISIBLE else View.GONE

        binding.tvLicOwner.text = lic?.ownerName ?: "—"
        binding.tvLicDevice.text = licenseClient.getDeviceName()
        // Security: always mask license key and Device ID (at most last 4 characters)
        binding.tvLicKeyMasked.text = LicenseClient.maskSecret(lic?.key, visibleTail = 4)
        binding.tvLicDeviceIdMasked.text = licenseClient.getMaskedDeviceId()
        binding.tvLicVersion.text = "v${BuildConfig.VERSION_NAME}"
    }

    // ==================== ACCOUNT CARDS & EMPTY STATES ====================

    private fun renderAccountsLists(preloaded: List<MuseAccount>? = null) {
        val all = preloaded ?: store.listAccounts()

        // 1. Ringkasan list: 0 accounts -> CTA Tambah akun pertama; 1 account -> prominent card (no extra add); >1 -> max 3 recent
        val (recent, _) = store.listRecentAccounts(limit = 3)
        renderOverviewAccounts(recent, totalCount = all.size)

        // 2. Akun tab list: distinguish zero accounts vs empty search result
        val q = searchQuery.lowercase()
        val filtered = if (q.isEmpty()) all else all.filter {
            it.label.lowercase().contains(q) || it.email.lowercase().contains(q)
        }
        renderAllAccounts(filtered, totalCount = all.size)
    }

    private fun renderOverviewAccounts(recent: List<MuseAccount>, totalCount: Int) {
        binding.listOverviewAccounts.removeAllViews()
        if (totalCount == 0) {
            binding.listOverviewAccounts.addView(
                buildEmptyStateCard(
                    title = "Belum ada akun Muse",
                    description = "Buat akun pertama agar Anda bisa langsung membuka sesi Muse dari sini.",
                    ctaLabel = getString(R.string.action_add_first_account),
                    onCta = { showAccountEditorSheet(editingAccount = null) }
                )
            )
            return
        }
        for (acc in recent) {
            binding.listOverviewAccounts.addView(buildAccountCardView(acc))
        }
    }

    private fun renderAllAccounts(filtered: List<MuseAccount>, totalCount: Int) {
        binding.listAllAccounts.removeAllViews()
        if (totalCount == 0) {
            binding.listAllAccounts.addView(
                buildEmptyStateCard(
                    title = "Belum ada akun",
                    description = "Tambahkan akun Muse pertama Anda. Setiap akun punya sesi dan avatar sendiri.",
                    ctaLabel = getString(R.string.action_add_first_account),
                    onCta = { showAccountEditorSheet(editingAccount = null) }
                )
            )
            return
        }
        if (filtered.isEmpty()) {
            binding.listAllAccounts.addView(
                buildEmptyStateCard(
                    title = "Akun tidak ditemukan",
                    description = "Tidak ada akun yang cocok dengan \"$searchQuery\".",
                    ctaLabel = "Hapus pencarian",
                    onCta = {
                        binding.etSearchAccount.setText("")
                        binding.etSearchAccount.requestFocus()
                    }
                )
            )
            return
        }
        for (acc in filtered) {
            binding.listAllAccounts.addView(buildAccountCardView(acc))
        }
    }

    private fun buildAccountCardView(acc: MuseAccount): View {
        val cardBinding = ItemAccountCardBinding.inflate(LayoutInflater.from(this))
        AvatarManager.bindCircularAvatar(cardBinding.ivAccountAvatar, this, acc.avatar)

        val avatarName = AvatarManager.getDisplayName(acc.avatar)
        cardBinding.btnPickAvatar.contentDescription = "Ganti avatar ${acc.label}, saat ini $avatarName"
        cardBinding.btnPickAvatar.setOnClickListener { showAvatarPickerSheet(acc) }

        cardBinding.tvAccountName.text = acc.label
        val (baseStatus, stColorRes) = when (acc.status) {
            "ready" -> "● Aktif" to R.color.brand_emerald
            "registering" -> "● Sedang Daftar" to R.color.color_dot_warn
            "blocked" -> "● Diblokir" to R.color.color_danger_text
            else -> "● Draft" to R.color.color_text_secondary
        }
        val extraTags = buildList {
            if (store.listServers().size > 1) add(store.serverFor(acc).displayProfileName())
            if (acc.lastOpenedAt > 0L) {
                val timeFmt = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault())
                add("terakhir ${timeFmt.format(java.util.Date(acc.lastOpenedAt))}")
            }
            if (acc.usagePercent in 0..100) add("${acc.usagePercent}% kuota")
            else if (acc.usageRemainingText.isNotBlank()) add(acc.usageRemainingText)
            if (acc.autoApprove) add("Auto")
        }
        val stLabel = if (extraTags.isNotEmpty()) "$baseStatus · ${extraTags.joinToString(" · ")}" else baseStatus
        cardBinding.tvAccountStatus.text = stLabel
        cardBinding.tvAccountStatus.setTextColor(ContextCompat.getColor(this, stColorRes))
        if (acc.email.isNotBlank()) {
            cardBinding.tvAccountEmail.text = acc.email
            cardBinding.tvAccountEmail.setTextColor(ContextCompat.getColor(this, R.color.color_text_secondary))
            cardBinding.tvAccountEmail.isClickable = false
        } else {
            cardBinding.tvAccountEmail.text = "Lengkapi email"
            cardBinding.tvAccountEmail.setTextColor(ContextCompat.getColor(this, R.color.color_accent_strong))
            cardBinding.tvAccountEmail.isClickable = true
            cardBinding.tvAccountEmail.setOnClickListener {
                showAccountEditorSheet(editingAccount = acc, focusEmail = true)
            }
        }

        cardBinding.btnAccountMore.contentDescription = getString(R.string.cd_account_options, acc.label)
        cardBinding.btnAccountMore.setOnClickListener { showAccountOptionsSheet(acc) }

        cardBinding.btnOpenMuse.setOnClickListener { openMuse(acc, signup = false) }
        cardBinding.root.setOnClickListener { openMuse(acc, signup = false) }
        return cardBinding.root
    }

    private fun buildEmptyStateCard(
        title: String,
        description: String,
        ctaLabel: String,
        onCta: () -> Unit
    ): View {
        val dp = resources.displayMetrics.density
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_surface_card)
            setPadding((18 * dp).toInt(), (18 * dp).toInt(), (18 * dp).toInt(), (18 * dp).toInt())
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = (12 * dp).toInt() }

            addView(TextView(this@MainActivity).apply {
                text = title
                textSize = 17f
                setTypeface(null, Typeface.BOLD)
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.color_text_primary))
            })
            addView(TextView(this@MainActivity).apply {
                text = description
                textSize = 14f
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.color_text_secondary))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (6 * dp).toInt() }
            })
            addView(MaterialButton(this@MainActivity).apply {
                text = ctaLabel
                isAllCaps = false
                minHeight = (48 * dp).toInt()
                cornerRadius = (12 * dp).toInt()
                setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.color_primary))
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.color_on_primary))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (14 * dp).toInt() }
                setOnClickListener { onCta() }
            })
        }
    }

    // ==================== BOTTOM SHEETS: AVATAR PICKER, OPTIONS, ADD/EDIT ====================

    private fun showAvatarPickerSheet(acc: MuseAccount) {
        activeBottomSheet?.dismiss()
        val sheet = BottomSheetDialog(this)
        val sb = SheetAvatarPickerBinding.inflate(LayoutInflater.from(this))
        sheet.setContentView(sb.root)
        sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
        sheet.behavior.skipCollapsed = true

        var selectedAvatar = acc.avatar.ifBlank { AvatarManager.DEFAULT_AVATAR }

        fun refreshPreview() {
            AvatarManager.bindCircularAvatar(sb.ivAvatarPreview, this, selectedAvatar)
            sb.tvAvatarSelectedName.text = AvatarManager.getDisplayName(selectedAvatar)
            renderAvatarPresetGrid(sb.gridAvatarPresets, selectedAvatar) { chosen ->
                selectedAvatar = chosen
                sb.tvAvatarUploadError.visibility = View.GONE
                refreshPreview()
            }
        }

        refreshPreview()

        sb.btnCloseAvatarSheet.setOnClickListener { sheet.dismiss() }

        sb.btnUploadAvatar.setOnClickListener {
            sb.tvAvatarUploadError.visibility = View.GONE
            pendingAvatarUploadCallback = { result ->
                if (result.ok && result.avatarValue != null) {
                    selectedAvatar = result.avatarValue
                    sb.tvAvatarUploadError.visibility = View.GONE
                    refreshPreview()
                    showToast(result.message)
                } else {
                    sb.tvAvatarUploadError.text = result.message
                    sb.tvAvatarUploadError.visibility = View.VISIBLE
                }
            }
            avatarImagePicker.launch("image/*")
        }

        sb.btnApplyAvatar.setOnClickListener {
            val previousAvatar = acc.avatar
            store.updateAccountAvatar(acc.id, selectedAvatar)
            if (previousAvatar != selectedAvatar) {
                AvatarManager.deleteCustomFileIfUnused(this, previousAvatar, store.listAccounts())
            }
            sheet.dismiss()
            refreshUi()
            showToast("Avatar ${AvatarManager.getDisplayName(selectedAvatar)} digunakan.")
        }

        sheet.setOnDismissListener {
            pendingAvatarUploadCallback = null
            if (activeBottomSheet === sheet) activeBottomSheet = null
        }

        activeBottomSheet = sheet
        sheet.show()
    }

    private fun showAccountOptionsSheet(acc: MuseAccount) {
        activeBottomSheet?.dismiss()
        val sheet = BottomSheetDialog(this)
        val sb = SheetAccountOptionsBinding.inflate(LayoutInflater.from(this))
        sheet.setContentView(sb.root)
        sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
        sheet.behavior.skipCollapsed = true

        sb.tvOptionTitle.text = acc.label
        sb.btnCloseOptionSheet.setOnClickListener { sheet.dismiss() }

        sb.optChangeAvatar.setOnClickListener {
            sheet.dismiss()
            showAvatarPickerSheet(acc)
        }
        sb.optEditAccount.setOnClickListener {
            sheet.dismiss()
            showAccountEditorSheet(editingAccount = acc)
        }
        val netCount = acc.museConnections.size
        sb.tvOptMuseNetworkSub.text = if (netCount > 0) {
            "Terhubung: $netCount koneksi · Buka tautan undangan aman"
        } else {
            "Buka tautan undangan aman lewat VPS akun ini"
        }
        sb.optMuseNetwork.setOnClickListener {
            sheet.dismiss()
            showMuseNetworkSheet(acc)
        }
        sb.tvOptAutoApprove.text = if (acc.autoApprove) "Matikan Mode Auto-Approve" else "Aktifkan Mode Auto-Approve"
        sb.optAutoApprove.setOnClickListener {
            val next = !acc.autoApprove
            store.updateAccountAutoApprove(acc.id, next)
            sheet.dismiss()
            showToast(if (next) "Auto-Approve aktif untuk \"${acc.label}\"." else "Auto-Approve dimatikan untuk \"${acc.label}\".")
            refreshUi()
        }
        sb.optSignupMuse.setOnClickListener {
            sheet.dismiss()
            openMuse(acc, signup = true)
        }
        sb.optResetSession.setOnClickListener {
            sheet.dismiss()
            AlertDialog.Builder(this)
                .setTitle("Reset sesi & cookie?")
                .setMessage("Sesi login browser terisolasi untuk \"${acc.label}\" akan dihapus. Anda perlu login ulang saat membuka Muse.")
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton("Reset sesi") { _, _ ->
                    resetAccountSession(acc, silent = false)
                }
                .show()
        }
        sb.optDeleteAccount.setOnClickListener {
            sheet.dismiss()
            AlertDialog.Builder(this)
                .setTitle("Hapus akun \"${acc.label}\"?")
                .setMessage("Akun beserta sesi browser terisolasinya akan dihapus permanen dari perangkat ini.")
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton("Hapus akun") { _, _ ->
                    val oldAvatar = acc.avatar
                    store.deleteAccount(acc.id)
                    resetAccountSession(acc, silent = true)
                    AvatarManager.deleteCustomFileIfUnused(this, oldAvatar, store.listAccounts())
                    showToast("Akun \"${acc.label}\" dihapus.")
                    refreshUi()
                }
                .show()
        }

        sheet.setOnDismissListener {
            if (activeBottomSheet === sheet) activeBottomSheet = null
        }

        activeBottomSheet = sheet
        sheet.show()
    }

    private fun accountLimit(): Int = licenseClient.getCachedLicense()?.maxAccounts ?: 0

    private fun showUpgradeDialog() {
        MaterialAlertDialogBuilder(this)
            .setTitle("Batas paket gratis")
            .setMessage("Paket gratis hanya untuk ${accountLimit()} akun Muse. Upgrade ke paket berbayar untuk menambah akun. Kunci lisensi dan akun Anda tetap sama.")
            .setNegativeButton("Nanti", null)
            .setPositiveButton("Lihat paket") { _, _ ->
                val url = "${licenseClient.getServerUrl()}/checkout"
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                    .onFailure { showToast("Buka $url di browser.") }
            }
            .show()
    }

    private fun showAccountEditorSheet(editingAccount: MuseAccount?, focusEmail: Boolean = false) {
        val limit = accountLimit()
        if (editingAccount == null && limit > 0 && store.listAccounts().size >= limit) {
            showUpgradeDialog()
            return
        }
        activeBottomSheet?.dismiss()
        val sheet = BottomSheetDialog(this)
        val sb = SheetAccountEditorBinding.inflate(LayoutInflater.from(this))
        sheet.setContentView(sb.root)
        sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
        sheet.behavior.skipCollapsed = true

        val isEdit = editingAccount != null
        sb.tvEditorTitle.text = if (isEdit) "Edit akun" else "Tambah akun"
        sb.btnSaveAccount.text = if (isEdit) "Simpan perubahan" else "Simpan akun"

        // First account always defaults to Siera; editing keeps saved avatar
        var selectedAvatar = editingAccount?.avatar?.ifBlank { AvatarManager.DEFAULT_AVATAR }
            ?: store.suggestDefaultAvatar()

        if (editingAccount != null) {
            sb.etAccountName.setText(editingAccount.label)
            sb.etAccountEmail.setText(editingAccount.email)
        }

        fun refreshAvatarChoice() {
            renderAvatarPresetGrid(sb.gridEditorAvatars, selectedAvatar) { chosen ->
                selectedAvatar = chosen
                sb.tvEditorAvatarError.visibility = View.GONE
                refreshAvatarChoice()
            }
            if (AvatarManager.isCustomAvatar(selectedAvatar)) {
                sb.rowCustomAvatarChip.visibility = View.VISIBLE
                AvatarManager.bindCircularAvatar(sb.ivEditorCustomPreview, this, selectedAvatar)
            } else {
                sb.rowCustomAvatarChip.visibility = View.GONE
            }
        }

        refreshAvatarChoice()

        val servers = store.listServers()
        if (servers.size > 1) {
            sb.boxAccountServer.visibility = View.VISIBLE
            sb.spAccountServer.adapter = ArrayAdapter(
                this,
                android.R.layout.simple_spinner_dropdown_item,
                servers.map { it.displayProfileName() }
            )
            val current = if (editingAccount != null) store.serverFor(editingAccount).id else store.loadVpsProfile().id
            sb.spAccountServer.setSelection(servers.indexOfFirst { it.id == current }.coerceAtLeast(0))
        }
        fun chosenServerId(): String =
            servers.getOrNull(if (servers.size > 1) sb.spAccountServer.selectedItemPosition else 0)?.id.orEmpty()

        sb.btnCloseEditorSheet.setOnClickListener { sheet.dismiss() }

        sb.btnEditorUploadAvatar.setOnClickListener {
            sb.tvEditorAvatarError.visibility = View.GONE
            pendingAvatarUploadCallback = { result ->
                if (result.ok && result.avatarValue != null) {
                    selectedAvatar = result.avatarValue
                    sb.tvEditorAvatarError.visibility = View.GONE
                    refreshAvatarChoice()
                    showToast(result.message)
                } else {
                    sb.tvEditorAvatarError.text = result.message
                    sb.tvEditorAvatarError.visibility = View.VISIBLE
                }
            }
            avatarImagePicker.launch("image/*")
        }

        var saving = false
        sb.btnSaveAccount.setOnClickListener {
            if (saving) return@setOnClickListener
            sb.tvNameError.visibility = View.GONE
            sb.tvEmailError.visibility = View.GONE

            val rawName = sb.etAccountName.text?.toString()?.trim().orEmpty()
            val rawEmail = sb.etAccountEmail.text?.toString()?.trim().orEmpty()

            if (isEdit && rawName.isEmpty()) {
                sb.tvNameError.text = "Nama akun wajib diisi."
                sb.tvNameError.visibility = View.VISIBLE
                sb.etAccountName.requestFocus()
                return@setOnClickListener
            }
            if (rawEmail.isNotEmpty() && !Patterns.EMAIL_ADDRESS.matcher(rawEmail).matches()) {
                sb.tvEmailError.text = "Format email belum valid."
                sb.tvEmailError.visibility = View.VISIBLE
                sb.etAccountEmail.requestFocus()
                return@setOnClickListener
            }

            saving = true
            sb.btnSaveAccount.isEnabled = false
            if (editingAccount == null) {
                val created = store.createAccount(rawName, rawEmail, selectedAvatar, chosenServerId())
                showToast("Akun \"${created.label}\" ditambahkan.")
            } else {
                val oldAvatar = editingAccount.avatar
                store.updateAccount(editingAccount.id, rawName, rawEmail, editingAccount.status, selectedAvatar)
                store.updateAccountServer(editingAccount.id, chosenServerId())
                if (oldAvatar != selectedAvatar) {
                    AvatarManager.deleteCustomFileIfUnused(this, oldAvatar, store.listAccounts())
                }
                showToast("Perubahan akun disimpan.")
            }
            sheet.dismiss()
            refreshUi()
        }

        sheet.setOnDismissListener {
            pendingAvatarUploadCallback = null
            if (activeBottomSheet === sheet) activeBottomSheet = null
        }

        activeBottomSheet = sheet
        sheet.show()

        if (focusEmail) {
            sb.etAccountEmail.requestFocus()
        } else {
            sb.etAccountName.requestFocus()
        }
    }

    /**
     * Renders the 4-column Tech Avatar grid (Siera, Arka, Lyra, Nova) with circular portraits,
     * active ring tint, and checkmark badge matching Arva-Nexmus-Avatar-Tech.html.
     */
    private fun renderAvatarPresetGrid(
        container: LinearLayout,
        selectedValue: String,
        onSelect: (String) -> Unit
    ) {
        container.removeAllViews()
        val dp = resources.displayMetrics.density
        val accentColor = ContextCompat.getColor(this, R.color.color_accent_strong)
        val mutedColor = ContextCompat.getColor(this, R.color.color_text_secondary)

        for (preset in AvatarManager.PRESET_NAMES) {
            val isSelected = selectedValue.equals(preset, ignoreCase = true)

            val tile = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                isClickable = true
                isFocusable = true
                minimumHeight = (88 * dp).toInt()
                background = ContextCompat.getDrawable(
                    this@MainActivity,
                    if (isSelected) R.drawable.bg_avatar_tile_selected else R.drawable.bg_avatar_tile_normal
                )
                setPadding((4 * dp).toInt(), (8 * dp).toInt(), (4 * dp).toInt(), (8 * dp).toInt())
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginStart = (3 * dp).toInt()
                    marginEnd = (3 * dp).toInt()
                }
                contentDescription = if (isSelected) "$preset, terpilih" else "Pilih karakter $preset"
                setOnClickListener { onSelect(preset) }
            }

            val avatarWrap = FrameLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams((56 * dp).toInt(), (56 * dp).toInt())
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            }

            val iv = ImageView(this).apply {
                layoutParams = FrameLayout.LayoutParams((52 * dp).toInt(), (52 * dp).toInt(), Gravity.CENTER)
                scaleType = ImageView.ScaleType.CENTER_CROP
            }
            AvatarManager.bindCircularAvatar(iv, this, preset)
            avatarWrap.addView(iv)

            if (isSelected) {
                val checkWrap = FrameLayout(this).apply {
                    layoutParams = FrameLayout.LayoutParams((18 * dp).toInt(), (18 * dp).toInt(), Gravity.TOP or Gravity.END)
                    background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_check_circle)
                }
                val checkIcon = ImageView(this).apply {
                    layoutParams = FrameLayout.LayoutParams((11 * dp).toInt(), (11 * dp).toInt(), Gravity.CENTER)
                    setImageResource(R.drawable.ic_check)
                }
                checkWrap.addView(checkIcon)
                avatarWrap.addView(checkWrap)
            }

            val label = TextView(this).apply {
                text = preset
                textSize = 13f
                setTypeface(null, if (isSelected) Typeface.BOLD else Typeface.NORMAL)
                setTextColor(if (isSelected) accentColor else mutedColor)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (6 * dp).toInt() }
            }

            tile.addView(avatarWrap)
            tile.addView(label)
            container.addView(tile)
        }
    }

    // ==================== IN-APP 1-KLIK UPDATER ====================

    private fun setupUpdateActions() {
        binding.btnCheckUpdate.setOnClickListener {
            updateBannerDismissed = false
            checkAppUpdate(manual = true)
        }
        binding.btnOverviewUpdateNow.setOnClickListener {
            startOneClickApkUpdate()
        }
        binding.btnLicenseUpdateNow.setOnClickListener {
            startOneClickApkUpdate()
        }
        binding.btnOverviewUpdateDismiss.setOnClickListener {
            updateBannerDismissed = true
            binding.cardOverviewUpdate.visibility = View.GONE
        }
    }

    private fun checkAppUpdate(manual: Boolean) {
        if (isCheckingUpdate) return
        isCheckingUpdate = true
        if (manual) {
            binding.tvUpdateVersionStatus.text = "Memeriksa pembaruan terbaru…"
            binding.btnCheckUpdate.isEnabled = false
        }
        lifecycleScope.launch {
            try {
                val res = AppUpdater.checkUpdate()
                res.onSuccess { info ->
                    latestUpdateInfo = info
                    renderUpdateUi(info, manual)
                }.onFailure { err ->
                    binding.tvUpdateVersionStatus.text =
                        "Versi terpasang: v${BuildConfig.VERSION_NAME} · Tidak dapat memeriksa server."
                    if (manual) {
                        showToast(err.message ?: "Gagal memeriksa pembaruan.")
                    }
                }
            } finally {
                isCheckingUpdate = false
                binding.btnCheckUpdate.isEnabled = true
            }
        }
    }

    private fun renderUpdateUi(info: AndroidUpdateInfo, manual: Boolean) {
        val dateSuffix = if (info.releaseDate.isNotBlank()) " · ${info.releaseDate}" else ""
        val changesText = if (info.changes.isNotEmpty()) {
            info.changes.joinToString("\n") { "• $it" }
        } else {
            "• Peningkatan stabilitas dan keamanan terbaru."
        }

        if (info.updateAvailable) {
            binding.tvUpdateVersionStatus.text =
                "Pembaruan tersedia: v${info.latestVersion}$dateSuffix (terpasang v${info.currentVersion})"
            binding.tvUpdateChangesList.text = "Yang baru di v${info.latestVersion}:\n$changesText"
            binding.tvUpdateChangesList.visibility = View.VISIBLE
            binding.btnLicenseUpdateNow.visibility = View.VISIBLE

            if (!updateBannerDismissed || manual) {
                binding.tvOverviewUpdateTitle.text = "Pembaruan v${info.latestVersion} Tersedia"
                binding.tvOverviewUpdateSub.text =
                    "v${info.currentVersion} → v${info.latestVersion}$dateSuffix · Data akun & lisensi tetap aman"
                binding.tvOverviewUpdateChanges.text = changesText
                binding.cardOverviewUpdate.visibility = View.VISIBLE
            }
            if (manual) showToast("Pembaruan v${info.latestVersion} tersedia!")
        } else {
            binding.tvUpdateVersionStatus.text =
                "Sudah versi terbaru (v${info.currentVersion}$dateSuffix)"
            if (info.changes.isNotEmpty()) {
                binding.tvUpdateChangesList.text = "Pembaruan di v${info.currentVersion}:\n$changesText"
                binding.tvUpdateChangesList.visibility = View.VISIBLE
            } else {
                binding.tvUpdateChangesList.visibility = View.GONE
            }
            binding.btnLicenseUpdateNow.visibility = View.GONE
            binding.cardOverviewUpdate.visibility = View.GONE
            if (manual) showToast("Aplikasi sudah menggunakan versi terbaru (v${info.currentVersion}).")
        }
    }

    private fun setUpdateDownloadProgress(visible: Boolean, percent: Int = 0, label: String = "") {
        val vis = if (visible) View.VISIBLE else View.GONE
        binding.pbOverviewUpdate.visibility = vis
        binding.tvOverviewUpdateProgress.visibility = vis
        binding.pbLicenseUpdate.visibility = vis
        binding.tvLicenseUpdateProgress.visibility = vis
        if (visible) {
            binding.pbOverviewUpdate.progress = percent
            binding.tvOverviewUpdateProgress.text = label
            binding.pbLicenseUpdate.progress = percent
            binding.tvLicenseUpdateProgress.text = label
        }
    }

    private fun startOneClickApkUpdate() {
        val info = latestUpdateInfo ?: return
        if (!info.updateAvailable) return
        val targetUrl = info.downloadUrl.trim().ifBlank { "${BuildConfig.LICENSE_SERVER_URL}/app#install" }
        try {
            val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(browserIntent)
            showToast("Membuka unduhan resmi v${info.latestVersion} di browser…")
        } catch (_: Exception) {
            showToast("Gagal membuka tautan pembaruan. Silakan unduh melalui Portal Member.")
        }
    }

    private fun showMuseNetworkSheet(acc: MuseAccount) {
        activeBottomSheet?.dismiss()
        val sheet = BottomSheetDialog(this)
        val sb = SheetMuseNetworkBinding.inflate(LayoutInflater.from(this))
        sheet.setContentView(sb.root)
        sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
        sheet.behavior.skipCollapsed = true

        val server = store.serverFor(acc)
        sb.tvNetSheetTitle.text = "Jaringan Muse · ${acc.label}"
        sb.tvNetAccountRoute.text = "Tautan dibuka di WebView terisolasi \"${acc.label}\" melalui ${server.displayProfileName()} (anti-bocor IP)."

        val conns = acc.museConnections
        sb.tvNetConnectionsInfo.text = if (conns.isNotEmpty()) {
            "Koneksi tercatat (${conns.size}): ${conns.joinToString(", ")}"
        } else {
            "Belum ada koneksi tercatat. Salin tautan dari Laptop/Partner lalu klik Tempel."
        }

        sb.btnCloseNetSheet.setOnClickListener { sheet.dismiss() }
        sb.btnNetPaste.setOnClickListener {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
            val clipText = cm?.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
            if (clipText.isNotEmpty()) {
                sb.etNetInviteUrl.setText(clipText)
                sb.etNetInviteUrl.setSelection(clipText.length)
            } else {
                showToast("Clipboard kosong.")
            }
        }
        sb.btnNetOpenInvite.setOnClickListener {
            val url = sb.etNetInviteUrl.text?.toString()?.trim().orEmpty()
            val peer = sb.etNetPeerLabel.text?.toString()?.trim().orEmpty().ifEmpty { "Partner / Laptop" }
            val parsed = runCatching { Uri.parse(url) }.getOrNull()
            if (parsed == null || !parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrBlank()) {
                showToast("Masukkan tautan undangan HTTPS yang valid (contoh: https://muse.ai/peer/accept#...).")
                return@setOnClickListener
            }
            if (acc.museConnections.any { it.equals(peer, ignoreCase = true) }) {
                showToast("Akun ini sudah tercatat terhubung dengan \"$peer\".")
                return@setOnClickListener
            }
            store.addMuseConnection(acc.id, peer)
            sheet.dismiss()
            refreshUi()
            openMuse(acc, signup = false, customUrl = url)
        }

        sheet.setOnDismissListener {
            if (activeBottomSheet === sheet) activeBottomSheet = null
        }
        activeBottomSheet = sheet
        sheet.show()
    }

    // ==================== MUSE BROWSER & SESSION HELPERS ====================

    private fun openMuse(acc: MuseAccount, signup: Boolean, customUrl: String? = null) {
        if (isOpeningBrowser) return
        if (licenseClient.isExpired()) {
            startActivity(Intent(this, ActivationActivity::class.java))
            finish()
            return
        }
        // Saat melebihi kuota, hanya akun tertua yang tetap bisa dibuka.
        val limit = accountLimit()
        if (limit > 0 && store.listAccounts().sortedBy { it.createdAt }.take(limit).none { it.id == acc.id }) {
            showUpgradeDialog()
            return
        }
        if (!SessionIsolation.isSupported()) {
            SessionIsolation.showUnsupportedDialog(this)
            return
        }
        if (isConnectingProxy) return
        val server = store.serverFor(acc)
        if (!server.isComplete()) {
            store.setActiveServer(server.id)
            loadVpsForm()
            showToast("Lengkapi ${server.displayProfileName()} terlebih dahulu.")
            switchToTab(R.id.nav_connection, animate = true)
            return
        }
        isOpeningBrowser = true
        lifecycleScope.launch {
            try {
                // Akun hanya boleh lewat server miliknya sendiri.
                if (!SshSocksProxy.isConnected() || SshSocksProxy.getActiveProfile() != server) {
                    showToast("Menyambungkan ${server.displayProfileName()}…")
                    store.setActiveServer(server.id)
                    loadVpsForm()
                    isConnectingProxy = true
                    val result = try {
                        SshSocksProxy.connect(server)
                    } finally {
                        isConnectingProxy = false
                    }
                    refreshUi()
                    if (!result.ok) {
                        showToast("${result.message} Akun tidak dibuka.")
                        return@launch
                    }
                }
                showToast("Memverifikasi rute anti-bocor VPS...")
                val (ready, reason) = SshSocksProxy.ensureStrictReadyForBrowser()
                if (!ready || SshSocksProxy.getActiveProfile() != server) {
                    showToast(if (ready) "Server berubah. Akun tidak dibuka." else reason)
                    refreshConnectionUi()
                    return@launch
                }
                store.markAccountOpened(acc.id)
                val hasCustomUrl = !customUrl.isNullOrBlank()
                val useGuidedWizard = !hasCustomUrl && (signup || acc.status != "ready")
                val url = if (hasCustomUrl) customUrl!! else if (useGuidedWizard) server.museSignupUrl else server.museHomeUrl
                val intent = Intent(this@MainActivity, MuseBrowserActivity::class.java).apply {
                    putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_ID, acc.id)
                    putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_LABEL, acc.label)
                    putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_AVATAR, acc.avatar)
                    putExtra(MuseBrowserActivity.EXTRA_ACCOUNT_EMAIL, acc.email)
                    putExtra(MuseBrowserActivity.EXTRA_TARGET_URL, url)
                    putExtra(MuseBrowserActivity.EXTRA_DESKTOP_MODE, useGuidedWizard)
                    putExtra(MuseBrowserActivity.EXTRA_GUIDED_WIZARD, useGuidedWizard)
                }
                startActivity(intent)
            } finally {
                isOpeningBrowser = false
            }
        }
    }

    private fun resetAccountSession(acc: MuseAccount, silent: Boolean = false) {
        runCatching {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                ProfileStore.getInstance().deleteProfile("muse_${acc.id}")
            }
        }
        store.updateAccountStatusAuto(acc.id, "draft")
        if (!silent) {
            showToast("Sesi & cookie \"${acc.label}\" dibersihkan. Status akun direset ke Draft.")
            refreshUi()
        }
    }

    private fun showToast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
}
