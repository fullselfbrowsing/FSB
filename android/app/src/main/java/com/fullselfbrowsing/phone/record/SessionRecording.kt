package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.act.StillResult
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** Runs tasks one at a time, off the caller's thread. [post] returns a function that cancels a task not yet started. */
internal interface StillWorker {
    fun post(delayMs: Long, task: () -> Unit): () -> Unit
}

internal class DisplayInfo(val width: Int, val height: Int, val density: Float)

/**
 * Decides when a session keeps a picture of the screen. There is a still when the first action starts,
 * one shortly after each action, and one before an action when the screen changed in between.
 * Where a screenshot would be refused for privacy the frame is a named slate and no picture is kept.
 *
 * [capture] and [refusal] are slow and run on the worker with no lock held. [capture] calls its
 * argument once the screen has been read.
 */
internal class SessionRecording(
    private val store: RecordingStore,
    private val capture: (taken: () -> Unit) -> StillResult,
    private val refusal: () -> String?,
    private val display: () -> DisplayInfo,
    private val worker: StillWorker,
    private val now: () -> Long,
    private val wall: () -> Long = System::currentTimeMillis,
    private val beforeWaitMs: Long = BEFORE_WAIT_MS,
) {
    private class Mark(val bounds: Box?, val x: Int, val y: Int, val tapped: Boolean)

    /** One session's recording while it is being made. Guarded by the recorder's lock. */
    private inner class Take(val id: String, val writer: RecordingStore.Writer) {
        val startedAt = wall()
        val origin = now()
        val info = display()
        val frames = ArrayList<RecordedFrame>()
        val actions = ArrayList<RecordedAction>()
        var truncated = false
        var stillsStopped = false
        var closed = false
        var mark: Mark? = null
        var cancelAfter: (() -> Unit)? = null
        var afterDue = 0L

        fun elapsed() = now() - origin
    }

    private var current: Take? = null
    /** Recordings started and not yet written or discarded. A sweep must not take them. */
    private val unsaved = HashSet<String>()
    @Volatile private var changed = false
    @Volatile private var halted = false
    /** How long the last picture took to be read, by [now]. Nothing is known before the first. */
    @Volatile private var readMs = 0L
    /** The actions in a row that did not wait for a picture, since the last one was read. */
    private val unwaited = AtomicInteger(0)

    /** The session being recorded. */
    val activeId: String? @Synchronized get() = current?.id

    /** The screen showed something new. Called for every content change, so it only sets a flag. */
    fun screenChanged() {
        changed = true
    }

    /**
     * Called before an action is dispatched. Keeps the screen as the agent found it when nothing newer
     * is stored. The action waits until the screen has been read, and never longer than [beforeWaitMs].
     * With [picture] false nothing is captured: the caller knows the screen is covered by this app's own card.
     *
     * When the last picture took longer than [beforeWaitMs] to read, this one is not asked for: it would come too
     * late and be dropped, and the action would have been held for nothing (quick task 261225-j9n). The picture
     * after the action keeps the screen and says how long reading takes by then. After [MAX_UNWAITED] actions in a
     * row with no picture read in between, the next one waits again, so a slow reading is not believed for ever.
     */
    fun beforeAction(sessionId: String, picture: Boolean = true) {
        val done = CountDownLatch(1)
        val state = AtomicInteger(WAITING)
        synchronized(this) {
            val take = open(sessionId) ?: return
            take.mark = null
            if (take.cancelAfter != null) {
                // The last action's picture was not taken yet, so the screen has not been kept since it.
                take.cancelAfter?.invoke()
                take.cancelAfter = null
                changed = true
            }
            if (!picture || (take.frames.isNotEmpty() && !changed)) return
            if (readMs > beforeWaitMs && unwaited.get() < MAX_UNWAITED) {
                unwaited.incrementAndGet()
                changed = true
                return
            }
            val at = take.elapsed()
            worker.post(0) {
                try {
                    if (state.get() == EXPIRED) changed = true
                    else frame(
                        take, at,
                        taken = { if (state.compareAndSet(WAITING, TAKEN)) done.countDown() },
                        // A picture read after the action went ahead may show the wrong side of it.
                        valid = { state.get() != EXPIRED },
                    )
                } finally {
                    done.countDown()
                }
            }
        }
        if (!done.await(beforeWaitMs, TimeUnit.MILLISECONDS)) state.compareAndSet(WAITING, EXPIRED)
    }

    /** Where the live overlay drew its highlight for the action being dispatched. */
    @Synchronized
    fun mark(bounds: Box?, x: Int, y: Int, tapped: Boolean) {
        current?.mark = Mark(bounds, x, y, tapped)
    }

    /**
     * Called when an action has been dispatched. [summary] is the journal's sanitized sentence, and [pill] the
     * overlay's status pill now. No still holds the pill, because pictures leave the overlay out, so the player draws it.
     */
    @Synchronized
    fun afterAction(sessionId: String, tool: String, summary: String, packageName: String, pill: RecordedPill? = null) {
        val take = open(sessionId) ?: return
        val mark = take.mark
        take.mark = null
        if (take.actions.size >= RecordingStore.MAX_ACTIONS) {
            take.truncated = true
            take.stillsStopped = true
            return
        }
        take.actions.add(RecordedAction(
            take.elapsed(), tool, summary, packageName,
            mark?.bounds, mark?.x ?: 0, mark?.y ?: 0, mark?.tapped ?: false, mark != null, pill,
        ))
        take.cancelAfter?.invoke()
        take.afterDue = now() + AFTER_MS
        var cancel: (() -> Unit)? = null
        cancel = worker.post(AFTER_MS) {
            val due = synchronized(this) {
                (take.cancelAfter === cancel).also { if (it) take.cancelAfter = null }
            }
            if (due) frame(take, take.elapsed())
        }
        take.cancelAfter = cancel
    }

    /**
     * Ends the session's recording. With [keep] it is written for playback once the last action's picture
     * is taken; without, or with no action in it, it is deleted. [pill] is the status pill as the session closes,
     * null when it has already gone. [journalIds] names the sessions that still have a journal row.
     */
    fun finish(status: String, keep: Boolean, pill: RecordedPill? = null, journalIds: () -> Set<String>) {
        val take: Take
        val takeAfter: Boolean
        val delay: Long
        synchronized(this) {
            take = current ?: return
            current = null
            takeAfter = keep && take.cancelAfter != null && !halted
            take.cancelAfter?.invoke()
            take.cancelAfter = null
            delay = if (takeAfter) (take.afterDue - now()).coerceIn(0, AFTER_MS) else 0
        }
        worker.post(delay) {
            if (takeAfter) frame(take, take.elapsed())
            synchronized(this) {
                take.closed = true
                if (keep && take.actions.isNotEmpty()) {
                    if (take.frames.isEmpty()) take.frames.add(RecordedFrame(0, slate = RecordingTimeline.UNAVAILABLE))
                    val timeline = RecordingTimeline(
                        take.id, take.startedAt, take.info.width, take.info.height, take.info.density,
                        take.frames.toList(), take.actions.toList(), take.truncated, status, pill,
                    )
                    if (!take.writer.save(timeline)) take.writer.discard()
                } else {
                    take.writer.discard()
                }
                unsaved.remove(take.id)
            }
            sweepNow(journalIds)
        }
    }

    /** Removes what the limits no longer allow. Runs on the worker. */
    fun sweep(journalIds: () -> Set<String>) {
        worker.post(0) { sweepNow(journalIds) }
    }

    /**
     * Removes every saved recording and returns how many went. A recording still being made, or not yet written,
     * is kept and goes on, and so is one whose session still has a row in [journalIds]. It holds the same lock as a
     * sweep, so a recording cannot start between choosing what to keep and deleting. [journalIds] is read under that
     * lock: a take leaves the unsaved set under it only after its row was written, so a session that ends meanwhile
     * keeps its row and its recording together.
     */
    fun deleteAll(journalIds: () -> Set<String>): Int =
        synchronized(this) { store.deleteAll(unsaved.toSet() + journalIds()) }

    /**
     * The agent was stopped. No further picture is taken, and a recording that ends after this is written
     * at once rather than after a last picture.
     */
    @Synchronized
    fun halt() {
        halted = true
        current?.let {
            it.cancelAfter?.invoke()
            it.cancelAfter = null
        }
    }

    private fun sweepNow(journalIds: () -> Set<String>) {
        val keep = journalIds()
        // Held across the sweep so a recording cannot start between choosing what to protect and deleting.
        synchronized(this) { store.sweep(keep, unsaved.toSet()) }
    }

    private fun open(sessionId: String): Take? {
        if (halted) return null
        current?.let { open ->
            if (open.id == sessionId) return open
            // A session that never closed has no journal row to be watched from.
            open.cancelAfter?.invoke()
            open.closed = true
            open.writer.discard()
            unsaved.remove(open.id)
            current = null
        }
        val writer = store.writer(sessionId) ?: return null
        changed = false
        unsaved.add(sessionId)
        return Take(sessionId, writer).also { current = it }
    }

    private fun frame(take: Take, at: Long, taken: () -> Unit = {}, valid: () -> Boolean = { true }) {
        synchronized(this) {
            if (halted || take.closed || take.stillsStopped) return
        }
        changed = false
        refusal()?.let { reason ->
            slate(take, at, reason)
            return
        }
        val from = now()
        val result = capture {
            readMs = now() - from
            unwaited.set(0)
            changed = false
            taken()
        }
        when (result) {
            // The agent had the screenshot slot. The screen still needs a picture at the next chance.
            StillResult.Skipped -> changed = true
            StillResult.Failed -> slate(take, at, RecordingTimeline.UNAVAILABLE)
            is StillResult.Shot -> {
                if (!valid()) {
                    changed = true
                    return
                }
                // Something private may have appeared while the screenshot was being taken.
                refusal()?.let { reason ->
                    slate(take, at, reason)
                    return
                }
                synchronized(this) {
                    if (take.closed) return
                    val name = take.writer.add(result.bytes)
                    if (name == null) {
                        take.stillsStopped = true
                        take.truncated = true
                        addSlate(take, at, RecordingTimeline.LIMIT)
                    } else if (take.frames.lastOrNull()?.still != name) {
                        take.frames.add(RecordedFrame(at, name, null, result.width, result.height))
                    }
                }
            }
        }
    }

    @Synchronized
    private fun slate(take: Take, at: Long, reason: String) {
        if (!take.closed) addSlate(take, at, reason)
    }

    private fun addSlate(take: Take, at: Long, reason: String) {
        if (take.frames.lastOrNull()?.slate != reason) take.frames.add(RecordedFrame(at, slate = reason))
    }

    companion object {
        /** After the live highlight has faded and the screen has settled. */
        const val AFTER_MS = 900L
        const val BEFORE_WAIT_MS = 200L
        /** How many actions in a row may go without waiting for a picture before one waits again. */
        const val MAX_UNWAITED = 3
        private const val WAITING = 0
        private const val TAKEN = 1
        private const val EXPIRED = 2
    }
}
