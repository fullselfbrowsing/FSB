import UserNotifications
import XCTest

/// What became of a notification (S11). The first two are its actions, by the ids that iOS hands back.
enum NoteAction: String, Sendable {
    case allow = "ALLOW", decline = "DECLINE"
    /// The notification itself was tapped, which opens the runner.
    case opened
    /// It was cleared.
    case dismissed

    init?(identifier: String) {
        switch identifier {
        case UNNotificationDefaultActionIdentifier: self = .opened
        case UNNotificationDismissActionIdentifier: self = .dismissed
        default: self.init(rawValue: identifier)
        }
    }

    /// The button of iOS that stands for it.
    var label: String { self == .allow ? "Allow" : "Decline" }
}

/// An answer, and when and where the runner heard of it.
struct Reply: Sendable {
    let action: NoteAction
    let at: ContinuousClock.Instant
    let isOnMainThread: Bool
}

/// The answers, by the id of their notification. XCUITest blocks the main actor while it works, so they are kept here.
actor Replies {
    private var known: [String: Reply] = [:]

    func add(_ reply: Reply, to note: String) {
        known[note] = known[note] ?? reply
    }

    func reply(to note: String) -> Reply? { known[note] }
}

nonisolated final class NoteDelegate: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    private let replies: Replies

    init(_ replies: Replies) {
        self.replies = replies
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let at = ContinuousClock.now
        let isOnMainThread = Thread.isMainThread
        let note = response.notification.request.identifier
        if let action = NoteAction(identifier: response.actionIdentifier) {
            Task.detached { [replies] in await replies.add(Reply(action: action, at: at, isOnMainThread: isOnMainThread), to: note) }
        }
        completionHandler()
    }
}

/// The detail of an answer for which a hold in Notification Center was not enough.
let viewButton = "by_view_button"

/// The notifications of this process. Their text is fixed, because anybody can read it on a locked phone.
@MainActor
final class Notes {
    private static let category = "APPROVE"

    private let replies = Replies()
    private lazy var delegate = NoteDelegate(replies)
    /// The latest notification of each number: its id for iOS, and when it was due. A number comes again when a step is
    /// repeated, and the answer to the earlier one is none to the later. So each has an id of its own.
    private var posted: [Int: (name: String, due: ContinuousClock.Instant)] = [:]
    private var count = 0
    /// The numbers from 101 on are for those that a command posts for itself.
    private var lastOwn = 100

    private var center: UNUserNotificationCenter { .current() }

    /// When a notification of this process was due, or nil when it posted none of this number.
    func dueTime(of id: Int) -> ContinuousClock.Instant? { posted[id]?.due }

    /// Posts a notification with the two actions. Every earlier one goes first, so that none is answered in its place.
    @discardableResult
    func post(_ id: Int, after delay: Int = 0) async throws -> ContinuousClock.Instant {
        let settings = await center.notificationSettings()
        guard [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus), settings.alertSetting == .enabled else {
            throw Answer.failed("not_authorized")
        }
        listen()
        removeAll()
        let content = UNMutableNotificationContent()
        content.title = "Approve step"
        content.body = "Spike approval \(id)"
        content.sound = .default
        content.categoryIdentifier = Self.category
        let trigger = delay > 0 ? UNTimeIntervalNotificationTrigger(timeInterval: TimeInterval(delay), repeats: false) : nil
        let time = ContinuousClock.now + .seconds(delay)
        count += 1
        // With the run, because a notification of an earlier process can still be on the phone.
        let name = "\(Run.this.id)-\(id)-\(count)"
        try await center.add(UNNotificationRequest(identifier: name, content: content, trigger: trigger))
        posted[id] = (name, time)
        return time
    }

    /// Forgets the notification of a number that is to be posted again. Gives whether there was one.
    func forget(_ id: Int) -> Bool { posted.removeValue(forKey: id) != nil }

    /// Posts one for a command that has no number for it.
    func postOwn() async throws -> (id: Int, due: ContinuousClock.Instant) {
        lastOwn += 1
        return (lastOwn, try await post(lastOwn))
    }

    func reply(to id: Int) async -> Reply? {
        guard let name = posted[id]?.name else { return nil }
        return await replies.reply(to: name)
    }

    /// Takes the runner's own notifications away, also those of an earlier process.
    func removeAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    /// Takes the answers from now on. Clearing the delegate first is what a runner does that has just come back.
    func listen(anew: Bool = false) {
        let actions = [
            UNNotificationAction(identifier: NoteAction.allow.rawValue, title: NoteAction.allow.label),
            UNNotificationAction(identifier: NoteAction.decline.rawValue, title: NoteAction.decline.label, options: .destructive),
        ]
        center.setNotificationCategories([
            UNNotificationCategory(identifier: Self.category, actions: actions, intentIdentifiers: [], options: .customDismissAction),
        ])
        if anew { center.delegate = nil }
        center.delegate = delegate
    }
}

// MARK: S11

extension Commander {
    /// Asks iOS for the permission and waits for the owner. What counts is the setting afterwards: the answer to the request
    /// can be "no" although the owner said yes.
    func notifyAuthorize(press: Bool) async throws -> Answer {
        let center = UNUserNotificationCenter.current()
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
            // A plain task would wait for the main actor, which the press below blocks.
            Task.detached { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }
            if press { try pressAllow() }
            let end = ContinuousClock.now + .seconds(120)
            while await center.notificationSettings().authorizationStatus == .notDetermined {
                try await checkStop()
                guard ContinuousClock.now < end else { throw Answer.failed("not_answered") }
                try await Task.sleep(for: .milliseconds(250))
            }
        }
        let settings = await center.notificationSettings()
        let authorization = switch settings.authorizationStatus {
        case .notDetermined: "not_determined"
        case .denied: "denied"
        case .authorized: "authorized"
        case .provisional: "provisional"
        case .ephemeral: "ephemeral"
        @unknown default: "unknown"
        }
        return Answer(value: [
            "authorization": .text(authorization),
            "alerts": .flag(settings.alertSetting == .enabled),
            "banners": .flag(settings.alertStyle != .none),
            "lock_screen": .flag(settings.lockScreenSetting == .enabled),
            "in_list": .flag(settings.notificationCenterSetting == .enabled),
        ])
    }

    /// Presses Allow on the prompt for the runner's own notifications, and on no other.
    private func pressAllow() throws {
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? ""
        let prompt = springboard.alerts.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS 'Notifications'", name)).firstMatch
        guard prompt.waitForExistence(timeout: 30) else { throw Answer.failed("no_prompt") }
        prompt.buttons[NoteAction.allow.label].firstMatch.tap()
    }

    /// Posts a notification while the fixture is in front.
    func notifyPost(_ id: Int, after delay: Int) async throws -> Answer {
        // First of all, so that nobody waits for the answer to the earlier one when this one cannot be posted.
        let isAgain = notes.forget(id)
        guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
        if isAgain {
            // The banner of the earlier one with this number says the same, and would be held in place of the new one.
            notes.removeAll()
            _ = notifications(id).firstMatch.waitForNonExistence(timeout: 10)
        }
        try await notes.post(id, after: delay)
        return Answer()
    }

    func notifyWait(for id: Int, press: NotePress, seconds: Int) async throws -> Answer {
        guard let due = notes.dueTime(of: id) else { throw Answer.failed("not_posted") }
        let front = frontKey
        var tap: ClosedRange<ContinuousClock.Instant>?
        if let action = press.action {
            try await Task.sleep(until: due)
            _ = try openActions(of: try shownBanner(id))
            tap = try self.tap(action)
        }
        return try await outcome(of: id, since: due, tap: tap, pressed: press.action, seconds: seconds, more: ["reported_key": .text(front)])
    }

    /// Posts after a delay that nobody can foresee, and waits up to five minutes. A command on the screen or a call of XCUITest
    /// while the notification is open would count as the owner's time, so there is none.
    func notifyTimed(_ condition: Condition, press: NotePress) async throws -> Answer {
        if Evidence.isSimulator, condition == .locked || condition == .face_down { return Answer(status: .not_possible_on_simulator) }
        if press != .none { try await takeUp(condition) }
        let delay = Int.random(in: 20...60)
        guard await rest(seconds: delay) else { throw Answer.failed("stopped") }
        guard await until(seconds: 20, { isMet(condition) }) else { throw Answer.failed("condition_not_met") }
        let (front, lock) = (frontKey, lockState)
        let (id, due) = try await notes.postOwn()
        var tap: ClosedRange<ContinuousClock.Instant>?
        if let action = press.action {
            _ = try openActions(of: try shownBanner(id))
            tap = try self.tap(action)
        }
        let more: [String: Value] = ["reported_key": .text(front), "delay_s": Value(delay), "lock_signal": .text(lock.rawValue)]
        return try await outcome(of: id, since: due, tap: tap, pressed: press.action, seconds: 300, more: more)
    }

    /// Where the runner is its own owner, it also brings the other app forward.
    private func takeUp(_ condition: Condition) async throws {
        guard condition == .other_app else {
            guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
            return
        }
        let other = try named("settings")
        try await requireInstalled(other)
        other.app.activate()
    }

    /// Whether the phone is as the script asked for. An answer from another place than it says would be a wrong time. So a
    /// phone counts as locked until it is open for sure, and as open only while no signal says locked.
    private func isMet(_ condition: Condition) -> Bool {
        switch condition {
        case .other_app: !["fixture", "springboard", "none"].contains(frontKey) && !isSaidLocked
        case .in_hand: !isSaidLocked
        case .locked: lockState != .unlocked
        case .face_down: true
        }
    }

    /// The runner's own notification as the tree of SpringBoard has it, with its banner on the screen.
    func notifyOwnTree() async throws -> Answer {
        guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
        let tree = try shownBanner(try await notes.postOwn().id).snapshot()
        notes.removeAll()
        let isOfApple = tree.identifier.wholeMatch(of: /Notification[A-Za-z]{1,40}/) != nil
        return Answer(value: [
            "element_type": Value(Int(tree.elementType.rawValue)),
            "identifier": .text(tree.identifier.isEmpty ? "none" : isOfApple ? tree.identifier : "other"),
            "child_count": Value(tree.children.count),
            "node_count": Value(TreeSize(tree).nodes),
            "button_count": Value(buttons(in: tree)),
        ])
    }

    /// Answers a notification from Notification Center whose banner is long gone, with a delegate that was set again meanwhile.
    func notifyStale() async throws -> Answer {
        guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
        do {
            let answer = try await answerStale()
            try await leaveNotificationCenter()
            return answer
        } catch {
            try? await leaveNotificationCenter()
            throw error
        }
    }

    private func answerStale() async throws -> Answer {
        let (id, due) = try await openNotificationCenterWithNote()
        notes.listen(anew: true)
        let note = notifications(id).firstMatch
        guard note.waitForExistence(timeout: 5) else { throw Answer.failed("not_in_list") }
        let isHeld = try openActions(of: note, inList: true)
        let tap = try tap(.allow)
        var answer = try await outcome(of: id, since: due, tap: tap, pressed: .allow, seconds: 10)
        if !isHeld { answer.detail = viewButton }
        return answer
    }

    /// Left open it would lie over what the next command presses, and read as a locked phone.
    private func leaveNotificationCenter() async throws {
        notes.removeAll()
        guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
        XCUIDevice.shared.press(.home)
        guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
    }

    // MARK: One notification

    /// The elements of a notification. In Notification Center its row comes first and says the same as what it holds.
    func notifications(_ id: Int) -> XCUIElementQuery {
        springboard.descendants(matching: .any).matching(NSPredicate(format: "label MATCHES %@", "(?s).*Spike approval \(id)(?![0-9]).*"))
    }

    /// The banner of a notification that was due. One that iOS does not show is no answer that failed to come.
    func shownBanner(_ id: Int) throws -> XCUIElement {
        // The banner of an earlier notification keeps its place for some seconds.
        guard notifications(id).firstMatch.waitForExistence(timeout: 20) else { throw Answer.failed("no_banner") }
        let look = notifications(id).matching(identifier: "NotificationShortLookView").firstMatch
        return look.exists ? look : notifications(id).firstMatch
    }

    /// Holds a notification for a second until its two actions are there. Gives whether the hold was enough: on the simulator
    /// one in Notification Center brings up nothing, and there the way is the View button beside the row.
    func openActions(of note: XCUIElement, inList: Bool = false) throws -> Bool {
        guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
        let (allow, decline) = (button(for: .allow), button(for: .decline))
        note.press(forDuration: 1)
        if decline.waitForExistence(timeout: 5), allow.exists { return true }
        let view = springboard.buttons["View"].firstMatch
        for _ in 0..<3 where inList && !decline.exists {
            note.swipeLeft(velocity: .slow)
            guard view.waitForExistence(timeout: 2) else { continue }
            view.tap()
            _ = decline.waitForExistence(timeout: 5)
        }
        guard decline.exists, allow.exists else {
            guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
            // What opened instead can be the notification of another app that came over this one. Home closes it.
            XCUIDevice.shared.press(.home)
            throw Answer.failed("no_actions")
        }
        return false
    }

    /// Whether our two actions are open. Another alert, or the banner of a call, can have a button of the same name as one of
    /// them, but not both.
    var areActionsOpen: Bool { button(for: .allow).exists && button(for: .decline).exists }

    /// Taps one of the two actions that are open. Gives the time of that tap. An alert that came since takes it, and can have a
    /// button of the same name, so under one nothing is pressed.
    func tap(_ action: NoteAction) throws -> ClosedRange<ContinuousClock.Instant> {
        guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
        let button = button(for: action)
        let began = ContinuousClock.now
        button.tap()
        let ended = ContinuousClock.now
        guard button.waitForNonExistence(timeout: 5) else { throw Answer.failed("interrupted") }
        return began...ended
    }

    private func button(for action: NoteAction) -> XCUIElement { springboard.buttons[action.label].firstMatch }

    /// Posts a notification of a command's own, and opens Notification Center when its banner has gone.
    func openNotificationCenterWithNote() async throws -> (id: Int, due: ContinuousClock.Instant) {
        let posted = try await notes.postOwn()
        let banner = try shownBanner(posted.id)
        // A banner that stays until somebody takes it away is a setting of iOS.
        if !banner.waitForNonExistence(timeout: 15) { banner.swipeUp() }
        try await pullDown(at: 0.1)
        return posted
    }

    /// Drags down from the top edge until what comes from there lies over the fixture: Notification Center on the left, Control
    /// Center on the right. A banner that is just leaving takes the first drag.
    func pullDown(at x: CGFloat) async throws {
        guard !isAlertOpen else { throw Answer.failed("other_alert_open") }
        let top = fixture.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.005))
        let below = fixture.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.7))
        for _ in 0..<3 {
            top.press(forDuration: 0.05, thenDragTo: below)
            if await until(seconds: 3, { !isInFront(fixture, fixtureID) }) { return }
        }
        throw Answer.failed("not_opened")
    }

    /// Waits for what came back on a notification and says it in the words of S11. When the runner pressed one action and
    /// another came back, somebody else was at the phone.
    private func outcome(
        of id: Int, since due: ContinuousClock.Instant, tap: ClosedRange<ContinuousClock.Instant>?, pressed: NoteAction?, seconds: Int, more: [String: Value] = [:]
    ) async throws -> Answer {
        let end = max(due, .now) + .seconds(seconds)
        var reply = await notes.reply(to: id)
        while reply == nil, ContinuousClock.now < end {
            try await checkStop()
            try await Task.sleep(for: .milliseconds(200))
            reply = await notes.reply(to: id)
        }
        notes.removeAll()
        if let pressed, let reply, reply.action != pressed { throw Answer.failed("interrupted") }
        if reply?.action == .opened { _ = await bringFixtureForward() }
        let value: [String: Value] = [
            "action": .text(reply?.action.rawValue ?? "none"),
            "on_main_thread": Value(reply?.isOnMainThread),
            "arrived_during_xcuitest_call": Value(reply.map { tap?.contains($0.at) ?? false }),
            "seconds_post_to_answer": Value(reply.map { milliseconds($0.at - due) / 1000 }),
        ]
        return Answer(value: value.merging(more) { _, new in new })
    }

    func buttons(in tree: any XCUIElementSnapshot) -> Int {
        tree.children.reduce(tree.elementType == .button ? 1 : 0) { $0 + buttons(in: $1) }
    }
}
