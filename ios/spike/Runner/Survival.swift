import Synchronization
import XCTest

/// How hot the phone is, in iOS's own words, the coolest first.
enum Heat: String, CaseIterable, Sendable {
    case nominal, fair, serious, critical

    static var now: Heat {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: .nominal
        case .fair: .fair
        case .serious: .serious
        case .critical: .critical
        @unknown default: .critical
        }
    }

    static func hotter(_ one: Heat, _ other: Heat) -> Heat {
        allCases.last { $0 == one || $0 == other } ?? one
    }
}

/// Since when the runner's own app is behind. From then on it lives by what XCTest holds open for it.
enum Background {
    private static let began = Mutex<ContinuousClock.Instant?>(nil)

    /// A runner that the Mac starts is behind from its first moment, and iOS tells it of no change then.
    @MainActor static func watch() {
        if UIApplication.shared.applicationState == .background { began.withLock { $0 = .now } }
        _ = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { _ in
            began.withLock { $0 = $0 ?? .now }
        }
    }

    static var seconds: Double? { began.withLock { $0.map { milliseconds(.now - $0) / 1000 } } }
}

/// What only the main actor can read of the phone.
struct PhoneState: Sendable {
    let battery: UIDevice.BatteryState
    let level: Double
    let isProtectedDataOpen: Bool

    /// Asks XCTest about its recording too, so that the evidence beside a sample is of now (D-46).
    @MainActor static func read() -> PhoneState {
        let device = UIDevice.current
        device.isBatteryMonitoringEnabled = true
        Evidence.readRecording()
        return PhoneState(battery: device.batteryState, level: Double(device.batteryLevel), isProtectedDataOpen: UIApplication.shared.isProtectedDataAvailable)
    }

    /// The same for a task beside the main actor. An XCUITest call can hold that one up for minutes, or for good once the
    /// session is gone, and a sample must not wait for it. Nil after ten seconds.
    static func readBeside() async -> PhoneState? {
        let (states, heard) = AsyncStream<PhoneState?>.makeStream()
        Task { @MainActor in heard.yield(read()) }
        let end = Task.detached {
            try await Task.sleep(for: .seconds(10))
            heard.yield(nil)
        }
        defer { end.cancel() }
        for await state in states { return state }
        return nil
    }
}

/// The samples themselves, which several commands take.
enum Sample {
    /// The clocks, the memory and the heat of now, and two witnesses of what the owner does with the phone. `uptime_s` stands
    /// still while the phone sleeps, `wall_ms` does not.
    static func alive(_ phone: PhoneState?) -> [String: Value] {
        let isCharging: Bool? = switch phone?.battery {
        case .charging, .full: true
        case .unplugged: false
        default: nil
        }
        return [
            "wall_ms": Value((Date.now.timeIntervalSince1970 * 1000).rounded()),
            "uptime_s": Value(ProcessInfo.processInfo.systemUptime),
            "footprint_bytes": Value(footprint),
            "thermal_state": .text(Heat.now.rawValue),
            "charging": Value(isCharging),
            "protected_data": Value(phone.map { ($0.isProtectedDataOpen ? LockState.unlocked : .locked).rawValue }),
        ]
    }

    static func battery(_ phone: PhoneState?) -> Answer {
        #if targetEnvironment(simulator)
        return Answer(status: .not_possible_on_simulator)
        #else
        guard let phone else { return .failed("main_busy") }
        guard phone.level >= 0, phone.battery != .unknown else { return .failed("battery_not_told") }
        let state = switch phone.battery {
        case .unplugged: "unplugged"
        case .charging: "charging"
        case .full: "full"
        default: "unknown"
        }
        return Answer(value: ["battery_level": Value(phone.level), "battery_state": .text(state), "thermal_state": .text(Heat.now.rawValue)])
        #endif
    }

    /// The free space by all four ways to ask, and what the runner's own container holds.
    static func storage() -> Answer {
        let home = URL(fileURLWithPath: NSHomeDirectory())
        let volume = try? home.resourceValues(forKeys: [
            .volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityForOpportunisticUsageKey,
        ])
        var system = statfs()
        let isTold = statfs(home.path, &system) == 0
        return Answer(value: [
            "free_bytes": Value(volume?.volumeAvailableCapacity),
            "free_important_bytes": Value(volume?.volumeAvailableCapacityForImportantUsage.map(Double.init)),
            "free_opportunistic_bytes": Value(volume?.volumeAvailableCapacityForOpportunisticUsage.map(Double.init)),
            "free_statfs_bytes": Value(isTold ? Double(system.f_bavail) * Double(system.f_bsize) : nil),
            "tmp_bytes": Value(size(of: home.appending(path: "tmp"))),
            "library_bytes": Value(size(of: home.appending(path: "Library"))),
            "caches_bytes": Value(size(of: home.appending(path: "Library/Caches"))),
            "documents_bytes": Value(size(of: home.appending(path: "Documents"))),
        ])
    }

    /// What the files of a folder take on the disk, those of its folders with them.
    private static func size(of folder: URL) -> Int {
        let files = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.totalFileAllocatedSizeKey])
        return files?.reduce(0) { sum, file in
            sum + ((try? (file as? URL)?.resourceValues(forKeys: [.totalFileAllocatedSizeKey]))?.totalFileAllocatedSize ?? 0)
        } ?? 0
    }

    /// The memory for which iOS would end the process, in bytes.
    private static var footprint: Double? {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) { info in
            info.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        return result == KERN_SUCCESS ? Double(info.phys_footprint) : nil
    }
}

/// Sends the lines that a longer command has beside its answer, each under the `id` of the command. A sample repeats the
/// arguments of that command, so that a harness that never sent it still knows where the line belongs.
struct Sampler: Sendable {
    let wire: Wire
    let id: Int
    let args: [String: Value]
    private let began = ContinuousClock.now

    init(wire: Wire, id: Int, args: [String: Value]) {
        self.wire = wire
        self.id = id
        self.args = args
    }

    func line(_ command: CommandName, _ answer: Answer) -> Line {
        Line.answer(answer, to: Request(id: id, cmd: command.rawValue, args: nil), args: args, durationMs: milliseconds(.now - began))
    }

    func send(_ command: CommandName, _ answer: Answer) async {
        await wire.send(line(command, answer))
    }
}

extension Wire.Tally {
    var value: [String: Value] {
        ["sent": Value(sent), "answered": Value(answered), "max_gap_ms": Value(milliseconds(longestGap)), "reconnects": Value(reconnects)]
    }
}

/// What `long_run` does for hours beside the command loop: a ping every so often, samples at fixed times, and a closing line.
///
/// Its lines tell three ends apart. A runner whose connection is gone goes on with its samples, which say `connected` false and
/// have a growing `max_gap_ms`. One that stood still has no samples of that time, and its timers came late: `max_late_ms`. One
/// that died has no line after that, also in its own file, and no closing line.
actor LongRun {
    private let sampler: Sampler
    private let length: Duration
    private let every: Duration
    private var samples = 0
    private var longestDelay = Duration.zero
    /// Nil when nobody can tell, because the call to hear of its end is not there.
    private var isSessionOpen: Bool?
    private var isOver = false
    private var going: Task<Void, Never>?

    init(_ sampler: Sampler, hours: Double, every seconds: Int, isSessionOpen: Bool?) {
        self.sampler = sampler
        self.isSessionOpen = isSessionOpen
        length = .seconds(hours * 3600)
        every = .seconds(seconds)
    }

    func start() {
        going = Task.detached { await self.go() }
    }

    /// Ends the run with its closing line, and comes back once that is on its way. One that is over already is left as it is.
    func stop() async {
        going?.cancel()
        await going?.value
    }

    /// At the end of the session iOS grants the process half a minute and then stops it where it stands. So this is told at once.
    func sessionEnded() async {
        guard !isOver else { return }
        isSessionOpen = false
        await sample()
    }

    private func go() async {
        let began = ContinuousClock.now
        let end = began + length
        await storage()
        var (next, nextStorage) = (began, began + .seconds(3600))
        while next < end, !Task.isCancelled {
            await sample()
            if .now >= nextStorage {
                await storage()
                while nextStorage <= .now { nextStorage += .seconds(3600) }
            }
            // The turns that a process missed while it stood still are not made up for.
            repeat { next += every } while next <= .now
            let due = min(next, end)
            try? await Task.sleep(until: due, clock: .continuous)
            if !Task.isCancelled { longestDelay = max(longestDelay, .now - due) }
        }
        let isStopped = Task.isCancelled
        // Nothing can wait in a task that is cancelled, and the last ping has to be waited for.
        await Task.detached { await self.close(isStopped ? "stop" : "schedule") }.value
    }

    private func close(_ ending: String) async {
        await sample()
        await storage()
        let value = await state(of: sampler.wire.stopCounting())
        isOver = true
        await sampler.send(.long_run, Answer(value: value.merging(["samples": Value(samples), "ended_by": .text(ending)]) { _, new in new }))
    }

    private func sample() async {
        samples += 1
        let phone = await PhoneState.readBeside()
        let state = await state(of: sampler.wire.tally)
        await sampler.send(.alive_sample, Answer(value: Sample.alive(phone).merging(state) { _, new in new }))
        await sampler.send(.battery_sample, Sample.battery(phone))
    }

    private func storage() async {
        await sampler.send(.storage_sample, Sample.storage())
    }

    private func state(of tally: Wire.Tally?) -> [String: Value] {
        let tally = tally ?? Wire.Tally()
        return tally.value.merging([
            "connected": .flag(tally.isConnected),
            "max_late_ms": Value(milliseconds(max(longestDelay, tally.longestDelay))),
            "session_open": Value(isSessionOpen),
        ]) { _, new in new }
    }
}

/// What the runner noticed of an alert before its first hello, while the socket could not get through (D-30).
struct AlertRecord {
    private(set) var looks = 0
    private var firstSeen: ContinuousClock.Instant?
    private var lastSeen: ContinuousClock.Instant?
    private var wireState = "setup"
    private var namesNetwork: Bool?

    mutating func saw(alert isNamed: Bool, wire state: String) {
        looks += 1
        firstSeen = firstSeen ?? .now
        (lastSeen, wireState, namesNetwork) = (.now, state, isNamed || namesNetwork ?? false)
    }

    /// An alert that is gone was on the screen until now.
    mutating func sawNothing(wire state: String, isFirst: Bool) {
        looks += 1
        if isFirst { lastSeen = .now }
        if firstSeen == nil { wireState = state }
    }

    var value: [String: Value] {
        [
            "seen": .flag(firstSeen != nil),
            "seconds_visible": Value(firstSeen.flatMap { first in lastSeen.map { milliseconds($0 - first) / 1000 } }),
            "wire_state": .text(wireState),
            "names_local_network": Value(namesNetwork),
            "looks": Value(looks),
        ]
    }
}

extension Commander {
    // MARK: S1 and S2

    func aliveSample() -> Answer {
        Answer(value: Sample.alive(PhoneState.read()))
    }

    /// Stays behind the fixture and says every five seconds that it is there. That it can still read at the end is more than
    /// that it is there.
    func backgroundSurvival(seconds: Int, _ sampler: Sampler) async throws -> Answer {
        try await show("tap")
        let isBehind = { UIApplication.shared.applicationState == .background }
        // With the fixture ended or another app over it, the runner lives behind something else than it says.
        let isBehindFixture = { isBehind() && self.fixture.state == .runningForeground }
        guard await until(seconds: 5, { isBehind() && Background.seconds != nil }) else { throw Answer.failed("not_in_background") }
        let began = ContinuousClock.now
        let end = began + .seconds(seconds)
        var (samples, last, gap) = (0, began, Duration.zero)
        while ContinuousClock.now < end {
            try await checkStop()
            guard isBehindFixture() else { throw Answer.failed("interrupted") }
            await sampler.send(.alive_sample, aliveSample())
            samples += 1
            (last, gap) = (.now, max(gap, .now - last))
            try await Task.sleep(until: min(end, last + .seconds(5)), clock: .continuous)
        }
        guard isBehindFixture() else { throw Answer.failed("interrupted") }
        let found: [String: Value] = [
            "samples": Value(samples), "max_gap_ms": Value(milliseconds(max(gap, .now - last))), "background_for_s": Value(Background.seconds),
        ]
        let value = { @Sendable (isAlive: Bool) in found.merging(["alive_at_end": .flag(isAlive)]) { _, new in new } }
        return Answer(value: value(await canRead(orEndWith: { value(false) }, to: .background_survival, sampler.args, id: sampler.id, since: began)))
    }

    /// A read and a tap of an app that is not running. Both fail, and the runner has to outlive that.
    func callClosedApp() async throws -> Answer {
        try await start("tap")
        fixture.terminate()
        guard await until(seconds: 10, { fixture.state == .notRunning }) else { throw Answer.failed("not_closed") }
        let before = Issues.count
        var error: String?
        let raised = SpikeTry.catching {
            do { _ = try fixture.snapshot() } catch let fault { error = Line.detail(of: fault) }
        }
        let raisedByTap = SpikeTry.catching { fixture.buttons["tapButton"].tap() }
        // Somebody opened it meanwhile, and then these were calls into an open app.
        guard fixture.state == .notRunning else { throw Answer.failed("interrupted") }
        return Answer(
            value: [
                "snapshot_error": .text(raised.map { "raised:\($0)" } ?? error.map(Line.detail) ?? "none"),
                "issues": Value(Issues.count - before),
                "runner_alive": true,
            ],
            detail: raisedByTap.map { "raised:\($0)" }
        )
    }

    /// Starts the long run and comes back at once. Its answer is the closing line, which it sends by itself.
    func startLongRun(_ sampler: Sampler) async throws {
        let (args, wire) = (sampler.args, wire)
        let isFree = await wire.startCounting(every: args.whole("ping_s")) { report, what in
            sampler.line(.wire_report, Answer(value: wireReport(report), detail: what))
        }
        guard isFree else { throw Answer.failed("already_counting") }
        let session = sharedSession().returned.flatMap(\.self)
        let (ends, ended) = AsyncStream<Void>.makeStream()
        let isWatched = session.map { watch($0) { ended.yield() }.returned != nil } ?? false
        let run = LongRun(sampler, hours: args.decimal("hours"), every: args.whole("sample_s"), isSessionOpen: isWatched ? true : nil)
        Task.detached {
            for await _ in ends { await run.sessionEnded() }
        }
        await run.start()
        longRun = run
    }

    // MARK: S13

    /// Looks for an alert once a second until the first hello has gone out. On the phone iOS may ask about the Local Network
    /// then, and no command can come before that is answered. Nothing is pressed, and no text is kept.
    func watchForAlert() async throws {
        var wasThere = false
        while true {
            let issues = Issues.count
            let alert = springboard.alerts.firstMatch
            let isThere = alert.exists
            let isNamed = isThere && springboard.alerts.matching(NSPredicate(format: "label CONTAINS[c] 'local network'")).firstMatch.exists
            let state = await wire.state
            // A look that failed saw nothing, and that is not the same as no alert.
            if Issues.count == issues {
                if isThere { alertRecord.saw(alert: isNamed, wire: state) } else { alertRecord.sawNothing(wire: state, isFirst: wasThere) }
                wasThere = isThere
            }
            if await wire.hasSaidHello { return }
            try await Task.sleep(for: .seconds(1))
        }
    }

    func localNetworkAlert() throws -> Answer {
        guard alertRecord.looks > 0 else { throw Answer.failed("never_looked") }
        return Answer(value: alertRecord.value)
    }

    func pingHold(every interval: Int, for seconds: Int) async throws -> Answer {
        guard await wire.startCounting(every: interval) else { throw Answer.failed("already_counting") }
        let isWhole = await rest(seconds: seconds)
        let tally = await wire.stopCounting()
        guard isWhole, let tally else { throw Answer.failed("stopped") }
        return Answer(value: tally.value)
    }

    // MARK: S14

    /// Taps, reads and scrolls for so long, as an agent would, with what that cost the phone before and after.
    func loopTenMinutes(seconds: Int, _ sampler: Sampler) async throws -> Answer {
        try await ready("tap")
        await sampleCost(sampler)
        let end = ContinuousClock.now + .seconds(seconds)
        let list = fixture.collectionViews.firstMatch
        var (rounds, landed, heat) = (0, 0, Heat.now)
        while ContinuousClock.now < end {
            try await checkStop()
            guard fixture.state == .runningForeground, let before = count("tapCount") else { throw Answer.failed("interrupted") }
            fixture.buttons["tapButton"].tap()
            if await until(seconds: 5, { count("tapCount") == before + 1 }) {
                landed += 1
            } else if isAlertOpen || !isInFront(fixture, fixtureID) {
                throw Answer.failed("interrupted")
            }
            _ = try fixture.snapshot()
            list.swipeUp()
            list.swipeDown()
            rounds += 1
            heat = .hotter(heat, .now)
        }
        await sampleCost(sampler)
        return Answer(value: ["rounds": Value(rounds), "landed": Value(landed), "max_thermal_state": .text(heat.rawValue)])
    }

    private func sampleCost(_ sampler: Sampler) async {
        await sampler.send(.battery_sample, Sample.battery(PhoneState.read()))
        await sampler.send(.storage_sample, Sample.storage())
    }
}

/// What the socket has been through, for the line of `wire_report`.
func wireReport(_ report: Wire.Report) -> [String: Value] {
    [
        "connect_ms": Value(report.connectMs),
        "dials": Value(report.dials),
        "reconnects": Value(report.reconnects),
        "last_close_code": Value(report.lastCloseCode),
    ]
}
