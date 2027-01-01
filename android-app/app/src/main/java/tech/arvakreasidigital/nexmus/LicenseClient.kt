package tech.arvakreasidigital.nexmus

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.time.Instant
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.math.abs

data class LicenseInfo(
    val key: String,
    val ownerName: String,
    val maxDevices: Int,
    val usedDevices: Int,
    val expiresAt: String?,
    /** Batas akun Muse paket gratis; 0 berarti tanpa batas (lisensi berbayar). */
    val maxAccounts: Int = 0
)

data class LicenseResult(
    val ok: Boolean,
    val message: String,
    val errorType: String? = null,
    val license: LicenseInfo? = null,
    val isOfflineGrace: Boolean = false
)

class LicenseClient(private val context: Context) {

    companion object {
        @Volatile
        var lastSessionOfflineGrace: Boolean = false

        /**
         * Masks a sensitive license key or device ID, keeping at most the last 4 characters.
         * Never exposes full secret values in UI, logs, or screenshots.
         */
        fun maskSecret(raw: String?, visibleTail: Int = 4): String {
            val cleaned = raw?.trim().orEmpty()
            if (cleaned.isEmpty()) return "•••• – ••••"
            val alnum = cleaned.filter { it.isLetterOrDigit() }
            if (alnum.length <= visibleTail + 2) return "•••• – ••••"
            val tail = alnum.takeLast(visibleTail)
            return "•••• – •••• – $tail"
        }
    }

    private val prefs = context.getSharedPreferences("arva_nexmus_license", Context.MODE_PRIVATE)
    private val serverUrl = BuildConfig.LICENSE_SERVER_URL.trimEnd('/')
    private val hmacSecret = BuildConfig.LICENSE_HMAC_SECRET

    @SuppressLint("HardwareIds")
    fun getDeviceId(): String {
        val androidId = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "unknown"
        val raw = "$androidId|${Build.MANUFACTURER}|${Build.MODEL}|${Build.HARDWARE}|android"
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        val hex = digest.joinToString("") { "%02X".format(it) }.take(18)
        return "AND-${hex.substring(0, 6)}-${hex.substring(6, 12)}-${hex.substring(12, 18)}"
    }

    fun getMaskedDeviceId(): String = maskSecret(getDeviceId(), visibleTail = 4)

    fun getDeviceName(): String {
        val brand = Build.MANUFACTURER.replaceFirstChar { it.uppercase() }
        val model = Build.MODEL
        return if (model.startsWith(brand, ignoreCase = true)) model else "$brand $model"
    }

    fun getServerUrl(): String = serverUrl

    fun isActivatedLocally(): Boolean {
        val key = prefs.getString("key", null) ?: return false
        val savedDev = prefs.getString("deviceId", null) ?: return false
        val seal = prefs.getString("localSeal", null) ?: return false
        val verifiedAt = prefs.getLong("verifiedAt", 0L)
        val maxDevices = prefs.getInt("maxDevices", 1)
        val expiresAt = prefs.getString("expiresAt", "") ?: ""
        val devId = getDeviceId()
        if (savedDev != devId) return false
        val expected = computeLocalSeal(key, devId, verifiedAt, maxDevices, expiresAt, prefs.getInt("maxAccounts", 0))
        return constantTimeEquals(seal, expected)
    }

    /** Berlaku juga saat aplikasi dibiarkan terbuka atau offline melewati tanggal berakhir. */
    fun isExpired(): Boolean {
        val raw = getCachedLicense()?.expiresAt ?: return false
        return runCatching { Instant.now().isAfter(Instant.parse(raw)) }.getOrDefault(false)
    }

    fun getCachedLicense(): LicenseInfo? {
        if (!isActivatedLocally()) return null
        val key = prefs.getString("key", null) ?: return null
        return LicenseInfo(
            key = key,
            ownerName = prefs.getString("ownerName", "Pelanggan Arva Nexmus") ?: "Pelanggan Arva Nexmus",
            maxDevices = prefs.getInt("maxDevices", 1),
            usedDevices = prefs.getInt("usedDevices", 1),
            expiresAt = prefs.getString("expiresAt", null),
            maxAccounts = prefs.getInt("maxAccounts", 0)
        )
    }

    suspend fun activate(rawKey: String): LicenseResult = withContext(Dispatchers.IO) {
        val key = rawKey.trim().uppercase()
        if (key.isEmpty()) {
            return@withContext LicenseResult(false, "Masukkan kunci lisensi terlebih dahulu.", "empty")
        }
        val devId = getDeviceId()
        val payload = JSONObject().apply {
            put("licenseKey", key)
            put("deviceId", devId)
            put("deviceName", getDeviceName())
            put("platform", "android")
            put("accountLimitSupported", true)
        }
        try {
            val (code, json) = postJson("$serverUrl/api/license/activate", payload)
            val ok = json.optBoolean("ok", false)
            if (!ok || code >= 400) {
                val msg = json.optString("message", "Aktivasi lisensi gagal.")
                val lower = msg.lowercase()
                val errType = if (code == 409 || Regex("kuota|batas|penuh|maksimal|slot").containsMatchIn(lower)) {
                    "quota"
                } else {
                    "invalid"
                }
                return@withContext LicenseResult(false, msg, errType)
            }

            val licObj = json.optJSONObject("license")
                ?: return@withContext LicenseResult(false, "Respons lisensi tidak lengkap.", "invalid")
            val proofObj = json.optJSONObject("proof")
            if (proofObj != null && !verifyServerProof(licObj, devId, proofObj, checkFreshness = true)) {
                return@withContext LicenseResult(false, "Tanda tangan verifikasi server tidak valid.", "invalid")
            }

            val info = parseLicense(licObj)
            saveLocalLicense(info, devId)
            lastSessionOfflineGrace = false
            LicenseResult(true, json.optString("message", "Lisensi berhasil diaktifkan."), license = info)
        } catch (_: Exception) {
            LicenseResult(
                false,
                "Layanan lisensi tidak dapat dijangkau saat ini. Periksa koneksi internet lalu coba lagi.",
                "network"
            )
        }
    }

    suspend fun verifyOnStartup(): LicenseResult = withContext(Dispatchers.IO) {
        val cached = getCachedLicense()
        if (cached == null) {
            clearLocalLicense()
            lastSessionOfflineGrace = false
            return@withContext LicenseResult(false, "")
        }
        val devId = getDeviceId()
        val payload = JSONObject().apply {
            put("licenseKey", cached.key)
            put("deviceId", devId)
            put("accountLimitSupported", true)
        }
        try {
            val (code, json) = postJson("$serverUrl/api/license/verify", payload)
            if (json.optBoolean("ok", false) && code < 400) {
                val licObj = json.optJSONObject("license") ?: run {
                    lastSessionOfflineGrace = false
                    return@withContext LicenseResult(true, "", license = cached)
                }
                val proofObj = json.optJSONObject("proof")
                if (proofObj != null && !verifyServerProof(licObj, devId, proofObj, checkFreshness = true)) {
                    return@withContext LicenseResult(false, "Tanda tangan server tidak valid.", "invalid")
                }
                val info = parseLicense(licObj)
                saveLocalLicense(info, devId)
                lastSessionOfflineGrace = false
                if (isExpired()) LicenseResult(false, "Masa berlaku lisensi sudah berakhir.", "invalid")
                else LicenseResult(true, "", license = info)
            } else {
                clearLocalLicense()
                lastSessionOfflineGrace = false
                LicenseResult(false, json.optString("message", "Lisensi tidak lagi aktif pada perangkat ini."), "invalid")
            }
        } catch (_: Exception) {
            val verifiedAt = prefs.getLong("verifiedAt", 0L)
            val withinGrace = System.currentTimeMillis() - verifiedAt < 48L * 60 * 60 * 1000
            if (isExpired()) {
                lastSessionOfflineGrace = false
                LicenseResult(false, "Masa berlaku lisensi sudah berakhir. Upgrade di Member Area untuk melanjutkan.", "invalid")
            } else if (withinGrace) {
                lastSessionOfflineGrace = true
                LicenseResult(
                    ok = true,
                    message = "Mode offline (verifikasi terakhir masih berlaku).",
                    license = cached,
                    isOfflineGrace = true
                )
            } else {
                lastSessionOfflineGrace = false
                LicenseResult(false, "Perlu koneksi internet untuk memverifikasi lisensi.", "network")
            }
        }
    }

    suspend fun deactivate(): LicenseResult = withContext(Dispatchers.IO) {
        val cached = getCachedLicense()
        val devId = getDeviceId()
        var serverMessage: String? = null
        if (cached != null) {
            try {
                val payload = JSONObject().apply {
                    put("licenseKey", cached.key)
                    put("deviceId", devId)
                }
                val (code, json) = postJson("$serverUrl/api/license/deactivate", payload)
                if (code in 200..299 && json.optBoolean("ok", true)) {
                    serverMessage = json.optString("message", "").ifBlank { null }
                }
            } catch (_: Exception) {
                /* clear local state even if offline */
            }
        }
        clearLocalLicense()
        lastSessionOfflineGrace = false
        LicenseResult(true, serverMessage ?: "Lisensi dilepas dari perangkat ini.")
    }

    private fun parseLicense(obj: JSONObject): LicenseInfo {
        val exp = if (obj.isNull("expiresAt")) null else obj.optString("expiresAt", "").ifBlank { null }
        return LicenseInfo(
            key = obj.optString("key", ""),
            ownerName = obj.optString("ownerName", "Pelanggan Arva Nexmus"),
            maxDevices = obj.optInt("maxDevices", 1),
            usedDevices = obj.optInt("usedDevices", 1),
            expiresAt = exp,
            maxAccounts = if (obj.optString("tier") == "free") obj.optInt("maxAccounts", 1).coerceAtLeast(1) else 0
        )
    }

    private fun saveLocalLicense(info: LicenseInfo, devId: String) {
        val now = System.currentTimeMillis()
        val exp = info.expiresAt ?: ""
        val seal = computeLocalSeal(info.key, devId, now, info.maxDevices, exp, info.maxAccounts)
        prefs.edit()
            .putString("key", info.key)
            .putString("ownerName", info.ownerName)
            .putInt("maxDevices", info.maxDevices)
            .putInt("usedDevices", info.usedDevices)
            .putInt("maxAccounts", info.maxAccounts)
            .putString("expiresAt", info.expiresAt)
            .putString("deviceId", devId)
            .putLong("verifiedAt", now)
            .putString("localSeal", seal)
            .apply()
    }

    private fun clearLocalLicense() {
        prefs.edit().clear().apply()
    }

    private fun verifyServerProof(
        licObj: JSONObject,
        deviceId: String,
        proof: JSONObject,
        checkFreshness: Boolean
    ): Boolean {
        val sig = proof.optString("signature", "")
        val issuedAt = proof.optLong("issuedAt", 0L)
        if (sig.isEmpty() || issuedAt <= 0L) return false
        if (checkFreshness && abs(System.currentTimeMillis() - issuedAt) > 15L * 60 * 1000) {
            return false
        }
        val key = licObj.optString("key", "")
        val maxDevices = licObj.optInt("maxDevices", 1)
        val expiresAt = if (licObj.isNull("expiresAt")) "" else licObj.optString("expiresAt", "")
        val tier = licObj.optString("tier", "")
        val limit = if (tier == "free") "|$tier|${licObj.optInt("maxAccounts", 1)}" else ""
        val canonical = "$key|$deviceId|$maxDevices|$expiresAt|$issuedAt$limit"
        return constantTimeEquals(sig, hmacSha256Hex(canonical))
    }

    private fun computeLocalSeal(
        key: String,
        devId: String,
        verifiedAt: Long,
        maxDevices: Int,
        expiresAt: String,
        maxAccounts: Int
    ): String {
        val limit = if (maxAccounts > 0) "|$maxAccounts" else ""
        return hmacSha256Hex("ANDROID_LOCAL|$key|$devId|$verifiedAt|$maxDevices|$expiresAt$limit")
    }

    private fun hmacSha256Hex(data: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(hmacSecret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(data.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    private fun constantTimeEquals(a: String, b: String): Boolean {
        if (a.length != b.length || a.isEmpty()) return false
        var diff = 0
        for (i in a.indices) {
            diff = diff or (a[i].code xor b[i].code)
        }
        return diff == 0
    }

    private fun postJson(urlStr: String, body: JSONObject): Pair<Int, JSONObject> {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 12000
            readTimeout = 12000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("User-Agent", "ArvaNexmusAndroid/${BuildConfig.VERSION_NAME}")
        }
        return try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "{}"
            code to runCatching { JSONObject(text) }.getOrDefault(JSONObject())
        } finally {
            conn.disconnect()
        }
    }
}
