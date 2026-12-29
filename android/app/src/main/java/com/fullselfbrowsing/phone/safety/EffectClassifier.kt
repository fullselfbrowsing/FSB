package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.ControlText

enum class Effect {
    Send,
    Purchase,
    Delete,
    AccountChange,
    Install,
    PermissionGrant,
    Ordinary,
    Unsure,
}

object EffectClassifier {
    private val word = Regex(
        "\\b(send|pay|purchase|buy|delete|install|permission|confirm|allow|transfer|checkout|submit|continue|order|withdraw|pair)\\b",
        RegexOption.IGNORE_CASE,
    )

    /** What presses one point of the screen and names no element. */
    internal val POINT_TAPS = setOf("cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold")

    /** Every tool that presses what it is given. A scroll, a drag, a focus and typing press nothing. */
    internal val PRESSES = POINT_TAPS + setOf("click", "doubleClick", "rightClick", "toggleCheckbox", "selectOption")

    /**
     * What an action does, by the words the owner reads where it lands (quick task 261228-prh). Every question to the
     * owner about a touch is decided here, so what judges a tap asks this and not [classify].
     *
     * [label] is what the element the agent chose says itself, and [control] is what a press of it reaches. What either
     * says itself counts in full. A control with no text of its own is judged by what names it and by its other texts too.
     * Those count only when they are as short as a button's: the last message in a chat is no order to send one. Where
     * several controls stand at a point and nothing says which is on top, each of them counts.
     */
    fun of(label: String?, control: ControlText?, tool: String): Effect =
        texts(label, control, tool).map { it.second }.firstOrNull { it != Effect.Ordinary } ?: Effect.Ordinary

    /**
     * The words the owner is asked about: the text that asks or, where the screen itself does, the first one there. Only
     * its letters, since a price, a count or a clock on a button goes on changing.
     */
    fun words(label: String?, control: ControlText?, tool: String): String {
        val texts = texts(label, control, tool)
        val asks = texts.firstOrNull { it.second != Effect.Ordinary } ?: texts.firstOrNull { letters(it.first).isNotEmpty() }
        return letters(asks?.first.orEmpty())
    }

    /** Whether [words], those of a question to the owner, still stand there. */
    fun says(words: String, label: String?, control: ControlText?, tool: String): Boolean {
        val now = texts(label, control, tool).map { letters(it.first) }
        return if (words.isEmpty()) now.all(String::isEmpty) else words in now
    }

    /** Every text that counts, in the order it does, with what a press does by it. */
    private fun texts(label: String?, control: ControlText?, tool: String): Sequence<Pair<String, Effect>> = sequence {
        yield(label.orEmpty() to classify(label, tool))
        if (control == null || tool !in PRESSES) return@sequence
        for (at in listOf(control) + control.others) {
            yield(at.own to classify(at.own, tool))
            for (text in at.names + at.more.filter(::buttonLong)) yield(text to inside(text, tool))
        }
    }

    private fun letters(text: String): String = text.lowercase().filter(Char::isLetter)

    private fun buttonLong(text: String): Boolean = text.trim().split(spaces).size <= BUTTON_WORDS

    /**
     * [classify] for a text in a control. Many a row only leads somewhere: "Passwords & accounts", "Permission manager",
     * "Installed apps". So there an account, a password and a permission count beside a word for what is done to them, as
     * in "Add account", and an install counts as that word alone.
     */
    private fun inside(text: String, tool: String): Effect {
        val done = text.replace(installed, " ")
        return classify(if (change.containsMatchIn(done)) done else done.replace(place, " "), tool)
    }

    private const val BUTTON_WORDS = 3
    private val spaces = Regex("\\s+")
    private val installed = Regex("\\b(?!(?:un|re)?install\\b)\\w*install\\w*", RegexOption.IGNORE_CASE)
    private val place = Regex("\\b\\w*(?:account|password|permission)\\w*", RegexOption.IGNORE_CASE)
    private val change = Regex(
        "\\b(?:accept|activate|add|allow|approve|authori[sz]e|block|cancel|change|clear|close|connect|create|" +
            "deactivate|disable|disconnect|edit|enable|erase|export|forget|freeze|give|grant|import|link|merge|new|" +
            "register|remove|replace|reset|restore|revoke|save|set|share|suspend|switch|terminate|turn|unblock|unlink|" +
            "update|upgrade)\\b",
        RegexOption.IGNORE_CASE,
    )

    fun classify(label: String?, tool: String): Effect {
        val text = label ?: ""
        if (text.contains("unsure", ignoreCase = true) || tool == "unsure") return Effect.Unsure
        if (text.contains("place order", ignoreCase = true)) return Effect.Purchase
        if (text.contains("remove account", ignoreCase = true)) return Effect.Delete
        if (tool == "install" || text.contains("install", ignoreCase = true)) return Effect.Install
        if (!word.containsMatchIn(text) && !text.contains("password", ignoreCase = true) && !text.contains("account", ignoreCase = true)) {
            return Effect.Ordinary
        }
        val lower = text.lowercase()
        return when {
            lower.contains("send") -> Effect.Send
            lower.contains("pay") || lower.contains("purchase") || lower.contains("buy") || lower.contains("checkout") -> Effect.Purchase
            lower.contains("delete") -> Effect.Delete
            lower.contains("permission") -> Effect.PermissionGrant
            // Pairing a device can share contacts and call history, or add one that controls the phone.
            Regex("\\bpair\\b").containsMatchIn(lower) -> Effect.PermissionGrant
            lower.contains("confirm") || lower.contains("allow") || lower.contains("transfer") ||
                lower.contains("submit") || lower.contains("continue") || lower.contains("order") ||
                lower.contains("withdraw") -> Effect.Unsure
            else -> Effect.AccountChange
        }
    }

    /**
     * The effect of touching one of Android's two system screens, or null for any other app. Since quick task
     * 261216-pn4 the permission controller and the package installer are open to the agent. Their buttons ("While
     * using the app", "Only this time", "Update", "Update anyway", the uninstall "OK") do not all name an effect, so
     * the screen itself is the effect: PermissionGrant for a package whose name ends in .permissioncontroller, and
     * Install for one ending in .packageinstaller. The suffixes keep their dot, so the com.android, com.google.android
     * and OEM variants match and a bare word or a longer name does not. The check ignores case.
     */
    fun systemScreen(packageName: String?): Effect? {
        val name = packageName?.lowercase() ?: return null
        return when {
            name.endsWith(".permissioncontroller") -> Effect.PermissionGrant
            name.endsWith(".packageinstaller") -> Effect.Install
            else -> null
        }
    }
}
