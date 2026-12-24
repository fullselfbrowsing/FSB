package com.fullselfbrowsing.phone.shell

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.drawable.toBitmap
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.AppNames
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Reads each package's icon once, off the main thread, into [icons]. */
internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>) {
    for (pkg in packages) {
        if (pkg in icons) continue
        val icon = withContext(Dispatchers.IO) {
            runCatching { context.packageManager.getApplicationIcon(pkg).toBitmap(96, 96).asImageBitmap() }.getOrNull()
        } ?: continue
        icons[pkg] = icon
    }
}

/** The Safeguard tab and the vault's app picker show this many app rows until Show all apps or Show more. */
internal const val APP_ROWS = 30

/** An app's icon at 40 dp, or a plain tile until it loads, and for the system screens that have none to show. */
@Composable
internal fun AppIcon(icon: ImageBitmap?) {
    if (icon != null) {
        Image(icon, null, Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
    } else {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(colors.surfaceVariant),
            contentAlignment = Alignment.Center) {
            Icon(painterResource(R.drawable.ic_rules), null, Modifier.size(20.dp), tint = colors.onSurfaceVariant)
        }
    }
}

/**
 * A vault entry's icon: its app's icon at 40 dp, or FSB's letter tile (radius 12, the orange 12% wash, the first
 * letter in orange) for an entry with no app, or whose app is not on this phone.
 */
@Composable
internal fun EntryIcon(icon: ImageBitmap?, letter: String) {
    if (icon != null) {
        Image(icon, null, Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
    } else {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(orange.copy(alpha = .12f)),
            contentAlignment = Alignment.Center) {
            Text(letter.trim().take(1).uppercase().ifEmpty { "?" }, color = orange, fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold)
        }
    }
}

/**
 * Each package's label, read off the main thread, for the vault's rows and its search; a package with no label, or
 * not on this phone, reads as itself. Empty until it is read.
 */
@Composable
internal fun appLabels(packages: List<String>): Map<String, String> {
    val context = LocalContext.current
    val labels by produceState(emptyMap<String, String>(), packages) {
        value = withContext(Dispatchers.IO) {
            val pm = context.packageManager
            packages.associateWith { pkg ->
                runCatching { AppNames.of(pm, pkg) }.getOrNull()
                    ?.takeIf { it.isNotBlank() } ?: pkg
            }
        }
    }
    return labels
}
