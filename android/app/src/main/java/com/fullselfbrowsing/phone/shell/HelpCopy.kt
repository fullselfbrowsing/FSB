package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

/** The Help page's words, and the pages its rows open. The names of projects and sites are the same in every language. */
internal object HelpCopy {
    val TITLE: String get() = words(R.string.help_title)

    val START: String get() = words(R.string.help_start)
    val START_CAPTION: String get() = words(R.string.help_start_caption)
    val SETUP: String get() = words(R.string.help_setup)
    val SETUP_CAPTION: String get() = words(R.string.help_setup_caption)
    val PRIVACY: String get() = words(R.string.help_privacy)
    val PRIVACY_CAPTION: String get() = words(R.string.help_privacy_caption)
    val SUPPORT: String get() = words(R.string.help_support)
    val SUPPORT_CAPTION: String get() = words(R.string.help_support_caption)

    val PROJECT: String get() = words(R.string.help_project)
    val SOURCE: String get() = words(R.string.help_source)
    val SOURCE_CAPTION: String get() = words(R.string.help_source_caption)
    val ISSUES: String get() = words(R.string.help_issues)
    val ISSUES_CAPTION: String get() = words(R.string.help_issues_caption)
    val RELEASES: String get() = words(R.string.help_releases)
    val RELEASES_CAPTION: String get() = words(R.string.help_releases_caption)
    val STATS: String get() = words(R.string.help_stats)
    val STATS_CAPTION: String get() = words(R.string.help_stats_caption)
    val LICENSE: String get() = words(R.string.help_license)
    val LICENSE_CAPTION: String get() = words(R.string.help_license_caption)

    val RESEARCH: String get() = words(R.string.help_research)
    val RESEARCH_BODY: String get() = words(R.string.help_research_body)
    const val LATTICE = "Lattice"
    val LATTICE_CAPTION: String get() = words(R.string.help_lattice_caption)
    const val CONCIERGE = "Concierge"
    val CONCIERGE_CAPTION: String get() = words(R.string.help_concierge_caption)
    const val PHANTOM_STREAM = "PhantomStream"
    val PHANTOM_STREAM_CAPTION: String get() = words(R.string.help_phantom_stream_caption)
    const val PROMETHEUS = "Prometheus"
    val PROMETHEUS_CAPTION: String get() = words(R.string.help_prometheus_caption)

    val BLOG: String get() = words(R.string.help_blog)
    val ALL_POSTS: String get() = words(R.string.help_all_posts)
    val POST_RESEARCH: String get() = words(R.string.help_post_research)
    const val POST_WEBWRIGHT = "Webwright"
    const val POST_GROK = "Grok Bot"

    val COMMUNITY: String get() = words(R.string.help_community)
    const val X = "X"
    val X_CAPTION: String get() = words(R.string.help_x_caption)
    const val DISCORD = "Discord"
    val DISCORD_CAPTION: String get() = words(R.string.help_discord_caption)
}

/** Every page outside the app that Settings and Help open. */
internal object HelpLinks {
    const val SITE = "https://full-selfbrowsing.com"
    const val PRIVACY = "$SITE/privacy"
    const val LEGAL = "$SITE/legal"
    const val SUPPORT = "$SITE/support"
    const val RELEASES = "$SITE/release-notes"
    const val STATS = "$SITE/stats"
    const val LATTICE = "$SITE/lattice"
    const val CONCIERGE = "$SITE/concierge"
    const val PHANTOM_STREAM = "$SITE/phantom-stream"
    const val PROMETHEUS = "$SITE/prometheus"
    const val BLOG = "$SITE/blog"
    const val POST_RESEARCH = "$BLOG/action-receipts"
    const val POST_WEBWRIGHT = "$BLOG/webwright-real-sessions"
    const val POST_GROK = "$BLOG/grok-bot-benchmark"
    const val SOURCE = "https://github.com/fullselfbrowsing/FSB-for-Android"
    const val ISSUES = "$SOURCE/issues"

    /** The app's own releases, from the Updates page. [RELEASES] are every FSB product's. */
    const val UPDATES = "$SOURCE/releases"
    const val LICENSE = "https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE"
    const val X = "https://x.com/fsb0804"
}
