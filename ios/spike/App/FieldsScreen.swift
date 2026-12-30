import CryptoKit
import Combine
import SwiftUI
import UIKit
import WebKit

/// The kinds of field, by the names in their identifiers: `plainField` and `len-plain`.
private enum Kind: String, CaseIterable {
    case plain, multi, secure, web

    /// The page tells of its own input.
    init?(of view: Any?) {
        switch view {
        case let field as UITextField: self = field.isSecureTextEntry ? .secure : .plain
        case is UITextView: self = .multi
        default: return nil
        }
    }
}

/// What the fields hold, and which of them has the focus.
@Observable private final class Typed {
    var texts: [Kind: String] = [:]
    var focused: Kind?
    /// How often the fields were emptied. The web page empties its own and says so.
    var clears = 0

    subscript(kind: Kind) -> String {
        get { texts[kind] ?? "" }
        set { texts[kind] = newValue }
    }

    func binding(to kind: Kind) -> Binding<String> {
        Binding { self[kind] } set: { self[kind] = $0 }
    }

    /// The field that loses the focus can say so after the one that gets it.
    func focusChanged(_ kind: Kind, _ hasFocus: Bool) {
        if hasFocus { focused = kind } else if focused == kind { focused = nil }
    }

    func clear() {
        for kind in Kind.allCases where kind != .web { self[kind] = "" }
        clears += 1
    }
}

/// The fields that the runner types into. All four and what each received are on one screen, because another screen would
/// be a new start and lose the text. The keyboard covers the lower part.
struct FieldsScreen: View {
    @State private var typed = Typed()

    var body: some View {
        VStack(spacing: 6) {
            ForEach(Kind.allCases, id: \.self) { ReadBack(kind: $0, text: typed[$0]) }
            HStack {
                Button("Clear") { typed.clear() }
                    .accessibilityIdentifier("clearFields")
                Text(typed.focused?.rawValue ?? "none")
                    .accessibilityIdentifier("focusedField")
            }
            PlainField(typed: typed, text: typed[.plain])
                .frame(height: 36)
                .border(.gray)
            TextEditor(text: typed.binding(to: .multi))
                .accessibilityIdentifier("multiField")
                .frame(height: 64)
                .border(.gray)
            SecureField("Secure", text: typed.binding(to: .secure))
                .accessibilityIdentifier("secureField")
                .frame(height: 36)
                .border(.gray)
            WebField(typed: typed, clears: typed.clears)
                .frame(height: 50)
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

/// What a field received: its length as a reader counts it, its Unicode scalars, and the checksum that `typing.mjs` gives.
/// The content of the secure field is judged by these alone (D-05).
private struct ReadBack: View {
    let kind: Kind
    let text: String

    var body: some View {
        HStack {
            Text("\(text.count)").accessibilityIdentifier("len-\(kind.rawValue)")
            Text("\(text.unicodeScalars.count)").accessibilityIdentifier("scalars-\(kind.rawValue)")
            Text(SHA256.hash(data: Data(text.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined())
                .accessibilityIdentifier("sum-\(kind.rawValue)")
        }
        .font(.caption2)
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

        @objc func changed(_ field: UITextField) { typed[.plain] = field.text ?? "" }
    }
}

/// A text input in a web page. Only what the page itself says of its input is shown, also after it was emptied.
private struct WebField: UIViewRepresentable {
    let typed: Typed
    let clears: Int

    func makeCoordinator() -> Coordinator { Coordinator(typed, clears: clears) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(context.coordinator, name: "fixture")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.loadHTMLString(Self.page, baseURL: nil)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard context.coordinator.clears != clears else { return }
        context.coordinator.clears = clears
        view.evaluateJavaScript("field.value = ''; tellText()")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        private let typed: Typed
        var clears: Int

        init(_ typed: Typed, clears: Int) {
            self.typed = typed
            self.clears = clears
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if let text = message.body as? String { typed[.web] = text }
            if let hasFocus = message.body as? Bool { typed.focusChanged(.web, hasFocus) }
        }

        /// iOS may end the process of the page at any time. The text and the focus end with it, and the runner reads that it
        /// typed into nothing. A new page takes the place of the old one.
        func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
            typed[.web] = ""
            typed.focusChanged(.web, false)
            view.loadHTMLString(WebField.page, baseURL: nil)
        }
    }

    private static let page = """
        <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
        <body><input type="text" aria-label="webInput" style="font-size:16px;width:90%"><script>
        const field = document.querySelector('input');
        const tell = (what) => webkit.messageHandlers.fixture.postMessage(what);
        const tellText = () => tell(field.value);
        field.oninput = tellText;
        field.onfocus = () => tell(true);
        field.onblur = () => tell(false);
        </script></body></html>
        """
}
