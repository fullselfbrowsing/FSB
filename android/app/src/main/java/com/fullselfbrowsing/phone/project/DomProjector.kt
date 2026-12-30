package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.TypedSecrets

/** get_dom_snapshot: the same elements the snapshot lists, in the extension's element shape. */
object DomProjector {
    fun project(nodes: List<UiNode>, cap: Int, secrets: TypedSecrets = TypedSecrets()): String {
        val fixture = Fixture(nodes = nodes, packageName = "", appLabel = "", activity = "")
        return render(Projector(secrets = secrets).collect(fixture, cap, addresses = true).elements)
    }

    /** Names and values arrive already masked by [Projector.collect]. */
    fun render(elements: List<Element>): String {
        val body = elements.joinToString(",") { element ->
            val state = when {
                !element.enabled -> "disabled"
                element.checked -> "checked"
                else -> "enabled"
            }
            val position = "${element.bounds.left},${element.bounds.top}"
            // A link's `href` and an image's `src` go last, under the names the extension's snapshot gives them, and
            // only where the element has one: every other element keeps the shape it had. A link that holds one
            // picture has both.
            val address = buildString {
                if (element.href.isNotEmpty()) append(""","href":"${json(element.href)}"""")
                if (element.src.isNotEmpty()) append(""","src":"${json(element.src)}"""")
            }
            """{"elementId":"${json(element.ref)}","type":"${json(element.role)}","text":"${json(element.value ?: element.name)}","position":"$position","interactionState":"$state","accessibilityName":"${json(element.name)}","implicitRole":"${json(element.role)}","selectors":[]$address}"""
        }
        return DataMark.wrap("[$body]")
    }

    fun cap(raw: String): Int {
        val values = Regex(""""maxElements"\s*:\s*(\d+)""")
            .findAll(raw)
            .map { it.groupValues[1].toInt() }
            .filter { it > 0 }
            .toList()
        return if (values.isEmpty()) 2000 else values.min()
    }

    private fun json(value: String): String {
        val safe = DataMark.neutralize(value)
        return buildString {
            for (ch in safe) {
                when (ch) {
                    '\\' -> append("\\\\")
                    '"' -> append("\\\"")
                    '\n' -> append("\\n")
                    '\r' -> append("\\r")
                    else -> append(ch)
                }
            }
        }
    }
}
