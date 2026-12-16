package tech.arvakreasidigital.nexmus

import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.DataInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.Properties
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class ProxyConnectResult(
    val ok: Boolean,
    val message: String
)

data class IpCheckResult(
    val localIp: String,
    val proxyIp: String,
    val country: String,
    val safe: Boolean,
    val summary: String
)

object SshSocksProxy {

    private var sshSession: Session? = null
    private var serverSocket: ServerSocket? = null
    private var activePort: Int = 1080
    private var activeVpsIp: String = ""
    private val running = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()

    fun isConnected(): Boolean = running.get() && (sshSession?.isConnected == true)
    fun getActivePort(): Int = activePort
    fun getActiveVpsIp(): String = activeVpsIp

    suspend fun connect(profile: VpsProfile): ProxyConnectResult = withContext(Dispatchers.IO) {
        if (profile.vpsIp.isBlank()) {
            return@withContext ProxyConnectResult(false, "Alamat Server (IP VPS) wajib diisi.")
        }
        if (profile.sshPassword.isBlank()) {
            return@withContext ProxyConnectResult(false, "Password SSH wajib diisi.")
        }

        disconnect()

        try {
            val jsch = JSch()
            val session = jsch.getSession(profile.sshUser.ifBlank { "root" }, profile.vpsIp.trim(), profile.sshPort)
            session.setPassword(profile.sshPassword)
            val cfg = Properties().apply {
                put("StrictHostKeyChecking", "no")
                put("PreferredAuthentications", "password,keyboard-interactive")
            }
            session.setConfig(cfg)
            session.serverAliveInterval = 15000
            session.serverAliveCountMax = 4
            session.connect(15000)

            val bindPort = profile.localPort.coerceIn(1024, 65535)
            val ss = ServerSocket(bindPort, 64, InetAddress.getByName("127.0.0.1"))

            sshSession = session
            serverSocket = ss
            activePort = bindPort
            activeVpsIp = profile.vpsIp.trim()
            running.set(true)

            executor.submit { acceptLoop(ss, session) }
            applyWebViewProxy(bindPort)

            ProxyConnectResult(true, "Terhubung ke VPS ${profile.vpsIp} (SOCKS5 :$bindPort).")
        } catch (e: Exception) {
            disconnect()
            val msg = e.message?.take(140) ?: "Gagal terhubung ke server SSH."
            ProxyConnectResult(false, "Koneksi gagal: $msg")
        }
    }

    fun disconnect() {
        running.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
        runCatching { sshSession?.disconnect() }
        sshSession = null
        activeVpsIp = ""
        clearWebViewProxy()
    }

    private fun applyWebViewProxy(port: Int) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        val config = ProxyConfig.Builder()
            .addProxyRule("socks5://127.0.0.1:$port")
            .addBypassRule("<-loopback>")
            .build()
        ProxyController.getInstance().setProxyOverride(config, { it.run() }) {}
    }

    private fun clearWebViewProxy() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        runCatching {
            ProxyController.getInstance().clearProxyOverride({ it.run() }) {}
        }
    }

    private fun acceptLoop(ss: ServerSocket, session: Session) {
        while (running.get() && !ss.isClosed && session.isConnected) {
            try {
                val client = ss.accept()
                executor.submit { handleSocks5Client(client, session) }
            } catch (_: Exception) {
                if (!running.get()) break
            }
        }
    }

    private fun handleSocks5Client(client: Socket, session: Session) {
        var channel: ChannelDirectTCPIP? = null
        try {
            client.soTimeout = 20000
            client.tcpNoDelay = true
            val input = DataInputStream(client.getInputStream())
            val output = client.getOutputStream()

            // 1. Greeting: VER(1) NMETHODS(1) METHODS(N)
            val ver = input.readUnsignedByte()
            if (ver != 0x05) return
            val nMethods = input.readUnsignedByte()
            val methods = ByteArray(nMethods)
            input.readFully(methods)
            output.write(byteArrayOf(0x05, 0x00)) // NO AUTH
            output.flush()

            // 2. Request: VER(1) CMD(1) RSV(1) ATYP(1) DST.ADDR DST.PORT(2)
            val rVer = input.readUnsignedByte()
            val cmd = input.readUnsignedByte()
            input.readUnsignedByte() // rsv
            val atyp = input.readUnsignedByte()
            if (rVer != 0x05 || cmd != 0x01) {
                output.write(byteArrayOf(0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                output.flush()
                return
            }

            val destHost = when (atyp) {
                0x01 -> {
                    val b = ByteArray(4)
                    input.readFully(b)
                    InetAddress.getByAddress(b).hostAddress ?: return
                }
                0x03 -> {
                    val len = input.readUnsignedByte()
                    val b = ByteArray(len)
                    input.readFully(b)
                    String(b, Charsets.UTF_8)
                }
                else -> {
                    output.write(byteArrayOf(0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                    output.flush()
                    return
                }
            }
            val destPort = input.readUnsignedShort()

            // 3. Forward via SSH DirectTCPIP
            channel = (session.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                setHost(destHost)
                setPort(destPort)
                setOrgIPAddress("127.0.0.1")
                setOrgPort(0)
            }
            val chIn = channel.inputStream
            val chOut = channel.outputStream
            channel.connect(15000)

            // 4. Reply success
            output.write(byteArrayOf(0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            output.flush()
            client.soTimeout = 0

            // 5. Bidirectional pipe
            val t = executor.submit { pipe(chIn, output) }
            pipe(input, chOut)
            runCatching { t.get() }
        } catch (_: Exception) {
            /* connection closed */
        } finally {
            runCatching { channel?.disconnect() }
            runCatching { client.close() }
        }
    }

    private fun pipe(src: InputStream, dst: OutputStream) {
        val buf = ByteArray(16384)
        try {
            while (true) {
                val n = src.read(buf)
                if (n <= 0) break
                dst.write(buf, 0, n)
                dst.flush()
            }
        } catch (_: Exception) {
            /* closed */
        }
    }

    suspend fun checkIps(): IpCheckResult = withContext(Dispatchers.IO) {
        val localIp = fetchText("https://api.ipify.org?format=text", null) ?: "—"
        if (!isConnected()) {
            return@withContext IpCheckResult(
                localIp = localIp,
                proxyIp = "—",
                country = "—",
                safe = false,
                summary = "Belum terhubung ke VPS. Klik Hubungkan terlebih dahulu."
            )
        }
        val socks = Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", activePort))
        val proxyIp = fetchText("https://api.ipify.org?format=text", socks) ?: "—"
        val country = fetchCountry(socks) ?: "—"
        val safe = proxyIp != "—" && localIp != proxyIp
        val summary = when {
            proxyIp == "—" -> "Gagal memeriksa IP melalui tunnel VPS."
            !safe -> "Peringatan: IP keluar sama dengan IP HP."
            else -> "AMAN — Keluar lewat VPS ($country), bukan IP HP."
        }
        IpCheckResult(localIp, proxyIp, country, safe, summary)
    }

    private fun fetchText(urlStr: String, proxy: Proxy?): String? {
        return runCatching {
            val url = URL(urlStr)
            val conn = ((if (proxy != null) url.openConnection(proxy) else url.openConnection()) as HttpURLConnection).apply {
                connectTimeout = 10000
                readTimeout = 10000
            }
            try {
                conn.inputStream.bufferedReader().use { it.readText().trim().split(Regex("\\s+")).firstOrNull() }
            } finally {
                conn.disconnect()
            }
        }.getOrNull()
    }

    private fun fetchCountry(proxy: Proxy): String? {
        return runCatching {
            val url = URL("https://ipwho.is/")
            val conn = (url.openConnection(proxy) as HttpURLConnection).apply {
                connectTimeout = 10000
                readTimeout = 10000
            }
            try {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val j = JSONObject(body)
                val code = j.optString("country_code", "")
                val name = j.optString("country", "")
                if (code.isNotEmpty()) "$code ($name)" else name.ifEmpty { null }
            } finally {
                conn.disconnect()
            }
        }.getOrNull()
    }
}
