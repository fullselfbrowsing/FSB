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

    /** A step's name, 0 Welcome to 4 Done: the rail's label, the cue's name and Welcome's pane title. */
    fun name(index: Int): String = words(
        when (index) {
            0 -> R.string.onboarding_name_welcome
            1 -> R.string.onboarding_name_access
            2 -> R.string.onboarding_name_pair
            3 -> R.string.onboarding_name_allow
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

    /** The cue's nudge when a step holds the person back: 1 Access, 2 Pair, 3 Allow. Any other step has none. */
    fun nudge(index: Int): String = when (index) {
        1 -> words(R.string.onboarding_nudge_access)
        2 -> words(R.string.onboarding_nudge_pair)
        3 -> words(R.string.onboarding_nudge_allow)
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
}
