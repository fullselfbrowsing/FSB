import Foundation

/// One process of the runner, known by eight random hex digits. `RunTest.setUp` makes it, and its age counts from there.
struct Run: Sendable {
    let id = String(format: "%08x", UInt32.random(in: .min ... .max))
    let began = ContinuousClock.now

    static let this = Run()
}

private let newline = Data("\n".utf8)

/// The runner's own copy of every line, which outlives a lost socket (D-09): `Documents/results.jsonl` in its container.
actor Journal {
    private let file = URL(fileURLWithPath: NSHomeDirectory()).appending(path: "Documents/results.jsonl")
    private var nextNumber = 0
    /// Lines that the disk has not taken yet.
    private var unwritten: [Data] = []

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
        unwritten.append(json + newline)
        flush()
        return (rseq, json)
    }

    /// A phone that cannot write still answers over the socket, and tries again with its next line.
    private func flush() {
        do {
            while let line = unwritten.first {
                try append(line)
                unwritten.removeFirst()
            }
        } catch {
            print("the journal took no line: \(Line.detail(of: error))")
        }
    }

    private func append(_ line: Data) throws {
        if !FileManager.default.fileExists(atPath: file.path) {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data().write(to: file)
        }
        let handle = try FileHandle(forUpdating: file)
        defer { try? handle.close() }
        let end = try handle.seekToEnd()
        // A full disk or a sudden end can cut a line short. The next one must not hang on it.
        if end > 0 {
            try handle.seek(toOffset: end - 1)
            if try handle.read(upToCount: 1) != newline { try handle.write(contentsOf: newline) }
        }
        try handle.write(contentsOf: line)
    }
}
