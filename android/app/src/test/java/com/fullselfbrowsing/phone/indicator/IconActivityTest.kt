package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.indicator.IconActivity.Form
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Each bridge frame starts the motion the extension's `_noteIconActivity` would start for it. */
class IconActivityTest {
    private data class Tool(val name: String, val readOnly: Boolean, val verbs: List<String>)

    @Test
    fun readFramesOrbitAndOtherWorkSweeps() {
        for (type in listOf("mcp:get-page-snapshot", "mcp:read-page", "mcp:get-dom", "mcp:capture-screenshot",
            "mcp:get-tabs", "mcp:task-status", "mcp:get-diagnostics")) {
            assertEquals(type, Form.ORBIT, IconActivity.of(type, null))
        }
        for (type in listOf("mcp:go-back", "mcp:start-visual-session", "mcp:end-visual-session")) {
            assertEquals(type, Form.SWEEP, IconActivity.of(type, null))
        }
        assertEquals(Form.SWEEP, IconActivity.of("mcp:execute-action", "click"))
        assertEquals(Form.ORBIT, IconActivity.of("mcp:execute-action", "readPage"))
        assertEquals(Form.SWEEP, IconActivity.of("mcp:execute-action", null))
        assertEquals(Form.SWEEP, IconActivity.of("mcp:execute-action", "  "))
    }

    @Test
    fun framesThatStartNoMotion() {
        assertNull(IconActivity.of("mcp:capabilities-invoke", "invoke_capability"))
        assertNull(IconActivity.of("mcp:execute-action", "invoke_capability"))
        assertNull(IconActivity.of("mcp:ping", null))
        assertNull(IconActivity.of("mcp:pong", null))
        assertNull(IconActivity.of("device:paired", null))
        assertNull(IconActivity.of("", null))
    }

    @Test
    fun theReadOnlyToolsAreTheVendoredRegistrys() {
        val tools = registry()
        assertTrue(tools.size >= 50)
        assertEquals(tools.filter { it.readOnly }.map { it.name }.toSet(), IconActivity.READ_ONLY_TOOLS)
        val source = repoFile(DEFINITIONS).readText()
        val extras = Regex("'([a-z_]+)'").findAll(
            source.substringAfter("const ICON_READ_ONLY_EXTRAS = new Set([").substringBefore("]);"),
        ).map { it.groupValues[1] }.toSet()
        assertEquals(extras, IconActivity.READ_ONLY_EXTRAS)
    }

    @Test
    fun everyToolNameAndVerbResolvesAsResolveIconActivityDoes() {
        val tools = registry()
        fun expected(name: String): Form? = when {
            name == "invoke_capability" -> null
            tools.any { it.name == name && it.readOnly } || name in IconActivity.READ_ONLY_EXTRAS -> Form.ORBIT
            else -> Form.SWEEP
        }
        for (tool in tools) assertEquals(tool.name, expected(tool.name), IconActivity.tool(tool.name))
        // The wire names the verb; the extension's map keeps the last tool to claim one.
        val verbs = LinkedHashMap<String, String>()
        for (tool in tools) tool.verbs.forEach { verbs[it] = tool.name }
        for ((verb, name) in verbs) assertEquals(verb, expected(name), IconActivity.tool(verb))
        for (extra in IconActivity.READ_ONLY_EXTRAS) assertEquals(extra, Form.ORBIT, IconActivity.tool(extra))
    }

    /** The registry's tools, read from the vendored `tool-definitions.js` the extension ships. */
    private fun registry(): List<Tool> {
        val lines = repoFile(DEFINITIONS).readText()
            .substringAfter("const TOOL_REGISTRY = [").substringBefore("\n];").lines()
        val tools = ArrayList<Tool>()
        var name: String? = null
        var readOnly = false
        val verbs = ArrayList<String>()
        fun flush() {
            name?.let { tools.add(Tool(it, readOnly, verbs.toList())) }
            name = null
            readOnly = false
            verbs.clear()
        }
        for (line in lines) {
            NAME.find(line)?.let {
                flush()
                name = it.groupValues[1]
            }
            if (line.startsWith("    _readOnly: true")) readOnly = true
            VERB.find(line)?.let { verbs.add(it.groupValues[1]) }
        }
        flush()
        return tools
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private companion object {
        const val DEFINITIONS = "vendor/fsb/extension/ai/tool-definitions.js"
        val NAME = Regex("^    name: '([^']+)'")
        val VERB = Regex("^    _(?:content|cdp)Verb: '([^']+)'")
    }
}
