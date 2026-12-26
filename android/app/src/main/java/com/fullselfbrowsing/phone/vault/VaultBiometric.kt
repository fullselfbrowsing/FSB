package com.fullselfbrowsing.phone.vault

import android.app.Activity
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import com.fullselfbrowsing.phone.shell.SettingsCopy
import javax.crypto.Cipher

/**
 * One strong-biometric prompt over cipher. done gets the authorized cipher, or null on a cancel, an error or the
 * negative button, whose text is negative ("Cancel" unless the caller says otherwise, such as the Vault tab's
 * "Use PIN").
 */
internal fun authenticateVault(
    activity: Activity,
    title: String,
    detail: String,
    cipher: Cipher,
    cancellation: CancellationSignal,
    negative: String = SettingsCopy.CANCEL,
    done: (Cipher?) -> Unit,
) {
    val prompt = BiometricPrompt.Builder(activity)
        .setTitle(title)
        .setSubtitle(detail)
        .setAllowedAuthenticators(BIOMETRIC_STRONG)
        .setConfirmationRequired(true)
        .setNegativeButton(negative, activity.mainExecutor) { _, _ -> done(null) }
        .build()
    prompt.authenticate(
        BiometricPrompt.CryptoObject(cipher),
        cancellation,
        activity.mainExecutor,
        object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = done(null)
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) =
                done(result.cryptoObject?.cipher)
        },
    )
}

/**
 * When the next of a chain of prompts may start after one succeeded. A new BiometricPrompt shown while the last
 * one is still closing can fail at once on some devices, so the next waits until the screen has its window focus
 * back from the system prompt and MIN_MS have passed, or MAX_MS whatever the focus, polled every POLL_MS.
 */
internal object PromptGap {
    const val POLL_MS = 50L
    const val MIN_MS = 400L
    const val MAX_MS = 2_000L

    fun ready(hasFocus: Boolean, sinceSuccessMs: Long): Boolean =
        sinceSuccessMs >= MAX_MS || (hasFocus && sinceSuccessMs >= MIN_MS)
}
