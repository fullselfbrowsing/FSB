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

        let wire = Wire(config, journal: Journal())
        Task.detached { await wire.stayConnected() }
        while await !wire.hasSaidHello { try await Task.sleep(for: .seconds(1)) }

        let commander = Commander(wire: wire, fixtureID: Self.fixtureBundleID())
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
    private let wire: Wire
    private let fixture: XCUIApplication
    /// The screen that the fixture was last opened with.
    private var openScreen: String?

    init(wire: Wire, fixtureID: String) {
        self.wire = wire
        fixture = makeApp(fixtureID)
    }

    /// Executes one command and sends its answer. The answer to `stop` ends the socket. Gives whether it was the last.
    func answer(_ request: Request) async -> Bool {
        let began = ContinuousClock.now
        let answer: Answer
        switch request.checked() {
        case let .success(name):
            do {
                answer = try await perform(name, request.args ?? [:])
            } catch {
                answer = .failed(Line.detail(of: error))
            }
        case let .failure(refusal):
            answer = Answer(status: .refused, detail: refusal.detail)
        }
        let durationMs = milliseconds(ContinuousClock.now - began)
        Evidence.readRecording()
        let line = Line.answer(answer, to: request, durationMs: durationMs)
        let isLast = request.cmd == CommandName.stop.rawValue && answer.status == .value
        if isLast { await wire.finish(with: line) } else { await wire.send(line) }
        return isLast
    }

    private func perform(_ command: CommandName, _ args: [String: Value]) async throws -> Answer {
        switch command {
        case .evidence, .stop: Answer()
        case .start_report: startReport()
        case .wire_report: wireReport(await wire.report)
        case .wrong_pin_check: await wrongPinCheck()
        case .open_fixture: try unlessIssue { try show(args.text("screen")) }
        case .fixture_state: fixtureState()
        case .read_tree: try readTree()
        case .act_series: try await actSeries(times: args.whole("times"))
        case .fail_on_purpose: failOnPurpose()
        case .sleep: await rest(seconds: args.whole("seconds")) ? Answer() : .failed("stopped")
        default: Answer(status: .refused, detail: "not_implemented")
        }
    }

    /// Waits without blocking the main actor. False when the harness asked for the end meanwhile.
    private func rest(seconds: Int) async -> Bool {
        let end = ContinuousClock.now + .seconds(seconds)
        while ContinuousClock.now < end {
            if await wire.isStopWaiting { return false }
            try? await Task.sleep(until: min(end, .now + .seconds(1)))
        }
        return true
    }

    /// XCUITest calls return as if they had worked when an element is missing. This is for a command that has no other
    /// proof of what it did.
    private func unlessIssue(_ body: () throws -> Answer) rethrows -> Answer {
        let before = Issues.count
        let answer = try body()
        return Issues.count > before ? .failed(Issues.lastDetail) : answer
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

    private func wireReport(_ report: Wire.Report) -> Answer {
        Answer(value: [
            "connect_ms": Value(report.connectMs),
            "dials": Value(report.dials),
            "reconnects": Value(report.reconnects),
            "last_close_code": Value(report.lastCloseCode),
        ])
    }

    private func wrongPinCheck() async -> Answer {
        guard let isRefused = await wire.refusesWrongPin() else { return .failed("no_state") }
        return Answer(value: ["refused": .flag(isRefused)])
    }

    // MARK: The fixture

    /// Opens a screen of the fixture. A change of screen needs a new start, because a running app gets no new environment.
    private func show(_ screen: String) throws -> Answer {
        if openScreen == screen, fixture.state != .notRunning {
            fixture.activate()
        } else {
            fixture.launchEnvironment = ["SPIKE_SCREEN": screen]
            fixture.launch()
            openScreen = screen
        }
        return fixture.state == .runningForeground ? Answer() : .failed("not_in_front")
    }

    /// The fixture's own count of presses, or nil when it cannot be read.
    private func tapCount() -> Int? {
        let counter = fixture.staticTexts["tapCount"]
        return counter.exists || counter.waitForExistence(timeout: 2) ? Int(counter.label) : nil
    }

    /// The count after a press. The screen may show it a moment after the press returned.
    private func tapCount(changedFrom before: Int) -> Int? {
        let end = ContinuousClock.now + .seconds(1)
        var count = tapCount()
        while count == before, ContinuousClock.now < end { count = tapCount() }
        return count
    }

    private func fixtureState() -> Answer {
        tapCount().map { Answer(value: ["tap_count": Value($0)]) } ?? .failed("no_counter")
    }

    private func readTree() throws -> Answer {
        let opened = try show("tap")
        guard opened.status == .value else { return opened }
        let tree = try fixture.snapshot()
        let size = Self.size(of: tree)
        let storable = Self.storable(tree.dictionaryRepresentation as NSDictionary)
        let json = try storable.map { try JSONSerialization.data(withJSONObject: $0) }
        return Answer(value: [
            "node_count": Value(size.nodes), "max_depth_seen": Value(size.depth), "bytes": Value(json?.count),
        ])
    }

    private static func size(of node: any XCUIElementSnapshot, depth: Int = 0) -> (nodes: Int, depth: Int) {
        node.children.reduce((1, depth)) { sum, child in
            let below = size(of: child, depth: depth + 1)
            return (sum.0 + below.nodes, max(sum.1, below.depth))
        }
    }

    /// What JSON can hold of a tree. A frame with a number that is not finite is left out whole: writing it raises.
    private static func storable(_ value: Any) -> Any? {
        switch value {
        case let number as NSNumber:
            return number.doubleValue.isFinite ? number : nil
        case let list as NSArray:
            return list.compactMap(storable)
        case let map as NSDictionary:
            var kept: [String: Any] = [:]
            for case let (key as String, item) in map {
                if let number = item as? NSNumber, !number.doubleValue.isFinite { return nil }
                kept[key] = storable(item)
            }
            return kept
        case let text as NSString:
            return text
        default:
            return nil
        }
    }

    /// Presses the button and asks the fixture each time whether the press arrived. A press that could not be made is no
    /// press that missed (S7): when the fixture dies or another app comes to the front, the series ends with an error.
    private func actSeries(times: Int) async throws -> Answer {
        let opened = try show("tap")
        guard opened.status == .value else { return opened }
        guard var count = tapCount() else { return .failed("no_counter") }
        let button = fixture.buttons["tapButton"]
        var landed = 0
        var durations: [Double] = []
        for _ in 0..<times {
            if await wire.isStopWaiting { return .failed("stopped") }
            let issues = Issues.count
            let began = ContinuousClock.now
            button.tap()
            durations.append(milliseconds(ContinuousClock.now - began))
            let after = tapCount(changedFrom: count)
            guard fixture.state == .runningForeground, let after else { return .failed("interrupted") }
            guard Issues.count == issues else { return .failed(Issues.lastDetail) }
            if after == count + 1 { landed += 1 }
            count = after
        }
        return Answer(value: ["landed": Value(landed), "durations_ms": Value(durations)])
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
    fileprivate func text(_ name: String) -> String {
        if case let .text(text)? = self[name] { text } else { "" }
    }

    fileprivate func whole(_ name: String) -> Int {
        if case let .number(number)? = self[name] { Int(exactly: number) ?? 0 } else { 0 }
    }
}
