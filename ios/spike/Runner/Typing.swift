import CryptoKit
import UniformTypeIdentifiers
import XCTest

private typealias BeginText = @convention(c) (AnyObject, Selector) -> Unmanaged<AnyObject>?
private typealias AddText = @convention(c) (AnyObject, Selector, NSString, Double, UInt64, Bool) -> Void

private extension Script {
    /// 40 characters each, as a reader counts them, the last three in escapes. `typing.mjs` holds the same, and M7 compares
    /// the checksums of the two. The marker is no secret.
    func text(marker: String) -> String {
        switch self {
        case .ascii:
            "The quick brown fox jumps over 12 dogs. "
        case .accented:
            "\u{e9}t\u{e9} \u{e0} la fran\u{e7}aise, se\u{f1}or M\u{fc}ller \u{e5}\u{f8}\u{e6}\u{df} o\u{f9}"
        case .korean:
            "\u{c548}\u{b155}\u{d558}\u{c138}\u{c694} \u{bc18}\u{ac11}\u{c2b5}\u{b2c8}\u{b2e4} \u{c624}\u{b298}\u{c740} \u{b0a0}\u{c528}\u{ac00} "
                + "\u{c88b}\u{c2b5}\u{b2c8}\u{b2e4} \u{ac10}\u{c0ac}\u{d569}\u{b2c8}\u{b2e4} \u{b05d}\u{b9d0}\u{c744} \u{b610} \u{b9cc}\u{b098}\u{c694}"
        case .emoji:
            "\u{1F1F0}\u{1F1F7}\u{1F44D}\u{1F3FD}\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}" + String(repeating: "\u{1F600}", count: 37)
        case .marker:
            "FSBSPIKEMARK\(marker)"
        }
    }
}

/// A text by its size and its checksum. The fixture shows the same three for what a field holds, so no text is read back.
private struct Received: Equatable {
    let length: Int
    let scalars: Int
    let checksum: String
}

private extension Received {
    init(_ text: String) {
        length = text.count
        scalars = text.unicodeScalars.count
        checksum = SHA256.hash(data: Data(text.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}

/// How a method ended. `trouble` names a step of the method itself that did not work.
private struct Delivery {
    var trouble: String?
    /// Whether iOS asked before it gave the text. Nil for a method that pastes nothing.
    var hasPrompt: Bool?
}

extension Commander {
    // MARK: S8

    /// One cell of S8: empties the fields, types, and compares what arrived by the labels of the fixture. A cell in which
    /// nothing could be typed ends with an error and is no text that arrived wrong: no focus, no keyboard, an alert, or
    /// another app in front. A method that cannot give the text is not exact, and `detail` names why.
    func typeCell(_ script: Script, into field: FieldKind, by method: TypingMethod, marker: String) async throws -> Answer {
        guard (script == .marker) == !marker.isEmpty else { throw Answer.refused("argument:marker") }
        let text = script.text(marker: marker)
        let wanted = Received(text)
        try await ready("fields")
        try await focus(field)
        let issues = Issues.count
        let began = ContinuousClock.now
        var delivery = try await deliver(text, into: field, by: method)
        let took = milliseconds(ContinuousClock.now - began)

        // The labels can come a moment after the text. After a method that gave up there is nothing to wait for.
        var got: Received?
        let isExact = await until(seconds: delivery.trouble == nil ? 5 : 0) {
            got = received(in: field)
            if got != wanted, delivery.hasPrompt == false, allowPaste() { delivery.hasPrompt = true }
            return got == wanted
        }
        guard let got, isExact || !isAlertOpen, fixture.state == .runningForeground else { throw Answer.failed("interrupted") }
        guard isExact || hasFocus(field) else { throw Answer.failed("focus_lost") }
        return Answer(
            value: [
                "exact": .flag(isExact),
                "got_length": Value(got.length),
                "got_scalars": Value(got.scalars),
                "got_checksum": .text(got.checksum),
                "expected_checksum": .text(wanted.checksum),
                "autocorrect_changed": .flag(!isExact && abs(got.length - wanted.length) <= 5),
                "paste_prompt": Value(delivery.hasPrompt),
                "ms": .number(took),
            ],
            detail: delivery.trouble ?? (Issues.count > issues ? Issues.lastDetail : nil)
        )
    }

    /// Every cell by the methods named, each with a line of its own, and then the marker for the search in the phone's log.
    func typeRun(by methods: [TypingMethod], marker: String, id: Int) async throws -> Answer {
        var cells = 0
        func send(_ script: Script, _ field: FieldKind, _ method: TypingMethod, marker: String? = nil) async throws {
            try await checkStop()
            try await waitForAnswer()
            var args: [String: Value] = ["field": .text(field.rawValue), "script": .text(script.rawValue), "method": .text(method.rawValue)]
            args["marker"] = marker.map(Value.text)
            _ = await answer(Request(id: id, cmd: CommandName.type_cell.rawValue, args: args))
            cells += 1
        }
        var times: [String: Value] = [:]
        for method in TypingMethod.allCases where methods.contains(method) {
            let began = ContinuousClock.now
            for script in Script.allCases where script != .marker {
                for field in FieldKind.allCases { try await send(script, field, method) }
            }
            times[method.rawValue] = .number(milliseconds(ContinuousClock.now - began))
        }
        try await send(.marker, .secure, .xctest_text, marker: marker)
        return Answer(value: ["cells": Value(cells), "ms_per_method": .object(times)])
    }

    /// Waits a minute for the person at the phone to answer a prompt that lies over the screen. When nobody does, the run ends
    /// there: nothing can be typed under it, and every cell that is left would be used up in seconds.
    private func waitForAnswer() async throws {
        let end = ContinuousClock.now + .seconds(60)
        while isAlertOpen {
            guard ContinuousClock.now < end else { throw Answer.failed("other_alert_open") }
            try await checkStop()
            try await Task.sleep(for: .seconds(1))
        }
    }

    private func received(in field: FieldKind) -> Received? {
        guard let length = count("len-\(field.rawValue)"), let scalars = count("scalars-\(field.rawValue)") else { return nil }
        let sum = fixture.staticTexts["sum-\(field.rawValue)"]
        return sum.exists ? Received(length: length, scalars: scalars, checksum: sum.label) : nil
    }

    // MARK: The four methods

    private func deliver(_ text: String, into field: FieldKind, by method: TypingMethod) async throws -> Delivery {
        switch method {
        case .xctest_text:
            element(of: field).typeText(text)
            return Delivery()
        case .private_text:
            return try typePrivately(text, isSecret: field == .secure)
        case .paste:
            return try paste(text, into: element(of: field))
        case .key_taps:
            return Delivery(trouble: try await tapKeys(for: text))
        }
    }

    /// The text as one event for the system, as XCTest makes it. A secret is marked, so that no log should hold it. A call
    /// that is there and gives an error could not give the text, as XCTest's own call may, so that is no error of the cell.
    private func typePrivately(_ text: String, isSecret: Bool) throws -> Delivery {
        let begin = try find("XCPointerEventPath", "initForTextInput")
        let add = try find("XCPointerEventPath", "typeText:atOffset:typingSpeed:shouldRedact:")
        var path: AnyObject?
        let exception = SpikeTry.catching {
            path = allocated("XCPointerEventPath").flatMap {
                unsafeBitCast(begin.method, to: BeginText.self)($0, begin.selector)?.takeRetainedValue()
            }
            guard let path else { return }
            unsafeBitCast(add.method, to: AddText.self)(path, add.selector, text as NSString, 0, 60, isSecret)
        }
        do {
            try play(path, exception)
            return Delivery()
        } catch {
            let ending = Answer(error)
            guard ending.status == .error else { throw ending }
            return Delivery(trouble: ending.detail)
        }
    }

    /// Gives the text to this phone's pasteboard only, and not to the owner's other devices. The menu of a paste comes up
    /// only over a field that has the focus.
    private func paste(_ text: String, into field: XCUIElement) throws -> Delivery {
        let board = UIPasteboard.general
        let before = board.changeCount
        board.setItems([[UTType.utf8PlainText.identifier: text]], options: [.localOnly: true])
        guard board.changeCount != before else { return Delivery(trouble: "pasteboard_not_set", hasPrompt: false) }
        let item = fixture.menuItems["Paste"]
        for _ in 0..<3 where !item.exists {
            try checkNoAlert()
            field.press(forDuration: 1)
            _ = item.waitForExistence(timeout: 5)
        }
        guard item.exists else { return Delivery(trouble: "no_paste_menu", hasPrompt: false) }
        item.tap()
        return Delivery(hasPrompt: false)
    }

    /// Answers the question whether the fixture may have the text. Gives whether iOS asked.
    private func allowPaste() -> Bool {
        let allow = springboard.alerts.buttons["Allow Paste"]
        guard allow.exists else { return false }
        allow.tap()
        return true
    }

    /// Ends a cell when an alert takes its presses. Somebody may answer the alert before the cell is over, and then nothing
    /// would show why a part of the text is missing.
    private func checkNoAlert() throws {
        if isAlertOpen { throw Answer.failed("interrupted") }
    }

    /// Taps the key of each character. Gives what went wrong, or nil.
    private func tapKeys(for text: String) async throws -> String? {
        for character in text {
            try checkNoAlert()
            let name = character == " " ? "space" : String(character)
            guard await turnKeyboard(to: name) else { return "key_not_on_keyboard" }
            fixture.keyboards.keys[name].tap()
        }
        return nil
    }

    /// Turns the keyboard until it shows a key: capitals or small letters, then the numbers, then the letters again. By itself
    /// it goes back to small letters after a capital and to letters after a space, so it gets a second for that first.
    private func turnKeyboard(to name: String) async -> Bool {
        if await until(seconds: 1, { keysShown().contains(name) }) { return true }
        for other in ["shift", "more", "letters"] {
            let key = fixture.keyboards.descendants(matching: .any)[other].firstMatch
            guard key.exists else { continue }
            let before = keysShown()
            key.tap()
            _ = await until(seconds: 5) { ![before, []].contains(keysShown()) }
            if keysShown().contains(name) { return true }
        }
        return false
    }

    /// The names of the keys on the keyboard, read at once.
    private func keysShown() -> Set<String> {
        func names(in node: any XCUIElementSnapshot) -> [String] {
            (node.elementType == .key ? [node.label] : []) + node.children.flatMap(names)
        }
        return (try? fixture.keyboards.firstMatch.snapshot()).map { Set(names(in: $0)) } ?? []
    }
}
