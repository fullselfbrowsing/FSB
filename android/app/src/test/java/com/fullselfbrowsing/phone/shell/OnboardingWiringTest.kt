package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The onboarding stage's wiring, pinned in its source (plan 12-03): one frame loop that bumps one tick, the calm flag read
 * on every resume, the blur behind its API gate, only the plane in focus live and named, the fit, input, Back, and the
 * layouts the fit cannot measure. Comment lines are dropped first, so no pin is met by a comment.
 */
class OnboardingWiringTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val code by lazy { code(repoFile("$shell/OnboardingScreen.kt")) }

    @Test fun theStageFliesOnOneTickAndTurnsCalmOnResume() {
        assertTrue(code.contains("withFrameNanos"))
        assertTrue(code.contains("host.camera.frame(t, dt).also { host.tick.longValue++ }"))
        assertTrue(code.contains("val dt = Depth.frameDt(t, last)"))
        // Every step change flies, from any source.
        assertTrue(code.contains("camera.set(next.step.ordinal, instant = false, now = System.nanoTime() / 1e6)"))
        assertTrue(code.contains("camera.set(start.step.ordinal, instant = true, now = System.nanoTime() / 1e6)"))
        // Remove animations, read again on every resume (D-09), into the engine too.
        val resume = code.substringAfter("LifecycleEventEffect(Lifecycle.Event.ON_RESUME)", "").substringBefore("}")
        assertTrue(resume, resume.contains("BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())"))
        assertTrue(code.contains("camera.calm = value"))
        // The blur is made only in the cache that needs API 31, and its one caller is behind the gate (R-7).
        val gated = code.substringAfter("@RequiresApi(Build.VERSION_CODES.S)\nprivate object ObEffects", "").substringBefore("\n}\n")
        assertTrue(gated.contains("createBlurEffect("))
        assertEquals(1, Regex("createBlurEffect\\(").findAll(code).count())
        val callers = code.lines().filter { it.contains("ObEffects.of(") }
        assertEquals(1, callers.size)
        assertTrue(callers.single(), callers.single().contains("if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) ObEffects.of("))
        assertTrue(gated.contains("CssMotion.skiaRadius("))
        assertTrue(gated.contains("Shader.TileMode.DECAL"))
        assertTrue(code.contains("Depth.api30Alpha(look.alpha, look.blur)"))
    }

    /**
     * What a step change costs (quick task 261223-32z). Android blurs a layer again on every frame it moves, and Compose
     * draws one that sets outsets again on every frame: the layer that moves keeps a picture of the one that blurs, and
     * neither has outsets.
     */
    @Test fun aFlightMovesABlurredPictureAndDoesNotBlurItAgain() {
        assertFalse(code.contains("outsets"))
        val flies = code.substringAfter("internal fun Modifier.flies(", "").substringBefore("\n}\n")
        val order = listOf("onGloballyPositioned { host.rest(", ".roomy(FLIGHT_ROOM)", "host.project(this, item)", "host.soften(this, item)", ".padding(FLIGHT_ROOM)")
        assertEquals(order.indices.toList(), order.indices.sortedBy { flies.indexOf(order[it]) })
        assertTrue(order.all(flies::contains))
        val project = code.substringAfter("fun project(", "").substringBefore("\n    }\n")
        assertFalse(project.contains("renderEffect"))
        assertTrue(project.contains("compositingStrategy = CompositingStrategy.Offscreen"))
        assertEquals(1, Regex("renderEffect = ").findAll(code).count())
        assertTrue(code.contains("ObEffects.of(Depth.look(Depth.step(item.p), item.door, camera.calm), density)"))
        assertTrue(code.contains(".preferredFrameRate(FrameRateCategory.High)"))
    }

    /** The pace is the stage's alone: the flights and the stage's transitions have it, and no pause does. */
    @Test fun onlyTheStepChangesAreFaster() {
        assertTrue(code.contains("val camera = ObCamera(PLANES, ObMotion.PACE)"))
        assertTrue(code.contains("drive(property, target, now, calm, ObMotion.PACE)"))
        val uses = repoFile(shell).walk().filter { it.isFile && it.extension == "kt" }.sumOf { file -> Regex("ObMotion\\.PACE|\\bPACE\\b").findAll(code(file)).count() }
        assertEquals("the two above and its own line", 3, uses)
    }

    @Test fun onlyTheCurrentPlaneIsLiveAndNamed() {
        assertTrue(code.contains("paneTitle ="))
        assertEquals(1, Regex("internal fun ObPaneTitle\\(").findAll(code).count())
        assertTrue(code.contains("title.value ?: OnboardingCopy.name(i)"))
        // The planes not in focus: nothing reads them and focus cannot enter, as under the splash.
        assertTrue(code.contains("clearAndSetSemantics { }.focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()"))
        assertTrue(code.contains("if (live) Modifier.semantics { paneTitle = named } else Modifier.inert()"))
        // Every plane keeps its scroll state and its offset (review WR-05): the plane in focus scrolls, and the others are
        // held where they were left, with no input of their own (review RG-01, pinned in noPlaneOffFocusTakesATouch).
        val scroll = code.indexOf(".then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i]))")
        assertTrue(scroll >= 0 && code.indexOf("else Modifier.inert()") in 0 until scroll)
        assertTrue(code.contains("val scrolls = remember { List(PLANES) { ScrollState(0) } }"))
        assertFalse(code.contains("enabled = live"))
        assertFalse(code.contains("Modifier.verticalScroll(scrolls[i]) else Modifier)"))
        assertTrue(code.contains(".zIndex(host.camera.zOrder(i))"))
        // Shrink to fit as the Small pages do, at the phone's own width and no larger than its share of the design's,
        // drawn from the top-left in every language (D-10, review CR-01).
        assertTrue(code.contains("planeScale(space, width, design, smallest)"))
        assertTrue(code.contains("val design = (DESIGN_WIDTH - pads.start - pads.end).roundToPx()"))
        assertTrue(code.contains("Constraints.fixed((width / size).roundToInt(), (space / size).roundToInt())"))
        assertTrue(code.contains("val smallest = (.6f / density.fontScale).coerceIn(.5f, .6f)"))
        assertTrue(code.contains("transformOrigin = TransformOrigin(0f, 0f)"))
        // The column, not mirrored in a right-to-left language. A held plane places its content as the scroll does, at
        // its left edge and as wide as the plane, where mirroring changes nothing.
        val plane = code.substringAfter("internal class PlanePolicy(", "").substringBefore("\n}\n")
        assertTrue(plane, plane.contains("body.placeWithLayer(left, top)"))
        assertFalse(plane, plane.contains("placeRelative"))
        // Focus scrolls a plane into the band its column is laid out in, not only into the window (review SB-01).
        assertTrue(code.contains("val inView = remember(step, insets, density) { PlaneInView(PlanePads.of(step), insets, density) }"))
        val loop = code.substringAfter("for (i in 0 until PLANES) {", "").substringBefore("measurePolicy = policy")
        val provided = loop.indexOf("CompositionLocalProvider(LocalBringIntoViewSpec provides inView) {")
        assertTrue(loop, provided >= 0 && provided < loop.indexOf("Layout("))
        // A control off the plane in focus is no control at all (T-12-08), and it has no ripple.
        assertTrue(code.contains("if (!LocalObActive.current) return this"))
        assertTrue(code.contains("indication = null"))
    }

    @Test fun noPlaneOffFocusTakesATouch() {
        // Review RG-01: every plane fills the stage, and the planes flown past sit above the one in focus. Compose gives a
        // touch to the topmost plane with any pointer input where it lands, so a plane off focus must carry none of its
        // own: a scroll kept there, even disabled, keeps its drag and overscroll nodes and takes every touch from the
        // plane in focus. Anything that takes a touch is in the plane's live branch only; the others are held.
        val chain = code.substringAfter("for (i in 0 until PLANES) {", "").substringBefore("measurePolicy = policy")
            .substringAfter("modifier = Modifier", "")
        assertTrue(chain.isNotEmpty())
        val touched = pointerInput.findAll(chain).toList()
        assertEquals(chain, listOf("verticalScroll"), touched.map { it.value })
        for (use in touched) assertTrue(chain, chain.substring(0, use.range.first).endsWith("if (live) Modifier."))
        assertTrue(chain, chain.contains(".then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i]))"))
        // The held plane is a layout and a clip only, as the scroll lays out and clips at the same offset: no node of it
        // takes a touch, a key or focus, or says anything to TalkBack.
        val held = code.substringAfter("private fun Modifier.heldScroll(", "").substringBefore("\n}\n")
        val node = code.substringAfter("private class HeldScrollNode(", "").substringBefore("\n}\n")
        assertTrue(held, held.contains("clipScrollableContainer(Orientation.Vertical).then(HeldScrollElement(state))"))
        assertTrue(node, node.startsWith("var state: ScrollState) : Modifier.Node(), LayoutModifierNode {"))
        for (part in listOf(held, node)) {
            assertFalse(part, pointerInput.containsMatchIn(part))
            for (banned in listOf("PointerInput", "KeyInput", "Focus", "Semantics", "Draggable", "Scrollable("))
                assertFalse(banned, part.contains(banned))
        }
        // Everything else in the stage's file that takes a touch: the stage itself, which holds the planes and so is on
        // every touch's way to them; the rail and its ticks, beside the stage; obClick, which is no control off the plane
        // in focus; and the plane in focus's scroll.
        assertEquals(
            listOf(
                ".pointerInput(host) { swipe(host, scrolls) }",
                ".then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i])),",
                ".pointerInput(host) { slide(host) },",
                ".clickable(source, indication = null, enabled = !tick.shut, role = Role.Button) { host.go(tick.step) }",
                ".clickable(source, indication = null, enabled = enabled, onClickLabel = onClickLabel, role = role, onClick = onClick)",
            ),
            touching(code),
        )
        val click = code.substringAfter("internal fun Modifier.obClick(", "").substringBefore("\n}\n")
        assertTrue(click, click.indexOf("if (!LocalObActive.current) return this") in 0 until click.indexOf(".clickable("))
        // The steps' own files: every control is an obClick, and the one view that takes touches, the camera's, is
        // composed only on the plane in focus while the scan is live.
        val steps = repoFile(shell).listFiles().orEmpty()
            .filter { it.name.startsWith("Onboarding") && it.name.endsWith(".kt") && it.name != "OnboardingScreen.kt" }
        assertTrue(steps.map { it.name }.toString(), steps.size >= 6 && steps.any { it.name == "OnboardingSteps.kt" })
        for (file in steps) {
            val found = touching(code(file))
            if (file.name == "OnboardingScanner.kt") assertEquals(listOf("AndroidView({ view }, Modifier.fillMaxSize().clearAndSetSemantics { })"), found)
            else assertEquals(file.name, emptyList<String>(), found)
        }
        val scanner = code(repoFile("$shell/OnboardingScanner.kt"))
        for (pin in listOf("val active = LocalObActive.current", "val camera = active && live", "if (camera) ScannerView("))
            assertTrue(pin, scanner.contains(pin))
    }

    @Test fun inputAndBackFollowTheDesign() {
        assertTrue(code.contains("HapticFeedbackConstants.CONFIRM"))
        assertTrue(code.contains("HapticFeedbackConstants.CLOCK_TICK"))
        // The drag's own 7 dp, in the Main pass, and the scrolling plane's drags are its own (R-10).
        assertTrue(code.contains("val slop = 7.dp.toPx()"))
        assertTrue(code.contains("awaitFirstDown(requireUnconsumed = false)"))
        assertTrue(code.contains("scrolls[host.flow.step.ordinal].maxValue > 0"))
        assertTrue(code.contains("Depth.drag(from - y, tall, flow.may(-1), flow.may(1))"))
        // Keys: arrows and Page keys first, Space after a focused control.
        val preview = code.substringAfter(".onPreviewKeyEvent", "").substringBefore(".onKeyEvent")
        assertTrue(preview.contains("Key.DirectionDown, Key.PageDown -> true.also { host.next() }"))
        assertTrue(preview.contains("Key.DirectionUp, Key.PageUp -> true.also { host.back() }"))
        assertTrue(preview.contains("event.isAltPressed || event.isCtrlPressed || event.isMetaPressed"))
        val keys = code.substringAfter(".onKeyEvent", "").substringBefore(".semantics")
        assertTrue(keys.contains("Key.Spacebar"))
        assertTrue(keys.contains("if (event.isShiftPressed) host.back() else host.next()"))
        // Back (D-19, UD-28).
        assertTrue(code.contains("BackHandler(enabled = flow.step != ObStep.Welcome || backLeaves)"))
        assertTrue(code.contains("if (host.flow.step == ObStep.Welcome) leave() else host.back()"))
        assertFalse(code.contains("PredictiveBackHandler"))
    }

    @Test fun noOnboardingFileUsesABannedLayoutOrMaterialColour() {
        val files = repoFile(shell).listFiles().orEmpty().filter { it.name.startsWith("Onboarding") && it.name.endsWith(".kt") }
        assertTrue(files.map { it.name }.toString(), files.size >= 6 && files.any { it.name == "OnboardingScreen.kt" })
        // Intrinsic measurement throws on a subcomposition (Pitfall 6).
        for (file in files) for (banned in listOf("BoxWithConstraints", "LazyColumn", "LazyRow", "SubcomposeLayout", "FlowRow"))
            assertFalse("${file.name}: $banned", code(file).contains(banned))
        // The onboarding's colours are its palette's, never Material's, directly or through ProductUi's `colors`.
        assertFalse(code.contains("MaterialTheme.colorScheme"))
        assertFalse(Regex("""\bcolors\.""").containsMatchIn(code))
    }

    @Test fun theChromeIsTheDesigns() {
        // Back to front: the glow and the bloom under the stage, the header, the rail and the cue over it.
        val order = listOf("Glow(styles, palette.soft, calm, insets)", "Bloom(host, palette, insets)", ".pointerInput(host) { swipe(host, scrolls) }",
            "Header(palette, insets)", "Rail(host, styles, palette, insets)", "Cue(host, styles, palette, insets)").map { code.indexOf(it) }
        assertTrue(order.toString(), order.all { it >= 0 } && order == order.sorted())
        // The header: the mark at 24, left to right, and the tag.
        assertTrue(code.contains("ObMark(24.dp, palette.ink, described = true)"))
        assertTrue(code.contains("internal fun ObMark(size: Dp, color: Color, described: Boolean) = LeftToRight {"))
        assertTrue(code.contains("OnboardingCopy.TAG"))
        // The B .0316em after the S's CSS end (`.mark{letter-spacing:-0.02em}` and `.mark .b{margin-left:0.01em}`, lines 19
        // and 22), which Android's text width meets only once its spacing lead is counted (12-10).
        assertTrue(code.contains("val end = text.width + (1f - 2f * ObSpacing.lead) * spacing"))
        assertTrue(code.contains("(end - .1408f * em).roundToInt(), (baseline + .0718f * em).roundToInt() - b.height"))
        // The glow drifts and the bloom follows the lead element, and neither draws when calm.
        assertTrue(code.contains("ObMotion.glowDrift(drift.longValue, calm)"))
        assertTrue(code.contains("val v = host.camera.cue()"))
        assertTrue(code.contains("if (host.calm) return@onDrawBehind"))
        assertTrue(code.contains("Brush.radialGradient(0f to soft, .7f to soft.copy(alpha = 0f)"))
        assertTrue(code.contains("Brush.radialGradient(0f to shine, .42f to faint, .72f to faint.copy(alpha = 0f)"))
        // Each gradient is made once for each size, before a frame's drawing, which only moves it (review WR-04).
        for (name in listOf("private fun Glow(", "private fun Bloom(")) {
            val body = code.substringAfter(name, "").substringBefore("\n}\n")
            val made = body.indexOf("Brush.radialGradient(")
            assertTrue(name, body.contains(".drawWithCache {") && made >= 0 && made < body.indexOf("onDrawBehind {"))
        }
        // The rail: its words, its group, its slide and the Back gesture kept off its middle.
        assertTrue(code.contains("val said = ObMotion.railSaid(flow)"))
        assertTrue(code.contains("val named = OnboardingCopy.RAIL"))
        assertTrue(code.contains("systemGestureExclusion"))
        assertTrue(code.contains("clickable(source, indication = null, enabled = !tick.shut, role = Role.Button) { host.go(tick.step) }"))
        assertTrue(code.contains("if (tick.now) selected = true"))
        // The label's `lift` shadow is the parts' one shadow, not a copy of it (review IN-02).
        assertTrue(code.contains(".obShadow(palette.lift, 8.dp)"))
        assertFalse(code.contains("cssShadow"))
        assertTrue(code.contains("host.slide(ObStep.entries[floor(y / size.height * PLANES).toInt().coerceIn(0, PLANES - 1)])"))
        assertEquals(2, Regex("""val slop = 7\.dp\.toPx\(\)""").findAll(code).count())
        // The cue: its words, hidden but for a nudge, which is polite.
        assertTrue(code.contains("val said = ObMotion.cueSaid(flow)"))
        assertTrue(code.contains("liveRegion = LiveRegionMode.Polite"))
        assertTrue(code.contains("if (nudge) contentDescription = said"))
        assertTrue(code.contains("val most = (constraints.maxWidth - 48.dp.roundToPx()).coerceAtLeast(0)"))
    }

    /** Plan 12-04: Welcome and Access open Android's own pages, and draw none of them. */
    @Test fun welcomeAndAccessOpenAndroidsOwnPages() {
        val steps = code(repoFile("$shell/OnboardingSteps.kt"))
        for (pin in listOf(
            // Every page through openPage's guard (T-12-12): Accessibility, App info for a blocked switch.
            "openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))",
            "Settings.ACTION_APPLICATION_DETAILS_SETTINGS",
            "Uri.fromParts(\"package\", context.packageName, null)",
            // The Notifications switch is the Settings tab's tap and state (R-6, UD-19, T-12-13).
            "notificationsTapped(",
            "agentNotificationShows()",
            // FSB on, read as ConsentActivity reads it, again on every resume (D-14).
            "NotificationAsk.serviceEnabled(",
            "PhoneAccessibilityService.activeState.collectAsState()",
            "LifecycleEventEffect(Lifecycle.Event.ON_RESUME)",
            // The planes' names (UD-6).
            "ObPaneTitle(OnboardingCopy.name(0))",
            "ObPaneTitle(OnboardingCopy.ACCESS_TITLE)",
        )) assertTrue(pin, steps.contains(pin))
        // Android's screens are opened, never drawn and never faked (D-11, T-12-15).
        assertFalse(steps.contains("startActivity("))
        assertFalse(steps.contains("Toast.makeText"))
        assertFalse(steps.contains("Restricted settings allowed"))
        // Access never moves on by itself: Continue is a tap (D-14).
        assertTrue(steps.contains("{ if (on) host.next() else openAccessibility() }"))
        // The Settings tab keeps its one guarded page opener and hands its switch's tap to the shared function.
        val tab = code(repoFile("$shell/SettingsTab.kt"))
        assertEquals(1, Regex("internal fun notificationsTapped\\(context: Context, activity: ConsentActivity\\?\\)").findAll(tab).count())
        assertTrue(tab.contains("internal fun agentNotificationShows(): Boolean?"))
        assertTrue(tab.contains("SwitchRow(SettingsCopy.NOTIFICATIONS, shows == true, R.drawable.ic_ob_bell, DpSize(15.8.dp, 18.dp)) { notificationsTapped(context, activity) }"))
        assertEquals(1, Regex(Regex.escape("startActivity(")).findAll(tab).count())
    }

    /** Plan 12-04: Done shows the setup from the stored binding, and Explore FSB holds 1.4 s before the panel. */
    @Test fun doneShowsTheSetupAndHoldsBeforeOverview() {
        val steps = code(repoFile("$shell/OnboardingSteps.kt"))
        for (pin in listOf(
            // The setup: Wi-Fi's address or the cable, and the binding's last day (D-17).
            "Dates.monthDay(",
            "readExpiresAt()",
            "OnboardingFlow.link(",
            "HandsetState.bindingVersion.collectAsState()",
            "withContext(Dispatchers.IO)",
            // Explore FSB: running, the light-up, then the hold, kept when calm, then the host (D-03, R-4, UD-18).
            "host.update { it.open() }",
            "delay(OnboardingFlow.OPENED_MS)",
            "actions.explore()",
            // The hold ends with Done, as every plane stays composed (review WR-01).
            "ExploreHold(flow.opened && flow.step == ObStep.Done, actions)",
            // Off focus, Done shows what it last showed as the step, the hold above aside (review DF-01).
            "val current = flow.step == ObStep.Done",
            "val look = held.look(current, now)",
            "SideEffect { held.drawn(current, now) }",
            "val skipped = look.skipped",
            "skipped -> LaterGroups(look.on)\n            look.voice -> VoiceGroups()\n            else -> SetupGroups(look.setup)",
            "state = if (look.opened) GoState.Done else GoState.Ready,",
            "VastMark(look.opened)",
            "ObMotion.vastLit(",
            // The large wordmark's fade, and the version's triangle.
            "BlendMode.DstIn",
            "R.drawable.ic_ob_version",
            // The light-up is read in draw only: the mark keeps one colour and is tinted over it (review WR-03).
            "ObMark(224.dp, palette.ink, described = false)",
            "drawRect(Color(CssMotion.mix(dim, bright, lit.floatValue)), blendMode = BlendMode.SrcIn)",
        )) assertTrue(pin, steps.contains(pin))
        // Three planes named: Welcome, Access, and Done by its own heading, "Set up later." when skipped (UD-6).
        assertEquals(3, Regex("ObPaneTitle\\(").findAll(steps).count())
        assertTrue(steps.contains("ObPaneTitle(if (skipped) OnboardingCopy.LATER_TITLE else OnboardingCopy.DONE_TITLE)"))
        // Done reads the binding's purpose, dial and expiry, never its secret (T-12-14).
        assertFalse(steps.contains("readSecret("))
        // VersionLine in ProductUi is not used or changed (the PhoneDesignTest pin holds).
        assertFalse(steps.contains("VersionLine("))
        val product = code(repoFile("$shell/ProductUi.kt"))
        val versionLine = product.substringAfter("internal fun VersionLine(").substringBefore("\n}\n")
        assertTrue(versionLine.contains("letterSpacing = 4.7.sp"))
        assertTrue(versionLine.contains("R.drawable.ic_version"))
    }

    /** Plan 12-05: Pair asks for the camera only through the activity, and the code it reads stays in the model. */
    @Test fun pairAsksThroughTheActivityAndKeepsTheTokenInTheModel() {
        val pair = code(repoFile("$shell/OnboardingPair.kt"))
        for (pin in listOf(
            // The camera question and App info are the activity's; a camera granted meanwhile goes live on return
            // (D-20, Pattern 8, T-12-20).
            "actions.askCamera()",
            "actions.cameraSettings()",
            "LifecycleEventEffect(Lifecycle.Event.ON_RESUME)",
            "Manifest.permission.CAMERA",
            // The code read goes through the model, which parses and keeps it; the frame is frozen and let go there
            // (T-12-16, T-12-17, T-12-18).
            "model.read(",
            "model.freeze(",
            "model.releaseFrame()",
            "snapshotFlow { host.resting }.first { it }",
            "host.leaving += freeze",
            // The read's haptic, the advance 900 ms later (line 626) and the agent roll (lines 614-622).
            "ObHaptic.Confirm",
            "OnboardingFlow.ADVANCE_MS",
            "OnboardingFlow.rolled(",
            // The plane's name (UD-6).
            "ObPaneTitle(OnboardingCopy.PAIR_TITLE)",
        )) assertTrue(pin, pair.contains(pin))
        // The step asks for nothing itself and keeps the code nowhere but the model (T-12-17, T-12-20).
        for (banned in listOf("rememberSaveable", "putExtra", "startActivity(", "rememberLauncherForActivityResult", "requestPermissions"))
            assertFalse(banned, pair.contains(banned))
        assertEquals(1, Regex("internal fun PairStep\\(").findAll(pair).count())
        // The host: the activity's two camera actions, the leave hooks before a step change applies, and rest.
        assertTrue(code.contains("val askCamera: () -> Unit"))
        assertTrue(code.contains("val cameraSettings: () -> Unit"))
        val update = code.substringAfter("fun update(change: (Onboarding) -> Onboarding) {", "").substringBefore("\n    }\n")
        val hooks = update.indexOf("if (next.step != was.step) for (hook in leaving.toList()) hook(was.step, next.step)")
        assertTrue(update, hooks >= 0 && hooks < update.indexOf("flow = next"))
        assertTrue(code.contains("val leaving: MutableList<(from: ObStep, to: ObStep) -> Unit> = mutableListOf()"))
        assertTrue(code.contains("resting = false\n        kicks.trySend(Unit)"))
        assertTrue(code.contains("} while (moving)\n            host.resting = true"))
        // The model keeps the code in memory only (T-12-17).
        val model = code(repoFile("$shell/OnboardingModel.kt"))
        for (banned in listOf("SavedStateHandle", "Bundle", "Log.", "putExtra", "rememberSaveable", "startActivity("))
            assertFalse(banned, model.contains(banned))
        // The camera is let go when the finder's scanner leaves, and no log line carries the code (T-12-18, T-12-19).
        val scanner = code(repoFile("$shell/OnboardingScanner.kt"))
        for (pin in listOf("provider.unbind(", "scanner.close()", "executor.shutdown()", "if (camera) ScannerView(",
            "ImplementationMode.COMPATIBLE", "Barcode.FORMAT_QR_CODE", "STRATEGY_KEEP_ONLY_LATEST", "OnboardingFlow.FAILED_FRAMES"))
            assertTrue(pin, scanner.contains(pin))
        assertTrue(scanner.contains("val camera = active && live"))
        assertFalse(scanner.lines().any { it.contains("Log.") && (it.contains("raw") || it.contains("token")) })
        for (banned in listOf("FLAG_SECURE", "rememberSaveable", "putExtra")) assertFalse(banned, scanner.contains(banned))
    }

    @Test fun aCameraThatNeverOpensReachesFail() {
        // Review WR-55: CameraX reports a camera in use, disabled by policy or failed only in its state, after a bind that
        // succeeded, and no frame ever comes to fail on. CameraX cannot run in a unit test, so this is pinned: the bound
        // camera's state is watched, any error latches the failure once, as a bind that throws does, and the watch ends
        // with the scanner.
        val scanner = code(repoFile("$shell/OnboardingScanner.kt"))
        val bind = scanner.indexOf("val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, group.build())")
        val observe = scanner.indexOf("camera.cameraInfo.cameraState.observe(owner, watch)")
        assertTrue(bind >= 0 && observe > bind)
        assertTrue(scanner.contains("if (state.error != null && !gone.get() && latched.compareAndSet(false, true)) failed()"))
        assertTrue(scanner.contains("stopWatching = { camera.cameraInfo.cameraState.removeObserver(watch) }"))
        val dispose = scanner.substringAfter("onDispose {", "").substringBefore("\n        }")
        assertTrue(dispose, dispose.indexOf("gone.set(true)") in 0 until dispose.indexOf("stopWatching?.invoke()"))
        assertTrue(dispose, dispose.indexOf("stopWatching?.invoke()") < dispose.indexOf("release?.invoke()"))
        // Fail shows no camera, so the scanner leaves; Try again goes live and composes a new one, which binds again.
        assertTrue(scanner.contains("val camera = active && live"))
        assertTrue(scanner.contains("if (camera) ScannerView("))
        val pair = code(repoFile("$shell/OnboardingPair.kt"))
        assertTrue(pair.contains("ScanState.Idle, ScanState.Bad, ScanState.Fail -> ::scanNow"))
        assertTrue(pair.contains("if (cameraGranted(context)) host.update { it.scanned(ScanState.Live) } else actions.askCamera()"))
    }

    @Test fun pagesKeepOnlySafeValuesAndWriteTheFlagAtDone() {
        // The one route 12-08 draws: the five steps on one stage, from the entry step (D-13 to D-19).
        assertTrue(code.contains("internal fun OnboardingPages("))
        for (pin in listOf("HandsetState.onboarded(context)", "model.forget()", "OnboardingFlow.restored(", "rememberFsbOn()",
            "HandsetState.bound.value", "WelcomeStep(", "AccessStep(", "PairStep(", "AllowStep(", "DoneStep("))
            assertTrue(pin, code.contains(pin))
        // The code is dropped only on the way from Allow back to Pair, which every route takes through the one leave hook:
        // Don't pair, Back, a swipe, a key and the rail. Its rule, a pairing sent and not done is withdrawn and a paired
        // Allow only forgets, is OnboardingLeaveTest's (review CR-51 and X-01, D-24). Pinned here is what no test can run:
        // the stage registers it with the service's withdraw, or the deletion of the code saved for it when no service
        // runs.
        val leave = code.substringAfter("DisposableEffect(host, model) {", "").substringBefore("onDispose { host.leaving -= leave }")
        assertTrue(leave, leave.contains("val leave = leavingAllow(host, model) { sent -> withdrawPairing(context, sent) }"))
        assertTrue(leave, leave.contains("host.leaving += leave"))
        assertTrue(code.contains("if (service != null) service.cancelPair(sent) else File(context.filesDir, PendingPair.FILE).delete()"))
        assertFalse(code.contains("if (from == ObStep.Allow && to == ObStep.Pair) model.forget()"))
        assertFalse(code.contains("if (host.flow.pair == PairState.Busy) model.withdraw"))
        assertTrue(code.contains("if (HandsetState.bound.value) actions.skip() else host.update { it.skip() }"))
        // Only the step, the skip flag and the way without a computer are saved with the activity, never the code (UI-SPEC "What the screen may show").
        val saved = repoFile("$shell/OnboardingScreen.kt").readLines().filter { it.contains("rememberSaveable") }
        for (line in saved) for (banned in listOf("scanned", "token", "ParsedQr", "frozen")) assertFalse(line, line.contains(banned))
        assertEquals(
            listOf("var savedStep by rememberSaveable { mutableStateOf(entry) }",
                "var savedSkipped by rememberSaveable { mutableStateOf(false) }",
                "var savedVoice by rememberSaveable { mutableStateOf(false) }"),
            saved.filter { it.contains("by rememberSaveable") }.map { it.trim() },
        )
        // beginPair says whether it sent, so a token already used shows Expired (D-16).
        val service = code(repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"))
        val begin = service.substringAfter("fun beginPair(", "").substringBefore("\n    }\n")
        assertTrue(begin, begin.contains("): Boolean") && begin.contains("return true"))
        // The service's withdraw: the saved code is deleted at once, then the bridge withdraws its pairing on the
        // observation thread, and a binding that landed before that is ended as Unpair ends one (review CR-51).
        val cancel = service.substringAfter("internal fun cancelPair(sentVersion: Long) {", "").substringBefore("\n    }\n")
        val deleted = cancel.indexOf("File(filesDir, PendingPair.FILE).delete()")
        assertTrue(cancel, deleted >= 0 && deleted < cancel.indexOf("observationHandler.post(work)"))
        assertTrue(cancel, cancel.contains(
            "if (!bridge.cancelPair() && OnboardingFlow.paired(HandsetState.bound.value, HandsetState.bindingVersion.value, sentVersion)) unpair()"))
        // Allow takes the pairing's answer through the flow, which reads a late binding after Expired too (review CR-51),
        // and the computer's refusal apart from no answer at all (review IN-54).
        val answer = code(repoFile("$shell/OnboardingAllow.kt"))
        assertTrue(answer.contains("val refused by HandsetState.pairRefused.collectAsState()"))
        assertTrue(answer.contains("host.update { it.answered(model.paired(bound, version), refused, failed) }"))
        assertFalse(answer.contains("if (host.flow.pair != PairState.Busy) return@LaunchedEffect"))
        // Allow names its plane once, by its state, and speaks the core through the format string (UD-6, UD-30).
        val allowFile = repoFile("$shell/OnboardingAllow.kt")
        assertEquals(1, Regex(Regex.escape("ObPaneTitle(")).findAll(allowFile.readText()).count())
        val allow = code(allowFile)
        for (pin in listOf("LOST_TITLE", "ALLOW_TITLE", "fsbNamed(")) assertTrue(pin, allow.contains(pin))
        assertFalse(allow.contains("\"FSB, "))
    }

    /**
     * Without a computer (owner, 2026-12-26) the fourth plane draws Voice from the moment it is chosen until the flight back
     * has landed, and Pair flies there two frames later: an element that joins a flight late does not fly.
     */
    @Test fun voiceTakesAllowsPlaneAndIsDrawnBeforeTheFlight() {
        assertTrue(code.contains("ObStep.Allow -> if (voice || lingers) VoiceStep(host, stepActions) else AllowStep(host, model, stepActions)"))
        assertTrue(code.contains("if (!voice) snapshotFlow { host.resting }.first { it }\n        lingers = voice"))
        val pair = code(repoFile("$shell/OnboardingPair.kt"))
        assertTrue(pair.contains("ObSkip(OnboardingCopy.NO_COMPUTER, talk, hot = true) { host.update { it.noComputer() } }"))
        assertTrue(pair.contains("repeat(2) { withFrameMillis { } }"))
        assertTrue(pair.contains("if (now.step == ObStep.Pair && now.voice) host.next()"))
    }

    /** D-03 and D-17: voice is turned on by a tap, through the switch's own way, with where the words go in view. */
    @Test fun voiceIsTurnedOnOnlyByItsButton() {
        val voice = code(repoFile("$shell/OnboardingVoice.kt"))
        assertEquals(1, Regex("voice\\.turn\\(").findAll(voice).count())
        assertTrue(voice.contains("if (!fsbOn(context)) host.update { it.fsbOff() } else if (voice.state != null) voice.turn(true)"))
        assertTrue(voice.contains("{ if (ready) host.next() else turnOn() }"))
        assertEquals("its own function and the button", 2, Regex("turnOn\\(\\)").findAll(voice).count())
        assertTrue(voice.contains("ObFact(WHERE, OnboardingCopy.VOICE_WHERE_TITLE, AnnotatedString(voice.where), second)"))
        // Whoever has a key has nothing to do with FSB's server, and the step asks nothing before it shows.
        assertTrue(voice.contains("freeTrial(ask = flow.step == ObStep.Allow && voice.state?.connected == false)"))
        for (banned in listOf("RECORD_AUDIO", "rememberLauncherForActivityResult", "Usd", "Figures.cost", "Log.")) assertFalse(banned, voice.contains(banned))
        assertEquals(1, Regex("ObPaneTitle\\(").findAll(voice).count())
    }

    @Test fun onlyTheReadAndThePairingArmTheAdvance() {
        // Review WR-52: Pair and Allow move on by themselves only when the flow's advance flag says the read or the
        // pairing just happened, before the 900 ms and after it, so Back from Done and the rail do not fly back there.
        val pair = code(repoFile("$shell/OnboardingPair.kt"))
        assertTrue(pair.contains("val advancing = current && scan == ScanState.Found && flow.advance"))
        assertTrue(pair.contains("if (now.step == ObStep.Pair && now.scan == ScanState.Found && now.advance) host.next()"))
        val allow = code(repoFile("$shell/OnboardingAllow.kt"))
        assertTrue(allow.contains("val advancing = current && pair == PairState.Done && flow.advance"))
        assertTrue(allow.contains("if (after.step == ObStep.Allow && after.pair == PairState.Done && after.advance) host.next()"))
    }

    @Test fun theOwnersPauseEndsOnlyOnceTheCodeGoesOut() {
        // Review IN-56: the Allow tap clears nothing. beginPair ends the Pause once its pairing socket is open, after the
        // dial and the used-token checks, for the tap and for a code saved for the service as it starts alike.
        val tap = code(repoFile("$shell/OnboardingAllow.kt")).substringAfter("fun allow() {", "").substringBefore("\n    }\n")
        assertTrue(tap, tap.contains("service.beginPair(code.token, code.dial, code.purpose, code.fingerprint)"))
        assertFalse(tap, tap.contains("clearFromResumeControl"))
        val service = code(repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"))
        val begin = service.substringAfter("fun beginPair(", "").substringBefore("\n    }\n")
        val cleared = begin.indexOf("if (bridge.openPair(token) != null) pauseLatch.clearFromResumeControl()")
        assertTrue(begin, cleared > begin.indexOf("PairingPayload.consume(token)"))
        assertTrue(begin, begin.indexOf("PairingPayload.consume(token)") > begin.indexOf("PairingPayload.dialAllowed(purpose, dial)"))
        assertEquals(1, Regex(Regex.escape("clearFromResumeControl()")).findAll(begin).count())
        // The saved code goes through the same beginPair.
        val started = service.substringAfter("val pending = PendingPair.take(filesDir)", "")
        assertTrue(started.substringBefore("} else if").contains("beginPair(pending.token, pending.dial, pending.purpose, pending.fingerprint)"))
    }

    @Test fun theComputersRefusalReachesAllowApartFromNoAnswer() {
        // Review IN-54: the service keeps the bridge's refusal for Allow, over the cable and Wi-Fi alike, apart from
        // pairFailed, and a new attempt clears it.
        val service = code(repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"))
        val refused = service.substringAfter("client.onPairRefused = {", "").substringBefore("\n            }\n")
        assertTrue(refused, refused.contains("HandsetState.pairRefused.value = true"))
        assertFalse(refused, refused.contains("PairingPayload.LAN") || refused.contains("pairFailed"))
        val begin = service.substringAfter("fun beginPair(", "").substringBefore("\n    }\n")
        assertTrue(begin, begin.contains("HandsetState.pairRefused.value = false"))
    }

    @Test fun aCodeThatCannotBeSavedEndsNoProcess() {
        // Review IN-57: the write runs on the main thread of the process the accessibility service shares, so a failure
        // is caught, answered as not kept, and logged by its class alone, never with the code.
        val allow = code(repoFile("$shell/OnboardingAllow.kt"))
        val tap = allow.substringAfter("fun allow() {", "").substringBefore("\n    }\n")
        val save = tap.substringAfter("model.allow(", "")
        assertTrue(save, save.contains("runCatching { PendingPair.save(context.filesDir, code.token, code.dial, code.purpose, code.exp, code.fingerprint) }"))
        assertTrue(save, save.contains(".onFailure { error -> Log.w(TAG, \"Pairing code not saved: \${error.javaClass.simpleName}\") }"))
        assertTrue(save, save.contains(".isSuccess"))
        val logs = allow.lines().filter { it.contains("Log.") }
        assertEquals(1, logs.size)
        for (banned in listOf("token", "dial", "fingerprint", "error.message", "\$error\"", "\$code")) assertFalse(banned, logs.single().contains(banned))
    }

    @Test fun allowWithFsbOffGoesBackToAccessInsteadOfSavingACode() {
        // Review WR-51: with no service running and FSB off, nothing would send a saved code. Allow pairing sends the
        // person back to Access before the model is asked, so no code is saved and no Pairing is shown.
        val tap = code(repoFile("$shell/OnboardingAllow.kt")).substringAfter("fun allow() {", "").substringBefore("\n    }\n")
        val off = tap.indexOf("if (running == null && !fsbOn(context)) {")
        val asked = tap.indexOf("model.allow(")
        assertTrue(tap, off >= 0 && asked > off)
        val turned = tap.substring(off, asked)
        assertTrue(turned, turned.contains("host.update { it.fsbOff() }"))
        assertTrue(turned, turned.indexOf("return") > turned.indexOf("host.update { it.fsbOff() }"))
    }

    /** Modifiers, and the one view, that take pointer input on the node they are applied to. */
    private val pointerInput = Regex(
        """\b(verticalScroll|horizontalScroll|scrollable|scrollableArea|scrollable2D|draggable|draggable2D|anchoredDraggable|""" +
            """transformable|pointerInput|pointerInteropFilter|clickable|combinedClickable|selectable|toggleable|triStateToggleable|""" +
            """nestedScroll|overscroll|hoverable|pointerHoverIcon|AndroidView)\b""",
    )

    /** The lines of [text], imports aside, that apply something that takes a touch, trimmed. */
    private fun touching(text: String): List<String> =
        text.lines().filterNot { it.trim().startsWith("import ") }.filter { pointerInput.containsMatchIn(it) }.map { it.trim() }

    /** [file]'s text without its comment lines. */
    private fun code(file: File): String = file.readLines().filterNot { line ->
        val trimmed = line.trim()
        trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")
    }.joinToString("\n")

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
