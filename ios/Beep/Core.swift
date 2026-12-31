import Foundation
import JavaScriptCore

/// 帳本的核心。規則、分類、每一頁的數字都由 core/ 算，和網頁同一份，這裡只負責呼叫和存檔
final class Core: @unchecked Sendable {
    static let shared = Core()
    static let changed = Notification.Name("beep.changed")

    /// 動作的結果：要說的話、能不能復原、還有幾筆在等
    struct Out: Codable {
        var say, error, need, undo, result, why, id, said, cat, flag: String?
        var ask: Bool?
        var offer: [String]?
        var waiting: Int?
        /// 1 是把蜂蜜放回去，-1 是舀走
        var honey: Int?
    }
    struct Verdict: Codable { var ok: Bool; var why: String?; var amount: Double?; var merchant: String? }
    struct File: Codable { var name, text: String }

    private let js = JSContext()!
    private let lock = NSRecursiveLock()
    private var opened = false
    /// 最後一次存檔有沒有成功
    private(set) var saved = true

    private init() {
        js.exceptionHandler = { _, e in print("核心出錯：\(e?.toString() ?? "")") }
        if let u = Bundle.main.url(forResource: "core", withExtension: "js"), let code = try? String(contentsOf: u, encoding: .utf8) { js.evaluateScript(code) }
    }

    private func call(_ name: String, _ args: [Any]) -> JSValue? { js.objectForKeyedSubscript("beep")?.invokeMethod(name, withArguments: args) }
    private static func json(_ v: [String: Any]) -> String { (try? JSONSerialization.data(withJSONObject: v)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}" }
    private func decode<T: Decodable>(_ v: JSValue?) -> T? {
        guard let t = v?.toString() else { return nil }
        do { return try JSONDecoder().decode(T.self, from: Data(t.utf8)) } catch { print("\(T.self) 讀不出來：\(error) \(t.prefix(300))"); return nil }
    }
    private var now: Double { (Date.now.timeIntervalSince1970 * 1000).rounded() }

    /// 打開帳本。手機重開機後還沒解鎖過時檔案讀不到，這時絕對不能當成空的帳本存回去
    private func open() -> Bool {
        if opened { return true }
        guard FileManager.default.fileExists(atPath: Inbox.bookFile.path) else { _ = call("open", [""]); opened = true; return true }
        guard let text = try? String(contentsOf: Inbox.bookFile, encoding: .utf8) else { return false }
        if call("open", [text])?.toBool() != true {
            // 檔案壞了：留一份原樣，再從空的開始
            try? FileManager.default.copyItem(at: Inbox.bookFile, to: Inbox.home.appending(path: "book-\(Int(now)).json"))
        }
        opened = true
        return true
    }
    private func save() {
        guard let t = call("text", [])?.toString() else { saved = false; return }
        saved = (try? Data(t.utf8).write(to: Inbox.bookFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }

    func screen<T: Decodable>(_ name: String, _ q: [String: Any] = [:]) -> T? {
        lock.lock(); defer { lock.unlock() }
        guard open() else { return nil }
        return decode(call("screen", [name, Self.json(q), now]))
    }
    func file(_ name: String, _ q: [String: Any] = [:]) -> File? {
        lock.lock(); defer { lock.unlock() }
        guard open() else { return nil }
        return decode(call("file", [name, Self.json(q), now]))
    }
    /// 改帳本的事都走這裡，做完就存檔。帳本還打不開時回傳 nil
    @discardableResult
    func act(_ name: String, _ a: [String: Any] = [:]) -> Out? {
        lock.lock(); defer { lock.unlock() }
        guard open() else { return nil }
        guard let r: Out = decode(call("act", [name, Self.json(a), now])) else { return Out(error: "這個動作沒有成功") }
        if r.error == nil { save(); publish(); DispatchQueue.main.async { NotificationCenter.default.post(name: Self.changed, object: nil) } }
        return r
    }
    /// 把小工具要的那幾個數字放到共用的地方。連下個月一號的也先算好，換月時不用打開 App
    func publish() {
        lock.lock(); defer { lock.unlock() }
        guard open() else { return }
        let today = Date.now, turn = GlanceBook.monthEnd(after: today)
        guard let a = glance(today), let b = glance(turn) else { return }
        GlanceBook(now: a, next: b, turn: turn, green: Tint.green).put()
    }
    private func glance(_ d: Date) -> Glance? {
        guard let h: Home = decode(call("screen", ["home", "{}", (d.timeIntervalSince1970 * 1000).rounded()])) else { return nil }
        return Glance(title: h.spentTitle, spent: h.spent, budget: h.budget, total: h.budgetText, jar: h.jar, over: h.over, capped: h.capped, waiting: h.waiting)
    }
    /// 不用打開帳本也能判斷一則通知是不是付款
    func read(_ n: Notice) -> Verdict {
        lock.lock(); defer { lock.unlock() }
        // 判斷的程式出錯時寧可收下來讓人看，也不要漏記
        return decode(call("read", [n.json])) ?? Verdict(ok: true)
    }
    /// 測試用：重新從檔案讀
    func reopen() { lock.lock(); opened = false; lock.unlock() }
}
