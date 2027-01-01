// The screens the runner acts on. Ugly on purpose: this is no design surface (D-06).
import AVFAudio
import AVFoundation
import AuthenticationServices
import EventKit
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
                case "share": ShareScreen()
                default: TapScreen()
                }
            }
            // The runner reads here which screen is open.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("screen:\(screen)")
        }
    }
}

/// A UIKit button and a row of a SwiftUI list, each with how often it was pressed, and the buttons that bring something of
/// the system forward.
struct TapScreen: View {
    @State private var taps = 0
    @State private var rowTaps = 0
    @State private var isAsked = false
    @Environment(\.webAuthenticationSession) private var signIn

    var body: some View {
        VStack(spacing: 24) {
            Text("\(taps)")
                .accessibilityIdentifier("tapCount")
            TapButton { taps += 1 }
                .frame(width: 200, height: 60)
            // iOS asks before it opens the page, at every press. The value tells for how long the question or the page is open.
            Button("Ask") {
                isAsked = true
                Task {
                    _ = try? await signIn.authenticate(using: URL(string: "https://example.com/")!, callbackURLScheme: "fsbspike")
                    isAsked = false
                }
            }
            .accessibilityIdentifier("askSystemAlert")
            .accessibilityValue(isAsked ? "asked" : "idle")
            ShareLink("Share", item: "Spike share")
                .accessibilityIdentifier("shareButton")
            Text("\(rowTaps)")
                .accessibilityIdentifier("rowTapCount")
            List {
                Button("Row") { rowTaps += 1 }
                    .accessibilityIdentifier("swiftuiRow")
                // Something to scroll through.
                ForEach(1..<40, id: \.self) { Text("Line \($0)") }
            }
            .frame(height: 120)
            ForEach(Permission.allCases, id: \.self) { PermissionRow(permission: $0) }
            OpenRunnerRow()
        }
        .padding(.top, bannerHeight)
    }
}

/// Opens the runner by a link, as the app will if that way is chosen (D-28). Only the owner presses it. The address is always
/// the same and carries nothing.
private struct OpenRunnerRow: View {
    @State private var result = "idle"

    var body: some View {
        HStack {
            Button {
                Task { result = await UIApplication.shared.open(URL(string: "fsbspikerunner://start")!) ? "opened" : "failed" }
            } label: {
                Text("Open runner")
                    .frame(minHeight: 44)
            }
            .accessibilityIdentifier("openRunner")
            Text(result)
                .accessibilityIdentifier("openRunnerResult")
        }
    }
}

/// What iOS asks for once per install (S17). The fixture uses nothing of it.
enum Permission: String, CaseIterable {
    case camera, microphone, calendar

    /// What the answer was, or nil when iOS has not asked yet.
    var isGranted: Bool? {
        switch self {
        case .camera:
            let status = AVCaptureDevice.authorizationStatus(for: .video)
            return status == .notDetermined ? nil : status == .authorized
        case .microphone:
            let permission = AVAudioApplication.shared.recordPermission
            return permission == .undetermined ? nil : permission == .granted
        case .calendar:
            let status = EKEventStore.authorizationStatus(for: .event)
            return status == .notDetermined ? nil : status == .fullAccess
        }
    }

    func ask() async {
        switch self {
        case .camera: _ = await AVCaptureDevice.requestAccess(for: .video)
        case .microphone: _ = await AVAudioApplication.requestRecordPermission()
        case .calendar: _ = try? await EKEventStore().requestFullAccessToEvents()
        }
    }
}

private struct PermissionRow: View {
    let permission: Permission
    @State private var result = ""

    var body: some View {
        HStack {
            Button(permission.rawValue) {
                Task {
                    await permission.ask()
                    read()
                }
            }
            .accessibilityIdentifier("askPermission-\(permission.rawValue)")
            Text(result)
                .accessibilityIdentifier("permissionResult-\(permission.rawValue)")
        }
        .onAppear(perform: read)
    }

    private func read() {
        result = permission.isGranted.map { $0 ? "granted" : "denied" } ?? "not_asked"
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
