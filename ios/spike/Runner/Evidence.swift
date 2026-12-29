import Foundation
import Synchronization
import XCTest

/// What the runner says about itself with every line (D-12, D-46, D-51). The Mac adds how it was started and the cable.
enum Evidence {
    /// What only the main actor can read, from the last time it did. The socket sends evidence too, also while the main
    /// actor is busy.
    private static let recording = Mutex<Bool?>(nil)
    private static let configSource = Mutex("none")

    static func setConfigSource(_ source: String) {
        configSource.withLock { $0 = source }
    }

    /// Asks XCTest whether it records the screen.
    @MainActor
    static func readRecording() {
        let outcome = probe("XCUIDevice", "isScreenRecordingActive") { selector, method in
            unsafeBitCast(method, to: ReadFlag.self)(XCUIDevice.shared, selector)
        }
        recording.withLock { $0 = outcome.returned }
    }

    static func now() -> [String: Value] {
        let process = ProcessInfo.processInfo
        return [
            "environment": .text(isSimulator ? "simulator" : "device"),
            "model": Value(isSimulator ? process.environment["SIMULATOR_MODEL_IDENTIFIER"] : systemText("hw.machine")),
            "os_build": Value(osBuild),
            "runner_build": Value(Bundle(for: RunTest.self).object(forInfoDictionaryKey: "CFBundleVersion") as? String),
            "configuration": .text(configuration),
            "start_method": .text(process.environment["XCTestSessionIdentifier"] == nil ? "bare" : "xcodebuild"),
            "debugger": Value(isTraced),
            "process_age_s": .number(milliseconds(ContinuousClock.now - Run.this.began) / 1000),
            // The simulator would give the Mac's restart.
            "minutes_since_restart": isSimulator ? .null : Value(minutesSinceRestart),
            "screen_recording_active": Value(recording.withLock { $0 }),
            "frameworks_embedded": .flag(FileManager.default.fileExists(atPath: Bundle.main.bundlePath + "/Frameworks/XCTest.framework")),
            "config_source": .text(configSource.withLock { $0 }),
            "low_power": .flag(process.isLowPowerModeEnabled),
        ]
    }

    #if targetEnvironment(simulator)
    static let isSimulator = true
    #else
    static let isSimulator = false
    #endif

    #if DEBUG
    private static let configuration = "Debug"
    #else
    private static let configuration = "Release"
    #endif

    /// `24C64` out of "Version 27.3 (Build 24C64)". On the simulator `kern.osversion` would give the Mac's.
    private static var osBuild: String? {
        let version = ProcessInfo.processInfo.operatingSystemVersionString
        return version.firstMatch(of: /Build ([A-Za-z0-9]+)/).map { String($0.output.1) }
    }

    /// Whether a debugger is attached, or nil when the system does not say.
    private static var isTraced: Bool? {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&name, UInt32(name.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }
        return info.kp_proc.p_flag & P_TRACED != 0
    }

    private static var minutesSinceRestart: Double? {
        var restarted = timeval()
        var size = MemoryLayout<timeval>.stride
        guard sysctlbyname("kern.boottime", &restarted, &size, nil, 0) == 0, restarted.tv_sec > 0 else { return nil }
        return max(0, Date.now.timeIntervalSince1970 - Double(restarted.tv_sec)) / 60
    }

    private static func systemText(_ name: String) -> String? {
        var size = 0
        guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else { return nil }
        var bytes = [UInt8](repeating: 0, count: size)
        guard sysctlbyname(name, &bytes, &size, nil, 0) == 0 else { return nil }
        return String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
}

func milliseconds(_ duration: Duration) -> Double {
    duration / .milliseconds(1)
}
