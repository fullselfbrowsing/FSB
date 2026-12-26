//
//  ViewController.swift
//  FSB
//
//  Created by Lakshman on 8/21/26.
//

import AVFoundation
import Cocoa
import SafariServices
import WebKit

let extensionBundleIdentifier = "com.fullselfbrowsing.fsb.Extension"

class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.navigationDelegate = self

        self.webView.configuration.userContentController.add(self, name: "controller")

        self.webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)

        // The user comes back from System Settings with the microphone on or off.
        NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            self?.refreshMic()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
            guard let state = state, error == nil else {
                // Insert code to inform the user that something went wrong.
                return
            }

            DispatchQueue.main.async {
                if #available(macOS 13, *) {
                    webView.evaluateJavaScript("show(\(state.isEnabled), true)")
                } else {
                    webView.evaluateJavaScript("show(\(state.isEnabled), false)")
                }
                self.refreshGrantList()
            }
        }
        refreshMic()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // The original template force-cast this to String, which crashes the app
        // the moment any other message shape arrives. Cast safely.
        guard let command = message.body as? String else { return }

        switch command {
        case "open-preferences":
            SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { _ in
                DispatchQueue.main.async {
                    NSApplication.shared.terminate(nil)
                }
            }

        case "grant-folder":
            presentGrantPanel()

        case "clear-grants":
            GrantedRoots.clearGrants()
            refreshGrantList()

        case "refresh-grants":
            refreshGrantList()

        case "mic-allow":
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] _ in self?.refreshMic() }

        case "mic-settings":
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") {
                NSWorkspace.shared.open(url)
            }

        case "mic-test":
            testMic()

        default:
            break
        }
    }

    // MARK: - upload_file folder grants

    /// App Sandbox forbids the extension from reading arbitrary absolute paths,
    /// so upload_file needs an explicit, user-chosen folder. The grant is stored
    /// as a security-scoped bookmark in the shared App Group and read back by
    /// the extension process (see GrantedRoots).
    private func presentGrantPanel() {
        let panel = NSOpenPanel()
        panel.title = "Grant FSB access to a folder"
        panel.message = "FSB can upload files from the folders you choose here. Everything else stays unreadable."
        panel.prompt = "Grant Access"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = true
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first

        panel.begin { [weak self] response in
            guard response == .OK else { return }
            for url in panel.urls {
                do {
                    try GrantedRoots.addGrant(url)
                } catch {
                    NSLog("FSB: failed to persist folder grant for %@: %@",
                          url.path, error.localizedDescription)
                }
            }
            self?.refreshGrantList()
        }
    }

    private func refreshGrantList() {
        let roots = GrantedRoots.grantedPaths()
        guard let json = try? JSONSerialization.data(withJSONObject: roots),
              let text = String(data: json, encoding: .utf8)
        else { return }
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript("showGrants(\(text))")
        }
    }

    // MARK: - voice input

    /// Voice input in Safari hears through the Mac's microphone (MicCapture),
    /// because Safari has no hidden extension page to listen in. This window
    /// shows what macOS says about the microphone, asks for it, and tests it
    /// from this app: ten seconds of a level meter, and nothing is kept.
    private static let micTestSeconds: TimeInterval = 10
    private static let micHeardLevel = 0.35      // about -39 dBFS

    private var micTimer: Timer?
    /// A test was asked for and the microphone has not answered yet. Opening
    /// it takes a moment, and the first time macOS asks the user.
    private var micStarting = false

    private func refreshMic() {
        let state = MicCapture.permission()
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript("showMic('\(state)')")
        }
    }

    private func showMicTest(_ phase: String, _ detail: String) {
        // Both are words of FSB's own, never text from outside.
        webView.evaluateJavaScript("showMicTest('\(phase)', '\(detail)')")
    }

    private func testMic() {
        guard micTimer == nil, !micStarting else { return }
        micStarting = true
        MicCapture.shared.start { [weak self] reply in
            DispatchQueue.main.async { self?.micTestStarted(reply) }
        }
    }

    /// On the main queue, like everything below.
    private func micTestStarted(_ reply: [String: Any]) {
        micStarting = false
        refreshMic()
        guard micTimer == nil else { return }
        guard reply["ok"] as? Bool == true, let session = reply["session"] as? String else {
            showMicTest("failed", (reply["reason"] as? String) ?? "unknown")
            return
        }
        let processing = (reply["processing"] as? String) ?? "plain"
        let ends = Date().addingTimeInterval(Self.micTestSeconds)
        var after = 0
        var heard = false
        showMicTest("listening", processing)
        micTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            guard let self else { return }
            if Date() >= ends {
                self.endMicTest(session, heard ? "heard" : "silent", processing)
                return
            }
            MicCapture.shared.poll(session: session, after: after, waitMs: 0, minFrames: 1) { reply in
                DispatchQueue.main.async {
                    guard self.micTimer != nil else { return }
                    guard reply["ok"] as? Bool == true else {
                        self.endMicTest(session, "failed", (reply["reason"] as? String) ?? "unknown")
                        return
                    }
                    after = (reply["seq"] as? Int) ?? after
                    guard let pcm = Data(base64Encoded: (reply["pcm"] as? String) ?? ""), !pcm.isEmpty else { return }
                    let level = MicLevel.of(pcm: pcm)
                    if level >= Self.micHeardLevel { heard = true }
                    self.webView.evaluateJavaScript("showMicLevel(\(level))")
                }
            }
        }
    }

    private func endMicTest(_ session: String, _ phase: String, _ detail: String) {
        micTimer?.invalidate()
        micTimer = nil
        MicCapture.shared.stop(session: session)
        showMicTest(phase, detail)
    }

}
