import XCTest

/// What became of a private call (D-41). A method that exists can still raise.
enum Outcome<Result> {
    /// The name of what is not there: the class, or its method.
    case missing(String)
    /// The name of the exception.
    case raised(String)
    case returned(Result)

    var returned: Result? {
        if case let .returned(result) = self { result } else { nil }
    }

    /// One word for a line's `detail`, or nil when the call went well.
    var trouble: String? {
        switch self {
        case let .missing(name): "missing:\(name)"
        case let .raised(exception): "raised:\(exception)"
        case .returned: nil
        }
    }

    /// What the call gave. A command that is about the call alone ends with this answer when it did not go well.
    func get() throws(Answer) -> Result {
        switch self {
        case let .missing(name): throw Answer(status: .probe_missing, detail: name)
        case let .raised(exception): throw Answer(status: .probe_raised, detail: exception)
        case let .returned(result): result
        }
    }
}

extension Outcome {
    /// The outcome in one word, for a line that has another answer beside it.
    var word: String {
        switch self {
        case .missing: "missing"
        case .raised: "raised"
        case .returned: "returned"
        }
    }
}

extension Outcome where Result == AnyObject? {
    /// The same for a call that returns an object, and can still give nothing.
    var word: String {
        switch self {
        case .missing: "missing"
        case .raised: "raised"
        case let .returned(result): result == nil ? "nothing" : "returned"
        }
    }
}

typealias PlainCall = @convention(c) (AnyObject, Selector) -> Void
typealias ReadFlag = @convention(c) (AnyObject, Selector) -> Bool
typealias ReadObject = @convention(c) (AnyObject, Selector) -> Unmanaged<AnyObject>?
typealias WriteFlag = @convention(c) (AnyObject, Selector, Bool) -> Void

/// Looks a private method up by name and hands it to `call`, which runs where an exception cannot end the runner (D-40).
@MainActor
func probe<Result>(_ className: String, _ selectorName: String, classMethod: Bool = false, call: (Selector, IMP) -> Result) -> Outcome<Result> {
    guard let owner: AnyClass = NSClassFromString(className) else { return .missing(className) }
    let selector = NSSelectorFromString(selectorName)
    guard let method = classMethod ? class_getClassMethod(owner, selector) : class_getInstanceMethod(owner, selector) else {
        return .missing(selectorName)
    }
    var result: Result?
    let exception = SpikeTry.catching { result = call(selector, method_getImplementation(method)) }
    guard let result else { return .raised(exception ?? "unknown") }
    return .returned(result)
}

/// A private method that is there and not called yet. Whoever calls it does so inside `SpikeTry.catching`.
@MainActor
func find(_ className: String, _ selectorName: String) throws(Answer) -> (selector: Selector, method: IMP) {
    try probe(className, selectorName) { ($0, $1) }.get()
}

/// An object of a private class for one of its `init` methods, which takes it over.
func allocated(_ className: String) -> AnyObject? {
    (NSClassFromString(className) as? NSObject.Type)?.perform(NSSelectorFromString("alloc"))?.takeUnretainedValue()
}

/// The class of XCTest's session with the test daemon, through which every one of its calls goes.
let daemonSession = "XCTRunnerDaemonSession"

@MainActor
func sharedSession() -> Outcome<AnyObject?> {
    probe(daemonSession, "sharedSession", classMethod: true) { selector, method in
        NSClassFromString(daemonSession).flatMap { unsafeBitCast(method, to: ReadObject.self)($0, selector)?.takeUnretainedValue() }
    }
}

/// What came of turning off XCTest's own alert handler, for `start_report`. Nil before the first app object.
@MainActor private(set) var handlerSwitch: Outcome<Void>?

/// How many app objects this process has made. XCTest keeps something of each, so every further one costs more (S16).
@MainActor private(set) var appsMade = 0

/// The one place that makes an app object. XCTest answers a system alert by itself while the runner acts, which would press
/// a button nobody asked for (D-26), so its handler is off. Only `interruption_auto_press` leaves it on, to see what it does.
@MainActor
func makeApp(_ bundleID: String, answersAlerts: Bool = false) -> XCUIApplication {
    appsMade += 1
    let app = XCUIApplication(bundleIdentifier: bundleID)
    if !answersAlerts { handlerSwitch = turnHandlerOff(of: app) }
    return app
}

@MainActor
func turnHandlerOff(of app: XCUIApplication) -> Outcome<Void> {
    probe("XCUIApplication", "setDoesNotHandleUIInterruptions:") { selector, method in
        unsafeBitCast(method, to: WriteFlag.self)(app, selector, true)
    }
}
