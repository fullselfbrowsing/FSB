package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.WindowFilter
import java.io.ByteArrayOutputStream
import java.util.Locale

/**
 * The web addresses of a node as an agent may be given them: `href` for a link, `src` for an image or a video, the
 * names the browser's tools use.
 *
 * Chrome puts the address on the node (WindowMapper.targetUrl). The page chose that text, and it can hold what the
 * phone hides everywhere else, so it passes the guards the text beside it passes. An address that fails one is held
 * back whole, never cut or dotted: part of an address is another address.
 */
internal class WebAddress private constructor(val href: String, val src: String) {
    companion object {
        val NONE = WebAddress("", "")

        /** The longest address the phone keeps from a node (WindowMapper) and gives to an agent. */
        const val MAX_CHARS = 2_048

        /**
         * How often an address is percent-decoded at the most: a value is encoded twice in a `next=`, and three times
         * when that is passed on. One that is still encoded after that is held back.
         */
        private const val DECODE_ROUNDS = 4

        /** As much of an element's own text as is read together with its address (InjectionHook.classifyScreen). */
        private const val LABEL_CHARS = 240

        /**
         * A web, mail or phone address. A `data:` address is the picture itself, and `javascript:` is code the page wrote.
         */
        private val schemes = listOf("https://", "http://", "mailto:", "tel:")

        /** What an address that Chrome has resolved never holds as it is, and what would end a quoted value early. */
        private const val UNSAFE = "\"\\`<>"

        /** Chrome's names for a link. Whatever else it gives an address is a picture or a video. */
        private val linkRoles = setOf("link", "docbacklink", "docbiblioref", "docglossref", "docnoteref")

        private val camel = Regex("(\\p{Ll})(\\p{Lu})")
        private val capitals = Regex("(\\p{Lu})(\\p{Lu}\\p{Ll})")
        private val notWord = Regex("[^\\p{L}\\p{N}]+")
        private val format = Regex("\\p{Cf}")
        private val escape = Regex("%[0-9A-Fa-f]{2}")

        /**
         * [otp] is whether what is around [node] names a one-time code, as for the node's own text in a snapshot
         * (Projector.collect, PasswordMask.codeAround).
         */
        fun of(node: UiNode, secrets: TypedSecrets, otp: Boolean): WebAddress {
            val link = node.webRole.lowercase(Locale.ROOT) in linkRoles
            // A link speaks for the one picture inside it, as a row speaks for its text: the picture has no line of its own.
            val picture = if (link) pictures(node).singleOrNull() else null
            if (node.targetUrl.isEmpty() && picture == null) return NONE
            if (hidden(node, secrets, otp)) return NONE
            val own = given(node, secrets, otp)
            return if (link) WebAddress(own, picture?.let { given(it, secrets, otp) }.orEmpty()) else WebAddress("", own)
        }

        /** The address of [node] if it passes every guard that reads the address itself, or "". */
        private fun given(node: UiNode, secrets: TypedSecrets, otp: Boolean): String {
            val address = node.targetUrl
            if (address.isEmpty() || address.length > MAX_CHARS) return ""
            if (schemes.none { address.startsWith(it, ignoreCase = true) }) return ""
            val spaced = phoneNumber(address)
            if (address.any { it !in '!'..'~' && !(spaced && it == ' ') || it in UNSAFE }) return ""
            val forms = forms(address) ?: return ""
            if (secrets.inAddress(forms)) return ""
            val label = listOf(node.text, node.contentDescription, node.hint).filter { it.isNotBlank() }.joinToString(" ").takeLast(LABEL_CHARS)
            for (form in forms) {
                // What is still encoded in this form is read as a break. The next form reads it as its character.
                for (words in readings(plain(escape.replace(form, " ")))) {
                    if (PasswordMask.codeInAddress(words, around = otp)) return ""
                    // Only this address is left out. On the screen's own text the same words stop the agent (InjectionHook).
                    if (InjectionHook.classify(words) != HookResult.Clear) return ""
                    // A sentence can begin in the link's text and end in its address.
                    if (label.isNotEmpty() && InjectionHook.classify("$label $words") == HookResult.Flag) return ""
                }
            }
            return address
        }

        /** A phone address that is nothing but a number, written as on paper: "tel:+44 20 7946 0958". */
        private fun phoneNumber(address: String): Boolean =
            address.startsWith("tel:", ignoreCase = true) && address.drop(4).all { it in '0'..'9' || it in " +-()." }

        /** Whether a mask changes the node's own text or any text inside it. What stands beside a secret may repeat it. */
        private fun hidden(node: UiNode, secrets: TypedSecrets, otp: Boolean): Boolean {
            val mask = PasswordMask.maskNode(node, secrets, otp)
            return mask.text != node.text || mask.hint != node.hint || mask.contentDescription != node.contentDescription ||
                node.children.any { hidden(it, secrets, otp) }
        }

        /** The pictures inside a link, each with an address. A link inside it speaks for its own. */
        private fun pictures(node: UiNode): List<UiNode> = node.children.flatMap { child ->
            when {
                !WindowFilter.keep(child) || child.webRole.lowercase(Locale.ROOT) in linkRoles -> emptyList()
                child.targetUrl.isNotEmpty() -> listOf(child)
                else -> pictures(child)
            }
        }

        /**
         * The address as written and after each round of percent-decoding, the last one with nothing left to decode.
         * Null if it is still encoded after [DECODE_ROUNDS].
         */
        internal fun forms(address: String): List<String>? {
            val out = ArrayList<String>()
            var form = address
            repeat(DECODE_ROUNDS + 1) {
                out.add(form)
                val next = decoded(form)
                if (next == form) return out
                form = next
            }
            return null
        }

        /** [text] as words: without what is never seen, and with all that is neither a letter nor a digit as a space. */
        internal fun plain(text: String): String = text.replace(format, "").replace(notWord, " ").trim()

        /**
         * [words] as they stand, with a word such as "sendThe" or "IGNOREAll" taken apart, and with both forms of each
         * such word side by side: one capital inside "iGNORE" must not hide it, and one word may need each reading.
         */
        private fun readings(words: String): Set<String> {
            val apart = apart(words)
            if (apart == words) return setOf(words)
            val both = words.split(' ').joinToString(" ") { word -> apart(word).let { if (it == word) word else "$it $word" } }
            return linkedSetOf(words, apart, both)
        }

        private fun apart(words: String): String = words.replace(camel, "$1 $2").replace(capitals, "$1 $2")

        /** Percent-decoded once. What is no valid escape stays as it is. */
        internal fun decoded(text: String): String {
            if ('%' !in text) return text
            val out = ByteArrayOutputStream(text.length)
            var at = 0
            while (at < text.length) {
                val ch = text[at]
                val high = if (ch == '%' && at + 2 < text.length) hex(text[at + 1]) else -1
                val low = if (high >= 0) hex(text[at + 2]) else -1
                if (low >= 0) {
                    out.write(high * 16 + low)
                    at += 3
                } else if (ch.code < 0x80) {
                    out.write(ch.code)
                    at += 1
                } else {
                    val end = if (ch.isHighSurrogate() && at + 1 < text.length) at + 2 else at + 1
                    val bytes = text.substring(at, end).toByteArray(Charsets.UTF_8)
                    out.write(bytes, 0, bytes.size)
                    at = end
                }
            }
            return String(out.toByteArray(), Charsets.UTF_8)
        }

        private fun hex(ch: Char): Int = when (ch) {
            in '0'..'9' -> ch - '0'
            in 'a'..'f' -> ch - 'a' + 10
            in 'A'..'F' -> ch - 'A' + 10
            else -> -1
        }
    }
}
