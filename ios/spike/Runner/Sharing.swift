import Network
import Synchronization
import XCTest

/// Waits on this phone only, at 127.0.0.1, until an app comes that knows the token (S12, D-24).
private final class Door: Sendable {
    private struct State {
        var port: UInt16?
        var cameAt: ContinuousClock.Instant?
        var isClosed = false
    }

    private let listener: NWListener
    private let state = Mutex(State())
    private let queue = DispatchQueue(label: "spike.door")
    /// Made for this one time.
    let token = UUID().uuidString

    var port: UInt16? { state.withLock { $0.port } }
    /// When the token came, or nil while it has not. Whoever comes with anything else is not heard.
    var cameAt: ContinuousClock.Instant? { state.withLock { $0.cameAt } }
    var isClosed: Bool { state.withLock { $0.isClosed } }

    init() throws {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: parameters)
        listener.stateUpdateHandler = { [weak self] new in
            guard let self else { return }
            switch new {
            case .ready: state.withLock { $0.port = self.listener.port?.rawValue }
            case .cancelled, .failed: state.withLock { $0.isClosed = true }
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { return connection.cancel() }
            connection.start(queue: queue)
            let length = token.utf8.count
            connection.receive(minimumIncompleteLength: length, maximumLength: length) { [weak self] data, _, _, _ in
                if let self, data == Data(token.utf8) { state.withLock { $0.cameAt = $0.cameAt ?? .now } }
                connection.cancel()
            }
        }
        listener.start(queue: queue)
    }

    func close() { listener.cancel() }
}

extension Commander {
    private var store: SharedStore { SharedStore(prefix: fixtureID) }

    /// What the signature of the runner allows it, before anything is shared.
    func shareProbe() -> Answer {
        let (status, team) = SharedStore.addToDefaultGroup()
        return Answer(value: [
            "container_there": .flag(store.container != nil),
            "default_add_status": Value(Int(status)),
            // Without the name of the team nobody can say what the shared group is called.
            "shared_add_status": Value(team == nil ? nil : store.addToSharedGroup().map(Int.init)),
        ])
    }

    /// One app writes a random value and the other one reads it in its own process. The two checksums tell whether it is the
    /// same. That a group is not there is an answer, and that nobody could press the button is none.
    func share(_ place: SharedStore.Place, _ direction: Direction) async throws -> Answer {
        let (write, read, sum) = switch place {
        case .file: ("writeSharedFile", "readSharedFile", "sharedFileSum")
        case .key: ("writeSharedKey", "readSharedKey", "sharedKeySum")
        }
        defer { store.remove(place) }
        let (inRunner, inApp): (Result<String, SharedStore.Fault>, String)
        switch direction {
        case .runner_to_app:
            inRunner = Result { () throws(SharedStore.Fault) in try store.write(place) }
            if case .failure = inRunner {
                inApp = ""
            } else {
                try await openShare()
                inApp = try await pressed(read, showing: sum)
            }
        case .app_to_runner:
            try await openShare()
            inApp = try await pressed(write, showing: sum)
            inRunner = Result { () throws(SharedStore.Fault) in try store.read(place) }
        }
        // The Keychain is shut while the phone is locked. That says nothing about the group.
        let locked = SharedStore.Fault(errSecInteractionNotAllowed).name
        switch inRunner {
        case let .failure(fault) where fault.name == locked: throw Answer.failed("locked")
        case _ where inApp == locked: throw Answer.failed("locked")
        // What the app could not write, the runner cannot find. The first fault is the cause.
        case _ where !inApp.isEmpty && !inApp.hasPrefix("sum:"): return Answer(value: ["matched": false], detail: "app:\(inApp)")
        case let .failure(fault): return Answer(value: ["matched": false], detail: "runner:\(fault.name)")
        case let .success(own): return Answer(value: ["matched": .flag(own == inApp)])
        }
    }

    /// Whether the fixture reaches the runner on the phone itself. The runner waits for it in the background.
    func loopbackTest() async throws -> Answer {
        let door = try Door()
        defer { door.close() }
        guard await until(seconds: 5, { door.port != nil || door.isClosed }), let port = door.port else { throw Answer.failed("no_listener") }
        try await openShare(with: ["SPIKE_LOOP_PORT": "\(port)", "SPIKE_LOOP_TOKEN": door.token])
        let isBehind = UIApplication.shared.applicationState == .background
        let began = ContinuousClock.now
        let said = try await pressed("connectLoopback", showing: "loopbackResult")
        _ = await until(seconds: 5) { door.cameAt != nil }
        // Nobody may come through once the answer is out.
        door.close()
        guard await until(seconds: 5, { door.isClosed }) else { throw Answer.failed("listener_stays") }
        return Answer(
            value: [
                "reached": .flag(door.cameAt != nil),
                "runner_in_background": .flag(isBehind),
                "ms": Value(door.cameAt.map { milliseconds($0 - began) }),
            ],
            detail: door.cameAt == nil ? "app:\(said)" : nil
        )
    }

    /// Takes a token from the app to the runner as the pairing code will go (D-28).
    func pairingRoute(_ route: PairingRoute) async throws -> Answer {
        switch route {
        case .shared:
            return try await onPhone { try await self.share(.file, .app_to_runner) }
        case .loopback:
            let answer = try await loopbackTest()
            return Answer(value: ["matched": answer.value["reached"] ?? .null], detail: answer.detail)
        }
    }

    /// Starts the screen `share` anew, so that its labels say nothing of a command before.
    private func openShare(with more: [String: String] = [:]) async throws {
        try await start("share", with: more)
        if isAlertOpen { throw Answer.failed("other_alert_open") }
    }

    /// Presses a button of a screen that was just opened, and gives what the label beside it says then.
    private func pressed(_ button: String, showing label: String) async throws -> String {
        let text = fixture.staticTexts[label]
        fixture.buttons[button].tap()
        var said = "idle"
        guard await until(seconds: 15, { said = text.exists ? text.label : "idle"; return said != "idle" }) else {
            throw Answer.failed(isAlertOpen ? "other_alert_open" : isInFront(fixture, fixtureID) ? "no_result" : "interrupted")
        }
        return said
    }
}
