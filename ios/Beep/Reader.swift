import Foundation
import JavaScriptCore

/// 在背景判斷一則通知是不是付款。用的是和網頁同一份 core/，規則不用寫兩次
final class Reader: @unchecked Sendable {
    struct Verdict: Codable { var ok: Bool; var why: String?; var amount: Double?; var merchant: String?
        var said: String { ok ? "\(merchant.flatMap { $0.isEmpty ? nil : $0 } ?? "沒寫店名") $\(Int(amount ?? 0))" : "沒有記：\(why ?? "")" }
    }
    static let shared = Reader()
    private let js = JSContext()!
    private let lock = NSLock()

    private init() {
        guard let u = Bundle.main.url(forResource: "core", withExtension: "js"), let code = try? String(contentsOf: u, encoding: .utf8) else { return }
        js.evaluateScript(code)
    }

    func read(_ n: Notice) -> Verdict {
        lock.lock(); defer { lock.unlock() }
        guard let d = try? JSONEncoder().encode(n), let arg = String(data: d, encoding: .utf8),
              let out = js.objectForKeyedSubscript("beepRead")?.call(withArguments: [arg])?.toString(),
              let v = try? JSONDecoder().decode(Verdict.self, from: Data(out.utf8))
        // 判斷的程式出錯時寧可收下來讓人看，也不要漏記
        else { return Verdict(ok: true, why: nil, amount: 0, merchant: "") }
        return v
    }
}
