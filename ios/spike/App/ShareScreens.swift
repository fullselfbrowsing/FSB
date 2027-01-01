import Network
import SwiftUI

/// What the runner and the fixture can hand to each other (S12). The runner presses a button and reads the label beside it: a
/// checksum or the name of an error, and never what was shared.
struct ShareScreen: View {
    private let store = SharedStore(prefix: Bundle.main.bundleIdentifier ?? "")
    @State private var fileSum = "idle"
    @State private var keySum = "idle"
    @State private var loopback = "idle"

    var body: some View {
        VStack(spacing: 24) {
            part("File", sum: fileSum, named: "sharedFileSum") {
                button("Write", "writeSharedFile") { fileSum = result { () throws(SharedStore.Fault) in try store.write(.file) } }
                button("Read", "readSharedFile") { fileSum = result { () throws(SharedStore.Fault) in try store.read(.file) } }
            }
            part("Key", sum: keySum, named: "sharedKeySum") {
                button("Write", "writeSharedKey") { keySum = result { () throws(SharedStore.Fault) in try store.write(.key) } }
                button("Read", "readSharedKey") { keySum = result { () throws(SharedStore.Fault) in try store.read(.key) } }
            }
            part("Loopback", sum: loopback, named: "loopbackResult") {
                button("Connect", "connectLoopback") { Task { loopback = await Self.handBack() } }
            }
            Spacer()
        }
        .padding(.top, bannerHeight)
    }

    private func part(_ name: String, sum: String, named id: String, @ViewBuilder _ buttons: () -> some View) -> some View {
        VStack(spacing: 8) {
            Text(name)
            HStack(spacing: 24) { buttons() }
            Text(sum)
                .accessibilityIdentifier(id)
        }
    }

    private func button(_ title: String, _ id: String, _ press: @escaping () -> Void) -> some View {
        Button(title, action: press)
            .frame(width: 100, height: 44)
            .accessibilityIdentifier(id)
    }

    private func result(of step: () throws(SharedStore.Fault) -> String) -> String {
        do { return try step() } catch { return error.name }
    }

    /// Hands the token of the runner back to it at the port that it named, and nowhere else. Gives how far that came.
    private static func handBack() async -> String {
        let given = ProcessInfo.processInfo.environment
        guard let token = given["SPIKE_LOOP_TOKEN"], let port = given["SPIKE_LOOP_PORT"].flatMap(NWEndpoint.Port.init) else { return "no_port" }
        let connection = NWConnection(host: "127.0.0.1", port: port, using: .tcp)
        defer { connection.cancel() }
        let (ends, ended) = AsyncStream<String>.makeStream()
        connection.stateUpdateHandler = { state in
            // A port with nobody at it ends in `waiting`.
            switch state {
            case let .waiting(error), let .failed(error): ended.yield(Self.name(of: error))
            default: break
            }
        }
        connection.start(queue: .main)
        connection.send(content: Data(token.utf8), contentContext: .finalMessage, completion: .contentProcessed { error in
            ended.yield(error.map(Self.name) ?? "sent")
        })
        for await end in ends { return end }
        return "nothing"
    }

    private nonisolated static func name(of error: NWError) -> String {
        if case let .posix(code) = error { "posix:\(code.rawValue)" } else { "no_connection" }
    }
}
