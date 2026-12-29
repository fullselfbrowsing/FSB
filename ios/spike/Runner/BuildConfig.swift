import Foundation

/// Where the harness is, and how each side knows the other.
struct BuildConfig: Sendable {
    let host: String
    let port: UInt16
    /// The SHA-256 of the harness's certificate, in base64url.
    let pin: String
    let token: String
    /// `environment` or `generated`.
    let source: String

    /// A start from Xcode passes the values in its environment. A start from the icon has none, so they are in the
    /// class that `run.mjs prepare` writes (D-48). It is found by name, and the project builds without it.
    static func load() -> BuildConfig? {
        let environment = ProcessInfo.processInfo.environment
        if let config = BuildConfig(source: "environment", value: { environment["SPIKE_\($0.uppercased())"] }) { return config }
        let written = generated()
        return BuildConfig(source: "generated", value: { (written[$0] as? CustomStringConvertible)?.description })
    }

    private init?(source: String, value: (String) -> String?) {
        guard let host = value("host"), let port = value("port").flatMap(UInt16.init), let pin = value("pin"),
              let token = value("token") else { return nil }
        self.init(host: host, port: port, pin: pin, token: token, source: source)
    }

    private init(host: String, port: UInt16, pin: String, token: String, source: String) {
        self.host = host
        self.port = port
        self.pin = pin
        self.token = token
        self.source = source
    }

    private static func generated() -> NSDictionary {
        var values: NSDictionary?
        _ = SpikeTry.catching {
            let found = NSClassFromString("SpikeBuildConfig") as? NSObject.Type
            values = found?.perform(NSSelectorFromString("values"))?.takeUnretainedValue() as? NSDictionary
        }
        return values ?? [:]
    }
}
