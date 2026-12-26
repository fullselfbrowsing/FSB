package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import java.util.IdentityHashMap

/**
 * Hands out `eN` refs. A ref stands for a key: the node's window, resource id, class and label. When two
 * nodes of one window share that key, each copy is told apart first by the title of the row it sits in,
 * then by how many copies there are and where each sits on screen, a 50 px bucket, the tie-breaker the
 * architecture names. A copy added or removed changes the count, so every copy's ref goes stale rather
 * than sliding onto a sibling. Keys are always computed over a whole tree, so the snapshot, a read and an
 * action resolve a ref the same way.
 *
 * A window too long to read whole ([UiNode.partial]) cannot say how many copies there are: the only "Delete" on screen
 * may be another one than before a scroll. There every node is told apart, by its row's title and by the child indexes
 * down to it, which a scroll leaves as they are (quick task 261224-2y0).
 */
class RefTable {
    private val keyToRef = LinkedHashMap<String, String>()
    private val refToKey = LinkedHashMap<String, String>()
    private var liveKeys: Set<String>? = null
    private var published: Map<UiNode, String> = emptyMap()
    /** Where each published key sat: its window and the child indexes down to it, with the node seen there. */
    private var places: Map<String, Place> = emptyMap()
    private var next = 1

    /** A published node's window, path from the window root, and the node as it was captured. */
    class Place(val windowId: Int, val path: List<Int>, val node: UiNode)

    @Synchronized
    fun assign(node: UiNode): String {
        val key = published[node] ?: primaryKey(node)
        val existing = keyToRef[key]
        if (existing != null) return existing
        val ref = "e$next"
        next += 1
        keyToRef[key] = ref
        refToKey[ref] = key
        return ref
    }

    @Synchronized
    fun publish(nodes: List<UiNode>) {
        val keys = keysOf(nodes)
        published = keys
        liveKeys = HashSet(keys.values)
        val found = HashMap<String, Place>()
        fun walk(node: UiNode, windowId: Int, path: List<Int>) {
            keys[node]?.let { found.putIfAbsent(it, Place(windowId, path, node)) }
            node.children.forEach { walk(it, windowId, path + it.index) }
        }
        nodes.forEach { walk(it, it.windowId, emptyList()) }
        places = found
        prune()
    }

    /**
     * Forgets every ref, as a protected session does when it wakes the phone (quick task 261216-j18): the screen
     * behind the lock is not the one the refs named. The counter is kept, so an old `eN` reads stale and never names
     * a node of the new screen.
     */
    @Synchronized
    fun clear() {
        keyToRef.clear()
        refToKey.clear()
        liveKeys = null
        published = emptyMap()
        places = emptyMap()
    }

    /** Where [key] was in the last published tree, for a quick walk to it on the live screen. */
    @Synchronized
    fun placeOf(key: String): Place? = places[key]

    @Synchronized
    fun resolve(ref: String, sink: () -> Unit = {}): String {
        val key = refToKey[ref] ?: return "refStale"
        val live = liveKeys
        if (live != null && key !in live) return "refStale"
        return ref
    }

    @Synchronized
    fun keyFor(ref: String): String? {
        val key = refToKey[ref] ?: return null
        val live = liveKeys
        if (live != null && key !in live) return null
        return key
    }

    /** The node in [nodes] that [key] names, or null. */
    fun locate(nodes: List<UiNode>, key: String): UiNode? {
        return keysOf(nodes).entries.firstOrNull { it.value == key }?.key
    }

    /** Child indexes from [root] down to the node [key] names, or null. An empty list is the root itself. */
    fun pathTo(root: UiNode, key: String): List<Int>? {
        val keys = keysOf(listOf(root))
        val path = ArrayList<Int>()
        fun walk(node: UiNode): Boolean {
            if (keys[node] == key) return true
            for (child in node.children) {
                path.add(child.index)
                if (walk(child)) return true
                path.removeAt(path.size - 1)
            }
            return false
        }
        return if (walk(root)) path.toList() else null
    }

    /** A node's key before any tie-break. */
    fun primaryKey(node: UiNode): String {
        val unique = node.uniqueId
        if (!unique.isNullOrBlank()) return "uid:${escape(unique)}"
        return "${node.windowId}|${escape(node.resourceId)}|${escape(node.className)}|${escape(label(node))}"
    }

    /**
     * What names a node in its key. A text field is named by its hint, not by what is typed in it, and a
     * list by its description, not by the item that happens to be first, so neither changes as it is used.
     * Codes and passwords never become part of a key.
     */
    private fun label(node: UiNode): String {
        if (secret(node)) return ""
        val own = when {
            node.editable -> node.hint.ifBlank { node.contentDescription }
            node.scrollable -> node.contentDescription
            else -> node.text.ifBlank { node.contentDescription }.ifBlank { firstDescendantText(node) }
        }
        return normalize(own)
    }

    internal fun keysOf(nodes: List<UiNode>): Map<UiNode, String> {
        val order = ArrayList<Triple<UiNode, String, List<UiNode>>>()
        fun walk(node: UiNode, ancestors: List<UiNode>, path: String?) {
            val base = primaryKey(node)
            val placed = if (path == null || !node.uniqueId.isNullOrBlank()) base else
                "$base^${escape(rowTitle(node, ancestors.takeLastWhile { !it.scrollable }, emptyList()))}/p=$path"
            order.add(Triple(node, placed, ancestors))
            val below = ancestors + node
            node.children.forEach { child -> walk(child, below, path?.let { "$it.${child.index}" }) }
        }
        nodes.forEach { walk(it, emptyList(), if (it.partial) "" else null) }
        val groups = order.groupBy { it.second }
        // Copies are told apart by the title of the row each sits in: "delete" under "alice" or under "bob".
        val placed = order.map { (node, base, ancestors) ->
            val group = groups.getValue(base)
            if (group.size == 1) Pair(node, base) else {
                val others = group.filter { it.first !== node }.map { it.third }
                Pair(node, "$base^${escape(rowTitle(node, ancestors, others))}")
            }
        }
        val placedCounts = HashMap<String, Int>()
        placed.forEach { (_, key) -> placedCounts[key] = (placedCounts[key] ?: 0) + 1 }
        val seen = HashMap<String, Int>()
        val keys = IdentityHashMap<UiNode, String>()
        val taken = HashSet<String>()
        for ((node, key) in placed) {
            var final = key
            val copies = placedCounts[key] ?: 1
            if (copies > 1) {
                // The count is part of the key, so a copy that comes or goes makes every copy's ref stale.
                val bucketed = "$key/n=$copies@${Math.floorDiv(node.bounds.left, BUCKET_PX)},${Math.floorDiv(node.bounds.top, BUCKET_PX)}"
                val copy = seen[bucketed] ?: 0
                seen[bucketed] = copy + 1
                final = if (copy == 0) bucketed else "$bucketed#$copy"
            }
            // Labels are escaped, so this only guards against a key repeating by some other route.
            var extra = 1
            val base = final
            while (!taken.add(final)) final = "$base~${extra++}"
            keys[node] = final
        }
        return keys
    }

    /**
     * The title of the row a node sits in: the nearest container with a label of its own, or with text
     * under it, other than the node's own label. Only containers that hold no other copy count, so the
     * list holding every row, whose first text changes as it scrolls, never names one of them.
     */
    private fun rowTitle(node: UiNode, ancestors: List<UiNode>, others: List<List<UiNode>>): String {
        val own = label(node)
        for (ancestor in ancestors.asReversed()) {
            if (others.any { path -> path.any { it === ancestor } }) return ""
            val title = if (ancestor.editable || ancestor.scrollable || secret(ancestor)) "" else
                normalize(ancestor.text.ifBlank { ancestor.contentDescription })
            if (title.isNotEmpty() && title != own) return title
            val inside = textExcept(ancestor, own)
            if (inside.isNotEmpty()) return inside
        }
        return ""
    }

    /** The first text under [node] other than [own], skipping text fields and codes. */
    private fun textExcept(node: UiNode, own: String): String {
        for (child in node.children) {
            if (child.editable) continue
            if (!secret(child)) {
                val text = normalize(child.text.ifBlank { child.contentDescription }.take(LABEL_CHARS))
                if (text.isNotEmpty() && text != own) return text
            }
            val nested = textExcept(child, own)
            if (nested.isNotEmpty()) return nested
        }
        return ""
    }

    /**
     * The first label under a node that has none of its own, so a settings row is keyed by its title. A
     * text field's typed text and a code are never used.
     */
    private fun firstDescendantText(node: UiNode): String {
        for (child in node.children) {
            if (child.editable) continue
            if (!secret(child)) {
                val own = child.text.ifBlank { child.contentDescription }
                if (own.isNotBlank()) return own.take(LABEL_CHARS)
            }
            val nested = firstDescendantText(child)
            if (nested.isNotBlank()) return nested
        }
        return ""
    }

    private fun secret(node: UiNode): Boolean {
        return node.password || PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription)) ||
            PasswordMask.looksLikeCode(node.text) || PasswordMask.looksLikeCode(node.contentDescription)
    }

    /** Keeps the maps from growing without end: refs no longer on screen are forgotten past a limit. */
    private fun prune() {
        if (refToKey.size <= MAX_REFS) return
        val live = liveKeys ?: return
        val gone = refToKey.filterValues { it !in live }.keys
        gone.forEach { ref -> refToKey.remove(ref)?.let(keyToRef::remove) }
    }

    private companion object {
        const val BUCKET_PX = 50
        const val LABEL_CHARS = 80
        const val MAX_REFS = 4_096
        val whitespace = Regex("\\s+")

        fun normalize(value: String): String = value.trim().replace(whitespace, " ").lowercase()

        /** Escapes the characters keys are built with, so no label can spell another node's key. */
        fun escape(value: String): String =
            value.replace("%", "%25").replace("|", "%7C").replace("@", "%40").replace("#", "%23")
                .replace("^", "%5E").replace("/", "%2F").replace("~", "%7E")
    }
}
