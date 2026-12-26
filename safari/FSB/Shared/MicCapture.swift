//
//  MicCapture.swift
//  FSB — shared by the container app and the Safari web extension target.
//
//  The Mac's microphone for voice input in Safari.
//
//  Chrome hears the microphone in a hidden extension page. Safari has no such
//  page, starts a microphone only on a page that is in front, and forgets the
//  grant minutes after it goes quiet. So in Safari the microphone is native:
//  this class opens it and the extension's worker reads what it hears over
//  native messages (extension/utils/native-mic.js):
//
//    micStatus  what macOS says about the microphone, and whether it is open
//    micStart   opens it (macOS asks the user the first time) and names a session
//    micPoll    the frames after the last one the worker has; waits a moment
//               until enough of them are there, so the worker asks about ten
//               times a second and not once a frame
//    micStop    closes it
//    micSettings  opens System Settings at the microphone's list (the handler)
//
//  The sound is 16 kHz, one channel, 16-bit, in frames of 20 ms
//  (MicFrameBuffer), with Apple's voice processing (echo and noise) where the
//  Mac offers it and as the microphone gives it otherwise.
//
//  Privacy. The microphone is open only between micStart and micStop. If the
//  worker stops asking for frames for five seconds (MicIdleRule), it closes by
//  itself. Nothing is written to disk and nothing is logged about the sound.
//  macOS shows its orange dot for as long as it is open.
//

import AVFoundation
import os.log

final class MicCapture {

    static let shared = MicCapture()

    private static let framesPerReply = 50      // one second, about 43 KB as base64
    private static let longestWaitMs = 1000

    /// What macOS says about this process and the microphone.
    static func permission() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "undetermined"
        @unknown default: return "undetermined"
        }
    }

    /// The microphone's list in System Settings, where the user turns FSB on
    /// after a no. Both the app's window and the extension open it.
    static let settingsURL = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")

    /// Which of FSB's two processes this is: Safari's helper, or the app.
    static let host: String = Bundle.main.bundleURL.pathExtension == "appex" ? "helper" : "app"

    private struct Waiter {
        let id: Int
        let after: Int
        let want: Int
        let reply: ([String: Any]) -> Void
    }

    private let queue = DispatchQueue(label: "com.fullselfbrowsing.fsb.mic")
    private var engine: AVAudioEngine?
    private var session: String?
    private var processing = "none"
    private var startedAt = Date.distantPast
    private var restarts: [Date] = []
    private var buffer = MicFrameBuffer()
    private var idle = MicIdleRule(now: Date())
    private var idleTimer: DispatchSourceTimer?
    private var changeObserver: NSObjectProtocol?
    private var waiters: [Waiter] = []
    private var nextWaiter = 1
    private var endings: [(session: String, reason: String)] = []

    // MARK: - messages

    func status(_ reply: @escaping ([String: Any]) -> Void) {
        queue.async {
            reply(["v": 1, "t": "micStatus", "ok": true,
                   "permission": Self.permission(),
                   "listening": self.engine != nil,
                   "processing": self.processing,
                   "host": Self.host])
        }
    }

    /// Opens the microphone. macOS asks the user the first time; the reply
    /// waits for the answer.
    func start(_ reply: @escaping ([String: Any]) -> Void) {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            queue.async { reply(self.open()) }
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { granted in
                self.queue.async { reply(granted ? self.open() : Self.refused("denied")) }
            }
        case .restricted:
            reply(Self.refused("restricted"))
        default:
            reply(Self.refused("denied"))
        }
    }

    /// The frames after number `after`. With fewer than `minFrames` of them it
    /// waits for more, `waitMs` at most, and then gives what there is, so the
    /// worker need not ask in a tight loop.
    func poll(session: String, after: Int, waitMs: Int, minFrames: Int, _ reply: @escaping ([String: Any]) -> Void) {
        queue.async {
            guard session == self.session else {
                reply(Self.ended(self.ending(of: session)))
                return
            }
            self.idle.asked(now: Date())
            let want = max(1, min(minFrames, Self.framesPerReply))
            if waitMs <= 0 || self.buffer.lastSeq - after >= want {
                reply(Self.frames(session, self.buffer.read(after: after, limit: Self.framesPerReply)))
                return
            }
            let id = self.nextWaiter
            self.nextWaiter += 1
            self.waiters.append(Waiter(id: id, after: after, want: want, reply: reply))
            let wait = min(waitMs, Self.longestWaitMs)
            self.queue.asyncAfter(deadline: .now() + .milliseconds(wait)) {
                // Gone already when the frames came, or the microphone closed.
                guard let index = self.waiters.firstIndex(where: { $0.id == id }) else { return }
                let waiter = self.waiters.remove(at: index)
                waiter.reply(Self.frames(session, self.buffer.read(after: after, limit: Self.framesPerReply)))
            }
        }
    }

    func stop(session: String) {
        queue.async {
            if session == self.session { self.close(reason: "stopped") }
        }
    }

    // MARK: - the microphone

    /// On the queue. One listener at a time: a new start ends the one before.
    private func open() -> [String: Any] {
        close(reason: "replaced")
        if let failure = startEngine() {
            os_log(.default, "FSB mic: did not open (%{public}@)", failure)
            return Self.refused(failure)
        }
        let session = UUID().uuidString
        self.session = session
        buffer = MicFrameBuffer()
        idle = MicIdleRule(now: Date())
        restarts = []
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 1, repeating: 1)
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            if self.idle.expired(now: Date()) { self.close(reason: "idle") }
        }
        timer.resume()
        idleTimer = timer
        os_log(.default, "FSB mic: open (%{public}@, %{public}@)", Self.host, processing)
        return ["v": 1, "t": "micStarted", "ok": true, "session": session,
                "sampleRate": MicFrameBuffer.sampleRate, "frame": MicFrameBuffer.frameSamples,
                "processing": processing, "host": Self.host]
    }

    /// On the queue. With Apple's voice processing where the Mac offers it,
    /// and as the microphone gives it otherwise. Returns why neither started,
    /// or nil when one runs.
    private func startEngine() -> String? {
        guard tryOpen(voice: true) != nil else { return nil }
        return tryOpen(voice: false)
    }

    /// On the queue.
    private func stopEngine() {
        guard let engine else { return }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        self.engine = nil
        processing = "none"
        if let changeObserver { NotificationCenter.default.removeObserver(changeObserver) }
        changeObserver = nil
    }

    /// On the queue. The Mac's sound input changed under a running engine
    /// (another microphone was chosen, headphones came or went), which stops
    /// the engine. The listener goes on with the new input where it can. An
    /// input that keeps changing ends it, and the extension says so.
    private func inputChanged(under old: AVAudioEngine) {
        guard engine === old, session != nil else { return }
        let now = Date()
        restarts = restarts.filter { now.timeIntervalSince($0) < 5 }
        // A change right after a start with voice processing is its own doing
        // on some Macs: the next try goes without it, so the two cannot loop.
        let plainOnly = processing == "voice" && now.timeIntervalSince(startedAt) < 2
        stopEngine()
        guard restarts.count < 3, (plainOnly ? tryOpen(voice: false) : startEngine()) == nil else {
            close(reason: "device_changed")
            return
        }
        restarts.append(now)
        os_log(.default, "FSB mic: input changed, listening on (%{public}@)", processing)
    }

    /// Starts an engine with or without Apple's voice processing. Returns why
    /// it could not, or nil when it runs.
    private func tryOpen(voice: Bool) -> String? {
        let engine = AVAudioEngine()
        let input = engine.inputNode
        if voice {
            do { try input.setVoiceProcessingEnabled(true) } catch { return "voice_processing" }
            if #available(macOS 14.0, *) {
                // Other sound on the Mac stays as loud as the system allows.
                input.voiceProcessingOtherAudioDuckingConfiguration =
                    AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
            }
        }
        // A tap with a format the node cannot give raises an exception Swift
        // cannot catch, so the node's own format is checked and used as it is.
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return "no_input" }
        guard format.commonFormat == .pcmFormatFloat32, !format.isInterleaved,
              let monoIn = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate,
                                         channels: 1, interleaved: false),
              let monoOut = AVAudioFormat(commonFormat: .pcmFormatInt16,
                                          sampleRate: Double(MicFrameBuffer.sampleRate),
                                          channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: monoIn, to: monoOut)
        else { return "format" }

        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak engine] pcm, _ in
            guard let self, let engine,
                  let heard = Self.resample(pcm, monoIn: monoIn, monoOut: monoOut, converter: converter)
            else { return }
            self.queue.async { self.take(heard, from: engine) }
        }
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            return voice ? "voice_processing" : "start_failed"
        }
        self.engine = engine
        processing = voice ? "voice" : "plain"
        startedAt = Date()
        changeObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
        ) { [weak self, weak engine] _ in
            guard let self, let engine else { return }
            self.queue.async { self.inputChanged(under: engine) }
        }
        return nil
    }

    /// The first channel of what the microphone gave, at 16 kHz and 16 bits.
    private static func resample(_ pcm: AVAudioPCMBuffer, monoIn: AVAudioFormat, monoOut: AVAudioFormat,
                                 converter: AVAudioConverter) -> Data? {
        guard pcm.frameLength > 0, let channels = pcm.floatChannelData,
              let mono = AVAudioPCMBuffer(pcmFormat: monoIn, frameCapacity: pcm.frameLength),
              let monoData = mono.floatChannelData
        else { return nil }
        mono.frameLength = pcm.frameLength
        memcpy(monoData[0], channels[0], Int(pcm.frameLength) * MemoryLayout<Float>.size)

        let ratio = monoOut.sampleRate / monoIn.sampleRate
        let capacity = AVAudioFrameCount(Double(pcm.frameLength) * ratio) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: monoOut, frameCapacity: capacity) else { return nil }
        var fed = false
        var failure: NSError?
        converter.convert(to: out, error: &failure) { _, status in
            if fed {
                status.pointee = .noDataNow
                return nil
            }
            fed = true
            status.pointee = .haveData
            return mono
        }
        guard failure == nil, out.frameLength > 0, let samples = out.int16ChannelData else { return nil }
        return Data(bytes: samples[0], count: Int(out.frameLength) * 2)
    }

    /// On the queue.
    private func take(_ pcm: Data, from engine: AVAudioEngine) {
        guard self.engine === engine, let session else { return }
        guard buffer.append(pcm) > 0, !waiters.isEmpty else { return }
        let ready = waiters.filter { buffer.lastSeq - $0.after >= $0.want }
        guard !ready.isEmpty else { return }
        waiters.removeAll { buffer.lastSeq - $0.after >= $0.want }
        for waiter in ready {
            waiter.reply(Self.frames(session, buffer.read(after: waiter.after, limit: Self.framesPerReply)))
        }
    }

    /// On the queue. Closes the microphone and tells whoever waits for frames.
    private func close(reason: String) {
        guard let session else { return }
        stopEngine()
        idleTimer?.cancel()
        idleTimer = nil
        endings.append((session, reason))
        if endings.count > 8 { endings.removeFirst(endings.count - 8) }
        self.session = nil
        let waiting = waiters
        waiters.removeAll()
        for waiter in waiting { waiter.reply(Self.ended(reason)) }
        os_log(.default, "FSB mic: closed (%{public}@)", reason)
    }

    private func ending(of session: String) -> String {
        endings.last(where: { $0.session == session })?.reason ?? "unknown_session"
    }

    // MARK: - replies

    private static func frames(_ session: String, _ read: MicFrameBuffer.Read) -> [String: Any] {
        ["v": 1, "t": "micFrames", "ok": true, "session": session, "seq": read.seq,
         "skipped": read.skipped, "pcm": read.pcm.base64EncodedString()]
    }

    private static func ended(_ reason: String) -> [String: Any] {
        ["v": 1, "t": "micEnded", "ok": false, "reason": reason]
    }

    private static func refused(_ reason: String) -> [String: Any] {
        ["v": 1, "t": "micRefused", "ok": false, "reason": reason, "permission": permission(), "host": host]
    }
}
