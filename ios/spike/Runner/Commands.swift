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
    case whole(ClosedRange<Int>)

    func allows(_ value: Value) -> Bool {
        switch (self, value) {
        case let (.oneOf(words), .text(word)): words.contains(word)
        case let (.whole(range), .number(number)): Int(exactly: number).map(range.contains) ?? false
        default: false
        }
    }
}

extension CommandName {
    /// The arguments of every command that is built. All of them must be there. A command, an argument or a value that is
    /// not in this table is refused and not executed.
    static let arguments: [CommandName: [String: Rule]] = [
        .evidence: [:],
        .start_report: [:],
        .wire_report: [:],
        .wrong_pin_check: [:],
        .open_fixture: ["screen": .oneOf(["tap"])],
        .fixture_state: [:],
        .read_tree: ["target": .oneOf(["fixture:tap"]), "mode": .oneOf(["public"])],
        .act_series: [
            "gesture": .oneOf(["tap_element"]),
            "target": .oneOf(["uikit_button"]),
            "times": .whole(1...50),
            "route": .oneOf(["public"]),
        ],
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

    /// The command, or why it is refused.
    func checked() -> Result<CommandName, Refusal> {
        guard let name = CommandName(rawValue: cmd) else { return .failure(Refusal(detail: "unknown_command")) }
        guard let rules = CommandName.arguments[name] else { return .failure(Refusal(detail: "not_implemented")) }
        let given = args ?? [:]
        guard given.keys.allSatisfy({ rules[$0] != nil }) else { return .failure(Refusal(detail: "unknown_argument")) }
        for (argument, rule) in rules where !(given[argument].map(rule.allows) ?? false) {
            return .failure(Refusal(detail: "argument:\(argument)"))
        }
        return .success(name)
    }
}

struct Refusal: Error {
    let detail: String
}

enum Status: String, Sendable {
    case value, probe_missing, probe_raised, no_call_found, refused, error
    case not_possible_on_simulator
}

/// What a command found out.
struct Answer: Sendable {
    var status = Status.value
    var value: [String: Value] = [:]
    var detail: String?

    static func failed(_ detail: String) -> Answer {
        Answer(status: .error, detail: detail)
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

    /// The only way to a line for a command. It repeats the accepted arguments, except the bundle ids of `set_apps`.
    static func answer(_ answer: Answer, to request: Request, durationMs: Double) -> Line {
        let isRepeated = answer.status != .refused && request.cmd != CommandName.set_apps.rawValue
        let arguments = isRepeated ? request.args ?? [:] : [:]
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
    private static func detail(_ text: String) -> String {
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
