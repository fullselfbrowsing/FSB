package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import org.w3c.dom.Element
import java.io.File
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory

/**
 * The app's words in a unit test: the same `res/values/strings.xml` the app ships, with an id turned back into its name
 * through the R class. Found through META-INF/services, so no test has to install it.
 */
class TestWords : WordSource {
    override fun text(id: Int, args: Array<out Any>): String {
        val text = english.text.getValue(names.getValue(id))
        return if (args.isEmpty()) text else String.format(Locale.US, text, *args)
    }

    override fun count(id: Int, n: Int, args: Array<out Any>): String {
        val forms = english.plurals.getValue(plurals.getValue(id))
        return String.format(Locale.US, forms[if (n == 1) "one" else "other"] ?: forms.getValue("other"), *args)
    }

    companion object {
        private fun ids(type: Class<*>): Map<Int, String> = type.fields.associate { it.getInt(null) to it.name }
        private val names by lazy { ids(R.string::class.java) }
        private val plurals by lazy { ids(R.plurals::class.java) }
        internal val english by lazy { StringsFile.read("values") }
    }
}

/** One `strings.xml`: its strings, and its plurals by quantity. */
internal class StringsFile(val text: Map<String, String>, val plurals: Map<String, Map<String, String>>) {
    companion object {
        val res: File = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), "android/app/src/main/res")

        fun read(folder: String): StringsFile {
            val root = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(res, "$folder/strings.xml")).documentElement
            val text = LinkedHashMap<String, String>()
            val plurals = LinkedHashMap<String, Map<String, String>>()
            for (node in root.children()) when (node.tagName) {
                "string" -> check(text.put(node.getAttribute("name"), plain(node.textContent)) == null) { node.getAttribute("name") }
                "plurals" -> plurals[node.getAttribute("name")] =
                    node.children().associate { it.getAttribute("quantity") to plain(it.textContent) }
            }
            return StringsFile(text, plurals)
        }

        private fun Element.children(): List<Element> =
            (0 until childNodes.length).map { childNodes.item(it) }.filterIsInstance<Element>()

        /** Android's own reading of a string resource: white space folds to one space, and a backslash escapes. */
        private fun plain(raw: String): String {
            val folded = raw.trim().replace(Regex("\\s+"), " ")
            val out = StringBuilder()
            var i = 0
            while (i < folded.length) {
                val c = folded[i++]
                if (c != '\\') {
                    check(c != '"') { "An unescaped quote: $raw" }
                    check(c != '\'') { "An unescaped apostrophe: $raw" }
                    out.append(c)
                    continue
                }
                when (val e = folded[i++]) {
                    'n' -> out.append('\n')
                    'u' -> {
                        out.append(folded.substring(i, i + 4).toInt(16).toChar())
                        i += 4
                    }
                    else -> out.append(e)
                }
            }
            return out.toString()
        }
    }
}
