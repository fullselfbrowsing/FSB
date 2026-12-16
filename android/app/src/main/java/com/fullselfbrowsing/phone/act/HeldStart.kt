package com.fullselfbrowsing.phone.act

/**
 * Whether an action the owner approved may still start (review A-WR-02 of quick task 261216-hhy).
 *
 * The phone holds only `mcp:execute-action` frames for the owner's approval. The server waits [SERVER_WAIT_MS] for
 * each of them, whatever its verb: vendor/fsb/mcp/src/tools/manual.ts, a wait the phone adapter keeps for these
 * frames. fill_sheet and read_sheet, the only tools it waits longer for, are not offered on a phone.
 * use_payment_method and invoke_capability come as frames of their own, which the server waits 42 s and 40 s for,
 * and their controllers' own deadlines refuse a late start there.
 *
 * The phone counts from the frame's arrival, stamped before the frame waited for the request lock. After an approval
 * the action waits up to [FOREGROUND_WAIT_MS] for FSB's own screen to leave the front, runs for at most
 * [ActionExecutor.longestRunMs], waits up to [SettledWait.MAX_MS] for the screen to settle, and only then answers.
 * [MARGIN_MS] covers the frame's way in, the result's way out and the screen reads around the action.
 *
 * An action that could no longer answer inside the server's wait does not start: it is refused as approval_expired.
 * The agent was, or is about to be, told the call timed out, and a retry would send the message or make the purchase
 * twice.
 */
internal object HeldStart {
    /** The server's wait for a held phone action, the default in vendor/fsb/mcp/src/tools/manual.ts. */
    const val SERVER_WAIT_MS = 30_000L

    /** How long an approved action waits for FSB's own screen to leave the front before it runs. */
    const val FOREGROUND_WAIT_MS = 1_500L

    /** The frame's way in, the result's way out and the screen reads around the action. */
    const val MARGIN_MS = 1_000L

    /** From the start of an approved action to its answer, at most. */
    fun budgetMs(raw: String): Long =
        FOREGROUND_WAIT_MS + ActionExecutor.longestRunMs(raw) + SettledWait.MAX_MS + MARGIN_MS

    /** How long after its frame arrived this action may still start. */
    fun cutoffMs(raw: String): Long = SERVER_WAIT_MS - budgetMs(raw)

    /** True when the action held since [arrivedAt] could no longer answer in time if it started at [now]. */
    fun late(arrivedAt: Long, now: Long, raw: String): Boolean = now - arrivedAt > cutoffMs(raw)
}
