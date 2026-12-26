package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.update.Release
import com.fullselfbrowsing.phone.update.UpdateStatus
import kotlin.math.roundToLong

/** The Updates page's words (quick task 261223-uld), and its row's on the Settings home. */
internal object UpdatesCopy {
    val TITLE: String get() = words(R.string.updates_title)
    val AUTO: String get() = words(R.string.updates_auto)
    val AUTO_HINT: String get() = words(R.string.updates_auto_hint)
    val CHECK: String get() = words(R.string.updates_check)

    /** Under the card while a version waits and Android has not been told that FSB may install apps. */
    val PERMISSION: String get() = words(R.string.updates_permission)

    fun version(name: String): String = words(R.string.updates_version, name)

    fun install(version: String): String = words(R.string.updates_install, version)

    /** Under the version, and the home row's state as TalkBack reads it, whose badge shows the number alone. */
    fun available(version: String): String = words(R.string.updates_available, version)

    /** Where the update stands, under the version. */
    fun line(now: UpdateStatus): String {
        val release = now.release
        return when {
            now.step == UpdateStatus.Step.Checking -> words(R.string.updates_checking)
            release != null && now.step == UpdateStatus.Step.Downloading ->
                words(R.string.updates_downloading, release.version, now.percent)
            release != null && now.step == UpdateStatus.Step.Installing -> words(R.string.updates_installing, release.version)
            now.problem != null -> problem(now.problem, release)
            release == null -> words(if (now.checked) R.string.updates_latest else R.string.updates_not_checked)
            now.ready -> words(R.string.updates_ready, release.version)
            else -> available(release.version)
        }
    }

    private fun problem(problem: UpdateStatus.Problem, release: Release?): String = when (problem) {
        UpdateStatus.Problem.Offline -> words(R.string.updates_offline)
        UpdateStatus.Problem.NoRoom -> words(R.string.updates_no_room)
        UpdateStatus.Problem.Wrong -> words(R.string.updates_wrong)
        UpdateStatus.Problem.AgentAtWork -> words(R.string.updates_agent)
        UpdateStatus.Problem.Failed -> words(R.string.updates_failed, release?.version.orEmpty())
    }

    /** On the Install row until the version is on the phone, whatever the line above says: a tap brings that much. */
    fun size(release: Release): String = words(R.string.size_mb, (release.size / (1024.0 * 1024.0)).roundToLong().toString())
}
