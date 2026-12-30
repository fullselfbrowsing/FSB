import CryptoKit
import Foundation
import Network
import Security

/// The socket to the harness. It lives on a queue of its own, because the main actor stands still during every XCUITest
/// call and the socket must not.
actor Wire {
    /// What the socket has been through, for `wire_report`.
    struct Report: Sendable {
        var connectMs: Double?
        var dials = 0
        var reconnects = 0
        var lastCloseCode: Int?
    }

    private static let dialDeadline = 10.0
    private static let pingEvery = 25.0
    private static let pongDeadline = 5.0
    /// How long to wait before the next dial. The last holds for all that follow.
    private static let pauses: [Duration] = [.seconds(2), .seconds(5), .seconds(10)]

    private let queue = DispatchSerialQueue(label: "spike.wire")
    nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

    /// The commands of the harness, in the order in which they came.
    nonisolated let commands: AsyncStream<Request>
    private let received: AsyncStream<Request>.Continuation

    private let config: BuildConfig
    private let journal: Journal
    /// The connection on which the hello has gone out. Nothing else is ever sent on one before its hello.
    private var link: Link?
    /// Lines that no connection has taken yet.
    private var unsent: [Data] = []
    /// Lines that a connection has taken. Each stays here until a pong shows that the harness has it, because a dead
    /// connection takes lines for half a minute before anybody notices.
    private var unconfirmed: [Data] = []
    /// The ids of the commands that came. The harness sends one again when its connection may have lost it.
    private var taken: Set<Int> = []
    /// Whether the last line is on its way. Then a harness that closes the connection has all that it wants.
    private var isEnding = false
    private var isFinished = false

    private(set) var report = Report()
    /// Whether the first hello has gone out. Before that no command can come.
    private(set) var hasSaidHello = false
    /// Whether the harness has asked for the end. A command that takes long looks at this.
    private(set) var isStopWaiting = false

    init(_ config: BuildConfig, journal: Journal) {
        self.config = config
        self.journal = journal
        (commands, received) = AsyncStream.makeStream()
    }

    /// Dials, and dials again after a drop, for as long as the test runs. On the phone the first dials wait behind the
    /// Local Network alert.
    func stayConnected() async {
        // Written down before the first dial, so that a start that never reaches the Mac leaves a trace.
        let first = await journal.keep(.hello()).rseq
        var tries = 0
        while !isFinished {
            report.dials += 1
            let link = Link(config, pin: config.pin, queue: queue)
            if await hold(link, firstHello: first) { tries = 0 }
            self.link = nil
            link.connection.cancel()
            if isFinished { return }
            try? await Task.sleep(for: Self.pauses[min(tries, Self.pauses.count - 1)])
            tries += 1
        }
    }

    /// One connection from its dial to its end. Gives whether it came up.
    private func hold(_ link: Link, firstHello: Int) async -> Bool {
        let began = ContinuousClock.now
        var isUp = false
        var pings = 0
        var unanswered = 0
        /// How many of the unconfirmed lines went out before the last ping.
        var beforePing = 0
        link.connection.start(queue: queue)
        link.tell(.dialTooLong, after: Self.dialDeadline)
        for await event in link.events {
            switch event {
            case .state(.ready):
                isUp = true
                report.connectMs = milliseconds(ContinuousClock.now - began)
                guard await sayHello(on: link, first: firstHello) else { return true }
                link.receive()
                link.tell(.pingDue, after: isEnding ? 0 : Self.pingEvery)
            case .state(.waiting), .state(.failed), .state(.cancelled), .broken:
                // A wrong pin ends in `waiting`, and so does a harness that is not there. Nothing has been sent.
                return isUp
            case .dialTooLong:
                if !isUp { return false }
            case let .text(data):
                take(data)
                link.receive()
            case let .closed(code):
                report.lastCloseCode = code
                if isEnding { isFinished = true }
                return true
            case .control:
                link.receive()
            case .pingDue:
                pings += 1
                beforePing = unconfirmed.count
                link.ping(pings, deadline: Self.pongDeadline)
            case let .pong(number):
                if number == pings {
                    unanswered = 0
                    unconfirmed.removeFirst(beforePing)
                    if isEnding, unsent.isEmpty, unconfirmed.isEmpty { isFinished = true }
                    link.tell(.pingDue, after: Self.pingEvery)
                    pings += 1 // Its deadline is still to come and means nothing now.
                }
            case let .pongTooLong(number):
                guard number == pings else { continue }
                // One more try, because a phone that wakes up can be slow. Then the connection is dead.
                unanswered += 1
                if unanswered == 2 { return true }
                link.tell(.pingDue, after: 0)
            case .state, .wrongPin:
                continue
            }
        }
        return isUp
    }

    private func take(_ data: Data) {
        guard let request = try? JSONDecoder().decode(Request.self, from: data), taken.insert(request.id).inserted else { return }
        if request.cmd == CommandName.stop.rawValue { isStopWaiting = true }
        received.yield(request)
    }

    /// The hello comes first on every connection. The first one keeps its number until it has gone out.
    private func sayHello(on link: Link, first: Int) async -> Bool {
        var rseq = first
        if hasSaidHello {
            report.reconnects += 1
            rseq = await journal.keep(.hello()).rseq
        }
        let hello = Value.object([
            "cmd": "hello", "token": .text(config.token), "run": .text(Run.this.id), "rseq": Value(rseq), "evidence": .object(Evidence.now()),
        ])
        guard await link.send(hello.json) else { return false }
        hasSaidHello = true
        unsent = unconfirmed + unsent
        unconfirmed = []
        self.link = link
        await sendWaiting()
        return true
    }

    /// Writes a line down and hands it to the network. One that may not have arrived goes out again after the next hello.
    func send(_ line: Line) async {
        unsent.append(await journal.keep(line).json)
        await sendWaiting()
    }

    private func sendWaiting() async {
        while let link, !unsent.isEmpty {
            let next = unsent.removeFirst()
            guard await link.send(next) else {
                unsent.insert(next, at: 0)
                return
            }
            unconfirmed.append(next)
        }
    }

    /// Sends the last line and ends the socket for good, once a pong has confirmed it or the harness has closed. The time
    /// is enough to notice a dead connection and to dial once more. What is still open then stands in the journal only.
    func finish(with last: Line) async {
        isEnding = true
        await send(last)
        link?.tell(.pingDue, after: 0)
        await wait(seconds: 30) { self.isFinished }
        isFinished = true
        link?.close()
        await wait(seconds: 2) { self.link == nil }
        received.finish()
    }

    private func wait(seconds: Double, until isDone: () -> Bool) async {
        let deadline = ContinuousClock.now + .seconds(seconds)
        while !isDone(), ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(50)) }
    }

    /// Whether a connection that expects another certificate is refused before anything is sent. Nil when no certificate
    /// came: a closed port and a lost network end in `waiting` too.
    func refusesWrongPin() async -> Bool? {
        let wrong = (config.pin.hasPrefix("A") ? "B" : "A") + config.pin.dropFirst()
        let link = Link(config, pin: wrong, queue: queue)
        defer { link.connection.cancel() }
        link.connection.start(queue: queue)
        link.tell(.dialTooLong, after: Self.dialDeadline)
        var isRefused = false
        for await event in link.events {
            switch event {
            case .wrongPin: isRefused = true
            case .state(.waiting): return isRefused ? true : nil
            case .state(.ready): return false
            case .state(.failed), .state(.cancelled), .dialTooLong: return nil
            default: continue
            }
        }
        return nil
    }
}

/// One connection, and everything that happens to it as a stream of events.
private struct Link: Sendable {
    enum Event: Sendable {
        case state(NWConnection.State)
        /// The harness showed another certificate than the one expected.
        case wrongPin
        case text(Data)
        case closed(code: Int)
        /// A ping or a pong. Both are delivered like messages, also when the ping was answered already.
        case control
        case broken
        case dialTooLong
        case pingDue
        case pong(Int)
        case pongTooLong(Int)
    }

    let connection: NWConnection
    let events: AsyncStream<Event>
    private let happened: AsyncStream<Event>.Continuation
    private let queue: DispatchSerialQueue

    init(_ config: BuildConfig, pin: String, queue: DispatchSerialQueue) {
        self.queue = queue
        (events, happened) = AsyncStream.makeStream()

        let tls = NWProtocolTLS.Options()
        sec_protocol_options_set_min_tls_protocol_version(tls.securityProtocolOptions, .TLSv12)
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { [happened] _, trust, complete in
            let isExpected = Self.pin(of: trust) == pin
            if !isExpected { happened.yield(.wrongPin) }
            complete(isExpected)
        }, queue)
        let webSocket = NWProtocolWebSocket.Options()
        webSocket.autoReplyPing = true
        webSocket.maximumMessageSize = 8 * 1024 * 1024
        let parameters = NWParameters(tls: tls)
        parameters.defaultProtocolStack.applicationProtocols.insert(webSocket, at: 0)

        var address = URLComponents()
        address.scheme = "wss"
        address.host = config.host.contains(":") ? "[\(config.host)]" : config.host
        address.port = Int(config.port)
        address.path = "/spike"
        connection = NWConnection(to: address.url.map(NWEndpoint.url) ?? .hostPort(host: "127.0.0.1", port: 9), using: parameters)
        connection.stateUpdateHandler = { [happened] in happened.yield(.state($0)) }
    }

    /// The SHA-256 of the leaf certificate, in base64url as the harness prints it.
    private static func pin(of trust: sec_trust_t) -> String? {
        let trust = sec_trust_copy_ref(trust).takeRetainedValue()
        guard let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first else { return nil }
        return Data(SHA256.hash(data: SecCertificateCopyData(leaf) as Data)).base64EncodedString()
            .replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }

    /// Adds an event later. The time goes on while the phone sleeps.
    func tell(_ event: Event, after seconds: Double) {
        queue.asyncAfter(wallDeadline: .now() + seconds) { [happened] in happened.yield(event) }
    }

    /// Asks for the next message. Each gives one event.
    func receive() {
        connection.receiveMessage { [happened] data, context, _, _ in
            // The last message, a close, can come together with the error of a connection that is gone behind it.
            guard let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata else {
                happened.yield(.broken)
                return
            }
            switch metadata.opcode {
            case .text: happened.yield(.text(data ?? Data()))
            case .close: happened.yield(.closed(code: Self.code(metadata.closeCode, data ?? Data())))
            default: happened.yield(.control)
            }
        }
    }

    /// The number of a close code. Network says `noStatusReceived` for one that it does not know, such as 1013, and leaves
    /// it in the first two bytes of the message. Of every other the message holds only the reason.
    private static func code(_ code: NWProtocolWebSocket.CloseCode, _ data: Data) -> Int {
        switch code {
        case .protocolCode(.noStatusReceived) where data.count >= 2: data.prefix(2).reduce(0) { $0 << 8 | Int($1) }
        case let .protocolCode(code): Int(code.rawValue)
        case let .applicationCode(code), let .privateCode(code): Int(code)
        @unknown default: Int(NWProtocolWebSocket.CloseCode.Defined.noStatusReceived.rawValue)
        }
    }

    /// Hands a text message to the network. False when the connection did not take it.
    func send(_ data: Data) async -> Bool {
        await withCheckedContinuation { done in
            connection.send(content: data, contentContext: Self.context(.init(opcode: .text)), isComplete: true, completion: .contentProcessed { error in
                done.resume(returning: error == nil)
            })
        }
    }

    func ping(_ number: Int, deadline: Double) {
        let metadata = NWProtocolWebSocket.Metadata(opcode: .ping)
        metadata.setPongHandler(queue) { [happened] error in
            if error == nil { happened.yield(.pong(number)) }
        }
        connection.send(content: Data("\(number)".utf8), contentContext: Self.context(metadata), isComplete: true, completion: .idempotent)
        tell(.pongTooLong(number), after: deadline)
    }

    func close() {
        let metadata = NWProtocolWebSocket.Metadata(opcode: .close)
        metadata.closeCode = .protocolCode(.normalClosure)
        connection.send(content: nil, contentContext: Self.context(metadata), isComplete: true, completion: .idempotent)
    }

    private static func context(_ metadata: NWProtocolWebSocket.Metadata) -> NWConnection.ContentContext {
        NWConnection.ContentContext(identifier: "spike", metadata: [metadata])
    }
}
