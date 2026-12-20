package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.project.VaultField
import com.fullselfbrowsing.phone.safety.TypedSecrets

/** The owner's two switches for the agent, both on unless turned off. Unit 4 adds their screen. */
internal data class VaultSwitches(val agentLogins: Boolean = true, val agentCards: Boolean = true)

/**
 * What one fill types: a login's username and password, or a card's number with an empty username and the
 * card's other fields the agent named, in CardField order (the expiry as MM/YY).
 */
internal class FillValues(val username: String, val secret: String, val extras: Map<CardField, String> = emptyMap()) {
    override fun toString(): String = "FillValues"
}

/** The opened file's answer to one fill. Only Ready carries values. */
internal sealed interface FillCheck {
    data class Ready(val values: FillValues) : FillCheck
    data object Missing : FillCheck
    data object LoginsOff : FillCheck
    data object CardsOff : FillCheck
    /** Field names only: "username" and "password" for a login; "number", then CardField wire keys, for a card. */
    data class Empty(val unfilled: List<String>) : FillCheck
}

/**
 * The fill check against the opened vault file, which decides over the index (it may be stale): the entry is
 * there, of this kind, for this app, visible to agents and outside a denied group; the switch for its kind is on;
 * and the fields it fills hold a value. Values are read as FSB's loginSecrets and cardDetails read them. For a
 * card, wanted names the other fields the agent asked for; one that is empty refuses the whole fill.
 */
internal fun fillCheck(
    views: List<EntryView>,
    id: String,
    kind: VaultKind,
    app: String,
    denied: Set<String>,
    switches: VaultSwitches,
    wantUsername: Boolean,
    wanted: Set<CardField> = emptySet(),
): FillCheck {
    val view = views.find { it.id == id } ?: return FillCheck.Missing
    if (DevicePinEntry.isMarked(view.customData)) return FillCheck.Missing
    if (VaultModel.classify(view.fields, view.customData) != kind) return FillCheck.Missing
    if (app !in VaultModel.appsOf(view.fields)) return FillCheck.Missing
    if (!VaultModel.isAgentVisible(view) || VaultModel.inDeniedGroup(view.groupIds, denied)) return FillCheck.Missing
    if (kind == VaultKind.Login && !switches.agentLogins) return FillCheck.LoginsOff
    if (kind == VaultKind.Card && !switches.agentCards) return FillCheck.CardsOff
    return when (kind) {
        VaultKind.Login -> {
            val username = view.fields[VaultModel.Fields.USERNAME].orEmpty()
            val password = view.fields[VaultModel.Fields.PASSWORD].orEmpty()
            val unfilled = buildList {
                if (wantUsername && username.isEmpty()) add("username")
                if (password.isEmpty()) add("password")
            }
            if (unfilled.isNotEmpty()) FillCheck.Empty(unfilled) else FillCheck.Ready(FillValues(username, password))
        }
        VaultKind.Card -> {
            val number = VaultModel.cardNumber(view)
            val extras = CardField.entries.filter { it in wanted }.associateWith { VaultModel.cardValue(view, it) }
            val unfilled = buildList {
                if (number.isEmpty()) add("number")
                for ((field, value) in extras) if (value.isEmpty()) add(field.wire)
            }
            if (unfilled.isNotEmpty()) FillCheck.Empty(unfilled) else FillCheck.Ready(FillValues("", number, extras))
        }
    }
}

/** The field kind a card value is typed into, which LiveTree checks the ref's label against. */
internal fun fieldKind(field: CardField): VaultField = when (field) {
    CardField.Expiry -> VaultField.CardExpiry
    CardField.Cvv -> VaultField.CardCvv
    CardField.Holder -> VaultField.CardHolder
    CardField.BillingName -> VaultField.BillingName
    CardField.BillingLine1 -> VaultField.BillingLine1
    CardField.BillingLine2 -> VaultField.BillingLine2
    CardField.BillingCity -> VaultField.BillingCity
    CardField.BillingState -> VaultField.BillingState
    CardField.BillingPostalCode -> VaultField.BillingPostalCode
    CardField.BillingCountry -> VaultField.BillingCountry
}

/**
 * A card as FSB's approval names it: its title, then its brand and last four, for example "Work card, Visa 4242".
 * Both come from the index, whose title already passed FSB's card-number guard, so no digit of the number past
 * the last four is ever shown. A title that is the brand and last four already is not said twice.
 */
internal fun cardName(entry: IndexEntry): String {
    val tag = VaultModel.defaultCardTitle(entry.cardBrand, entry.last4)
    val title = VaultModel.jsTrim(entry.title)
    return if (title.isEmpty() || title.equals(tag, ignoreCase = true)) tag else "$title, $tag"
}

/** What the approval sheet says about a card fill: the card's name, then the other fields it fills, if any. */
internal fun cardApprovalDetails(entry: IndexEntry, fields: Collection<CardField>): String {
    val card = cardName(entry)
    val named = CardField.entries.filter { it in fields }
    return if (named.isEmpty()) card else "$card. Also fills ${named.joinToString(", ") { it.wire }}."
}

/**
 * The code a fill answers when the vault thread could not open the file. A vault not yet updated and a phone with
 * no screen lock are refused before the sheet (probeCode), and answer the same codes here if either changed in
 * between. A locked phone is vault_unavailable, never a lost key. A version-2 key lost to a removed screen lock, a
 * refused key, a missing key and any other failure are vault_unreadable, whose words send the owner to the Vault tab,
 * where the recovery panel shows. vault_key_invalidated is the probe's, for a version-1 key that is gone or that a
 * new enrollment invalidated; no failure here maps to it.
 */
internal fun fillCode(failure: VaultFailure): String = when (failure) {
    VaultFailure.UpdatePending -> "vault_update_pending"
    VaultFailure.NoScreenLock -> "vault_needs_screen_lock"
    VaultFailure.DeviceLocked -> "vault_unavailable"
    VaultFailure.NoKey, VaultFailure.KeyLost, VaultFailure.KeyRefused, VaultFailure.Unreadable, VaultFailure.KeyRace,
    VaultFailure.OpError, VaultFailure.UnknownVersion -> "vault_unreadable"
}

/**
 * The code a fill answers before any card sheet opens and before a login fill starts (VaultStore.probeFill), or null
 * when the vault can fill now, so the owner never approves a card that then cannot fill (review WR-02, A-07):
 * - a stored key this version cannot read, or none at all: vault_unreadable, which no screen lock would change;
 * - a vault not yet updated: a key that is gone, as after a removed screen lock, or that a new enrollment
 *   invalidated, is vault_key_invalidated, asked before the screen lock, since no update can ever run over it and its
 *   words offer the new vault the tab shows (review IN-08, review 2 WR-01); then with no screen lock
 *   vault_needs_screen_lock; otherwise vault_update_pending;
 * - an updated vault: the fill's own key step with no prompt, through fillCode. That covers no screen lock, a key
 *   already gone with a removed screen lock (vault_unreadable), a locked phone or one opened with an unlock the key
 *   does not accept, such as a Class 2 face unlock on Android 13 and 14 (vault_unavailable), and any other refusal.
 * oldKeyLost and keyStep are asked only in their own arm. Pure, so every arm runs under JUnit.
 */
internal fun probeCode(
    kind: WrapKind,
    secure: Boolean,
    oldKeyLost: () -> Boolean,
    keyStep: () -> VaultFailure?,
): String? = when (kind) {
    WrapKind.None, WrapKind.Unknown -> "vault_unreadable"
    WrapKind.Biometric -> when {
        oldKeyLost() -> "vault_key_invalidated"
        !secure -> "vault_needs_screen_lock"
        else -> "vault_update_pending"
    }
    WrapKind.Unlocked -> keyStep()?.let(::fillCode)
}

/**
 * Whether the vault file can answer a fill, as far as the probe can tell without opening it (review 2 IN-03): it is
 * there, since a fill's entry comes from the index and so the file must hold it, and it is not empty and within
 * KdbxHeaderCheck's size limit, which the open would refuse. A file whose content is damaged passes here: nothing
 * can tell that without decrypting, which the probe never does, so its fill answers vault_unreadable after the sheet.
 */
internal fun fileCanFill(exists: Boolean, length: Long): Boolean =
    exists && length in 1..KdbxHeaderCheck.Limits.MAX_FILE_BYTES

/** The shortest holder or billing value hidden wherever it appears in a text. A shorter one is not remembered. */
internal const val MIN_SUBSTRING_SECRET = 6

/**
 * Remembers a card fill's values for redaction in snapshots and logs, before any of them is typed (binding Q4).
 * The number is hidden however it is spaced. The CVV is hidden only where it stands alone, so a price that holds
 * the same digits is kept. A holder or billing value is hidden as a substring when it is 6 or more characters,
 * and not remembered when shorter. The expiry is not remembered. A card fill never types a PIN.
 */
internal fun rememberCard(secrets: TypedSecrets, values: FillValues) {
    secrets.rememberVaultValue(values.secret, digits = true)
    for ((field, value) in values.extras) {
        when (field) {
            CardField.Expiry -> Unit
            CardField.Cvv -> secrets.rememberVaultValue(value, standalone = true)
            else -> if (value.length >= MIN_SUBSTRING_SECRET) secrets.rememberVaultValue(value)
        }
    }
}
