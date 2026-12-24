package tech.arvakreasidigital.nexmus

import android.util.Log
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.jcraft.jsch.Channel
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
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

enum class ConnectionStatus {
    UNCHECKED,
    CHECKING,
    CONNECTED,
    DISCONNECTED,
    FAILED
}

data class ProxyConnectResult(
    val ok: Boolean,
    val message: String
)

data class IpCheckResult(
    val localIp: String,
    val proxyIp: String,
    val country: String,
    val verifiedRouted: Boolean,
    val summary: String,
    val checkedAt: Long = System.currentTimeMillis()
)

object SshSocksProxy {

    // Jendela terima per kanal SSH. Bawaan JSch 128 KB, terlalu kecil untuk server jarak jauh.
    private const val SSH_WINDOW_BYTES = 1024 * 1024

    // Relay menolak sebagian koneksi jika banyak yang dibuka serentak.
    private const val RELAY_ATTEMPTS = 4
    private val relayHandshakes = Semaphore(16, true)

    private var sshSession: Session? = null
    private var serverSocket: ServerSocket? = null
    private var activePort: Int = 1080
    private var activeVpsIp: String = ""
    private var activeMode: String = "ssh"
    private var activeProfile: VpsProfile? = null
    private val running = AtomicBoolean(false)
    private val checking = AtomicBoolean(false)
    private val proxyOverrideActive = AtomicBoolean(false)
    private val executor = Executors.newCachedThreadPool()
    private val dropListeners = CopyOnWriteArraySet<(String) -> Unit>()
    private val liveClients = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<Socket, Boolean>())

    @Volatile
    private var status: ConnectionStatus = ConnectionStatus.UNCHECKED

    @Volatile
    private var lastError: String? = null

    @Volatile
    private var lastCheckResult: IpCheckResult? = null

    fun isConnected(): Boolean =
        running.get() && proxyOverrideActive.get() && (activeMode == "socks5udp" || sshSession?.isConnected == true)
    fun isProxyOverrideActive(): Boolean = proxyOverrideActive.get()
    fun isChecking(): Boolean = checking.get()
    fun getActivePort(): Int = activePort
    fun getActiveVpsIp(): String = activeVpsIp
    fun getActiveMode(): String = activeMode
    fun getActiveProfile(): VpsProfile? = activeProfile
    fun getLastError(): String? = lastError
    fun getLastCheckResult(): IpCheckResult? = lastCheckResult

    fun addDropListener(listener: (String) -> Unit) {
        dropListeners.add(listener)
    }

    fun removeDropListener(listener: (String) -> Unit) {
        dropListeners.remove(listener)
    }

    private fun notifyDrop(reason: String) {
        for (listener in dropListeners) {
            runCatching { listener(reason) }
        }
    }

    fun getStatus(): ConnectionStatus {
        if (checking.get()) return ConnectionStatus.CHECKING
        if (isConnected()) return ConnectionStatus.CONNECTED
        if (status == ConnectionStatus.CONNECTED) {
            status = ConnectionStatus.DISCONNECTED
        }
        return status
    }

    fun maskAddress(raw: String?): String {
        val value = raw?.trim().orEmpty()
        if (value.isEmpty() || value == "—") return "—"
        val parts = value.split(".")
        if (parts.size == 4 && parts.all { it.isNotEmpty() && it.length <= 3 }) {
            return "•••.•••.•••.${parts[3]}"
        }
        if (value.length <= 4) return "••••"
        return "••••${value.takeLast(4)}"
    }

    private fun sanitizeHost(raw: String): String {
        return raw
            .replace(Regex("[\\u200B-\\u200D\\uFEFF\\u00A0\\s]+"), "")
            .replace(Regex("^(?:https?|ssh|socks5?)://", RegexOption.IGNORE_CASE), "")
            .substringBefore("/")
            .trim()
    }

    private fun resolveDirectAddress(host: String): InetAddress {
        val parts = host.split(".")
        if (parts.size == 4) {
            val bytes = ByteArray(4)
            var validIpv4 = true
            for (i in 0..3) {
                val n = parts[i].toIntOrNull()
                if (n == null || n !in 0..255) {
                    validIpv4 = false
                    break
                }
                bytes[i] = n.toByte()
            }
            if (validIpv4) return InetAddress.getByAddress(host, bytes)
        }
        return InetAddress.getByName(host)
    }

    suspend fun connect(profile: VpsProfile): ProxyConnectResult = withContext(Dispatchers.IO) {
        val cleanHost = sanitizeHost(profile.vpsIp)
        if (cleanHost.isBlank()) {
            status = ConnectionStatus.FAILED
            lastError = "Alamat server wajib diisi."
            return@withContext ProxyConnectResult(false, lastError!!)
        }
        val cleanProfile = profile.copy(vpsIp = cleanHost)

        disconnectInternal(nextStatus = ConnectionStatus.CHECKING)
        checking.set(true)

        if (cleanProfile.connectionMode == "socks5udp") {
            val res = connectSocks5Udp(cleanProfile)
            checking.set(false)
            return@withContext res
        }

        if (cleanProfile.sshPassword.isBlank()) {
            checking.set(false)
            status = ConnectionStatus.FAILED
            lastError = "Password SSH wajib diisi."
            return@withContext ProxyConnectResult(false, lastError!!)
        }

        try {
            val jsch = JSch()
            val session = jsch.getSession(cleanProfile.sshUser.ifBlank { "root" }, cleanHost, cleanProfile.sshPort)
            session.setPassword(cleanProfile.sshPassword)
            val cfg = Properties().apply {
                put("StrictHostKeyChecking", "no")
                put("PreferredAuthentications", "password,keyboard-interactive")
            }
            session.setConfig(cfg)
            session.serverAliveInterval = 15000
            session.serverAliveCountMax = 4
            session.connect(15000)

            val bindPort = cleanProfile.localPort.coerceIn(1024, 65535)
            val ss = ServerSocket(bindPort, 64, InetAddress.getByName("127.0.0.1"))

            sshSession = session
            serverSocket = ss
            activePort = bindPort
            activeVpsIp = cleanHost
            activeMode = "ssh"
            activeProfile = cleanProfile
            running.set(true)
            status = ConnectionStatus.CONNECTED
            lastError = null
            lastCheckResult = null
            checking.set(false)

            executor.submit { acceptLoop(ss) }
            val proxyApplied = applyWebViewProxyBlocking(bindPort)
            if (!proxyApplied) {
                val msg = "Android System WebView belum mendukung Proxy Override. Perbarui Android System WebView di Play Store agar IP tidak bocor."
                disconnectInternal(nextStatus = ConnectionStatus.FAILED, dropReason = msg)
                lastError = msg
                return@withContext ProxyConnectResult(false, msg)
            }
            executor.submit { sshWatchdogLoop(session) }

            ProxyConnectResult(true, "Terhubung ke ${profile.displayProfileName()}.")
        } catch (e: Exception) {
            checking.set(false)
            val isDnsErr = e is java.net.UnknownHostException || e.cause is java.net.UnknownHostException
            val msg = if (isDnsErr) {
                "Server \"$cleanHost\" tidak dapat dijangkau. Cek koneksi internet HP/emulator atau format alamat IP."
            } else {
                e.message?.take(140) ?: "Tidak dapat terhubung ke server SSH."
            }
            disconnectInternal(nextStatus = ConnectionStatus.FAILED)
            lastError = msg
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
            status = ConnectionStatus.CONNECTED
            lastError = null
            lastCheckResult = null

            executor.submit { acceptLoop(ss) }
            val proxyApplied = applyWebViewProxyBlocking(bindPort)
            if (!proxyApplied) {
                val msg = "Android System WebView belum mendukung Proxy Override. Perbarui Android System WebView di Play Store agar IP tidak bocor."
                disconnectInternal(nextStatus = ConnectionStatus.FAILED, dropReason = msg)
                lastError = msg
                return ProxyConnectResult(false, msg)
            }

            return ProxyConnectResult(true, "Terhubung ke ${profile.displayProfileName()} (TCP+UDP).")
        } catch (e: Exception) {
            val msg = e.message?.take(140) ?: "Tidak dapat terhubung ke Relay UDP."
            disconnectInternal(nextStatus = ConnectionStatus.FAILED)
            lastError = msg
            return ProxyConnectResult(false, "Koneksi gagal: $msg")
        }
    }

    // Membatasi handshake serentak dan mencoba ulang jika relay menolak.
    private fun openUpstreamSocks5(
        profile: VpsProfile,
        cmd: Int,
        destHost: String,
        destPort: Int
    ): Pair<Socket, Pair<String, Int>> {
        var attempt = 1
        while (true) {
            relayHandshakes.acquire()
            val sock = Socket()
            try {
                return handshakeSocks5(sock, profile, cmd, destHost, destPort)
            } catch (e: Exception) {
                runCatching { sock.close() }
                // Tujuan sengaja tidak dicatat.
                Log.w("SshSocksProxy", "Relay percobaan $attempt/$RELAY_ATTEMPTS gagal: ${e.javaClass.simpleName}: ${e.message}")
                val authRejected = e.message?.contains("password relay") == true
                // Uji awal ke server yang mati tidak perlu diulang; ulangan hanya untuk jalur yang sudah aktif.
                val unreachable = !running.get() && e is java.io.IOException
                if (authRejected || unreachable || attempt >= RELAY_ATTEMPTS) throw e
            } finally {
                relayHandshakes.release()
            }
            Thread.sleep(300L * attempt)
            attempt++
        }
    }

    private fun handshakeSocks5(
        sock: Socket,
        profile: VpsProfile,
        cmd: Int,
        destHost: String,
        destPort: Int
    ): Pair<Socket, Pair<String, Int>> {
        val cleanHost = sanitizeHost(profile.vpsIp)
        sock.connect(InetSocketAddress(resolveDirectAddress(cleanHost), profile.udpPort), 12000)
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
            val statusByte = inp.readUnsignedByte()
            if (statusByte != 0x00) {
                sock.close()
                throw IllegalStateException("Username atau password relay tidak cocok.")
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
            throw IllegalStateException("Server menolak permintaan (kode $rep).")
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
        disconnectInternal(nextStatus = ConnectionStatus.DISCONNECTED, dropReason = "Koneksi VPS diputuskan.")
        lastError = null
        lastCheckResult = null
    }

    private fun disconnectInternal(nextStatus: ConnectionStatus, dropReason: String? = null) {
        val wasRunning = running.getAndSet(false)
        proxyOverrideActive.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
        // Terowongan lama tidak boleh dipakai ulang setelah pindah server.
        for (client in liveClients) runCatching { client.close() }
        liveClients.clear()
        runCatching { sshSession?.disconnect() }
        sshSession = null
        activeVpsIp = ""
        activeProfile = null
        lastCheckResult = null
        status = nextStatus
        clearWebViewProxy()
        if (wasRunning && !dropReason.isNullOrBlank()) {
            notifyDrop(dropReason)
        }
    }

    private fun sshWatchdogLoop(session: Session) {
        while (running.get() && sshSession === session) {
            try {
                Thread.sleep(3000)
            } catch (_: InterruptedException) {
                break
            }
            if (!running.get() || sshSession !== session) break
            if (!session.isConnected) {
                val msg = "Koneksi SSH VPS terputus mendadak."
                lastError = msg
                disconnectInternal(nextStatus = ConnectionStatus.DISCONNECTED, dropReason = msg)
                break
            }
        }
    }

    private fun applyWebViewProxyBlocking(port: Int): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            proxyOverrideActive.set(false)
            return false
        }
        val latch = CountDownLatch(1)
        val applied = AtomicBoolean(false)
        runCatching {
            val config = ProxyConfig.Builder()
                .addProxyRule("socks5://127.0.0.1:$port")
                .addBypassRule("<-loopback>")
                .build()
            ProxyController.getInstance().setProxyOverride(config, { it.run() }) {
                applied.set(true)
                latch.countDown()
            }
            latch.await(5, TimeUnit.SECONDS)
        }
        val ok = applied.get()
        proxyOverrideActive.set(ok)
        return ok
    }

    private fun clearWebViewProxy() {
        proxyOverrideActive.set(false)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        runCatching {
            ProxyController.getInstance().clearProxyOverride({ it.run() }) {}
        }
    }

    suspend fun ensureStrictReadyForBrowser(): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        if (!isConnected()) {
            return@withContext false to "Koneksi VPS belum aktif. Hubungkan VPS terlebih dahulu agar IP asli HP tidak bocor."
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            return@withContext false to "Perangkat belum mendukung WebView Proxy Override. Perbarui Android System WebView terlebih dahulu."
        }
        val cached = lastCheckResult
        val now = System.currentTimeMillis()
        if (cached != null && cached.verifiedRouted && (now - cached.checkedAt) < 90_000L) {
            return@withContext true to cached.summary
        }
        val res = checkIps()
        if (!res.verifiedRouted) {
            return@withContext false to "Verifikasi anti-bocor gagal: ${res.summary} Putuskan lalu hubungkan ulang VPS."
        }
        true to res.summary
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
        var awaitingReply = false
        liveClients.add(client)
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
                    InetAddress.getByAddress(b).hostAddress ?: return
                }
                else -> {
                    output.write(byteArrayOf(0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                    output.flush()
                    return
                }
            }
            val destPort = input.readUnsignedShort()
            awaitingReply = true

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
                awaitingReply = false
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
                enlargeWindow(channel)
                chIn = channel.inputStream
                chOut = channel.outputStream
                channel.connect(15000)
            }

            output.write(byteArrayOf(0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            output.flush()
            awaitingReply = false
            client.soTimeout = 0

            val t = executor.submit { pipe(chIn, output) }
            pipe(input, chOut)
            runCatching { t.get() }
        } catch (_: Exception) {
            // Balas "general failure" agar WebView tidak menunggu koneksi yang batal.
            if (awaitingReply) runCatching {
                client.getOutputStream().write(byteArrayOf(0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            }
        } finally {
            liveClients.remove(client)
            runCatching { localUdp?.close() }
            runCatching { upstreamUdp?.close() }
            runCatching { upstreamTcp?.close() }
            runCatching { channel?.disconnect() }
            runCatching { client.close() }
        }
    }

    // Setter-nya package-private di JSch (kelasnya di-keep di proguard-rules.pro).
    // Jika gagal, koneksi tetap jalan dengan jendela bawaan.
    private fun enlargeWindow(channel: Channel) {
        runCatching {
            for (name in arrayOf("setLocalWindowSizeMax", "setLocalWindowSize")) {
                Channel::class.java.getDeclaredMethod(name, Int::class.javaPrimitiveType!!)
                    .apply { isAccessible = true }
                    .invoke(channel, SSH_WINDOW_BYTES)
            }
        }.onFailure { Log.w("SshSocksProxy", "Gagal memperbesar jendela SSH", it) }
    }

    private fun pipe(src: InputStream, dst: OutputStream) {
        val buf = ByteArray(65536)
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
        checking.set(true)
        try {
            val localIp = fetchText("https://api.ipify.org?format=text", null) ?: "—"
            if (!isConnected()) {
                val res = IpCheckResult(
                    localIp = localIp,
                    proxyIp = "—",
                    country = "—",
                    verifiedRouted = false,
                    summary = "Koneksi server belum aktif. Hubungkan terlebih dahulu untuk memeriksa rute."
                )
                status = if (status == ConnectionStatus.FAILED) ConnectionStatus.FAILED else ConnectionStatus.DISCONNECTED
                lastCheckResult = res
                return@withContext res
            }
            val socks = Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", activePort))
            val proxyIp = fetchText("https://api.ipify.org?format=text", socks) ?: "—"
            val country = fetchCountry(socks) ?: "—"
            val routed = proxyIp != "—" && (localIp == "—" || localIp != proxyIp)
            val summary = when {
                proxyIp == "—" -> "Pemeriksaan gagal menjangkau rute melalui server."
                !routed -> "Peringatan: alamat keluar sama dengan jaringan lokal."
                country != "—" -> "Terverifikasi keluar melalui server ($country)."
                else -> "Terverifikasi keluar melalui server."
            }
            val res = IpCheckResult(localIp, proxyIp, country, routed, summary)
            lastCheckResult = res
            res
        } finally {
            checking.set(false)
        }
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
                if (code.isNotEmpty() && name.isNotEmpty()) "$code ($name)" else name.ifEmpty { null }
            } finally {
                conn.disconnect()
            }
        }.getOrNull()
    }
}
