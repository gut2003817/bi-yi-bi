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
            // 跑測試時不開畫面，不然它會先把通知收走，測試就看不到了
            Group { if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil { BookView() } else { Color.clear } }
                .ignoresSafeArea()
                .onChange(of: phase) { _, now in if now == .active { NotificationCenter.default.post(name: Inbox.changed, object: nil); NotificationCenter.default.post(name: Bridge.back, object: nil) } }
        }
    }
}
