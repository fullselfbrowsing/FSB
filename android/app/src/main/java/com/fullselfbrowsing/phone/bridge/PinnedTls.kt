package com.fullselfbrowsing.phone.bridge

import android.annotation.SuppressLint
import okhttp3.OkHttpClient
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

/**
 * TLS for the Wi-Fi path. The computer's certificate is self-signed, so no
 * authority vouches for it. The pairing QR carries the SHA-256 of that
 * certificate, and a connection is accepted only when the server presents
 * exactly that certificate.
 */
object PinnedTls {
    /** True when the SHA-256 of [certificateDer] equals the base64url [pin]. */
    fun matches(certificateDer: ByteArray, pin: String): Boolean {
        if (!PairingPayload.fingerprintAllowed(pin)) return false
        val expected = try {
            Base64.getUrlDecoder().decode(pin)
        } catch (_: IllegalArgumentException) {
            return false
        }
        if (expected.size != 32) return false
        val actual = MessageDigest.getInstance("SHA-256").digest(certificateDer)
        return MessageDigest.isEqual(actual, expected)
    }

    /** A client that shares [base]'s pool and timeouts and trusts only the pinned certificate. */
    fun client(base: OkHttpClient, pin: String): OkHttpClient {
        val trust = PinnedTrustManager(pin)
        val context = SSLContext.getInstance("TLS")
        context.init(null, arrayOf(trust), null)
        return base.newBuilder()
            .sslSocketFactory(context.socketFactory, trust)
            // The certificate names no host. The pin identifies the computer, whatever its address.
            .hostnameVerifier { _, session ->
                try {
                    matches(session.peerCertificates[0].encoded, pin)
                } catch (_: Exception) {
                    false
                }
            }
            .build()
    }
}

// The QR fingerprint is the trust anchor: every certificate but the pinned one is refused.
@SuppressLint("CustomX509TrustManager")
class PinnedTrustManager(private val pin: String) : X509TrustManager {
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        val leaf = chain?.firstOrNull() ?: throw CertificateException("No server certificate")
        if (!PinnedTls.matches(leaf.encoded, pin)) {
            throw CertificateException("Server certificate does not match the pairing code")
        }
    }

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
        throw CertificateException("Client certificates are not accepted")
    }

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}
