import CryptoKit
import XCTest

/// What the runner finds out about a tree, of the fixture or of any other app. It holds numbers only, so nothing that a
/// screen says can leave the runner with a read.
struct TreeSize: Sendable {
    var nodes = 0
    /// The depth of the deepest node. The app itself has 0.
    var depth = 0
    /// The size of the tree as JSON, or nil for a tree that JSON cannot hold.
    var bytes: Int?
    /// What the tree would cost a model after FSB's projection. An estimate: Phase 4 writes the projection.
    var projectedTokens = 0

    @MainActor init(_ tree: any XCUIElementSnapshot) {
        var characters = 0
        add(tree, at: 0, &characters)
        projectedTokens = Int((Double(characters) / 4).rounded(.up))
        // The size is a side figure. A tree that has none must not cost the times of its reads.
        if let json = Self.storable(tree.dictionaryRepresentation as NSDictionary) {
            bytes = try? JSONSerialization.data(withJSONObject: json).count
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

    /// What JSON can hold of a tree. A frame with a number that is not finite is left out whole: writing it raises. Half an
    /// emoji, which an app leaves when it cuts a text by UTF-16 units, becomes the sign for a character that is missing.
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
            return String(decoding: (text as String).utf16, as: UTF16.self)
        default:
            return nil
        }
    }
}

/// What a tree holds inside its web views, again in numbers only.
private struct WebContent {
    /// The page that both known pages begin with: the one in the fixture's web view and the one in Safari.
    private static let heading = "Spike page A"
    private static let link = "Spike link B"

    var webViews = 0
    var links = 0
    var textFields = 0
    var staticTexts = 0
    var hasHeading = false
    var hasLink = false

    var isThere: Bool { links + textFields + staticTexts > 0 }

    init() {}

    @MainActor init(_ tree: any XCUIElementSnapshot) {
        add(tree, isInside: false)
    }

    @MainActor private mutating func add(_ node: any XCUIElementSnapshot, isInside: Bool) {
        let isWebView = node.elementType == .webView
        if isWebView { webViews += 1 }
        if isInside {
            switch node.elementType {
            case .link:
                links += 1
                if node.label == Self.link { hasLink = true }
            case .textField, .secureTextField, .searchField, .textView:
                textFields += 1
            case .staticText:
                staticTexts += 1
                if node.label == Self.heading { hasHeading = true }
            default:
                break
            }
        }
        for child in node.children { add(child, isInside: isInside || isWebView) }
    }
}

/// A row of the fixture's recycled list, as one read found it.
private struct FoundRow {
    /// Element type, identifier, label and value. No frame: a row that scrolled is still the same row.
    let inputs: String
    /// The nodes of the whole tree, which stay few because the list keeps no row that is far away.
    let nodes: Int

    @MainActor init(_ row: any XCUIElementSnapshot, in tree: any XCUIElementSnapshot) {
        inputs = [row.elementType.name, row.identifier, row.label, row.valueText].joined(separator: "|")
        nodes = TreeSize(tree).nodes
    }

    /// The first 16 hex digits of the SHA-256 of the inputs. `key.mjs` computes the same.
    var key: String {
        SHA256.hash(data: Data(inputs.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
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
        let app = try await open(args.text("target"))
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
        let size = TreeSize(last)
        return Answer(value: [
            "durations_ms": Value(durations),
            "node_count": Value(size.nodes),
            "max_depth_seen": Value(size.depth),
            "bytes": Value(size.bytes),
            "projected_tokens_estimate": Value(size.projectedTokens),
        ])
    }

    /// Brings the app of a target to the front: a screen of the fixture, or an app that `set_apps` named.
    private func open(_ target: String) async throws -> XCUIApplication {
        if target.hasPrefix("fixture:") {
            try await show(String(target.trimmingPrefix("fixture:")))
            return fixture
        }
        let named = try named(String(target.trimmingPrefix("app:")))
        try await requireInstalled(named)
        named.app.activate()
        guard named.app.wait(for: .runningForeground, timeout: 5) else { throw Answer.failed("app_not_opened") }
        return named.app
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

    // MARK: S5

    /// Looks for web content in the fixture's web view, on the harness's page in Safari, or in an app as it stands.
    func webContent(of target: String) async throws -> Answer {
        let app = try await openWeb(target)
        let isKnownPage = !target.hasPrefix("app:")
        let end = ContinuousClock.now + .seconds(isKnownPage ? 20 : 5)
        var found = WebContent()
        while true {
            // A page that is loading can fail to give a tree.
            if let tree = try? app.snapshot() { found = WebContent(tree) }
            if isKnownPage ? found.hasHeading : found.isThere { break }
            if ContinuousClock.now >= end { break }
            try await checkStop()
            try await Task.sleep(for: .milliseconds(250))
        }
        guard app.state == .runningForeground else { throw Answer.failed("interrupted") }
        var value: [String: Value] = [
            "web_views": Value(found.webViews),
            "links": Value(found.links),
            "text_fields": Value(found.textFields),
            "static_texts": Value(found.staticTexts),
            "web_content_present": .flag(found.isThere),
        ]
        if isKnownPage { value["expected_link_found"] = .flag(found.hasLink) }
        // A page that did not load looks like one whose content is not in the tree.
        return Answer(value: value, detail: isKnownPage && !found.hasHeading ? "no_heading" : nil)
    }

    private func openWeb(_ target: String) async throws -> XCUIApplication {
        switch target {
        case "fixture_webview":
            return try await open("fixture:web")
        case "safari":
            return try openSafari()
        default:
            return try await open(target)
        }
    }

    /// The first of the two pages that the harness serves.
    func firstPage() throws -> URL {
        guard let page = config.url("http", port: config.pagesPort, path: "/a") else { throw Answer.failed("no_address") }
        return page
    }

    /// Opens that page in Safari itself, whatever the default browser of the phone is.
    func openSafari() throws -> XCUIApplication {
        safari.open(try firstPage())
        guard safari.wait(for: .runningForeground, timeout: 10) else { throw Answer.failed("app_not_opened") }
        return safari
    }

    // MARK: S6

    /// The key of one row, and its key again after the list was at its far end.
    func stableKey(row: Int) async throws -> Answer {
        try await show("recycled")
        let before = try await reach(row)
        _ = try await reach(row < 250 ? 499 : 0)
        let after = try await reach(row)
        return Answer(value: [
            "same_key": .flag(before.key == after.key),
            "key_before": .text(before.key),
            "key_after": .text(after.key),
            "inputs_before": .text(before.inputs),
            "inputs_after": .text(after.inputs),
            "nodes_before": Value(before.nodes),
            "nodes_after": Value(after.nodes),
        ])
    }

    /// Swipes until a row can be touched, sixty times at most: fast while it is far, and slowly where a fast swipe would
    /// go past it.
    private func reach(_ wanted: Int) async throws -> FoundRow {
        var earlier: ClosedRange<Int>?
        for _ in 0...60 {
            try await checkStop()
            let tree = try fixture.snapshot()
            let rows = Self.rows(in: tree)
            guard let first = rows.keys.min(), let last = rows.keys.max() else { break }
            if let row = rows[wanted], fixture.staticTexts[row.identifier].isHittable { return FoundRow(row, in: tree) }
            let way = wanted - (first + last) / 2
            // A swipe that is too fast for the list does not move it at all.
            let speed: XCUIGestureVelocity = abs(way) > 80 && earlier != first...last ? 6000 : abs(way) > 25 ? .fast : .slow
            if way > 0 { fixture.swipeUp(velocity: speed) } else { fixture.swipeDown(velocity: speed) }
            earlier = first...last
        }
        throw Answer.failed("row_not_found")
    }

    private static func rows(in node: any XCUIElementSnapshot) -> [Int: any XCUIElementSnapshot] {
        var found: [Int: any XCUIElementSnapshot] = [:]
        if node.elementType == .staticText, node.identifier.hasPrefix("row-"), let number = Int(node.identifier.dropFirst(4)) { found[number] = node }
        for child in node.children { found.merge(rows(in: child)) { first, _ in first } }
        return found
    }

    // MARK: S9

    /// Takes and encodes the picture of the fixture's screen again and again, and lets each go at once.
    func screenshotCost(times: Int, encoding: String) async throws -> Answer {
        guard fixture.state != .notRunning, await bringFixtureForward(), let openScreen else { throw Answer.failed("not_in_front") }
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
