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
    val createdAt: Long = System.currentTimeMillis()
)

data class VpsProfile(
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
)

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
                    add(
                        MuseAccount(
                            id = o.optString("id", UUID.randomUUID().toString()),
                            label = o.optString("label", "Muse ${i + 1}"),
                            email = o.optString("email", ""),
                            status = o.optString("status", "draft"),
                            createdAt = o.optLong("createdAt", System.currentTimeMillis())
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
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
                }
            )
        }
        accountsFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun createAccount(rawLabel: String, email: String = ""): MuseAccount {
        val current = listAccounts().toMutableList()
        val label = rawLabel.trim().ifEmpty {
            val num = (current.size + 1).toString().padStart(2, '0')
            "Muse $num"
        }
        val acc = MuseAccount(
            id = UUID.randomUUID().toString(),
            label = label,
            email = email.trim(),
            status = "draft"
        )
        current.add(0, acc)
        saveAccounts(current)
        return acc
    }

    fun updateAccount(id: String, label: String, email: String, status: String) {
        val updated = listAccounts().map {
            if (it.id == id) it.copy(label = label.trim().ifEmpty { it.label }, email = email.trim(), status = status)
            else it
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
}
