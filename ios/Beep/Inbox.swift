import Foundation

/// 一則通知。欄位名稱和 core/ledger.js 的 ingest 一樣
struct Notice: Codable, Equatable {
    var app: String
    var title = ""
    var body = ""
    var merchant: String?
    var amount: String?
    var card: String?
    /// 毫秒，收到通知的時間
    var at: Double

    var dict: [String: Any] {
        var d: [String: Any] = ["app": app, "title": title, "body": body, "at": at.rounded()]
        if let merchant { d["merchant"] = merchant }
        if let amount { d["amount"] = amount }
        if let card { d["card"] = card }
        return d
    }
    var json: String { (try? JSONEncoder().encode(self)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}" }
}

/// 通知進來的入口。平常直接記進帳本；帳本還打不開時先各存一檔，之後再補
enum Inbox {
    static let passed = Notification.Name("beep.passed")
    /// 測試通知用的店名。捷徑把它送回來就代表整條路是通的
    static let testShop = "嗶一筆測試"
    struct Entry: Codable { var id: String; var notice: Notice?; var skip: Skip? }
    struct Skip: Codable { var app: String; var why: String; var at: Double }

    static let home: URL = {
        let u = URL.applicationSupportDirectory.appending(path: "Beep")
        try? FileManager.default.createDirectory(at: u.appending(path: "inbox"), withIntermediateDirectories: true)
        return u
    }()
    static var bookFile: URL { home.appending(path: "book.json") }
    private static var folder: URL { home.appending(path: "inbox") }

    @discardableResult
    static func receive(_ n: Notice) async -> String {
        // 捷徑也會聽到嗶一筆自己發的「要記嗎」。不擋掉的話會一直自己叫自己
        if Ask.isOurs(n) { return "這是嗶一筆自己的通知" }
        if n.body.contains(testShop) || n.title.contains(testShop) {
            UserDefaults.standard.set(Date.now.timeIntervalSince1970, forKey: "passed")
            await MainActor.run { NotificationCenter.default.post(name: passed, object: nil) }
        }
        guard let r = Core.shared.act("ingest", n.dict) else { return keep(n) }
        if let e = r.error { return "沒有記：\(e)" }
        await Ask.post(r)
        // 就算都用通知記帳、很少打開 App，一天也會備份一次。不等它，記帳要先回報
        Task { await Backup.shared.run(.daily) }
        return r.result == "skipped" || r.result == "full" ? "沒有記：\(r.why ?? "")" : r.said ?? ""
    }

    /// 先判斷再存。不是付款的只留「來源和原因」，內文不寫進手機，驗證碼也就不會留下來
    private static func keep(_ n: Notice) -> String {
        let v = Core.shared.read(n), id = String(format: "%015.0f-", n.at) + UUID().uuidString
        let e = v.ok ? Entry(id: id, notice: n) : Entry(id: id, skip: Skip(app: String(n.app.prefix(20)), why: v.why ?? "不是交易通知", at: n.at))
        if let d = try? JSONEncoder().encode(e) { try? d.write(to: folder.appending(path: id + ".json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
        return v.ok ? "先收著，解鎖後會記進去" : "沒有記：\(v.why ?? "")"
    }
    static func waiting() -> [Entry] {
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
        return names.compactMap { (try? Data(contentsOf: folder.appending(path: $0))).flatMap { try? JSONDecoder().decode(Entry.self, from: $0) } }
    }
    /// 把先收著的補進帳本。確定存好了才刪檔
    static func catchUp() {
        for e in waiting() where !e.id.contains("/") {
            var r: Core.Out? = Core.Out()
            if let n = e.notice { r = Core.shared.act("ingest", n.dict) } else if let k = e.skip { r = Core.shared.act("skip", ["app": k.app, "why": k.why, "at": k.at.rounded()]) }
            guard r != nil, Core.shared.saved else { return }
            try? FileManager.default.removeItem(at: folder.appending(path: e.id + ".json"))
        }
    }
}
