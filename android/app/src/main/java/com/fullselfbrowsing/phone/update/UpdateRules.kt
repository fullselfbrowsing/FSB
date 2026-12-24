package com.fullselfbrowsing.phone.update

/** What happens to a version that is on the phone and ready to install. */
internal enum class Next {
    /** Nothing: updates are off, nothing is ready, or this phone could not install it before. */
    Stop,

    /** Not now. It is asked again later. */
    Wait,

    Install,

    /** Tell the owner, since Android wants a tap. */
    Tell,
}

/** When the updater may act by itself (quick task 261223-uld). An install restarts FSB, so it never comes in the way. */
internal object UpdateRules {
    /** Android 12, the first that lets an app update itself without a tap. */
    const val SILENT_SDK = 31

    /** Whether Android can be expected to ask nothing: [allowed] is the owner's one-time "Install unknown apps" for FSB. */
    fun silent(sdk: Int, allowed: Boolean, needsTap: Boolean): Boolean = sdk >= SILENT_SDK && allowed && !needsTap

    /**
     * @param auto the owner's switch
     * @param ready a newer version is on the phone
     * @param failed this phone could not install that version before
     * @param agent an agent is at work: it holds the phone, runs on one FSB woke, waits for an approval or watches a screen
     * @param inFront one of FSB's own screens is open
     */
    fun next(auto: Boolean, ready: Boolean, failed: Boolean, silent: Boolean, agent: Boolean, inFront: Boolean): Next = when {
        !auto || !ready || failed -> Next.Stop
        !silent -> Next.Tell
        agent || inFront -> Next.Wait
        else -> Next.Install
    }
}
