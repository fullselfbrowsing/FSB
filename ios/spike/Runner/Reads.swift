import XCTest

/// What the runner finds out about a tree, of the fixture or of any other app. It holds numbers only, so nothing that a
/// screen says can leave the runner with a read.
struct TreeSize: Sendable {
    var nodes = 0
    /// The depth of the deepest node. The app itself has 0.
    var depth = 0
    /// The size of the tree as JSON.
    var bytes = 0
    /// What the tree would cost a model after FSB's projection. An estimate: Phase 4 writes the projection.
    var projectedTokens = 0

    @MainActor init(_ tree: any XCUIElementSnapshot) throws {
        var characters = 0
        add(tree, at: 0, &characters)
        projectedTokens = Int((Double(characters) / 4).rounded(.up))
        if let json = Self.storable(tree.dictionaryRepresentation as NSDictionary) {
            bytes = try JSONSerialization.data(withJSONObject: json).count
        }
    }

    /// Counts a node and all below it. A node with something to say costs its role, its texts and 8 characters more.
    @MainActor private mutating func add(_ node: any XCUIElementSnapshot, at depth: Int, _ characters: inout Int) {
        nodes += 1
        self.depth = max(self.depth, depth)
        let value = node.valueText
        if node.isEnabled, !node.label.isEmpty || !value.isEmpty || !node.identifier.isEmpty {
            characters += node.elementType.name.count + node.label.count + value.count + 8
        }
        for child in node.children { add(child, at: depth + 1, &characters) }
    }

    /// What JSON can hold of a tree. A frame with a number that is not finite is left out whole: writing it raises.
    private static func storable(_ value: Any) -> Any? {
        switch value {
        case let number as NSNumber:
            return number.doubleValue.isFinite ? number : nil
        case let list as NSArray:
            return list.compactMap(storable)
        case let map as NSDictionary:
            var kept: [String: Any] = [:]
            for case let (key as String, item) in map {
                if let number = item as? NSNumber, !number.doubleValue.isFinite { return nil }
                kept[key] = storable(item)
            }
            return kept
        case let text as NSString:
            return text
        default:
            return nil
        }
    }
}

private typealias ReadTree = @convention(c) (AnyObject, Selector, NSDictionary, UnsafeMutablePointer<Unmanaged<NSError>?>?) -> Unmanaged<AnyObject>?
private typealias MakeEncoding = @convention(c) (AnyObject, Selector, NSString, Double) -> Unmanaged<AnyObject>?
private typealias TakeScreenshot = @convention(c) (AnyObject, Selector, AnyObject, UInt) -> Unmanaged<AnyObject>?

extension Commander {
    // MARK: S4

    /// Reads one tree again and again, by the public call or by the private one that can stop at a depth. The sizes are
    /// those of the last read.
    func readSeries(_ args: [String: Value], times: Int) async throws -> Answer {
        let isPrivate = args.text("mode") == "private"
        let maxDepth = args["max_depth"] == nil ? nil : args.whole("max_depth")
        guard isPrivate || maxDepth == nil else { throw Answer.refused("argument:max_depth") }
        let app = try open(args.text("target"))
        var durations: [Double] = []
        var last: (any XCUIElementSnapshot)?
        for _ in 0..<times {
            try await checkStop()
            let began = ContinuousClock.now
            let tree = isPrivate ? try privateSnapshot(of: app, maxDepth: maxDepth) : try app.snapshot()
            durations.append(milliseconds(ContinuousClock.now - began))
            last = tree
        }
        guard let last, app.state == .runningForeground else { throw Answer.failed("interrupted") }
        let size = try TreeSize(last)
        return Answer(value: [
            "durations_ms": Value(durations),
            "node_count": Value(size.nodes),
            "max_depth_seen": Value(size.depth),
            "bytes": Value(size.bytes),
            "projected_tokens_estimate": Value(size.projectedTokens),
        ])
    }

    /// Brings the app of a target to the front: a screen of the fixture, or an app that `set_apps` named.
    private func open(_ target: String) throws -> XCUIApplication {
        if target.hasPrefix("fixture:") {
            try show(String(target.trimmingPrefix("fixture:")))
            return fixture
        }
        let app = try app(String(target.trimmingPrefix("app:")))
        app.activate()
        guard app.wait(for: .runningForeground, timeout: 5) else { throw Answer.failed("app_not_opened") }
        return app
    }

    /// The bounded read. Its bounds are the four keys of `-[XCAXClient_iOS defaultParameters]`.
    private func privateSnapshot(of app: XCUIApplication, maxDepth: Int?) throws -> any XCUIElementSnapshot {
        let bounds = maxDepth.map { ["maxDepth": $0] } ?? [:]
        var fault: Unmanaged<NSError>?
        let read = probe("XCUIElement", "snapshotWithParameters:error:") { selector, method in
            unsafeBitCast(method, to: ReadTree.self)(app, selector, bounds as NSDictionary, &fault)?.takeUnretainedValue()
        }
        guard let tree = try read.get() as? any XCUIElementSnapshot else {
            throw fault?.takeUnretainedValue() ?? Answer.failed("no_tree")
        }
        return tree
    }

    // MARK: S9

    /// Takes and encodes the picture of the fixture's screen again and again, and lets each go at once.
    func screenshotCost(times: Int, encoding: String) async throws -> Answer {
        guard let openScreen, fixture.state == .runningForeground else { throw Answer.failed("not_in_front") }
        var durations: [Double] = []
        var bytes: [Double] = []
        for _ in 0..<times {
            try await checkStop()
            let began = ContinuousClock.now
            let picture = XCUIScreen.main.screenshot()
            let data = encoding == "png" ? picture.pngRepresentation : picture.image.jpegData(compressionQuality: 0.6)
            durations.append(milliseconds(ContinuousClock.now - began))
            bytes.append(Double(data?.count ?? 0))
        }
        let began = ContinuousClock.now
        let encoded = encodedScreenshot(as: encoding)
        let encodedMs = milliseconds(ContinuousClock.now - began)
        return Answer(
            value: [
                "screen": .text(openScreen),
                "durations_ms": Value(durations),
                "bytes": Value(bytes),
                "encoded_call": .text(encoded.word),
                "encoded_ms": encoded.word == "returned" ? .number(encodedMs) : .null,
            ],
            detail: encoded.trouble
        )
    }

    /// The private call that lets the system encode the picture.
    private func encodedScreenshot(as encoding: String) -> Outcome<AnyObject?> {
        let made = probe("XCTImageEncoding", "initWithUniformTypeIdentifier:compressionQuality:") { selector, method in
            allocated("XCTImageEncoding").flatMap {
                unsafeBitCast(method, to: MakeEncoding.self)($0, selector, "public.\(encoding)" as NSString, encoding == "png" ? 1 : 0.6)?.takeRetainedValue()
            }
        }
        guard case let .returned(wanted?) = made else { return made }
        return probe("XCUIScreen", "screenshotWithEncoding:options:") { selector, method in
            unsafeBitCast(method, to: TakeScreenshot.self)(XCUIScreen.main, selector, wanted, 0)?.takeUnretainedValue()
        }
    }
}

extension XCUIElementAttributes {
    /// The value as text, or nothing. A switch has a number.
    var valueText: String {
        value.map { "\($0)" } ?? ""
    }
}

extension XCUIElement.ElementType {
    /// The names of XCUIElementTypes.h, in the order of their numbers.
    private static let names = [
        "any", "other", "application", "group", "window", "sheet", "drawer", "alert", "dialog", "button", "radioButton", "radioGroup",
        "checkBox", "disclosureTriangle", "popUpButton", "comboBox", "menuButton", "toolbarButton", "popover", "keyboard", "key",
        "navigationBar", "tabBar", "tabGroup", "toolbar", "statusBar", "table", "tableRow", "tableColumn", "outline", "outlineRow",
        "browser", "collectionView", "slider", "pageIndicator", "progressIndicator", "activityIndicator", "segmentedControl", "picker",
        "pickerWheel", "switch", "toggle", "link", "image", "icon", "searchField", "scrollView", "scrollBar", "staticText", "textField",
        "secureTextField", "datePicker", "textView", "menu", "menuItem", "menuBar", "menuBarItem", "map", "webView", "incrementArrow",
        "decrementArrow", "timeline", "ratingIndicator", "valueIndicator", "splitGroup", "splitter", "relevanceIndicator", "colorWell",
        "helpTag", "matte", "dockItem", "ruler", "rulerMarker", "grid", "levelIndicator", "cell", "layoutArea", "layoutItem", "handle",
        "stepper", "tab", "touchBar", "statusItem",
    ]

    var name: String {
        Int(exactly: rawValue).flatMap { Self.names.indices.contains($0) ? Self.names[$0] : nil } ?? "unknown"
    }
}
