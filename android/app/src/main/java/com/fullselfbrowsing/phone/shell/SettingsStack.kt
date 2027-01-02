package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver

/** How a [SettingsRoute.LicenceText] key starts: this, then the entry's name. */
private const val LICENCE_TEXT = "LicenceText:"

/**
 * One page of the Settings tab (D-29). A route only says which page shows; it never does anything. A route is kept
 * as its [key], a plain string, so the stack can be saved without kotlin-parcelize, which the project does not use.
 */
internal sealed interface SettingsRoute {
    /** The route as it is saved, and the page's key in the host's saveable state holder. */
    val key: String

    data object Home : SettingsRoute { override val key = "Home" }
    data object Terminal : SettingsRoute { override val key = "Terminal" }
    data object Appearance : SettingsRoute { override val key = "Appearance" }
    data object Language : SettingsRoute { override val key = "Language" }
    data object Agent : SettingsRoute { override val key = "Agent" }
    data object Trial : SettingsRoute { override val key = "Trial" }
    data object OpenRouter : SettingsRoute { override val key = "OpenRouter" }
    data object ChatModel : SettingsRoute { override val key = "ChatModel" }
    data object VoiceModel : SettingsRoute { override val key = "VoiceModel" }
    data object YourVoice : SettingsRoute { override val key = "YourVoice" }
    data object PriceAs : SettingsRoute { override val key = "PriceAs" }
    data object Replay : SettingsRoute { override val key = "Replay" }
    data object Privacy : SettingsRoute { override val key = "Privacy" }
    data object Updates : SettingsRoute { override val key = "Updates" }
    data object Developer : SettingsRoute { override val key = "Developer" }
    data object Help : SettingsRoute { override val key = "Help" }
    data object Legal : SettingsRoute { override val key = "Legal" }
    data object Licences : SettingsRoute { override val key = "Licences" }

    /** One licence's text, opened from Open-source licences. [entry] is the entry's name in `OpenSourceLicences`. */
    data class LicenceText(val entry: String) : SettingsRoute {
        override val key: String get() = LICENCE_TEXT + entry
    }

    companion object {
        /** The eighteen pages that take nothing more than their name. */
        val PAGES: List<SettingsRoute> =
            listOf(Home, Terminal, Appearance, Language, Agent, Trial, OpenRouter, ChatModel, VoiceModel, YourVoice, PriceAs, Replay, Privacy,
                Updates, Developer, Help, Legal, Licences)

        /** The route a [key] names, or null for a key no route has, a licence text without its entry included. */
        fun of(key: String): SettingsRoute? =
            if (key.startsWith(LICENCE_TEXT)) key.removePrefix(LICENCE_TEXT).takeIf { it.isNotEmpty() }?.let(::LicenceText)
            else PAGES.firstOrNull { it.key == key }
    }
}

/**
 * The Settings tab's page stack (D-29), as plain functions that return a new list, so the JVM tests it. Home is always
 * at the bottom, and each route is in the stack once, which the host's per-page saved state relies on.
 *
 * The host (13-12) keeps the list with `rememberSaveable(stateSaver = SettingsStack.Saver)`, hoisted in ControlPanel
 * beside `tab`. So leaving the tab and coming back shows the page that was open, and a language change, which makes
 * the activity again, comes back on the same page (13-RESEARCH.md Pitfall 5). It draws the top route inside
 * `SaveableStateProvider(route.key)` and removes the saved state of every route [dropped] names, so a page opened
 * again starts at the top.
 */
internal object SettingsStack {
    /** The stack with only the home on it. */
    fun home(): List<SettingsRoute> = listOf(SettingsRoute.Home)

    /**
     * Opens [route] on top. A push of the page already on top, a double tap, changes nothing, and neither does a push
     * of Home, which is reached by going back. A page already lower in the stack is gone back to, rather than opened a
     * second time.
     */
    fun push(stack: List<SettingsRoute>, route: SettingsRoute): List<SettingsRoute> = when {
        route == SettingsRoute.Home || stack.lastOrNull() == route -> stack
        route in stack -> stack.subList(0, stack.indexOf(route) + 1).toList()
        else -> stack + route
    }

    /** Goes back one page, never below the home. */
    fun pop(stack: List<SettingsRoute>): List<SettingsRoute> = if (stack.size > 1) stack.dropLast(1) else home()

    /** The routes in [before] that are not in [after]: the pages whose saved state the host removes. */
    fun dropped(before: List<SettingsRoute>, after: List<SettingsRoute>): List<SettingsRoute> = before.filter { it !in after }

    /**
     * The stack saved as its keys. A restored key no route has is dropped, and the stack is built again through
     * [push] from the home, so it is never empty, Home is at its bottom, and no route is in it twice.
     */
    val Saver: Saver<List<SettingsRoute>, Any> = listSaver<List<SettingsRoute>, Any>(
        save = { stack -> stack.map(SettingsRoute::key) },
        restore = { keys ->
            keys.mapNotNull { (it as? String)?.let(SettingsRoute::of) }.fold(home()) { stack, route -> push(stack, route) }
        },
    )
}
