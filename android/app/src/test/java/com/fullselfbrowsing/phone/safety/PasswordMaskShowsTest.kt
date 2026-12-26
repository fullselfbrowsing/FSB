package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.UiNode
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What keeps a screenshot from being taken (quick task 261224-2y0): a secret it would show, and nothing off screen. */
class PasswordMaskShowsTest {
    private fun line(text: String, visible: Boolean = true) = UiNode(text = text, visible = visible)
    private fun shows(vararg nodes: UiNode) = PasswordMask.shows(listOf(UiNode(children = nodes.toList())))

    @Test fun aFooterDownThePageRefusesNoPicture() {
        val article = arrayOf(line("Tallest structures"), line("1931"), line("443"))
        assertFalse(shows(*article, UiNode(visible = false, children = listOf(line("Code of Conduct", visible = false)))))
        assertTrue("scrolled to, it does as before", shows(*article, UiNode(children = listOf(line("Code of Conduct")))))
    }

    @Test fun aPasswordOrACodeOnScreenStillDoes() {
        assertTrue(shows(UiNode(password = true)))
        assertFalse(shows(UiNode(password = true, visible = false)))
        assertTrue(shows(UiNode(hint = "One-time code")))
        assertTrue(shows(line("Your verification code")))
        assertFalse(shows(line("Sign in"), line("482913")))
    }

    @Test fun aNumberIsACodeWhenWhatIsBesideOrAroundItNamesOne() {
        // The picture would show what the snapshot masks, its label scrolled away or not.
        assertTrue(shows(line("Verification code", visible = false), line("482913")))
        assertTrue(shows(UiNode(contentDescription = "One-time code", visible = false, children = listOf(UiNode(children = listOf(line("482913")))))))
        assertFalse(shows(line("Verification code", visible = false), line("482913", visible = false)))
    }
}
