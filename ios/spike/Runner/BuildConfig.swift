import Foundation

/// Where the harness is, and how each side knows the other.
struct BuildConfig: Sendable {
    let host: String
    let port: UInt16
    /// Where the harness serves its two pages, on the same address.
    let pagesPort: UInt16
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
        guard let host = value("host"), let port = value("port").flatMap(UInt16.init),
              let pagesPort = value("pages_port").flatMap(UInt16.init), let pin = value("pin"), let token = value("token") else { return nil }
        self.host = host
        self.port = port
        self.pagesPort = pagesPort
        self.pin = pin
        self.token = token
        self.source = source
    }

    /// An address on the harness's Mac. The runner makes every address from these values and takes none from the socket.
    func url(_ scheme: String, port: UInt16, path: String) -> URL? {
        var address = URLComponents()
        address.scheme = scheme
        address.host = host.contains(":") ? "[\(host)]" : host
        address.port = Int(port)
        address.path = path
        return address.url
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
