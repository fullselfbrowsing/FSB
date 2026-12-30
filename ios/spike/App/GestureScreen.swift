import SwiftUI
import UIKit

/// The banner of a message lies over this much of the top for some seconds, and takes what is pressed there.
private let bannerHeight: CGFloat = 100

/// What a hold, a swipe, a drag and a path of several points act on, each with a count of those that arrived (S7).
struct GestureScreen: View {
    @State private var holds = 0
    @State private var swipes = 0
    @State private var drops = 0
    @State private var way = CGSize.zero
    @State private var dropArea = CGRect.zero

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 24) {
                Text("\(holds)").accessibilityIdentifier("longPressCount")
                Text("\(swipes)").accessibilityIdentifier("swipeCount")
                Text("\(drops)").accessibilityIdentifier("dropCount")
            }
            block("Hold", width: 300)
                .onLongPressGesture(minimumDuration: 0.5) { holds += 1 }
                .accessibilityIdentifier("longPressTarget")
            block("Swipe", width: 300)
                .gesture(DragGesture(minimumDistance: 20).onEnded { if abs($0.translation.width) > 40 { swipes += 1 } })
                .accessibilityIdentifier("swipeTarget")
            HStack(spacing: 140) {
                block("Item", width: 80)
                    .offset(way)
                    .gesture(DragGesture(coordinateSpace: .global).onChanged { way = $0.translation }.onEnded {
                        way = .zero
                        if dropArea.contains($0.location) { drops += 1 }
                    })
                    .accessibilityIdentifier("dragItem")
                block("Zone", width: 80)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { dropArea = $0 }
                    .accessibilityIdentifier("dropZone")
            }
            PathCanvas().frame(width: 320, height: 300)
            Spacer()
        }
        .padding(.top, bannerHeight)
    }

    private func block(_ name: String, width: CGFloat) -> some View {
        Text(name).frame(width: width, height: 56).background(.gray)
    }
}

/// Two pages, with the second one open. The number above them says which is shown, also while one slides over the other.
struct BackScreen: View {
    @State private var path = [2]

    var body: some View {
        VStack {
            Text("\(path.count + 1)").accessibilityIdentifier("pageShown")
            NavigationStack(path: $path) {
                NavigationLink("Second page", value: 2)
                    .accessibilityIdentifier("openSecondPage")
                    .navigationTitle("First page")
                    .navigationDestination(for: Int.self) { _ in Text("Nothing here") }
            }
        }
        .padding(.top, bannerHeight)
    }
}

/// Five zones, how many of them the last touch went through, and how many touches there were.
private struct PathCanvas: UIViewRepresentable {
    func makeUIView(context: Context) -> Canvas { Canvas() }
    func updateUIView(_ canvas: Canvas, context: Context) {}

    final class Canvas: UIView {
        private let label = UILabel(frame: CGRect(x: 0, y: 270, width: 60, height: 30))
        private let touchLabel = UILabel(frame: CGRect(x: 260, y: 270, width: 60, height: 30))
        private var touchCount = 0 {
            didSet { touchLabel.text = "\(touchCount)" }
        }
        private let zones = [(0, 0), (260, 40), (0, 100), (260, 160), (130, 230)].map { UIView(frame: CGRect(x: $0.0, y: $0.1, width: 60, height: 60)) }
        private var visited: Set<Int> = [] {
            didSet { label.text = "\(visited.count)" }
        }

        init() {
            super.init(frame: .zero)
            backgroundColor = .lightGray
            accessibilityIdentifier = "pathCanvas"
            label.text = "0"
            label.accessibilityIdentifier = "zonesVisited"
            touchLabel.text = "0"
            touchLabel.accessibilityIdentifier = "pathCount"
            addSubview(label)
            addSubview(touchLabel)
            for (index, zone) in zones.enumerated() {
                zone.backgroundColor = .orange
                zone.isUserInteractionEnabled = false
                zone.isAccessibilityElement = true
                zone.accessibilityIdentifier = "zone-\(index + 1)"
                addSubview(zone)
            }
        }

        required init?(coder: NSCoder) { nil }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
            visited = []
            follow(touches, event)
        }

        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { follow(touches, event) }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
            follow(touches, event)
            touchCount += 1
        }

        /// iOS gives several places of a quick touch at once.
        private func follow(_ touches: Set<UITouch>, _ event: UIEvent?) {
            for touch in touches.flatMap({ event?.coalescedTouches(for: $0) ?? [$0] }) {
                for (index, zone) in zones.enumerated() where zone.frame.contains(touch.location(in: self)) { visited.insert(index) }
            }
        }
    }
}
