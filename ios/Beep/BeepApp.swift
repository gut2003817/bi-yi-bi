import SwiftUI

@main
struct BeepApp: App {
    @Environment(\.scenePhase) private var phase

    init() {
        #if DEBUG
        // 給模擬器截圖和測試用：走和真的通知一樣的路
        if ProcessInfo.processInfo.arguments.contains("-sample") { Notice.samples.forEach { _ = Inbox.receive($0) } }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            BookView()
                .ignoresSafeArea()
                .onChange(of: phase) { _, now in if now == .active { NotificationCenter.default.post(name: Inbox.changed, object: nil) } }
        }
    }
}
