package com.fullselfbrowsing.phone.shell

/** The Help screen's words, and the pages its rows open. The names of projects and sites are the same in every language. */
internal object HelpCopy {
    const val TITLE = "Help"
    const val BACK = "Back to Settings"

    const val START = "Getting started"
    const val START_CAPTION = "Learn the basics"
    const val SETUP = "Guided setup"
    const val SETUP_CAPTION = "Pair this phone again"
    const val PRIVACY = "Privacy policy"
    const val PRIVACY_CAPTION = "How FSB handles data"
    const val SUPPORT = "Support & FAQ"
    const val SUPPORT_CAPTION = "Fix common issues"

    const val PROJECT = "Project"
    const val SOURCE = "Source code"
    const val SOURCE_CAPTION = "View the code and contribute"
    const val ISSUES = "Issues"
    const val ISSUES_CAPTION = "Report bugs and request features"
    const val RELEASES = "Release notes"
    const val RELEASES_CAPTION = "What’s new in each release"
    const val STATS = "Stats"
    const val STATS_CAPTION = "Live adoption and usage numbers"
    const val LICENSE = "License"
    const val LICENSE_CAPTION = "Open source under MIT"

    const val RESEARCH = "Research"
    const val RESEARCH_BODY = "The other projects we are building"
    const val LATTICE = "Lattice"
    const val LATTICE_CAPTION = "Routes AI requests across providers and runs tools"
    const val CONCIERGE = "Concierge"
    const val CONCIERGE_CAPTION = "Typed, consent-checked actions that web apps publish for agents"
    const val PHANTOM_STREAM = "PhantomStream"
    const val PHANTOM_STREAM_CAPTION = "Mirrors a live tab from DOM snapshots instead of video"
    const val PROMETHEUS = "Prometheus"
    const val PROMETHEUS_CAPTION = "A native browser built for AI agents"

    const val BLOG = "Blog"
    const val ALL_POSTS = "All posts"
    const val POST_RESEARCH = "Independent research"
    const val POST_WEBWRIGHT = "Webwright"
    const val POST_GROK = "Grok Bot"

    const val COMMUNITY = "Community"
    const val X = "X"
    const val X_CAPTION = "Follow along for updates"
    const val DISCORD = "Discord"
    const val DISCORD_CAPTION = "Temporarily unavailable"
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
    const val LICENSE = "https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE"
    const val X = "https://x.com/fsb0804"
}
