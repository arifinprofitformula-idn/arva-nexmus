package tech.arvakreasidigital.nexmus

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.animation.AccelerateInterpolator
import android.view.inputmethod.EditorInfo
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import tech.arvakreasidigital.nexmus.databinding.ActivityActivationBinding

class ActivationActivity : AppCompatActivity() {

    private lateinit var binding: ActivityActivationBinding
    private lateinit var licenseClient: LicenseClient
    private var submitting = false
    private var verifying = false

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        super.onCreate(savedInstanceState)

        // Subtle, immediate exit choreography integrated with Android SplashScreen API (no sleep/fake timer)
        splashScreen.setOnExitAnimationListener { splashProvider ->
            if (!ValueAnimator.areAnimatorsEnabled()) {
                splashProvider.remove()
                return@setOnExitAnimationListener
            }
            val splashView = splashProvider.view
            val fadeOut = ObjectAnimator.ofPropertyValuesHolder(
                splashView,
                PropertyValuesHolder.ofFloat(View.ALPHA, 1f, 0f)
            ).apply {
                duration = 180L
                interpolator = AccelerateInterpolator()
                addListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        splashProvider.remove()
                    }
                    override fun onAnimationCancel(animation: Animator) {
                        splashProvider.remove()
                    }
                })
            }
            runCatching {
                splashProvider.iconView.animate()
                    .scaleX(1.04f)
                    .scaleY(1.04f)
                    .alpha(0f)
                    .setDuration(170L)
                    .start()
            }
            fadeOut.start()
        }

        WindowCompat.setDecorFitsSystemWindows(window, false)
        binding = ActivityActivationBinding.inflate(layoutInflater)
        setContentView(binding.root)

        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        val basePad = (20 * resources.displayMetrics.density).toInt()
        ViewCompat.setOnApplyWindowInsetsListener(binding.activationRoot) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            v.setPadding(basePad + bars.left, basePad + bars.top, basePad + bars.right, basePad + bars.bottom)
            insets
        }

        licenseClient = LicenseClient(this)
        // Mask Device ID in UI by default so full identifier is never casually exposed in screenshots
        binding.tvDeviceId.text = licenseClient.getMaskedDeviceId()
        binding.tvDeviceModel.text = "Perangkat: ${licenseClient.getDeviceName()}"

        setupListeners()

        // Route based on actual cached license state without showing private data before verification
        if (licenseClient.isActivatedLocally()) {
            startStartupVerification()
        } else {
            showActivationForm()
        }
    }

    private fun startStartupVerification() {
        if (verifying) return
        verifying = true
        binding.boxActivationCard.visibility = View.GONE
        binding.boxVerifyState.visibility = View.VISIBLE
        binding.pbVerify.visibility = View.VISIBLE
        binding.tvVerifyTitle.text = getString(R.string.verifying_license_title)
        binding.tvVerifyDesc.text = getString(R.string.verifying_license_desc)
        binding.btnRetryVerify.visibility = View.GONE
        binding.btnSwitchToActivate.visibility = View.GONE

        lifecycleScope.launch {
            val res = licenseClient.verifyOnStartup()
            verifying = false
            if (res.ok) {
                goToWorkspace()
            } else if (res.errorType == "network") {
                binding.pbVerify.visibility = View.GONE
                binding.tvVerifyTitle.text = "Verifikasi gagal"
                binding.tvVerifyDesc.text = res.message.ifBlank {
                    "Periksa koneksi internet Anda lalu coba lagi."
                }
                binding.btnRetryVerify.visibility = View.VISIBLE
                binding.btnSwitchToActivate.visibility = View.VISIBLE
            } else {
                showActivationForm(res.message)
            }
        }
    }

    private fun showActivationForm(initialError: String? = null) {
        binding.boxVerifyState.visibility = View.GONE
        binding.boxActivationCard.visibility = View.VISIBLE
        if (!initialError.isNullOrBlank()) {
            showFeedback(initialError)
        }
    }

    private fun setupListeners() {
        binding.btnRetryVerify.setOnClickListener { startStartupVerification() }
        binding.btnSwitchToActivate.setOnClickListener { showActivationForm() }

        // Paste button reads clipboard ONLY when explicitly tapped by user
        binding.btnPasteKey.setOnClickListener {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val text = cm.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
            if (text.isEmpty()) {
                Toast.makeText(this, "Clipboard kosong.", Toast.LENGTH_SHORT).show()
            } else {
                binding.etLicenseKey.setText(text)
                binding.etLicenseKey.setSelection(text.length)
                binding.tvGateFeedback.visibility = View.GONE
            }
        }

        // Collapsible Device Details
        binding.tvToggleDeviceDetails.setOnClickListener {
            val showing = binding.boxDeviceDetails.visibility == View.VISIBLE
            binding.boxDeviceDetails.visibility = if (showing) View.GONE else View.VISIBLE
            binding.tvToggleDeviceDetails.text = if (showing) "Detail perangkat ▾" else "Detail perangkat ▴"
        }

        // Copy Device ID ONLY on explicit tap
        binding.btnCopyDeviceId.setOnClickListener {
            val devId = licenseClient.getDeviceId()
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("ID Perangkat Arva Nexmus", devId))
            binding.btnCopyDeviceId.text = "Tersalin"
            binding.btnCopyDeviceId.postDelayed(
                { binding.btnCopyDeviceId.text = getString(R.string.btn_copy_id) },
                2000
            )
        }

        binding.btnActivate.setOnClickListener { submitActivation() }
        binding.btnOpenPortal.setOnClickListener {
            val portalUrl = "${licenseClient.getServerUrl()}/login"
            runCatching {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(portalUrl)))
            }.onFailure {
                Toast.makeText(this, "Tidak dapat membuka browser. Kunjungi $portalUrl", Toast.LENGTH_LONG).show()
            }
        }
        binding.etLicenseKey.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_GO) {
                submitActivation()
                true
            } else {
                false
            }
        }
    }

    private fun submitActivation() {
        if (submitting) return
        val key = binding.etLicenseKey.text?.toString()?.trim().orEmpty()
        if (key.isEmpty()) {
            showFeedback("Masukkan kunci lisensi terlebih dahulu.")
            return
        }

        submitting = true
        binding.tvGateFeedback.visibility = View.GONE
        setBusy(true, getString(R.string.btn_activating))

        lifecycleScope.launch {
            val res = licenseClient.activate(key)
            submitting = false
            if (res.ok) {
                Toast.makeText(this@ActivationActivity, res.message, Toast.LENGTH_SHORT).show()
                goToWorkspace()
            } else {
                setBusy(false)
                showFeedback(res.message)
            }
        }
    }

    private fun setBusy(busy: Boolean, label: String = getString(R.string.btn_activate)) {
        binding.btnActivate.isEnabled = !busy
        binding.etLicenseKey.isEnabled = !busy
        binding.btnPasteKey.isEnabled = !busy
        binding.btnActivate.text = label
        binding.pbActivate.visibility = if (busy) View.VISIBLE else View.GONE
    }

    private fun showFeedback(msg: String) {
        binding.tvGateFeedback.text = msg
        binding.tvGateFeedback.visibility = View.VISIBLE
    }

    private fun goToWorkspace() {
        startActivity(Intent(this, MainActivity::class.java))
        @Suppress("DEPRECATION")
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out)
        finish()
    }
}
