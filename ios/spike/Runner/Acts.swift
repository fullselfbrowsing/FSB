import XCTest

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

extension Commander {
    // MARK: S7

    /// Makes a gesture again and again, and counts those that arrived. The proof is read before and after each. A press that
    /// could not be made is no press that missed, so such a series ends with an error and tells no count.
    func actSeries(_ gesture: Gesture, on target: Target, by route: Route, times: Int) async throws -> Answer {
        guard gesture.targets.contains(target) else { throw Answer.refused("argument:target") }
        guard gesture.routes.contains(route) else { throw Answer.refused("argument:route") }
        let act = try await act(gesture, on: target)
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
            return act.isLost() || after.map { act.hasLanded(ready.before, $0) } ?? false
        }
        let proofMs = milliseconds(ContinuousClock.now - made)
        guard after != nil, !act.isLost() else { throw Answer.failed("interrupted") }
        guard Issues.count == issues else { throw Answer.failed(Issues.lastDetail) }
        if !hasLanded, isAlertOpen { throw Answer.failed("interrupted") }
        return Attempt(callMs: milliseconds(made - began), proofMs: hasLanded ? proofMs : nil)
    }

    /// Opens the screen that a gesture needs, once: a change of screen sets the counts back to 0.
    private func act(_ gesture: Gesture, on target: Target) async throws -> Act {
        switch gesture {
        case .tap_element: return try await tap(target) { element, _ in { element.tap() } }
        case .tap_point: return try await tap(target) { element, app in
            let point = element.center
            return { app.coordinate(at: point).tap() }
        }
        case .long_press:
            try await ready("gestures")
            return counted("longPressCount", on: fixture.staticTexts["longPressTarget"]) { target in { target.press(forDuration: 1) } }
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
            return leaving(proof: { self.appSwitcher.exists }) { self.openAppSwitcher() }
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
    private func tap(_ target: Target, _ press: @escaping (XCUIElement, XCUIApplication) -> () -> Void) async throws -> Act {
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
    private func counted(_ counter: String, on target: XCUIElement, _ press: @escaping (XCUIElement) -> () -> Void) -> Act {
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

    // MARK: Typing

    /// Puts the focus into a field of the open screen `fields` and waits for the keyboard.
    func focus(_ field: FieldKind) async throws {
        let isFocused = { self.fixture.staticTexts["focusedField"].label == field.rawValue }
        let element = element(of: field)
        guard await until(seconds: 15, { element.isHittable }) else { throw Answer.failed("no_field") }
        if !isFocused() { element.tap() }
        guard await until(seconds: 5, isFocused) else { throw Answer.failed("not_focused") }
        guard fixture.keyboards.firstMatch.waitForExistence(timeout: 5) else { throw Answer.failed("no_keyboard") }
        // The first keyboard of a new phone lies under an introduction.
        let introduction = fixture.buttons["Continue"]
        if introduction.exists { introduction.tap() }
    }

    private func element(of field: FieldKind) -> XCUIElement {
        switch field {
        case .plain: fixture.textFields["plainField"]
        case .multi: fixture.textViews["multiField"]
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
