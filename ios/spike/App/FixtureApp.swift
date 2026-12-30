// The screens the runner acts on. Ugly on purpose: this is no design surface (D-06).
import SwiftUI
import UIKit

@main
struct FixtureApp: App {
    /// The runner names the screen when it starts the app. A change of screen is a new start.
    private let screen = ProcessInfo.processInfo.environment["SPIKE_SCREEN"]

    var body: some Scene {
        WindowGroup {
            switch screen {
            case "eager": EagerScreen()
            case "recycled": RecycledScreen()
            case "web": WebScreen()
            default: TapScreen()
            }
        }
    }
}

/// A UIKit button, and how many times it was pressed.
struct TapScreen: View {
    @State private var taps = 0

    var body: some View {
        VStack(spacing: 24) {
            Text("\(taps)")
                .accessibilityIdentifier("tapCount")
            TapButton { taps += 1 }
                .frame(width: 200, height: 60)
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
