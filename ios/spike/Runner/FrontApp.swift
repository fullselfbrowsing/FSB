import XCTest

/// An app that `set_apps` named. Its id stays in the runner: every line has the key for it.
struct NamedApp {
    let id: String
    let app: XCUIApplication
}

/// How the runner finds out which app is in front.
enum FrontRoute: String {
    case `private`, public_scan
}

/// What the runner heard when it asked for the front app.
private struct Asked {
    var isRight = false
    /// How long it took until the answer was right for the first time.
    var afterMs: Double?
    var polls = 0
    var last: [String] = []
}

/// The eight ways in which another app, or another part of the system, comes to the front.
private enum Place: String, CaseIterable {
    case fixture, safari, settings, home, app_switcher, system_alert, share_sheet, unknown_app
}

/// A switch that was made: the app that must be in front now, and since when it may be asked for.
private struct Switch {
    let front: String
    let since: ContinuousClock.Instant
}

let springboardID = "com.apple.springboard"
let safariID = "com.apple.mobilesafari"
/// An app that is in no list of the runner. Files shows no prompt at its first start.
private let unknownID = "com.apple.DocumentsApp"
/// What `daemonLaunch` gives when the daemon never says how the launch ended.
private let noCompletion = "no_completion"

private typealias LaunchApp = @convention(c) (
    AnyObject, Selector, NSString?, NSString, NSArray, NSDictionary, @escaping @Sendable @convention(block) (Bool, NSError?) -> Void
) -> Void

// MARK: S16

extension Commander {
    func setApps(_ ids: [String: Value]) -> Answer {
        apps = ids.compactMapValues { id in
            if case let .text(id) = id { NamedApp(id: id, app: makeApp(id)) } else { nil }
        }
        return Answer(value: ["count": Value(apps.count)])
    }

    func frontApp(expect key: String, route: FrontRoute) async throws -> Answer {
        let expected = switch key {
        case "fixture": fixtureID
        case "springboard": springboardID
        default: try named(key).id
        }
        let asked = try await ask(for: expected, by: route, since: .now)
        return Answer(value: [
            "matches": .flag(asked.isRight),
            "ms_to_first_correct": Value(asked.afterMs),
            "polls": Value(asked.polls),
            "reported_key": .text(self.key(of: asked.last)),
        ])
    }

    /// Goes round the eight places and asks each time which app is in front: by the private call, and by the public scan
    /// at a switch where the private one failed.
    func switchSeries(times: Int) async throws -> Answer {
        for app in [try named("safari"), try named("settings"), NamedApp(id: unknownID, app: makeApp(unknownID))] { try await requireInstalled(app) }
        try await show("tap")
        var trouble: String?
        var scanned = 0
        var counts: [Place: (right: Int, times: Int)] = [:]
        var slowest: Double?
        for turn in 0..<times {
            try await checkStop()
            let place = Place.allCases[turn % Place.allCases.count]
            let made = try await go(to: place)
            var asked: Asked
            do {
                asked = try await ask(for: made.front, by: .private, since: made.since)
            } catch let fault as Answer {
                (trouble, scanned) = (fault.detail, scanned + 1)
                asked = try await ask(for: made.front, by: .public_scan, since: made.since)
            }
            try leave(place)
            let earlier = counts[place, default: (0, 0)]
            counts[place] = (earlier.right + (asked.isRight ? 1 : 0), earlier.times + 1)
            if let afterMs = asked.afterMs { slowest = max(slowest ?? 0, afterMs) }
        }
        fixture.activate()
        // The app before it can still lie over the button for a moment.
        let isClean = await until(seconds: 5) { fixture.state == .runningForeground && !isAlertOpen && shareButton.isHittable }
        return Answer(
            value: [
                "right": Value(counts.values.reduce(0) { $0 + $1.right }),
                "route": .text((scanned < times ? FrontRoute.private : .public_scan).rawValue),
                "by_public_scan": Value(scanned),
                "cases": .object(Dictionary(uniqueKeysWithValues: counts.map { place, count in
                    (place.rawValue, .object(["right": Value(count.right), "times": Value(count.times)]))
                })),
                "max_ms": Value(slowest),
                "left_clean": .flag(isClean),
            ],
            detail: trouble
        )
    }

    /// `activate()` waits more than five minutes for an app that is not installed, and nobody can stop it. The private
    /// launch says so within seconds. Without that call the app is taken to be there.
    func requireInstalled(_ named: NamedApp) async throws {
        guard named.app.state == .notRunning, let trouble = try? await daemonLaunch(named.id), trouble != noCompletion else { return }
        throw Answer.failed(trouble)
    }

    /// Opens an app from the fixture by its bundle id, by `activate()` or by the call of XCTest's own launcher. The app has
    /// opened when the private call names it as the one in front, because its state can still be that of an earlier time.
    func launchApp(_ key: String, isPrivate: Bool) async throws -> Answer {
        let named = try named(key)
        guard await bringFixtureForward() else { throw Answer.failed("not_in_front") }
        // While the private call still names another app, its next answer proves nothing about this launch.
        if let asked = try? await ask(for: fixtureID, by: .private, since: .now), !asked.isRight { throw Answer.failed("not_in_front") }
        let earlier = named.app.state
        let began = ContinuousClock.now
        var trouble: String?
        if isPrivate { trouble = try await daemonLaunch(named.id) } else { named.app.activate() }
        // It may not be on this phone, and then a launch that failed says nothing about the call.
        if let trouble, trouble != noCompletion, earlier == .notRunning { throw Answer.failed(trouble) }
        var openMs: Double?
        do {
            openMs = try await ask(for: named.id, by: .private, since: began, seconds: 5).afterMs
        } catch {
            // Only the state is left, and one that said "in front" before the launch already proves nothing.
            guard earlier != .runningForeground else { throw Answer.failed("front_app_not_known") }
            if await until(seconds: 5, { named.app.state == .runningForeground }) { openMs = milliseconds(ContinuousClock.now - began) }
        }
        return Answer(value: ["opened": .flag(openMs != nil), "open_ms": Value(openMs)], detail: trouble)
    }

    /// XCTest has no call that lists the apps. The one of Launch Services may be there. Only two counts leave the runner.
    func appList() -> Answer {
        let workspace = probe("LSApplicationWorkspace", "defaultWorkspace", classMethod: true) { selector, method in
            NSClassFromString("LSApplicationWorkspace").flatMap { unsafeBitCast(method, to: ReadObject.self)($0, selector)?.takeUnretainedValue() }
        }
        let listed = workspace.returned.flatMap(\.self).map { read("allInstalledApplications", of: $0) }
        guard let list = listed?.returned as? [AnyObject], !list.isEmpty else {
            return Answer(status: .no_call_found, detail: "see_devicectl_device_info_apps")
        }
        let ids = Set(list.compactMap { read("bundleIdentifier", of: $0).returned as? String })
        return Answer(value: ["listed": Value(list.count), "known_listed": Value(apps.values.count { ids.contains($0.id) })])
    }

    /// What one public scan over so many ids costs. The known ones are filled up with made-up ones, which are new at each
    /// call: an id that XCTest has met costs a tenth.
    func probeCost(ids count: Int) -> Answer {
        let known = [fixtureID, springboardID] + apps.values.map(\.id)
        let madeBefore = appsMade
        let madeUp = (0..<count).map { "com.example.fsbspike.none\(madeBefore + $0)" }
        let began = ContinuousClock.now
        let list = (known + madeUp).prefix(count).map { makeApp($0) }
        let made = ContinuousClock.now
        _ = list.filter { $0.state == .runningForeground }
        let scanned = ContinuousClock.now
        return Answer(value: [
            "make_ms": .number(milliseconds(made - began)),
            "scan_ms": .number(milliseconds(scanned - made)),
            "made_before": Value(madeBefore),
        ])
    }

    // MARK: The share sheet

    var shareButton: XCUIElement { fixture.buttons["shareButton"] }
    var shareSheet: XCUIElement { fixture.otherElements["ActivityListView"] }

    /// The sheet has no button to close it. It is dragged from its middle to the bottom of the screen.
    func closeShareSheet() throws {
        let middle = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let bottom = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98))
        for _ in 0..<3 {
            middle.press(forDuration: 0.05, thenDragTo: bottom)
            if shareSheet.waitForNonExistence(timeout: 5), shareButton.isHittable { return }
        }
        throw Answer.failed("share_sheet_stays")
    }

    // MARK: SpringBoard

    /// Whether the Home Screen is in front. The state of an app can stay at "in the foreground" after a launch by the private
    /// call.
    var isHomeShown: Bool { springboard.otherElements["Home screen icons"].exists || appsInFront.isEmpty }

    /// Whether the app switcher is open. SpringBoard keeps its view and a card for the app in front at all times, so the view
    /// alone says nothing. The cards are smaller than the screen only while the switcher shows them.
    var isAppSwitcherShown: Bool {
        guard let switcher = try? springboard.otherElements["AppSwitcherContentView"].snapshot() else { return false }
        return switcher.children.contains { $0.identifier.hasPrefix("card:") && $0.frame.width < switcher.frame.width * 0.9 }
    }

    /// Drags from the bottom edge to the middle of the screen, and holds.
    func openAppSwitcher() {
        let bottom = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999))
        let middle = fixture.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        bottom.press(forDuration: 0.05, thenDragTo: middle, withVelocity: .default, thenHoldForDuration: 1)
    }

    // MARK: Asking

    /// Whether one app and no other is in front now, by the private call, or by the state where that call fails.
    func isInFront(_ app: XCUIApplication, _ id: String) -> Bool {
        (try? frontApps(by: .private)).map { $0 == [id] } ?? (app.state == .runningForeground)
    }

    /// Brings the fixture to the front. Gives whether it came.
    func bringFixtureForward() async -> Bool {
        fixture.activate()
        return await isFixtureInFront()
    }

    /// Waits until the fixture is in front, five seconds at most. `activate()` returns before the state says so, and the
    /// state says so while the app before it still lies over the fixture and takes the presses. The private call knows
    /// that. No command depends on it, so where it fails or keeps naming another app the state has to do.
    func isFixtureInFront() async -> Bool {
        guard await until(seconds: 5, { fixture.state == .runningForeground }) else { return false }
        _ = try? await ask(for: fixtureID, by: .private, since: .now)
        return true
    }

    /// Asks every 100 ms, for three seconds unless `seconds` says otherwise, until the call names the expected app and no
    /// other. After a switch it can name the app before it, or both. An app that ends meanwhile can make the call raise
    /// or give nothing, so the call has failed only when it does so to the end, or when it is not there at all.
    private func ask(for expected: String, by route: FrontRoute, since: ContinuousClock.Instant, seconds: Int = 3) async throws -> Asked {
        let end = ContinuousClock.now + .seconds(seconds)
        var asked = Asked()
        while true {
            let isLast = ContinuousClock.now >= end
            asked.polls += 1
            do {
                asked.last = try frontApps(by: route)
            } catch where !isLast && error.status != .probe_missing {
                asked.last = []
            }
            if asked.last == [expected] {
                asked.isRight = true
                asked.afterMs = milliseconds(ContinuousClock.now - since)
                return asked
            }
            if isLast { return asked }
            try await Task.sleep(for: .milliseconds(100))
        }
    }

    /// The bundle ids of the apps in front.
    private func frontApps(by route: FrontRoute) throws(Answer) -> [String] {
        switch route {
        case .private:
            guard let client = try read("accessibilityInterface", of: XCUIDevice.shared).get(),
                  let front = try read("activeForegroundApplications", of: client).get() as? [AnyObject] else {
                throw Answer(status: .no_call_found, detail: "nothing:activeForegroundApplications")
            }
            var ids: [String] = []
            for app in front { ids.append(try read("bundleID", of: app).get() as? String ?? "") }
            // While a banner hangs over an app the call names both. What lies over the whole app is named alone.
            return ids.count > 1 ? ids.filter { $0 != springboardID } : ids
        case .public_scan:
            // SpringBoard says at any time that it is in the foreground, so it is the answer only when no other known app
            // is. An app that nobody named looks the same.
            let front = appsInFront
            return front.isEmpty ? [springboardID] : front
        }
    }

    /// The known apps in front, by the public call. SpringBoard is not among them.
    private var appsInFront: [String] {
        ([NamedApp(id: fixtureID, app: fixture)] + apps.values).filter { $0.app.state == .runningForeground }.map(\.id)
    }

    /// The key of the app in front, by the private call, or by the state of the known ones where that fails.
    var frontKey: String {
        key(of: (try? frontApps(by: .private)) ?? (try? frontApps(by: .public_scan)) ?? [])
    }

    /// What a line may say of the apps in front.
    private func key(of ids: [String]) -> String {
        guard let id = ids.first else { return "none" }
        guard ids.count == 1 else { return "several" }
        return switch id {
        case fixtureID: "fixture"
        case springboardID: "springboard"
        default: apps.first { $0.value.id == id }?.key ?? "other"
        }
    }

    /// Reads a property of an object by a probe on its own class.
    private func read(_ property: String, of object: AnyObject) -> Outcome<AnyObject?> {
        probe(NSStringFromClass(type(of: object)), property) { selector, method in
            unsafeBitCast(method, to: ReadObject.self)(object, selector)?.takeUnretainedValue()
        }
    }

    // MARK: Switching

    /// Makes a switch. One that did not come about is no answer to S16, so it is made again, three times in all.
    private func go(to place: Place) async throws -> Switch {
        for _ in 0..<3 {
            if let made = try await attempt(place) { return made }
        }
        throw Answer.failed("not_made:\(place.rawValue)")
    }

    private func attempt(_ place: Place) async throws -> Switch? {
        switch place {
        case .fixture:
            return await bringForward(fixture, fixtureID)
        case .safari, .settings:
            let named = try named(place.rawValue)
            return await bringForward(named.app, named.id)
        case .unknown_app:
            return await bringForward(makeApp(unknownID), unknownID)
        case .home:
            XCUIDevice.shared.press(.home)
            let since = ContinuousClock.now
            return await until(seconds: 3) { isHomeShown } ? Switch(front: springboardID, since: since) : nil
        case .app_switcher:
            guard await bringFixtureForward() else { return nil }
            openAppSwitcher()
            return await until(seconds: 10) { isAppSwitcherShown } ? Switch(front: springboardID, since: .now) : nil
        case .system_alert:
            guard await bringFixtureForward() else { return nil }
            fixture.buttons["askSystemAlert"].tap()
            return appeared(signInAlert, front: springboardID)
        case .share_sheet:
            guard await bringFixtureForward() else { return nil }
            shareButton.tap()
            return appeared(shareSheet, front: fixtureID)
        }
    }

    private func bringForward(_ app: XCUIApplication, _ id: String) async -> Switch? {
        app.activate()
        let since = ContinuousClock.now
        return await until(seconds: 5) { app.state == .runningForeground } ? Switch(front: id, since: since) : nil
    }

    private func appeared(_ element: XCUIElement, front: String) -> Switch? {
        element.waitForExistence(timeout: 10) ? Switch(front: front, since: .now) : nil
    }

    /// The question of iOS whether the fixture may sign in with example.com. Only this one is ever answered.
    var signInAlert: XCUIElement {
        springboard.alerts.matching(NSPredicate(format: "label CONTAINS %@", "example.com")).firstMatch
    }

    /// Clears away what would lie over the next app. The alert is always cancelled, so no page is loaded.
    private func leave(_ place: Place) throws {
        switch place {
        case .system_alert:
            for _ in 0..<3 {
                signInAlert.buttons["Cancel"].tap()
                if signInAlert.waitForNonExistence(timeout: 5) { return }
            }
            throw Answer.failed("system_alert_stays")
        case .share_sheet:
            try closeShareSheet()
        default:
            break
        }
    }

    func until(seconds: Int, _ isDone: () -> Bool) async -> Bool {
        let end = ContinuousClock.now + .seconds(seconds)
        while !isDone() {
            guard ContinuousClock.now < end else { return false }
            try? await Task.sleep(for: .milliseconds(50))
        }
        return true
    }

    /// Starts an app through XCTest's session with the test daemon. Gives what went wrong, or nil.
    private func daemonLaunch(_ id: String) async throws -> String? {
        let shared = probe("XCTRunnerDaemonSession", "sharedSession", classMethod: true) { selector, method in
            NSClassFromString("XCTRunnerDaemonSession").flatMap { unsafeBitCast(method, to: ReadObject.self)($0, selector)?.takeUnretainedValue() }
        }
        guard let session = try shared.get() else { throw Answer(status: .probe_missing, detail: "sharedSession") }
        let (ends, ended) = AsyncStream<String?>.makeStream()
        let call = probe("XCTRunnerDaemonSession", "launchApplicationWithPath:bundleID:arguments:environment:completion:") { selector, method in
            unsafeBitCast(method, to: LaunchApp.self)(session, selector, nil, id as NSString, [], [:]) { isLaunched, error in
                ended.yield(isLaunched ? nil : error.map(Line.detail) ?? "not_launched")
            }
        }
        try call.get()
        Task.detached {
            try? await Task.sleep(for: .seconds(10))
            ended.yield(noCompletion)
        }
        for await end in ends { return end }
        return noCompletion
    }
}
