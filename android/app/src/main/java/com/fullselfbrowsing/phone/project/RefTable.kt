package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import java.util.IdentityHashMap

/**
 * Hands out `eN` refs. A ref stands for a key: the node's window, resource id, class and label. When two
 * nodes of one window share that key, each copy is told apart by where it sits on screen, a 50 px bucket,
 * the tie-breaker the architecture names. Keys are always computed over a whole tree, so the snapshot, a
 * read and an action resolve a ref the same way, and a ref never silently lands on a sibling.
 */
class RefTable {
    private val keyToRef = LinkedHashMap<String, String>()
    private val refToKey = LinkedHashMap<String, String>()
    private var liveKeys: Set<String>? = null
    private var published: Map<UiNode, String> = emptyMap()
    private var next = 1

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
    }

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
        if (!unique.isNullOrBlank()) return "uid:$unique"
        val label = if (secret(node)) {
            ""
        } else {
            normalize(node.text.ifBlank { node.contentDescription }.ifBlank { firstDescendantText(node) })
        }
        return "${node.windowId}|${node.resourceId}|${node.className}|$label"
    }

    internal fun keysOf(nodes: List<UiNode>): Map<UiNode, String> {
        val order = ArrayList<Pair<UiNode, String>>()
        fun walk(node: UiNode) {
            order.add(node to primaryKey(node))
            node.children.forEach(::walk)
        }
        nodes.forEach(::walk)
        val counts = HashMap<String, Int>()
        order.forEach { (_, base) -> counts[base] = (counts[base] ?: 0) + 1 }
        val seen = HashMap<String, Int>()
        val keys = IdentityHashMap<UiNode, String>()
        for ((node, base) in order) {
            if (counts[base] == 1) {
                keys[node] = base
                continue
            }
            val bucketed = "$base@${node.bounds.left / BUCKET_PX},${node.bounds.top / BUCKET_PX}"
            val copy = seen[bucketed] ?: 0
            seen[bucketed] = copy + 1
            keys[node] = if (copy == 0) bucketed else "$bucketed#$copy"
        }
        return keys
    }

    /** The first label under a node that has none of its own, so a settings row is keyed by its title. */
    private fun firstDescendantText(node: UiNode): String {
        for (child in node.children) {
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
        return node.password || PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription))
    }

    private fun normalize(value: String): String {
        return value.trim().replace(Regex("\\s+"), " ").lowercase()
    }

    private companion object {
        const val BUCKET_PX = 50
        const val LABEL_CHARS = 80
    }
}
