package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.lifecycle.compose.LifecycleStartEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService

/*
 * The Settings home's connection card (UI-SPEC "Connection card", D-13, D-38): the trace, the title, the live round
 * trip, the address with its transport, and the one action a state needs. Every state is a pure mapping here, so the
 * home (13-12) places one composable and the tests read the same words TalkBack reads.
 */

/**
 * The card's six forms (D-13, D-38). Paused is [Bound]: the trace stays orange and the header alone says Paused.
 * [FsbOff] is a stored binding while FSB is off in Accessibility, drawn from the design's "Unpair, FSB off" page.
 */
internal enum class CardState { Bound, Reconnecting, Disconnected, NotPaired, FsbOff }

/** The action drawn beside the card, outside its link (Pitfall 8). */
internal enum class CardButton { Reconnect, Pair }

/**
 * The card for the binding's state, mapped as [overviewStatus] maps the header, so the two never disagree: a stored
 * binding with FSB off is [CardState.FsbOff], no binding is [CardState.NotPaired], a drop that waits for the owner
 * ([waiting], Reconnect automatically off) is [CardState.Disconnected], any other drop is [CardState.Reconnecting], and
 * the rest, Paused included, is [CardState.Bound].
 */
internal fun connectionCard(bound: Boolean, reconnecting: Boolean, waiting: Boolean, pairedButOff: Boolean): CardState = when {
    !bound && pairedButOff -> CardState.FsbOff
    !bound -> CardState.NotPaired
    reconnecting && waiting -> CardState.Disconnected
    reconnecting -> CardState.Reconnecting
    else -> CardState.Bound
}

/** What the trace draws: orange, grey or red while there is a binding to watch, and the grid alone otherwise (D-38). */
internal fun CardState.trace(): TraceState = when (this) {
    CardState.Bound -> TraceState.Bound
    CardState.Reconnecting -> TraceState.Reconnecting
    CardState.Disconnected -> TraceState.Disconnected
    CardState.NotPaired, CardState.FsbOff -> TraceState.Still
}

/** The title: "No terminal" with no pairing stored, "Nearby terminal" otherwise. */
internal fun cardTitle(state: CardState): String =
    if (state == CardState.NotPaired) SettingsCopy.NO_TERMINAL else SettingsCopy.NEARBY_TERMINAL

/**
 * Line 1's right side: the latest round trip while bound, or "No answer yet" while reconnecting; nothing in the other
 * states, and nothing while bound before the first answer (UD-2), which lasts one round trip since the first fast ping
 * goes at once (D-15).
 */
internal fun cardRight(state: CardState, roundTrip: Long?): String? = when (state) {
    CardState.Bound -> roundTrip?.let(SettingsCopy::ms)
    CardState.Reconnecting -> SettingsCopy.NO_ANSWER
    else -> null
}

/** Line 2: the address and the transport in `settings_link_over`'s order, or "No pairing is stored on this phone.". */
internal fun cardLine2(state: CardState, dial: String?): String =
    if (state == CardState.NotPaired) SettingsCopy.NO_PAIRING else SettingsCopy.linkOver(dial)

/** The card's visible lines in reading order: the title, the right side when it shows, then line 2. */
internal fun cardLines(state: CardState, dial: String?, roundTrip: Long?): List<String> =
    listOfNotNull(cardTitle(state), cardRight(state, roundTrip), cardLine2(state, dial))

/**
 * The card's one TalkBack name: its visible lines joined as the language lists things (UD-3), for example "Nearby
 * terminal, 24 ms, 192.168.1.24:7227 · Wi-Fi". No sentence of its own, so it reads what is drawn in every language.
 */
internal fun cardLabel(state: CardState, dial: String?, roundTrip: Long?): String =
    SettingsCopy.joined(cardLines(state, dial, roundTrip))

/** Whether a tap on the card opens Nearby terminal. With no pairing stored there is nothing to open. */
internal fun CardState.pressable(): Boolean = this != CardState.NotPaired

/**
 * The action beside the card: Reconnect once a drop waits for the owner, Pair with no pairing stored, and none
 * otherwise. FSB off has none (D-38): Accessibility, not the card, turns FSB back on.
 */
internal fun CardState.button(): CardButton? = when (this) {
    CardState.Disconnected -> CardButton.Reconnect
    CardState.NotPaired -> CardButton.Pair
    else -> null
}

/**
 * Holds the bridge's 2 s ping while the screen that calls it is in front (D-15): the host calls it for the Settings home
 * and the Nearby terminal page only. With no service running there is nothing to hold.
 *
 * D-15 names a `DisposableEffect`; this uses `LifecycleStartEffect` on purpose. A `DisposableEffect` lets go only when
 * the page leaves composition, and a page stays composed while its activity sits stopped in the background, so the 2 s
 * ping would run on behind the owner's back. `LifecycleStartEffect` takes the hold on ON_START, lets go on ON_STOP or
 * on dispose, and takes it again on the next start, which is D-15's own rule: when the screen leaves, or the activity
 * stops, the interval goes back to 25 s. A new service (FSB turned off and on) is a new key, so the old hold is closed
 * and the new service is held. The service counts its holders, so two pages composed at once during a change of page
 * keep one fast ping.
 */
@Composable
internal fun WatchRoundTrip() {
    val service = PhoneAccessibilityService.activeState.collectAsState().value ?: return
    LifecycleStartEffect(service) {
        val hold = service.watchRoundTrip()
        onStopOrDispose { hold.close() }
    }
}
