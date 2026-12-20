package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.DevicePinBlock
import com.fullselfbrowsing.phone.vault.VaultRewrap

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
    const val STATUS_UNREADABLE = "FSB could not read all of this vault's status, so some of this tab may be out of date."

    fun wait(seconds: Long): String = "Too many tries · wait $seconds s"

    // Setup. The PIN is 6 digits (amendment 17), so there is no length to choose.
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

    /** count is null when the tab cannot count the vault's entries (VaultStatus.countUnknown). */
    fun resetBody(count: Int?): String =
        "FSB can't recover a forgotten PIN. Resetting deletes every login and card in this vault. Entries that will " +
            "be deleted from this phone: ${count ?: ALL_SAVED_ENTRIES}. If you exported a .kdbx file, you can import it afterwards."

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

    // Fingerprint unlock of the tab (amendment 18). Only a strong biometric counts, which on a Galaxy is a
    // fingerprint. The PIN stays the fallback.
    const val BIOMETRIC_SWITCH = "Unlock with fingerprint or face"
    const val BIOMETRIC_HELP = "Your PIN still works, and FSB still asks for it to change the PIN or export."
    const val BIOMETRIC_UNAVAILABLE = "Set up a fingerprint in Android settings to use this."
    const val BIOMETRIC_ENABLE_TITLE = "Turn on fingerprint unlock"
    const val BIOMETRIC_ENABLE_DETAIL = "Unlock this tab with your fingerprint. Your PIN still works."
    const val BIOMETRIC_ON = "Fingerprint unlock is on"
    const val BIOMETRIC_OFF = "Fingerprint unlock is off"
    const val BIOMETRIC_NOT_ON = "Fingerprint unlock was not turned on."
    const val BIOMETRIC_UNLOCK = "Unlock with fingerprint"
    const val BIOMETRIC_UNLOCK_TITLE = "Unlock the vault"
    const val USE_PIN = "Use PIN"
    const val BIOMETRIC_CHANGED = "Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again."
    const val BIOMETRIC_NOT_NOW = "Fingerprint unlock is not available right now. Enter your PIN."

    // The one-time update of a vault not yet updated (D-04): its key moves to one the unlocked phone opens with no
    // fingerprint, behind one prompt. The new key needs a secure screen lock (A-03).
    const val UPDATE_TITLE = "Update the vault to work without a fingerprint"
    const val UPDATE_BODY = "One fingerprint now, then agents fill logins with no prompt, cards still ask on the " +
        "approval sheet, and this tab asks for no fingerprint once it is unlocked."
    const val UPDATE_BUTTON = "Update vault"
    const val UPDATE_CANCELLED = "Not updated. The tab offers the update again."
    const val NO_SCREEN_LOCK = "Set a screen lock (a PIN, pattern or password) in Android settings to use the vault."

    // A stored vault key in a form this version cannot read: a newer FSB's, or a damaged one (review IN-02). Nothing
    // opens it here, so there is no export to offer; a newer FSB may still read it, so no new vault is offered either.
    const val UNKNOWN_VERSION = "This version of FSB cannot read the vault on this phone, so its entries cannot be " +
        "shown, exported or filled. If a newer FSB saved it, update FSB on this phone. Otherwise Delete vault starts again."

    /** What the one-time update came to, in the tab's words. */
    fun updateResult(result: VaultRewrap.Result): String = when (result) {
        VaultRewrap.Result.Updated -> "Vault updated. It works without a fingerprint now."
        VaultRewrap.Result.NotPending -> "The vault is already updated."
        VaultRewrap.Result.NoScreenLock -> NO_SCREEN_LOCK
        VaultRewrap.Result.Refused -> "This phone refused the vault's new key, so the vault was not updated."
        VaultRewrap.Result.Failed -> "The vault could not be updated. Nothing changed."
    }

    /** count is null when the tab cannot count the vault's entries (VaultStatus.countUnknown). */
    fun deleteVaultBody(count: Int?): String =
        "Delete your vault? Entries that will be deleted from this phone: ${count ?: ALL_SAVED_ENTRIES}. Export a " +
            ".kdbx file first if you want to keep them."

    /** Where a delete confirm's count goes when the index cannot give one. */
    const val ALL_SAVED_ENTRIES = "all saved entries"

    const val LAST_BACKUP = "Last backup: "
    const val NO_BACKUP = "No backup yet"

    fun lastBackup(date: String): String = LAST_BACKUP + date

    // The backup nudge (amendment 14).
    const val BACKUP_NUDGE_TITLE = "Save a backup now"
    const val BACKUP_NUDGE_BODY = "FSB can't recover a forgotten PIN. Export your vault to a .kdbx file and keep it somewhere safe."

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

    // Logins and Cards (FSB's vault items).
    const val LOGINS = "Logins"
    const val CARDS = "Cards"
    const val SEARCH = "Search titles, usernames and apps"
    const val ADD_LOGIN = "Add login"
    const val EDIT_LOGIN = "Edit login"
    const val ADD_CARD = "Add card"
    const val EDIT_CARD = "Edit card"
    const val NO_LOGINS = "No saved logins yet. Add one here."
    const val NO_CARDS = "No saved cards yet. Add one here so FSB can offer it at checkout."
    const val NO_MATCH = "Nothing matches your search"
    const val SHOW_PASSWORD = "Show password"
    const val HIDE_PASSWORD = "Hide password"
    const val SHOW_CARD_NUMBER = "Show card number"
    const val HIDE_CARD_NUMBER = "Hide card number"

    /**
     * What accessibility hears for a shown value, in place of the value (B-CR-01): the label, never the secret, so no
     * accessibility service and no uiautomator dump reads it. TalkBack cannot read a shown value aloud.
     */
    const val PASSWORD_SHOWN = "Password shown"
    const val CARD_NUMBER_SHOWN = "Card number shown"
    const val CODE_SHOWN = "Security code shown"
    const val PASSPHRASE_SHOWN = "Passphrase shown"
    const val EDIT = "Edit"
    const val CARD = "Card"
    const val UNKNOWN_BRAND = "Unknown"
    const val LOGIN_SAVED = "Credential saved"
    const val LOGIN_UPDATED = "Credential updated"
    const val CARD_SAVED = "Payment method saved"
    const val CARD_UPDATED = "Payment method updated"
    const val SAVE_PROMPT = "Save to phone vault"
    const val LOGINS_COUNT = "Logins "
    const val CARDS_COUNT = "Cards "

    /** FSB's "•••• 4242 · Exp 08/2029": the last four, then the expiry (MM/YYYY, as the index keeps it). */
    fun cardLine(last4: String, expiry: String): String = listOfNotNull(
        last4.takeIf { it.isNotEmpty() }?.let { "•••• $it" },
        expiry.takeIf { it.isNotEmpty() }?.let { "Exp $it" },
    ).joinToString(" · ")

    // The login and card forms, in FSB's order and words, with the phone's app picker first.
    const val APP = "App"
    const val CHOOSE_APP = "Choose an app"
    const val ADD_APP = "Add an app"
    const val SEARCH_APPS = "Search apps"
    const val LOADING_APPS = "Loading apps."
    const val TITLE_FIELD = "Title (optional)"
    const val USERNAME_FIELD = "Username / Email"
    const val USERNAME_PLACEHOLDER = "user@example.com"
    const val PASSWORD_FIELD = "Password"
    const val PASSWORD_KEPT = "Leave blank to keep the saved password"
    const val GROUP = "Group"
    const val NOTES_FIELD = "Notes (optional)"
    const val SAVE = "Save"
    const val ENTER_SOMETHING = "Enter a password or another field"
    const val NICKNAME_FIELD = "Nickname (optional)"
    const val NICKNAME_HELP = "Shown in the card picker and saved-cards list."
    const val HOLDER_FIELD = "Cardholder Name"
    const val HOLDER_PLACEHOLDER = "Name on card"
    const val NUMBER_FIELD = "Card Number"
    const val NUMBER_PLACEHOLDER = "1234 5678 9012 3456"
    const val NUMBER_HELP = "Card brand is detected automatically as you type."
    const val MONTH_FIELD = "Expiry Month"
    const val MONTH_PLACEHOLDER = "Month"
    const val YEAR_FIELD = "Expiry Year"
    const val YEAR_PLACEHOLDER = "2029"
    const val CVV_FIELD = "Security code (optional)"
    const val CVV_PLACEHOLDER = "123"
    const val CVV_KEPT = "Leave blank to keep the saved code"
    const val SHOW_CODE = "Show security code"
    const val HIDE_CODE = "Hide security code"
    const val BILLING_NAME_FIELD = "Billing Name"
    const val BILLING_NAME_PLACEHOLDER = "Billing profile name"
    const val LINE1_FIELD = "Billing Address Line 1"
    const val LINE2_FIELD = "Billing Address Line 2 (optional)"
    const val LINE2_PLACEHOLDER = "Apt, suite, unit"
    const val CITY_FIELD = "City"
    const val STATE_FIELD = "State / Region"
    const val POSTAL_FIELD = "Postal Code"
    const val COUNTRY_FIELD = "Country"
    const val CARD_NOTE = "CVV and billing profile data are stored encrypted inside your local vault. Review local " +
        "device security before using this feature."
    const val SAVE_CARD = "Save Card"
    const val CARD_REQUIRED = "Enter the card number, expiry and cardholder name"
    const val BAD_CARD_NUMBER = "Invalid card number"
    const val BAD_EXPIRY = "Card is expired or expiry is invalid"
    const val BAD_CVV = "The security code must be 3 or 4 digits"

    /** The Lock screen PIN form's one rule (quick task 261216-tr0). */
    const val DEVICE_PIN_RULE = "Enter 4 to 16 digits."

    // The Lock screen PIN section and its form, debug builds only (quick task 261216-tr0, plan 2). The owner-facing
    // name is "Lock screen PIN" everywhere. The labels carry no digit; the rule above may.
    const val DEVICE_PIN_TITLE = "Lock screen PIN"
    /** Says when FSB types it: only with Settings' switch on (review 2B IN-03). */
    const val DEVICE_PIN_INTRO = "Debug only. When a protected session wakes your locked phone, FSB enters this PIN on " +
        "the lock screen itself, if Let the agent unlock with the saved PIN is on in Settings. Agents never see it, and " +
        "FSB on your computer hides it from agents after an export. If you change your phone’s PIN, change it here too."
    const val ADD_DEVICE_PIN = "Add lock screen PIN"
    const val CHANGE_DEVICE_PIN = "Change lock screen PIN"
    const val DEVICE_PIN_FIELD = "Your phone’s PIN"

    /** The form's second field: the same PIN again, so a typo is caught before FSB ever types it (review 2A WR-03). */
    const val DEVICE_PIN_AGAIN = "Enter it again"
    const val SHOW_DEVICE_PIN = "Show PIN"
    const val HIDE_DEVICE_PIN = "Hide PIN"

    /** What accessibility hears for a shown or typed Lock screen PIN, in place of the digits (B-CR-01). */
    const val DEVICE_PIN_SHOWN = "PIN shown"

    /** The entry's line when it is the one PIN FSB would type (DevicePinStatus.saved); Settings says Saved for the same. */
    const val DEVICE_PIN_SAVED_LINE = "Saved"

    /** The entry's line when FSB would not type it: it is not 4 to 16 digits, or more than one is saved. */
    const val DEVICE_PIN_NOT_USED = "Not used"
    const val DEVICE_PIN_SAVED = "Lock screen PIN saved"
    const val DEVICE_PIN_DELETED = "Lock screen PIN deleted"
    const val DEVICE_PIN_DELETE_BODY = "Delete the saved lock screen PIN? FSB stops unlocking the phone for the agent " +
        "until you add it again."
    const val DEVICE_PIN_MANY = "More than one lock screen PIN is saved, so FSB uses none. Delete the extra ones."

    // Review 2B WR-05, IN-04, 2A IN-05: what the section says beside the entry, from the same answer Settings words
    // (DevicePinStatus), so the two agree. None names a digit but the rule's lengths.
    const val DEVICE_PIN_UNUSABLE = "FSB can’t use this PIN. Change it to 4 to 16 digits."
    const val DEVICE_PIN_TRIPPED = "Auto-unlock is off after a failed unlock. Check the PIN saved here matches your " +
        "lock screen PIN, then save it again."
    const val DEVICE_PIN_SWITCH_OFF = "Not in use while Let the agent unlock with the saved PIN is off in Settings."
    const val DEVICE_PIN_NOT_IN_USE = "Not in use yet. To use it, save it again with Change lock screen PIN."

    /** Why there is no Add while a PIN is saved (review 2B IN-04). */
    const val DEVICE_PIN_ONE = "FSB keeps one lock screen PIN, so Add is hidden while one is saved. To use a different " +
        "PIN, change this one."

    /** An Add that found a PIN already saved, as an index not yet rebuilt can let happen (review 2B IN-04). */
    const val DEVICE_PIN_EXISTS = "A lock screen PIN is already saved. To use a different one, change it."

    /**
     * The section's line for one reason FSB will not type the PIN, and whether it is a warning; null for NoPin, which
     * the Add button already answers.
     */
    fun devicePinLine(block: DevicePinBlock): Pair<String, Boolean>? = when (block) {
        DevicePinBlock.Tripped -> DEVICE_PIN_TRIPPED to true
        DevicePinBlock.SwitchOff -> DEVICE_PIN_SWITCH_OFF to false
        DevicePinBlock.Many -> DEVICE_PIN_MANY to true
        DevicePinBlock.Unusable -> DEVICE_PIN_UNUSABLE to true
        DevicePinBlock.NoPin -> null
        DevicePinBlock.NotInUse -> DEVICE_PIN_NOT_IN_USE to true
    }

    // After a failed unlock (quick task 261216-tr0, review 2 fix pass 1, D3): a save turns auto-unlock back on only for
    // a different PIN. The same one, or one FSB cannot compare, asks first. None of these names a digit.
    const val DEVICE_PIN_FAILED_BEFORE = "This is the PIN that failed to unlock your phone last time, so auto-unlock " +
        "stays off. Check it matches your lock screen PIN before you use it again."
    const val DEVICE_PIN_CANNOT_TELL = "Auto-unlock is off after a failed unlock, and FSB can’t tell whether this is " +
        "the PIN that failed. Check it matches your lock screen PIN before you use it."
    const val USE_DEVICE_PIN_ANYWAY = "Use it anyway"
    const val DEVICE_PIN_IN_USE = "Auto-unlock will use the saved lock screen PIN again"
    const val DEVICE_PIN_STILL_OFF = "Auto-unlock is still off. Check that Let the agent unlock with the saved PIN is " +
        "on in Settings, then save the PIN again."

    fun numberKept(last4: String): String = "Saved number ends in $last4. Leave blank to keep it."

    // Groups agents can use.
    const val GROUPS = "Groups agents can use"
    const val GROUPS_HELP = "Agents list and fill only the logins and cards in the groups you tick. You can change " +
        "this later on this page."
    const val TOP_LEVEL = "Not in a group"
    const val UNNAMED_GROUP = "Unnamed group"
    const val GROUPS_SAVED = "Groups saved"
    const val TOO_MANY_GROUPS_OFF = "FSB can't keep this many groups turned off. Turn fewer off, then try again."
    const val LOAD_GROUPS = "Load groups"
    const val LOAD_GROUPS_BODY =
        "FSB reads this vault's groups from its file once, and a vault not yet updated asks for one fingerprint to do it."
    const val LOAD_GROUPS_PROMPT = "Read the vault's groups"

    fun groupEntries(count: Int): String = "Entries: $count"

    // Import a KeePass database (D-06), in FSB's words from the import modal, with app where FSB says site or website.
    const val IMPORT_HEADING = "Import a KeePass database"
    const val IMPORT_KDBX = "Import .kdbx"
    const val DATABASE_PASSWORD = "Database password"
    const val KEY_FILE = "Key file (optional)"
    const val CHOOSE_KEY_FILE = "Choose key file"
    const val REMOVE_KEY_FILE = "Remove key file"
    const val KEY_FILE_HELP = "Only if you use one with this database."
    const val OPEN = "Open"
    const val IMPORT_IT = "Import"
    const val CONTINUE = "Continue"
    const val OPENING = "Opening the database..."
    const val READING = "Reading the database..."
    const val IMPORTING = "Importing..."
    const val IMPORT_PROMPT = "Import into phone vault"
    const val IMPORT_AGENTS_SEE = "Agents can see the title, app and username of every login you import."
    const val TOP_LEVEL_MERGE = "Not in a group, here or in your vault"
    const val SLOW_CANCEL = "Cancel stops waiting. The phone still finishes the work in the background, then discards it."
    const val MODE_MERGE = "Merge into your vault"
    const val MODE_MERGE_HELP = "Keeps your entries. Where both hold an entry, FSB keeps the newer copy and the older one in its history."
    const val MODE_REPLACE = "Replace your vault"
    const val MODE_REPLACE_HELP = "Deletes the entries in your vault, then brings in the file's."
    const val REPLACE_TITLE = "Replace vault"
    const val REPLACE_CONFIRM = "Replace"
    const val SUGGESTED_APPS = "Apps for entries without one"
    const val SUGGESTED_HELP = "Tick an app to let FSB fill that entry in it."
    const val UNTITLED = "Untitled entry"

    /** The over-budget question (binding answer 2): the estimate in whole minutes, rounded up. */
    fun slowOpen(minutes: Long): String = "Opening this database will take about $minutes minutes on this phone."

    /** FSB's importCounts, without its one-time codes clause: the phone does not keep them. */
    fun importCounts(logins: Int, cards: Int): String = "Logins: $logins. Cards: $cards."

    fun importOther(count: Int): String = "Other entries, such as notes: $count. FSB keeps them and never fills them."

    fun importExisting(count: Int): String =
        "Already in your vault: $count. FSB keeps the newer copy of each, and the older one in its history."

    /** FSB's importNoWebsite, in phone words. */
    fun importNoApp(count: Int): String = "Without an app: $count. FSB fills them once you choose one."

    fun importHidden(count: Int): String =
        "Hidden from browser extensions in KeePassXC: $count. FSB never lists or fills them."

    fun importBinSkipped(count: Int): String = "In the Recycle Bin: $count. FSB leaves them out."

    /** What agents could use once the import is done, with the groups ticked now (checker W5). */
    fun usableAfter(logins: Int, cards: Int): String = "After this import, agents can use $logins logins and $cards cards."

    /** FSB's turnsOnBoth, turnsOnLogin and turnsOnCards, with the phone's switch names. */
    fun turnsOn(logins: Boolean, cards: Boolean): String = when {
        logins && cards -> "Importing turns on \"$SWITCH_LOGINS\" and \"$SWITCH_CARDS\"."
        logins -> "Importing turns on \"$SWITCH_LOGINS\"."
        else -> "Importing turns on \"$SWITCH_CARDS\"."
    }

    /** One app suggestion: the entry's title, then the app it would fill in. */
    fun suggestion(title: String, app: String): String = "$title: $app"

    /** Replace's confirm (checker W3), in deleteVaultBody's style; the earlier vault's entries stay to be moved. */
    fun replaceBody(count: Int, legacy: Boolean): String =
        "Replace your vault? Entries that will be deleted from this phone: $count." +
            if (legacy) " Saved entries from the earlier vault stay, ready to move." else ""

    fun importDone(added: Int, updated: Int, unchanged: Int): String =
        "Import done. Added: $added. Updated: $updated. Unchanged: $unchanged."

    // FSB's open refusals (openErrorCopy), mapped from VaultUnreadable's reasons.
    const val BAD_KEY = "Wrong password or key file. Databases that need a YubiKey can't be opened in FSB."
    const val BAD_KEY_FILE = "That key file can't be read."
    const val NOT_KDBX = "This file is not a KeePass database."
    const val TWOFISH = "This database uses Twofish encryption, which FSB can't open. In KeePassXC, switch it to AES-256 or " +
        "ChaCha20, save, and try again."
    const val UNSUPPORTED = "This database uses settings FSB can't read. In KeePassXC, save it with the default " +
        "encryption settings, then try again."
    const val KDF_LIMITS = "This database's key settings need more memory or time than FSB allows. In KeePassXC, lower " +
        "them under Database Settings, then try again."
    const val DAMAGED = "This database is damaged, so FSB can't read it."
    const val TOO_MANY_ITEMS = "This file holds more entries or groups than FSB can import."

    fun kdfLanes(max: Long): String = "This database asks for more threads (Parallelism) than FSB allows. In KeePassXC, " +
        "set Parallelism to $max or fewer under Database Settings, then try again."

    fun tooLarge(megabytes: Long): String = "This file is too large. FSB imports files up to $megabytes MB."

    /**
     * FSB's openErrorCopy for a file that did not open: reason is a VaultUnreadable reason, "too_many_items" or
     * "failed". twofish says the header named Twofish, which the cipher refusal alone does not.
     */
    fun openFailure(reason: String?, twofish: Boolean): String = when (reason) {
        "bad_key" -> BAD_KEY
        "key_file" -> BAD_KEY_FILE
        "not_kdbx" -> NOT_KDBX
        "cipher" -> if (twofish) TWOFISH else UNSUPPORTED
        "kdf_limits" -> KDF_LIMITS
        "kdf_lanes" -> kdfLanes(16)
        "too_large" -> tooLarge(25)
        "corrupt" -> DAMAGED
        "too_many_items" -> TOO_MANY_ITEMS
        "version", "kdf", "argon2_version", "unexpected_header" -> UNSUPPORTED
        else -> FAILED
    }

    // Export your vault (D-07), in FSB's words from the export modal.
    const val EXPORT_KDBX = "Export .kdbx"
    const val EXPORT_TITLE = "Export your vault"
    const val EXPORT_INTRO = "Creates a .kdbx file that KeePassXC and other KeePass apps can open. Anyone with the " +
        "file and its password can read every login and card in it."
    const val FILE_PASSWORD = "File password"
    const val USE_GENERATED = "Use a generated password"
    const val SUGGEST_ANOTHER = "Suggest another"
    const val TYPE_EXACTLY = "Type it exactly as shown, dashes included."
    const val WRITE_IT_DOWN = "Write it down or keep it in another password manager. FSB does not keep it and cannot " +
        "show it again."
    const val SAVED_IT = "I have saved this password"
    const val USE_OWN = "Use my own password"
    const val CONFIRM_PASSWORD = "Confirm password"
    const val OWN_HELP = "At least 14 characters. Don't reuse your PIN."
    const val EXPORT_DELETIONS = "Deleted items are not marked as deleted in the file. Merging it into a KeePassXC " +
        "database adds and updates entries; it never removes any."
    const val EXPORT_PIN = "Enter your PIN to export"
    const val EXPORT = "Export"
    const val EXPORTING = "Exporting..."
    const val EXPORT_PROMPT = "Export from phone vault"
    const val EXPORT_SAVE_FIRST = "Save the password first, then tick the box."
    const val PASSWORDS_DIFFER = "The passwords do not match"

    fun passwordTooShort(count: Int): String = "Use at least $count characters"

    /** FSB's exportDone, without "your downloads": the system picker chose the folder. */
    fun exportDone(file: String, count: Int): String = "Saved $file. Entries in it: $count."

    // The earlier vault's entries, moved here from VaultActivity, which quick task 261216-pn6 removed on 2026-12-16.
    const val LEGACY_LOST_BODY =
        "A new fingerprint enrollment locked them on this phone, so they cannot be read. They stay where they were."
    const val MOVE_BODY =
        "Each saved entry asks for your fingerprint once to read it, and a vault not yet updated asks once more to " +
            "save them. Until then the agent cannot use them."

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
     * After the vault's key is gone (4ct WR-04): the panel and its confirm, moved from VaultActivity, which quick task
     * 261216-pn6 removed on 2026-12-16. PANEL_TITLE is for a vault not yet updated, whose key a new fingerprint
     * enrollment invalidates, or a removed screen lock takes (review 2 WR-01); PANEL_TITLE_LOST for an updated one, whose key Android 12 to 14 delete with the screen
     * lock (A-05). The panel may point to importing an earlier export (binding answer 6), never to exporting: the
     * locked file cannot be read. Nothing else goes here.
     */
    object Recovery {
        const val PANEL_TITLE = "A new fingerprint enrollment or a removed screen lock locked the vault on this phone. " +
            "Its saved entries cannot be opened here."
        const val PANEL_TITLE_LOST = "The vault's key is no longer on this phone, for example after its screen lock " +
            "was removed. Its saved entries cannot be opened here."
        const val PANEL_BODY = "Start a new vault to save entries again, then import a .kdbx file you exported earlier, if " +
            "you have one. The saved entries in the locked vault are deleted."
        const val START = "Start a new vault"
        const val NEW_VAULT_TITLE = "Start a new vault?"
        const val NEW_VAULT_BODY = "The saved entries in the locked vault will be deleted from this phone. This cannot be undone."
        const val NEW_VAULT_CONFIRM = "Delete and start new"
        const val STARTED = "A new, empty vault is ready."
        const val START_FAILED = "The new vault could not be started. Try again."
    }
}
