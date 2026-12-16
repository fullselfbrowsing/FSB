package com.fullselfbrowsing.phone.act

/**
 * The words that go with a failed action's code, so the agent reads what happened and what to do instead
 * of a bare code. The server prints `error` as the reason and `recoveryHint` as the next step. None of
 * them says "not found" or "timeout", which the server would read as a different failure.
 */
object ResultWords {
    const val GESTURE_UNCONFIRMED = "gesture_unconfirmed"
    const val UNCONFIRMED_ERROR =
        "The phone sent the gesture but did not hear back that it finished. It may have run."
    const val UNCONFIRMED_HINT =
        "Call get_page_snapshot to see whether it took effect before you send it again."

    fun fields(errorCode: String?): Map<String, Any?> = when (errorCode) {
        "refStale" -> StaleRef.fields(errorCode)
        GESTURE_UNCONFIRMED -> mapOf("error" to UNCONFIRMED_ERROR, "recoveryHint" to UNCONFIRMED_HINT)
        else -> emptyMap()
    }
}
