import Synchronization
import XCTest

/// The one test. It takes commands until `stop`.
final class RunTest: XCTestCase {
    override class func setUp() {
        super.setUp()
        _ = Run.this
        // XCTest records the screen of every test. Both defaults are read before the test starts (D-46).
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenRecordings")
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenshots")
    }

    /// An issue is counted here and goes no further. XCTest would end the async test at the first missing element, and
    /// with it the runner, until somebody taps the icon again.
    override func record(_ issue: XCTIssue) {
        Issues.add(issue.type.rawValue)
    }

    @MainActor func testRun() async throws {
        continueAfterFailure = true
        // `record` would swallow a failure, so this one ends the process.
        guard let config = BuildConfig.load() else { fatalError("no build config") }
        Evidence.setConfigSource(config.source)
        Evidence.readRecording()
        Background.watch()

        let wire = Wire(config, journal: Journal())
        let commander = Commander(wire: wire, config: config, fixtureID: Self.fixtureBundleID())
        Task.detached { await wire.stayConnected() }
        try await commander.watchForAlert()
        for await nextCommand in wire.commands {
            let isLast = await commander.answer(nextCommand)
            if isLast { break }
        }
    }

    /// The runner has no target application, so the fixture is found by its bundle id: the runner's without `.runner`.
    /// The prefix is a build setting that the owner may change (O9).
    private static func fixtureBundleID() -> String {
        let own = Bundle(for: RunTest.self).bundleIdentifier ?? ""
        let suffix = ".runner"
        return own.hasSuffix(suffix) ? String(own.dropLast(suffix.count)) : own
    }
}

/// The issues that XCTest found. Only their number and their type are kept: the text lists the labels on the screen.
enum Issues {
    private static let found = Mutex((count: 0, lastType: 0))

    static func add(_ type: Int) {
        found.withLock { $0 = ($0.count + 1, type) }
    }

    static var count: Int { found.withLock(\.count) }
    static var lastDetail: String { "xct_issue:\(found.withLock(\.lastType))" }
}

/// Executes the commands. Every XCUITest call is made here, on the main actor.
@MainActor
final class Commander {
    let wire: Wire
    let config: BuildConfig
    let fixtureID: String
    let fixture: XCUIApplication
    let springboard = makeApp(springboardID)
    lazy var safari = makeApp(safariID)
    /// The apps that `set_apps` named, by their keys.
    var apps: [String: NamedApp] = [:]
    let notes = Notes()
    var lock = LockHistory()
    var alertRecord = AlertRecord()
    var longRun: LongRun?

    init(wire: Wire, config: BuildConfig, fixtureID: String) {
        self.wire = wire
        self.config = config
        self.fixtureID = fixtureID
        fixture = makeApp(fixtureID)
    }

    /// Executes one command and sends its answer. The answer to `stop` ends the socket. Gives whether it was the last. A long
    /// run goes on beside the commands after it, and sends its own answer at its end.
    func answer(_ request: Request) async -> Bool {
        let began = ContinuousClock.now
        var args: [String: Value] = [:]
        let answer: Answer
        do {
            let command = try request.checked()
            args = command.args
            if command.name == .long_run {
                try await startLongRun(Sampler(wire: wire, id: request.id, args: args))
                return false
            }
            if command.name == .stop { await longRun?.stop() }
            answer = try await perform(command.name, args, Sampler(wire: wire, id: request.id, args: args))
        } catch {
            answer = Answer(error)
        }
        let durationMs = milliseconds(ContinuousClock.now - began)
        Evidence.readRecording()
        let line = Line.answer(answer, to: request, args: args, durationMs: durationMs)
        let isLast = request.cmd == CommandName.stop.rawValue && answer.status == .value
        if isLast { await wire.finish(with: line) } else { await wire.send(line) }
        return isLast
    }

    private func perform(_ command: CommandName, _ args: [String: Value], _ sampler: Sampler) async throws -> Answer {
        let id = sampler.id
        return switch command {
        case .evidence, .stop: Answer()
        case .start_report: startReport()
        case .wire_report: Answer(value: wireReport(await wire.report))
        case .wrong_pin_check: await wrongPinCheck()
        case .set_apps: setApps(args.object("apps"))
        case .open_fixture: try await unlessIssue { try await show(args.text("screen")) }
        case .fixture_state: await fixtureState()
        case .read_tree: try await readSeries(args, times: 1)
        case .read_series: try await readSeries(args, times: args.whole("times"))
        case .web_content: try await webContent(of: args.text("target"))
        case .stable_key: try await stableKey(row: args.whole("row"))
        case .screenshot_cost: try await screenshotCost(times: args.whole("times"), encoding: args.text("encoding"))
        case .front_app: try await frontApp(expect: args.text("expect"), route: args.text("route") == "private" ? .private : .public_scan)
        case .switch_series: try await switchSeries(times: args.whole("times"))
        case .launch_app: try await launchApp(args.text("app"), isPrivate: args.text("route") == "private")
        case .app_list_probe: appList()
        case .probe_cost: probeCost(ids: args.whole("ids"))
        case .act_series: try await actSeries(args.word("gesture"), on: args.word("target"), by: args.word("route"), times: args.whole("times"))
        case .multi_point_path: try await multiPointPath(through: args.whole("points"))
        case .press_key: try await pressKey(args.word("key"))
        case .type_cell: try await typeCell(args.word("script"), into: args.word("field"), by: args.word("method"), marker: args.text("marker"))
        case .type_run: try await typeRun(by: args.words("methods"), marker: args.text("marker"), id: id)
        case .notify_authorize: try await notifyAuthorize(press: args.flag("press"))
        case .notify_post: try await notifyPost(args.whole("id"), after: args.whole("delay_s"))
        case .notify_wait: try await notifyWait(for: args.whole("id"), press: args.word("press"), seconds: args.whole("timeout_s"))
        case .notify_own_tree: try await notifyOwnTree()
        case .notify_stale: try await notifyStale()
        case .notify_timed: try await notifyTimed(args.word("condition"), press: args.word("press"))
        case .surface_read: try await surfaceRead(args.word("surface"))
        case .surface_touch: try await surfaceTouch(args.word("surface"))
        case .interruption_auto_press: try await autoPress()
        case .session_probe: try await sessionProbe()
        case .session_cycle: try await sessionCycle(times: args.whole("times"), id: id)
        case .invalidation_watch: try await onPhone { try await self.invalidationWatch(seconds: args.whole("seconds"), id: id) }
        case .lock_probe: try await onPhone { try await self.lockProbe(until: LockState(rawValue: args.text("until")), seconds: args.whole("timeout_s")) }
        case .lock_now: try await onPhone { try await self.lockNow() }
        case .read_while_locked: try await onPhone { try await self.readWhileLocked() }
        case .wake: try await onPhone { try await self.wake() }
        case .alive_sample: aliveSample()
        case .background_survival: try await backgroundSurvival(seconds: args.whole("seconds"), sampler)
        case .storage_sample: Sample.storage()
        case .call_closed_app: try await callClosedApp()
        case .ping_hold: try await pingHold(every: args.whole("interval_s"), for: args.whole("duration_s"))
        case .local_network_alert: try await onPhone { try self.localNetworkAlert() }
        case .battery_sample: Sample.battery(PhoneState.read())
        case .loop_ten_minutes: try await loopTenMinutes(seconds: args.whole("seconds"), sampler)
        case .share_probe: await onPhone { self.shareProbe() }
        case .share_file: try await onPhone { try await self.share(.file, try args.word("direction")) }
        case .share_key: try await onPhone { try await self.share(.key, try args.word("direction")) }
        case .loopback_test: try await loopbackTest()
        case .pairing_route: try await pairingRoute(try args.word("route"))
        case .fail_on_purpose: failOnPurpose()
        case .sleep: await rest(seconds: args.whole("seconds")) ? Answer() : .failed("stopped")
        default: .refused("not_implemented")
        }
    }

    /// Waits without blocking the main actor. False when the harness asked for the end meanwhile.
    func rest(seconds: Int) async -> Bool {
        let end = ContinuousClock.now + .seconds(seconds)
        while ContinuousClock.now < end {
            if await wire.isStopWaiting { return false }
            try? await Task.sleep(until: min(end, .now + .seconds(1)))
        }
        return true
    }

    /// Ends a command that takes long when the harness has asked for the end meanwhile.
    func checkStop() async throws {
        if await wire.isStopWaiting { throw Answer.failed("stopped") }
    }

    /// XCUITest calls return as if they had worked when an element is missing. This is for a command that has no other
    /// proof of what it did.
    private func unlessIssue(_ body: () async throws -> Void) async throws -> Answer {
        let before = Issues.count
        try await body()
        return Issues.count > before ? .failed(Issues.lastDetail) : Answer()
    }

    // MARK: How the runner was started, and its socket

    private func startReport() -> Answer {
        let configuration = probe("XCTestConfiguration", "activeTestConfiguration", classMethod: true) { selector, method in
            NSClassFromString("XCTestConfiguration").flatMap { unsafeBitCast(method, to: ReadObject.self)($0, selector)?.takeUnretainedValue() }
        }
        var session: Outcome<Bool>?
        var reports: Outcome<Bool>?
        if case let .returned(configuration?) = configuration {
            session = probe("XCTestConfiguration", "sessionIdentifier") { selector, method in
                unsafeBitCast(method, to: ReadObject.self)(configuration, selector) != nil
            }
            reports = probe("XCTestConfiguration", "reportResultsToIDE") { selector, method in
                unsafeBitCast(method, to: ReadFlag.self)(configuration, selector)
            }
        }
        return Answer(
            value: [
                "session_identifier_present": Value(session?.returned),
                "report_results_to_ide": Value(reports?.returned),
                "host_min_os": Value(Bundle.main.object(forInfoDictionaryKey: "MinimumOSVersion") as? String),
                "interruption_handler_off": .flag(handlerSwitch?.returned != nil),
            ],
            detail: [handlerSwitch?.trouble, configuration.trouble, session?.trouble, reports?.trouble].compactMap(\.self).first
        )
    }

    private func wrongPinCheck() async -> Answer {
        guard let isRefused = await wire.refusesWrongPin() else { return .failed("no_state") }
        return Answer(value: ["refused": .flag(isRefused)])
    }

    // MARK: The fixture

    /// The screen that is open, as the fixture itself tells it. A person may have closed the fixture and opened it again,
    /// and the runner that opened the screen may be gone.
    var openScreen: String? {
        let prefix = "screen:"
        let screen = fixture.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", prefix)).firstMatch
        return screen.exists ? String(screen.identifier.dropFirst(prefix.count)) : nil
    }

    /// Opens a screen of the fixture. A change of screen needs a new start, because a running app gets no new environment.
    func show(_ screen: String) async throws {
        if fixture.state != .notRunning, await bringFixtureForward(), openScreen == screen { return }
        try await start(screen)
    }

    /// Starts the fixture anew with a screen, and with what else it has to know. Whatever it held is lost.
    func start(_ screen: String, with more: [String: String] = [:]) async throws {
        fixture.launchEnvironment = more.merging(["SPIKE_SCREEN": screen]) { _, screen in screen }
        fixture.launch()
        guard await isFixtureInFront() else { throw Answer.failed("not_in_front") }
    }

    /// An app of the closed list, once `set_apps` has named its bundle id.
    func named(_ key: String) throws -> NamedApp {
        guard let app = apps[key] else { throw Answer.failed("app_not_set") }
        return app
    }

    /// Whether an alert of the system lies over the screen, such as a prompt that another app raised. It takes every press,
    /// while the fixture says that it is in the foreground and that its buttons can be touched.
    var isAlertOpen: Bool { springboard.alerts.firstMatch.exists }

    /// Opens a screen for a command that presses, drags or types on it. While an alert lies over it nothing is pressed.
    func ready(_ screen: String) async throws {
        try await show(screen)
        if isAlertOpen { throw Answer.failed("other_alert_open") }
    }

    /// A count that the fixture shows, or nil when it cannot be read.
    func count(_ name: String) -> Int? {
        let label = fixture.staticTexts[name]
        return label.exists ? Int(label.label) : nil
    }

    private func fixtureState() async -> Answer {
        var taps: Int?
        _ = await until(seconds: 2) { taps = count("tapCount"); return taps != nil }
        guard let taps else { return .failed("no_counter") }
        let button = fixture.buttons["tapButton"]
        return Answer(value: ["tap_count": Value(taps), "button_top": Value(button.exists ? Double(button.frame.minY) : nil)])
    }

    /// A missing element and a failed assertion, both of which must leave the runner alive.
    private func failOnPurpose() -> Answer {
        let before = Issues.count
        fixture.buttons["nothingHasThisName"].tap()
        XCTFail("on purpose")
        return Answer(value: ["runner_alive": true, "issues": Value(Issues.count - before)])
    }
}

/// The arguments were checked against `CommandName.arguments`, so what is missing here was never asked for.
extension [String: Value] {
    func text(_ name: String) -> String { self[name]?.word ?? "" }

    /// A word of one of the closed lists.
    func word<Word: RawRepresentable<String>>(_ name: String) throws(Answer) -> Word {
        guard let word = Word(rawValue: text(name)) else { throw .refused("argument:\(name)") }
        return word
    }

    func words<Word: RawRepresentable<String>>(_ name: String) -> [Word] {
        if case let .list(list)? = self[name] { list.compactMap { Word(rawValue: $0.word) } } else { [] }
    }

    func whole(_ name: String) -> Int {
        if case let .number(number)? = self[name] { Int(exactly: number) ?? 0 } else { 0 }
    }

    func decimal(_ name: String) -> Double {
        if case let .number(number)? = self[name] { number } else { 0 }
    }

    func flag(_ name: String) -> Bool {
        if case let .flag(flag)? = self[name] { flag } else { false }
    }

    func object(_ name: String) -> [String: Value] {
        if case let .object(object)? = self[name] { object } else { [:] }
    }
}
