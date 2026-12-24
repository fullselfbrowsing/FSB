package com.fullselfbrowsing.phone.telemetry

import com.fullselfbrowsing.phone.shell.PhoneSettings
import org.json.JSONArray
import org.json.JSONObject

/** The store in memory. [disk] holds what a killed process would find: durable writes, and what they carried along. */
internal class MemoryTelemetryStore : TelemetryStore {
    val map = LinkedHashMap<String, String>()
    var disk: Map<String, String> = emptyMap()
    var writes = 0

    /** False: a durable write changes the values in memory and does not reach the disk, as a failed commit. */
    var diskWorks = true

    /** False: no write does anything. */
    var works = true

    override fun get(key: String): String? = map[key]

    override fun put(values: Map<String, String?>, durable: Boolean): Boolean {
        if (!works) return false
        writes += 1
        for ((key, value) in values) if (value == null) map.remove(key) else map[key] = value
        if (!durable) return true
        if (diskWorks) disk = LinkedHashMap(map)
        return diskWorks
    }
}

/** A POST that answers [answer] and keeps what was sent, with the store as it was at that moment. */
internal class FakePost(private val store: MemoryTelemetryStore? = null) : TelemetryPost {
    class Sent(val url: String, val json: String, val disk: Map<String, String>)

    val sent = mutableListOf<Sent>()
    var answer: Outcome = Outcome.Answered(200)

    /** Runs before the last question, as a flip of a switch just then would. */
    var before: () -> Unit = {}

    override fun post(url: String, json: String, allowed: () -> Boolean): Outcome {
        before()
        if (!allowed()) return Outcome.Withheld
        sent += Sent(url, json, store?.disk.orEmpty())
        return answer
    }
}

/** The gate over switches a test can flip. */
internal class Switches(store: TelemetryStore) {
    var usage = true
    var failures = true
    private var windows = 0
    val gate = TelemetryGate(store, { "window-${++windows}" }) { PhoneSettings(usageReports = usage, failureReports = failures) }
}

/** Fixed ids that are valid UUIDv4s: the first is ...000001. */
internal class Ids {
    private var n = 0
    fun next(): String = "00000000-0000-4000-8000-%012d".format(++n)
}

internal const val INSTALL_ID = "3f2a9c1d-0b7e-4c5a-9d1e-6a7b8c9d0e1f"

internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

/** A value of org.json as plain maps and lists, so two documents compare whatever the order of their keys. */
internal fun plain(value: Any?): Any? = when (value) {
    is JSONObject -> value.keys().asSequence().associateWith { plain(value.get(it)) }
    is JSONArray -> (0 until value.length()).map { plain(value.get(it)) }
    is Int -> value.toLong()
    else -> value
}
