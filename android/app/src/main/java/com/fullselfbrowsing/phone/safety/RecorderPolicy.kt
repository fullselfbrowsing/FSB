package com.fullselfbrowsing.phone.safety

class RecorderPolicy(
    private val secrets: TypedSecrets = TypedSecrets(),
) {
    val logSink = StringBuilder()

    fun record(packageName: String, actionSummary: String, messageBody: String? = null) {
        val known = secrets.snapshot()
        val summary = PasswordMask.redactForLog(actionSummary, secrets = known)
        if (messageBody != null) {
            PasswordMask.maskBeforeAppend(MaskNode(text = messageBody, password = true))
        }
        if (isMessaging(packageName)) {
            logSink.append("action package=").append(packageName)
            return
        }
        if (PasswordMask.matchesOtp(MaskNode(text = actionSummary)) || known.any { it.isNotEmpty() && actionSummary.contains(it) }) {
            logSink.append("redacted")
            return
        }
        logSink.append(summary)
    }

    fun hasMessageBodyField(): Boolean = false

    private fun isMessaging(packageName: String): Boolean {
        val lower = packageName.lowercase()
        return lower.contains("messaging") || lower.contains("mms") || lower.contains("sms")
    }
}
