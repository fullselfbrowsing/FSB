package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FailureSchemaTest {
    private val good = FailureRow("browser_action", "click", "target_not_found", method = "reference")
    private fun row(change: JSONObject.() -> Unit = {}) = good.json(1).apply(change)
    private fun batch(change: JSONObject.() -> Unit = {}) = JSONObject()
        .put("schema_version", 1).put("fsb_version", "0.1.0").put("failures", JSONArray(listOf(row()))).apply(change)

    @Test
    fun aRowHoldsFixedLabelsAndACountOnly() {
        assertTrue(FailureSchema.validRow(row()))
        assertTrue("the method is optional", FailureSchema.validRow(row { remove("target_method") }))
        val bad = listOf<JSONObject.() -> Unit>(
            { put("stage", "elsewhere") }, { put("tool", "com.example.app") }, { put("reason", "text_not_found") }, { put("recovery", "maybe") },
            { put("count", 0) }, { put("count", 65_536) }, { put("count", 1.5) }, { put("count", "1") }, { put("target_method", "e12") },
            { put("package", "com.example.app") }, { put("active_close_override", true) }, { remove("stage") }, { remove("count") },
            { put("stage", 1) }, { put("tool", JSONObject()) },
        )
        for ((i, change) in bad.withIndex()) assertFalse("$i ${row(change)}", FailureSchema.validRow(row(change)))
        assertFalse(FailureSchema.validRow(null))
        assertTrue(FailureSchema.validRow(row { put("count", 65_535L) }))
    }

    @Test
    fun aMethodGoesOnlyWithAToolAndAStageThatHaveATarget() {
        for (tool in FailureSchema.TOOLS) for (stage in FailureSchema.STAGES) {
            val allowed = tool in setOf("click", "type", "read_page") && stage in setOf("browser_action", "effect_verification")
            val json = FailureRow(stage, tool, "unknown", method = "other").json(1)
            assertEquals("$tool $stage", allowed, FailureSchema.validRow(json))
        }
    }

    @Test
    fun aBatchHasOneVersionAndOneToFiftyRows() {
        assertTrue(FailureSchema.validBatch(batch()))
        fun rows(n: Int) = JSONArray(List(n) { row() })
        assertTrue(FailureSchema.validBatch(batch { put("failures", rows(50)) }))
        val bad = listOf<JSONObject.() -> Unit>(
            { put("failures", rows(51)) }, { put("failures", JSONArray()) }, { put("failures", JSONArray(listOf("x"))) },
            { put("failures", "x") }, { put("schema_version", 2) }, { put("schema_version", "1") }, { put("fsb_version", 1) },
            { put("fsb_version", "0.1.0-debug") }, { put("install_uuid", INSTALL_ID) }, { remove("fsb_version") },
        )
        for ((i, change) in bad.withIndex()) assertFalse("$i", FailureSchema.validBatch(batch(change)))
        assertFalse(FailureSchema.validBatch(null))
    }

    @Test
    fun aVersionIsOneToFourNumbers() {
        for (ok in listOf("0", "0.1.0", "1.0.0.65535", "10.20")) assertTrue(ok, FailureSchema.validVersion(ok))
        for (no in listOf("", "01.2", "1.", "1.0.0.0.0", "65536", "1.99999", "v1", "1.0\n", " 1.0")) assertFalse(no, FailureSchema.validVersion(no))
        assertFalse(FailureSchema.validVersion(null))
    }
}
