import SwiftUI
import UserNotifications

@main
struct BeepApp: App {
    @Environment(\.scenePhase) private var phase
    @State private var store: Store
    @AppStorage("tint") private var tint = ""
    private let testing = ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil

    init() {
        // 整個 App 都是中文。手機是英文介面時，標點和字形也照台灣的排（下次打開生效）
        UserDefaults.standard.set(["zh-Hant-TW"], forKey: "AppleLanguages")
        // 要在啟動時就接手，從通知按「記錄」把 App 在背景叫起來時才收得到
        UNUserNotificationCenter.current().delegate = Desk.shared
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-sample") { Sample.fill() }
        #endif
        _store = State(initialValue: Store())
    }

    var body: some Scene {
        WindowGroup {
            Group { if testing { Color.clear } else { root } }
                .environment(store).environment(\.timeZone, TimeZone(identifier: "Asia/Taipei")!).environment(\.locale, Locale(identifier: "zh-Hant-TW"))
                // 手機是英文介面時，標點也要照中文排
                .typesettingLanguage(Locale.Language(identifier: "zh-Hant"))
                .onChange(of: phase) { _, now in if testing { return }; if now == .active { store.woke() } else if now == .background { Backup.leaving() } }
                .onReceive(NotificationCenter.default.publisher(for: Core.changed)) { _ in if !testing, phase == .active { store.reload() } }
                .onChange(of: tint) { _, _ in Core.shared.publish() }
                .onReceive(NotificationCenter.default.publisher(for: Inbox.passed)) { _ in store.heard() }
                .onReceive(NotificationCenter.default.publisher(for: Desk.opened)) { _ in store.tab = .book; store.go(day: "") }
        }
    }
    @ViewBuilder private var root: some View {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-widgets") { WidgetGallery() } else { RootView().id(tint) }
        #else
        RootView().id(tint)
        #endif
    }
}

#if DEBUG
/// 給模擬器截圖用的帳，走和真的一樣的路
enum Sample {
    static func fill() {
        let c = Core.shared, now = Date.now.timeIntervalSince1970 * 1000, day = 864e5
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.timeZone = TimeZone(identifier: "Asia/Taipei"); f.locale = Locale(identifier: "en_US_POSIX")
        c.act("wipe")
        for (ago, shop, n, cat) in [(0.0, "巷口咖啡", 65.0, "咖啡飲料"), (0, "阿義小館", 180, "餐飲"), (1, "全聯", 432, "生活用品"), (2, "路易莎咖啡", 95, "咖啡飲料"), (3, "台灣高鐵", 700, "交通"), (5, "誠品書店", 560, "學習"), (8, "阿義小館", 160, "餐飲"), (32, "Netflix", 390, "娛樂訂閱"), (2, "Netflix", 390, "娛樂訂閱"), (62, "Netflix", 390, "娛樂訂閱"), (33, "全聯", 610, "生活用品")] {
            c.act("add", ["amount": n, "merchant": shop, "cat": cat, "day": f.string(from: Date(timeIntervalSince1970: (now - ago * day) / 1000))])
        }
        let meals: [(Double, String, Double, [Person])] = [(4.0, "慶生火鍋", 2000.0, [Person(name: "小美", amount: 650), Person(name: "阿哲")]), (6, "KTV", 1200, [Person(name: "小美"), Person(name: "小安", paid: true, back: now - 2 * day)]), (9, "巷口麵", 300, [Person(name: "小美", paid: true, back: now - 7 * day)])]
        for (ago, shop, n, who) in meals {
            c.act("add", ["amount": n, "merchant": shop, "cat": "餐飲", "day": f.string(from: Date(timeIntervalSince1970: (now - ago * day) / 1000)), "split": ["people": who.map(\.dict)]])
        }
        c.act("budgets", ["list": [["name": "餐飲", "value": 3000], ["name": "咖啡飲料", "value": 800]] as [[String: Any]]])
        for n in [Notice(app: "LINE", title: "LINE錢包", body: "LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫 回饋: 1 點", at: now - 60_000), Notice(app: "示範銀行", title: "消費通知", body: "您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫", at: now - 30_000), Notice(app: "示範銀行", title: "消費通知", body: "您的信用卡末四碼1234消費新臺幣520元，商店:小日子", at: now - 3_600_000), Notice(app: "示範銀行", title: "安全通知", body: "您的驗證碼為 482913，請勿告訴別人", at: now - 20_000)] { c.act("ingest", n.dict) }
    }
}
/// 給模擬器截圖用：把小工具照真的大小排在一起看
struct WidgetGallery: View {
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                HStack(spacing: 14) { tile(GlanceBook.load()?.now, false); tile(one(waiting: 0, jar: 0.9), false) }
                tile(GlanceBook.load()?.now, true)
                tile(one(waiting: 12, jar: 0, over: true), true)
                HStack(spacing: 14) { tile(one(waiting: 0, jar: 0, capped: false), false); tile(nil, false) }
                HStack(spacing: 14) { tile(one(waiting: 3, jar: 0.4), false, plain: true); tile(one(waiting: 0, jar: 0.4), false, night: true) }
            }.padding(.vertical, 20).frame(maxWidth: .infinity)
        }.background(Color(UIColor.systemGray4))
    }
    private func one(waiting: Int, jar: Double, over: Bool = false, capped: Bool = true) -> Glance {
        Glance(title: "12 月花了", spent: over ? "128,450" : "2,812", budget: capped ? (over ? "-12,300" : "3,420") : "還沒設", total: capped ? "一共 3,800" : "按這裡設定", jar: jar, over: over, capped: capped, waiting: waiting)
    }
    private func tile(_ g: Glance?, _ wide: Bool, plain: Bool = false, night: Bool = false) -> some View {
        GlanceFace(glance: g, wide: wide, plain: plain, wear: night ? .nightcap : .none)
            .padding(16).frame(width: wide ? 338 : 158, height: 158).background(Color.box, in: .rect(cornerRadius: 24))
    }
}
#endif
