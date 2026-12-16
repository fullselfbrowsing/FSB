package com.fullselfbrowsing.phone.vault

/** The owner's two switches for the agent, both on unless turned off. Unit 4 adds their screen. */
internal data class VaultSwitches(val agentLogins: Boolean = true, val agentCards: Boolean = true)

/** What one fill types: a login's username and password, or a card's number with an empty username. */
internal class FillValues(val username: String, val secret: String) {
    override fun toString(): String = "FillValues"
}

/** The opened file's answer to one fill. Only Ready carries values. */
internal sealed interface FillCheck {
    data class Ready(val values: FillValues) : FillCheck
    data object Missing : FillCheck
    data object LoginsOff : FillCheck
    data object CardsOff : FillCheck
    /** Field names only: "username" and "password" for a login, "number" for a card. */
    data class Empty(val unfilled: List<String>) : FillCheck
}

/**
 * The fill check against the opened vault file, which decides over the index (it may be stale): the entry is
 * there, of this kind, for this app, visible to agents and outside a denied group; the switch for its kind is on;
 * and the fields it fills hold a value. Values are read as FSB's loginSecrets and cardDetails read them.
 */
internal fun fillCheck(
    views: List<EntryView>,
    id: String,
    kind: VaultKind,
    app: String,
    denied: Set<String>,
    switches: VaultSwitches,
    wantUsername: Boolean,
): FillCheck {
    val view = views.find { it.id == id } ?: return FillCheck.Missing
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
            if (number.isEmpty()) FillCheck.Empty(listOf("number")) else FillCheck.Ready(FillValues("", number))
        }
    }
}
