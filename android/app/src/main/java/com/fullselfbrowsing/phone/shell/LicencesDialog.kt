package com.fullselfbrowsing.phone.shell

import android.annotation.SuppressLint
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.fullselfbrowsing.phone.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The Settings tab's Open-source licences row, the list it opens, and a full-screen viewer for each licence text.
 *
 * The vault glyph's Font Awesome credit is listed only when the app carries `res/drawable/ic_vault.xml`, so the list
 * stays right whether the Vault tab has landed or not. It is looked up by name because this source cannot name a
 * drawable that may not exist.
 */
@SuppressLint("DiscouragedApi")
@Composable
internal fun LicencesRow() {
    val context = LocalContext.current
    var open by rememberSaveable { mutableStateOf(false) }
    var viewing by rememberSaveable { mutableStateOf<String?>(null) }
    val hasVaultGlyph = remember(context) {
        context.resources.getIdentifier("ic_vault", "drawable", context.packageName) != 0
    }
    LinkRow(R.drawable.ic_file, OpenSourceLicences.TITLE, OpenSourceLicences.CAPTION) { open = true }
    if (open) {
        LicencesList(remember(hasVaultGlyph) { OpenSourceLicences.all(hasVaultGlyph) }, close = { open = false }) {
            viewing = it
        }
    }
    viewing?.let { name -> LicenceText(name) { viewing = null } }
}

/** Each component: its name and version, then its licence and notice in the muted colour, then a button per text. */
@Composable
private fun LicencesList(entries: List<Licence>, close: () -> Unit, view: (String) -> Unit) {
    AlertDialog(
        onDismissRequest = close,
        title = { Text(OpenSourceLicences.TITLE) },
        text = {
            Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                entries.forEach { entry ->
                    Column {
                        Text(if (entry.version.isEmpty()) entry.name else "${entry.name} ${entry.version}",
                            fontWeight = FontWeight.SemiBold)
                        Text(entry.licence, fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
                        Text(entry.notice, fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
                        entry.textAssets.forEach { asset ->
                            TextButton({ view(asset) }, Modifier.heightIn(min = 48.dp)) {
                                Text(asset, fontFamily = mono, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(close) { Text(OpenSourceLicences.CLOSE) } },
    )
}

/**
 * One licence text, full screen, a line per row. ML Kit's notices are about 1.1 MB, so the file is read off the main
 * thread, and the viewer says it is loading until the lines arrive.
 */
@Composable
private fun LicenceText(name: String, close: () -> Unit) {
    val context = LocalContext.current
    val lines by produceState<List<String>?>(null, name) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                context.assets.open("${OpenSourceLicences.DIRECTORY}/$name").bufferedReader().use { it.readLines() }
            }.getOrDefault(emptyList())
        }
    }
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize(), color = colors.background) {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(name, Modifier.weight(1f), fontFamily = mono, fontSize = 14.sp)
                    TextButton(close, Modifier.heightIn(min = 48.dp)) { Text(OpenSourceLicences.CLOSE) }
                }
                HorizontalDivider(color = colors.outlineVariant)
                val loaded = lines
                if (loaded == null) {
                    Text(OpenSourceLicences.LOADING, Modifier.padding(16.dp), color = colors.onSurfaceVariant)
                } else {
                    // Every licence is in English.
                    LeftToRight { LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
                        items(loaded) { line -> Text(line, fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp) }
                    } }
                }
            }
        }
    }
}
