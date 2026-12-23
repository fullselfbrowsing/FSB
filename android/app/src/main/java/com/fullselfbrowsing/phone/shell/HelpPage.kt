package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R

/*
 * Help as a Settings page (D-25, `Help.html`): the rows Help has always had, on the sub-page header and drawn as the
 * design's icon lists, each card divided 56 to 16. Every row but two opens one page of [HelpLinks] in the browser
 * through the guarded [openLink], and ends in the external-link icon. Guided setup is the panel's own guide, and
 * Discord is shown for later, inert. The Privacy policy is on Legal now (D-26), so it is not here, and neither are the
 * old screen's accent tiles, its All posts button or its Back to Settings row.
 */

/** The 25-wide Research marks of `Help.html`: Lattice and PhantomStream are square, Concierge is 25 x 13. */
private val MARK = DpSize(25.dp, 25.dp)
private val CONCIERGE_MARK = DpSize(25.dp, 13.dp)

/** The icons 22.5 wide (code, Discord) and 15.8 wide (the robot), each 18 high as the rest. */
private val WIDE_ICON = DpSize(22.5.dp, 18.dp)
private val NARROW_ICON = DpSize(15.8.dp, 18.dp)

/**
 * Help, in the design's order:
 * 1. a card with no heading: Getting started, Guided setup and Support & FAQ;
 * 2. Project: Source code, Issues, Release notes, Stats and License;
 * 3. Research, its note, then Lattice, Concierge, PhantomStream and Prometheus, each with its own mark in the 24 box;
 * 4. Blog, with no captions: the three posts, then All posts;
 * 5. Community: X, then Discord, drawn at .5, announced disabled and opening nothing.
 *
 * Guided setup calls [guide], the panel's own, which opens the onboarding at Welcome (Phase 12 D-01); Back there
 * returns to this page, since the panel keeps its place under the onboarding. It has no external-link icon. Every other
 * link opens from this page alone, as Legal's two do from Legal (D-26).
 */
@Composable
internal fun HelpPage(status: String, scroll: ScrollState, back: () -> Unit, guide: () -> Unit) {
    val context = LocalContext.current
    val listDivider = SettingsSizes.DIVIDER_ICON_START

    SettingsPage(status, HelpCopy.TITLE, back, scroll) {
        SettingsSection {
            SettingsCard {
                OutsideRow(HelpCopy.START, icon = R.drawable.ic_rocket, note = HelpCopy.START_CAPTION) {
                    openLink(context, HelpLinks.SITE)
                }
                CardDivider(listDivider)
                SettingsRow(HelpCopy.SETUP, icon = R.drawable.ic_route, note = HelpCopy.SETUP_CAPTION, onClick = guide)
                CardDivider(listDivider)
                OutsideRow(HelpCopy.SUPPORT, icon = R.drawable.ic_life_ring, note = HelpCopy.SUPPORT_CAPTION) {
                    openLink(context, HelpLinks.SUPPORT)
                }
            }
        }
        SettingsSection {
            GroupHeading(HelpCopy.PROJECT)
            SettingsCard {
                OutsideRow(HelpCopy.SOURCE, icon = R.drawable.ic_code, iconSize = WIDE_ICON, note = HelpCopy.SOURCE_CAPTION) {
                    openLink(context, HelpLinks.SOURCE)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.ISSUES, icon = R.drawable.ic_bug, note = HelpCopy.ISSUES_CAPTION) {
                    openLink(context, HelpLinks.ISSUES)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.RELEASES, icon = R.drawable.ic_history, note = HelpCopy.RELEASES_CAPTION) {
                    openLink(context, HelpLinks.RELEASES)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.STATS, icon = R.drawable.ic_chart_line, note = HelpCopy.STATS_CAPTION) {
                    openLink(context, HelpLinks.STATS)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.LICENSE, icon = R.drawable.ic_gavel, note = HelpCopy.LICENSE_CAPTION) {
                    openLink(context, HelpLinks.LICENSE)
                }
            }
        }
        SettingsSection {
            GroupHeading(HelpCopy.RESEARCH, bottom = 2.dp)
            // `<p style="margin: 0 16px 8px">`: the heading's own 2 above it, and 8 down to the card.
            Text(HelpCopy.RESEARCH_BODY, Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp),
                style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
            SettingsCard {
                // The marks are drawn in their own colours, wider than the 24 box, which they overflow evenly.
                OutsideRow(HelpCopy.LATTICE, leading = {
                    Icon(painterResource(R.drawable.ic_lattice), null, Modifier.requiredSize(MARK), tint = colors.onSurface)
                }, note = HelpCopy.LATTICE_CAPTION) {
                    openLink(context, HelpLinks.LATTICE)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.CONCIERGE, leading = {
                    Icon(painterResource(R.drawable.ic_concierge), null, Modifier.requiredSize(CONCIERGE_MARK), tint = colors.primary)
                }, note = HelpCopy.CONCIERGE_CAPTION) {
                    openLink(context, HelpLinks.CONCIERGE)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.PHANTOM_STREAM, leading = {
                    // Two colours each, so each theme has its own drawing, untinted.
                    val dark = colors.background.luminance() < .5f
                    Icon(painterResource(if (dark) R.drawable.ic_phantomstream else R.drawable.ic_phantomstream_light), null,
                        Modifier.requiredSize(MARK), tint = Color.Unspecified)
                }, note = HelpCopy.PHANTOM_STREAM_CAPTION) {
                    openLink(context, HelpLinks.PHANTOM_STREAM)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.PROMETHEUS, leading = {
                    // The mark is letters drawn as a picture, as the icons beside it are, so it keeps its size whatever
                    // text size the person chose; the name beside it says them, so TalkBack skips it.
                    Text(wordmark("P", "M"), Modifier.clearAndSetSemantics { },
                        style = settingsText(15.dp.asText(), 16.dp.asText(), spacing = (-.3).dp.asText(), family = wordmarkFonts(),
                            color = colors.onSurface))
                }, note = HelpCopy.PROMETHEUS_CAPTION) {
                    openLink(context, HelpLinks.PROMETHEUS)
                }
            }
        }
        SettingsSection {
            GroupHeading(HelpCopy.BLOG)
            SettingsCard {
                OutsideRow(HelpCopy.POST_RESEARCH, icon = R.drawable.ic_magnifier) { openLink(context, HelpLinks.POST_RESEARCH) }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.POST_WEBWRIGHT, icon = R.drawable.ic_webwright) { openLink(context, HelpLinks.POST_WEBWRIGHT) }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.POST_GROK, icon = R.drawable.ic_robot, iconSize = NARROW_ICON) {
                    openLink(context, HelpLinks.POST_GROK)
                }
                CardDivider(listDivider)
                OutsideRow(HelpCopy.ALL_POSTS, icon = R.drawable.ic_st_newspaper) { openLink(context, HelpLinks.BLOG) }
            }
        }
        SettingsSection {
            GroupHeading(HelpCopy.COMMUNITY)
            SettingsCard {
                OutsideRow(HelpCopy.X, icon = R.drawable.ic_x, note = HelpCopy.X_CAPTION) { openLink(context, HelpLinks.X) }
                CardDivider(listDivider)
                // Shown for later: drawn at .5 and announced disabled, it opens nothing, and its caption says why.
                SettingsRow(HelpCopy.DISCORD, icon = R.drawable.ic_discord, iconSize = WIDE_ICON, note = HelpCopy.DISCORD_CAPTION,
                    enabled = false, onClick = null)
            }
        }
    }
}
