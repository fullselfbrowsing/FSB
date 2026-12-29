package com.fullselfbrowsing.phone.shell

import android.annotation.SuppressLint
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/*
 * Open-source licences and Licence text as Settings pages (D-27, D-34; `SettingsLicences.html`,
 * `SettingsLicenceText.html`). They replace the old list dialog and its full-screen viewer, and read the same texts
 * from `assets/licenses/`. Every licence is in English, so the list's card and a text's paragraphs read left to right in
 * every language; each page's header follows the app's direction.
 */

/** The trailing web address some licence names carry (", https://mozilla.org/MPL/2.0/"), dropped from a page title. */
private val TRAILING_ADDRESS = Regex(""",\s*https?://\S*\s*$""")

/**
 * How many paragraphs a licence text adds at a time. ML Kit's notices are about 7,600 paragraphs and 2.4 MB, more than
 * one frame can lay out, so a long text is drawn a step at a time while less than two screens of it are left below
 * the view. Every other text fits in one or two steps.
 */
private const val PARAGRAPH_STEP = 40

/** A licence paragraph's gap to the next: `gap: 12px` (`SettingsLicenceText.html`). */
private val PARAGRAPH_GAP = 12.dp

/**
 * [text], one licence file, as the paragraphs `SettingsLicenceText.html` draws (D-34): a line that is empty once trimmed
 * ends a paragraph, and the trimmed lines inside a paragraph are joined with one space. No paragraph is empty.
 */
internal fun licenceParagraphs(text: String): List<String> {
    val paragraphs = ArrayList<String>()
    val current = StringBuilder()
    fun end() {
        if (current.isNotEmpty()) paragraphs += current.toString()
        current.setLength(0)
    }
    for (line in text.lineSequence()) {
        val words = line.trim()
        if (words.isEmpty()) end()
        else {
            if (current.isNotEmpty()) current.append(' ')
            current.append(words)
        }
    }
    end()
    return paragraphs
}

/** A Licence text page's title: [licence] without a trailing ", https://..." (UD-11), "Apache License 2.0" as drawn. */
internal fun licenceTitle(licence: String): String = licence.replace(TRAILING_ADDRESS, "").trim()

/**
 * Open-source licences (D-27): one card of every component the app ships, from [OpenSourceLicences.all], divided 16 to
 * 16. Each entry is its name and version, then its licence and its holder as two notes. An entry with a licence text
 * opens it through [open] with the entry's name; one without is not pressable (UD-10).
 *
 * The vault glyph is looked up by name, since this source cannot name a drawable that may not be in the build. With
 * it, the Font Awesome credit also names the vault icon (D-40).
 */
@SuppressLint("DiscouragedApi")
@Composable
internal fun LicencesPage(status: String, scroll: ScrollState, back: () -> Unit, open: (String) -> Unit) {
    val context = LocalContext.current
    val hasVaultGlyph = remember { context.resources.getIdentifier("ic_vault", "drawable", context.packageName) != 0 }
    val entries = remember(hasVaultGlyph) { OpenSourceLicences.all(hasVaultGlyph) }

    SettingsPage(status, OpenSourceLicences.TITLE, back, scroll) {
        SettingsSection {
            // Every licence is in English.
            LeftToRight {
                SettingsCard {
                    entries.forEachIndexed { index, entry ->
                        if (index > 0) CardDivider()
                        val hasText = entry.textAssets.isNotEmpty()
                        LicenceRow(entry, if (hasText) ({ open(entry.name) }) else null)
                    }
                }
            }
        }
    }
}

/**
 * One entry of the list (`SettingsLicences.html`): a row at least 56 high, padding 10 and 16, with the name and version
 * at 15/21 weight 500, then the licence and the holder each at 13/18 muted, 2 below the line above. With [onClick] it is
 * a page link with the wash and the focus ring; without, it is plain text, not dimmed. TalkBack reads it as one.
 */
@Composable
private fun LicenceRow(entry: Licence, onClick: (() -> Unit)?) {
    val source = remember { MutableInteractionSource() }
    val input = if (onClick == null) Modifier.semantics(mergeDescendants = true) {}
        else Modifier.pressedWash(source, RectangleShape).settingsFocusRing(source)
            .clickable(source, indication = null, role = Role.Button, onClick = onClick)
    Column(
        Modifier.fillMaxWidth().then(input).heightIn(min = SettingsSizes.ROW_MIN)
            .padding(horizontal = SettingsSizes.ROW_PAD_H, vertical = SettingsSizes.ROW_PAD_V),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(if (entry.version.isEmpty()) entry.name else "${entry.name} ${entry.version}",
            style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
        for (note in listOf(entry.licence, entry.notice)) {
            Text(note, Modifier.padding(top = 2.dp), style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
        }
    }
}

/**
 * Licence text (D-27, D-34): the [entry] named in [OpenSourceLicences.all], its licence's name as the title (UD-11),
 * then its texts in order as sans 13/19 muted paragraphs 12 apart. The files are read and split off the main thread;
 * "Loading" shows until they arrive. A text that cannot be read is left out, and when none can be, or no entry has that
 * name, the page says so in one line rather than showing nothing.
 */
@Composable
internal fun LicenceTextPage(status: String, scroll: ScrollState, back: () -> Unit, entry: String) {
    val context = LocalContext.current
    val licence = remember(entry) { OpenSourceLicences.all(true).firstOrNull { it.name == entry } }
    val paragraphs by produceState<List<String>?>(null, entry) {
        val names = licence?.textAssets.orEmpty()
        value = withContext(Dispatchers.IO) {
            names.mapNotNull { name ->
                runCatching {
                    context.assets.open("${OpenSourceLicences.DIRECTORY}/$name").bufferedReader().use { it.readText() }
                }.getOrNull()
            }.flatMap(::licenceParagraphs)
        }
    }

    SettingsPage(status, licence?.let { licenceTitle(it.licence) } ?: OpenSourceLicences.TITLE, back, scroll) {
        val read = paragraphs
        when {
            read == null -> LicenceParagraph(OpenSourceLicences.LOADING)
            read.isEmpty() -> LicenceParagraph(SettingsCopy.LICENCE_UNREADABLE)
            // The text is in English; the two lines above are the app's own words, in its language and direction.
            else -> LeftToRight { LicenceParagraphs(read, scroll) }
        }
    }
}

/**
 * [paragraphs] in a column 12 apart, [PARAGRAPH_STEP] at first and a step more each frame while the page's end is
 * within two of its screens: [scroll]'s room left below the view against its viewport. Before the page is first
 * measured its room is unbounded, so nothing is added until then. How many show is saved with the page, so its scroll
 * comes back to the same place.
 */
@Composable
private fun LicenceParagraphs(paragraphs: List<String>, scroll: ScrollState) {
    var shown by rememberSaveable { mutableIntStateOf(PARAGRAPH_STEP) }
    val nearTheEnd by remember(scroll) { derivedStateOf { scroll.maxValue - scroll.value <= 2 * scroll.viewportSize } }
    LaunchedEffect(nearTheEnd, shown, paragraphs.size) {
        if (nearTheEnd && shown < paragraphs.size) shown = minOf(shown + PARAGRAPH_STEP, paragraphs.size)
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(PARAGRAPH_GAP)) {
        for (index in 0 until minOf(shown, paragraphs.size)) LicenceParagraph(paragraphs[index])
    }
}

/**
 * One paragraph (`<p style="font-size: 13px; line-height: 19px; letter-spacing: 0.15px; overflow-wrap: anywhere">`),
 * muted. A word longer than the line, an address, breaks where it must, with no hyphen.
 */
@Composable
private fun LicenceParagraph(text: String) {
    Text(text, Modifier.fillMaxWidth(), style = settingsText(13.sp, 19.sp, spacing = .15.sp, color = colors.onSurfaceVariant)
        .copy(lineBreak = LineBreak.Simple, hyphens = Hyphens.None))
}
