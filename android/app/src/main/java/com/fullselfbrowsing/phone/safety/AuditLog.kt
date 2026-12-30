package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.record.PackageMemory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * Quick task 261216-600 (D-05): what the agent was refused or allowed, kept on this phone only. A ring of
 * [MAX_ENTRIES] rows in [FILE] under the app's files directory, each holding exactly a time, a package, a tool,
 * an effect kind, a consent word and an outcome code. Every field is checked against a closed shape before it
 * is kept, so typed text, values, refs, screen labels, vault ids and shortcut ids never reach the file: the
 * function only takes those six typed fields, and anything that does not fit becomes a fixed placeholder.
 *
 * Writes go to [TEMP] and are renamed over [FILE] on [persist], one thread, so a caller on the frame thread never
 * waits on the disk. The same row seen again within [REPEAT_MS] is dropped, whatever came between, so a looping
 * agent cannot flush the ring.
 */
class AuditLog(
    private val dir: File,
    private val persist: Executor = Executors.newSingleThreadExecutor { task ->
        Thread(task, "fsb-audit").apply { isDaemon = true }
    },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    data class Entry(
        val time: Long,
        val pkg: String,
        val tool: String,
        val effect: String,
        val consent: String,
        val outcome: String,
    )

    private val changes = MutableStateFlow(0)

    /** Bumped on every kept row and on a clear, so a screen can read the log again. */
    val revision: StateFlow<Int> get() = changes

    // Guarded by this. Null until the file is read; then oldest first.
    private var ring: ArrayList<Entry>? = null
    // Guarded by this. Rows kept before the file was read: a record never reads it on the caller's thread.
    private val early = ArrayList<Entry>()
    private val lastWritten = HashMap<List<String>, Long>()

    /**
     * Keeps one row. [capability] lets the tool be a capability slug reduced by [capabilityTool]; anything else must
     * be one of [TOOLS], or it is kept as "other".
     */
    @Synchronized
    fun record(pkg: String, tool: String, effect: String, consent: String, outcome: String, capability: Boolean = false) {
        val now = clock()
        val entry = sanitized(now, pkg, tool, effect, consent, outcome, capability)
        val key = listOf(entry.pkg, entry.tool, entry.effect, entry.consent, entry.outcome)
        lastWritten.entries.removeAll { (_, at) -> now < at || now - at >= REPEAT_MS }
        if (key in lastWritten) return
        lastWritten[key] = now
        changes.value += 1
        val rows = ring
        if (rows == null) {
            // The first record can come from the main thread, so the file is read on the persist thread (review IN-02).
            early.add(entry)
            persist.execute { settle(write = true) }
            return
        }
        rows.add(entry)
        while (rows.size > MAX_ENTRIES) rows.removeAt(0)
        val copy = ArrayList(rows)
        persist.execute { write(copy) }
    }

    /** Reads the file on the persist thread, so no later record or read waits for it on its own (review IN-02). */
    fun warm() = persist.execute { settle(write = false) }

    /** On the persist thread: reads the file outside the lock if it is not read yet, adds the early rows, and writes. */
    private fun settle(write: Boolean) {
        val fresh = if (synchronized(this) { ring != null }) null else read()
        val copy = synchronized(this) {
            if (ring == null) ring = merged(fresh ?: ArrayList())
            if (write) ArrayList(ring!!) else null
        }
        if (copy != null) write(copy)
    }

    /** Called with the lock held: the rows read from the file, then the early rows, at most [MAX_ENTRIES]. */
    private fun merged(rows: ArrayList<Entry>): ArrayList<Entry> {
        rows.addAll(early)
        early.clear()
        while (rows.size > MAX_ENTRIES) rows.removeAt(0)
        return rows
    }

    /** Oldest first, at most [MAX_ENTRIES]. */
    @Synchronized
    fun entries(): List<Entry> = ArrayList(loaded())

    /** Newest first. */
    @Synchronized
    fun recent(limit: Int): List<Entry> = loaded().asReversed().take(limit.coerceAtLeast(0))

    /**
     * FSB's export envelope: `{"exportedAt": now, "entries": [...]}`, oldest first. Each row's consent is one of
     * [CONSENTS], so a held action no one answered exports as "timeout" or "cancelled", never as "declined".
     */
    @Synchronized
    fun exportJson(now: Long): String =
        JSONObject().put("exportedAt", now).put("entries", encode(loaded())).toString(2)

    @Synchronized
    fun clear() {
        ring = ArrayList()
        early.clear()
        lastWritten.clear()
        changes.value += 1
        persist.execute {
            File(dir, FILE).delete()
            File(dir, TEMP).delete()
        }
    }

    /** Called with the lock held, by a reader such as the Safeguard tab, which reads off the main thread. */
    private fun loaded(): ArrayList<Entry> = ring ?: merged(read()).also { ring = it }

    private fun read(): ArrayList<Entry> {
        val rows = ArrayList<Entry>()
        val file = File(dir, FILE)
        val array = runCatching {
            if (!file.isFile || file.length() > MAX_BYTES) null else JSONArray(file.readText())
        }.getOrNull() ?: return rows
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            if (KEYS.any { !item.has(it) }) continue
            val time = item.opt("time") as? Number ?: continue
            val values = KEYS.drop(1).map { item.opt(it) as? String }
            if (values.any { it == null }) continue
            // A row was checked when it was written. It is checked again: a known tool, or else a capability's.
            val tool = values[1]!!
            rows += sanitized(time.toLong(), values[0]!!, tool, values[2]!!, values[3]!!, values[4]!!, tool !in TOOLS)
        }
        while (rows.size > MAX_ENTRIES) rows.removeAt(0)
        return rows
    }

    private fun write(rows: List<Entry>) {
        val file = File(dir, FILE)
        val temp = File(dir, TEMP)
        try {
            dir.mkdirs()
            temp.writeText(encode(rows).toString())
            Files.move(temp.toPath(), file.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
        } catch (_: Exception) {
            // The rows stay in memory; the next write tries again.
            temp.delete()
        }
    }

    private fun encode(rows: List<Entry>): JSONArray {
        val array = JSONArray()
        rows.forEach {
            array.put(
                JSONObject()
                    .put("time", it.time)
                    .put("package", it.pkg)
                    .put("tool", it.tool)
                    .put("effect", it.effect)
                    .put("consent", it.consent)
                    .put("outcome", it.outcome),
            )
        }
        return array
    }

    companion object {
        const val FILE = "phone-audit.json"
        const val TEMP = "phone-audit.json.new"
        const val MAX_ENTRIES = 200
        const val MAX_BYTES = 262_144
        const val REPEAT_MS = 10_000L
        /**
         * The consent words a row may carry. "approved" and "declined" are the owner's answer to a held action;
         * "timeout" is a prompt no one answered in time and "cancelled" one the phone closed, as on a dropped socket,
         * so neither reads as the owner's no (review IN-04). "granted" and "denied" answer an Ask request. [BYPASSED] is
         * an action that would have asked the owner and ran without asking.
         */
        val CONSENTS = setOf(
            "auto", "ask", "off", "blocked", "approved", "declined", "timeout", "cancelled", "granted", "denied", BYPASSED,
        )

        /** The consent of an action that Bypass permissions let through (quick task 261228-03e). */
        const val BYPASSED = "bypassed"

        /** The six keys of a row, in the file and in the export. */
        internal val KEYS = listOf("time", "package", "tool", "effect", "consent", "outcome")

        /**
         * The tool names a row may carry: the tools the phone handles, named as the phone receives them (review
         * WR-07). A value that is not one of these, such as text an agent put in the tool field, is kept as "other".
         */
        val TOOLS: Set<String> = setOf(
            // ActionExecutor's tools.
            "click", "toggleCheckbox", "doubleClick", "cdpClickAndHold", "type", "clearInput", "cdpInsertText",
            "pressEnter", "focus", "selectTextRange", "scroll", "back", "go_back", "cdpClickAt", "cdpDoubleClickAt",
            "cdpDrag", "cdpScrollAt", "cdpDragVariableSpeed", "dragdrop", "keyPress", "rightClick", "selectOption",
            "scrollToTop", "scrollToBottom", "scrollToElement", "navigate", "open_tab", "switch_tab", "close_tab",
            // The names SafetySupervisor reads as typing.
            "type_text", "insert_text", "ime_commit",
            // Reads.
            "getText", "getAttribute", "get_text", "get_attribute", "capture_screenshot", "get_page_snapshot",
            "read_page", "get_dom_snapshot", "list_tabs",
            // The vault, capabilities, triggers, and the owner's Grant and Deny.
            "list_credentials", "fill_credential", "list_payments", "use_payment_method", "invoke_capability",
            "trigger", "grant", "deny",
        )

        private const val MAX_PACKAGE = 255

        /** A capability row's tool: a shortcut or a reply as its kind only, or a static slug, which is dotted. */
        private val capabilityKinds = setOf("shortcut", "remote-input")
        private val slugTool = Regex("[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)+")
        private const val MAX_SLUG = 180
        private val effects = Effect.entries.map { it.name.lowercase() }.toSet() + "read"

        /**
         * The tool a capability's row names. A shortcut's id can carry a contact or a phone number, and a reply's
         * names one conversation, so both are kept as their kind only. A static slug is a fixed name.
         */
        fun capabilityTool(slug: String): String =
            if (slug.startsWith("shortcut.")) "shortcut"
            else if (slug.startsWith("remote-input.")) "remote-input"
            else slug

        internal fun sanitized(
            time: Long,
            pkg: String,
            tool: String,
            effect: String,
            consent: String,
            outcome: String,
            capability: Boolean,
        ): Entry = Entry(
            time = time,
            pkg = pkg.takeIf { it.length <= MAX_PACKAGE && PackageMemory.packagePattern.matches(it) } ?: "",
            tool = tool.takeIf {
                if (capability) it in capabilityKinds || (it.length <= MAX_SLUG && slugTool.matches(it)) else it in TOOLS
            } ?: "other",
            effect = effect.takeIf { it in effects } ?: "unsure",
            consent = consent.takeIf { it in CONSENTS } ?: "other",
            outcome = outcome.takeIf { it == "ok" || it in ResultWords.codes } ?: "error",
        )

        @Volatile var current: AuditLog? = null
            private set

        /** The process's one log, in [filesDir]. */
        @Synchronized
        fun install(filesDir: File): AuditLog = current ?: AuditLog(filesDir).also { current = it }

        /** Tests only: puts a log in place, or takes it away with null. */
        @Synchronized
        internal fun use(log: AuditLog?) {
            current = log
        }
    }
}
