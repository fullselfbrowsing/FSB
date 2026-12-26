package com.fullselfbrowsing.phone.shell

import androidx.annotation.StringRes
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.UnlockLine
import com.fullselfbrowsing.phone.vault.VaultRewrap

/** What an operation on the vault was going to do, and the sentence for when it did not. */
internal enum class VaultAct(@StringRes val not: Int) {
    Show(R.string.vault_not_shown),
    Open(R.string.vault_not_opened),
    Delete(R.string.vault_not_deleted),
    Change(R.string.vault_not_changed),
    Save(R.string.vault_not_saved_op),
    Update(R.string.vault_not_updated),
    Move(R.string.vault_not_moved),
    Import(R.string.vault_not_imported),
    Export(R.string.vault_not_exported),
}

/**
 * Every string the Vault tab shows. FSB's own words (extension/ui/vault-page.js COPY, and control_panel.html's vault
 * section, at 83b9b3ba) are kept word for word wherever they read true on the phone; where FSB says browser, site or
 * website and that would be false here, the phone says phone or app (binding answer 4). Counts are filled in by the
 * small functions, as FSB fills $COUNT$.
 */
internal object VaultCopy {
    /** Why an operation did not run, then what did not happen: "The screen closed. Nothing was saved." */
    fun stopped(@StringRes why: Int, act: VaultAct): String = sentences(words(why), words(act.not))

    // The header. CARD_TITLE is the vault's name on the tab's prompts.
    val TITLE: String get() = words(R.string.vault_title)
    val INTRO: String get() = words(R.string.vault_intro)
    val CARD_TITLE: String get() = words(R.string.vault_card_title)
    val CHECKING: String get() = words(R.string.vault_checking)
    val NOT_SET_UP: String get() = words(R.string.vault_not_set_up)

    /** What a screen reader hears for the header's lock. */
    val IS_LOCKED: String get() = words(R.string.vault_is_locked)
    val IS_UNLOCKED: String get() = words(R.string.vault_is_unlocked)
    val STATUS_UNREADABLE: String get() = words(R.string.vault_status_unreadable)

    fun wait(seconds: Long): String = words(R.string.vault_wait, seconds)

    // Setup. The PIN is 6 digits (amendment 17), so there is no length to choose.
    val ENTER_PIN: String get() = words(R.string.vault_enter_pin)
    val CONFIRM_PIN: String get() = words(R.string.vault_confirm_pin)
    val SETUP_RECOVER: String get() = words(R.string.vault_setup_recover)
    val SETUP_EXISTING: String get() = words(R.string.vault_setup_existing)
    val SET_UP: String get() = words(R.string.vault_set_up)
    val CREATING: String get() = words(R.string.vault_creating)
    val VAULT_CREATED: String get() = words(R.string.vault_vault_created)
    val PINS_DIFFER: String get() = words(R.string.vault_pins_differ)

    fun allDigits(count: Int): String = words(R.string.vault_all_digits, count)

    // Locked.
    val UNLOCK_LABEL: String get() = words(R.string.vault_unlock_label)
    val LOCKED_HELPER: String get() = words(R.string.vault_locked_helper)
    val UNLOCK: String get() = words(R.string.vault_unlock)
    val UNLOCKING: String get() = words(R.string.vault_unlocking)
    val VAULT_UNLOCKED: String get() = words(R.string.vault_vault_unlocked)
    val FORGOT: String get() = words(R.string.vault_forgot)

    /** What a screen reader hears for one box of a PIN. */
    fun digitOf(digit: Int, of: Int): String = words(R.string.vault_digit_of, digit, of)

    fun wrongPin(count: Int): String = words(R.string.vault_wrong_pin, count)

    // Forgot PIN.
    val RESET_TITLE: String get() = words(R.string.vault_reset_title)
    val RESET_CONFIRM: String get() = words(R.string.vault_reset_confirm)
    val VAULT_RESET: String get() = words(R.string.vault_vault_reset)

    /** count is null when the tab cannot count the vault's entries (VaultStatus.countUnknown). */
    fun resetBody(count: Int?): String =
        words(R.string.vault_reset_body, count ?: ALL_SAVED_ENTRIES)

    // Unlocked.
    val LOCK: String get() = words(R.string.vault_lock)
    val VAULT_LOCKED: String get() = words(R.string.vault_vault_locked)
    val CHANGE_PIN: String get() = words(R.string.vault_change_pin)
    val CURRENT_PIN: String get() = words(R.string.vault_current_pin)
    val NEW_PIN: String get() = words(R.string.vault_new_pin)
    val PIN_CHANGED: String get() = words(R.string.vault_pin_changed)
    val DELETE_VAULT: String get() = words(R.string.vault_delete_vault)
    val VAULT_DELETED: String get() = words(R.string.vault_vault_deleted)

    // Fingerprint unlock of the tab (amendment 18). Only a strong biometric counts, which on a Galaxy is a
    // fingerprint. The PIN stays the fallback.
    val BIOMETRIC_SWITCH: String get() = words(R.string.vault_biometric_switch)
    val BIOMETRIC_HELP: String get() = words(R.string.vault_biometric_help)
    val BIOMETRIC_UNAVAILABLE: String get() = words(R.string.vault_biometric_unavailable)
    val BIOMETRIC_ENABLE_TITLE: String get() = words(R.string.vault_biometric_enable_title)
    val BIOMETRIC_ENABLE_DETAIL: String get() = words(R.string.vault_biometric_enable_detail)
    val BIOMETRIC_ON: String get() = words(R.string.vault_biometric_on)
    val BIOMETRIC_OFF: String get() = words(R.string.vault_biometric_off)
    val BIOMETRIC_NOT_ON: String get() = words(R.string.vault_biometric_not_on)
    val BIOMETRIC_UNLOCK: String get() = words(R.string.vault_biometric_unlock)
    val BIOMETRIC_UNLOCK_TITLE: String get() = words(R.string.vault_biometric_unlock_title)
    val USE_PIN: String get() = words(R.string.vault_use_pin)
    val BIOMETRIC_CHANGED: String get() = words(R.string.vault_biometric_changed)
    val BIOMETRIC_NOT_NOW: String get() = words(R.string.vault_biometric_not_now)

    // The one-time update of a vault not yet updated (D-04): its key moves to one the unlocked phone opens with no
    // fingerprint, behind one prompt. The new key needs a secure screen lock (A-03).
    val UPDATE_TITLE: String get() = words(R.string.vault_update_title)
    val UPDATE_BODY: String get() = words(R.string.vault_update_body)
    val UPDATE_BUTTON: String get() = words(R.string.vault_update_button)
    val UPDATE_CANCELLED: String get() = words(R.string.vault_update_cancelled)
    val NO_SCREEN_LOCK: String get() = words(R.string.vault_no_screen_lock)

    // A stored vault key in a form this version cannot read: a newer FSB's, or a damaged one (review IN-02). Nothing
    // opens it here, so there is no export to offer; a newer FSB may still read it, so no new vault is offered either.
    val UNKNOWN_VERSION: String get() = words(R.string.vault_unknown_version)

    /** What the one-time update came to, in the tab's words. */
    fun updateResult(result: VaultRewrap.Result): String = when (result) {
        VaultRewrap.Result.Updated -> words(R.string.vault_update_done)
        VaultRewrap.Result.NotPending -> words(R.string.vault_update_not_pending)
        VaultRewrap.Result.NoScreenLock -> NO_SCREEN_LOCK
        VaultRewrap.Result.Refused -> words(R.string.vault_update_refused)
        VaultRewrap.Result.Failed -> words(R.string.vault_update_failed)
    }

    /** count is null when the tab cannot count the vault's entries (VaultStatus.countUnknown). */
    fun deleteVaultBody(count: Int?): String =
        words(R.string.vault_delete_body, count ?: ALL_SAVED_ENTRIES)

    /** Where a delete confirm's count goes when the index cannot give one. */
    val ALL_SAVED_ENTRIES: String get() = words(R.string.vault_all_saved_entries)

    val NO_BACKUP: String get() = words(R.string.vault_no_backup)

    fun lastBackup(date: String): String = words(R.string.vault_last_backup, date)

    // The backup nudge (amendment 14).
    val BACKUP_NUDGE_TITLE: String get() = words(R.string.vault_backup_nudge_title)
    val BACKUP_NUDGE_BODY: String get() = words(R.string.vault_backup_nudge_body)

    // What agents see, and the owner's two switches.
    val AGENTS_TITLE: String get() = words(R.string.vault_agents_title)
    val AGENTS_SUBTITLE: String get() = words(R.string.vault_agents_subtitle)
    val AGENTS_SEE: String get() = words(R.string.vault_agents_see)
    val AGENTS_NEVER: String get() = words(R.string.vault_agents_never)
    val SWITCH_LOGINS: String get() = words(R.string.vault_switch_logins)
    val SWITCH_CARDS: String get() = words(R.string.vault_switch_cards)

    // The third switch: FSB may type the saved lock screen PIN on the phone's own lock screen. Its line says why not.
    val SWITCH_UNLOCK: String get() = words(R.string.vault_switch_unlock)
    val UNLOCK_PLAIN: String get() = words(R.string.vault_unlock_plain)
    val UNLOCK_MANY: String get() = words(R.string.vault_unlock_many)
    val UNLOCK_UNUSABLE: String get() = words(R.string.vault_unlock_unusable)
    val UNLOCK_FAILED: String get() = words(R.string.vault_unlock_failed)

    // What comes before the PIN when Settings sent the owner here to turn waking on (quick task 261223-30e).
    val WAKE_SET_UP: String get() = words(R.string.vault_wake_set_up)
    val WAKE_UNLOCK: String get() = words(R.string.vault_wake_unlock)

    fun unlockLine(line: UnlockLine): String = when (line) {
        UnlockLine.Plain -> UNLOCK_PLAIN
        UnlockLine.Many -> UNLOCK_MANY
        UnlockLine.Unusable -> UNLOCK_UNUSABLE
        UnlockLine.Failed -> UNLOCK_FAILED
    }

    // The saved entries.
    val ITEMS: String get() = words(R.string.vault_items)
    val SHOW_MORE: String get() = words(R.string.vault_show_more)
    val NO_USERNAME: String get() = words(R.string.vault_no_username)
    val NO_APP: String get() = words(R.string.vault_no_app)
    val REMOVE: String get() = words(R.string.common_delete)
    val DELETE_PROMPT: String get() = words(R.string.vault_delete_prompt)
    val LOGIN_DELETED: String get() = words(R.string.vault_login_deleted)
    val CARD_DELETED: String get() = words(R.string.vault_card_deleted)
    val CARD_DELETE_BODY: String get() = words(R.string.vault_card_delete_body)

    fun loginDeleteBody(title: String): String = words(R.string.vault_login_delete_body, title)

    // Logins and Cards (FSB's vault items).
    val LOGINS: String get() = words(R.string.vault_logins)
    val CARDS: String get() = words(R.string.vault_cards)
    val SEARCH: String get() = words(R.string.vault_search)
    val ADD_LOGIN: String get() = words(R.string.vault_add_login)
    val EDIT_LOGIN: String get() = words(R.string.vault_edit_login)
    val ADD_CARD: String get() = words(R.string.vault_add_card)
    val EDIT_CARD: String get() = words(R.string.vault_edit_card)
    val NO_LOGINS: String get() = words(R.string.vault_no_logins)
    val NO_CARDS: String get() = words(R.string.vault_no_cards)
    val NO_MATCH: String get() = words(R.string.vault_no_match)
    val SHOW_PASSWORD: String get() = words(R.string.vault_show_password)
    val HIDE_PASSWORD: String get() = words(R.string.vault_hide_password)
    val SHOW_CARD_NUMBER: String get() = words(R.string.vault_show_card_number)
    val HIDE_CARD_NUMBER: String get() = words(R.string.vault_hide_card_number)

    /**
     * What accessibility hears for a shown value, in place of the value (B-CR-01): the label, never the secret, so no
     * accessibility service and no uiautomator dump reads it. TalkBack cannot read a shown value aloud.
     */
    val PASSWORD_SHOWN: String get() = words(R.string.vault_password_shown)
    val CARD_NUMBER_SHOWN: String get() = words(R.string.vault_card_number_shown)
    val CODE_SHOWN: String get() = words(R.string.vault_code_shown)
    val PASSPHRASE_SHOWN: String get() = words(R.string.vault_passphrase_shown)
    val EDIT: String get() = words(R.string.vault_edit)
    val CARD: String get() = words(R.string.vault_card)
    val UNKNOWN_BRAND: String get() = words(R.string.vault_unknown_brand)
    val LOGIN_SAVED: String get() = words(R.string.vault_login_saved)
    val LOGIN_UPDATED: String get() = words(R.string.vault_login_updated)
    val CARD_SAVED: String get() = words(R.string.vault_card_saved)
    val CARD_UPDATED: String get() = words(R.string.vault_card_updated)
    val SAVE_PROMPT: String get() = words(R.string.vault_save_prompt)
    fun loginsCount(n: Int): String = words(R.string.vault_logins_count, n)
    fun cardsCount(n: Int): String = words(R.string.vault_cards_count, n)

    /** A card by its last four digits. */
    fun lastFour(last4: String): String = leftToRight("•••• $last4")

    /** FSB's "•••• 4242 · Exp 08/2029": the last four, then the expiry (MM/YYYY, as the index keeps it). */
    fun cardLine(last4: String, expiry: String): String = listOfNotNull(
        last4.takeIf { it.isNotEmpty() }?.let(::lastFour),
        expiry.takeIf { it.isNotEmpty() }?.let { words(R.string.vault_expires, it) },
    ).joinToString(" · ")

    // The login and card forms, in FSB's order and words, with the phone's app picker first.
    val APP: String get() = words(R.string.vault_app)
    val CHOOSE_APP: String get() = words(R.string.vault_choose_app)
    val ADD_APP: String get() = words(R.string.vault_add_app)
    val SEARCH_APPS: String get() = words(R.string.vault_search_apps)
    val LOADING_APPS: String get() = words(R.string.vault_loading_apps)
    val TITLE_FIELD: String get() = words(R.string.vault_title_field)
    val USERNAME_FIELD: String get() = words(R.string.vault_username_field)
    const val USERNAME_PLACEHOLDER = "user@example.com"
    val PASSWORD_FIELD: String get() = words(R.string.vault_password_field)
    val PASSWORD_KEPT: String get() = words(R.string.vault_password_kept)
    val NOTES_FIELD: String get() = words(R.string.vault_notes_field)
    val SAVE: String get() = words(R.string.vault_save)
    val ENTER_SOMETHING: String get() = words(R.string.vault_enter_something)
    val NICKNAME_FIELD: String get() = words(R.string.vault_nickname_field)
    val NICKNAME_HELP: String get() = words(R.string.vault_nickname_help)
    val HOLDER_FIELD: String get() = words(R.string.vault_holder_field)
    val HOLDER_PLACEHOLDER: String get() = words(R.string.vault_holder_placeholder)
    val NUMBER_FIELD: String get() = words(R.string.vault_number_field)
    const val NUMBER_PLACEHOLDER = "1234 5678 9012 3456"
    val MONTH_FIELD: String get() = words(R.string.vault_month_field)
    val MONTH_PLACEHOLDER: String get() = words(R.string.vault_month_placeholder)
    val YEAR_FIELD: String get() = words(R.string.vault_year_field)
    const val YEAR_PLACEHOLDER = "2029"
    val CVV_FIELD: String get() = words(R.string.vault_cvv_field)

    /** American Express prints a code of four digits, on the front. */
    val CVV_FIELD_FOUR: String get() = words(R.string.vault_cvv_field_four)
    const val CVV_PLACEHOLDER = "123"
    const val CVV_PLACEHOLDER_FOUR = "1234"
    val CVV_KEPT: String get() = words(R.string.vault_cvv_kept)
    val SHOW_CODE: String get() = words(R.string.vault_show_code)
    val HIDE_CODE: String get() = words(R.string.vault_hide_code)
    val BILLING_NAME_FIELD: String get() = words(R.string.vault_billing_name_field)
    val BILLING_NAME_PLACEHOLDER: String get() = words(R.string.vault_billing_name_placeholder)
    val LINE1_FIELD: String get() = words(R.string.vault_line1_field)
    val LINE2_FIELD: String get() = words(R.string.vault_line2_field)
    val LINE2_PLACEHOLDER: String get() = words(R.string.vault_line2_placeholder)
    val CITY_FIELD: String get() = words(R.string.vault_city_field)
    val STATE_FIELD: String get() = words(R.string.vault_state_field)
    val POSTAL_FIELD: String get() = words(R.string.vault_postal_field)
    val COUNTRY_FIELD: String get() = words(R.string.vault_country_field)
    val CARD_NOTE: String get() = words(R.string.vault_card_note)
    val SAVE_CARD: String get() = words(R.string.vault_save_card)
    val CARD_REQUIRED: String get() = words(R.string.vault_card_required)
    val BAD_CARD_NUMBER: String get() = words(R.string.vault_bad_card_number)
    val BAD_EXPIRY: String get() = words(R.string.vault_bad_expiry)
    val BAD_CVV: String get() = words(R.string.vault_bad_cvv)

    // Reading a card with the camera. The words between asterisks take the accent.
    val SCAN_CARD: String get() = words(R.string.vault_scan_card)
    val SCAN_AGAIN: String get() = words(R.string.vault_scan_again)
    val SCAN_FILLED: String get() = words(R.string.vault_scan_filled)
    val HERO_SCAN: String get() = words(R.string.vault_hero_scan)
    val SCAN_INTRO: String get() = words(R.string.vault_scan_intro)
    val SCAN_LOOKING: String get() = words(R.string.vault_scan_looking)
    val SCAN_STEADY: String get() = words(R.string.vault_scan_steady)
    val SCAN_HARD: String get() = words(R.string.vault_scan_hard)
    val SCAN_DONE: String get() = words(R.string.vault_scan_done)
    val SCAN_NUMBER: String get() = words(R.string.vault_scan_number)
    val SCAN_EXPIRY: String get() = words(R.string.vault_scan_expiry)
    val SCAN_NAME: String get() = words(R.string.vault_scan_name)
    val CAMERA_VIEW: String get() = words(R.string.vault_camera_view)
    val LIGHT: String get() = words(R.string.vault_light)
    val TYPE_INSTEAD: String get() = words(R.string.vault_type_instead)

    // The lock screen PIN in the logins list, and its dialogs. The labels carry no digit; the rule may.
    val DEVICE_PIN_TITLE: String get() = words(R.string.vault_device_pin_title)
    val DEVICE_PIN_WHERE: String get() = words(R.string.vault_device_pin_where)
    val DEVICE_PIN_RULE: String get() = words(R.string.vault_device_pin_rule)
    val ENTER_DEVICE_PIN: String get() = words(R.string.vault_enter_device_pin)
    val ENTER_DEVICE_PIN_BODY: String get() = words(R.string.vault_enter_device_pin_body)
    val CHANGE_DEVICE_PIN: String get() = words(R.string.vault_change_device_pin)
    val DEVICE_PIN_FIELD: String get() = words(R.string.vault_device_pin_field)

    /** The form's second field: the same PIN again, so a typo is caught before FSB ever types it (review 2A WR-03). */
    val DEVICE_PIN_AGAIN: String get() = words(R.string.vault_device_pin_again)
    val SHOW_DEVICE_PIN: String get() = words(R.string.vault_show_device_pin)
    val HIDE_DEVICE_PIN: String get() = words(R.string.vault_hide_device_pin)

    /** What accessibility hears for a shown or typed Lock screen PIN, in place of the digits (B-CR-01). */
    val DEVICE_PIN_SHOWN: String get() = words(R.string.vault_device_pin_shown)
    val DEVICE_PIN_SAVED: String get() = words(R.string.vault_device_pin_saved)
    val DEVICE_PIN_DELETED: String get() = words(R.string.vault_device_pin_deleted)
    val DEVICE_PIN_DELETE_BODY: String get() = words(R.string.vault_device_pin_delete_body)

    /** An add that found a PIN already saved, as an index not yet rebuilt can let happen (review 2B IN-04). */
    val DEVICE_PIN_EXISTS: String get() = words(R.string.vault_device_pin_exists)

    // After a failed unlock (quick task 261216-tr0, review 2 fix pass 1, D3): the same PIN, or one FSB cannot compare,
    // asks before auto-unlock goes back on. None of these names a digit.
    val DEVICE_PIN_FAILED_BEFORE: String get() = words(R.string.vault_device_pin_failed_before)
    val DEVICE_PIN_CANNOT_TELL: String get() = words(R.string.vault_device_pin_cannot_tell)
    val USE_DEVICE_PIN_ANYWAY: String get() = words(R.string.vault_use_device_pin_anyway)
    val DEVICE_PIN_IN_USE: String get() = words(R.string.vault_device_pin_in_use)
    val DEVICE_PIN_STILL_OFF: String get() = words(R.string.vault_device_pin_still_off)

    fun numberKept(last4: String): String = words(R.string.vault_number_kept, last4)

    // Import a KeePass database (D-06), in FSB's words from the import modal, with app where FSB says site or website.
    val IMPORT_HEADING: String get() = words(R.string.vault_import_heading)
    val IMPORT_KDBX: String get() = words(R.string.vault_import_kdbx)
    val DATABASE_PASSWORD: String get() = words(R.string.vault_database_password)
    val KEY_FILE: String get() = words(R.string.vault_key_file)
    val CHOOSE_KEY_FILE: String get() = words(R.string.vault_choose_key_file)
    val REMOVE_KEY_FILE: String get() = words(R.string.vault_remove_key_file)
    val KEY_FILE_HELP: String get() = words(R.string.vault_key_file_help)
    val OPEN: String get() = words(R.string.vault_open)
    val IMPORT_IT: String get() = words(R.string.vault_import_it)
    val CONTINUE: String get() = words(R.string.vault_continue)
    val OPENING: String get() = words(R.string.vault_opening)
    val READING: String get() = words(R.string.vault_reading)
    val IMPORTING: String get() = words(R.string.vault_importing)
    val IMPORT_PROMPT: String get() = words(R.string.vault_import_prompt)
    val IMPORT_AGENTS_SEE: String get() = words(R.string.vault_import_agents_see)
    val SLOW_CANCEL: String get() = words(R.string.vault_slow_cancel)
    val MODE_MERGE: String get() = words(R.string.vault_mode_merge)
    val MODE_MERGE_HELP: String get() = words(R.string.vault_mode_merge_help)
    val MODE_REPLACE: String get() = words(R.string.vault_mode_replace)
    val MODE_REPLACE_HELP: String get() = words(R.string.vault_mode_replace_help)
    val REPLACE_TITLE: String get() = words(R.string.vault_replace_title)
    val REPLACE_CONFIRM: String get() = words(R.string.vault_replace_confirm)
    val SUGGESTED_APPS: String get() = words(R.string.vault_suggested_apps)
    val SUGGESTED_HELP: String get() = words(R.string.vault_suggested_help)
    val UNTITLED: String get() = words(R.string.vault_untitled)

    /** The over-budget question (binding answer 2): the estimate in whole minutes, rounded up. */
    fun slowOpen(minutes: Long): String = wordsFor(R.plurals.vault_slow_open, minutes)

    /** FSB's importCounts, without its one-time codes clause: the phone does not keep them. */
    fun importCounts(logins: Int, cards: Int): String = words(R.string.vault_import_counts, logins, cards)

    fun importOther(count: Int): String = words(R.string.vault_import_other, count)

    fun importExisting(count: Int): String =
        words(R.string.vault_import_existing, count)

    /** FSB's importNoWebsite, in phone words. */
    fun importNoApp(count: Int): String = words(R.string.vault_import_no_app, count)

    fun importHidden(count: Int): String =
        words(R.string.vault_import_hidden, count)

    fun importBinSkipped(count: Int): String = words(R.string.vault_import_bin, count)

    /** What agents could use once the import is done (checker W5). */
    fun usableAfter(logins: Int, cards: Int): String = words(R.string.vault_usable_after, logins, cards)

    /** FSB's turnsOnBoth, turnsOnLogin and turnsOnCards, with the phone's switch names. */
    fun turnsOn(logins: Boolean, cards: Boolean): String = when {
        logins && cards -> words(R.string.vault_turns_on_both, SWITCH_LOGINS, SWITCH_CARDS)
        logins -> words(R.string.vault_turns_on_one, SWITCH_LOGINS)
        else -> words(R.string.vault_turns_on_one, SWITCH_CARDS)
    }

    /** One app suggestion: the entry's title, then the app it would fill in. */
    fun suggestion(title: String, app: String): String = "$title: $app"

    /** Replace's confirm (checker W3), in deleteVaultBody's style; the earlier vault's entries stay to be moved. */
    fun replaceBody(count: Int, legacy: Boolean): String =
        words(R.string.vault_replace_body, count).let { if (legacy) sentences(it, words(R.string.vault_replace_legacy)) else it }

    fun importDone(added: Int, updated: Int, unchanged: Int): String =
        words(R.string.vault_import_done, added, updated, unchanged)

    // FSB's open refusals (openErrorCopy), mapped from VaultUnreadable's reasons.
    val BAD_KEY: String get() = words(R.string.vault_bad_key)
    val BAD_KEY_FILE: String get() = words(R.string.vault_bad_key_file)
    val NOT_KDBX: String get() = words(R.string.vault_not_kdbx)
    val TWOFISH: String get() = words(R.string.vault_twofish)
    val UNSUPPORTED: String get() = words(R.string.vault_unsupported)
    val KDF_LIMITS: String get() = words(R.string.vault_kdf_limits)
    val DAMAGED: String get() = words(R.string.vault_damaged)
    val TOO_MANY_ITEMS: String get() = words(R.string.vault_too_many_items)

    fun kdfLanes(max: Long): String = words(R.string.vault_kdf_lanes, max)

    fun tooLarge(megabytes: Long): String = words(R.string.vault_too_large, megabytes)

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
    val EXPORT_KDBX: String get() = words(R.string.vault_export_kdbx)
    val EXPORT_TITLE: String get() = words(R.string.vault_export_title)
    val EXPORT_INTRO: String get() = words(R.string.vault_export_intro)
    val FILE_PASSWORD: String get() = words(R.string.vault_file_password)
    val USE_GENERATED: String get() = words(R.string.vault_use_generated)
    val SUGGEST_ANOTHER: String get() = words(R.string.vault_suggest_another)
    val TYPE_EXACTLY: String get() = words(R.string.vault_type_exactly)
    val WRITE_IT_DOWN: String get() = words(R.string.vault_write_it_down)
    val SAVED_IT: String get() = words(R.string.vault_saved_it)
    val USE_OWN: String get() = words(R.string.vault_use_own)
    val CONFIRM_PASSWORD: String get() = words(R.string.vault_confirm_password)
    val OWN_HELP: String get() = words(R.string.vault_own_help)
    val EXPORT_DELETIONS: String get() = words(R.string.vault_export_deletions)
    val EXPORT_PIN: String get() = words(R.string.vault_export_pin)
    val EXPORT: String get() = words(R.string.vault_export)
    val EXPORTING: String get() = words(R.string.vault_exporting)
    val EXPORT_PROMPT: String get() = words(R.string.vault_export_prompt)
    val EXPORT_SAVE_FIRST: String get() = words(R.string.vault_export_save_first)
    val PASSWORDS_DIFFER: String get() = words(R.string.vault_passwords_differ)

    fun passwordTooShort(count: Int): String = words(R.string.vault_password_short, count)

    /** FSB's exportDone, without "your downloads": the system picker chose the folder. */
    fun exportDone(file: String, count: Int): String = words(R.string.vault_export_done, file, count)

    // The earlier vault's entries, moved here from VaultActivity, which quick task 261216-pn6 removed on 2026-12-16.
    val LEGACY_LOST_BODY: String get() = words(R.string.vault_legacy_lost_body)
    val MOVE_BODY: String get() = words(R.string.vault_move_body)

    fun legacyLost(count: Int): String = wordsFor(R.plurals.vault_legacy_lost, count)

    fun moveTitle(count: Int): String = wordsFor(R.plurals.vault_move_title, count)

    fun moveButton(count: Int): String = wordsFor(R.plurals.vault_move_button, count)

    // General results.
    val CONFLICT: String get() = words(R.string.vault_conflict)
    val GONE: String get() = words(R.string.vault_gone)
    val NOT_SAVED: String get() = words(R.string.vault_not_saved)
    val FAILED: String get() = words(R.string.vault_failed)
    val CANCEL: String get() = words(R.string.common_cancel)

    /**
     * After the vault's key is gone (4ct WR-04): the panel and its confirm, moved from VaultActivity, which quick task
     * 261216-pn6 removed on 2026-12-16. PANEL_TITLE is for a vault not yet updated, whose key a new fingerprint
     * enrollment invalidates, or a removed screen lock takes (review 2 WR-01); PANEL_TITLE_LOST for an updated one, whose key Android 12 to 14 delete with the screen
     * lock (A-05). The panel may point to importing an earlier export (binding answer 6), never to exporting: the
     * locked file cannot be read. Nothing else goes here.
     */
    object Recovery {
        val PANEL_TITLE: String get() = words(R.string.vault_recovery_panel_title)
        val PANEL_TITLE_LOST: String get() = words(R.string.vault_recovery_panel_title_lost)
        val PANEL_BODY: String get() = words(R.string.vault_recovery_panel_body)
        val START: String get() = words(R.string.vault_recovery_start)
        val NEW_VAULT_TITLE: String get() = words(R.string.vault_recovery_new_vault_title)
        val NEW_VAULT_BODY: String get() = words(R.string.vault_recovery_new_vault_body)
        val NEW_VAULT_CONFIRM: String get() = words(R.string.vault_recovery_new_vault_confirm)
        val STARTED: String get() = words(R.string.vault_recovery_started)
        val START_FAILED: String get() = words(R.string.vault_recovery_start_failed)
    }
}
