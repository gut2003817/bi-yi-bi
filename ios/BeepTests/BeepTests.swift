import WebKit
import XCTest
@testable import Beep

/// 在真的 iOS 模擬器裡跑。直接呼叫捷徑會呼叫的動作，再看帳本收到什麼
final class BeepTests: XCTestCase {
    override func setUp() { Inbox.done(Inbox.waiting().map(\.id)); try? FileManager.default.removeItem(at: Inbox.home.appending(path: "book.json")) }

    private func send(_ app: String, _ title: String, _ body: String) async throws -> String? {
        let i = ReceiveNotice(); i.app = app; i.heading = title; i.message = body
        return try await i.perform().value
    }

    func test捷徑動作收得到付款() async throws {
        let said = try await send("示範銀行", "消費通知", "您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡")
        XCTAssertEqual(said, "路易莎咖啡 $350")
        XCTAssertEqual(Inbox.waiting().compactMap(\.notice).count, 1)
    }

    func test驗證碼不會寫進手機() async throws {
        let said = try await send("示範銀行", "安全通知", "您的驗證碼為 482913，請勿告訴別人")
        XCTAssertEqual(said, "沒有記：驗證碼")
        let all = try FileManager.default.contentsOfDirectory(at: Inbox.home.appending(path: "inbox"), includingPropertiesForKeys: nil).map { try String(contentsOf: $0, encoding: .utf8) }.joined()
        XCTAssertFalse(all.contains("482913")); XCTAssertTrue(all.contains("驗證碼"))
    }

    func test測試通知會回報通了_也進待記錄() async throws {
        UserDefaults.standard.removeObject(forKey: "passed")
        _ = try await send("", "消費通知", "消費 NT$1，商店:嗶一筆測試")
        XCTAssertGreaterThan(UserDefaults.standard.double(forKey: "passed"), 0); XCTAssertEqual(Inbox.waiting().compactMap(\.notice).count, 1)
    }

    func testApplePay交易() async throws {
        let i = ReceiveApplePay(); i.merchant = "全聯福利中心"; i.amount = "NT$286"; i.card = "示範卡"
        let said = try await i.perform().value
        XCTAssertEqual(said, "全聯福利中心 $286")
    }

    func test同時來二十則都留著() async throws {
        try await withThrowingTaskGroup(of: Void.self) { g in
            for n in 1...20 { g.addTask { let i = ReceiveNotice(); i.app = "示範銀行"; i.heading = "消費通知"; i.message = "消費 \(n * 10) 元，商店:店\(n)"; _ = try await i.perform() } }
            try await g.waitForAll()
        }
        XCTAssertEqual(Inbox.waiting().compactMap(\.notice).count, 20)
    }

    @MainActor func test打開後進待記錄_記下去_重開還在() async throws {
        _ = try await send("LINE", "LINE錢包", "LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫")
        _ = try await send("示範銀行", "消費通知", "您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫")
        _ = try await send("示範銀行", "消費通知", "您的信用卡末四碼1234消費新臺幣520元，商店:小日子")
        let a = Bridge(), w = a.make(); w.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        try await wait(w, "document.querySelectorAll('.todo').length===2")          // 前兩則是同一筆，併起來
        try await wait(w, "document.querySelector('.ent.gray>b')?.textContent==='$35'||document.querySelector('.ent.gray>b')?.textContent==='$520'")
        XCTAssertTrue(Inbox.waiting().isEmpty, "收進帳本後收件匣要清空")
        _ = try await w.evaluateJavaScript("[...document.querySelectorAll('.todo')].find(x=>x.textContent.includes('統一超商')).querySelector('[data-rec]').click()")
        try await wait(w, "document.querySelectorAll('.todo').length===1&&document.querySelectorAll('.ent:not(.gray)').length===1")
        // App 開著的時候又來一則
        _ = try await send("示範銀行", "消費通知", "您的信用卡末四碼1234消費新臺幣88元，商店:統一超商-天鑫")
        try await wait(w, "document.querySelectorAll('.todo').length===2&&[...document.querySelectorAll('.todo')].some(x=>x.textContent.includes('$88')&&x.querySelector('select').value==='超商'&&x.textContent.includes('你上次這樣歸'))")
        let b = Bridge(), w2 = b.make(); w2.frame = w.frame
        try await wait(w2, "document.querySelectorAll('.todo').length===2&&document.querySelectorAll('.ent:not(.gray)').length===1")
    }

    @MainActor private func wait(_ w: WKWebView, _ js: String, line: UInt = #line) async throws {
        for _ in 0..<900 { if (try? await w.evaluateJavaScript("!!(\(js))")) as? Bool == true { return }; try await Task.sleep(for: .milliseconds(100)) }
        let seen = try? await w.evaluateJavaScript("document.body.innerText.slice(0,600)")
        XCTFail("等不到：\(js)\n畫面：\(seen ?? "")", line: line)
    }
}
