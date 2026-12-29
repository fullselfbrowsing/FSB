import XCTest

/// What became of a private call (D-41). A method that exists can still raise.
enum Outcome<Result> {
    /// What is not there: the class, or the class and the method.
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
}

typealias ReadFlag = @convention(c) (AnyObject, Selector) -> Bool
typealias ReadObject = @convention(c) (AnyObject, Selector) -> Unmanaged<AnyObject>?
typealias WriteFlag = @convention(c) (AnyObject, Selector, Bool) -> Void

/// Looks a private method up by name and hands it to `call`, which runs where an exception cannot end the runner (D-40).
@MainActor
func probe<Result>(_ className: String, _ selectorName: String, classMethod: Bool = false, call: (Selector, IMP) -> Result) -> Outcome<Result> {
    guard let owner: AnyClass = NSClassFromString(className) else { return .missing(className) }
    let selector = NSSelectorFromString(selectorName)
    guard let method = classMethod ? class_getClassMethod(owner, selector) : class_getInstanceMethod(owner, selector) else {
        return .missing("\(className):\(selectorName)")
    }
    var result: Result?
    let exception = SpikeTry.catching { result = call(selector, method_getImplementation(method)) }
    guard let result else { return .raised(exception ?? "unknown") }
    return .returned(result)
}

/// What came of turning off XCTest's own alert handler, for `start_report`. Nil before the first app object.
@MainActor private(set) var handlerSwitch: Outcome<Void>?

/// The one place that makes an app object. XCTest answers a system alert by itself while the runner acts, which would press
/// a button nobody asked for (D-26), so its handler is off.
@MainActor
func makeApp(_ bundleID: String) -> XCUIApplication {
    let app = XCUIApplication(bundleIdentifier: bundleID)
    handlerSwitch = probe("XCUIApplication", "setDoesNotHandleUIInterruptions:") { selector, method in
        unsafeBitCast(method, to: WriteFlag.self)(app, selector, true)
    }
    return app
}
