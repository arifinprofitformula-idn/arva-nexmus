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
import java.net.DatagramPacket
import java.net.DatagramSocket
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
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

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
    private var activeMode: String = "ssh"
    private var activeProfile: VpsProfile? = null
    private val running = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()

    fun isConnected(): Boolean = running.get() && (activeMode == "socks5udp" || sshSession?.isConnected == true)
    fun getActivePort(): Int = activePort
    fun getActiveVpsIp(): String = activeVpsIp
    fun getActiveMode(): String = activeMode

    suspend fun connect(profile: VpsProfile): ProxyConnectResult = withContext(Dispatchers.IO) {
        if (profile.vpsIp.isBlank()) {
            return@withContext ProxyConnectResult(false, "Alamat Server (IP VPS) wajib diisi.")
        }

        disconnect()

        if (profile.connectionMode == "socks5udp") {
            return@withContext connectSocks5Udp(profile)
        }

        if (profile.sshPassword.isBlank()) {
            return@withContext ProxyConnectResult(false, "Password SSH wajib diisi.")
        }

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
            activeMode = "ssh"
            activeProfile = profile
            running.set(true)

            executor.submit { acceptLoop(ss) }
            applyWebViewProxy(bindPort)

            ProxyConnectResult(true, "Terhubung ke VPS ${profile.vpsIp} (SSH TCP :$bindPort).")
        } catch (e: Exception) {
            disconnect()
            val msg = e.message?.take(140) ?: "Gagal terhubung ke server SSH."
            ProxyConnectResult(false, "Koneksi gagal: $msg")
        }
    }

    private fun connectSocks5Udp(profile: VpsProfile): ProxyConnectResult {
        try {
            // Uji autentikasi SOCKS5 ke VPS Relay TCP+UDP
            val testSock = openUpstreamSocks5(profile, 0x01, "api.ipify.org", 80).first
            runCatching { testSock.close() }

            val bindPort = profile.localPort.coerceIn(1024, 65535)
            val ss = ServerSocket(bindPort, 64, InetAddress.getByName("127.0.0.1"))

            serverSocket = ss
            activePort = bindPort
            activeVpsIp = profile.vpsIp.trim()
            activeMode = "socks5udp"
            activeProfile = profile
            running.set(true)

            executor.submit { acceptLoop(ss) }
            applyWebViewProxy(bindPort)

            return ProxyConnectResult(true, "Terhubung (TCP+UDP Suara 2-Arah) ke VPS ${profile.vpsIp}:${profile.udpPort}.")
        } catch (e: Exception) {
            disconnect()
            val msg = e.message?.take(140) ?: "Gagal terhubung ke Relay UDP VPS."
            return ProxyConnectResult(false, "Koneksi Relay UDP gagal: $msg")
        }
    }

    private fun openUpstreamSocks5(
        profile: VpsProfile,
        cmd: Int,
        destHost: String,
        destPort: Int
    ): Pair<Socket, Pair<String, Int>> {
        val sock = Socket()
        sock.connect(InetSocketAddress(profile.vpsIp.trim(), profile.udpPort), 12000)
        sock.soTimeout = 15000
        sock.tcpNoDelay = true
        val inp = DataInputStream(sock.getInputStream())
        val out = sock.getOutputStream()

        val hasAuth = profile.udpUser.isNotBlank() || profile.udpPassword.isNotBlank()
        if (hasAuth) {
            out.write(byteArrayOf(0x05, 0x02, 0x00, 0x02))
        } else {
            out.write(byteArrayOf(0x05, 0x01, 0x00))
        }
        out.flush()

        val ver = inp.readUnsignedByte()
        val method = inp.readUnsignedByte()
        if (ver != 0x05 || method == 0xFF) {
            sock.close()
            throw IllegalStateException("Metode autentikasi SOCKS5 ditolak server.")
        }
        if (method == 0x02) {
            val uBytes = profile.udpUser.toByteArray(Charsets.UTF_8)
            val pBytes = profile.udpPassword.toByteArray(Charsets.UTF_8)
            val authBuf = ByteArray(3 + uBytes.size + pBytes.size)
            authBuf[0] = 0x01
            authBuf[1] = uBytes.size.toByte()
            System.arraycopy(uBytes, 0, authBuf, 2, uBytes.size)
            authBuf[2 + uBytes.size] = pBytes.size.toByte()
            System.arraycopy(pBytes, 0, authBuf, 3 + uBytes.size, pBytes.size)
            out.write(authBuf)
            out.flush()
            inp.readUnsignedByte() // auth ver
            val status = inp.readUnsignedByte()
            if (status != 0x00) {
                sock.close()
                throw IllegalStateException("Username atau Password Relay VPS salah.")
            }
        }

        val hostBytes = destHost.toByteArray(Charsets.UTF_8)
        val req = if (cmd == 0x03) {
            byteArrayOf(0x05, 0x03, 0x00, 0x01, 0, 0, 0, 0, 0, 0)
        } else {
            ByteArray(7 + hostBytes.size).apply {
                this[0] = 0x05
                this[1] = 0x01
                this[2] = 0x00
                this[3] = 0x03
                this[4] = hostBytes.size.toByte()
                System.arraycopy(hostBytes, 0, this, 5, hostBytes.size)
                this[5 + hostBytes.size] = ((destPort shr 8) and 0xFF).toByte()
                this[6 + hostBytes.size] = (destPort and 0xFF).toByte()
            }
        }
        out.write(req)
        out.flush()

        inp.readUnsignedByte() // ver
        val rep = inp.readUnsignedByte()
        inp.readUnsignedByte() // rsv
        val atyp = inp.readUnsignedByte()
        if (rep != 0x00) {
            sock.close()
            throw IllegalStateException("Relay VPS menolak permintaan (kode $rep).")
        }
        val bndHost = when (atyp) {
            0x01 -> {
                val b = ByteArray(4); inp.readFully(b)
                InetAddress.getByAddress(b).hostAddress ?: profile.vpsIp.trim()
            }
            0x03 -> {
                val l = inp.readUnsignedByte(); val b = ByteArray(l); inp.readFully(b)
                String(b, Charsets.UTF_8)
            }
            0x04 -> {
                val b = ByteArray(16); inp.readFully(b)
                profile.vpsIp.trim()
            }
            else -> profile.vpsIp.trim()
        }
        val bndPort = inp.readUnsignedShort()
        sock.soTimeout = 0
        val resolvedHost = if (bndHost == "0.0.0.0" || bndHost == "::") profile.vpsIp.trim() else bndHost
        return sock to (resolvedHost to bndPort)
    }

    fun disconnect() {
        running.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
        runCatching { sshSession?.disconnect() }
        sshSession = null
        activeVpsIp = ""
        activeProfile = null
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

    private fun acceptLoop(ss: ServerSocket) {
        while (running.get() && !ss.isClosed) {
            try {
                val client = ss.accept()
                executor.submit { handleSocks5Client(client) }
            } catch (_: Exception) {
                if (!running.get()) break
            }
        }
    }

    private fun handleSocks5Client(client: Socket) {
        var channel: ChannelDirectTCPIP? = null
        var upstreamTcp: Socket? = null
        var localUdp: DatagramSocket? = null
        var upstreamUdp: DatagramSocket? = null
        try {
            client.soTimeout = 20000
            client.tcpNoDelay = true
            val input = DataInputStream(client.getInputStream())
            val output = client.getOutputStream()

            // 1. Greeting
            val ver = input.readUnsignedByte()
            if (ver != 0x05) return
            val nMethods = input.readUnsignedByte()
            val methods = ByteArray(nMethods)
            input.readFully(methods)
            output.write(byteArrayOf(0x05, 0x00))
            output.flush()

            // 2. Request
            val rVer = input.readUnsignedByte()
            val cmd = input.readUnsignedByte()
            input.readUnsignedByte() // rsv
            val atyp = input.readUnsignedByte()
            if (rVer != 0x05 || (cmd != 0x01 && cmd != 0x03)) {
                output.write(byteArrayOf(0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                output.flush()
                return
            }

            val destHost = when (atyp) {
                0x01 -> {
                    val b = ByteArray(4); input.readFully(b)
                    InetAddress.getByAddress(b).hostAddress ?: return
                }
                0x03 -> {
                    val len = input.readUnsignedByte(); val b = ByteArray(len); input.readFully(b)
                    String(b, Charsets.UTF_8)
                }
                0x04 -> {
                    val b = ByteArray(16); input.readFully(b)
                    "::"
                }
                else -> {
                    output.write(byteArrayOf(0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                    output.flush()
                    return
                }
            }
            val destPort = input.readUnsignedShort()

            // CMD 0x03: UDP ASSOCIATE (only in socks5udp mode)
            if (cmd == 0x03) {
                val prof = activeProfile
                if (activeMode != "socks5udp" || prof == null) {
                    output.write(byteArrayOf(0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                    output.flush()
                    return
                }
                val (ctrlSock, relayAddr) = openUpstreamSocks5(prof, 0x03, "0.0.0.0", 0)
                upstreamTcp = ctrlSock
                val lUdp = DatagramSocket(0, InetAddress.getByName("127.0.0.1"))
                val uUdp = DatagramSocket(0)
                localUdp = lUdp
                upstreamUdp = uUdp

                val lPort = lUdp.localPort
                output.write(
                    byteArrayOf(
                        0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1,
                        ((lPort shr 8) and 0xFF).toByte(), (lPort and 0xFF).toByte()
                    )
                )
                output.flush()
                client.soTimeout = 0

                val relayInet = InetAddress.getByName(relayAddr.first)
                val relayPort = relayAddr.second
                val clientUdpAddr = AtomicReference<InetAddress?>(null)
                val clientUdpPort = AtomicInteger(0)

                executor.submit {
                    val buf = ByteArray(65535)
                    while (!lUdp.isClosed && running.get()) {
                        try {
                            val pkt = DatagramPacket(buf, buf.size)
                            lUdp.receive(pkt)
                            clientUdpAddr.set(pkt.address)
                            clientUdpPort.set(pkt.port)
                            uUdp.send(DatagramPacket(pkt.data, pkt.offset, pkt.length, relayInet, relayPort))
                        } catch (_: Exception) {
                            break
                        }
                    }
                }
                executor.submit {
                    val buf = ByteArray(65535)
                    while (!uUdp.isClosed && running.get()) {
                        try {
                            val pkt = DatagramPacket(buf, buf.size)
                            uUdp.receive(pkt)
                            val cAddr = clientUdpAddr.get()
                            val cPort = clientUdpPort.get()
                            if (cAddr != null && cPort > 0) {
                                lUdp.send(DatagramPacket(pkt.data, pkt.offset, pkt.length, cAddr, cPort))
                            }
                        } catch (_: Exception) {
                            break
                        }
                    }
                }

                // Keep control TCP socket open until client disconnects
                while (input.read() != -1 && running.get()) { /* wait */ }
                return
            }

            // CMD 0x01: TCP CONNECT
            val chIn: InputStream
            val chOut: OutputStream
            if (activeMode == "socks5udp") {
                val prof = activeProfile ?: return
                val (uSock, _) = openUpstreamSocks5(prof, 0x01, destHost, destPort)
                upstreamTcp = uSock
                chIn = uSock.getInputStream()
                chOut = uSock.getOutputStream()
            } else {
                val session = sshSession ?: return
                channel = (session.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                    setHost(destHost)
                    setPort(destPort)
                    setOrgIPAddress("127.0.0.1")
                    setOrgPort(0)
                }
                chIn = channel.inputStream
                chOut = channel.outputStream
                channel.connect(15000)
            }

            output.write(byteArrayOf(0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            output.flush()
            client.soTimeout = 0

            val t = executor.submit { pipe(chIn, output) }
            pipe(input, chOut)
            runCatching { t.get() }
        } catch (_: Exception) {
            /* connection closed */
        } finally {
            runCatching { localUdp?.close() }
            runCatching { upstreamUdp?.close() }
            runCatching { upstreamTcp?.close() }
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
