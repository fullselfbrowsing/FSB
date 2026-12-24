package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.safety.DataMark
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.Locale
import java.util.UUID

internal class PackageMemory(
    private val file: File,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private var entries = read()
    private val visited = LinkedHashMap<String, MutableSet<String>>()

    @Synchronized
    fun observed(pkg: String, tool: String) {
        val summary = summaries[tool] ?: return
        if (!packagePattern.matches(pkg) || visited.size >= MAX_ENTRIES && pkg !in visited) return
        visited.getOrPut(pkg) { linkedSetOf() }.add(summary)
    }

    @Synchronized
    fun finish(pkg: String?, status: String) {
        if (status !in statuses) return
        val packages = visited.ifEmpty {
            if (pkg != null && packagePattern.matches(pkg)) linkedMapOf(pkg to linkedSetOf()) else linkedMapOf()
        }
        val time = now()
        val additions = packages.map { (name, actions) ->
            val actionLine = actions.joinToString(", ")
            val text = if (actionLine.isEmpty()) "Task $status" else "Task $status. Actions: $actionLine"
            MemoryEntry(UUID.randomUUID().toString(), name, time, text)
        }
        visited.clear()
        if (additions.isEmpty()) return
        val next = (entries + additions).takeLast(MAX_ENTRIES)
        val persisted = persist(next)
        if (persisted != null) entries = persisted
    }

    /**
     * Entries for [pkg], or for every app when it is null. [prefer] is the app in front: its entries rank
     * ahead of another app's with the same match.
     */
    @Synchronized
    fun search(pkg: String?, query: String, top: Int, prefer: String? = null): List<Map<String, Any>> {
        val searchTerms = terms(query)
        val time = now()
        return entries.asSequence()
            .filter { pkg == null || it.pkg == pkg }
            .map { entry ->
                val overlap = terms(entry.text + " " + entry.pkg).intersect(searchTerms).size
                val age = (time - entry.time).coerceAtLeast(0L) / DAY.toDouble()
                Triple(entry, overlap, overlap + 1.0 / (2.0 + age) + if (entry.pkg == prefer) 0.5 else 0.0)
            }
            .filter { (_, overlap, _) -> searchTerms.isEmpty() || overlap >= 1 }
            .map { (entry, _, score) -> entry to score }
            .sortedByDescending { it.second }
            .take(top.coerceIn(1, 25))
            .map { (entry, score) ->
                mapOf(
                    "id" to entry.id,
                    "package" to entry.pkg,
                    "type" to "task",
                    "text" to DataMark.wrap(entry.text),
                    "timestamp" to entry.time,
                    "score" to score,
                )
            }.toList()
    }

    /** Forgets every app: the entries, what the session in progress has visited, the file and its temporary copy. */
    @Synchronized
    fun clear() {
        entries = emptyList()
        visited.clear()
        file.delete()
        File(file.parentFile, "${file.name}.new").delete()
    }

    @Synchronized
    fun stats(pkg: String?): Map<String, Any> {
        val scope = entries.filter { pkg == null || it.pkg == pkg }
        return mapOf(
            "totalCount" to scope.size,
            "typeBreakdown" to mapOf("task" to scope.size),
            "storageBytes" to scope.sumOf { it.line().toByteArray().size + 1 },
            "maxEntries" to MAX_ENTRIES,
            "maxBytes" to MAX_BYTES,
        )
    }

    private fun read(): List<MemoryEntry> {
        if (!file.isFile || file.length() > MAX_BYTES) return emptyList()
        return try {
            file.useLines { lines ->
                lines.mapNotNull { line ->
                    val fields = line.split('\t', limit = 4)
                    val time = fields.getOrNull(2)?.toLongOrNull()
                    if (fields.size == 4 && time != null && packagePattern.matches(fields[1])) {
                        MemoryEntry(fields[0], fields[1], time, fields[3])
                    } else null
                }.toList().takeLast(MAX_ENTRIES)
            }
        } catch (_: IOException) {
            emptyList()
        }
    }

    private fun persist(next: List<MemoryEntry>): List<MemoryEntry>? {
        val lines = next.map { it.line() + "\n" }
        var remaining = MAX_BYTES
        val keep = lines.asReversed().takeWhile { line ->
            remaining -= line.toByteArray().size
            remaining >= 0
        }.size
        val temp = File(file.parentFile, "${file.name}.new")
        return try {
            file.parentFile?.mkdirs()
            temp.writeText(lines.takeLast(keep).joinToString(""))
            Files.move(temp.toPath(), file.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
            next.takeLast(keep)
        } catch (_: IOException) {
            temp.delete()
            null
        }
    }

    private data class MemoryEntry(val id: String, val pkg: String, val time: Long, val text: String) {
        fun line(): String = listOf(id, pkg, time, text).joinToString("\t")
    }

    companion object {
        /** Under the app's private files directory. */
        const val FILE = "package-memory.tsv"
        const val MAX_ENTRIES = 500
        const val MAX_BYTES = 8 * 1024 * 1024
        private const val DAY = 86_400_000L
        val packagePattern = Regex("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+")
        private val statusWords = Regex("[\\p{L}\\p{N}]+")
        private val statuses = setOf("completed", "partial", "failed")
        private val summaries = mapOf(
            "click" to "tapped control", "doubleClick" to "double-tapped control",
            "cdpClickAt" to "tapped screen", "focus" to "focused field",
            "type" to "entered text", "type_text" to "entered text", "cdpInsertText" to "entered text",
            "scroll" to "scrolled", "scrollToElement" to "scrolled to control",
            "go_back" to "went back", "back" to "went back", "navigate" to "opened app",
            "switchTab" to "switched app", "switch_tab" to "switched app", "open_tab" to "opened app",
            "close_tab" to "went home", "keyPress" to "pressed a key", "pressEnter" to "pressed enter",
            "cdpScrollAt" to "scrolled", "scrollToTop" to "scrolled", "scrollToBottom" to "scrolled",
            "cdpDoubleClickAt" to "double-tapped screen", "cdpClickAndHold" to "long-pressed control",
            "toggleCheckbox" to "toggled control", "clearInput" to "cleared field", "cdpDrag" to "dragged",
            "cdpDragVariableSpeed" to "dragged", "dragdrop" to "dragged", "selectTextRange" to "selected text",
            "rightClick" to "tapped control", "selectOption" to "chose an option",
        )

        private fun terms(text: String): Set<String> =
            statusWords.findAll(text.lowercase(Locale.ROOT).take(2_048)).map { it.value }.toSet()
    }
}
