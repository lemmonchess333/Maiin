import SwiftUI

@main
struct TroposWatchApp: App {
    @StateObject private var router = WatchSessionRouter()

    var body: some Scene {
        WindowGroup {
            switch router.activeMode {
            case .run:
                WatchRunView(model: router.run)
            case .lift:
                WatchLiftView(model: router.lift)
            case .idle:
                WatchIdleView(releaseEnabled: router.releaseEnabled)
            }
        }
    }
}

private struct WatchIdleView: View {
    let releaseEnabled: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Tropos")
                .font(.headline)
                .foregroundStyle(Color("Lifting"))
            Text(
                releaseEnabled
                    ? "Start a run or workout on your iPhone"
                    : "Watch training is coming soon"
            )
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.horizontal, 4)
    }
}
