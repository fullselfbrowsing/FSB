package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue

/** What a tab draws over the whole panel, the header and the tabs included. The tab stays as it was underneath. */
internal class PanelCover {
    var content by mutableStateOf<(@Composable () -> Unit)?>(null)
}

internal val LocalPanelCover = compositionLocalOf { PanelCover() }

/**
 * Draws [content] over the control panel for as long as this stays in the composition, so what leaves the tab takes its
 * cover with it. It is the same window, so what the tab set on the window holds for the cover too.
 */
@Composable
internal fun OverPanel(content: @Composable () -> Unit) {
    val cover = LocalPanelCover.current
    val current by rememberUpdatedState(content)
    DisposableEffect(cover) {
        val mine: @Composable () -> Unit = { current() }
        cover.content = mine
        onDispose { if (cover.content === mine) cover.content = null }
    }
}
