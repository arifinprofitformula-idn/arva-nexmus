package tech.arvakreasidigital.nexmus

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

data class MuseAccount(
    val id: String,
    val label: String,
    val email: String = "",
    val status: String = "draft",
    val createdAt: Long = System.currentTimeMillis(),
    val lastOpenedAt: Long = 0L,
    val avatar: String = AvatarManager.DEFAULT_AVATAR,
    val autoApprove: Boolean = false,
    val usagePercent: Int = -1,
    val usageRemainingText: String = "",
    val usageCheckedAt: Long = 0L
) {
    fun recencyTimestamp(): Long = maxOf(lastOpenedAt, createdAt)
}

data class VpsProfile(
    val profileName: String = "Profil utama",
    val connectionMode: String = "ssh",
    val vpsIp: String = "",
    val sshPort: Int = 22,
    val sshUser: String = "root",
    val sshPassword: String = "",
    val udpPort: Int = 10808,
    val udpUser: String = "arva",
    val udpPassword: String = "",
    val localPort: Int = 1080,
    val museSignupUrl: String = "https://muse.ai/join",
    val museHomeUrl: String = "https://muse.ai/"
) {
    fun isComplete(): Boolean {
        if (vpsIp.isBlank()) return false
        return if (connectionMode == "socks5udp") {
            udpPort in 1..65535
        } else {
            sshPort in 1..65535 && sshUser.isNotBlank() && sshPassword.isNotBlank()
        }
    }

    fun hasSavedPassword(isUdp: Boolean = connectionMode == "socks5udp"): Boolean {
        return if (isUdp) udpPassword.isNotBlank() else sshPassword.isNotBlank()
    }

    fun displayProfileName(): String = profileName.trim().ifEmpty { "Profil utama" }
}

class AppStore(context: Context) {

    private val accountsFile = File(context.filesDir, "accounts.json")
    private val vpsFile = File(context.filesDir, "vps-profile.json")

    fun listAccounts(): List<MuseAccount> {
        if (!accountsFile.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(accountsFile.readText(Charsets.UTF_8))
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val savedAvatar = o.optString("avatar", "").trim()
                    add(
                        MuseAccount(
                            id = o.optString("id", UUID.randomUUID().toString()),
                            label = o.optString("label", "Muse ${i + 1}"),
                            email = o.optString("email", ""),
                            status = o.optString("status", "draft"),
                            createdAt = o.optLong("createdAt", 0L),
                            lastOpenedAt = o.optLong("lastOpenedAt", 0L),
                            avatar = savedAvatar.ifEmpty { AvatarManager.DEFAULT_AVATAR },
                            autoApprove = o.optBoolean("autoApprove", false),
                            usagePercent = o.optInt("usagePercent", -1),
                            usageRemainingText = o.optString("usageRemainingText", ""),
                            usageCheckedAt = o.optLong("usageCheckedAt", 0L)
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    fun listRecentAccounts(limit: Int = 3): Pair<List<MuseAccount>, Boolean> {
        val all = listAccounts()
        val hasTimestamps = all.any { it.recencyTimestamp() > 0L }
        val sorted = if (hasTimestamps) {
            all.sortedByDescending { it.recencyTimestamp() }
        } else {
            all
        }
        return sorted.take(limit) to hasTimestamps
    }

    fun suggestDefaultAvatar(): String {
        val existing = listAccounts()
        if (existing.isEmpty()) return AvatarManager.DEFAULT_AVATAR // Siera is always first default
        val used = existing.map { it.avatar }.toSet()
        return AvatarManager.PRESET_NAMES.firstOrNull { it !in used }
            ?: AvatarManager.PRESET_NAMES[existing.size % AvatarManager.PRESET_NAMES.size]
    }

    private fun saveAccounts(list: List<MuseAccount>) {
        val arr = JSONArray()
        for (a in list) {
            arr.put(
                JSONObject().apply {
                    put("id", a.id)
                    put("label", a.label)
                    put("email", a.email)
                    put("status", a.status)
                    put("createdAt", a.createdAt)
                    put("lastOpenedAt", a.lastOpenedAt)
                    put("avatar", a.avatar.ifBlank { AvatarManager.DEFAULT_AVATAR })
                    put("autoApprove", a.autoApprove)
                    put("usagePercent", a.usagePercent)
                    put("usageRemainingText", a.usageRemainingText)
                    put("usageCheckedAt", a.usageCheckedAt)
                }
            )
        }
        accountsFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun createAccount(
        rawLabel: String,
        email: String = "",
        avatar: String = suggestDefaultAvatar()
    ): MuseAccount {
        val current = listAccounts().toMutableList()
        val label = rawLabel.trim().ifEmpty {
            val num = (current.size + 1).toString().padStart(2, '0')
            "Muse $num"
        }
        val now = System.currentTimeMillis()
        val acc = MuseAccount(
            id = UUID.randomUUID().toString(),
            label = label,
            email = email.trim(),
            status = "draft",
            createdAt = now,
            lastOpenedAt = 0L,
            avatar = avatar.trim().ifEmpty { AvatarManager.DEFAULT_AVATAR }
        )
        current.add(0, acc)
        saveAccounts(current)
        return acc
    }

    fun updateAccount(
        id: String,
        label: String,
        email: String,
        status: String,
        avatar: String? = null
    ) {
        val updated = listAccounts().map {
            if (it.id == id) it.copy(
                label = label.trim().ifEmpty { it.label },
                email = email.trim(),
                status = status,
                avatar = avatar?.trim()?.ifEmpty { it.avatar } ?: it.avatar
            ) else it
        }
        saveAccounts(updated)
    }

    fun updateAccountAvatar(id: String, avatar: String) {
        val clean = avatar.trim().ifEmpty { AvatarManager.DEFAULT_AVATAR }
        val updated = listAccounts().map {
            if (it.id == id) it.copy(avatar = clean) else it
        }
        saveAccounts(updated)
    }

    fun updateAccountAutoApprove(id: String, enabled: Boolean) {
        val updated = listAccounts().map {
            if (it.id == id) it.copy(autoApprove = enabled) else it
        }
        saveAccounts(updated)
    }

    fun updateAccountUsage(id: String, percent: Int, remainingText: String) {
        val updated = listAccounts().map {
            if (it.id == id) it.copy(
                usagePercent = percent,
                usageRemainingText = remainingText.trim(),
                usageCheckedAt = System.currentTimeMillis()
            ) else it
        }
        saveAccounts(updated)
    }

    fun updateAccountStatusAuto(id: String, status: String, email: String? = null) {
        val cleanEmail = email?.trim()
        val updated = listAccounts().map {
            if (it.id == id) {
                it.copy(
                    status = status,
                    email = if (!cleanEmail.isNullOrEmpty()) cleanEmail else it.email
                )
            } else it
        }
        saveAccounts(updated)
    }

    fun markAccountOpened(id: String) {
        val now = System.currentTimeMillis()
        val updated = listAccounts().map {
            if (it.id == id) it.copy(lastOpenedAt = now) else it
        }
        saveAccounts(updated)
    }

    fun deleteAccount(id: String) {
        saveAccounts(listAccounts().filterNot { it.id == id })
    }

    fun loadVpsProfile(): VpsProfile {
        if (!vpsFile.exists()) return VpsProfile()
        return runCatching {
            val o = JSONObject(vpsFile.readText(Charsets.UTF_8))
            VpsProfile(
                profileName = o.optString("profileName", "Profil utama").ifBlank { "Profil utama" },
                connectionMode = o.optString("connectionMode", "ssh"),
                vpsIp = o.optString("vpsIp", ""),
                sshPort = o.optInt("sshPort", 22),
                sshUser = o.optString("sshUser", "root"),
                sshPassword = o.optString("sshPassword", ""),
                udpPort = o.optInt("udpPort", 10808),
                udpUser = o.optString("udpUser", "arva"),
                udpPassword = o.optString("udpPassword", ""),
                localPort = o.optInt("localPort", 1080),
                museSignupUrl = o.optString("museSignupUrl", "https://muse.ai/join"),
                museHomeUrl = o.optString("museHomeUrl", "https://muse.ai/")
            )
        }.getOrDefault(VpsProfile())
    }

    fun saveVpsProfile(profile: VpsProfile) {
        val o = JSONObject().apply {
            put("profileName", profile.profileName.trim().ifEmpty { "Profil utama" })
            put("connectionMode", if (profile.connectionMode == "socks5udp") "socks5udp" else "ssh")
            put("vpsIp", profile.vpsIp.trim())
            put("sshPort", profile.sshPort.coerceIn(1, 65535))
            put("sshUser", profile.sshUser.trim().ifEmpty { "root" })
            put("sshPassword", profile.sshPassword)
            put("udpPort", profile.udpPort.coerceIn(1, 65535))
            put("udpUser", profile.udpUser.trim().ifEmpty { "arva" })
            put("udpPassword", profile.udpPassword)
            put("localPort", profile.localPort.coerceIn(1024, 65535))
            put("museSignupUrl", profile.museSignupUrl.trim().ifEmpty { "https://muse.ai/join" })
            put("museHomeUrl", profile.museHomeUrl.trim().ifEmpty { "https://muse.ai/" })
        }
        vpsFile.writeText(o.toString(2), Charsets.UTF_8)
    }

    /**
     * Saves updated server configuration while preserving existing saved password
     * whenever the user leaves the password update input blank.
     */
    fun saveVpsProfilePreservingSecrets(
        profileName: String,
        isUdpMode: Boolean,
        vpsIp: String,
        port: Int,
        username: String,
        newPasswordOrBlank: String,
        localPort: Int
    ): VpsProfile {
        val prev = loadVpsProfile()
        val updated = if (isUdpMode) {
            prev.copy(
                profileName = profileName.trim().ifEmpty { "Profil utama" },
                connectionMode = "socks5udp",
                vpsIp = vpsIp.trim(),
                udpPort = port.coerceIn(1, 65535),
                udpUser = username.trim().ifEmpty { "arva" },
                udpPassword = if (newPasswordOrBlank.isNotEmpty()) newPasswordOrBlank else prev.udpPassword,
                localPort = localPort.coerceIn(1024, 65535)
            )
        } else {
            prev.copy(
                profileName = profileName.trim().ifEmpty { "Profil utama" },
                connectionMode = "ssh",
                vpsIp = vpsIp.trim(),
                sshPort = port.coerceIn(1, 65535),
                sshUser = username.trim().ifEmpty { "root" },
                sshPassword = if (newPasswordOrBlank.isNotEmpty()) newPasswordOrBlank else prev.sshPassword,
                localPort = localPort.coerceIn(1024, 65535)
            )
        }
        saveVpsProfile(updated)
        return updated
    }
}
