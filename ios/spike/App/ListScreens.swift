import SwiftUI

/// 600 rows that are all there at once, so that a read of the tree is large (D-42). Each row is a container with its text
/// in it, as in most apps: 1,200 nodes and a few around them.
struct EagerScreen: View {
    var body: some View {
        ScrollView {
            VStack {
                ForEach(0..<600, id: \.self) { number in
                    HStack {
                        Text("Eager \(number)")
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("eager-\(number)")
                }
            }
        }
    }
}

/// 500 rows of which the system keeps only those near the screen, and gives their cells to others (S6).
struct RecycledScreen: View {
    var body: some View {
        List(0..<500, id: \.self) { number in
            Text("Row \(number)")
                .accessibilityIdentifier("row-\(number)")
        }
    }
}
