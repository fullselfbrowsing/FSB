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

    /// What became of the pings while a command had them counted (S13).
    struct Tally: Sendable {
        var sent = 0
        var answered = 0
        var reconnects = 0
        /// The longest time without an answer, the one that is still open included.
        var longestGap = Duration.zero
        /// How late the timer for a ping came at most. It comes late in a process that stands still, and in time in one that
        /// only lost its connection.
        var longestDelay = Duration.zero
        var isConnected = false
    }

    /// The pings of one command that has them counted.
    private struct Count {
        let every: Double
        /// Makes a line for each drop and each reconnect, out of the report and one word.
        let line: (@Sendable (Report, String) -> Line)?
        let reconnectsBefore: Int
        var lastAnswer = ContinuousClock.now
        var tally = Tally()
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
    /// The connection that is being given the lines now. One task does that at a time, so that they keep their order.
    private var taker: NWConnection?
    /// The ids of the commands that came. The harness sends one again when its connection may have lost it.
    private var taken: Set<Int> = []
    /// The number of the ping that is due or on its way. Each later one takes the place of the one before it, so that a ping
    /// can be asked for at any time and there is never more than one.
    private var turn = 0
    private var due = ContinuousClock.now
    private var isPingOut = false
    private var count: Count?
    /// Whether the last line is on its way. Then a harness that closes the connection has all that it wants.
    private var isEnding = false
    private var isFinished = false

    private(set) var report = Report()
    /// What the connection in hand is doing, in Network's own words.
    private(set) var state = "setup"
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
            let end = await hold(link, firstHello: first)
            self.link = nil
            link.connection.cancel()
            if isPingOut { pingEnded(isAnswered: false) }
            if isFinished { return }
            if let end {
                tries = 0
                await tell("dropped:\(end)")
            }
            try? await Task.sleep(for: Self.pauses[min(tries, Self.pauses.count - 1)])
            tries += 1
        }
    }

    /// One connection from its dial to its end. Gives in one word how it ended, or nil when it never came up.
    private func hold(_ link: Link, firstHello: Int) async -> String? {
        let began = ContinuousClock.now
        var isUp = false
        var unanswered = 0
        /// How many of the unconfirmed lines went out before the last ping.
        var beforePing = 0
        link.connection.start(queue: queue)
        link.tell(.dialTooLong, after: Self.dialDeadline)
        for await event in link.events {
            switch event {
            case let .state(new):
                state = new.word
                switch new {
                case .ready:
                    isUp = true
                    report.connectMs = milliseconds(ContinuousClock.now - began)
                    guard await sayHello(on: link, first: firstHello) else { return "broken" }
                    link.receive()
                    // Beside the lines that waited for this connection: one that takes none of them is found out by its pings.
                    ping(on: link, after: isEnding || count != nil ? 0 : Self.pingEvery)
                case .waiting, .failed, .cancelled:
                    // A wrong pin ends in `waiting`, and so does a harness that is not there. Nothing has been sent.
                    return isUp ? "broken" : nil
                default:
                    continue
                }
            case .broken:
                return isUp ? "broken" : nil
            case .dialTooLong:
                if !isUp { return nil }
            case let .text(data):
                take(data)
                link.receive()
            case let .closed(code):
                report.lastCloseCode = code
                if isEnding { isFinished = true }
                return "closed"
            case .control:
                link.receive()
            case let .pingDue(number):
                guard number == turn else { continue }
                if let delay = count?.tally.longestDelay { count?.tally.longestDelay = max(delay, .now - due) }
                beforePing = unconfirmed.count
                isPingOut = true
                link.ping(turn, deadline: Self.pongDeadline)
            case let .pong(number):
                guard number == turn, isPingOut else { continue }
                pingEnded(isAnswered: true)
                unanswered = 0
                unconfirmed.removeFirst(beforePing)
                if isEnding, unsent.isEmpty, unconfirmed.isEmpty { isFinished = true }
                ping(on: link, after: count?.every ?? Self.pingEvery)
            case let .pongTooLong(number):
                guard number == turn, isPingOut else { continue }
                pingEnded(isAnswered: false)
                // One more try, because a phone that wakes up can be slow. Then the connection is dead.
                unanswered += 1
                if unanswered == 2 { return "no_pong" }
                ping(on: link, after: 0)
            case .wrongPin:
                continue
            }
        }
        return isUp ? "broken" : nil
    }

    /// Plans the next ping, in the place of one that is planned or on its way.
    private func ping(on link: Link, after seconds: Double) {
        turn += 1
        isPingOut = false
        due = .now + .seconds(seconds)
        link.tell(.pingDue(turn), after: seconds)
    }

    // MARK: Counting the pings

    /// Has the pings counted from now on and sent at this interval. False while another command has them counted.
    func startCounting(every seconds: Int, line: (@Sendable (Report, String) -> Line)? = nil) -> Bool {
        guard count == nil else { return false }
        count = Count(every: Double(seconds), line: line, reconnectsBefore: report.reconnects)
        if let link { ping(on: link, after: 0) }
        return true
    }

    /// What became of the pings so far, or nil when nobody has them counted.
    var tally: Tally? {
        guard let count else { return nil }
        var tally = count.tally
        tally.longestGap = max(tally.longestGap, .now - count.lastAnswer)
        tally.reconnects = report.reconnects - count.reconnectsBefore
        tally.isConnected = link != nil
        return tally
    }

    /// Ends the count, once it is known what became of the ping that is on its way.
    func stopCounting() async -> Tally? {
        await wait(seconds: Self.pongDeadline + 1) { !isPingOut }
        defer { count = nil }
        return tally
    }

    /// A ping is counted when its fate is known: an answer within five seconds, none, or a connection that went with it.
    private func pingEnded(isAnswered: Bool) {
        isPingOut = false
        guard var count else { return }
        count.tally.sent += 1
        if isAnswered {
            count.tally.answered += 1
            count.tally.longestGap = max(count.tally.longestGap, .now - count.lastAnswer)
            count.lastAnswer = .now
        }
        self.count = count
    }

    /// Writes down what happened to the connection, for a command that wants to know.
    private func tell(_ what: String) async {
        if let line = count?.line { await send(line(report, what)) }
    }

    private func take(_ data: Data) {
        guard let request = try? JSONDecoder().decode(Request.self, from: data), taken.insert(request.id).inserted else { return }
        if request.cmd == CommandName.stop.rawValue { isStopWaiting = true }
        received.yield(request)
    }

    /// The hello comes first on every connection. The first one keeps its number until it has gone out.
    private func sayHello(on link: Link, first: Int) async -> Bool {
        var rseq = first
        let isBack = hasSaidHello
        if isBack {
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
        if isBack { await tell("reconnected") }
        sendWaiting()
        return true
    }

    /// Writes a line down and leaves it to the network. Nobody waits for that: a connection can stop taking lines without a
    /// word, and the samples of a long run go on meanwhile. One that may not have arrived goes out again after the next hello.
    func send(_ line: Line) async {
        unsent.append(await journal.keep(line).json)
        sendWaiting()
    }

    /// Comes back when the network has every line, or after five seconds. For a command whose next step may end the process.
    func handOver() async {
        await wait(seconds: 5) { link == nil || unsent.isEmpty }
    }

    private func sendWaiting() {
        guard let link, taker !== link.connection, !unsent.isEmpty else { return }
        taker = link.connection
        Task { await give(to: link) }
    }

    /// Gives the lines that wait to one connection, one after the other. Each stays with them until it is taken.
    private func give(to link: Link) async {
        while let next = unsent.first {
            let isTaken = await link.send(next)
            // All that a connection had goes out again on the next one, so an earlier one has no say any more.
            guard self.link?.connection === link.connection else { return }
            guard isTaken else { break }
            unsent.removeFirst()
            unconfirmed.append(next)
        }
        taker = nil
        // The last ping may have gone out before the last line, and the runner ends only once that is confirmed.
        if isEnding { ping(on: link, after: 0) }
    }

    /// Sends the last line and ends the socket for good, once a pong has confirmed it or the harness has closed. The time
    /// is enough to notice a dead connection and to dial once more. What is still open then stands in the journal only.
    func finish(with last: Line) async {
        isEnding = true
        await send(last)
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

private extension NWConnection.State {
    /// The state without its error.
    var word: String {
        switch self {
        case .setup: "setup"
        case .waiting: "waiting"
        case .preparing: "preparing"
        case .ready: "ready"
        case .failed: "failed"
        case .cancelled: "cancelled"
        @unknown default: "setup"
        }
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
        case pingDue(Int)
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

        let address = config.url("wss", port: config.port, path: "/spike")
        connection = NWConnection(to: address.map(NWEndpoint.url) ?? .hostPort(host: "127.0.0.1", port: 9), using: parameters)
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
