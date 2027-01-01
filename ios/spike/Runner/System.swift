import XCTest

/// What the system puts on the screen (S17).
enum Surface: String, CaseIterable, Sendable {
    case permission_alert, notification_banner, notification_center, share_sheet, control_center, keyboard
}

/// What the fixture can ask iOS for. iOS asks once per install, so each command has a kind of its own.
private enum Permission: String {
    case camera, microphone, calendar
}

/// A surface that a command has brought up.
@MainActor private struct Raised {
    let surface: Surface
    /// The app whose tree should hold it, and where in that tree.
    let owner: String
    let element: XCUIElement
    /// The number of the notification, for the two surfaces that need one.
    var note: Int?
}

/// What the one press of `surface_touch` came to.
private enum Touch {
    case changed, unchanged
    /// The named control is not there, and nothing was pressed in its place.
    case absent
}

/// The name of the fixture as iOS quotes it in its questions. The runner's own begins with the same letters.
private let fixtureName = "\u{201C}FSBSpike\u{201D}"

extension Commander {
    // MARK: S17

    /// Brings up a surface, counts what a tree says of it, and closes it. No text of it leaves the runner.
    func surfaceRead(_ surface: Surface) async throws -> Answer {
        try await withSurface(surface, asking: .camera) { raised in
            // A surface fills up while it comes in. Two readings that agree are one of the whole.
            var tree = try? raised.element.snapshot()
            for _ in 0..<5 {
                let before = tree.map { TreeSize($0).nodes }
                try await Task.sleep(for: .milliseconds(500))
                guard let next = try? raised.element.snapshot() else { break }
                tree = next
                if before == TreeSize(next).nodes { break }
            }
            return Answer(value: [
                "present": .flag(tree != nil),
                "node_count": Value(tree.map { TreeSize($0).nodes } ?? 0),
                "button_count": Value(tree.map { buttons(in: $0) } ?? 0),
                "owned_by": .text(tree == nil ? "other" : raised.owner),
            ])
        }
    }

    /// Brings up a surface, presses the one harmless control that the plan names for it, and closes it.
    func surfaceTouch(_ surface: Surface) async throws -> Answer {
        try await withSurface(surface, asking: .microphone) { raised in
            var detail: String?
            let touch = try await self.touch(raised, detail: &detail)
            // Something else took the press. That is no surface which a touch does not change.
            let isLost = raised.owner == "fixture" && !isInFront(fixture, fixtureID)
            if touch == .unchanged, isLost || isOtherAlertOpen { throw Answer.failed("interrupted") }
            return Answer(value: ["changed": .flag(touch == .changed)], detail: touch == .absent ? "control_absent" : detail)
        }
    }

    /// Both commands begin and end on the screen `tap`. What failed in between leaves nothing open either.
    private func withSurface(_ surface: Surface, asking permission: Permission, _ body: (Raised) async throws -> Answer) async throws -> Answer {
        try await ready("tap")
        var raised: Raised?
        do {
            let shown = try await raise(surface, asking: permission)
            raised = shown
            var answer = try await body(shown)
            try await close(shown)
            answer.value["closed"] = .flag(try await isClosed())
            return answer
        } catch {
            if let raised { try? await close(raised) }
            _ = try? await isClosed()
            throw error
        }
    }

    private func raise(_ surface: Surface, asking permission: Permission) async throws -> Raised {
        switch surface {
        case .permission_alert:
            guard result(of: permission) == "not_asked" else { throw Answer.refused("already_asked") }
            fixture.buttons["askPermission-\(permission.rawValue)"].tap()
            return try shown(Raised(surface: surface, owner: "springboard", element: prompt(for: permission)))
        case .notification_banner:
            let (id, _) = try await notes.postOwn()
            return Raised(surface: surface, owner: "springboard", element: try shownBanner(id), note: id)
        case .notification_center:
            let (id, _) = try await openNotificationCenterWithNote()
            return Raised(surface: surface, owner: "springboard", element: springboard, note: id)
        case .share_sheet:
            shareButton.tap()
            return try shown(Raised(surface: surface, owner: "fixture", element: shareSheet))
        case .control_center:
            try await pullDown(at: 0.95)
            return Raised(surface: surface, owner: "springboard", element: springboard)
        case .keyboard:
            try await show("fields")
            try await focus(.plain)
            return Raised(surface: surface, owner: "fixture", element: fixture.keyboards.firstMatch)
        }
    }

    /// Waits for a surface. One that lies over the fixture and is in no tree is an answer. One that never came is none.
    private func shown(_ raised: Raised) throws -> Raised {
        if !raised.element.waitForExistence(timeout: 10), isInFront(fixture, fixtureID), shareButton.isHittable { throw Answer.failed("not_raised") }
        return raised
    }

    private func touch(_ raised: Raised, detail: inout String?) async throws -> Touch {
        switch raised.surface {
        case .permission_alert:
            // Each button is in the tree twice.
            let allow = raised.element.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Allow'")).firstMatch
            guard allow.exists else { return .absent }
            allow.tap()
            return await until(seconds: 5) { !raised.element.exists && result(of: .microphone) == "granted" } ? .changed : .unchanged
        case .notification_banner:
            if try holds(raised.element) != nil { return .changed }
            // The banner of another app can take the hold, so one that brought up nothing is made again on a new notification.
            for _ in 0..<2 {
                guard await bringFixtureForward() else { throw Answer.failed("interrupted") }
                if try holds(try shownBanner(try await notes.postOwn().id)) != nil { return .changed }
            }
            return .unchanged
        case .notification_center:
            let note = notifications(raised.note ?? 0).firstMatch
            guard note.waitForExistence(timeout: 5) else { return .absent }
            guard let isEnough = try holds(note, inList: true) else { return .unchanged }
            if !isEnough { detail = viewButton }
            return .changed
        case .share_sheet:
            // Its first row is the owner's contacts, so nothing inside it is pressed.
            return (try? closeShareSheet()) == nil ? .unchanged : .changed
        case .control_center:
            let flashlight = springboard.descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS[c] 'flashlight' OR identifier CONTAINS[c] 'flashlight'")).firstMatch
            guard flashlight.waitForExistence(timeout: 3) else { return .absent }
            let look = { [flashlight.value as? String ?? "", "\(flashlight.isSelected)", flashlight.label] }
            let before = look()
            flashlight.tap()
            let hasChanged = await until(seconds: 3) { look() != before }
            // Always a second time, so that the light is as it was.
            flashlight.tap()
            return hasChanged ? .changed : .unchanged
        case .keyboard:
            let letter = fixture.keyboards.keys.matching(NSPredicate(format: "label ==[c] 'a'")).firstMatch
            guard letter.exists else { return .absent }
            letter.tap()
            return await until(seconds: 5) { count("len-plain") == 1 } ? .changed : .unchanged
        }
    }

    /// Holds a notification. Nil when that brought up no actions, and otherwise whether the hold alone was enough.
    private func holds(_ note: XCUIElement, inList: Bool = false) throws -> Bool? {
        do {
            return try openActions(of: note, inList: inList)
        } catch let fault as Answer where fault.detail == "no_actions" {
            return nil
        }
    }

    /// Closes a surface the way the plan names, whether or not the touch has done so already.
    private func close(_ raised: Raised) async throws {
        switch raised.surface {
        case .permission_alert:
            try await decline(raised.element)
        case .notification_banner, .notification_center:
            let inList = raised.surface == .notification_center
            let note = inList ? notifications(raised.note ?? 0).firstMatch : raised.element
            let areOpen = springboard.buttons[NoteAction.decline.label].firstMatch.exists
            if try areOpen || (note.exists && holds(note, inList: inList) != nil) { _ = try tap(.decline) }
            notes.removeAll()
            if inList { XCUIDevice.shared.press(.home) }
        case .share_sheet:
            if shareSheet.exists { try closeShareSheet() }
        case .control_center:
            XCUIDevice.shared.press(.home)
        case .keyboard:
            break
        }
        try await show("tap")
    }

    /// Whether nothing is left open: no alert, no notification that is still held, the fixture in front, and its button free. The
    /// button alone does not tell, because it reads as free under an open Notification Center too. What stayed open goes with
    /// the fixture's next start.
    private func isClosed() async throws -> Bool {
        let held = springboard.buttons[NoteAction.decline.label].firstMatch
        let isFree = { [self] in !isAlertOpen && !held.exists && isInFront(fixture, fixtureID) && fixture.buttons["tapButton"].isHittable }
        if await until(seconds: 5, { isFree() }) { return true }
        if isOtherAlertOpen { throw Answer.failed("other_alert_open") }
        try await start("tap")
        return false
    }

    // MARK: The questions of iOS that the fixture raises

    /// Whether an alert is open that the fixture did not raise.
    private var isOtherAlertOpen: Bool {
        springboard.alerts.matching(NSPredicate(format: "NOT label CONTAINS %@", fixtureName)).firstMatch.exists
    }

    private func result(of permission: Permission) -> String {
        let label = fixture.staticTexts["permissionResult-\(permission.rawValue)"]
        return label.exists ? label.label : ""
    }

    private func prompt(for permission: Permission) -> XCUIElement {
        springboard.alerts.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS[c] %@", fixtureName, permission.rawValue)).firstMatch
    }

    /// Presses the button that says no on a question of the fixture's that is still there.
    private func decline(_ prompt: XCUIElement) async throws {
        for _ in 0..<3 where prompt.exists {
            prompt.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Don' OR label == 'Cancel'")).firstMatch.tap()
            _ = prompt.waitForNonExistence(timeout: 5)
        }
        if prompt.exists { throw Answer.failed("system_alert_stays") }
    }

    /// Lets XCTest's own handler meet two alerts while the runner taps something else, and tells which buttons it pressed.
    func autoPress() async throws -> Answer {
        try await ready("tap")
        guard result(of: .calendar) == "not_asked" else { throw Answer.refused("already_asked") }
        do {
            return try await meetAlerts()
        } catch {
            for alert in [signInAlert, prompt(for: .calendar)] where alert.exists { try? await decline(alert) }
            try? await start("tap")
            throw error
        }
    }

    private func meetAlerts() async throws -> Answer {
        let handler = probe("XCUIInterruptionMonitor", "defaultInterruptionHandler_iOS_watchOS", classMethod: true) { selector, method in
            NSClassFromString("XCUIInterruptionMonitor").flatMap { unsafeBitCast(method, to: ReadObject.self)($0, selector)?.takeUnretainedValue() }
        }
        let app = makeApp(fixtureID, answersAlerts: true)
        let signin = try await pressedOnSignIn { app.buttons["tapButton"].tap() }
        let calendar = try await pressedOnCalendar { app.buttons["tapButton"].tap() }
        var value: [String: Value] = [
            "signin_pressed": .text(signin),
            "alert_dismissed_unasked": .flag(signin != "none" || (calendar ?? "none") != "none"),
            "default_handler": .text(handler.word),
            "handler_switch": .text(turnHandlerOff(of: app).word),
        ]
        try await show("tap")
        value["closed"] = .flag(try await isClosed())
        guard let calendar else { return Answer(status: .error, value: value, detail: "no_calendar_prompt") }
        value["calendar_pressed"] = .text(calendar)
        return Answer(value: value)
    }

    /// Continue opens a page over the fixture, which has a Cancel button of its own. After Cancel the question is over.
    private func pressedOnSignIn(during call: () -> Void) async throws -> String {
        let ask = fixture.buttons["askSystemAlert"]
        ask.tap()
        guard signInAlert.waitForExistence(timeout: 10) else { throw Answer.failed("no_signin_alert") }
        call()
        if !signInAlert.waitForNonExistence(timeout: 2) {
            try await decline(signInAlert)
            return "none"
        }
        let closePage = fixture.buttons["Cancel"]
        var pressed: String?
        _ = await until(seconds: 20) {
            pressed = closePage.exists ? "continue" : ask.exists && ask.value as? String == "idle" ? "cancel" : nil
            return pressed != nil
        }
        guard let pressed else { throw Answer.failed("signin_not_told") }
        // The button lies at the top, where the banner of a message takes the press.
        for _ in 0..<4 where closePage.exists {
            closePage.tap()
            _ = closePage.waitForNonExistence(timeout: 5)
        }
        guard await until(seconds: 5, { fixture.buttons["tapButton"].isHittable }) else { throw Answer.failed("page_stays") }
        return pressed
    }

    /// Nil when the prompt never came.
    private func pressedOnCalendar(during call: () -> Void) async throws -> String? {
        fixture.buttons["askPermission-calendar"].tap()
        let prompt = prompt(for: .calendar)
        guard prompt.waitForExistence(timeout: 10) else { return nil }
        call()
        if !prompt.waitForNonExistence(timeout: 2) {
            try await decline(prompt)
            return "none"
        }
        guard await until(seconds: 5, { ["granted", "denied"].contains(result(of: .calendar)) }) else { throw Answer.failed("calendar_not_told") }
        return result(of: .calendar) == "granted" ? "allow" : "deny"
    }
}
