package com.fullselfbrowsing.phone.autopilot

import org.json.JSONArray
import org.json.JSONObject

/** A field as text, or nothing when it is absent or null. Android's optString answers "null" for the second. */
internal fun JSONObject.text(name: String): String = opt(name)?.takeIf { it != JSONObject.NULL }?.toString().orEmpty()

private val NOT_PLAIN = Regex("[^A-Za-z0-9_]+")

/** A name that came from outside FSB's own code, as one plain word for the debug log. Nothing else of it is kept. */
internal fun plainWord(name: String): String = name.replace(NOT_PLAIN, "-").trim('-').take(24)

/** One tool call of a reply. [broken] is what the model wrote when its arguments were no JSON. */
internal data class ToolCall(val id: String, val name: String, val args: JSONObject, val broken: String? = null)

/** A picture of the screen, for a model that takes images. */
internal class Picture(val base64: String, val mimeType: String)

/** The conversation as the model is sent it. The system prompt and the tools stand apart. */
internal sealed interface Message {
    /** About how many characters it adds to a request. */
    val size: Int

    /**
     * What the user or the harness says. [fromUser] marks words the user sent while a task worked: a trim keeps them,
     * since only the user can say them again. [spoken] marks words of a sentence that began the task.
     */
    data class User(val text: String, val fromUser: Boolean = false, val spoken: Boolean = false) : Message {
        override val size get() = text.length + WRAPPING
    }

    /** What the model answered. [reasoning] goes back as it came, and only while nothing before it has changed. */
    data class Reply(
        val text: String,
        val calls: List<ToolCall> = emptyList(),
        /** It ran into the output limit, so its calls may be incomplete and none of them runs. */
        val cutOff: Boolean = false,
        val reasoning: JSONArray? = null,
    ) : Message {
        override val size get() = text.length + WRAPPING + calls.sumOf { it.name.length + it.args.toString().length + WRAPPING } +
            (reasoning?.toString()?.length ?: 0)
    }

    /** What a call gave back. [app] is the app in front after it, for the summary before a trim. */
    data class Result(
        val callId: String,
        val tool: String,
        val text: String,
        val failed: Boolean = false,
        val app: String = "",
        val picture: Picture? = null,
    ) : Message {
        override val size get() = text.length + WRAPPING
    }

    companion object {
        private const val WRAPPING = 60
    }
}

/** Ends whatever a run is waiting for. One wait at a time. */
internal class Halt {
    private var cancel: (() -> Unit)? = null

    @Volatile
    var halted = false
        private set

    fun halt() {
        val act = synchronized(this) {
            if (halted) return
            halted = true
            cancel
        }
        act?.invoke()
    }

    /** Runs [work], which [cancel] cuts short when the halt comes meanwhile, or came before. */
    fun <T> during(cancel: () -> Unit, work: () -> T): T {
        synchronized(this) {
            this.cancel = cancel
            halted
        }.let { if (it) cancel() }
        try {
            return work()
        } finally {
            synchronized(this) { this.cancel = null }
        }
    }
}

/**
 * How a run ended. The words are the model's; where it wrote none, [reason] says what happened, and the pill has words of
 * its own for that.
 */
internal data class Ending(
    val outcome: Outcome,
    val reason: String,
    val summary: String = "",
    val blocker: String = "",
    val nextStep: String = "",
) {
    enum class Outcome { SUCCESS, PARTIAL, FAILED, STOPPED }

    val text: String get() = listOf(summary, blocker, nextStep).filter(String::isNotEmpty).joinToString("\n")

    companion object {
        /** Reasons of the harness. */
        const val STOPPED = "stopped"
        const val STEPS = "steps"
        const val TIME = "time"
        const val PAUSED = "paused"
        const val EMPTY = "empty_replies"
        const val REFUSED = "model_refused"
        const val KEY = "key_refused"
        const val CREDIT = "no_credit"
        const val MODEL = "no_model"
        const val BUSY = "rate_limited"
        const val PROVIDER = "provider"
        const val INTERNAL = "internal"
        /** Another agent has the phone. */
        const val PHONE = "phone_in_use"

        /** The model could not be asked, so another task would end the same way. */
        val PROVIDERS = setOf(KEY, CREDIT, MODEL, BUSY, PROVIDER) + FsbTrial.WORDS
    }
}
