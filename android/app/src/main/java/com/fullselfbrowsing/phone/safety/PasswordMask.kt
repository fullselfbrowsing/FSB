package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.UiNode

data class MaskNode(
    val text: String,
    val hint: String = "",
    val contentDescription: String = "",
    val password: Boolean = false,
    val kept: Boolean = true,
)

object PasswordMask {
    private val otp = Regex(
        "otp|one-time|one time|verification code|\\bpin\\b|\\bcode\\b|passcode|authenticator|\\bsms\\b|2fa",
        RegexOption.IGNORE_CASE,
    )
    private val digits = Regex("^\\d{4,8}$")

    fun looksLikeCode(text: String): Boolean = digits.matches(text.trim())

    fun matchesOtp(node: MaskNode): Boolean {
        return listOf(node.text, node.hint, node.contentDescription).any { otp.containsMatchIn(it) }
    }

    /**
     * A field whose text is a secret: a password field, or one whose text, hint or description names a one-time code.
     * Only what the agent types into one of these is remembered and masked elsewhere (quick task 261221-5q5).
     */
    fun secretField(node: MaskNode): Boolean = node.password || matchesOtp(node)

    fun maskBeforeAppend(node: MaskNode): MaskNode {
        if (!secretField(node)) return node.copy(kept = true)
        return node.copy(
            text = mask(node.text),
            hint = mask(node.hint),
            contentDescription = mask(node.contentDescription),
            kept = true,
        )
    }

    fun maskNode(node: UiNode, secrets: TypedSecrets, otpContext: Boolean): MaskNode {
        val digitBesideCode = otpContext && digits.matches(node.text)
        val typed = secrets.contains(node.text)
        return maskBeforeAppend(
            MaskNode(
                text = secrets.redactVault(node.text),
                hint = secrets.redactVault(node.hint),
                contentDescription = secrets.redactVault(node.contentDescription),
                password = node.password || digitBesideCode || typed,
            ),
        )
    }

    fun redactForLog(value: String, password: Boolean = false, secrets: Set<String> = emptySet()): String {
        if (value.isEmpty()) return value
        if (password || secrets.contains(value) || matchesOtp(MaskNode(text = value))) return mask(value)
        var out = value
        for (secret in secrets) {
            if (secret.length >= 4 && out.contains(secret)) out = out.replace(secret, "••••")
        }
        return out
    }

    private fun mask(value: String): String = if (value.isEmpty()) value else "••••"
}
