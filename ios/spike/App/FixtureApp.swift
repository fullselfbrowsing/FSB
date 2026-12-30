// The screens the runner acts on. Ugly on purpose: this is no design surface (D-06).
import AuthenticationServices
import SwiftUI
import UIKit

@main
struct FixtureApp: App {
    /// The runner names the screen when it starts the app. A change of screen is a new start. The icon opens `tap`.
    private let screen = ProcessInfo.processInfo.environment["SPIKE_SCREEN"] ?? "tap"

    var body: some Scene {
        WindowGroup {
            Group {
                switch screen {
                case "eager": EagerScreen()
                case "recycled": RecycledScreen()
                case "web": WebScreen()
                case "gestures": GestureScreen()
                case "fields": FieldsScreen()
                case "nav": BackScreen()
                default: TapScreen()
                }
            }
            // The runner reads here which screen is open.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("screen:\(screen)")
        }
    }
}

/// A UIKit button and a row of a SwiftUI list, each with how often it was pressed, and two buttons that bring something of
/// the system forward.
struct TapScreen: View {
    @State private var taps = 0
    @State private var rowTaps = 0
    @Environment(\.webAuthenticationSession) private var signIn

    var body: some View {
        VStack(spacing: 24) {
            Text("\(taps)")
                .accessibilityIdentifier("tapCount")
            TapButton { taps += 1 }
                .frame(width: 200, height: 60)
            // iOS asks before it opens the page, at every press. The runner always answers Cancel.
            Button("Ask") {
                Task { _ = try? await signIn.authenticate(using: URL(string: "https://example.com/")!, callbackURLScheme: "fsbspike") }
            }
            .accessibilityIdentifier("askSystemAlert")
            ShareLink("Share", item: "Spike share")
                .accessibilityIdentifier("shareButton")
            Text("\(rowTaps)")
                .accessibilityIdentifier("rowTapCount")
            List {
                Button("Row") { rowTaps += 1 }
                    .accessibilityIdentifier("swiftuiRow")
            }
            .frame(height: 120)
        }
    }
}

struct TapButton: UIViewRepresentable {
    let onTap: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle("Tap", for: .normal)
        button.accessibilityIdentifier = "tapButton"
        // Half an emoji, as an app leaves it when it cuts a text by UTF-16 units. A read of the tree has to live with it.
        button.accessibilityValue = NSString(characters: [0xD83D], length: 1) as String
        button.addTarget(context.coordinator, action: #selector(Coordinator.tapped), for: .touchUpInside)
        return button
    }

    func updateUIView(_ button: UIButton, context: Context) {
        context.coordinator.onTap = onTap
    }

    final class Coordinator: NSObject {
        var onTap: () -> Void = {}

        @objc func tapped() {
            onTap()
        }
    }
}
