import Combine
import SwiftUI
import UIKit

/// The kinds of field, by the names in their identifiers: `plainField` and `len-plain`.
private enum Kind: String, CaseIterable {
    case plain, multi

    init?(of view: Any?) {
        switch view {
        case is UITextField: self = .plain
        case is UITextView: self = .multi
        default: return nil
        }
    }
}

/// What the fields hold, and which of them has the focus.
@Observable private final class Typed {
    var plain = ""
    var multi = ""
    var focused: Kind?

    func text(in kind: Kind) -> String {
        switch kind {
        case .plain: plain
        case .multi: multi
        }
    }

    /// The field that loses the focus can say so after the one that gets it.
    func focusChanged(_ kind: Kind, _ hasFocus: Bool) {
        if hasFocus { focused = kind } else if focused == kind { focused = nil }
    }
}

/// The fields that the runner types into, with what each of them received. The keyboard covers the lower part of the screen.
struct FieldsScreen: View {
    @State private var typed = Typed()

    var body: some View {
        VStack(spacing: 6) {
            ForEach(Kind.allCases, id: \.self) { kind in
                Text("\(typed.text(in: kind).count)").accessibilityIdentifier("len-\(kind.rawValue)")
            }
            .font(.caption2)
            HStack {
                Button("Clear") { (typed.plain, typed.multi) = ("", "") }.accessibilityIdentifier("clearFields")
                Text(typed.focused?.rawValue ?? "none").accessibilityIdentifier("focusedField")
            }
            .font(.caption2)
            PlainField(typed: typed, text: typed.plain)
                .frame(height: 36)
                .border(.gray)
            TextEditor(text: $typed.multi)
                .accessibilityIdentifier("multiField")
                .frame(height: 64)
                .border(.gray)
            Spacer()
        }
        .padding(.horizontal)
        .ignoresSafeArea(.keyboard)
        .onReceive(told(UITextField.textDidBeginEditingNotification)) { typed.focusChanged($0, true) }
        .onReceive(told(UITextView.textDidBeginEditingNotification)) { typed.focusChanged($0, true) }
        .onReceive(told(UITextField.textDidEndEditingNotification)) { typed.focusChanged($0, false) }
        .onReceive(told(UITextView.textDidEndEditingNotification)) { typed.focusChanged($0, false) }
    }

    /// The fields of a notification of UIKit. SwiftUI's own `FocusState` never hears of a focus that goes to a UIKit field.
    private func told(_ name: Notification.Name) -> some Publisher<Kind, Never> {
        NotificationCenter.default.publisher(for: name).compactMap { Kind(of: $0.object) }
    }
}

/// A field of UIKit, with autocorrection as iOS sets it.
private struct PlainField: UIViewRepresentable {
    let typed: Typed
    let text: String

    func makeCoordinator() -> Coordinator { Coordinator(typed) }

    func makeUIView(context: Context) -> UITextField {
        let field = UITextField()
        field.placeholder = "Plain"
        field.accessibilityIdentifier = "plainField"
        field.addTarget(context.coordinator, action: #selector(Coordinator.changed), for: .editingChanged)
        return field
    }

    func updateUIView(_ field: UITextField, context: Context) {
        if field.text != text { field.text = text }
    }

    final class Coordinator: NSObject {
        private let typed: Typed

        init(_ typed: Typed) { self.typed = typed }

        @objc func changed(_ field: UITextField) { typed.plain = field.text ?? "" }
    }
}
