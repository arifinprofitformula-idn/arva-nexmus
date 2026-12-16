package tech.arvakreasidigital.nexmus

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import tech.arvakreasidigital.nexmus.databinding.ActivityActivationBinding

class ActivationActivity : AppCompatActivity() {

    private lateinit var binding: ActivityActivationBinding
    private lateinit var licenseClient: LicenseClient
    private var submitting = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityActivationBinding.inflate(layoutInflater)
        setContentView(binding.root)

        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = false
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { v, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
            insets
        }

        licenseClient = LicenseClient(this)
        binding.tvDeviceId.text = licenseClient.getDeviceId()
        binding.tvServerUrl.text = "Server: ${licenseClient.getServerUrl()}"

        // Auto-verify existing local license on startup
        if (licenseClient.isActivatedLocally()) {
            setBusy(true, "Memeriksa lisensi…")
            lifecycleScope.launch {
                val res = licenseClient.verifyOnStartup()
                if (res.ok) {
                    goToWorkspace()
                } else {
                    setBusy(false)
                    if (res.message.isNotBlank()) showFeedback(res.message)
                }
            }
        }

        // Paste button — reads clipboard ONLY when explicitly tapped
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

        // Toggle Device Details
        binding.tvToggleDeviceDetails.setOnClickListener {
            val showing = binding.boxDeviceDetails.visibility == View.VISIBLE
            binding.boxDeviceDetails.visibility = if (showing) View.GONE else View.VISIBLE
            binding.tvToggleDeviceDetails.text = if (showing) "Detail perangkat ▾" else "Detail perangkat ▴"
        }

        // Copy Device ID
        binding.btnCopyDeviceId.setOnClickListener {
            val devId = licenseClient.getDeviceId()
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("ID Perangkat Arva Nexmus", devId))
            binding.btnCopyDeviceId.text = "Tersalin"
            binding.btnCopyDeviceId.postDelayed({ binding.btnCopyDeviceId.text = getString(R.string.btn_copy_id) }, 2000)
        }

        // Submit activation
        binding.btnActivate.setOnClickListener { submitActivation() }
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
            showFeedback("Masukkan kunci lisensi Anda terlebih dahulu.")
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
        finish()
    }
}
