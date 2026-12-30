import SwiftUI
import UIKit

/// The kinds of field, by the names in their identifiers: `plainField` and `len-plain`.
private enum Kind: String, CaseIterable {
    case plain, multi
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
    @FocusState private var focus: Kind?

    var body: some View {
        VStack(spacing: 6) {
            ForEach(Kind.allCases, id: \.self) { kind in
                Text("\(typed.text(in: kind).count)").accessibilityIdentifier("len-\(kind.rawValue)")
            }
            .font(.caption2)
            Text(typed.focused?.rawValue ?? "none").accessibilityIdentifier("focusedField").font(.caption2)
            PlainField(typed: typed)
                .frame(height: 36)
                .border(.gray)
            TextEditor(text: $typed.multi)
                .focused($focus, equals: .multi)
                .accessibilityIdentifier("multiField")
                .frame(height: 64)
                .border(.gray)
            Spacer()
        }
        .padding(.horizontal)
        .ignoresSafeArea(.keyboard)
        .onChange(of: focus) { before, now in
            if let before { typed.focusChanged(before, false) }
            if let now { typed.focusChanged(now, true) }
        }
    }
}

/// A field of UIKit, with autocorrection as iOS sets it.
private struct PlainField: UIViewRepresentable {
    let typed: Typed

    func makeCoordinator() -> Coordinator { Coordinator(typed) }

    func makeUIView(context: Context) -> UITextField {
        let field = UITextField()
        field.placeholder = "Plain"
        field.accessibilityIdentifier = "plainField"
        field.delegate = context.coordinator
        field.addTarget(context.coordinator, action: #selector(Coordinator.changed), for: .editingChanged)
        return field
    }

    func updateUIView(_ field: UITextField, context: Context) {
        if field.text != typed.plain { field.text = typed.plain }
    }

    final class Coordinator: NSObject, UITextFieldDelegate {
        private let typed: Typed

        init(_ typed: Typed) { self.typed = typed }

        @objc func changed(_ field: UITextField) { typed.plain = field.text ?? "" }
        func textFieldDidBeginEditing(_ field: UITextField) { typed.focusChanged(.plain, true) }
        func textFieldDidEndEditing(_ field: UITextField) { typed.focusChanged(.plain, false) }
    }
}
