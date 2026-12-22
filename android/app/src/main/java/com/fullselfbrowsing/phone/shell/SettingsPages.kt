package com.fullselfbrowsing.phone.shell

import android.widget.Toast
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import java.time.ZoneId

/*
 * Three Settings pages: Nearby terminal (D-17, D-38; `SettingsTerminal.html`, `SettingsTerminalLost.html` and
 * `SettingsUnpairOff.html`), Appearance (D-18, `SettingsAppearance.html`) and Language (D-19, `SettingsLanguage.html`).
 * Each choice saves when it is tapped (D-28): a switch or a picture through `settingsWrite` and `SettingsWrites`, a
 * language through `Languages.choose` on the main thread. Each page reads the stores back through their listeners
 * ([phoneSettings], [appearance], `Languages.choices`), so a write by the agent's `settings` tool shows at once.
 */

/** A row of the Nearby terminal page's facts card, in the design's order. [Reconnect] is the disconnected form's action. */
internal enum class Fact { RoundTrip, Address, PairedOver, ThisPhone, BindingExpires, Reconnect }

/**
 * The facts card's rows for the binding's [state] (D-17, D-38):
 * - Bound and Reconnecting: Round trip, Address, Paired over, This phone and Binding expires (`SettingsTerminal.html`);
 * - Disconnected: Round trip dropped, and the accent Reconnect row after Binding expires (`SettingsTerminalLost.html`);
 * - FSB off: Round trip dropped and no Reconnect, since Accessibility, not this page, turns FSB on (`SettingsUnpairOff.html`);
 * - Not paired: nothing, and the page closes itself.
 */
internal fun terminalFacts(state: CardState): List<Fact> = when (state) {
    CardState.Bound, CardState.Reconnecting ->
        listOf(Fact.RoundTrip, Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
    CardState.Disconnected -> listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires, Fact.Reconnect)
    CardState.FsbOff -> listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
    CardState.NotPaired -> emptyList()
}

/**
 * A fact's value (`SettingsTerminal.html` line 55): `font-size: 15px; line-height: 21px; font-weight: 400;
 * letter-spacing: 0.1px`, muted. Round trip, Paired over and Binding expires.
 */
private val FACT_TEXT = settingsText(15.sp, 21.sp, spacing = .1.sp)

/**
 * An address or a name among the facts (`SettingsTerminal.html` line 63): `font-size: 14px; line-height: 21px;
 * letter-spacing: -0.22px` in the mono, muted. Address and This phone.
 */
private val FACT_MONO = settingsText(14.sp, 21.sp, spacing = (-.22).sp, family = mono)

/** The gap between the pulse and the ms (`gap: 6px`, `SettingsTerminal.html` line 55). */
private val PULSE_GAP = 6.dp

/** The pulse beside the ms: 16 x 16 (`SettingsTerminal.html` line 56), a step larger than the home card's 15. */
private val PULSE = 16.dp

/**
 * Nearby terminal (D-17, D-38), in the design's order:
 * 1. the facts card, divided 16 to 16, with the rows [terminalFacts] gives the [state]. Round trip is the live
 *    [HandsetState.roundTrip], read as the home card reads it ([cardRight]): the pulse and the ms in tabular figures,
 *    nothing before the first answer (UD-2), and "No answer yet" while the phone reconnects. The address and this
 *    phone's name are in the mono and kept left to right. Until the host has read the binding's record ([deviceId] is
 *    null) the record's three facts are left empty, so no wrong address or name shows for a moment;
 * 2. Reconnect automatically and its note;
 * 3. Unpair this agent, offered once the record is read with a secret in it, behind the design's confirm. The confirm's
 *    body is the case's own ([SettingsCopy.unpairBody]: FSB on or off in Accessibility, [bound] or not).
 *
 * The host passes [dial], [deviceId], [binding] (its expiry and whether a secret exists) and [now], the panel's one
 * clock; the page reads nothing of the stored binding itself, and no secret. The host holds the 2 s ping while this
 * page shows (`WatchRoundTrip`, D-15), and [unpaired] is where it goes after an Unpair. A binding forgotten from the
 * terminal's side while the page is open turns the state to Not paired, and the page closes itself.
 */
@Composable
internal fun TerminalPage(
    status: String,
    scroll: ScrollState,
    back: () -> Unit,
    state: CardState,
    dial: String?,
    deviceId: String?,
    binding: Pair<Long?, Boolean>?,
    now: Long,
    serviceOn: Boolean,
    bound: Boolean,
    unpaired: () -> Unit,
) {
    val context = LocalContext.current
    // Writes and the toast hold the application's context, so nothing of the page is held after it goes.
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val reconnect = phoneSettings().reconnect
    val roundTrip by HandsetState.roundTrip.collectAsState()
    val facts = terminalFacts(state)
    // The record is read once the host has its device id, which every pairing stores.
    val read = deviceId != null
    val unpairable = binding?.second == true && deviceId != null
    var asking by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(state) { if (state == CardState.NotPaired) back() }

    SettingsPage(status, SettingsCopy.NEARBY_TERMINAL, back, scroll) {
        if (facts.isNotEmpty()) SettingsSection {
            SettingsCard {
                facts.forEachIndexed { i, fact ->
                    if (i > 0) CardDivider()
                    when (fact) {
                        Fact.RoundTrip -> FactsRow(SettingsCopy.ROUND_TRIP) { RoundTrip(state, roundTrip) }
                        Fact.Address -> FactsRow(SettingsCopy.ADDRESS) {
                            FactValue(if (read) leftToRight(SettingsCopy.address(dial)) else "", FACT_MONO)
                        }
                        Fact.PairedOver -> FactsRow(SettingsCopy.PAIRED_OVER) {
                            FactValue(if (read) SettingsCopy.transport(dial) else "", FACT_TEXT)
                        }
                        Fact.ThisPhone -> FactsRow(SettingsCopy.THIS_PHONE) {
                            FactValue(if (read) leftToRight(SettingsCopy.terminalName(deviceId)) else "", FACT_MONO)
                        }
                        Fact.BindingExpires -> FactsRow(SettingsCopy.BINDING_EXPIRES) {
                            FactValue(SettingsCopy.bindingExpires(binding?.first, true, now, ZoneId.systemDefault()), FACT_TEXT)
                        }
                        // Overview's Reconnect: dials the stored binding once and never pairs.
                        Fact.Reconnect -> AccentRow(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }
                    }
                }
            }
        }
        SettingsSection {
            SettingsCard {
                SwitchRow(SettingsCopy.RECONNECT, reconnect) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(reconnect = on) } }
                }
            }
            CardNote(SettingsCopy.RECONNECT_HINT)
        }
        if (unpairable) SettingsSection {
            SettingsCard {
                DangerRow(SettingsCopy.UNPAIR) { asking = true }
            }
        }
    }

    // Offered once the record is read, so the confirm always names the terminal's forget command.
    if (asking && unpairable) {
        ConfirmPanel(SettingsCopy.UNPAIR_TITLE, SettingsCopy.unpairBody(SettingsCopy.terminalName(deviceId), serviceOn, bound),
            SettingsCopy.UNPAIR_CONFIRM, cancel = { asking = false }) {
            asking = false
            // On the main thread, as before. The panel then follows HandsetState.unpairs; after the Phase 12 merge
            // that lands on Overview (Phase 12 D-02).
            SettingsActions.unpair(context)
            Toast.makeText(app, SettingsCopy.UNPAIRED, Toast.LENGTH_SHORT).show()
            unpaired()
        }
    }
}

/**
 * The Round trip value (`SettingsTerminal.html` lines 55-58): the 16 x 16 `ic_st_pulse`, muted, a gap of 6, then the ms
 * in tabular figures, as the home card's right side. Nothing before the first answer (UD-2). While reconnecting it is
 * the card's "No answer yet", on its own: the pulse goes with a measured ms. The pulse does not mirror, and the ms is
 * not a live region, so a new answer every 2 s is not announced.
 */
@Composable
private fun RoundTrip(state: CardState, roundTrip: Long?) {
    val words = cardRight(state, roundTrip) ?: return
    val muted = colors.onSurfaceVariant
    if (state == CardState.Reconnecting) {
        Text(words, style = FACT_TEXT.copy(color = muted))
        return
    }
    Row(horizontalArrangement = Arrangement.spacedBy(PULSE_GAP), verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.ic_st_pulse), null, Modifier.size(PULSE), tint = muted)
        Text(words, style = FACT_TEXT.copy(color = muted, fontFeatureSettings = "tnum"))
    }
}

/** A fact's value at the end of its row, muted, in [style]. */
@Composable
private fun FactValue(text: String, style: TextStyle) {
    Text(text, style = style.copy(color = colors.onSurfaceVariant))
}
