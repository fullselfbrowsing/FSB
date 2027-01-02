package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.ControlText
import com.fullselfbrowsing.phone.project.UiNode

data class MaskNode(
    val text: String,
    val hint: String = "",
    val contentDescription: String = "",
    val password: Boolean = false,
    val kept: Boolean = true,
    /** The words on the control a press of this node reaches, for [EffectClassifier.of]. Null when there is none. */
    val control: ControlText? = null,
    /** Whether the node takes a click and a long press itself. One it does not take lands on what stands at its middle. */
    val takesClick: Boolean = false,
    val takesHold: Boolean = false,
)

object PasswordMask {
    private val otp = Regex(
        "otp|one-time|one time|verification code|\\bpin\\b|\\bcode\\b|passcode|authenticator|\\bsms\\b|2fa",
        RegexOption.IGNORE_CASE,
    )
    private val digits = Regex("^\\d{4,8}$")

    /** Four digits or more, spaced or dashed as codes often are. */
    private val number = Regex("\\d(?:[\\s-]?\\d){3,}")

    /**
     * Text in quote marks, English or not. One left open, as in a line cut at its length limit, runs to the end. An
     * apostrophe is not a quote mark: in or after a word ("Rory's", "the Browns'") it opens nothing, and before a
     * letter it closes nothing.
     */
    private val quoted = Regex(
        "\"[^\"]*(?:\"|$)|[“”„][^“”]*(?:[“”]|$)|[«»][^«»]*(?:[«»]|$)|[‘‚](?:.+[’‘](?![\\p{L}\\p{N}])|.*$)|" +
            "(?<![\\p{L}\\p{N}\"“”’])'(?:.+'(?![\\p{L}\\p{N}])|\\S.*$)",
    )

    /** A number as long as a code, in one piece or in two groups, with no letter or digit after it. A longer one is an id. */
    private const val CODE_NUMBER = "(?:\\d{4,8}|\\d{3} \\d{3}|\\d{4} \\d{4})(?![\\p{L}\\p{N}])"

    /**
     * In an address taken apart into words: a name of a one-time code and, at once or after one word, a number that
     * could be one, as in "code 739201", "otp token 482913" and "OTPCode 739 201". The name may be glued to "code"
     * or to the number, and to no other letter: "footprint" holds "otp". A number before the name is a date or an id.
     */
    private val namedCode = Regex(
        "(?<!\\p{L})(?:t?otp|one ?time|verification ?code|pin|code|passcode|authenticator|sms|2fa)(?:code)?(?!\\p{L})" +
            "(?:(?: [\\p{L}\\p{N}]+)? )?" + CODE_NUMBER,
        RegexOption.IGNORE_CASE,
    )

    /** A number that could be a one-time code, standing by itself. */
    private val loneCode = Regex("(?<![\\p{L}\\p{N}])" + CODE_NUMBER)

    /** The address that sets up an authenticator app. It holds the key to every code that follows. */
    private val authenticatorKey = Regex("(?<!\\p{L})otpauth", RegexOption.IGNORE_CASE)

    fun looksLikeCode(text: String): Boolean = digits.matches(text.trim())

    /**
     * Whether an address holds what could be a one-time code: a number its own words name as one, as in
     * `/verify?code=739201`, or, where the text [around] the element names a code, any number shaped like one.
     * [words] is the address as WebAddress reads it. A postal code after "code" counts too: the phone cannot tell.
     */
    internal fun codeInAddress(words: String, around: Boolean): Boolean =
        authenticatorKey.containsMatchIn(words) || namedCode.containsMatchIn(words) || around && loneCode.containsMatchIn(words)

    fun matchesOtp(node: MaskNode): Boolean {
        return listOf(node.text, node.hint, node.contentDescription).any { otp.containsMatchIn(it) }
    }

    /**
     * A field whose text is a secret: a password field, or one whose text, hint or description names a one-time code.
     * Only what the agent types into one of these is remembered and masked elsewhere (quick task 261221-5q5).
     */
    fun secretField(node: MaskNode): Boolean = node.password || matchesOtp(node)

    /**
     * Whether a picture of [nodes] would show a secret: a password field or a line that names a one-time code, or a
     * number the snapshot masks because what is around or beside it names one. A picture shows nothing that is off
     * screen, so a word down a long page does not count (quick task 261224-2y0).
     */
    fun shows(nodes: List<UiNode>): Boolean = nodes.any { shows(it, false) }

    private fun shows(node: UiNode, around: Boolean): Boolean {
        val own = namesCode(node)
        val context = around || own || node.children.any(::namesCode)
        return node.visible && (node.password || own || context && looksLikeCode(node.text)) ||
            node.children.any { shows(it, context) }
    }

    /** Whether [node] itself names a one-time code, so that a number under or beside it is masked. */
    internal fun namesCode(node: UiNode): Boolean = matchesOtp(MaskNode(node.text, node.hint, node.contentDescription))

    /**
     * Whether what is around [target] names a one-time code, as a snapshot decides it for the masks of that element
     * (Projector.collect): the element, one above it, or a direct child of either. A read of one element asks here, so
     * that it holds back what the snapshot holds back. A [target] that is not under [roots] counts as named.
     */
    fun codeAround(roots: List<UiNode>, target: UiNode): Boolean {
        fun walk(node: UiNode, around: Boolean): Boolean? {
            val context = around || namesCode(node) || node.children.any(::namesCode)
            if (node === target) return context
            for (child in node.children) walk(child, context)?.let { return it }
            return null
        }
        for (root in roots) walk(root, false)?.let { return it }
        return true
    }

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

    /**
     * The agent's own status line as a recording keeps it. Secrets the phone knows are masked, quoted text is blanked as
     * the extension's recorder blanks it (`blankQuoted` in `page-recorder.js`) since it may be what was typed, and a line
     * that names a code loses its longer numbers. The words stay, where [redactForLog] would turn all of
     * "Opening Authenticator" into dots.
     */
    fun redactStatus(line: String, secrets: TypedSecrets): String {
        var out = secrets.redactVault(line)
        // The longest first, so a secret that holds another one leaves nothing of itself behind.
        for (secret in secrets.snapshot().sortedByDescending { it.length }) out = out.replace(secret, "••••")
        out = quoted.replace(out, "“…”")
        return if (matchesOtp(MaskNode(text = line))) number.replace(out, "••••") else out
    }

    private fun mask(value: String): String = if (value.isEmpty()) value else "••••"
}
