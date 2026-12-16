package com.fullselfbrowsing.phone.vault

/**
 * The ticks of "Groups agents can use" and the import preview: a port of FSB's groupPicker (`extension/ui/
 * vault-page.js` at 83b9b3ba, 2120 to 2181). groups is the index's tree, root first and each group before its
 * subgroups; on maps a group id to its tick, and an id it does not name is ticked.
 *
 * A group turned off greys out the groups inside it, which follow it. The root is the exception: its row stands for
 * the entries in no group and covers only those, so unticking the root disables nothing below it. That is how
 * VaultModel.inDeniedGroup already treats a denied root, and how FSB's agents see it.
 */
/** One group's setting for agents, FSB's { id, agents }: agents false turns it off. */
internal data class GroupChoice(val id: String, val agents: Boolean)

internal object GroupTicks {
    private fun open(on: Map<String, Boolean>, id: String): Boolean = on[id] != false

    /** Whether every group above id, the root excepted, is ticked. */
    fun reachable(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean {
        val root = groups.firstOrNull()?.id ?: return true
        val parents = HashMap<String, String?>(groups.size * 2)
        for (group in groups) parents[group.id] = group.parentId
        var parent = parents[id]
        // A tree read from the index has no cycle; the bound keeps a damaged one from looping.
        var steps = 0
        while (parent != null && parent != root && steps <= groups.size) {
            if (!open(on, parent)) return false
            parent = parents[parent]
            steps += 1
        }
        return true
    }

    /** reachable for every group in one pass, parents before children, for a screen that draws them all. */
    fun reachableAll(groups: List<IndexGroup>, on: Map<String, Boolean>): Map<String, Boolean> {
        val root = groups.firstOrNull()?.id ?: return emptyMap()
        val reach = HashMap<String, Boolean>(groups.size * 2)
        for (group in groups) {
            val parent = group.parentId
            reach[group.id] = when {
                parent == null || parent == root -> true
                else -> (reach[parent] ?: reachable(groups, on, parent)) && open(on, parent)
            }
        }
        return reach
    }

    /** A group under one that is off cannot be ticked. */
    fun disabled(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean = !reachable(groups, on, id)

    /**
     * Whether agents may use the entries directly in id: the root by its own tick alone, any other group by its
     * tick and every group above it.
     */
    fun allowed(groups: List<IndexGroup>, on: Map<String, Boolean>, id: String): Boolean {
        val root = groups.firstOrNull()?.id
        return if (id == root) open(on, id) else open(on, id) && reachable(groups, on, id)
    }

    /** The unticked groups. The import's choices start from it; Groups agents can use stores choices instead. */
    fun deniedFrom(groups: List<IndexGroup>, on: Map<String, Boolean>): Set<String> =
        groups.filterNot { open(on, it.id) }.mapTo(LinkedHashSet()) { it.id }

    /**
     * FSB's groupPicker choices(): each group that is off now, and each that was off when the screen opened
     * ([wasOn]) and is on again. A group the owner did not change and that was on is not named, so the stored set
     * keeps whatever it holds for it, a group this screen never showed included.
     */
    fun choices(groups: List<IndexGroup>, on: Map<String, Boolean>, wasOn: Map<String, Boolean>): List<GroupChoice> =
        groups.filter { !open(on, it.id) || !open(wasOn, it.id) }.map { GroupChoice(it.id, open(on, it.id)) }

    /**
     * FSB's withChoices: [denied] with each choice applied, an on removed and an off added. Null past [max], FSB's
     * "Too many groups are turned off", since dropping an id would open a group the owner turned off.
     */
    fun withChoices(denied: Set<String>, choices: List<GroupChoice>, max: Int): Set<String>? {
        val next = LinkedHashSet(denied)
        for (choice in choices) if (choice.agents) next.remove(choice.id) else next.add(choice.id)
        return if (next.size > max) null else next
    }

    /** The ticks a stored denied set gives: every group ticked but the denied ones. */
    fun ticksOf(groups: List<IndexGroup>, denied: Set<String>): Map<String, Boolean> =
        groups.associate { it.id to (it.id !in denied) }
}
