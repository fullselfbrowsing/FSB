package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.TypedSecrets
import java.io.File

class SessionRecorder(
    private val secrets: TypedSecrets = TypedSecrets(),
    journalFile: File? = null,
) {
    val logSink = StringBuilder()
    internal val journal = journalFile?.let { SessionJournal(it) }
    /** A session ended. The id is the journal row it left, or null when it left none. */
    internal var onClosed: (id: String?, status: String) -> Unit = { _, _ -> }

    fun record(packageName: String, actionSummary: String, messageBody: String? = null) {
        val known = secrets.snapshot()
        val summary = PasswordMask.redactForLog(secrets.redactVault(actionSummary), secrets = known)
        if (messageBody != null) {
            PasswordMask.maskBeforeAppend(MaskNode(text = messageBody, password = true))
        }
        if (isMessaging(packageName)) {
            logSink.append("action package=").append(packageName)
            return
        }
        if (PasswordMask.matchesOtp(MaskNode(text = actionSummary)) || known.any { actionSummary.contains(it) }) {
            logSink.append("redacted")
            return
        }
        logSink.append(summary)
    }

    fun close(tool: String): RecorderClose {
        val status = when (tool) {
            "complete_task" -> "completed"
            "partial_task" -> "partial"
            "fail_task" -> "failed"
            else -> "not-ready"
        }
        val saved = journal?.finish(status)
        if (status != "not-ready") onClosed(saved, status)
        return RecorderClose(
            success = tool != "fail_task",
            status = status,
            tool = tool,
        )
    }

    private fun isMessaging(packageName: String): Boolean {
        val lower = packageName.lowercase()
        return lower.contains("messaging") || lower.contains("mms") || lower.contains("sms")
    }
}

data class RecorderClose(
    val success: Boolean,
    val status: String,
    val tool: String,
)
