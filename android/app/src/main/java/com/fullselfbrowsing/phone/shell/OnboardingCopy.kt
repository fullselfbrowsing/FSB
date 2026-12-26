package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

/**
 * The onboarding's words, as the owner's design of 2026-12-22 words them (D-21), in English and 13 more languages.
 * Every word is read through [words] from `strings.xml`. Names, numbers and indices come in as plain values, so this
 * object needs none of the flow's types. A headline's accent run is between asterisks, as [Hero] draws it.
 *
 * Product names are constants, never resources: they are the same in every language.
 */
internal object OnboardingCopy {
    /** The header mark's description, the core mark, and the name inside every string that says it. */
    const val FSB = "FSB"

    /** The FSB row's title and switch description, as Android's own list shows the service. */
    const val FULL_NAME = "Full Self Browsing"

    /** The eyebrow's connection and Done's Connection value over the cable. */
    const val USB = "USB"

    /** What the firewall asks about, in the firewall fact's caption. Drawn in mono and never broken. */
    const val NODE = "node"

    // Shared and navigation.
    val TAG: String get() = words(R.string.onboarding_tag)

    /** The stage's TalkBack description. */
    val STAGE: String get() = words(R.string.onboarding_stage)

    /** The rail's TalkBack description. */
    val RAIL: String get() = words(R.string.onboarding_rail)

    /** A step's name, 0 Welcome to 4 Done: the rail's label, the cue's name and Welcome's pane title. With [voice] the fourth is Voice. */
    fun name(index: Int, voice: Boolean = false): String = words(
        when (index) {
            0 -> R.string.onboarding_name_welcome
            1 -> R.string.onboarding_name_access
            2 -> R.string.onboarding_name_pair
            3 -> if (voice) R.string.onboarding_name_voice else R.string.onboarding_name_allow
            4 -> R.string.onboarding_name_done
            else -> throw IllegalArgumentException("No onboarding step $index")
        },
    )

    /** The current tick, for TalkBack: "Access, step 2 of 5". */
    fun railNow(name: String, number: Int, of: Int): String = words(R.string.onboarding_rail_now, name, number, of)

    /** A reachable tick ahead: "Go to Pair". */
    fun railGo(name: String): String = words(R.string.onboarding_rail_go, name)

    /** A reachable tick behind: "Back to Welcome". */
    fun railBack(name: String): String = words(R.string.onboarding_rail_back, name)

    /** A tick not reached yet, which is disabled: "Allow, not reached yet". */
    fun railShut(name: String): String = words(R.string.onboarding_rail_shut, name)

    /** The cue on Welcome. */
    val CUE_BEGIN: String get() = words(R.string.onboarding_cue_begin)

    /** The cue's nudge when a step holds the person back: 1 Access, 2 Pair, 3 Allow, or Voice with [voice]. Any other step has none. */
    fun nudge(index: Int, voice: Boolean = false): String = when (index) {
        1 -> words(R.string.onboarding_nudge_access)
        2 -> words(R.string.onboarding_nudge_pair)
        3 -> words(if (voice) R.string.onboarding_nudge_voice else R.string.onboarding_nudge_allow)
        else -> ""
    }

    val SKIP: String get() = words(R.string.onboarding_skip)

    /** The back button's TalkBack name. */
    val BACK: String get() = words(R.string.onboarding_back)

    // Welcome.
    /** The headline. The starred word is drawn in the gradient. */
    val WELCOME_TITLE: String get() = words(R.string.onboarding_welcome_title)
    val WELCOME_LEAD: String get() = words(R.string.onboarding_welcome_lead)
    val FEATURE_APPS: String get() = words(R.string.onboarding_feature_apps)
    val FEATURE_APPS_TEXT: String get() = words(R.string.onboarding_feature_apps_text)
    val FEATURE_ASKS: String get() = words(R.string.onboarding_feature_asks)
    val FEATURE_ASKS_TEXT: String get() = words(R.string.onboarding_feature_asks_text)
    val FEATURE_AGENT: String get() = words(R.string.onboarding_feature_agent)

    /** The agents it works with. Their names stay as written in every language. */
    val FEATURE_AGENT_TEXT: String get() = words(R.string.onboarding_feature_agent_text)
    val GET_STARTED: String get() = words(R.string.onboarding_get_started)

    // Access.
    val ACCESS_EYEBROW: String get() = words(R.string.onboarding_access_eyebrow)
    val ACCESS_TITLE: String get() = words(R.string.onboarding_access_title)
    val ACCESS_LEAD: String get() = words(R.string.onboarding_access_lead)

    /** The breadcrumb's first word: Android's name for its Settings app. */
    val CRUMB_SETTINGS: String get() = words(R.string.onboarding_crumb_settings)

    /** The breadcrumb's second word: Android's name for the Accessibility page. */
    val CRUMB_ACCESSIBILITY: String get() = words(R.string.onboarding_crumb_accessibility)
    val ON: String get() = words(R.string.onboarding_on)

    /** The FSB row's and "Other app"'s caption while off, and Done's value for a skipped Access. */
    val OFF: String get() = words(R.string.onboarding_off)
    val OTHER_APP: String get() = words(R.string.onboarding_other_app)

    /** The line under the list while FSB is off: Android's own confirmation comes next. */
    val CONFIRM: String get() = words(R.string.onboarding_confirm)
    val FSB_ON: String get() = words(R.string.onboarding_fsb_on)

    /** The bold run at the start of the blocked note. */
    val BLOCKED: String get() = words(R.string.onboarding_blocked)

    /**
     * The rest of the blocked note. The starred words are the App info link. [more] is where the ellipsis icon goes: the
     * icon on screen, and [MORE_OPTIONS] for TalkBack.
     */
    fun blockedHow(more: String): String = words(R.string.onboarding_blocked_how, more)

    /** The ellipsis icon's spoken name, as Android names its overflow menu. */
    val MORE_OPTIONS: String get() = words(R.string.onboarding_more_options)
    val NOTIFICATIONS: String get() = words(R.string.onboarding_notifications)
    val NOTIFICATIONS_TEXT: String get() = words(R.string.onboarding_notifications_text)

    /** Access's and Pair's button, and the FSB row's click label. */
    val OPEN_SETTINGS: String get() = words(R.string.onboarding_open_settings)
    val CONTINUE: String get() = words(R.string.onboarding_continue)

    // Pair.
    val PAIR_EYEBROW: String get() = words(R.string.onboarding_pair_eyebrow)
    val PAIR_TITLE: String get() = words(R.string.onboarding_pair_title)

    /** What to say to the agent, in the language's own quotation marks. "FSB" stays as written. */
    val PAIR_PHRASE: String get() = words(R.string.onboarding_pair_phrase)
    val PAIR_NOTE: String get() = words(R.string.onboarding_pair_note)

    /** The finder's message while the camera is not allowed yet (P5). */
    val CAMERA_OFF: String get() = words(R.string.onboarding_camera_off)

    /** The finder's message once Android no longer asks for the camera (P6). */
    val CAMERA_SHUT: String get() = words(R.string.onboarding_camera_shut)
    val SCAN_WAIT: String get() = words(R.string.onboarding_scan_wait)
    val SCAN_LOOK: String get() = words(R.string.onboarding_scan_look)
    val SCAN_BAD: String get() = words(R.string.onboarding_scan_bad)
    val SCAN_CODE: String get() = words(R.string.onboarding_scan_code)
    val LOOKING: String get() = words(R.string.onboarding_looking)
    val CODE_READ: String get() = words(R.string.onboarding_code_read)
    val SCAN_AGAIN: String get() = words(R.string.onboarding_scan_again)
    val TRY_AGAIN: String get() = words(R.string.onboarding_try_again)

    /** The link to Voice, for somebody with no computer to pair. */
    val NO_COMPUTER: String get() = words(R.string.onboarding_no_computer)

    // Voice, the fourth step without a computer (owner, 2026-12-26). It is not in the design.
    val VOICE_EYEBROW: String get() = words(R.string.onboarding_voice_eyebrow)
    val VOICE_TITLE: String get() = words(R.string.onboarding_voice_title)

    /** Under the title, and on Done under its button. */
    val VOICE_LEAD: String get() = words(R.string.onboarding_voice_lead)

    /** The free trial's fact. [days] are the server's, and no amount is named. */
    fun voiceTrial(days: Int): String = words(R.string.onboarding_voice_trial_text, Figures.grouped(days.toLong()))

    /** The title over the line that says where the words go, which is the one under the switch in Settings. */
    val VOICE_WHERE_TITLE: String get() = words(R.string.onboarding_voice_where)
    val VOICE_TURN_ON: String get() = words(R.string.onboarding_voice_turn_on)
    val VOICE_ON: String get() = words(R.string.onboarding_voice_on)

    /** The Notifications row's caption on Voice: the waveform is in the notification. */
    val VOICE_NOTIFICATIONS_TEXT: String get() = words(R.string.onboarding_voice_notifications_text)

    // Allow.
    /** Allow's eyebrow. [link] is [WIFI] or [USB]. */
    fun scanned(link: String): String = words(R.string.onboarding_scanned, link)
    val ALLOW_TITLE: String get() = words(R.string.onboarding_allow_title)

    /** Under the title over Wi-Fi, where the Flow row shows the computer's address. */
    val CHECK_WIFI: String get() = words(R.string.onboarding_check_wifi)

    /** Under the title over the cable. */
    val CHECK_USB: String get() = words(R.string.onboarding_check_usb)
    val LOST_EYEBROW: String get() = words(R.string.onboarding_lost_eyebrow)
    val LOST_TITLE: String get() = words(R.string.onboarding_lost_title)
    val LOST_LEAD: String get() = words(R.string.onboarding_lost_lead)

    /** The computer's node over the cable, and Done's Computer value over the cable. */
    val COMPUTER: String get() = words(R.string.onboarding_computer)
    val OVER_WIFI: String get() = words(R.string.onboarding_over_wifi)
    val OVER_USB: String get() = words(R.string.onboarding_over_usb)

    /** The core's label once paired, and the button's (L4). */
    val PAIRED: String get() = words(R.string.onboarding_paired)
    val NO_ANSWER: String get() = words(R.string.onboarding_no_answer)
    val THIS_PHONE: String get() = words(R.string.onboarding_this_phone)
    val FACT_TAPS: String get() = words(R.string.onboarding_fact_taps)

    /** Where the agent may act: every app but authenticator apps, until the person changes that in Safeguard. */
    val FACT_TAPS_TEXT: String get() = words(R.string.onboarding_fact_taps_text)
    val FACT_DAYS: String get() = words(R.string.onboarding_fact_days)
    val FACT_DAYS_TEXT: String get() = words(R.string.onboarding_fact_days_text)
    val FACT_STOPS: String get() = words(R.string.onboarding_fact_stops)
    val FACT_STOPS_TEXT: String get() = words(R.string.onboarding_fact_stops_text)
    val LOST_NETWORK: String get() = words(R.string.onboarding_lost_network)
    val LOST_NETWORK_TEXT: String get() = words(R.string.onboarding_lost_network_text)
    val LOST_USB: String get() = words(R.string.onboarding_lost_usb)
    val LOST_USB_TEXT: String get() = words(R.string.onboarding_lost_usb_text)
    val LOST_FIREWALL: String get() = words(R.string.onboarding_lost_firewall)

    /** The firewall fact's caption. [node] is [NODE], drawn in mono. */
    fun lostFirewall(node: String): String = words(R.string.onboarding_lost_firewall_text, node)
    val EXPIRED: String get() = words(R.string.onboarding_expired)
    val PAIRING: String get() = words(R.string.onboarding_pairing)
    val DONT_PAIR: String get() = words(R.string.onboarding_dont_pair)

    /**
     * The Flow row's core node, spoken: "FSB, over Wi-Fi". [label] is [OVER_WIFI] or [OVER_USB]. A format string, so
     * a language can order the two parts its own way.
     */
    fun fsbNamed(label: String): String = words(R.string.onboarding_fsb_named, label)

    // Done.
    val DONE_TITLE: String get() = words(R.string.onboarding_done_title)
    val DONE_LEAD: String get() = words(R.string.onboarding_done_lead)

    // The group labels are stored in the design's case; the screen draws them uppercase.
    val GROUP_CONNECTION: String get() = words(R.string.onboarding_group_connection)
    val GROUP_COMPUTER: String get() = words(R.string.onboarding_group_computer)
    val GROUP_ACCESS: String get() = words(R.string.onboarding_group_access)
    val GROUP_UNTIL: String get() = words(R.string.onboarding_group_until)

    /** Done's Voice groups: what voice runs on, the free trial or the owner's own account. The other label is Voice's [name]. */
    val GROUP_RUNS: String get() = words(R.string.onboarding_group_runs)
    val GRANTED: String get() = words(R.string.onboarding_granted)

    /** "Wi-Fi" in every language (D-21): the Connection value and Allow's eyebrow. */
    val WIFI: String get() = words(R.string.onboarding_wifi)
    val LATER_TITLE: String get() = words(R.string.onboarding_later_title)
    val LATER_LEAD: String get() = words(R.string.onboarding_later_lead)
    val NOT_PAIRED: String get() = words(R.string.onboarding_not_paired)
    val EXPLORE: String get() = words(R.string.onboarding_explore)
    val RUNNING: String get() = words(R.string.onboarding_running)
    val MORE: String get() = words(R.string.onboarding_more)

    /** The version's TalkBack description. [name] is the app's `versionName`. */
    fun version(name: String): String = words(R.string.onboarding_version, name)

    // Reused, with the same words in the same role (UI-SPEC "Reused keys"). openPage() shows the seventh,
    // settings_no_settings_page, on its own.
    val ALLOW_PAIRING: String get() = ConsentCopy.ALLOW
    val SCAN_FRESH: String get() = ConsentCopy.SCAN_FRESH
    val CAMERA_FAILED: String get() = ConsentCopy.CAMERA_FAILED
    val ALLOW_CAMERA: String get() = ConsentCopy.ALLOW_CAMERA
    val SENT: String get() = ConsentCopy.SENT

    /** "Code expires in 0:47" while an Allow waits (L1, L2). */
    fun expiresIn(seconds: Long): String = ConsentCopy.expiresIn(seconds)
}
