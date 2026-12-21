package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.vault.DevicePinBlock
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.DevicePinUse
import java.time.ZoneId
import java.util.Locale

/** How the terminal names a phone (`vendor/fsb/mcp/src/browser-routing.ts`): `android-` and the device id's start. */
private const val PHONE_KEY_PREFIX = "android-"

/** The terminal's name for a phone whose device id is missing, too long, or too short to tell two phones apart. */
private const val PHONE_KEY_LEGACY = "android-legacy"

/** The server's INSTALL_ID_MIN_LENGTH, and the first of its key lengths. */
private const val PHONE_KEY_ID_LENGTH = 8

/** The longest device id the server keys a phone by. */
private const val PHONE_KEY_MAX_ID = 128

/**
 * The Settings tab's words: group titles, labels, hints, confirms and toasts. Short, sentence case, no emoji. FSB's
 * control-panel wording where FSB has the same setting, phone wording otherwise. Each confirm says what is deleted
 * and what stays.
 */
internal object SettingsCopy {
    const val APPEARANCE = "Appearance"
    const val CONNECTION = "Connection"
    const val SESSIONS = "Sessions and storage"
    const val AGENT = "Agent and safety"
    const val PRIVACY = "Privacy and telemetry"
    const val DATA = "Data and about"

    /** The groups, in the order the tab shows them (D-01). */
    val GROUPS = listOf(APPEARANCE, CONNECTION, SESSIONS, AGENT, PRIVACY, DATA)

    // Appearance: the labels the tab had before.
    const val THEME = "Theme"
    const val HIGHLIGHTS = "Animated action highlights"
    const val RIPPLES = "Tap ripples"

    // Connection.
    const val LISTED_AS = "Listed on the terminal as"
    const val PAIRED_OVER = "Paired over"
    const val ADDRESS = "Address"
    const val BINDING_EXPIRES = "Binding expires"
    const val NO_PAIRING = "No pairing is stored on this phone."
    const val USB = "USB cable"
    const val WIFI = "Wi-Fi"
    const val RECONNECT = "Reconnect automatically"
    const val RECONNECT_HINT = "Off: after a drop, the phone waits until you tap Reconnect on Overview."
    const val UNPAIR = "Unpair this phone"
    const val UNPAIR_TITLE = "Unpair this phone?"
    const val UNPAIR_CONFIRM = "Unpair"
    const val UNPAIRED = "Phone unpaired"

    private const val UNPAIR_DISCONNECTS = "This phone forgets its pairing and disconnects from the terminal."
    private const val UNPAIR_NOT_CONNECTED = "This phone forgets its stored pairing. It is not connected to the terminal now."
    private const val UNPAIR_FSB_ON = "FSB stays on in Accessibility."
    private const val UNPAIR_FSB_OFF = "FSB stays off in Accessibility."
    private const val UNPAIR_KEEPS = "Your recordings, saved logins and app memory stay on this phone."
    private const val UNPAIR_AGAIN = "To use the agent again, scan a new code."
    private const val UNPAIR_AGAIN_FSB_OFF = "To use the agent again, turn FSB on and scan a new code."

    /**
     * The Unpair confirm, for the case it is in (D-04, review B-WR-03). Only with FSB on in Accessibility
     * ([serviceOn]) and the phone [bound] is there a connection to close; with FSB off, Unpair works on the stored
     * pairing alone, and FSB stays off. Every case names the terminal's forget command with the name the terminal
     * lists this phone under, since the terminal keeps the binding until it is told to forget it (answer 4).
     */
    fun unpairBody(name: String, serviceOn: Boolean, bound: Boolean): String = listOf(
        if (serviceOn && bound) UNPAIR_DISCONNECTS else UNPAIR_NOT_CONNECTED,
        if (serviceOn) UNPAIR_FSB_ON else UNPAIR_FSB_OFF,
        UNPAIR_KEEPS,
        if (serviceOn) UNPAIR_AGAIN else UNPAIR_AGAIN_FSB_OFF,
        "The terminal lists this phone as $name, or a longer form of it, until you run pair --phone --forget $name there.",
    ).joinToString(" ")

    // Sessions and storage.
    const val RECORD = "Record sessions"
    const val KEEP = "Keep recordings for"
    const val KEEP_HINT = "At most 30 sessions are kept."
    const val STORAGE = "Storage limit"

    /**
     * What the limit means against the other caps (review B-IN-09): "MB" here counts 1024 x 1024 bytes, and at most
     * 30 recordings of up to 16 MiB each are kept, so the largest limit is never reached.
     */
    const val STORAGE_HINT = "The oldest recordings go first. Sizes are in MiB. At most 30 recordings of up to 16 MiB " +
        "each are kept, so 512 MB is never reached."
    const val DELETE_ALL = "Delete all recordings"
    const val DELETE_ALL_TITLE = "Delete all recordings?"
    const val DELETE_ALL_BODY = "Every saved session and its screenshots are deleted from this phone. A session being " +
        "recorded right now, your pairing, saved logins and app memory stay. This cannot be undone."
    const val DELETE_ALL_CONFIRM = "Delete all"
    const val NOTHING_TO_DELETE = "Nothing to delete"
    const val DELETE_FAILED = "Could not delete the recordings"
    const val CLEAR_MEMORY = "Clear app memory"
    const val CLEAR_MEMORY_TITLE = "Clear app memory?"
    const val CLEAR_MEMORY_BODY = "The agent forgets what it learned about apps on this phone. Your recordings, pairing " +
        "and saved logins stay. This cannot be undone."
    const val CLEAR_MEMORY_CONFIRM = "Clear"
    const val MEMORY_CLEARED = "App memory cleared"

    /** Delete all recordings' outcome: how many saved sessions went. */
    fun deletedRecordings(n: Int): String = when {
        n < 0 -> DELETE_FAILED
        n == 0 -> NOTHING_TO_DELETE
        n == 1 -> "Deleted 1 saved session"
        else -> "Deleted $n saved sessions"
    }

    // Agent and safety.
    const val VOLUME = "Volume down ×3 kills the agent"
    const val VOLUME_HINT = "Kill Switch on Overview always works."
    const val VOLUME_HINT_NOTIFIED = "Kill Switch on Overview always works, and Kill in the notification works while " +
        "notifications stay on."
    const val VOLUME_HINT_UNNOTIFIED = "Kill Switch on Overview always works. Notifications are off, so the " +
        "notification shows no Kill."

    /**
     * Under the volume switch: what still stops the agent with the chord off. Kill Switch on Overview is there
     * whenever FSB runs. The notification's Kill exists only while FSB may post notifications and the Agent channel
     * is not blocked, so it is named only when [notificationShows] says so, and never promised (review B-WR-01).
     * Null, before the first read, names Kill Switch alone.
     */
    fun volumeHint(notificationShows: Boolean?): String = when (notificationShows) {
        true -> VOLUME_HINT_NOTIFIED
        false -> VOLUME_HINT_UNNOTIFIED
        null -> VOLUME_HINT
    }

    const val APPROVAL = "Approval timeout"

    /** No single wait is claimed: card payments and capabilities keep their own deadlines (amendment 17). */
    const val APPROVAL_HINT =
        "An action you do not approve in time is refused. Card payments and capabilities keep their own limits."
    const val SCREENSHOT = "Screenshot detail"
    const val SCREENSHOT_HINT = "Standard is up to 720 px on the short edge, Sharper up to 1080 px. Sharper costs " +
        "about twice the tokens on models that read high-resolution images."
    const val PRICE_AS = "Price as"
    const val EACH_AGENT_DEFAULT = "Each agent’s default model"
    const val PRICE_AS_HINT = "Applies to calls from now on."
    const val LOADING_MODELS = "Loading models."
    const val LOADING_PRICE_AS = "Loading"

    // Agent and safety: the Protected sessions block, in debug builds only (quick task 261216-j18, D-01).
    const val PROTECTED = "Protected sessions"
    const val WAKE = "Allow agent to wake phone"
    const val WAKE_HINT = "When a call needs the screen, FSB wakes the phone, waits 20 seconds for you to unlock it, " +
        "and locks it again when the agent finishes, after 60 seconds without a call, or when you touch the screen. " +
        "Off, a call on a locked phone stops the agent and removes its pairing."
    const val TEST_LOCK = "Test lock screen"
    const val TEST_LOCK_HINT = "After each wake, FSB shows its own lock screen, so a protected session can be tried " +
        "without your real lock. Saving with this on creates the test PIN."
    const val AUTO_LOGIN = "Enable Auto-Login"

    /** Chrome FSB's Auto-Login sentence, kept to FSB's own test lock screen and the test PIN (D-01). */
    const val AUTO_LOGIN_HINT = "When enabled, FSB will detect its test lock screen and sign in automatically using " +
        "the test PIN. It works only with Test lock screen on. It never fills your phone’s real lock screen."
    const val SHOW_PIN = "Show test PIN"
    const val TEST_PIN = "Test PIN"
    const val NO_PIN = "Save with Test lock screen on to create the test PIN."

    // Real lock-screen auto-unlock (quick task 261216-tr0), in debug builds only.
    const val AUTO_UNLOCK = "Let the agent unlock with the saved PIN"

    /** Phone wording: the lock screen PIN, never seen by the agent, and gated on Allow agent to wake phone (I-e). */
    const val AUTO_UNLOCK_HINT = "Debug only. When a protected session wakes a locked phone, " +
        "FSB enters your lock screen PIN on the lock screen itself. The agent never sees it. " +
        "It works only with Allow agent to wake phone on."

    // The Lock screen PIN's status row (revision R3): the PIN itself is saved in the Vault tab, never here.
    const val LOCK_PIN = "Lock screen PIN"
    const val LOCK_PIN_SAVED = "Saved"
    const val LOCK_PIN_NOT_SAVED = "Not saved"
    const val LOCK_PIN_ADD = "Add your lock screen PIN in the Vault tab."

    /**
     * The circuit breaker tripped: a submitted PIN did not unlock, so auto-unlock stays off until the owner saves the
     * Lock screen PIN in the Vault tab again. It asks for a check first, never for the same digits again (W2).
     */
    const val LOCK_PIN_DISABLED = "Turned off after a failed unlock. Check it matches your current lock screen PIN, " +
        "then save it in the Vault tab."

    /** The switch is off, so FSB keeps no copy of the PIN (review 2 fix pass 1, D2). */
    const val LOCK_PIN_OFF = "While this is off, FSB keeps no copy of the PIN that works while the phone is locked."

    // Review 2B WR-05, 2A IN-05: the Vault tab's entry says the same, in its own words (VaultCopy.devicePinLine).
    const val LOCK_PIN_MANY = "More than one lock screen PIN is in the Vault tab, so FSB uses none. Delete the extra " +
        "ones there."
    const val LOCK_PIN_UNUSABLE = "The lock screen PIN in the Vault tab isn’t 4 to 16 digits, so FSB can’t use it. " +
        "Change it there."
    const val LOCK_PIN_NOT_IN_USE = "Not in use yet. To use it, save it again in the Vault tab."
    const val LOCK_PIN_HINT = "Kept in the vault as an entry hidden from agents. While this is on, FSB also keeps one " +
        "encrypted copy on this phone that works while it is locked. Never sent to the agent or over the bridge."

    /**
     * Saved or Not saved (R3), from the same answer the Vault tab's entry shows (DevicePinStatus.saved): Saved when the
     * vault holds the one PIN FSB would type, as the tab's entry says Saved (review 2B WR-05). Whether FSB will type it
     * now is the line under it.
     */
    fun lockPinSaved(held: DevicePinHeld, use: DevicePinUse): Boolean = DevicePinStatus.saved(held, use.copy)

    /**
     * The status row's line under Saved or Not saved, and whether it is a warning: the first reason FSB will not type
     * the PIN (DevicePinStatus.blocks), the one the Vault tab's entry also shows. The breaker's line comes first,
     * whatever the copy and the switch say, so a failed unlock is never hidden behind Not saved (review 2A IN-02). Then,
     * with the switch off, that FSB keeps no copy; then what is wrong with the PIN in the Vault tab, or where to add
     * one; then that a saved PIN is not in use yet. on is the switch as saved, the one that keeps or drops the copy;
     * nothing when FSB will type it.
     */
    fun lockPinLine(held: DevicePinHeld, use: DevicePinUse, on: Boolean): Pair<String, Boolean>? =
        when (DevicePinStatus.blocks(held, use.copy(on = on)).firstOrNull()) {
            DevicePinBlock.Tripped -> LOCK_PIN_DISABLED to true
            DevicePinBlock.SwitchOff -> LOCK_PIN_OFF to false
            DevicePinBlock.Many -> LOCK_PIN_MANY to true
            DevicePinBlock.Unusable -> LOCK_PIN_UNUSABLE to true
            DevicePinBlock.NoPin -> LOCK_PIN_ADD to false
            DevicePinBlock.NotInUse -> LOCK_PIN_NOT_IN_USE to true
            null -> null
        }

    // Privacy and telemetry (quick task 261221-8yq): the extension's own labels, with the phone's words in the hints.
    const val USAGE_REPORTS = "Send anonymous usage data"
    const val USAGE_REPORTS_HINT = "Tokens used, MCP client name, active agent count. No screen content, app names, " +
        "prompts or typed text."
    const val FAILURE_REPORTS = "Share failure diagnostics"
    const val FAILURE_REPORTS_HINT = "Help us make FSB better by sharing counts of failed actions and their causes. These " +
        "reports exclude screen content, transcripts and tool inputs."
    const val FAILURE_REPORTS_OFF = "Disabled while usage reporting is off"
    const val INSTALL_ID = "Install ID"
    const val INSTALL_ID_HINT = "The random ID your usage data carries. You need it to ask for that data to be deleted. Tap to copy."
    const val INSTALL_ID_COPIED = "Install ID copied"
    const val POLICY = "Read full policy"
    const val NO_BROWSER = "This phone could not open that page."

    // Data and about.
    const val RESET_USAGE = "Reset usage metrics"
    const val RESET_TITLE = "Reset usage metrics?"
    const val RESET_BODY = "Token, cost and request counts on Overview go back to zero. Price as, recordings and app " +
        "memory stay. This cannot be undone."
    const val RESET_CONFIRM = "Reset"
    const val USAGE_RESET = "Usage metrics reset"
    const val NOTIFICATIONS = "Notifications"
    const val ACCESSIBILITY = "Accessibility settings"
    const val NO_SETTINGS_PAGE = "This phone could not open that settings page."

    const val CANCEL = "Cancel"

    /**
     * The name the terminal lists this phone under, as the server makes it (`browser-routing.ts`): `android-` and the
     * first 8 characters of the device id lowercased with everything but letters and digits dropped. A missing id,
     * one over 128 characters, or one with fewer than 8 such characters is `android-legacy`. On a collision the
     * server lengthens the name, which the Unpair confirm says.
     */
    fun terminalName(deviceId: String?): String {
        if (deviceId == null || deviceId.length > PHONE_KEY_MAX_ID) return PHONE_KEY_LEGACY
        val compact = deviceId.lowercase(Locale.ROOT).filter { it in 'a'..'z' || it in '0'..'9' }
        return if (compact.length < PHONE_KEY_ID_LENGTH) PHONE_KEY_LEGACY
            else PHONE_KEY_PREFIX + compact.take(PHONE_KEY_ID_LENGTH)
    }

    /** Wi-Fi for a dial to a private address over TLS, otherwise the USB cable, which a binding with no dial uses. */
    fun transport(dial: String?): String = if (dial?.let(PairingPayload::lanHost) != null) WIFI else USB

    /** The address the phone dials, without its scheme. A binding with no dial uses the cable's loopback. */
    fun address(dial: String?): String = (dial ?: PairingPayload.LOOPBACK).removePrefix("wss://").removePrefix("ws://")

    /**
     * When the binding ends, from the same values as the Overview's Binding tile: "until 14 Feb (59 d left)", or the
     * tile's own "Expired" or "—".
     */
    fun bindingExpires(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String {
        val left = OverviewCopy.bindingValue(expiresAt, hasSecret, now)
        val until = OverviewCopy.bindingCaption(expiresAt, hasSecret, now, zone)
        return if (until.isEmpty()) left else "$until ($left left)"
    }

    fun retentionLabel(days: Int): String = if (days == 1) "1 day" else "$days days"

    fun storageLabel(mb: Int): String = "$mb MB"

    fun approvalLabel(seconds: Int): String = "$seconds s"

    /**
     * Standard is the smallest short edge offered, 720 px; anything larger is Sharper. The sizes are in
     * [SCREENSHOT_HINT], so the two chips fit one row on a 360 dp phone at a larger font (review B-IN-08).
     */
    fun screenshotLabel(px: Int): String = if (px > PhoneSettings.SCREENSHOT_CHOICES.first()) "Sharper" else "Standard"
}
