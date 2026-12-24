package tech.arvakreasidigital.nexmus

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URI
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
    val usageCheckedAt: Long = 0L,
    val serverId: String = "",
    val museConnections: List<String> = emptyList()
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
    val museHomeUrl: String = "https://muse.ai/",
    val id: String = ""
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

data class ImportResult(val added: List<VpsProfile>, val skipped: Int)

class AppStore(context: Context) {

    private val accountsFile = File(context.filesDir, "accounts.json")
    private val legacyVpsFile = File(context.filesDir, "vps-profile.json")
    private val serversFile = File(context.filesDir, "vps-profiles.json")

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
                            usageCheckedAt = o.optLong("usageCheckedAt", 0L),
                            serverId = o.optString("serverId", ""),
                            museConnections = buildList {
                                val cArr = o.optJSONArray("museConnections")
                                if (cArr != null) {
                                    for (j in 0 until cArr.length()) {
                                        val s = cArr.optString(j, "").trim()
                                        if (s.isNotEmpty()) add(s)
                                    }
                                }
                            }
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
                    put("serverId", a.serverId)
                    put("museConnections", JSONArray(a.museConnections))
                }
            )
        }
        accountsFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun addMuseConnection(id: String, peerLabel: String) {
        val clean = peerLabel.trim().take(60).ifEmpty { "Partner / Laptop" }
        val updated = listAccounts().map { acc ->
            if (acc.id == id && acc.museConnections.none { it.equals(clean, ignoreCase = true) }) {
                acc.copy(museConnections = acc.museConnections + clean)
            } else acc
        }
        saveAccounts(updated)
    }

    fun removeMuseConnection(id: String, peerLabel: String) {
        val updated = listAccounts().map { acc ->
            if (acc.id == id) {
                acc.copy(museConnections = acc.museConnections.filterNot { it.equals(peerLabel, ignoreCase = true) })
            } else acc
        }
        saveAccounts(updated)
    }

    fun createAccount(
        rawLabel: String,
        email: String = "",
        avatar: String = suggestDefaultAvatar(),
        serverId: String = ""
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
            avatar = avatar.trim().ifEmpty { AvatarManager.DEFAULT_AVATAR },
            serverId = serverId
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

    fun updateAccountServer(id: String, serverId: String) {
        saveAccounts(listAccounts().map { if (it.id == id) it.copy(serverId = serverId) else it })
    }

    // ---------- Daftar server ----------

    fun listServers(): List<VpsProfile> = loadServerState().second

    /** Server yang dipilih di tab Koneksi. */
    fun loadVpsProfile(): VpsProfile {
        val (activeId, servers) = loadServerState()
        return servers.firstOrNull { it.id == activeId } ?: servers.first()
    }

    /** Akun tanpa pilihan server memakai server pertama, bukan server yang kebetulan aktif. */
    fun serverFor(account: MuseAccount): VpsProfile {
        val servers = listServers()
        return servers.firstOrNull { it.id == account.serverId } ?: servers.first()
    }

    fun setActiveServer(id: String) {
        val servers = listServers()
        if (servers.any { it.id == id }) saveServerState(id, servers)
    }

    fun saveVpsProfile(profile: VpsProfile) {
        val (activeId, servers) = loadServerState()
        val targetId = profile.id.ifEmpty { activeId }
        saveServerState(activeId, servers.map { if (it.id == targetId) profile.copy(id = targetId) else it })
    }

    fun addServer(): VpsProfile {
        val servers = listServers()
        val created = VpsProfile(profileName = "Server ${servers.size + 1}", id = UUID.randomUUID().toString())
        saveServerState(created.id, servers + created)
        return created
    }

    /** Akun yang memakai server terhapus dipindah ke server pertama yang tersisa. */
    fun deleteServer(id: String): VpsProfile? {
        val (activeId, servers) = loadServerState()
        val remaining = servers.filterNot { it.id == id }
        if (remaining.isEmpty() || remaining.size == servers.size) return null
        val replacement = remaining.first()
        saveAccounts(
            listAccounts().map {
                if (serverFor(it).id == id) it.copy(serverId = replacement.id) else it
            }
        )
        saveServerState(if (activeId == id) replacement.id else activeId, remaining)
        return replacement
    }

    /** Format sama dengan desktop: IP:Port:User:Pass, Nama|IP:Port|User|Pass, atau socks5://. */
    fun importSocksServers(rawText: String, prefix: String): ImportResult {
        val (activeId, current) = loadServerState()
        val cleanPrefix = prefix.trim().ifEmpty { "IP-Klaster" }
        val seen = current.filter { it.connectionMode == "socks5udp" }
            .map { Triple(it.vpsIp, it.udpPort, it.udpUser) }.toMutableSet()
        val added = mutableListOf<VpsProfile>()
        var skipped = 0
        var sequence = current.count { it.vpsIp.isNotBlank() }

        for (line in rawText.lines().map { it.trim() }) {
            if (line.isEmpty() || line.startsWith("#")) continue
            var name = ""
            var host = ""
            var port = 0
            var user = ""
            var password = ""
            if (Regex("^socks5?://.*", RegexOption.IGNORE_CASE).matches(line)) {
                runCatching {
                    val uri = URI(line)
                    host = uri.host.orEmpty()
                    port = if (uri.port > 0) uri.port else 1080
                    val info = uri.userInfo.orEmpty()
                    user = info.substringBefore(':')
                    password = info.substringAfter(':', "")
                }
            } else if (line.contains('|')) {
                val parts = line.split('|').map { it.trim() }
                name = parts[0]
                val address = parts.getOrElse(1) { "" }
                host = address.substringBefore(':').trim()
                port = address.substringAfter(':', "1080").trim().toIntOrNull() ?: 0
                user = parts.getOrElse(2) { "" }
                password = parts.getOrElse(3) { "" }
            } else {
                val parts = line.split(':', limit = 4)
                host = parts[0].trim()
                port = parts.getOrNull(1)?.trim()?.toIntOrNull() ?: 0
                user = parts.getOrElse(2) { "" }.trim()
                password = parts.getOrElse(3) { "" }.trim()
            }

            if (host.isEmpty() || host.contains(' ') || port !in 1..65535 || !seen.add(Triple(host, port, user))) {
                skipped++
                continue
            }
            sequence++
            added += VpsProfile(
                profileName = name.ifEmpty { "$cleanPrefix ${sequence.toString().padStart(2, '0')}" },
                connectionMode = "socks5udp",
                vpsIp = host,
                udpPort = port,
                udpUser = user,
                udpPassword = password,
                id = UUID.randomUUID().toString()
            )
        }

        if (added.isNotEmpty()) {
            // Profil kosong bawaan tidak perlu dipertahankan setelah ada server sungguhan.
            val kept = current.filter { it.vpsIp.isNotBlank() }
            val all = kept + added
            saveServerState(if (all.any { it.id == activeId }) activeId else all.first().id, all)
        }
        return ImportResult(added, skipped)
    }

    /** Bagikan server ke semua akun secara berurutan. */
    fun distributeServers(servers: List<VpsProfile>) {
        if (servers.isEmpty()) return
        saveAccounts(listAccounts().mapIndexed { i, a -> a.copy(serverId = servers[i % servers.size].id) })
    }

    private fun loadServerState(): Pair<String, List<VpsProfile>> {
        if (serversFile.exists()) {
            val parsed = runCatching {
                val root = JSONObject(serversFile.readText(Charsets.UTF_8))
                val arr = root.getJSONArray("profiles")
                root.optString("activeId") to List(arr.length()) { profileFromJson(arr.getJSONObject(it)) }
            }.getOrNull()
            if (parsed != null && parsed.second.isNotEmpty()) return parsed
        }
        // Pertama kali: bawa pengaturan lama menjadi "Profil utama".
        val legacy = runCatching { profileFromJson(JSONObject(legacyVpsFile.readText(Charsets.UTF_8))) }
            .getOrDefault(VpsProfile())
        val first = legacy.copy(id = UUID.randomUUID().toString())
        saveServerState(first.id, listOf(first))
        return first.id to listOf(first)
    }

    private fun saveServerState(activeId: String, servers: List<VpsProfile>) {
        val arr = JSONArray()
        for (server in servers) arr.put(profileToJson(server))
        val root = JSONObject().put("activeId", activeId).put("profiles", arr)
        val temp = File(serversFile.path + ".tmp")
        temp.writeText(root.toString(2), Charsets.UTF_8)
        if (!temp.renameTo(serversFile)) {
            serversFile.writeText(temp.readText(Charsets.UTF_8), Charsets.UTF_8)
            temp.delete()
        }
    }

    private fun profileFromJson(o: JSONObject) = VpsProfile(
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
        museHomeUrl = o.optString("museHomeUrl", "https://muse.ai/"),
        id = o.optString("id", "")
    )

    private fun profileToJson(profile: VpsProfile) = JSONObject().apply {
        put("id", profile.id)
        put("profileName", profile.profileName.trim().ifEmpty { "Profil utama" })
        put("connectionMode", if (profile.connectionMode == "socks5udp") "socks5udp" else "ssh")
        put("vpsIp", profile.vpsIp.trim())
        put("sshPort", profile.sshPort.coerceIn(1, 65535))
        put("sshUser", profile.sshUser.trim().ifEmpty { "root" })
        put("sshPassword", profile.sshPassword)
        put("udpPort", profile.udpPort.coerceIn(1, 65535))
        // Proxy tanpa autentikasi harus tetap kosong.
        put("udpUser", profile.udpUser.trim())
        put("udpPassword", profile.udpPassword)
        put("localPort", profile.localPort.coerceIn(1024, 65535))
        put("museSignupUrl", profile.museSignupUrl.trim().ifEmpty { "https://muse.ai/join" })
        put("museHomeUrl", profile.museHomeUrl.trim().ifEmpty { "https://muse.ai/" })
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
                udpUser = username.trim().ifEmpty { if (newPasswordOrBlank.isEmpty() && prev.udpPassword.isEmpty()) "" else "arva" },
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
