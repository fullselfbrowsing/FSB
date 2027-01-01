import SwiftUI
import WebKit

/// A web view whose two pages are text in the app, so that nothing is fetched (S5). Heading and link read as those of the
/// two pages that the harness serves.
struct WebScreen: View {
    var body: some View {
        FixedPages()
    }
}

private struct FixedPages: UIViewRepresentable {
    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let view = WKWebView()
        view.navigationDelegate = context.coordinator
        view.loadHTMLString(Self.first, baseURL: nil)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    /// A press on a link shows the other page. No address is ever opened.
    final class Coordinator: NSObject, WKNavigationDelegate {
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard action.navigationType == .linkActivated else { return .allow }
            view.loadHTMLString(action.request.url?.absoluteString.hasSuffix("b") == true ? FixedPages.second : FixedPages.first, baseURL: nil)
            return .cancel
        }
    }

    private static let first = page("A", other: "B", more: #"<p><input type="text" aria-label="webInput"></p>"#)
    private static let second = page("B", other: "A")

    private static func page(_ name: String, other: String, more: String = "") -> String {
        """
        <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
        <body><h1>Spike page \(name)</h1><p><a href="about:blank#\(other.lowercased())">Spike link \(other)</a></p>\(more)</body></html>
        """
    }
}
