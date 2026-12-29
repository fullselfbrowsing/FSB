import Foundation

/// One process of the runner, known by eight random hex digits. `RunTest.setUp` makes it, and its age counts from there.
struct Run: Sendable {
    let id = String(format: "%08x", UInt32.random(in: .min ... .max))
    let began = ContinuousClock.now

    static let this = Run()
}

/// The runner's own copy of every line, which outlives a lost socket (D-09): `Documents/results.jsonl` in its container.
actor Journal {
    private let file = URL(fileURLWithPath: NSHomeDirectory()).appending(path: "Documents/results.jsonl")
    private var nextNumber = 0

    /// Gives a line its number, writes it down and gives it back as it goes to the Mac.
    func keep(_ line: Line) -> (rseq: Int, json: Data) {
        let rseq = nextNumber
        nextNumber += 1
        let json = Value.object([
            "id": Value(line.id),
            "run": .text(Run.this.id),
            "rseq": Value(rseq),
            "cmd": .text(line.cmd),
            "status": .text(line.status.rawValue),
            "value": .object(line.value),
            "detail": Value(line.detail),
            "duration_ms": Value(line.durationMs),
            "evidence": .object(line.evidence),
        ]).json
        append(json + Data("\n".utf8))
        return (rseq, json)
    }

    /// A phone that cannot write still answers over the socket.
    private func append(_ data: Data) {
        do {
            if !FileManager.default.fileExists(atPath: file.path) {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data().write(to: file)
            }
            let handle = try FileHandle(forWritingTo: file)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: data)
        } catch {
            print("the journal took no line: \(Line.detail(of: error))")
        }
    }
}
