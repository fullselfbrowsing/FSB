import XCTest
import notify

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
            // A surface that lies over the fixture and is in no tree is an answer. One that went with its app is none.
            if tree == nil, fixture.state == .notRunning || isOtherAlertOpen { throw Answer.failed("interrupted") }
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
            // Something else took the press, or the surface went with its app. That is no surface which a touch does not change.
            let isLost = fixture.state == .notRunning || raised.owner == "fixture" && !isInFront(fixture, fixtureID)
            // Nor is one that somebody closed before the press, and whose control is gone with it.
            let isGone = touch == .absent && raised.owner == "springboard" && isFixtureFree
            if touch != .changed, isLost || isGone || isOtherAlertOpen { throw Answer.failed("interrupted") }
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
        if !raised.element.waitForExistence(timeout: 10), isFixtureFree { throw Answer.failed("not_raised") }
        return raised
    }

    /// Whether nothing lies over the screen `tap`.
    private var isFixtureFree: Bool { isInFront(fixture, fixtureID) && shareButton.isHittable }

    private func touch(_ raised: Raised, detail: inout String?) async throws -> Touch {
        switch raised.surface {
        case .permission_alert:
            // Each button is in the tree twice.
            let allow = raised.element.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Allow'")).firstMatch
            guard allow.exists else { return .absent }
            allow.tap()
            if await until(seconds: 5, { !raised.element.exists && result(of: .microphone) == "granted" }) { return .changed }
            // One that is gone without a yes was answered by somebody else, or went with the fixture.
            guard raised.element.exists else { throw Answer.failed("interrupted") }
            return .unchanged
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
            var hasChanged = false
            // Always a second time, so that the light is as it was. A tap can be lost, and then it takes a third.
            for tap in 1...3 where tap < 3 || look() != before {
                flashlight.tap()
                try await Task.sleep(for: .seconds(2))
                hasChanged = hasChanged || look() != before
            }
            if look() != before { detail = "light_not_as_it_was" }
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
            // An alert came over it meanwhile. It is not ours to answer, and Home could answer it too.
            guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
            let inList = raised.surface == .notification_center
            let note = inList ? notifications(raised.note ?? 0).firstMatch : raised.element
            if try areActionsOpen || (note.exists && holds(note, inList: inList) != nil) { _ = try tap(.decline) }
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
        let isFree = { [self] in !isAlertOpen && !areActionsOpen && isInFront(fixture, fixtureID) && fixture.buttons["tapButton"].isHittable }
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

// MARK: - S3

// The calls of the session, none of which Apple has published.
private typealias WatchEnd = @convention(c) (AnyObject, Selector, @escaping @Sendable @convention(block) () -> Void) -> Unmanaged<AnyObject>?
private typealias AskAssertion = @convention(c) (AnyObject, Selector, Int32, @escaping @Sendable @convention(block) (Bool) -> Void) -> Void
private typealias SwitchOn = @convention(c) (AnyObject, Selector, UnsafeMutablePointer<Unmanaged<NSError>?>?) -> Bool
private typealias OpenSession = @convention(c) (AnyObject, Selector, @escaping @Sendable @convention(block) (AnyObject?, NSError?) -> Void) -> Void

/// What a block of the system's said first, and when. XCUITest blocks the main actor while it works, so it is kept here.
actor Told {
    private(set) var first: (isYes: Bool, at: ContinuousClock.Instant)?

    func tell(_ isYes: Bool, at: ContinuousClock.Instant) {
        if first == nil { first = (isYes, at) }
    }

    /// For the block itself, which can run on any thread.
    nonisolated func hear(_ isYes: Bool = true) {
        let at = ContinuousClock.now
        Task.detached { await self.tell(isYes, at: at) }
    }
}

extension Commander {
    /// What became of five calls of the session. A call that came back and said no is `denied`.
    func sessionProbe() async throws -> Answer {
        let shared = sharedSession()
        guard case let .returned(session?) = shared else { return Answer(status: .no_call_found, value: ["shared_session": .text(shared.word)]) }
        let granted = Told()
        let assertion = probe(daemonSession, "requestBackgroundAssertionForPID:reply:") { selector, method in
            unsafeBitCast(method, to: AskAssertion.self)(session, selector, getpid()) { granted.hear($0) }
        }
        let reply = assertion.returned == nil ? nil : try await wait(for: granted, seconds: 10)
        return Answer(value: [
            "shared_session": .text(shared.word),
            "invalidation_handler": .text(watch(session) {}.word),
            "background_assertion": .text(assertion.returned == nil ? assertion.word : reply.map { $0.isYes ? "returned" : "denied" } ?? "no_reply"),
            "automation_mode": .text(switchOn(session, daemonSession, "enableAutomationModeWithError:")),
            "device_automation_mode": .text(switchOn(XCUIDevice.shared, "XCUIDevice", "enableAutomationMode:")),
        ])
    }

    /// Closes the session and opens it again, so many times, if there is a call for it. XCTest has one that opens the session of
    /// its own calls. It raises where there is one already, and it did so too after that one had been closed, which then stayed
    /// closed for good. So it is tried while the session is open, and nothing is closed when it cannot be opened again.
    func sessionCycle(times: Int, id: Int) async throws -> Answer {
        let opening = openSession(telling: Told())
        guard opening.returned != nil else { return Answer(status: .no_call_found, detail: opening.trouble) }
        let began = ContinuousClock.now
        var (survived, reads) = (0, 0)
        for cycle in 1...times {
            try await checkStop()
            await sendStep("cycle_\(cycle)", of: id)
            let time = UIApplication.shared.beginBackgroundTask(expirationHandler: nil)
            defer { UIApplication.shared.endBackgroundTask(time) }
            let opened = Told()
            guard closeSession(), openSession(telling: opened).returned != nil, try await wait(for: opened, seconds: 30)?.isYes == true else { continue }
            survived += 1
            let sofar: [String: Value] = ["survived": Value(survived), "reads_after": Value(reads)]
            if await canRead(orEndWith: { sofar }, to: .session_cycle, ["times": Value(times)], id: id, since: began) { reads += 1 }
        }
        return Answer(value: ["survived": Value(survived), "reads_after": Value(reads)])
    }

    /// Waits for the end of the session, which both volume buttons are said to bring about, and reads afterwards.
    func invalidationWatch(seconds: Int, id: Int) async throws -> Answer {
        guard let session = try sharedSession().get() else { throw Answer(status: .probe_missing, detail: "sharedSession") }
        let ended = Told()
        try watch(session) { ended.hear() }.get()
        let began = ContinuousClock.now
        await sendStep("armed", of: id)
        if try await wait(for: ended, seconds: seconds) != nil { await sendStep("fired", of: id) }
        await sendStep("read_after", of: id)
        // The session can end in the reading too, so this is asked last.
        let found = { @Sendable (canRead: Bool) async -> [String: Value] in
            let end = await ended.first
            return ["fired": .flag(end != nil), "seconds_to_fire": Value(end.map { milliseconds($0.at - began) / 1000 }), "can_read_after": .flag(canRead)]
        }
        let canRead = await canRead(orEndWith: { await found(false) }, to: .invalidation_watch, ["seconds": Value(seconds)], id: id, since: began)
        return Answer(value: await found(canRead))
    }

    /// Whether a tree can be read. Without a session a read can hang for good, and the main actor with it. Then the command is
    /// answered from another thread and the process ends, so that a tap on the icon starts a new runner.
    func canRead(
        orEndWith value: @escaping @Sendable () async -> [String: Value], to command: CommandName, _ args: [String: Value], id: Int, since began: ContinuousClock.Instant
    ) async -> Bool {
        let end = Task.detached { [wire] in
            try await Task.sleep(for: .seconds(15))
            let answer = Answer(value: await value(), detail: "read_hangs")
            let request = Request(id: id, cmd: command.rawValue, args: nil)
            await wire.finish(with: Line.answer(answer, to: request, args: args, durationMs: milliseconds(.now - began)))
            exit(0)
        }
        defer { end.cancel() }
        return (try? springboard.snapshot()) != nil
    }

    /// A line before each step that may end the runner. When no line of the command comes after it, the runner ended there.
    private func sendStep(_ step: String, of id: Int) async {
        let request = Request(id: id, cmd: CommandName.evidence.rawValue, args: nil)
        await wire.send(Line.answer(Answer(value: ["progress": .text(step)]), to: request, args: [:], durationMs: 0))
        await wire.handOver()
    }

    private func wait(for told: Told, seconds: Int) async throws -> (isYes: Bool, at: ContinuousClock.Instant)? {
        let end = ContinuousClock.now + .seconds(seconds)
        while await told.first == nil, ContinuousClock.now < end {
            try await checkStop()
            try await Task.sleep(for: .milliseconds(100))
        }
        return await told.first
    }

    /// The session is also what keeps the runner going behind another app. At its end iOS stops the process where it stands,
    /// before it can say so. So the handler asks for the half minute that iOS grants to every app. Nobody gives it back: a
    /// runner without its session is of no more use, and iOS ends it then.
    func watch(_ session: AnyObject, then tell: @escaping @Sendable () -> Void) -> Outcome<Void> {
        let app = UIApplication.shared
        return probe(daemonSession, "registerInvalidationHandler:") { selector, method in
            _ = unsafeBitCast(method, to: WatchEnd.self)(session, selector) {
                app.beginBackgroundTask(expirationHandler: nil)
                tell()
            }
        }
    }

    private func switchOn(_ owner: AnyObject, _ className: String, _ selectorName: String) -> String {
        let call = probe(className, selectorName) { selector, method in unsafeBitCast(method, to: SwitchOn.self)(owner, selector, nil) }
        return call.returned == false ? "denied" : call.word
    }

    private func openSession(telling opened: Told) -> Outcome<Void> {
        probe(daemonSession, "initiateSharedSessionWithCompletion:", classMethod: true) { selector, method in
            guard let owner = NSClassFromString(daemonSession) else { return }
            unsafeBitCast(method, to: OpenSession.self)(owner, selector) { session, _ in opened.hear(session != nil) }
        }
    }

    /// The session has no call of its own to close it. Its connection to the test daemon has.
    private func closeSession() -> Bool {
        let connection = sharedSession().returned.flatMap(\.self).flatMap { session in
            probe(daemonSession, "connection") { selector, method in
                unsafeBitCast(method, to: ReadObject.self)(session, selector)?.takeUnretainedValue()
            }.returned.flatMap(\.self)
        }
        guard let connection else { return false }
        return probe(NSStringFromClass(type(of: connection)), "invalidate") { selector, method in
            unsafeBitCast(method, to: PlainCall.self)(connection, selector)
        }.returned != nil
    }
}

// MARK: - S10

/// What tells the runner that the phone is locked, in the order in which it looks. The first two are states that SpringBoard
/// gives to everybody, and the last is the window over which the lock screen lies. Only the third is published, and it is
/// said to follow about ten seconds after the lock. An open Notification Center reads as locked by the first and the last, so
/// these two are no proof of a lock.
enum LockSignal: String, CaseIterable, Sendable {
    case lock_state, blanked_screen, protected_data, cover_sheet
}

/// What the runner has learned of the signals, which can be there and say nothing.
struct LockHistory {
    /// The signals that have said so since the phone was locked for sure. None when it is not, or is open again.
    var standing: Set<LockSignal> = []
    /// Those that have said once that the phone was locked.
    var proven: Set<LockSignal> = []
    /// The owner was asked to lock the phone, and nothing proved that he had. From then on "unlocked" is not believed.
    var isSilent = false
}

/// What all signals say at one time.
private struct LockReading {
    let signals: [LockSignal: LockState]
    let state: LockState

    /// What stands beside every reading that is taken on a locked phone.
    var value: [String: Value] {
        let words = signals.map { ($0.key.rawValue, Value.text($0.value.rawValue)) }
        return ["lock_signal": .text(state.rawValue), "signals": .object(Dictionary(uniqueKeysWithValues: words))]
    }
}

/// Runs what only a phone can answer. The simulator compiles it all the same.
@MainActor
func onPhone(_ body: () async throws -> Answer) async rethrows -> Answer {
    #if targetEnvironment(simulator)
    Answer(status: .not_possible_on_simulator)
    #else
    try await body()
    #endif
}

extension Commander {
    /// What the signals say, or with `wanted` how long it takes until they say that.
    func lockProbe(until wanted: LockState?, seconds: Int) async throws -> Answer {
        if let wanted { return Answer(value: try await waitForLock(wanted, seconds: seconds)) }
        var presence = "nothing"
        if case let .returned(session?) = sharedSession() {
            let supports = probe(daemonSession, "supportsUserPresence") { selector, method in unsafeBitCast(method, to: ReadFlag.self)(session, selector) }
            presence = supports.returned.map { $0 ? "supported" : "not_supported" } ?? supports.word
        }
        return Answer(value: readLock().value.merging(["user_presence": .text(presence)]) { _, new in new })
    }

    /// Locks the phone with the fixture in front, which is then the last app. Only the owner's passcode opens it again.
    func lockNow() async throws -> Answer {
        guard readLock().state != .locked else { throw Answer.failed("already_locked") }
        try await ready("tap")
        return Answer(value: try await waitForLock(.locked, seconds: 20, pressing: true))
    }

    func readWhileLocked() async throws -> Answer {
        let lock = try lockedOrUnknown()
        let (system, app) = (size(of: springboard), size(of: fixture))
        // Somebody who opens the phone meanwhile makes this a reading of an open phone.
        if lock.state == .locked, readLock().state != .locked { throw Answer.failed("interrupted") }
        return Answer(value: lock.value.merging(["springboard_nodes": Value(system.nodes), "app_nodes": Value(app.nodes)]) { _, new in new }, detail: system.trouble ?? app.trouble)
    }

    /// Wakes the display, by the call that says somebody is there, and by a Home press when that did nothing.
    func wake() async throws -> Answer {
        let lock = try lockedOrUnknown()
        let canTell = self.lock.proven.contains(.blanked_screen)
        let isOn = { [self] in readLock().signals[.blanked_screen] == .unlocked }
        // A display that is still on cannot be woken.
        if canTell, !(await until(seconds: 60) { !isOn() }) { throw Answer.failed("display_on") }
        let before = size(of: springboard)
        var wokeBy = canTell ? "none" : "unknown"
        let present = probe("XCUIDevice", "simulateUserPresent") { selector, method in unsafeBitCast(method, to: PlainCall.self)(XCUIDevice.shared, selector) }
        if await until(seconds: 5, { canTell && isOn() }) {
            wokeBy = "user_present"
        } else {
            XCUIDevice.shared.press(.home)
            if await until(seconds: 5, { canTell && isOn() }) { wokeBy = "home" }
        }
        let after = size(of: springboard)
        return Answer(value: lock.value.merging([
            "nodes_before": Value(before.nodes), "nodes_after": Value(after.nodes), "user_present": .text(present.word), "woke_by": .text(wokeBy),
        ]) { _, new in new }, detail: before.trouble ?? after.trouble)
    }

    // MARK: The signals

    /// What the phone says of its lock now, in one word. For the lines of S11.
    var lockState: LockState { readLock().state }

    /// Whether a signal says that the phone is locked, be it proven or not.
    var isSaidLocked: Bool { readLock().signals.values.contains(.locked) }

    /// One signal is enough, because each of them comes late or stays silent somewhere. But the first to say so has to be one
    /// that an open Notification Center does not set, or one that `before`, which was read before the runner pressed the side
    /// button with the fixture in front, did not have.
    private func readLock(before: [LockSignal: LockState]? = nil) -> LockReading {
        let signals = Dictionary(uniqueKeysWithValues: LockSignal.allCases.map { ($0, state(by: $0)) })
        let locked = signals.filter { $0.value == .locked }.map(\.key)
        let isSure = locked.contains { signal in
            signal == .blanked_screen || signal == .protected_data || before.map { $0[signal] != .locked } ?? false
        }
        // These two take it back only when the phone is opened. A display goes on under a lock too, and the cover sheet that is
        // left can be Notification Center.
        if [.lock_state, .protected_data].contains(where: { lock.standing.contains($0) && signals[$0] == .unlocked }) { lock.standing = [] }
        lock.standing = isSure || !lock.standing.isEmpty && !locked.isEmpty ? lock.standing.union(locked) : []
        if !lock.standing.isEmpty {
            lock.proven.formUnion(locked)
            lock.isSilent = false
            return LockReading(signals: signals, state: .locked)
        }
        guard locked.isEmpty else { return LockReading(signals: signals, state: .unknown) }
        // An app in front is proof of an open phone without any signal.
        let isOpen = lock.isSilent ? !["springboard", "none"].contains(frontKey) : signals.values.contains(.unlocked)
        return LockReading(signals: signals, state: isOpen ? .unlocked : .unknown)
    }

    private func state(by signal: LockSignal) -> LockState {
        switch signal {
        case .lock_state: systemState("com.apple.springboard.lockstate")
        case .blanked_screen: systemState("com.apple.springboard.hasBlankedScreen")
        case .protected_data: UIApplication.shared.isProtectedDataAvailable ? .unlocked : .locked
        case .cover_sheet: !springboard.exists ? .unknown : springboard.windows["SBCoverSheetWindow"].exists ? .locked : .unlocked
        }
    }

    private func systemState(_ name: String) -> LockState {
        var (token, state) = (Int32(0), UInt64(0))
        guard notify_register_check(name, &token) == NOTIFY_STATUS_OK else { return .unknown }
        defer { notify_cancel(token) }
        guard notify_get_state(token, &state) == NOTIFY_STATUS_OK else { return .unknown }
        return state == 0 ? .unlocked : .locked
    }

    private func lockedOrUnknown() throws -> LockReading {
        let lock = readLock()
        guard lock.state != .unlocked else { throw Answer(status: .error, value: lock.value, detail: "not_locked") }
        return lock
    }

    /// Polls the signals until they say what is wanted, and then up to twenty seconds more for those that come late.
    /// A phone that leaves that state again in those seconds was not in it to stay, so the wait goes on. With `pressing` the
    /// runner locks it itself, and then the wait ends there. What is reported is the reading in which most signals said it.
    private func waitForLock(_ wanted: LockState, seconds: Int, pressing: Bool = false) async throws -> [String: Value] {
        let notified = Told()
        let name = wanted == .locked ? UIApplication.protectedDataWillBecomeUnavailableNotification : UIApplication.protectedDataDidBecomeAvailableNotification
        let observer = NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { _ in notified.hear() }
        defer { NotificationCenter.default.removeObserver(observer) }
        var lock = readLock()
        let before = lock.signals
        let began = ContinuousClock.now
        if pressing { try pressLock() }
        // The first signal to say what is wanted is one that did not say it at the start, or took it back since.
        var first: LockSignal?
        var said = Set(before.filter { $0.value == wanted }.keys)
        var reachedAt = lock.state == wanted ? began : nil
        var isSilent = reachedAt == nil
        while lock.signals.values.contains(where: { $0 != wanted && $0 != .unknown }) || reachedAt == nil,
              ContinuousClock.now < reachedAt.map({ $0 + .seconds(20) }) ?? began + .seconds(seconds) {
            try await checkStop()
            try await Task.sleep(for: .milliseconds(200))
            let next = readLock(before: pressing ? before : nil)
            if reachedAt != nil, next.state != wanted {
                if pressing { break }
                reachedAt = nil
            }
            let saying = Set(next.signals.filter { $0.value == wanted }.keys)
            // While a phone is opened again its signals take the lock back one by one.
            if reachedAt == nil || saying.count >= lock.signals.values.count(where: { $0 == wanted }) { lock = next }
            first = saying.isEmpty ? nil : first ?? LockSignal.allCases.first { saying.contains($0) && !said.contains($0) }
            said.formIntersection(saying)
            if reachedAt == nil, next.state == wanted { (reachedAt, isSilent) = (.now, false) }
        }
        if wanted == .locked, isSilent { self.lock.isSilent = true }
        return lock.value.merging([
            "reached": .flag(reachedAt != nil),
            "seconds": Value(reachedAt.map { milliseconds($0 - began) / 1000 }),
            "first_signal": Value(first?.rawValue),
            "protected_data_notified": .flag(await notified.first != nil),
        ]) { _, new in new }
    }

    /// How many nodes a tree has, or why it cannot be read.
    private func size(of app: XCUIApplication) -> (nodes: Int?, trouble: String?) {
        do {
            return (TreeSize(try app.snapshot()).nodes, nil)
        } catch {
            return (nil, Line.detail(of: error))
        }
    }
}
