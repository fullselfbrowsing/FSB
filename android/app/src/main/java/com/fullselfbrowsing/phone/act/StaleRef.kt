package com.fullselfbrowsing.phone.act

/**
 * The words that go with a refStale result, as the extension sends them, so the agent reads what happened
 * and what to do instead of a bare code. The server prints `error` as the reason and `recoveryHint` as the
 * next step. Neither says "not found" or "timeout", which the server would read as a different failure.
 */
object StaleRef {
    const val ERROR = "That element ref is stale. The screen has changed since the snapshot that named it."
    const val HINT = "Call get_page_snapshot for current refs, then retry with a ref from it."

    fun fields(errorCode: String?): Map<String, Any?> {
        if (errorCode != "refStale") return emptyMap()
        return mapOf("refStale" to true, "error" to ERROR, "recoveryHint" to HINT)
    }
}
