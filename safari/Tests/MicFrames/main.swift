//
//  safari/Tests/MicFrames/main.swift
//
//  Drives the shipped frame buffer, idle rule and level meter of voice input
//  (Shared/MicFrames.swift) from a command-line process: no microphone and no
//  Safari. Built and run by tests/safari-native-mic-frames.test.js, which
//  checks the JSON this prints.
//

import Foundation

/// One frame whose every sample is `value`, so a frame is told from the next.
func frame(_ value: Int16) -> Data {
    var data = Data(capacity: MicFrameBuffer.frameBytes)
    for _ in 0..<MicFrameBuffer.frameSamples {
        withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    return data
}

/// The first sample of each frame in a reply.
func marks(_ pcm: Data) -> [Int] {
    stride(from: 0, to: pcm.count, by: MicFrameBuffer.frameBytes).map { offset in
        Int(Int16(littleEndian: pcm.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: offset, as: Int16.self) }))
    }
}

func describe(_ read: MicFrameBuffer.Read) -> [String: Any] {
    ["seq": read.seq, "skipped": read.skipped, "bytes": read.pcm.count, "marks": marks(read.pcm)]
}

var report: [String: Any] = [:]
report["sampleRate"] = MicFrameBuffer.sampleRate
report["frameSamples"] = MicFrameBuffer.frameSamples
report["frameBytes"] = MicFrameBuffer.frameBytes

// 1. Whole frames only: what does not fill a frame waits for more.
var buffer = MicFrameBuffer()
report["emptyRead"] = describe(buffer.read(after: 0, limit: 50))
report["madeByOneFrame"] = buffer.append(frame(1))
let twoAndABit = frame(2) + frame(3) + frame(4).prefix(100)
report["madeByTwoAndABit"] = buffer.append(twoAndABit)
report["seqBeforeTheRest"] = buffer.lastSeq
report["madeByTheRest"] = buffer.append(frame(4).dropFirst(100))
report["madeByNothing"] = buffer.append(Data())
report["seqAfterFour"] = buffer.lastSeq

// 2. Reads: in order, from where the reader is, a limit at most.
report["readAll"] = describe(buffer.read(after: 0, limit: 50))
report["readTwo"] = describe(buffer.read(after: 0, limit: 2))
report["readOn"] = describe(buffer.read(after: 2, limit: 50))
report["readNothingNew"] = describe(buffer.read(after: 4, limit: 50))
report["readAhead"] = describe(buffer.read(after: 99, limit: 50))
report["readNegative"] = describe(buffer.read(after: -7, limit: 1))
report["readNoLimit"] = describe(buffer.read(after: 0, limit: 0))

// 3. A slow reader loses the oldest frames and is told how many.
var small = MicFrameBuffer(capacity: 5)
for value in 1...8 { small.append(frame(Int16(value))) }
report["overflowFromStart"] = describe(small.read(after: 0, limit: 50))
report["overflowFromThree"] = describe(small.read(after: 3, limit: 2))
report["overflowKeptUp"] = describe(small.read(after: 6, limit: 50))

// 4. The idle rule: five seconds without a question close the microphone.
let start = Date(timeIntervalSince1970: 1_000)
var idle = MicIdleRule(now: start)
report["idleLimit"] = MicIdleRule.limit
report["idleAtLimit"] = idle.expired(now: start.addingTimeInterval(5))
report["idlePastLimit"] = idle.expired(now: start.addingTimeInterval(5.1))
idle.asked(now: start.addingTimeInterval(4))
report["idleAfterAsking"] = idle.expired(now: start.addingTimeInterval(8.9))
report["idleAfterAskingLate"] = idle.expired(now: start.addingTimeInterval(9.1))

// 5. The level meter: decibels from -60 dBFS (0) to full scale (1).
func tone(amplitude: Double) -> Data {
    var data = Data(capacity: 3200)
    for index in 0..<1600 {
        let value = Int16((amplitude * 32767 * sin(2 * Double.pi * 440 * Double(index) / 16_000)).rounded())
        withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    return data
}
report["levelEmpty"] = MicLevel.of(pcm: Data())
report["levelSilence"] = MicLevel.of(pcm: frame(0))
report["levelFullScale"] = MicLevel.of(pcm: frame(Int16.min))
// A sine's RMS is its amplitude over the square root of two.
report["levelMinus20"] = MicLevel.of(pcm: tone(amplitude: 0.1 * 2.0.squareRoot()))
report["levelMinus40"] = MicLevel.of(pcm: tone(amplitude: 0.01 * 2.0.squareRoot()))
report["levelBelowFloor"] = MicLevel.of(pcm: frame(8))
report["levelOddBytes"] = MicLevel.of(pcm: frame(Int16.min) + Data([7]))

let json = try! JSONSerialization.data(withJSONObject: report, options: [.sortedKeys])
print(String(data: json, encoding: .utf8)!)
