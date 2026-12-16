package com.fullselfbrowsing.phone.shell

/**
 * Every string the Vault tab shows. FSB's own words (extension/ui/vault-page.js COPY, and control_panel.html's vault
 * section, at 83b9b3ba) are kept word for word wherever they read true on the phone; where FSB says browser, site or
 * website and that would be false here, the phone says phone or app (binding answer 4). Counts are filled in by the
 * small functions, as FSB fills $COUNT$.
 */
internal object VaultCopy {
    // The section header and the status card.
    const val TITLE = "Vault"
    const val BETA = "Beta"
    const val INTRO = "Logins and cards FSB can fill for you. Encrypted on this phone, in the KeePass format."
    const val CARD_TITLE = "FSB vault"
    const val CHECKING = "Checking vault status..."
    const val NO_VAULT = "No vault configured. Create one to protect saved credentials."
    const val LOCKED = "Vault is locked."
    const val UNLOCKED = "Vault unlocked for this session."
    const val PILL_NOT_SET_UP = "Not set up"
    const val PILL_LOCKED = "Locked"
    const val PILL_UNLOCKED = "Unlocked"

    fun wait(seconds: Long): String = "Too many tries · wait $seconds s"

    // Setup.
    const val CHOOSE_LENGTH = "Choose PIN length"
    const val SIX_DIGITS = "6 digits"
    const val EIGHT_DIGITS = "8 digits"
    const val ENTER_PIN = "Enter PIN"
    const val CONFIRM_PIN = "Confirm PIN"
    const val SETUP_HELPER = "Your PIN locks this tab. FSB asks for it each time you come back to the app."
    const val SETUP_RECOVER = "FSB can't recover a forgotten PIN. Keep an export if you need a backup."
    const val SETUP_EXISTING = "Your saved logins and cards stay. The PIN only locks this tab."
    const val SET_UP = "Set Up Vault"
    const val CREATING = "Creating..."
    const val VAULT_CREATED = "Vault created"
    const val PINS_DIFFER = "PINs do not match"

    fun allDigits(count: Int): String = "Enter all $count digits"

    // Locked.
    const val UNLOCK_LABEL = "Enter your PIN to unlock"
    const val LOCKED_HELPER = "Unlock to view, edit or save logins and cards."
    const val UNLOCK = "Unlock Vault"
    const val UNLOCKING = "Unlocking..."
    const val VAULT_UNLOCKED = "Vault unlocked"
    const val FORGOT = "Forgot PIN?"

    fun wrongPin(count: Int): String = "Wrong PIN · tries left: $count"

    // Forgot PIN.
    const val RESET_TITLE = "Reset your vault?"
    const val RESET_CONFIRM = "Delete everything and reset"
    const val VAULT_RESET = "Vault reset"

    fun resetBody(count: Int): String =
        "FSB can't recover a forgotten PIN. Resetting deletes every login and card in this vault. Entries that will " +
            "be deleted from this phone: $count. If you exported a .kdbx file, you can import it afterwards."

    // Unlocked.
    const val UNLOCKED_HELPER = "FSB asks for your PIN again after you leave the app, or press Lock."
    const val LOCK = "Lock Vault"
    const val VAULT_LOCKED = "Vault locked"
    const val CHANGE_PIN = "Change PIN"
    const val CURRENT_PIN = "Current PIN"
    const val NEW_PIN = "New PIN"
    const val PIN_CHANGED = "PIN changed"
    const val DELETE_VAULT = "Delete vault"
    const val VAULT_DELETED = "Vault deleted"

    fun deleteVaultBody(count: Int): String =
        "Delete your vault? Entries that will be deleted from this phone: $count. Export a .kdbx file first if you " +
            "want to keep them."

    const val LAST_BACKUP = "Last backup: "
    const val NO_BACKUP = "No backup yet"

    fun lastBackup(date: String): String = LAST_BACKUP + date

    // What agents see, and the owner's two switches.
    const val AGENTS_TITLE = "What agents see"
    const val AGENTS_SUBTITLE = "Over MCP"
    const val AGENTS_SEE = "Titles, usernames, apps; card brand, last four, name and expiry."
    const val AGENTS_NEVER = "Never a password, code or card number."
    const val SWITCH_LOGINS = "Let the agent use saved logins"
    const val SWITCH_CARDS = "Let the agent use saved cards"

    // The saved entries.
    const val ITEMS = "Items"
    const val NO_ENTRIES = "No saved entries."
    const val SHOW_MORE = "Show more"
    const val NO_USERNAME = "No username"
    const val HIDDEN_FROM_AGENTS = "Hidden from agents"
    const val NO_APP = "No app"
    const val REMOVE = "Delete"
    const val DELETE_PROMPT = "Delete from phone vault"
    const val LOGIN_DELETED = "Credential deleted"
    const val CARD_DELETED = "Payment method deleted"
    const val CARD_DELETE_BODY = "Delete this payment method? This cannot be undone."

    fun loginDeleteBody(title: String): String = "Delete saved credential for \"$title\"? This cannot be undone."

    // The earlier vault's entries, moved here from VaultActivity.
    const val LEGACY_LOST_BODY =
        "A new fingerprint enrollment locked them on this phone, so they cannot be read. They stay where they were."
    const val MOVE_BODY =
        "Each saved entry asks for your fingerprint once to read it, then once more to save them all. Until then " +
            "the agent cannot use them."

    fun legacyLost(count: Int): String = "$count saved ${VaultScreenOps.entriesWord(count)} from the earlier vault cannot be moved"

    fun moveTitle(count: Int): String = "Move $count ${VaultScreenOps.entriesWord(count)} to the new vault"

    fun moveButton(count: Int): String = "Move ${VaultScreenOps.entriesWord(count)}"

    // General results.
    const val CONFLICT = "This item changed since you opened it. Open it again."
    const val GONE = "That item is no longer in your vault."
    const val NOT_SAVED = "FSB could not save that. Nothing changed."
    const val FAILED = "Something went wrong. Nothing changed."
    const val DONE = "Done"
    const val CANCEL = "Cancel"

    /**
     * After a new fingerprint enrollment (4ct WR-04): the panel and its confirm, moved from VaultActivity unchanged.
     * Nothing else goes here.
     */
    object Recovery {
        const val PANEL_TITLE =
            "A new fingerprint enrollment locked the vault on this phone. Its saved entries cannot be opened here."
        const val PANEL_BODY = "Start a new vault to save entries again. The saved entries in the locked vault are deleted."
        const val START = "Start a new vault"
        const val NEW_VAULT_TITLE = "Start a new vault?"
        const val NEW_VAULT_BODY = "The saved entries in the locked vault will be deleted from this phone. This cannot be undone."
        const val NEW_VAULT_CONFIRM = "Delete and start new"
        const val STARTED = "A new, empty vault is ready."
        const val START_FAILED = "The new vault could not be started. Try again."
    }
}
