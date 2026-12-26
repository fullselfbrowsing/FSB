package com.fullselfbrowsing.phone.autopilot

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.concurrent.thread

/**
 * The sign-in under way. It is the process's and not a page's: the browser takes the screen while the owner signs in, and
 * Android may take FSB's activity away meanwhile.
 */
internal object OpenRouterConnect {
    enum class Step { NONE, WAITING, FAILED }

    private val steps = MutableStateFlow(Step.NONE)
    val step = steps.asStateFlow()
    private var now: OpenRouterSignIn? = null

    /** Begins a sign-in and returns the page to open, or null when the phone gives it no port. [page] is what the browser says after. */
    @Synchronized
    fun begin(context: Context, page: (went: Boolean) -> String): String? {
        cancel()
        val account = OpenRouterAccount.of(context)
        val made = OpenRouterSignIn.begin() ?: return null.also { steps.value = Step.FAILED }
        now = made
        steps.value = Step.WAITING
        thread(name = "fsb-openrouter", isDaemon = true) {
            finish(made, made.wait(OpenRouterApi(), { keep(made, account, it) }, page))
        }
        return made.url
    }

    /** The owner gave it up, or connected another way. */
    @Synchronized
    fun cancel() {
        val before = now
        now = null
        steps.value = Step.NONE
        before?.cancel()
    }

    /** A key that comes after the owner gave the sign-in up is not kept. */
    @Synchronized
    private fun keep(made: OpenRouterSignIn, account: OpenRouterAccount, key: String): Boolean =
        now === made && account.connect(key, OpenRouterAccount.By.SIGN_IN)

    @Synchronized
    private fun finish(done: OpenRouterSignIn, went: Boolean) {
        if (now !== done) return
        now = null
        steps.value = if (went) Step.NONE else Step.FAILED
    }
}

/** OpenRouter's lists as they were last read. They hold for as long as the process does, or until the owner asks again. */
internal object RouterModels {
    @Volatile var chat: List<RouterModel>? = null
        private set
    @Volatile var voice: List<RouterModel>? = null
        private set

    fun load(voices: Boolean): List<RouterModel>? = OpenRouterApi().run { if (voices) voiceModels() else chatModels() }
        ?.sortedBy { it.name.lowercase() }?.also { if (voices) voice = it else chat = it }
}
