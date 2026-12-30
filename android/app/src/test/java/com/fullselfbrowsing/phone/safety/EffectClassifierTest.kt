package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.ControlText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EffectClassifierTest {
    @Test
    fun pairingADeviceAsksFirst() {
        // Review IN-02 of quick task 261216-11l: Bluetooth's "Pair new device" can share contacts and call
        // history, or add a device that controls the phone.
        assertEquals(Effect.PermissionGrant, EffectClassifier.classify("Pair new device", "click"))
        assertEquals(Effect.PermissionGrant, EffectClassifier.classify("PAIR", "click"))
        // A word that only contains it is not a pairing.
        assertEquals(Effect.Ordinary, EffectClassifier.classify("Repair shop", "click"))
        assertEquals(Effect.Ordinary, EffectClassifier.classify("Pairs well with", "click"))
        assertEquals(Effect.Send, EffectClassifier.classify("Send", "click"))
    }

    private fun pressed(title: String = "", more: List<String> = emptyList(), own: String = "", tool: String = "click", label: String = "") =
        EffectClassifier.of(label, ControlText(own, listOf(title).filter { it.isNotBlank() }, more), tool)

    /** Quick task 261228-prh: what the owner reads on a control decides whether they are asked, wherever its app draws it. */
    @Test
    fun aControlAsksByTheTitleInIt() {
        for ((title, effect) in listOf(
            "Delete" to Effect.Delete, "Remove account" to Effect.Delete, "Send" to Effect.Send, "Send message" to Effect.Send,
            "Pay" to Effect.Purchase, "Buy now" to Effect.Purchase, "Place order" to Effect.Purchase, "Buy milk" to Effect.Purchase,
            "Install" to Effect.Install, "Uninstall" to Effect.Install, "Pair new device" to Effect.PermissionGrant,
            "Allow permission" to Effect.PermissionGrant, "Allow from this source" to Effect.Unsure, "Continue" to Effect.Unsure,
            "Add account" to Effect.AccountChange, "Change password" to Effect.AccountChange, "Turn on password sharing" to Effect.AccountChange,
            "Share password" to Effect.AccountChange, "Export passwords" to Effect.AccountChange, "Cancel account" to Effect.AccountChange,
            "Authorise account" to Effect.AccountChange, "Authorize account" to Effect.AccountChange, "Give permission" to Effect.PermissionGrant,
        )) {
            assertEquals(title, effect, pressed(title))
        }
        // These lead somewhere. What is done there asks for itself.
        for (title in listOf(
            "Passwords & accounts", "Passwords, passkeys & accounts", "Account", "Accounts and backup", "Permission manager",
            "App permissions", "Installed apps", "Installer info", "Amazon", "Reply", "Settings", "Lock screen password",
            "Copy account number", "Copy password", "Unlock with password",
        )) {
            assertEquals(title, Effect.Ordinary, pressed(title))
        }
    }

    @Test
    fun aFurtherTextInAControlAsksOnlyWhenItIsAsShortAsAButtons() {
        assertEquals(Effect.Purchase, pressed("3 items", more = listOf("Checkout", "Basket")))
        assertEquals(Effect.Send, pressed("New message", more = listOf("Send it now")))
        for (text in listOf("Your order has shipped", "Send me the file", "Please pay the bill")) {
            assertEquals(text, Effect.Ordinary, pressed("Sam", more = listOf(text)))
        }
        // The title counts at any length.
        assertEquals(Effect.Send, pressed("Send the file to Sam now"))
        assertEquals(Effect.Ordinary, pressed("Settings", more = listOf("Passwords & accounts")))
    }

    @Test
    fun eachControlAtAPointCountsWhereNothingSaysWhichIsOnTop() {
        val quiet = ControlText(names = listOf("Product 5"))
        for ((other, effect) in listOf(
            ControlText(own = "Checkout") to Effect.Purchase, ControlText(names = listOf("Send the file to Sam now")) to Effect.Send,
            ControlText(more = listOf("Delete")) to Effect.Delete, ControlText(names = listOf("Sam"), more = listOf("Send me the file")) to Effect.Ordinary,
        )) {
            assertEquals(effect, EffectClassifier.of("", quiet.copy(others = listOf(ControlText(names = listOf("Open")), other)), "cdpClickAt"))
        }
        // The one on top, as far as anyone knows, comes first.
        assertEquals(Effect.Delete, EffectClassifier.of("", ControlText(names = listOf("Delete"), others = listOf(ControlText("Send"))), "cdpClickAt"))
        assertEquals(Effect.Ordinary, EffectClassifier.of("", quiet.copy(others = listOf(ControlText("Checkout"))), "cdpScrollAt"))
    }

    @Test
    fun whatAnElementSaysItselfCountsInFull() {
        // As before quick task 261228-prh: nothing that asked then has stopped asking.
        for (own in listOf("Passwords & accounts", "Installed apps", "Your order has shipped today")) {
            assertEquals(own, EffectClassifier.classify(own, "click"), pressed(own = own))
            assertEquals(own, EffectClassifier.classify(own, "click"), pressed(label = own))
            assertEquals(own, EffectClassifier.classify(own, "click"), EffectClassifier.of(own, null, "click"))
        }
        assertEquals(Effect.AccountChange, pressed(own = "Passwords & accounts"))
    }

    /** Quick task 261228-prh: the owner's yes is for the words they were asked about. */
    @Test
    fun aQuestionIsAboutTheWordsThatAsk() {
        fun words(label: String?, control: ControlText?, tool: String = "click") = EffectClassifier.words(label, control, tool)
        val cart = ControlText(names = listOf("3 items"), more = listOf("$24.50", "Checkout"))
        assertEquals("checkout", words(null, cart))
        assertEquals("sendnow", words("Send now", cart))
        assertEquals("checkout", words("", ControlText("Open", others = listOf(cart))))
        assertEquals("", words(null, cart, "scroll"))
        // Where the screen asks and no text does, it is the first one on the control.
        assertEquals("ok", words(" ", ControlText("3", names = listOf("OK", "Cancel"))))
        assertEquals("", words(null, null))
        // Those words are still there wherever they stand on the control, and a price or a clock beside them goes on.
        fun says(words: String, vararg now: String) =
            EffectClassifier.says(words, now.first(), ControlText(names = now.drop(1).take(1), more = now.drop(2)), "click")
        assertTrue(says("checkout", "", "4 items", "$31.00", "Checkout"))
        assertTrue(says("checkout", "", "Checkout (4)"))
        assertTrue(says("paynow", "PAY NOW 0:31"))
        for (now in listOf("Send it", "Can you send me the signed form?", "Resend", "S", "")) assertFalse(now, says("send", now))
        // A control that said nothing then is to say nothing now.
        assertTrue(says("", "", "12"))
        assertFalse(says("", "", "Uninstall"))
    }

    @Test
    fun onlyAPressIsJudgedByTheControlItLandsOn() {
        for (tool in listOf("click", "doubleClick", "rightClick", "toggleCheckbox", "selectOption", "cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold")) {
            assertEquals(tool, Effect.Delete, pressed("Delete", tool = tool))
        }
        for (tool in listOf("scroll", "cdpScrollAt", "cdpDrag", "focus", "scrollToElement", "type")) {
            assertEquals(tool, Effect.Ordinary, pressed("Delete", tool = tool))
        }
    }

    @Test
    fun systemScreenNamesBothScreensByTheirSuffix() {
        // Quick task 261216-pn4 (A-03): the screen is the effect, whatever its button says.
        for (pkg in listOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "COM.GOOGLE.ANDROID.PERMISSIONCONTROLLER",
        )) {
            assertEquals(pkg, Effect.PermissionGrant, EffectClassifier.systemScreen(pkg))
        }
        for (pkg in listOf("com.android.packageinstaller", "com.google.android.packageinstaller")) {
            assertEquals(pkg, Effect.Install, EffectClassifier.systemScreen(pkg))
        }
        // The suffix keeps its dot: a bare word or a longer name is not the screen.
        for (pkg in listOf("com.example.mail", "permissioncontroller", "com.example.permissioncontrollerapp", null)) {
            assertNull(pkg, EffectClassifier.systemScreen(pkg))
        }
    }
}
