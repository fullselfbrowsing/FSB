package com.fullselfbrowsing.phone.project

import java.io.File

object FixtureLoader {
    fun load(file: File): Fixture = load(file.readText())

    fun load(text: String): Fixture {
        val root = JsonParser(text).parse() as Map<*, *>
        val packageName = root["packageName"] as? String ?: ""
        val nodes = (root["nodes"] as? List<*>).orEmpty().map { toNode(it as Map<*, *>, packageName, (root["windowId"] as? Number)?.toInt() ?: 0) }
        val viewport = root["viewport"] as? Map<*, *>
        val size = if (viewport == null) "" else "${viewport["width"]}x${viewport["height"]}"
        return Fixture(
            nodes = nodes,
            packageName = packageName,
            appLabel = root["appLabel"] as? String ?: "",
            activity = root["activity"] as? String ?: "",
            viewport = size,
            windowId = (root["windowId"] as? Number)?.toInt() ?: 0,
        )
    }

    private fun toNode(raw: Map<*, *>, packageName: String, windowId: Int): UiNode {
        val bounds = raw["boundsInScreen"] as? Map<*, *>
        val children = (raw["children"] as? List<*>).orEmpty().map { toNode(it as Map<*, *>, packageName, windowId) }
        return UiNode(
            windowId = (raw["windowId"] as? Number)?.toInt() ?: windowId,
            className = raw["className"] as? String ?: "",
            resourceId = raw["resourceId"] as? String ?: "",
            text = raw["text"] as? String ?: "",
            hint = raw["hint"] as? String ?: "",
            contentDescription = raw["contentDescription"] as? String ?: "",
            uniqueId = raw["uniqueId"] as? String,
            bounds = Bounds(
                left = (bounds?.get("left") as? Number)?.toInt() ?: 0,
                top = (bounds?.get("top") as? Number)?.toInt() ?: 0,
                right = (bounds?.get("right") as? Number)?.toInt() ?: 0,
                bottom = (bounds?.get("bottom") as? Number)?.toInt() ?: 0,
            ),
            enabled = raw["isEnabled"] == true,
            clickable = raw["isClickable"] == true,
            checkable = raw["isCheckable"] == true,
            checked = raw["isChecked"] == true,
            focused = raw["isFocused"] == true,
            password = raw["isPassword"] == true,
            scrollable = raw["isScrollable"] == true,
            selected = raw["isSelected"] == true,
            visible = raw["isVisibleToUser"] != false,
            children = children,
            packageName = raw["packageName"] as? String ?: packageName,
            windowType = (raw["windowType"] as? Number)?.toInt() ?: 1,
        )
    }
}

private class JsonParser(private val text: String) {
    private var index = 0

    fun parse(): Any? {
        skip()
        return value()
    }

    private fun value(): Any? {
        skip()
        return when (text[index]) {
            '{' -> objectValue()
            '[' -> arrayValue()
            '"' -> stringValue()
            't' -> literal(4, true)
            'f' -> literal(5, false)
            'n' -> literal(4, null)
            else -> numberValue()
        }
    }

    private fun objectValue(): Map<String, Any?> {
        expect('{')
        val values = linkedMapOf<String, Any?>()
        skip()
        if (peek('}')) {
            index += 1
            return values
        }
        while (true) {
            val key = stringValue()
            skip()
            expect(':')
            values[key] = value()
            skip()
            if (peek('}')) {
                index += 1
                return values
            }
            expect(',')
        }
    }

    private fun arrayValue(): List<Any?> {
        expect('[')
        val values = ArrayList<Any?>()
        skip()
        if (peek(']')) {
            index += 1
            return values
        }
        while (true) {
            values.add(value())
            skip()
            if (peek(']')) {
                index += 1
                return values
            }
            expect(',')
        }
    }

    private fun stringValue(): String {
        expect('"')
        val out = StringBuilder()
        while (text[index] != '"') {
            if (text[index] == '\\') {
                index += 1
                out.append(text[index])
            } else {
                out.append(text[index])
            }
            index += 1
        }
        index += 1
        return out.toString()
    }

    private fun numberValue(): Number {
        val start = index
        if (text[index] == '-') index += 1
        while (index < text.length && (text[index].isDigit() || text[index] == '.')) index += 1
        val raw = text.substring(start, index)
        return if (raw.contains('.')) raw.toDouble() else raw.toLong()
    }

    private fun literal(length: Int, value: Any?): Any? {
        index += length
        return value
    }

    private fun expect(char: Char) {
        skip()
        if (text[index] != char) error("expected $char at $index")
        index += 1
    }

    private fun peek(char: Char): Boolean {
        skip()
        return text[index] == char
    }

    private fun skip() {
        while (index < text.length && text[index].isWhitespace()) index += 1
    }
}
