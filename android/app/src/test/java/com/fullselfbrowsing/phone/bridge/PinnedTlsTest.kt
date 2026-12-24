package com.fullselfbrowsing.phone.bridge

import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.nio.file.Files
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.Base64
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import kotlin.concurrent.thread

class PinnedTlsTest {
    /** base64url SHA-256 of lan-cert-fixture.pem, as the server's fingerprintOf reports it. */
    private val fixtureFingerprint = "1Kqe5617l0ljYXB-OwZOekSMdBQQA1-JIRt16y6AAjA"

    /** Made by vendor/fsb/mcp/src/phone/self-signed.ts. The certificate only; its key was discarded. */
    private fun fixture(): X509Certificate {
        val stream = checkNotNull(javaClass.getResourceAsStream("/lan-cert-fixture.pem"))
        return stream.use { CertificateFactory.getInstance("X.509").generateCertificate(it) as X509Certificate }
    }

    private fun changed(pin: String): String = (if (pin[0] == 'A') 'B' else 'A') + pin.substring(1)

    @Test
    fun javaReadsTheServerEncodersCertificate() {
        val certificate = fixture()
        assertEquals("CN=fsb-lan", certificate.subjectX500Principal.name)
        assertEquals("CN=fsb-lan", certificate.issuerX500Principal.name)
        assertEquals("EC", certificate.publicKey.algorithm)
        assertEquals("SHA256withECDSA", certificate.sigAlgName)
        // Self-signed: its own key verifies it.
        certificate.verify(certificate.publicKey)
        val computed = Base64.getUrlEncoder().withoutPadding()
            .encodeToString(MessageDigest.getInstance("SHA-256").digest(certificate.encoded))
        assertEquals(fixtureFingerprint, computed)
    }

    @Test
    fun onlyTheExactFingerprintMatches() {
        val der = fixture().encoded
        assertTrue(PinnedTls.matches(der, fixtureFingerprint))
        assertFalse(PinnedTls.matches(der, changed(fixtureFingerprint)))
        assertFalse(PinnedTls.matches(der, ""))
        assertFalse(PinnedTls.matches(der, "1Kqe5617l0"))
        assertFalse(PinnedTls.matches(der, fixtureFingerprint + "A"))
        assertFalse(PinnedTls.matches(der, fixtureFingerprint.dropLast(1)))
        assertFalse(PinnedTls.matches(der, fixtureFingerprint.dropLast(1) + "="))
        assertFalse(PinnedTls.matches(der, fixtureFingerprint.replace('-', '+')))
        assertFalse(PinnedTls.matches(der.copyOf(der.size - 1), fixtureFingerprint))
        assertFalse(PinnedTls.matches(ByteArray(0), fixtureFingerprint))
    }

    @Test
    fun theTrustManagerAcceptsOnlyThePinnedServerCertificate() {
        val chain = arrayOf(fixture())
        PinnedTrustManager(fixtureFingerprint).checkServerTrusted(chain, "ECDHE_ECDSA")
        assertThrows(CertificateException::class.java) {
            PinnedTrustManager(changed(fixtureFingerprint)).checkServerTrusted(chain, "ECDHE_ECDSA")
        }
        assertThrows(CertificateException::class.java) {
            PinnedTrustManager("").checkServerTrusted(chain, "ECDHE_ECDSA")
        }
        assertThrows(CertificateException::class.java) {
            PinnedTrustManager(fixtureFingerprint).checkServerTrusted(emptyArray(), "ECDHE_ECDSA")
        }
        assertThrows(CertificateException::class.java) {
            PinnedTrustManager(fixtureFingerprint).checkServerTrusted(null, "ECDHE_ECDSA")
        }
        assertThrows(CertificateException::class.java) {
            PinnedTrustManager(fixtureFingerprint).checkClientTrusted(chain, "EC")
        }
        assertEquals(0, PinnedTrustManager(fixtureFingerprint).acceptedIssuers.size)
    }

    /**
     * A TLS handshake through OkHttp against a server whose certificate no
     * authority signed. The server's key is made here with the JDK's keytool
     * and never leaves the temporary directory.
     */
    @Test
    fun aRealHandshakeCompletesOnlyWithTheRightPin() {
        val keytool = File(System.getProperty("java.home"), "bin/keytool")
        assumeTrue("keytool is not available", keytool.canExecute())
        val dir = Files.createTempDirectory("fsb-pinned-tls").toFile()
        val password = "fsb-test-only"
        val storeFile = File(dir, "server.p12")
        val made = ProcessBuilder(
            keytool.path, "-genkeypair", "-alias", "lan", "-keyalg", "EC", "-keysize", "256",
            "-sigalg", "SHA256withECDSA", "-dname", "CN=fsb-lan", "-validity", "30",
            "-storetype", "PKCS12", "-keystore", storeFile.path, "-storepass", password, "-keypass", password,
        ).redirectErrorStream(true).start()
        made.inputStream.readBytes()
        assertEquals(0, made.waitFor())

        val keys = KeyStore.getInstance("PKCS12")
        storeFile.inputStream().use { keys.load(it, password.toCharArray()) }
        val pin = Base64.getUrlEncoder().withoutPadding()
            .encodeToString(MessageDigest.getInstance("SHA-256").digest(keys.getCertificate("lan").encoded))
        val keyManagers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        keyManagers.init(keys, password.toCharArray())
        val context = SSLContext.getInstance("TLS")
        context.init(keyManagers.keyManagers, null, null)
        val server = context.serverSocketFactory
            .createServerSocket(0, 8, InetAddress.getByName("127.0.0.1")) as SSLServerSocket
        thread(isDaemon = true) {
            while (!server.isClosed) {
                try {
                    server.accept().use { socket ->
                        val reader = socket.getInputStream().bufferedReader()
                        while (true) {
                            val line = reader.readLine() ?: break
                            if (line.isEmpty()) break
                        }
                        socket.getOutputStream().apply {
                            write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".toByteArray())
                            flush()
                        }
                    }
                } catch (_: Exception) {
                    // A refused handshake ends here. The next connection is served.
                }
            }
        }
        try {
            val base = OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).retryOnConnectionFailure(false).build()
            val request = Request.Builder().url("https://127.0.0.1:${server.localPort}/").build()

            PinnedTls.client(base, pin).newCall(request).execute().use { response ->
                assertEquals(200, response.code)
                assertEquals("ok", response.body.string())
            }
            // Another computer's certificate, as an attacker on the same Wi-Fi would present.
            assertThrows(IOException::class.java) { PinnedTls.client(base, changed(pin)).newCall(request).execute() }
            assertThrows(IOException::class.java) { PinnedTls.client(base, fixtureFingerprint).newCall(request).execute() }
            // Without a pin the system trust store decides, and it does not know this certificate.
            assertThrows(IOException::class.java) { base.newCall(request).execute() }
            // The pinned client still works after the refusals.
            PinnedTls.client(base, pin).newCall(request).execute().use { assertEquals(200, it.code) }
        } finally {
            server.close()
            dir.deleteRecursively()
        }
    }
}
