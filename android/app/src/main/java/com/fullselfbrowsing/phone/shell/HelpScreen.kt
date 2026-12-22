package com.fullselfbrowsing.phone.shell

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R

/**
 * Help, inside the Settings tab: the guides, the project, the owner's other projects, the blog and the community. Every
 * row but Guided setup, which opens the onboarding at Welcome through [guide], opens a page in the browser.
 */
@Composable
internal fun HelpScreen(back: () -> Unit, guide: () -> Unit) {
    val context = LocalContext.current
    fun open(url: String) = openLink(context, url)
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        // The Back button is as tall as a finger needs, and sits closer to its neighbours than a card does.
        Box(Modifier.height(34.dp), contentAlignment = Alignment.CenterStart) {
            Row(Modifier.requiredHeight(48.dp).offset(x = (-14).dp, y = 1.dp), horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically) {
                IconButton(back) {
                    Icon(painterResource(R.drawable.ic_back), HelpCopy.BACK, Modifier.autoMirror(), tint = colors.onSurface)
                }
                Text(HelpCopy.TITLE, Modifier.semantics { heading() }, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold)
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Tiles {
                Tile(R.drawable.ic_rocket, HelpCopy.START, HelpCopy.START_CAPTION) { open(HelpLinks.SITE) }
                Tile(R.drawable.ic_route, HelpCopy.SETUP, HelpCopy.SETUP_CAPTION, outside = false, onClick = guide)
            }
            Tiles {
                Tile(R.drawable.ic_shield_half, HelpCopy.PRIVACY, HelpCopy.PRIVACY_CAPTION) { open(HelpLinks.PRIVACY) }
                Tile(R.drawable.ic_life_ring, HelpCopy.SUPPORT, HelpCopy.SUPPORT_CAPTION) { open(HelpLinks.SUPPORT) }
            }
        }
        Links(HelpCopy.PROJECT) {
            LinkRow(R.drawable.ic_code, HelpCopy.SOURCE, HelpCopy.SOURCE_CAPTION, outside = true) { open(HelpLinks.SOURCE) }
            LinkRow(R.drawable.ic_bug, HelpCopy.ISSUES, HelpCopy.ISSUES_CAPTION, outside = true) { open(HelpLinks.ISSUES) }
            LinkRow(R.drawable.ic_history, HelpCopy.RELEASES, HelpCopy.RELEASES_CAPTION, outside = true) { open(HelpLinks.RELEASES) }
            LinkRow(R.drawable.ic_chart_line, HelpCopy.STATS, HelpCopy.STATS_CAPTION, outside = true) { open(HelpLinks.STATS) }
            LinkRow(R.drawable.ic_gavel, HelpCopy.LICENSE, HelpCopy.LICENSE_CAPTION, outside = true) { open(HelpLinks.LICENSE) }
        }
        Links(HelpCopy.RESEARCH, HelpCopy.RESEARCH_BODY) {
            Project(HelpCopy.LATTICE, HelpCopy.LATTICE_CAPTION, { open(HelpLinks.LATTICE) }) {
                Icon(painterResource(R.drawable.ic_lattice), null, tint = colors.onSurface)
            }
            Project(HelpCopy.CONCIERGE, HelpCopy.CONCIERGE_CAPTION, { open(HelpLinks.CONCIERGE) }) {
                Icon(painterResource(R.drawable.ic_concierge), null, tint = colors.primary)
            }
            Project(HelpCopy.PHANTOM_STREAM, HelpCopy.PHANTOM_STREAM_CAPTION, { open(HelpLinks.PHANTOM_STREAM) }) {
                val dark = colors.background.luminance() < .5f
                Icon(painterResource(if (dark) R.drawable.ic_phantomstream else R.drawable.ic_phantomstream_light), null,
                    tint = androidx.compose.ui.graphics.Color.Unspecified)
            }
            Project(HelpCopy.PROMETHEUS, HelpCopy.PROMETHEUS_CAPTION, { open(HelpLinks.PROMETHEUS) }) {
                // The mark is letters, and the name beside it says them.
                Text(wordmark("P", "M"), Modifier.clearAndSetSemantics { }, fontFamily = wordmarkFonts(),
                    fontSize = 16.dp.asText(), lineHeight = 16.dp.asText(), letterSpacing = (-.3).dp.asText())
            }
        }
        Panel {
            Row(Modifier.fillMaxWidth().height(32.dp), horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically) {
                Text(HelpCopy.BLOG, Modifier.semantics { heading() }, fontWeight = FontWeight.SemiBold)
                TextButton({ open(HelpLinks.BLOG) }, Modifier.requiredHeight(48.dp), contentPadding = PaddingValues(start = 12.dp)) {
                    Text(HelpCopy.ALL_POSTS, color = colors.onSurface)
                    Spacer(Modifier.width(8.dp))
                    GoesTo(outside = true)
                }
            }
            Column {
                LinkRow(R.drawable.ic_flask, HelpCopy.POST_RESEARCH, outside = true) { open(HelpLinks.POST_RESEARCH) }
                LinkRow(R.drawable.ic_webwright, HelpCopy.POST_WEBWRIGHT, outside = true) { open(HelpLinks.POST_WEBWRIGHT) }
                LinkRow(R.drawable.ic_robot, HelpCopy.POST_GROK, outside = true) { open(HelpLinks.POST_GROK) }
            }
        }
        Links(HelpCopy.COMMUNITY) {
            LinkRow(R.drawable.ic_x, HelpCopy.X, HelpCopy.X_CAPTION, outside = true) { open(HelpLinks.X) }
            // Shown for later: it opens nothing, and says why.
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).alpha(.55f).semantics(mergeDescendants = true) { disabled() },
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
                    Icon(painterResource(R.drawable.ic_discord), null, tint = colors.onSurfaceVariant)
                }
                LinkWords(HelpCopy.DISCORD, HelpCopy.DISCORD_CAPTION, Modifier.weight(1f))
            }
        }
    }
}

/** Two tiles side by side, as tall as each other. */
@Composable
private fun Tiles(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
private fun RowScope.Tile(@DrawableRes icon: Int, title: String, caption: String, outside: Boolean = true, onClick: () -> Unit) {
    Surface(onClick, Modifier.weight(1f).fillMaxHeight(), shape = shape, color = colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Surface(Modifier.size(40.dp), shape = RoundedCornerShape(12.dp), color = accentWash()) {
                    Box(contentAlignment = Alignment.Center) { Icon(painterResource(icon), null, tint = colors.primary) }
                }
                GoesTo(outside)
            }
            Text(title, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, letterSpacing = .1.sp)
            Text(caption, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = .4.sp, color = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun Links(title: String, body: String? = null, rows: @Composable ColumnScope.() -> Unit) {
    Panel {
        Text(title, Modifier.semantics { heading() }, fontWeight = FontWeight.SemiBold)
        if (body != null) Text(body, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = .4.sp, color = colors.onSurfaceVariant)
        Column(content = rows)
    }
}

/** One of the owner's other projects, with its own [mark]. */
@Composable
private fun Project(title: String, caption: String, onClick: () -> Unit, mark: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClick = onClick).padding(vertical = 7.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Surface(Modifier.size(36.dp), shape = RoundedCornerShape(10.dp), color = colors.background,
            border = BorderStroke(1.dp, colors.outlineVariant)) {
            Box(contentAlignment = Alignment.Center) { mark() }
        }
        LinkWords(title, caption, Modifier.weight(1f))
        GoesTo(outside = true)
    }
}
