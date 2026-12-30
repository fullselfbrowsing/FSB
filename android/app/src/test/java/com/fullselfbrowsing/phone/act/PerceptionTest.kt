package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PerceptionTest {
    @Test
    fun readsAreMaskedAndDatamarked() {
        val perception = perception()
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        assertTrue(read.text.contains("<<untrusted-content>>"))
        assertFalse(read.text.contains("s3cret-views"))
        assertFalse(read.text.contains("482913"))
        assertNull(read.image)
        val text = perception.handle(frame("mcp:execute-action", "getText", """{"ref":"e1"}"""))
        assertTrue(text.success)
        assertEquals("<<untrusted-content>>••••<</untrusted-content>>", text.text)
        assertFalse(text.text.contains("482913"))
        assertFalse(text.text.contains("s3cret-views"))
        val attribute = perception.handle(frame("mcp:execute-action", "getAttribute", """{"ref":"e1","attribute":"id"}"""))
        assertTrue(attribute.success)
        assertEquals("<<untrusted-content>>secret<</untrusted-content>>", attribute.text)
        assertFalse(attribute.text.contains("s3cret-views"))
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{"options":{"maxElements":10}}}""")
        assertTrue(dom.elementCount <= 10)
        assertFalse(dom.text.contains("482913"))
        assertTrue(dom.text, dom.text.contains("\"elementId\":\"e1\",\"type\":\"textbox\""))
        assertTrue(dom.text, dom.text.contains("\"implicitRole\":\"button\""))
        // Every element is named by a ref the agent can act on, and the password never leaves the phone.
        assertEquals(dom.elementCount, Regex("\"elementId\":\"e\\d+\"").findAll(dom.text).count())
        assertFalse(dom.text.contains("s3cret-views"))
        val uncapped = perception.handle("""{"id":"2","type":"mcp:get-dom","payload":{}}""")
        assertEquals(2000, uncapped.cap)
        assertFalse(perception.projector.logSink.contains("s3cret-views"))
        assertFalse(perception.projector.logSink.contains("see you at 7"))
    }

    @Test
    fun screenshotPredicatesCallDecideAndAGateBlocksCapture() {
        assertFalse(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 0, expectedAbsent = false, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = true, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = true, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = false, explicit = true))
        val perception = perception()
        perception.supervisor.gate.open("click")
        val blocked = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(0, perception.captures)
        assertEquals("confirmation_pending", blocked.errorCode)
        val open = perception()
        open.secure = true
        open.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(0, open.captures)
        open.secure = false
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            open.packageName = "com.example.off"
            open.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
            assertEquals(0, open.captures)
        } finally {
            AppAccess.use(null)
        }
    }

    @Test
    fun aWindowBesideTheAppInFrontThatCannotBePaintedOutRefusesWithItsCode() {
        // Review CR-01 of quick task 261216-600: the app in front is Auto, and another window is not.
        val perception = perception()
        var grabbed = 0
        perception.captureSink = { _, _ ->
            grabbed += 1
            Captured("jpeg")
        }
        perception.windowsRefusal = { "app_off" }
        val refused = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals("app_off", refused.errorCode)
        assertFalse(refused.success)
        assertEquals(0, grabbed)
        perception.windowsRefusal = { null }
        assertTrue(perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}")).success)
        assertEquals(1, grabbed)
    }

    @Test
    fun aScreenshotTheCoverHidesIsRefusedWithItsOwnReason() {
        // Quick task 261222-me6: before Android 14 only the cover can be pictured, so nothing is taken.
        val perception = perception()
        var grabbed = 0
        perception.captureSink = { _, _ ->
            grabbed += 1
            Captured("jpeg")
        }
        perception.coverRefusal = { ResultWords.COVERED }
        val refused = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertFalse(refused.success)
        assertEquals("capture_refused", refused.errorCode)
        assertEquals(mapOf("error" to ResultWords.COVERED), refused.detail)
        assertEquals(0, grabbed)
        // An app that is not Auto is still named first.
        perception.windowsRefusal = { "app_off" }
        assertEquals("app_off", perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}")).errorCode)
    }

    @Test
    fun aScreenReadOnlyInPartIsNotPictured() {
        // Quick task 261224-2y0: nothing has checked what the picture would show there.
        val perception = perception(cut = true)
        var grabbed = 0
        perception.captureSink = { _, _ ->
            grabbed += 1
            Captured("jpeg")
        }
        val refused = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals("capture_refused", refused.errorCode)
        assertEquals(mapOf("error" to ResultWords.TOO_MUCH), refused.detail)
        assertEquals(0, grabbed)
        // What was read is still the agent's, and its last line says there is more.
        val text = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        assertTrue(text.success)
        assertTrue(text.text.contains("[truncated]"))
    }

    @Test
    fun theAgentsScreenshotHidesTheOverlayUnlessAskedToKeepIt() {
        // Review WR-15 of quick task 261216-0s3: the flag reaches the capture, as the extension reads it.
        val perception = perception()
        val asked = ArrayList<Boolean>()
        perception.captureSink = { overlays, _ ->
            asked.add(overlays)
            Captured("jpeg")
        }
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", """{"include_fsb_overlays":true}"""))
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", """{"include_fsb_overlays":false}"""))
        assertEquals(listOf(false, true, false), asked)
    }

    @Test
    fun intervalErrorRetriesOnce() {
        val perception = perception()
        perception.intervalError = true
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(2, perception.captures)
    }

    @Test
    fun recorderClosesAndHiddenToolsStayAbsent() {
        val perception = perception()
        val completed = perception.handle(frame("mcp:task-status", "complete_task", "{}"))
        assertEquals("completed", completed.status)
        val partial = perception.handle(frame("mcp:task-status", "partial_task", "{}"))
        assertEquals("partial", partial.status)
        val failed = perception.handle(frame("mcp:task-status", "fail_task", "{}"))
        assertEquals("failed", failed.status)
        assertFalse(failed.success)
        // Review WR-06 of 261216-2pi: the server reads fail_task's success:false as the task's outcome, not as a
        // refusal to retry, only when the result names the tool.
        assertEquals("fail_task", failed.tool)
        assertEquals(null, failed.errorCode)
        val absent = perception.handle(frame("mcp:task-status", "get_task_status", "{}"))
        assertEquals("TOOL_ABSENT", absent.errorCode)
        assertNotEquals("TOOL_ABSENT", completed.errorCode)
        val visual = perception.handle("""{"id":"v","type":"mcp:start-visual-session","payload":{}}""")
        assertEquals("TOOL_REMOVED", visual.errorCode)
        val ended = perception.handle("""{"id":"v2","type":"mcp:end-visual-session","payload":{}}""")
        assertEquals("TOOL_REMOVED", ended.errorCode)
        val hidden = perception.handle(frame("mcp:execute-action", "run_task", "{}"))
        assertFalse(hidden.success)
        assertEquals("TOOL_ABSENT", hidden.errorCode)
        perception.recorder.record("com.example.messaging", "sent", "see you at 7")
        assertFalse(perception.recorder.logSink.contains("see you at 7"))
        assertFalse(perception.recorder.logSink.contains("s3cret-views"))
    }

    @Test
    fun aRowIsReadByItsTextAndAMergedRowByItsSwitch() {
        val title = UiNode(windowId = 1, className = "android.widget.TextView", text = "Wi-Fi calling", index = 0)
        val summary = UiNode(windowId = 1, className = "android.widget.TextView", text = "Use Wi-Fi when mobile is weak", index = 1)
        val toggle = UiNode(windowId = 1, className = "android.widget.Switch", checkable = true, checked = true, index = 2)
        val row = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", clickable = true,
            bounds = com.fullselfbrowsing.phone.project.Bounds(0, 400, 1080, 600), children = listOf(title, summary, toggle),
        )
        val root = UiNode(
            windowId = 1, className = "android.widget.FrameLayout", packageName = "com.android.settings",
            bounds = com.fullselfbrowsing.phone.project.Bounds(0, 0, 1080, 2340), children = listOf(row),
        )
        val refs = RefTable()
        val perception = Perception(
            supervisor = SafetySupervisor(),
            projector = Projector(refs),
            refs = refs,
            fixture = Fixture(listOf(root), "com.android.settings", "Settings", ".SubSettings", windowId = 1),
        )
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val ref = Regex("`(e\\d+): switch \"Wi-Fi calling, Use Wi-Fi when mobile is weak\" \\[checked]`").find(read.text)!!.groupValues[1]
        val text = perception.handle(frame("mcp:execute-action", "getText", """{"ref":"$ref"}"""))
        assertEquals("<<untrusted-content>>Wi-Fi calling, Use Wi-Fi when mobile is weak<</untrusted-content>>", text.text)
        val checked = perception.handle(frame("mcp:execute-action", "getAttribute", """{"ref":"$ref","attribute":"checked"}"""))
        assertEquals("<<untrusted-content>>true<</untrusted-content>>", checked.text)
    }

    @Test
    fun aLinksAddressIsReadAsHrefAnImagesAsSrcAndNoOtherElementHasEither() {
        // Quick task 261229-u7k. Chrome puts a link's, image's or video's address on the node (WindowMapper.targetUrl).
        // The phone answers get_attribute from it and carries it in get_dom_snapshot, under the browser's two names.
        val perception = webPage(TypedSecrets())
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val linkRef = Regex("`(e\\d+): link \"FSB home\"`").find(read.text)!!.groupValues[1]
        val imageRef = Regex("`(e\\d+): img \"Logo\"`").find(read.text)!!.groupValues[1]
        val textRef = Regex("`(e\\d+): text \"Just text\"`").find(read.text)!!.groupValues[1]
        // The snapshot's text is as it was: an address is in the two reads that are asked for it.
        assertFalse(read.text, read.text.contains("example.com"))

        assertEquals("<<untrusted-content>>https://example.com/welcome<</untrusted-content>>", attribute(perception, linkRef, "href").text)
        assertEquals("<<untrusted-content>>https://example.com/logo.png<</untrusted-content>>", attribute(perception, imageRef, "src").text)
        // A link has no src and an image no href, and a node without an address has neither. Each reads as empty, as
        // in the browser and as a hint does here on a node without one: a call that failed would end a voice reply.
        for ((ref, name) in listOf(linkRef to "src", imageRef to "href", textRef to "href", textRef to "src", textRef to "hint")) {
            val empty = attribute(perception, ref, name)
            assertTrue("$ref $name", empty.success)
            assertEquals("$ref $name", "<<untrusted-content>><</untrusted-content>>", empty.text)
        }
        assertEquals("attribute_unavailable", attribute(perception, linkRef, "style").errorCode)

        // get_dom_snapshot carries each address last, after selectors, and only where there is one.
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{"options":{"maxElements":50}}}""")
        assertTrue(dom.text, dom.text.contains("\"type\":\"link\",\"text\":\"FSB home\""))
        assertTrue(dom.text, dom.text.contains("\"selectors\":[],\"href\":\"https://example.com/welcome\"}"))
        assertTrue(dom.text, dom.text.contains("\"selectors\":[],\"src\":\"https://example.com/logo.png\"}"))
        assertEquals(dom.text, 1, Regex("\"href\":").findAll(dom.text).count())
        assertEquals(dom.text, 1, Regex("\"src\":").findAll(dom.text).count())
    }

    @Test
    fun anAddressThePhoneHoldsBackReachesNeitherRead() {
        // What is held back and why is WebAddressTest's. Here: both reads ask, on the line of a control and on a plain one.
        val secrets = TypedSecrets().apply { rememberVaultValue("topsecrettoken") }
        val perception = webPage(
            secrets,
            linkUrl = "https://example.com/welcome?token=topsecrettoken",
            imageUrl = "https://example.com/logo.png?owner=topsecrettoken",
        )
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val linkRef = Regex("`(e\\d+): link \"FSB home\"`").find(read.text)!!.groupValues[1]
        val imageRef = Regex("`(e\\d+): img \"Logo\"`").find(read.text)!!.groupValues[1]
        for ((ref, name) in listOf(linkRef to "href", imageRef to "src")) {
            val held = attribute(perception, ref, name)
            assertTrue(name, held.success)
            assertEquals(name, "<<untrusted-content>><</untrusted-content>>", held.text)
        }
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{"options":{"maxElements":50}}}""")
        assertFalse(dom.text, dom.text.contains("topsecrettoken"))
        assertFalse(dom.text, dom.text.contains("\"href\"") || dom.text.contains("\"src\""))
        // The elements themselves are still listed.
        assertTrue(dom.text, dom.text.contains("\"accessibilityName\":\"FSB home\"") && dom.text.contains("\"accessibilityName\":\"Logo\""))
    }

    @Test
    fun whereTheScreenNamesACodeBothReadsHoldBackAnAddressWithANumberLikeOne() {
        // The line beside the link reads as dots, and the link's address repeats its number. The image's has none.
        val perception = webPage(
            TypedSecrets(),
            linkUrl = "https://accounts.example.com/confirm/739201",
            linkText = "Confirm sign-in",
            plainText = "Your verification code is 739201",
        )
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        assertFalse(read.text, read.text.contains("739201"))
        val linkRef = Regex("`(e\\d+): link \"Confirm sign-in\"`").find(read.text)!!.groupValues[1]
        val imageRef = Regex("`(e\\d+): img \"Logo\"`").find(read.text)!!.groupValues[1]
        assertEquals("<<untrusted-content>><</untrusted-content>>", attribute(perception, linkRef, "href").text)
        assertEquals("<<untrusted-content>>https://example.com/logo.png<</untrusted-content>>", attribute(perception, imageRef, "src").text)
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""")
        assertFalse(dom.text, dom.text.contains("739201") || dom.text.contains("\"href\""))
        assertTrue(dom.text, dom.text.contains("\"src\":\"https://example.com/logo.png\""))

        // A plain line asks the same way a control's does: here the picture's address holds the number.
        val pictured = webPage(TypedSecrets(), imageUrl = "https://example.com/img/739201.png", plainText = "Your verification code is 739201")
        val picturedRef = Regex("`(e\\d+): img \"Logo\"`").find(pictured.handle(frame("mcp:read-page", "read_page", "{}")).text)!!.groupValues[1]
        assertEquals("<<untrusted-content>><</untrusted-content>>", attribute(pictured, picturedRef, "src").text)
        assertFalse(pictured.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""").text.contains("\"src\""))

        // Where nothing names a code, the same address is given, by both reads alike.
        val plain = webPage(TypedSecrets(), linkUrl = "https://accounts.example.com/confirm/739201", linkText = "Confirm sign-in")
        val plainRef = Regex("`(e\\d+): link \"Confirm sign-in\"`").find(plain.handle(frame("mcp:read-page", "read_page", "{}")).text)!!.groupValues[1]
        assertEquals("<<untrusted-content>>https://accounts.example.com/confirm/739201<</untrusted-content>>", attribute(plain, plainRef, "href").text)
        assertTrue(plain.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""").text.contains("\"href\":\"https://accounts.example.com/confirm/739201\""))
    }

    @Test
    fun bothReadsGiveTheSameAddressWhereTheSnapshotShowsANumberAsTheLinksText() {
        // get_text of one element masks any number shaped like a code. The address follows the snapshot, which shows
        // such a number where nothing around it names a code, so that one element has one answer in both reads.
        val perception = webPage(TypedSecrets(), linkUrl = "https://example.com/next", linkText = "482913")
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val linkRef = Regex("`(e\\d+): link \"482913\"`").find(read.text)!!.groupValues[1]
        assertEquals("<<untrusted-content>>••••<</untrusted-content>>", perception.handle(frame("mcp:execute-action", "getText", """{"ref":"$linkRef"}""")).text)
        assertEquals("<<untrusted-content>>https://example.com/next<</untrusted-content>>", attribute(perception, linkRef, "href").text)
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""")
        assertTrue(dom.text, dom.text.contains("\"text\":\"482913\"") && dom.text.contains("\"href\":\"https://example.com/next\""))

        // Beside a line that names a code the number is masked, and the address with it, in both reads.
        val named = webPage(TypedSecrets(), linkUrl = "https://example.com/next", linkText = "482913", plainText = "Enter this code")
        val namedRead = named.handle(frame("mcp:read-page", "read_page", "{}"))
        val namedRef = Regex("`(e\\d+): link \"••••\"`").find(namedRead.text)!!.groupValues[1]
        assertEquals("<<untrusted-content>><</untrusted-content>>", attribute(named, namedRef, "href").text)
        assertFalse(named.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""").text.contains("\"href\""))
    }

    @Test
    fun aLinkAnswersForThePictureInsideIt() {
        // A row takes what is inside it, so the picture has no line and no ref. The link's line carries both addresses.
        val picture = UiNode(
            windowId = 1, className = "android.widget.ImageView", webRole = "image", contentDescription = "Blue kettle",
            targetUrl = "https://shop.example/img/kettle.jpg", bounds = Bounds(0, 100, 300, 400), index = 0,
        )
        val card = UiNode(
            windowId = 1, className = "android.view.View", webRole = "link", clickable = true,
            targetUrl = "https://shop.example/p/kettle", bounds = Bounds(0, 100, 300, 400), index = 0, children = listOf(picture),
        )
        val perception = chrome(TypedSecrets(), card)
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val ref = Regex("`(e\\d+): link \"Blue kettle\"`").find(read.text)!!.groupValues[1]
        assertEquals(read.text, 1, Regex("`e\\d+: ").findAll(read.text).count())
        assertEquals("<<untrusted-content>>https://shop.example/p/kettle<</untrusted-content>>", attribute(perception, ref, "href").text)
        assertEquals("<<untrusted-content>>https://shop.example/img/kettle.jpg<</untrusted-content>>", attribute(perception, ref, "src").text)
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{}}""")
        assertTrue(dom.text, dom.text.contains("\"selectors\":[],\"href\":\"https://shop.example/p/kettle\",\"src\":\"https://shop.example/img/kettle.jpg\"}"))
    }

    @Test
    fun onlyTheDomSnapshotWorksOutAddresses() {
        // The text snapshot prints none, and it is taken many times a second while a screen settles.
        val link = UiNode(
            windowId = 1, className = "android.view.View", webRole = "link", clickable = true, text = "FSB home",
            targetUrl = "https://example.com/welcome", bounds = Bounds(0, 100, 1080, 160), index = 0,
        )
        val root = UiNode(
            windowId = 1, className = "android.widget.FrameLayout", packageName = "com.android.chrome",
            bounds = Bounds(0, 0, 1080, 2340), children = listOf(link),
        )
        val fixture = Fixture(listOf(root), "com.android.chrome", "Chrome", ".Main", windowId = 1)
        assertEquals(listOf(""), Projector(RefTable(), TypedSecrets()).collect(fixture, 50).elements.map { it.href })
        assertEquals(listOf("https://example.com/welcome"), Projector(RefTable(), TypedSecrets()).collect(fixture, 50, addresses = true).elements.map { it.href })
    }

    private fun attribute(perception: Perception, ref: String, name: String): PerceptionResult =
        perception.handle(frame("mcp:execute-action", "getAttribute", """{"ref":"$ref","attribute":"$name"}"""))

    /** A Chrome window with a link, an image and a plain text node, sharing one [secrets] between the reader and the snapshot. */
    private fun webPage(
        secrets: TypedSecrets,
        linkUrl: String = "https://example.com/welcome",
        imageUrl: String = "https://example.com/logo.png",
        linkText: String = "FSB home",
        plainText: String = "Just text",
    ): Perception {
        val link = UiNode(
            windowId = 1, className = "android.view.View", webRole = "link", clickable = true, text = linkText,
            targetUrl = linkUrl, bounds = Bounds(0, 100, 1080, 160), index = 0,
        )
        val image = UiNode(
            windowId = 1, className = "android.widget.ImageView", webRole = "image", contentDescription = "Logo",
            targetUrl = imageUrl, bounds = Bounds(0, 200, 200, 400), index = 1,
        )
        val plain = UiNode(windowId = 1, className = "android.widget.TextView", text = plainText, bounds = Bounds(0, 500, 1080, 560), index = 2)
        return chrome(secrets, link, image, plain)
    }

    private fun chrome(secrets: TypedSecrets, vararg children: UiNode): Perception {
        val root = UiNode(
            windowId = 1, className = "android.widget.FrameLayout", packageName = "com.android.chrome",
            bounds = Bounds(0, 0, 1080, 2340), children = children.toList(),
        )
        val refs = RefTable()
        return Perception(
            supervisor = SafetySupervisor(),
            projector = Projector(refs, secrets),
            refs = refs,
            secrets = secrets,
            fixture = Fixture(listOf(root), "com.android.chrome", "Chrome", ".Main", windowId = 1),
        )
    }

    private fun shot(perception: Perception, payload: String): PerceptionResult =
        perception.handle("""{"id":"1","type":"mcp:capture-screenshot","payload":$payload}""")

    private fun shooting(parts: ArrayList<Bounds?>): Perception = perception().also {
        it.handle(frame("mcp:read-page", "read_page", "{}"))
        it.screenBounds = { Bounds(0, 0, 1080, 2340) }
        it.boundsOf = { ref -> mapOf("e1" to Bounds(40, 300, 1040, 420), "e2" to Bounds(0, 2300, 1080, 2500), "e3" to Bounds(0, 2400, 1080, 2500))[ref] }
        it.captureSink = { _, part ->
            parts += part
            Captured("jpeg-data", part?.let { cut -> cut.right - cut.left } ?: 720, part?.let { cut -> cut.bottom - cut.top } ?: 1560)
        }
    }

    @Test
    fun aRegionOrAnElementIsWhatThePictureShows() {
        // Quick task 261221-6gm: both used to return the whole screen without a word.
        val parts = ArrayList<Bounds?>()
        val perception = shooting(parts)
        val region = shot(perception, """{"mode":"region","coordinate_space":"viewport","x":10.5,"y":20,"width":300,"height":99.5}""")
        assertTrue(region.success)
        assertEquals(Bounds(10, 20, 311, 120), parts.last())
        val metadata = region.detail["metadata"] as Map<*, *>
        assertEquals("region", metadata["mode"])
        assertEquals(mapOf("x" to 10, "y" to 20, "width" to 301, "height" to 100), metadata["css_rect"])
        assertEquals(301, metadata["output_width"])
        assertEquals(100, metadata["output_height"])
        assertEquals(emptyList<Any>(), metadata["warnings"])
        // The server sends a ref the agent named as `selector`; the adapter may have turned it into `ref`.
        for (name in listOf("selector", "ref")) {
            assertTrue(shot(perception, """{"mode":"element","$name":"e1"}""").success)
            assertEquals(Bounds(40, 300, 1040, 420), parts.last())
        }
        // An element half off the screen is shown as far as it is on it.
        assertTrue(shot(perception, """{"mode":"element","selector":"e2"}""").success)
        assertEquals(Bounds(0, 2300, 1080, 2340), parts.last())
    }

    @Test
    fun aWholeScreenIsStillThePlainCallAndAnAskThePhoneCannotMeetIsNamed() {
        val parts = ArrayList<Bounds?>()
        val perception = shooting(parts)
        fun codes(payload: String): List<String> {
            val result = shot(perception, payload)
            assertTrue(payload, result.success)
            assertNull(payload, parts.last())
            val metadata = result.detail["metadata"] as Map<*, *>
            assertEquals("viewport", metadata["mode"])
            assertEquals(mapOf("x" to 0, "y" to 0, "width" to 1080, "height" to 2340), metadata["css_rect"])
            return (metadata["warnings"] as List<*>).map { (it as Map<*, *>)["code"] as String }
        }
        assertEquals(emptyList<String>(), codes("{}"))
        assertEquals(emptyList<String>(), codes("""{"mode":"viewport","device_mode":"current"}"""))
        assertEquals(listOf("FULL_PAGE_NOT_ON_PHONE"), codes("""{"mode":"full_page"}"""))
        assertEquals(listOf("DEVICE_EMULATION_NOT_ON_PHONE"), codes("""{"mode":"viewport","device_mode":"mobile"}"""))
        assertEquals(listOf("DEVICE_EMULATION_NOT_ON_PHONE"), codes("""{"viewport_width":390}"""))
        assertEquals(listOf("DEVICE_EMULATION_NOT_ON_PHONE", "FULL_PAGE_NOT_ON_PHONE"), codes("""{"mode":"full_page","orientation":"landscape"}"""))
    }

    @Test
    fun aPartThatCannotBeShownTakesNoPicture() {
        val parts = ArrayList<Bounds?>()
        val perception = shooting(parts)
        val refused = listOf(
            """{"mode":"region","x":900,"y":20,"width":300,"height":100}""" to "SCREENSHOT_REGION_OUT_OF_BOUNDS",
            """{"mode":"region","x":10,"y":20,"width":300}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"region","x":-1,"y":20,"width":300,"height":5}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"region","x":1,"y":20,"width":0,"height":5}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"viewport","x":1,"y":20,"width":10,"height":5}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"viewport","selector":"e1"}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"element"}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"poster"}""" to "INVALID_SCREENSHOT_ARGUMENTS",
            """{"mode":"element","selector":"#main"}""" to "selector_not_ref",
            """{"mode":"element","selector":"e99"}""" to "refStale",
            """{"mode":"element","selector":"e4"}""" to "refStale",
            """{"mode":"element","selector":"e3"}""" to "SCREENSHOT_TARGET_NOT_FOUND",
        )
        for ((payload, code) in refused) {
            val result = shot(perception, payload)
            assertFalse(payload, result.success)
            assertEquals(payload, code, result.errorCode)
            assertNull(payload, result.image)
        }
        assertEquals(emptyList<Bounds?>(), parts)
        assertTrue((shot(perception, refused.first().first).detail["error"] as String).contains("1080 by 2340"))
    }

    @Test
    fun aReadWithoutARefSaysSo() {
        val perception = perception()
        perception.handle(frame("mcp:read-page", "read_page", "{}"))
        assertEquals("selector_not_ref", perception.handle(frame("mcp:execute-action", "getText", """{"selector":"h1"}""")).errorCode)
        assertEquals("invalid_arguments", perception.handle(frame("mcp:execute-action", "getText", "{}")).errorCode)
        assertEquals("refStale", perception.handle(frame("mcp:execute-action", "getText", """{"ref":"e99"}""")).errorCode)
    }

    private fun perception(cut: Boolean = false): Perception {
        val secret = UiNode(
            windowId = 1,
            className = "android.widget.EditText",
            resourceId = "secret",
            text = "s3cret-views",
            hint = "one-time code",
            password = true,
            packageName = "com.example.views",
        )
        val otp = secret.copy(text = "482913", password = false, resourceId = "otp")
        val refs = RefTable()
        return Perception(
            supervisor = SafetySupervisor(),
            projector = Projector(refs),
            refs = refs,
            fixture = Fixture(
                nodes = listOf(secret, otp) + List(12) {
                    UiNode(windowId = 1, className = "android.widget.Button", resourceId = "b$it", text = "Button $it", packageName = "com.example.views")
                },
                packageName = "com.example.views",
                appLabel = "Views",
                activity = ".Main",
                windowId = 1,
                cut = cut,
            ),
        )
    }

    private fun frame(type: String, tool: String, params: String): String {
        return """{"id":"1","type":"$type","payload":{"tool":"$tool","params":$params}}"""
    }
}
