import XCTest

private typealias BeginTouch = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Unmanaged<AnyObject>?
private typealias MoveTouch = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Void
private typealias LiftTouch = @convention(c) (AnyObject, Selector, Double) -> Void
private typealias MakeRecord = @convention(c) (AnyObject, Selector, NSString, Int) -> Unmanaged<AnyObject>?
private typealias AddPath = @convention(c) (AnyObject, Selector, AnyObject) -> Void
private typealias Synthesize = @convention(c) (AnyObject, Selector, UnsafeMutablePointer<Unmanaged<NSError>?>?) -> Bool
private typealias Press = @convention(c) (AnyObject, Selector) -> Void

/// One gesture: when it can be made, how, and how the runner sees that it arrived. That a call came back proves nothing.
@MainActor private struct Act {
    /// Looks for what is to be touched and gives the gesture ready to be made, or nil while it cannot be made.
    let aim: () -> (() throws -> Void)?
    /// A count or a page that the gesture changes, or nil while it cannot be read.
    let proof: () -> Int?
    var hasLanded: (_ before: Int, _ after: Int) -> Bool = { $1 == $0 + 1 }
    /// How many seconds the proof may take.
    var patience = 5
    /// Whether the app of the gesture is gone, so that nobody can tell what became of it.
    var isLost: () -> Bool
    /// Whether the gesture leaves the fixture, so that the next one starts with the way back.
    var leavesFixture = false
}

/// What one act came to. An act that missed has no time of a proof.
private struct Attempt {
    let callMs: Double
    let proofMs: Double?
}

/// By what the runner sees that a key did something, or `none` when it cannot see that.
private enum Proof: String {
    case field_length, previous_screen, springboard_front, front_app_changed, none
}

private extension Key {
    /// What `typeKey` gets for it. XCTest's own names for Return and Delete do nothing on iOS: Return is a line feed there,
    /// and nothing stands for Delete, which has a key on the screen.
    var forTypeKey: String? {
        switch self {
        case .return: "\n"
        case .space: " "
        case .tab: "\t"
        case .text_a: "a"
        case .text_1: "1"
        default: nil
        }
    }
}

extension Commander {
    // MARK: S7

    /// Makes a gesture again and again, and counts those that arrived. The proof is read before and after each. A press that
    /// could not be made is no press that missed, so such a series ends with an error and tells no count.
    func actSeries(_ gesture: Gesture, on target: Target, by route: Route, times: Int) async throws -> Answer {
        guard gesture.targets.contains(target) else { throw Answer.refused("argument:target") }
        guard gesture.routes.contains(route) else { throw Answer.refused("argument:route") }
        let act = try await act(gesture, on: target, by: route)
        var attempts: [Attempt] = []
        for turn in 0..<times {
            try await checkStop()
            attempts.append(try await attempt(act, isFirst: turn == 0))
            if act.leavesFixture, await !bringFixtureForward() { throw Answer.failed("interrupted") }
        }
        let calls = attempts.map(\.callMs)
        let proofs = attempts.compactMap(\.proofMs)
        return Answer(value: [
            "landed": Value(proofs.count),
            "mean_ms": Value(calls.reduce(0, +) / Double(calls.count)),
            "max_ms": Value(calls.max()),
            "max_proof_ms": Value(proofs.max()),
        ])
    }

    /// Makes one act and waits for its proof. It throws when the act could not be made, or when nobody can tell whether it
    /// arrived: the app is gone, an alert took the press, or XCTest found an issue.
    private func attempt(_ act: Act, isFirst: Bool) async throws -> Attempt {
        var ready: (make: () throws -> Void, before: Int)?
        guard await until(seconds: 5, {
            if let make = act.aim(), let before = act.proof() { ready = (make, before) }
            return ready != nil
        }), let ready else { throw Answer.failed(isFirst ? "not_in_front" : "interrupted") }

        let issues = Issues.count
        let began = ContinuousClock.now
        try ready.make()
        let made = ContinuousClock.now
        var after: Int?
        let hasLanded = await until(seconds: act.patience) {
            after = act.proof()
            return after.map { act.hasLanded(ready.before, $0) } ?? false
        }
        let proofMs = milliseconds(ContinuousClock.now - made)
        if !hasLanded, after == nil || act.isLost() || isAlertOpen { throw Answer.failed("interrupted") }
        guard Issues.count == issues else { throw Answer.failed(Issues.lastDetail) }
        return Attempt(callMs: milliseconds(made - began), proofMs: hasLanded ? proofMs : nil)
    }

    /// Opens the screen that a gesture needs, once: a change of screen sets the counts back to 0.
    private func act(_ gesture: Gesture, on target: Target, by route: Route) async throws -> Act {
        switch gesture {
        case .tap_element: return try await tap(target) { element, _ in { element.tap() } }
        case .tap_point: return try await tap(target) { element, app in
            let point = element.center
            return route == .private ? { try self.touch([point], hold: 0.05) } : { app.coordinate(at: point).tap() }
        }
        case .long_press:
            try await ready("gestures")
            return counted("longPressCount", on: fixture.staticTexts["longPressTarget"]) { target in
                let point = target.center
                return route == .private ? { try self.touch([point], hold: 1) } : { target.press(forDuration: 1) }
            }
        case .swipe:
            try await ready("gestures")
            return counted("swipeCount", on: fixture.staticTexts["swipeTarget"]) { target in { target.swipeLeft() } }
        case .drag:
            try await ready("gestures")
            let zone = fixture.staticTexts["dropZone"]
            return counted("dropCount", on: fixture.staticTexts["dragItem"]) { item in { item.press(forDuration: 0.5, thenDragTo: zone) } }
        case .home:
            try await ready("tap")
            return leaving(proof: { self.isHomeShown }) { XCUIDevice.shared.press(.home) }
        case .app_switcher:
            try await ready("tap")
            return leaving(proof: { self.isAppSwitcherShown }) { self.openAppSwitcher() }
        case .open_link:
            let page = try firstPage()
            try await ready("tap")
            var act = leaving(proof: { self.isInFront(self.safari, safariID) && self.openPage == 0 }) { XCUIDevice.shared.system.open(page) }
            act.patience = 10
            // The phone may open links in another browser than Safari.
            act.isLost = { !self.isInFront(self.fixture, self.fixtureID) && !self.isInFront(self.safari, safariID) }
            return act
        }
    }

    /// A tap on one of the four targets. `press` gives it for an element that can be touched.
    private func tap(_ target: Target, _ press: @escaping (XCUIElement, XCUIApplication) -> () throws -> Void) async throws -> Act {
        switch target {
        case .swiftui_row:
            try await ready("tap")
            return counted("rowTapCount", on: fixture.buttons["swiftuiRow"]) { press($0, self.fixture) }
        case .keyboard_key:
            try await ready("fields")
            try await focus(.plain)
            // The keyboard shows capitals at the start of a text.
            let key = fixture.keyboards.keys.matching(NSPredicate(format: "label ==[c] 'a'")).firstMatch
            return counted("len-plain", on: key) { press($0, self.fixture) }
        case .safari_link:
            try await ready("tap")
            let safari = try openSafari()
            guard await until(seconds: 20, { openPage == 0 }) else { throw Answer.failed("no_heading") }
            return Act(
                aim: {
                    guard let page = self.openPage else { return nil }
                    let link = safari.webViews.links["Spike link \(page == 0 ? "B" : "A")"].firstMatch
                    return link.isHittable ? press(link, safari) : nil
                },
                proof: { self.openPage },
                hasLanded: { $0 != $1 },
                patience: 10,
                isLost: { safari.state != .runningForeground }
            )
        default:
            try await ready("tap")
            return counted("tapCount", on: fixture.buttons["tapButton"]) { press($0, self.fixture) }
        }
    }

    /// A gesture on something in the fixture, which counts those that arrive.
    private func counted(_ counter: String, on target: XCUIElement, _ press: @escaping (XCUIElement) -> () throws -> Void) -> Act {
        Act(
            aim: { target.isHittable ? press(target) : nil },
            proof: { self.count(counter) },
            isLost: { self.fixture.state != .runningForeground }
        )
    }

    /// A gesture that leaves the fixture. `proof` must be false before it and true after it.
    private func leaving(proof: @escaping () -> Bool, _ make: @escaping () -> Void) -> Act {
        Act(
            aim: { proof() ? nil : make },
            proof: { proof() ? 1 : 0 },
            isLost: { false },
            leavesFixture: true
        )
    }

    /// Which of the harness's two pages Safari shows, 0 or 1, or nil while it shows neither.
    private var openPage: Int? {
        ["A", "B"].firstIndex { safari.webViews.staticTexts["Spike page \($0)"].exists }
    }

    /// One path through the middles of so many zones. The fixture counts the paths that ended, so that a path which never
    /// arrived is not taken for the one before it.
    func multiPointPath(through count: Int) async throws -> Answer {
        try await ready("gestures")
        let zones = (1...count).map { fixture.otherElements["zone-\($0)"] }
        let path = counted("pathCount", on: zones[0]) { _ in
            let points = zones.map(\.center)
            return { try self.touch(points, pace: 0.3, hold: 0.2) }
        }
        let hasArrived = try await attempt(path, isFirst: true).proofMs != nil
        return Answer(value: ["zonesVisited": hasArrived ? Value(self.count("zonesVisited")) : Value(0)])
    }

    // MARK: Keys

    /// Presses one key once. A key that nothing presses here is answered so and never faked.
    func pressKey(_ key: Key) async throws -> Answer {
        switch key {
        case .home: return try await press(act(.home, on: .springboard, by: .public), seenBy: .springboard_front)
        case .app_switcher: return try await press(act(.app_switcher, on: .springboard, by: .public), seenBy: .springboard_front)
        case .return, .delete, .space, .tab, .text_a, .text_1: return try await press(typing(key), seenBy: .field_length)
        case .back_button, .back_edge_swipe: return try await press(goingBack(key), seenBy: .previous_screen)
        case .action: return try await press(openingApp(.action), seenBy: .front_app_changed)
        case .camera: return try await press(openingApp(.camera), seenBy: .front_app_changed)
        #if targetEnvironment(simulator)
        case .volume_up, .volume_down, .lock: return Answer(status: .not_possible_on_simulator)
        #else
        case .volume_up: return try await pressUnseen { XCUIDevice.shared.press(.volumeUp) }
        case .volume_down: return try await pressUnseen { XCUIDevice.shared.press(.volumeDown) }
        case .lock: return try await pressUnseen { try pressLock() }
        #endif
        }
    }

    private func press(_ act: Act, seenBy proof: Proof) async throws -> Answer {
        let hasLanded = try await attempt(act, isFirst: true).proofMs != nil
        return Answer(value: ["landed": Value(hasLanded ? 1 : 0), "proof": .text(proof.rawValue)])
    }

    /// A press that leaves nothing behind which the runner could look at. It is never said to have landed.
    private func pressUnseen(_ press: () throws -> Void) async throws -> Answer {
        try await ready("tap")
        let issues = Issues.count
        try press()
        guard Issues.count == issues else { throw Answer.failed(Issues.lastDetail) }
        return Answer(value: ["landed": Value(0), "proof": .text(Proof.none.rawValue)])
    }

    /// Locks the phone as its side button does. No public call does that, and only the owner's passcode opens it again.
    func pressLock() throws(Answer) {
        try probe("XCUIDevice", "pressLockButton") { selector, method in
            unsafeBitCast(method, to: Press.self)(XCUIDevice.shared, selector)
        }.get()
    }

    /// A key of the keyboard, pressed while the field of several lines has the focus.
    private func typing(_ key: Key) async throws -> Act {
        try await ready("fields")
        try await focus(.multi)
        if key == .delete {
            fixture.typeText("a")
            guard await until(seconds: 5, { count("len-multi") == 1 }) else { throw Answer.failed("nothing_to_delete") }
        }
        let name = key.forTypeKey
        var act = counted("len-multi", on: name == nil ? fixture.keyboards.keys["delete"] : element(of: .multi)) { target in
            { if let name { target.typeKey(name, modifierFlags: []) } else { target.tap() } }
        }
        act.hasLanded = key == .delete ? { $1 < $0 } : { $1 > $0 }
        return act
    }

    /// The way back from the second page, by the button above it or by a swipe from the left edge.
    private func goingBack(_ key: Key) async throws -> Act {
        try await ready("nav")
        if count("pageShown") == 1 { fixture.buttons["openSecondPage"].tap() }
        guard await until(seconds: 5, { count("pageShown") == 2 }) else { throw Answer.failed("no_second_page") }
        let edge = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
        let farSide = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))
        var act = counted("pageShown", on: fixture.navigationBars.buttons.firstMatch) { button in
            key == .back_button ? { button.tap() } : { edge.press(forDuration: 0.05, thenDragTo: farSide) }
        }
        act.hasLanded = { $1 == $0 - 1 }
        return act
    }

    /// A button of the phone that opens an app, or whatever the owner chose for it.
    private func openingApp(_ button: XCUIDevice.Button) async throws -> Act {
        guard XCUIDevice.shared.hasHardwareButton(button) else { throw Answer(status: .no_call_found, detail: "no_such_button") }
        try await ready("tap")
        return leaving(proof: { !self.isInFront(self.fixture, self.fixtureID) }) { XCUIDevice.shared.press(button) }
    }

    // MARK: The private touch path

    /// One finger that comes down on the first point, goes on to each of the others every `pace` seconds, stays for `hold`
    /// seconds and lifts. Nothing public takes its place when a call is missing.
    private func touch(_ points: [CGPoint], pace: Double = 0, hold: Double) throws {
        let begin = try find("XCPointerEventPath", "initForTouchAtPoint:offset:")
        let move = try find("XCPointerEventPath", "moveToPoint:atOffset:")
        let lift = try find("XCPointerEventPath", "liftUpAtOffset:")
        var path: AnyObject?
        let exception = SpikeTry.catching {
            path = allocated("XCPointerEventPath").flatMap {
                unsafeBitCast(begin.method, to: BeginTouch.self)($0, begin.selector, points[0], 0)?.takeRetainedValue()
            }
            guard let path else { return }
            for (number, point) in points.enumerated().dropFirst() {
                unsafeBitCast(move.method, to: MoveTouch.self)(path, move.selector, point, Double(number) * pace)
            }
            unsafeBitCast(lift.method, to: LiftTouch.self)(path, lift.selector, Double(points.count - 1) * pace + hold)
        }
        try play(path, exception)
    }

    /// Has the system carry out a path of touches or of text, as XCTest does with its own. `exception` is what making the
    /// path raised.
    func play(_ path: AnyObject?, _ exception: String?) throws {
        if let exception { throw Answer(status: .probe_raised, detail: exception) }
        guard let path else { throw Answer.failed("no_path") }
        let make = try find("XCSynthesizedEventRecord", "initWithName:interfaceOrientation:")
        let add = try find("XCSynthesizedEventRecord", "addPointerEventPath:")
        let synthesize = try find("XCSynthesizedEventRecord", "synthesizeWithError:")
        var isPlayed = false
        var fault: Unmanaged<NSError>?
        let exception = SpikeTry.catching {
            let record = allocated("XCSynthesizedEventRecord").flatMap {
                unsafeBitCast(make.method, to: MakeRecord.self)($0, make.selector, "spike", UIInterfaceOrientation.portrait.rawValue)?.takeRetainedValue()
            }
            guard let record else { return }
            unsafeBitCast(add.method, to: AddPath.self)(record, add.selector, path)
            isPlayed = unsafeBitCast(synthesize.method, to: Synthesize.self)(record, synthesize.selector, &fault)
        }
        if let exception { throw Answer(status: .probe_raised, detail: exception) }
        if !isPlayed { throw fault?.takeUnretainedValue() ?? Answer.failed("not_played") }
    }

    // MARK: Typing

    /// Empties the fields of the open screen `fields`, puts the focus into one and waits until the keyboard has come up. When
    /// a field cannot be emptied or is not there, the screen is beyond repair, and every cell after this one would be lost
    /// with it. A new start repairs it, once and before anything was typed. An alert that came up meanwhile took the presses.
    func focus(_ field: FieldKind) async throws {
        do {
            try await giveFocus(to: field)
        } catch let ending as Answer {
            if isAlertOpen { throw Answer.failed("other_alert_open") }
            guard ["not_cleared", "no_field"].contains(ending.detail) else { throw ending }
            try await start("fields")
            try await giveFocus(to: field)
        }
    }

    /// A text left in a field can keep the focus there or lie selected, and then the next key replaces all of it. No press of
    /// this one is measured, so each may be made again.
    private func giveFocus(to field: FieldKind) async throws {
        let areEmpty = { FieldKind.allCases.allSatisfy { self.count("len-\($0.rawValue)") == 0 } }
        guard try await press(fixture.buttons["clearFields"], until: areEmpty) else { throw Answer.failed("not_cleared") }
        guard try await press(element(of: field), until: { hasFocus(field) }) else { throw Answer.failed("not_focused") }
        // It is in the tree before it has come up, and a key pressed by `typeKey` sends it below the screen for a second. The
        // first keyboard of a new phone lies under an introduction.
        let bottom = fixture.frame.maxY
        let introduction = fixture.buttons["Continue"]
        let isUp = await until(seconds: 10) {
            if introduction.exists { introduction.tap() }
            return (try? fixture.keyboards.firstMatch.snapshot().frame.maxY).map { $0 <= bottom } ?? false
        }
        guard isUp else { throw Answer.failed("no_keyboard") }
    }

    func hasFocus(_ field: FieldKind) -> Bool {
        let focused = fixture.staticTexts["focusedField"]
        return focused.exists && focused.label == field.rawValue
    }

    /// Taps an element up to three times until something holds. Gives whether it does.
    private func press(_ element: XCUIElement, until condition: () -> Bool) async throws -> Bool {
        guard await until(seconds: 15, { element.isHittable }) else { throw Answer.failed("no_field") }
        for _ in 0..<3 where !condition() {
            element.tap()
            _ = await until(seconds: 3, condition)
        }
        return condition()
    }

    func element(of field: FieldKind) -> XCUIElement {
        switch field {
        case .plain: fixture.textFields["plainField"]
        case .multi: fixture.textViews["multiField"]
        case .secure: fixture.secureTextFields["secureField"]
        case .web: fixture.webViews.textFields["webInput"]
        }
    }
}

extension XCUIElement {
    /// The middle of the frame, on the screen.
    var center: CGPoint {
        let frame = frame
        return CGPoint(x: frame.midX, y: frame.midY)
    }
}

extension XCUIApplication {
    func coordinate(at point: CGPoint) -> XCUICoordinate {
        coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: point.x, dy: point.y))
    }
}
