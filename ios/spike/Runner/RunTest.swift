import XCTest

final class RunTest: XCTestCase {
    override class func setUp() {
        super.setUp()
        // XCTest records the screen of every test. Both defaults are read before the test starts (D-46).
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenRecordings")
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenshots")
    }

    @MainActor
    func testRun() async throws {
        let fixture = XCUIApplication(bundleIdentifier: try Self.fixtureBundleID())
        fixture.launch()
        fixture.buttons["tapButton"].tap()
    }

    /// The runner has no target application, so the fixture is found by its bundle id: the runner's without `.runner`.
    /// The prefix is a build setting that the owner may change (O9).
    private static func fixtureBundleID() throws -> String {
        let own = try XCTUnwrap(Bundle(for: RunTest.self).bundleIdentifier)
        let suffix = ".runner"
        guard own.hasSuffix(suffix) else { throw WrongBundleID() }
        return String(own.dropLast(suffix.count))
    }
}

struct WrongBundleID: Error {}
