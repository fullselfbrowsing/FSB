package com.fullselfbrowsing.phone.shell

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.SaveableStateHolder
import androidx.compose.ui.platform.LocalContext
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.bridge.TokenStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Moves the Settings stack from [stack] to [next] (D-29): [remove] is called with the key of every page that leaves the
 * stack, and [next] is returned. A page opened again after it was left starts at its top; a page still on the stack,
 * under another or on top, keeps its scroll. Pure, so the JVM tests it.
 */
internal fun settleStack(stack: List<SettingsRoute>, next: List<SettingsRoute>, remove: (String) -> Unit): List<SettingsRoute> {
    SettingsStack.dropped(stack, next).forEach { remove(it.key) }
    return next
}

/**
 * [settleStack] on this holder: the saved state of each page that left is removed. A page still drawn, the one being
 * popped, keeps nothing once it leaves the composition.
 */
internal fun SaveableStateHolder.settle(stack: List<SettingsRoute>, next: List<SettingsRoute>): List<SettingsRoute> =
    settleStack(stack, next) { removeState(it) }

/**
 * The Settings tab (D-29): the page on top of [stack], drawn inside [pages] under its own key, so each page keeps its
 * scroll while it is on the stack. ControlPanel holds the stack and the holder beside its tab, above the player and its
 * Unpair effect, so leaving the tab and coming back shows the page that was open, and a language change, which makes the
 * activity again, comes back on the same page. [move] stores the next stack.
 *
 * - **Back:** system Back and each page's own Back pop one page. On the home, system Back does what it did before:
 *   the panel's own handlers, then the activity.
 * - **The fast ping** (D-15) is held only while the home or Nearby terminal shows, and only while the activity is
 *   started ([WatchRoundTrip]); every other page leaves the ping at 25 s.
 * - **What the host reads:** the live connection state, the round trip and its beats, and from the stored binding only
 *   the dial and the device id, off the main thread, again on every pairing and every Unpair. No secret, fingerprint or
 *   expiry is read here: [binding] is the panel's own read, and [now] is the panel's one clock.
 * - **Unpair:** the stack returns to the home here. The panel then returns to Overview through `HandsetState.unpairs`
 *   and sends the stack home again, which also covers an Unpair from the computer (Phase 12 D-02).
 * - [scan] is the panel's scan, which the not-paired card's Pair calls, as Overview's Pair does: it opens the
 *   onboarding at Pair, or at Access while FSB is off. [guide], which Help's Guided setup calls, opens the onboarding
 *   at Welcome (Phase 12 D-01). [addPin], which Agent and safety calls to turn waking on, opens the Vault tab for the
 *   lock screen PIN (quick task 261223-30e).
 */
@Composable
internal fun SettingsHost(
    stack: List<SettingsRoute>,
    pages: SaveableStateHolder,
    move: (List<SettingsRoute>) -> Unit,
    status: String,
    binding: Pair<Long?, Boolean>?,
    now: Long,
    pairedButOff: Boolean,
    scan: () -> Unit,
    addPin: () -> Unit,
    guide: () -> Unit,
) {
    val context = LocalContext.current
    val top = stack.last()
    fun go(next: List<SettingsRoute>) = move(pages.settle(stack, next))
    val back = { go(SettingsStack.pop(stack)) }
    fun open(route: SettingsRoute) = go(SettingsStack.push(stack, route))
    BackHandler(stack.size > 1) { back() }

    val bound by HandsetState.bound.collectAsState()
    val reconnecting by HandsetState.reconnecting.collectAsState()
    val waiting by HandsetState.waiting.collectAsState()
    val bindingVersion by HandsetState.bindingVersion.collectAsState()
    val dialVersion by HandsetState.dialVersion.collectAsState()
    val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null
    val roundTrip by HandsetState.roundTrip.collectAsState()
    val answers by HandsetState.answers.collectAsState()
    val card = connectionCard(bound, reconnecting, waiting, pairedButOff)
    // The dial and the device id, read again on every pairing and every Unpair, and when the computer was found at
    // another address. Nothing else of the binding is read.
    val stored by produceState<Pair<String?, String?>?>(null, bindingVersion, dialVersion, binding) {
        value = withContext(Dispatchers.IO) { TokenStore(context.filesDir).let { it.readDial() to it.readDeviceId() } }
    }

    if (top == SettingsRoute.Home || top == SettingsRoute.Terminal) WatchRoundTrip()

    pages.SaveableStateProvider(top.key) {
        val scroll = rememberScrollState()
        when (top) {
            // Line 2 waits for the read: a null dial before it is not the cable's loopback (review IN-02).
            SettingsRoute.Home -> SettingsTab(status, scroll, card, stored?.first, stored != null, roundTrip, answers, ::open, scan)
            SettingsRoute.Terminal -> TerminalPage(status, scroll, back, card, stored?.first, stored?.second, binding, now,
                serviceOn, bound) { go(SettingsStack.home()) }
            SettingsRoute.Appearance -> AppearancePage(status, scroll, back)
            SettingsRoute.Language -> LanguagePage(status, scroll, back)
            SettingsRoute.Agent -> AgentPage(status, scroll, back, addPin, ::open) { open(SettingsRoute.PriceAs) }
            SettingsRoute.Trial -> TrialPage(status, scroll, back)
            SettingsRoute.OpenRouter -> OpenRouterPage(status, scroll, back)
            SettingsRoute.ChatModel -> RouterModelPage(status, scroll, voices = false, back = back)
            SettingsRoute.VoiceModel -> RouterModelPage(status, scroll, voices = true, back = back)
            SettingsRoute.YourVoice -> YourVoicePage(status, scroll, back)
            SettingsRoute.PriceAs -> PriceAsPage(status, scroll, back)
            SettingsRoute.Replay -> ReplayPage(status, scroll, back)
            SettingsRoute.Privacy -> PrivacyPage(status, scroll, back)
            SettingsRoute.Updates -> UpdatesPage(status, scroll, back)
            SettingsRoute.Developer -> DeveloperPage(status, scroll, back)
            SettingsRoute.Help -> HelpPage(status, scroll, back, guide)
            SettingsRoute.Legal -> LegalPage(status, scroll, back) { open(SettingsRoute.Licences) }
            SettingsRoute.Licences -> LicencesPage(status, scroll, back) { open(SettingsRoute.LicenceText(it)) }
            is SettingsRoute.LicenceText -> LicenceTextPage(status, scroll, back, top.entry)
        }
    }
}
