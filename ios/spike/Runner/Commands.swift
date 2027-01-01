import Foundation

/// Every command of the catalogue in SKELETON.md, by its name on the wire.
enum CommandName: String, Codable, CaseIterable, Sendable {
    case evidence, set_apps, open_fixture, fixture_state, show_status, fail_on_purpose, sleep, stop
    case start_report, background_survival, pairing_route
    case alive_sample, storage_sample, call_closed_app, long_run
    case session_probe, session_cycle, invalidation_watch
    case read_tree, read_series
    case web_content
    case stable_key
    case act_series, multi_point_path, press_key
    case type_cell, type_run
    case screenshot_cost
    case lock_probe, lock_now, read_while_locked, wake
    case notify_authorize, notify_post, notify_wait, notify_own_tree, notify_stale, notify_timed
    case share_probe, share_file, share_key, loopback_test
    case wire_report, ping_hold, wrong_pin_check, local_network_alert
    case battery_sample, loop_ten_minutes
    case front_app, switch_series, launch_app, app_list_probe, probe_cost
    case surface_read, surface_touch, interruption_auto_press
}

/// What one argument may be.
enum Rule: Sendable {
    case oneOf([String])
    /// A list of such words, each once and at least one.
    case some([String])
    /// Eight hex digits.
    case digits
    case whole(ClosedRange<Int>)
    case number([Int])
    /// A number with a fraction.
    case decimal(ClosedRange<Double>)
    /// True or false.
    case flag
    /// A map from keys of the closed list to bundle ids.
    case apps
    /// One that may be missing. The value takes its place, if there is one.
    indirect case optional(Rule, Value? = nil)

    static func word<Word: CaseIterable & RawRepresentable<String>>(of list: Word.Type) -> Rule {
        .oneOf(list.allCases.map(\.rawValue))
    }

    func allows(_ value: Value) -> Bool {
        switch (self, value) {
        case let (.oneOf(words), .text(word)): words.contains(word)
        case let (.some(words), .list(list)): !list.isEmpty && Set(list.map(\.word)).count == list.count && list.allSatisfy { words.contains($0.word) }
        case let (.digits, .text(digits)): digits.wholeMatch(of: /[0-9a-f]{8}/) != nil
        case let (.whole(range), .number(number)): Int(exactly: number).map(range.contains) ?? false
        case let (.number(list), .number(number)): Int(exactly: number).map(list.contains) ?? false
        case let (.decimal(range), .number(number)): range.contains(number)
        case (.flag, .flag): true
        case let (.apps, .object(ids)): ids.allSatisfy { appKeys.contains($0) && Self.isBundleID($1) }
        case let (.optional(rule, _), value): rule.allows(value)
        default: false
        }
    }

    /// Two words or more of letters, digits and dashes, with a dot between them.
    private static func isBundleID(_ value: Value) -> Bool {
        guard case let .text(id) = value else { return false }
        return id.count <= 155 && id.wholeMatch(of: /[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+/) != nil
    }
}

/// The screens of the fixture.
private let screens = ["tap", "eager", "recycled", "web", "gestures", "fields", "nav", "share"]
/// The apps that a command may name (D-31). No command holds a bundle id, except `set_apps`.
private let appKeys = [
    "settings", "messages", "mail", "maps", "appstore", "photos", "safari", "owner_swiftui", "owner_crossplatform", "owner_game",
]

/// The gestures of S7. Each has targets and routes of its own, and `act_series` refuses any other pair.
enum Gesture: String, CaseIterable, Sendable {
    case tap_element, tap_point, long_press, swipe, drag, home, app_switcher, open_link

    var targets: [Target] {
        switch self {
        case .tap_element, .tap_point: [.uikit_button, .swiftui_row, .safari_link, .keyboard_key]
        case .long_press: [.long_press_target]
        case .swipe: [.swipe_target]
        case .drag: [.drop_zone]
        case .home, .app_switcher: [.springboard]
        case .open_link: [.safari_page]
        }
    }

    var routes: [Route] {
        switch self {
        case .tap_point, .long_press: [.public, .private]
        default: [.public]
        }
    }
}

/// What a gesture is made on, or brings to the front.
enum Target: String, CaseIterable, Sendable {
    case uikit_button, swiftui_row, safari_link, keyboard_key, long_press_target, swipe_target, drop_zone, springboard, safari_page
}

/// By Apple's published calls, or by one that only its own tools use.
enum Route: String, CaseIterable, Sendable {
    case `public`, `private`
}

/// The keys of `press_key`: those of the phone, those of a keyboard, and the two ways back.
enum Key: String, CaseIterable, Sendable {
    case home, app_switcher, `return`, delete, space, tab, text_a, text_1, back_edge_swipe, back_button
    case volume_up, volume_down, lock, action, camera
}

/// The fields of the screen `fields`.
enum FieldKind: String, CaseIterable, Sendable {
    case plain, multi, secure, web
}

/// What S8 types. The marker is no script: its text ends in the digits that the harness gives (D-22).
enum Script: String, CaseIterable, Sendable {
    case ascii, accented, korean, emoji, marker
}

/// The ways of typing, in the order of `type_run`. The early window closes ten minutes after a restart, so the slowest is last.
enum TypingMethod: String, CaseIterable, Sendable {
    case xctest_text, private_text, paste, key_taps
}

/// What the runner presses on its own notification.
enum NotePress: String, CaseIterable, Sendable {
    case none, allow, decline

    var action: NoteAction? {
        switch self {
        case .none: nil
        case .allow: .allow
        case .decline: .decline
        }
    }
}

/// Where the phone is when a notification comes (D-23).
enum Condition: String, CaseIterable, Sendable {
    case in_hand, other_app, locked, face_down
}

/// Which of the two apps writes and which one reads (S12).
enum Direction: String, CaseIterable, Sendable {
    case runner_to_app, app_to_runner
}

/// The ways in which a token from the app can reach the runner (D-28). A link is the third, and the host has no scheme for
/// one (D-44).
enum PairingRoute: String, CaseIterable, Sendable {
    case shared, loopback
}

/// What the system puts on the screen (S17).
enum Surface: String, CaseIterable, Sendable {
    case permission_alert, notification_banner, notification_center, share_sheet, control_center, keyboard
}

/// What the phone says of its lock, and with the first two what `lock_probe` can wait for.
enum LockState: String, Sendable {
    case locked, unlocked, unknown
}

/// The trees that may be read.
private let readTargets = screens.map { "fixture:\($0)" } + appKeys.map { "app:\($0)" }

extension CommandName {
    /// The arguments of every command that is built. All that are not optional must be there. A command, an argument or a
    /// value that is not in this table is refused and not executed.
    static let arguments: [CommandName: [String: Rule]] = [
        .evidence: [:],
        .start_report: [:],
        .wire_report: [:],
        .wrong_pin_check: [:],
        .set_apps: ["apps": .apps],
        .open_fixture: ["screen": .oneOf(screens)],
        .fixture_state: [:],
        .read_tree: ["target": .oneOf(readTargets), "mode": .oneOf(["public", "private"]), "max_depth": .optional(.number([4, 12]))],
        .read_series: [
            "target": .oneOf(readTargets),
            "mode": .oneOf(["public", "private"]),
            "max_depth": .optional(.number([4, 12])),
            "times": .optional(.whole(1...50), .number(20)),
        ],
        .web_content: ["target": .oneOf(["fixture_webview", "safari"] + appKeys.map { "app:\($0)" })],
        .stable_key: ["row": .optional(.whole(0...499), .number(250))],
        .screenshot_cost: ["encoding": .oneOf(["png", "jpeg"]), "times": .optional(.whole(1...50), .number(10))],
        .front_app: ["route": .oneOf(["private", "public_scan"]), "expect": .oneOf(appKeys + ["fixture", "springboard"])],
        .switch_series: ["times": .optional(.whole(1...50), .number(50))],
        .launch_app: ["app": .oneOf(appKeys), "route": .oneOf(["public", "private"])],
        .app_list_probe: [:],
        .probe_cost: ["ids": .number([50, 200, 500])],
        .act_series: [
            "gesture": .word(of: Gesture.self),
            "target": .word(of: Target.self),
            "times": .optional(.whole(1...50), .number(20)),
            "route": .word(of: Route.self),
        ],
        .multi_point_path: ["points": .optional(.whole(2...5), .number(5))],
        .press_key: ["key": .word(of: Key.self)],
        .type_cell: [
            "field": .word(of: FieldKind.self),
            "script": .word(of: Script.self),
            "method": .word(of: TypingMethod.self),
            "marker": .optional(.digits),
        ],
        .type_run: [
            "methods": .optional(.some(TypingMethod.allCases.map(\.rawValue)), .list(TypingMethod.allCases.map { .text($0.rawValue) })),
            "marker": .digits,
        ],
        .notify_authorize: ["press": .optional(.flag, false)],
        .notify_post: ["id": .whole(1...99), "delay_s": .optional(.whole(0...60), .number(0))],
        .notify_wait: ["id": .whole(1...99), "timeout_s": .optional(.whole(1...300), .number(60)), "press": .optional(.word(of: NotePress.self), "none")],
        .notify_own_tree: [:],
        .notify_stale: [:],
        .notify_timed: ["condition": .word(of: Condition.self), "press": .optional(.word(of: NotePress.self), "none")],
        .surface_read: ["surface": .word(of: Surface.self)],
        .surface_touch: ["surface": .word(of: Surface.self)],
        .interruption_auto_press: [:],
        .session_probe: [:],
        .session_cycle: ["times": .optional(.whole(1...100), .number(10))],
        .invalidation_watch: ["seconds": .whole(5...600)],
        .lock_probe: ["until": .optional(.oneOf([LockState.locked.rawValue, LockState.unlocked.rawValue])), "timeout_s": .optional(.whole(1...1800), .number(120))],
        .lock_now: [:],
        .read_while_locked: [:],
        .wake: [:],
        .background_survival: ["seconds": .optional(.whole(5...600), .number(60))],
        .alive_sample: [:],
        .storage_sample: [:],
        .call_closed_app: [:],
        .long_run: ["hours": .decimal(0.01...24), "ping_s": .optional(.whole(5...300), .number(25)), "sample_s": .optional(.whole(5...3600), .number(300))],
        .ping_hold: ["interval_s": .whole(1...300), "duration_s": .whole(5...3600)],
        .local_network_alert: [:],
        .battery_sample: [:],
        .loop_ten_minutes: ["seconds": .optional(.whole(5...3600), .number(600))],
        .share_probe: [:],
        .share_file: ["direction": .word(of: Direction.self)],
        .share_key: ["direction": .word(of: Direction.self)],
        .loopback_test: [:],
        .pairing_route: ["route": .word(of: PairingRoute.self)],
        .fail_on_purpose: [:],
        .sleep: ["seconds": .whole(1...600)],
        .stop: [:],
    ]
}

/// A command as the harness sends it.
struct Request: Sendable, Decodable {
    let id: Int
    let cmd: String
    let args: [String: Value]?

    /// The command and its arguments with those that take the place of missing ones. It throws why the command is refused.
    func checked() throws(Answer) -> (name: CommandName, args: [String: Value]) {
        guard let name = CommandName(rawValue: cmd) else { throw .refused("unknown_command") }
        guard let rules = CommandName.arguments[name] else { throw .refused("not_implemented") }
        var args = args ?? [:]
        guard args.keys.allSatisfy({ rules[$0] != nil }) else { throw .refused("unknown_argument") }
        for (argument, rule) in rules {
            if let value = args[argument] {
                guard rule.allows(value) else { throw .refused("argument:\(argument)") }
            } else if case let .optional(_, instead) = rule {
                args[argument] = instead
            } else {
                throw .refused("argument:\(argument)")
            }
        }
        return (name, args)
    }
}

enum Status: String, Sendable {
    case value, probe_missing, probe_raised, no_call_found, refused, error
    case not_possible_on_simulator
}

/// What a command found out. One that is thrown ends its command there.
struct Answer: Error, Sendable {
    var status = Status.value
    var value: [String: Value] = [:]
    var detail: String?

    static func failed(_ detail: String) -> Answer {
        Answer(status: .error, detail: detail)
    }

    static func refused(_ detail: String) -> Answer {
        Answer(status: .refused, detail: detail)
    }
}

extension Answer {
    /// What ended a command, whether a command said it or a call of Apple's.
    init(_ error: any Error) {
        self = error as? Answer ?? .failed(Line.detail(of: error))
    }
}

/// One line for the harness and the journal. `Journal` gives it its number.
struct Line: Sendable {
    let id: Int?
    let cmd: String
    let status: Status
    let value: [String: Value]
    let detail: String?
    let durationMs: Double?
    let evidence: [String: Value]

    /// The only way to a line for a command. It repeats the arguments that were accepted, except the bundle ids of `set_apps`.
    static func answer(_ answer: Answer, to request: Request, args: [String: Value], durationMs: Double) -> Line {
        let isRepeated = answer.status != .refused && request.cmd != CommandName.set_apps.rawValue
        let arguments = isRepeated ? args : [:]
        return Line(
            id: request.id,
            cmd: request.cmd,
            status: answer.status,
            value: arguments.merging(answer.value) { _, found in found },
            detail: answer.detail.map(Self.detail),
            durationMs: durationMs,
            evidence: Evidence.now()
        )
    }

    /// The hello as the journal holds it. It says nothing of the token.
    static func hello() -> Line {
        Line(id: nil, cmd: "hello", status: .value, value: [:], detail: nil, durationMs: nil, evidence: Evidence.now())
    }

    /// The domain and the code of an error, and never its text, which can quote the screen.
    static func detail(of error: any Error) -> String {
        let error = error as NSError
        return "\(error.domain):\(error.code)"
    }

    /// One word, or one of Apple's error domains and a number. Whatever else a detail holds stays here.
    static func detail(_ text: String) -> String {
        let isWord = text.wholeMatch(of: /[A-Za-z0-9_:+\-]+/) != nil
        let isAppleError = text.wholeMatch(of: /com\.apple\.[A-Za-z0-9._\-]+:-?[0-9]+/) != nil
        return (isWord || isAppleError) && text.count <= 80 ? text : "unnamed_error"
    }
}

/// A JSON value. A number that is not finite has no place in JSON and becomes null.
enum Value: Sendable, Codable {
    case null
    case flag(Bool)
    case number(Double)
    case text(String)
    case list([Value])
    case object([String: Value])

    init(_ flag: Bool?) { self = flag.map(Value.flag) ?? .null }
    init(_ number: Int?) { self = number.map { .number(Double($0)) } ?? .null }
    init(_ number: Double?) { self = number.map(Value.number) ?? .null }
    init(_ text: String?) { self = text.map(Value.text) ?? .null }
    /// The numbers of a list. A list may not hold a null, so one that is not finite is left out.
    init(_ numbers: [Double]) { self = .list(numbers.filter(\.isFinite).map(Value.number)) }

    init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let flag = try? container.decode(Bool.self) {
            self = .flag(flag)
        } else if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else if let text = try? container.decode(String.self) {
            self = .text(text)
        } else if let list = try? container.decode([Value].self) {
            self = .list(list)
        } else {
            self = .object(try container.decode([String: Value].self))
        }
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case let .flag(flag): try container.encode(flag)
        case let .number(number) where number.isFinite: try container.encode(number)
        case .null, .number: try container.encodeNil()
        case let .text(text): try container.encode(text)
        case let .list(list): try container.encode(list)
        case let .object(object): try container.encode(object)
        }
    }

    /// The text of a value, or nothing when it is none.
    var word: String {
        if case let .text(text) = self { text } else { "" }
    }

    /// One line of JSON. Nothing in a `Value` can fail to encode.
    var json: Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return (try? encoder.encode(self)) ?? Data("{}".utf8)
    }
}

extension Value: ExpressibleByStringLiteral, ExpressibleByBooleanLiteral {
    init(stringLiteral text: String) { self = .text(text) }
    init(booleanLiteral flag: Bool) { self = .flag(flag) }
}
