import Foundation
import UserNotifications

/// 一則通知。欄位名稱和 core/ledger.js 的 ingest 一樣，直接交給網頁那邊處理
struct Notice: Codable, Equatable {
    var app: String
    var title = ""
    var body = ""
    var merchant: String?
    var amount: String?
    var card: String?
    /// 毫秒，收到通知的時間
    var at: Double

    static var samples: [Notice] {
        let now = Date().timeIntervalSince1970 * 1000
        return [
            Notice(app: "LINE", title: "LINE錢包", body: "LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫 回饋: 1 點", at: now - 60_000),
            Notice(app: "示範銀行", title: "消費通知", body: "您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫", at: now - 30_000),
            Notice(app: "示範銀行", title: "消費通知", body: "您的信用卡末四碼1234消費新臺幣520元，商店:小日子", at: now - 3_600_000),
            Notice(app: "示範銀行", title: "安全通知", body: "您的驗證碼為 482913，請勿告訴別人", at: now - 20_000),
        ]
    }
}

/// 通知先放在這裡，打開 App 時再收進帳本。一則一個檔案，同時來兩則也不會互相蓋掉
enum Inbox {
    static let changed = Notification.Name("beep.inbox")
    static let passed = Notification.Name("beep.passed")
    /// 測試通知用的店名。捷徑把它送回來就代表整條路是通的，不用真的記一筆
    static let testShop = "嗶一筆測試"
    struct Entry: Codable { var id: String; var notice: Notice?; var skip: Skip? }
    struct Skip: Codable { var app: String; var why: String; var at: Double }

    static let home: URL = {
        let u = URL.applicationSupportDirectory.appending(path: "Beep")
        try? FileManager.default.createDirectory(at: u.appending(path: "inbox"), withIntermediateDirectories: true)
        return u
    }()
    private static var folder: URL { home.appending(path: "inbox") }
    private static var bookFile: URL { home.appending(path: "book.json") }

    /// 先判斷再存。不是付款的只留「來源和原因」，內文不寫進手機，驗證碼也就不會留下來
    @discardableResult
    static func receive(_ n: Notice) -> Reader.Verdict {
        if n.body.contains(testShop) || n.title.contains(testShop) {
            UserDefaults.standard.set(Date.now.timeIntervalSince1970 * 1000, forKey: "passed")
            DispatchQueue.main.async { NotificationCenter.default.post(name: passed, object: nil) }
            return Reader.Verdict(ok: true, why: nil, amount: 1, merchant: testShop)
        }
        let v = Reader.shared.read(n), id = String(format: "%015.0f-", n.at) + UUID().uuidString
        let e = v.ok ? Entry(id: id, notice: n) : Entry(id: id, skip: Skip(app: String(n.app.prefix(20)), why: v.why ?? "不是交易通知", at: n.at))
        if let d = try? JSONEncoder().encode(e) {
            // 鎖定螢幕時也要寫得進去，所以用「開機後解鎖過一次」的保護等級
            try? d.write(to: folder.appending(path: id + ".json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
        UserDefaults.standard.set(["app": n.app, "at": n.at, "said": v.said], forKey: "last")
        if v.ok { badge(UserDefaults.standard.integer(forKey: "badge") + 1) }
        DispatchQueue.main.async { NotificationCenter.default.post(name: changed, object: nil) }
        return v
    }

    static func waiting() -> [Entry] {
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
        return names.compactMap { (try? Data(contentsOf: folder.appending(path: $0))).flatMap { try? JSONDecoder().decode(Entry.self, from: $0) } }
    }
    /// 網頁確定收進帳本、存好了，才刪
    static func done(_ ids: [String]) {
        for id in ids where !id.contains("/") { try? FileManager.default.removeItem(at: folder.appending(path: id + ".json")) }
    }

    static func loadBook() -> String? { try? String(contentsOf: bookFile, encoding: .utf8) }
    static func saveBook(_ text: String) -> Bool {
        (try? Data(text.utf8).write(to: bookFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }

    static func badge(_ n: Int) {
        UserDefaults.standard.set(n, forKey: "badge")
        UNUserNotificationCenter.current().setBadgeCount(n)
    }
}
