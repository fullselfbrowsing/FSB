//
//  MicFrames.swift
//  FSB — shared by the container app and the Safari web extension target.
//
//  What the microphone hears, cut into frames for the extension: 20 ms each,
//  16 kHz, one channel, 16-bit little-endian. MicCapture fills a
//  MicFrameBuffer, and the extension's worker reads it over native messages a
//  few frames at a time ("micPoll", extension/utils/native-mic.js).
//
//  Nothing here touches the microphone, so safari/Tests/MicFrames drives it
//  from a command-line process (tests/safari-native-mic-frames.test.js).
//

import Foundation

/// A bounded run of whole frames, numbered from 1. A reader that falls more
/// than `capacity` frames behind loses the oldest, and is told how many.
struct MicFrameBuffer {
    static let sampleRate = 16_000
    static let frameSamples = 320
    static let frameBytes = frameSamples * 2

    /// What one read returns: the frames' bytes in order, the number of the
    /// last one (the reader's next `after`), and how many it missed before them.
    struct Read {
        let seq: Int
        let pcm: Data
        let skipped: Int
    }

    let capacity: Int
    /// The number of the newest whole frame; 0 before the first.
    private(set) var lastSeq = 0
    private var frames: [Data] = []
    private var partial = Data()

    init(capacity: Int = 250) {
        self.capacity = max(1, capacity)
    }

    /// Adds 16-bit samples as bytes. Returns how many frames they completed.
    @discardableResult
    mutating func append(_ pcm: Data) -> Int {
        guard !pcm.isEmpty else { return 0 }
        partial.append(pcm)
        var made = 0
        while partial.count >= Self.frameBytes {
            frames.append(Data(partial.prefix(Self.frameBytes)))
            partial = Data(partial.dropFirst(Self.frameBytes))
            lastSeq += 1
            made += 1
        }
        if frames.count > capacity {
            frames.removeFirst(frames.count - capacity)
        }
        return made
    }

    /// The frames after number `after`, oldest first, `limit` at most.
    func read(after: Int, limit: Int) -> Read {
        // A reader that is ahead of the buffer belongs to another run of it.
        let have = min(max(after, 0), lastSeq)
        let oldest = lastSeq - frames.count + 1
        let from = max(have + 1, oldest)
        let count = max(0, min(limit, lastSeq - from + 1))
        guard count > 0 else { return Read(seq: have, pcm: Data(), skipped: 0) }
        var pcm = Data(capacity: count * Self.frameBytes)
        for index in 0..<count {
            pcm.append(frames[from - oldest + index])
        }
        return Read(seq: from + count - 1, pcm: pcm, skipped: from - (have + 1))
    }
}

/// How loud a piece of sound is, for a level meter: 0 for silence and for
/// anything below -60 dBFS, 1 for full scale, even steps of decibels between.
/// extension/utils/native-mic.js computes the same for the Control Panel.
enum MicLevel {
    static let floorDb = -60.0

    static func of(pcm: Data) -> Double {
        let count = pcm.count / 2
        guard count > 0 else { return 0 }
        var sum = 0.0
        pcm.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            for index in 0..<count {
                let sample = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: index * 2, as: Int16.self))
                let value = Double(sample) / 32768.0
                sum += value * value
            }
        }
        let rms = (sum / Double(count)).squareRoot()
        guard rms > 0 else { return 0 }
        let db = 20 * log10(rms)
        return min(1, max(0, (db - floorDb) / -floorDb))
    }
}

/// When to close a microphone nobody reads any more. The worker asks for
/// frames several times a second while it listens; a worker that Safari
/// unloaded, or an extension that was switched off, stops asking.
struct MicIdleRule {
    static let limit: TimeInterval = 5

    private(set) var lastAsked: Date

    init(now: Date) {
        lastAsked = now
    }

    mutating func asked(now: Date) {
        lastAsked = now
    }

    func expired(now: Date) -> Bool {
        now.timeIntervalSince(lastAsked) > Self.limit
    }
}
