import AVFoundation
import SwiftUI
import XCTest
@testable import Beep

/// 在真的 iOS 模擬器裡跑。直接呼叫捷徑會呼叫的動作，再看帳本收到什麼
final class BeepTests: XCTestCase {
    override func setUp() { Core.shared.act("wipe") }
    private var home: Home { Core.shared.screen("home")! }

    @discardableResult
    private func send(_ app: String, _ title: String, _ body: String) async throws -> String? {
        let i = ReceiveNotice(); i.app = app; i.heading = title; i.message = body
        return try await i.perform().value
    }

    /// AltStore 拿 Info.plist 的名稱去登記，只收英文和數字
    func test名稱是英文才裝得起來() throws {
        let app = Bundle.main
        let widget = try XCTUnwrap(Bundle(url: app.bundleURL.appending(path: "PlugIns/BeepWidget.appex")))
        for b in [app, widget] {
            let raw = try XCTUnwrap(b.infoDictionary?["CFBundleDisplayName"] as? String)
            XCTAssertNotNil(raw.wholeMatch(of: /[A-Za-z0-9]+/), raw)
            XCTAssertEqual(b.localizedInfoDictionary?["CFBundleDisplayName"] as? String, "Beep")
        }
    }

    func test捷徑動作收得到付款() async throws {
        let said = try await send("示範銀行", "消費通知", "您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡")
        XCTAssertEqual(said, "路易莎咖啡 $350"); XCTAssertEqual(home.waiting, 1); XCTAssertEqual(home.cards.first?.cat, "咖啡飲料")
    }
    func test驗證碼不會寫進手機() async throws {
        let said = try await send("示範銀行", "安全通知", "您的驗證碼為 482913，請勿告訴別人")
        XCTAssertEqual(said, "沒有記：驗證碼"); XCTAssertEqual(home.waiting, 0)
        XCTAssertFalse(try String(contentsOf: Inbox.bookFile, encoding: .utf8).contains("482913"))
    }
    func test嗶一筆自己的通知不會再記一次() async throws {
        for name in ["嗶一筆", "Beep"] { try await send(name, Ask.title, "路易莎咖啡 $350，咖啡飲料\n長按就能直接記錄"); XCTAssertEqual(home.waiting, 0) }
        try await send("", "", "\(Ask.title)\n路易莎咖啡 NT$350"); XCTAssertEqual(home.waiting, 0)
    }
    func test測試通知會回報通了_也進待記錄() async throws {
        UserDefaults.standard.removeObject(forKey: "passed")
        try await send("", "消費通知", "消費 NT$1，商店:嗶一筆測試")
        XCTAssertGreaterThan(UserDefaults.standard.double(forKey: "passed"), 0); XCTAssertEqual(home.waiting, 1)
    }
    func test通知上的按鈕_記錄_寫備註_略過_選分類() async throws {
        for (i, shop) in ["路易莎咖啡", "全聯", "麥當勞"].enumerated() { try await send("示範銀行", "消費通知", "消費新臺幣\(100 + i)元，商店:\(shop)") }
        try await send("示範銀行", "消費通知", "消費新臺幣99元，商店:阿土伯")
        let id = Dictionary(uniqueKeysWithValues: home.cards.map { ($0.shop, $0.id) })
        await Ask.answer("rec", id: id["路易莎咖啡"]!, note: nil); await Ask.answer("note", id: id["全聯"]!, note: "跟小美買"); await Ask.answer("skip", id: id["麥當勞"]!, note: nil); await Ask.answer("cat:餐飲", id: id["阿土伯"]!, note: nil)
        XCTAssertEqual(home.waiting, 0); XCTAssertEqual(home.lines.count, 3); XCTAssertTrue(home.lines.contains { $0.sub.contains("跟小美買") })
    }
    func testApplePay交易() async throws {
        let i = ReceiveApplePay(); i.merchant = "全聯福利中心"; i.amount = "NT$286"; i.card = "示範卡"
        let said = try await i.perform().value; XCTAssertEqual(said, "全聯福利中心 $286")
    }
    func test同時來二十則都留著() async throws {
        try await withThrowingTaskGroup(of: Void.self) { g in
            for n in 1...20 { g.addTask { let i = ReceiveNotice(); i.app = "示範銀行"; i.heading = "消費通知"; i.message = "消費 \(n * 10) 元，商店:店\(n)"; _ = try await i.perform() } }
            try await g.waitForAll()
        }
        XCTAssertEqual(home.waiting, 20); Core.shared.reopen(); XCTAssertEqual(home.waiting, 20)
    }
    func test舊帳本打得開_壞掉的會留一份() throws {
        // 網頁版存下來的樣子
        let row = #"{"id":"a1","hash":"a1","at":1798600000000,"status":"done","type":"spend","amount":85,"cur":"TWD","merchant":"天鑫","cat":"超商","how":"","why":"","card":"","apps":["手動"],"claim":false,"note":"","raw":"","flag":"","b":1,"f":{}}"#
        try #"{"v":1,"rows":[\#(row)],"learned":{"天鑫":{"超商":2}},"skipped":[],"budgets":{},"rules":{},"ignore":{},"clk":{},"wiped":0,"hi":1}"#.write(to: Inbox.bookFile, atomically: true, encoding: .utf8)
        Core.shared.reopen(); let h: Hint = Core.shared.screen("add", ["name": "天鑫"])!; XCTAssertEqual(h.cat, "超商")
        let c: Count = Core.shared.screen("data")!; XCTAssertEqual(c.count, 1)
        try "{壞掉".write(to: Inbox.bookFile, atomically: true, encoding: .utf8); Core.shared.reopen(); XCTAssertEqual(home.waiting, 0)
        let kept = try FileManager.default.contentsOfDirectory(atPath: Inbox.home.path).filter { $0.hasPrefix("book-") }; XCTAssertFalse(kept.isEmpty)
        for k in kept { try FileManager.default.removeItem(at: Inbox.home.appending(path: k)) }
    }
    func test每一頁都讀得出來() throws {
        Sample.fill()
        let c = Core.shared
        XCTAssertNotNil(c.screen("spend") as Spend?); XCTAssertNotNil(c.screen("list") as Listing?); XCTAssertNotNil(c.screen("fixed") as Fixed?); XCTAssertNotNil(c.screen("rules") as Rules?); XCTAssertNotNil(c.screen("phone") as Phone?); XCTAssertNotNil(c.screen("budgets") as Budgets?); XCTAssertNotNil(c.screen("data") as Count?); XCTAssertNotNil(c.screen("debts") as Debts?); XCTAssertNotNil(c.screen("share", ["amount": 100, "people": [Person().dict]]) as Share?)
        XCTAssertNotNil(c.screen("row", ["id": home.cards[0].id]) as Entry?); XCTAssertNotNil(c.screen("bill", ["text": ""]) as Bill?)
        let b: Bill? = c.screen("bill", ["text": "12/03　統一超商　85\n12/04　全聯　120"]); XCTAssertEqual(b?.result?.billOnly.count, 2)
        XCTAssertNotNil(c.file("csv")); XCTAssertNotNil(c.file("backup")); XCTAssertNotNil(c.file("rules"))
    }
    private func folder(_ name: String = "備份") throws -> URL {
        let u = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString).appending(path: name)
        try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true); return u
    }
    private func files(_ u: URL) throws -> [String] { try FileManager.default.contentsOfDirectory(atPath: u.path).sorted() }
    func test自動備份_重裝後還原得回來() async throws {
        let dir = try folder(); let b = Backup.shared; await b.stop()
        let none = try await b.choose(dir); XCTAssertNil(none)
        let empty = await b.run(.now); XCTAssertFalse(empty); XCTAssertEqual(try files(dir), [], "空的帳本不該備份")
        Sample.fill(); let c: Count = Core.shared.screen("data")!
        let ok = await b.run(.now); XCTAssertTrue(ok); XCTAssertEqual(try files(dir).count, 1); XCTAssertEqual(Backup.plan?.place, "備份")
        // 同一天再存，蓋掉自己那份就好
        Core.shared.act("add", ["amount": 50, "merchant": "全聯", "cat": "生活用品"]); await b.run(.changed); XCTAssertEqual(try files(dir).count, 1)
        // 刪掉 App 重裝：帳和設定都沒了，選回同一個資料夾
        await b.stop(); Core.shared.act("wipe")
        let got = try await b.choose(dir); let f = try XCTUnwrap(got); XCTAssertNil(Core.shared.act("restore", ["text": f.text])?.error)
        let after: Count = Core.shared.screen("data")!; XCTAssertEqual(after.count, c.count + 1)
        // 以前那份不是這次安裝存的，不能蓋掉
        let old = try Data(contentsOf: dir.appending(path: f.name)); await b.run(.now)
        XCTAssertEqual(try files(dir).count, 2); XCTAssertEqual(try Data(contentsOf: dir.appending(path: f.name)), old)
        await b.stop()
    }
    func test自動備份_只清自己舊的_資料夾不見會說() async throws {
        let dir = try folder(); let b = Backup.shared; await b.stop(); Sample.fill()
        for n in 10..<30 { try Data("x".utf8).write(to: dir.appending(path: "別的檔案-\(n).json")) }
        _ = try await b.choose(dir); var p = try XCTUnwrap(Backup.plan)
        for n in 10..<24 { let f = "嗶一筆-備份-2020-01-\(n).json"; p.mine.append(f); try Data("x".utf8).write(to: dir.appending(path: f)) }
        UserDefaults.standard.set(try JSONEncoder().encode(p), forKey: "backup")
        await b.run(.now)
        let left = try files(dir); XCTAssertEqual(left.filter { $0.hasPrefix("別的") }.count, 20); XCTAssertEqual(left.filter { $0.hasPrefix("嗶一筆") }.count, Backup.keep); XCTAssertFalse(left.contains("嗶一筆-備份-2020-01-10.json"))
        try FileManager.default.removeItem(at: dir)
        let ok = await b.run(.now); XCTAssertFalse(ok); XCTAssertEqual(Backup.plan?.failed, true)
        await b.stop()
    }
    func test記帳的聲音播得出來() throws { XCTAssertEqual(try AVAudioPlayer(data: Chirp.scoop.wav).duration, 0.62, accuracy: 0.02); XCTAssertEqual(try AVAudioPlayer(data: Chirp.pour.wav).duration, 0.22, accuracy: 0.02) }
    @MainActor func test刪掉紀錄會把蜂蜜放回去() async throws {
        let s = Store(); s.act("budgets", ["list": [["name": "咖啡飲料", "value": 900]] as [[String: Any]]])
        s.act("add", ["amount": 450, "merchant": "路易莎咖啡", "cat": "咖啡飲料"]); XCTAssertEqual(s.honey, 0.5, accuracy: 0.01); XCTAssertEqual(s.scoop.count, 0)
        let id = try XCTUnwrap(s.home?.lines.first?.id)
        s.skip(id); try await Task.sleep(for: .seconds(0.7))
        XCTAssertEqual(s.scoop.count, 1); XCTAssertTrue(s.scoop.pour); XCTAssertEqual(s.honey, 0.5, accuracy: 0.01, "還沒倒進去，先不要變多")
        try await Task.sleep(for: .seconds(2.2)); XCTAssertFalse(s.flying); XCTAssertEqual(s.honey, 1, accuracy: 0.01)
        s.undo(try XCTUnwrap(s.toast?.undo)); try await Task.sleep(for: .seconds(2.5))
        XCTAssertEqual(s.scoop.count, 2); XCTAssertFalse(s.scoop.pour); XCTAssertEqual(s.honey, 0.5, accuracy: 0.01)
        // 略過待記錄沒有動到花費，不用飛
        Core.shared.act("ingest", Notice(app: "示範銀行", title: "消費通知", body: "消費新臺幣85元，商店:路易莎咖啡", at: Date.now.timeIntervalSince1970 * 1000).dict)
        s.reload(); s.skip(try XCTUnwrap(s.home?.cards.first?.id)); try await Task.sleep(for: .seconds(0.7)); XCTAssertEqual(s.scoop.count, 2)
    }
    @MainActor func test每種記法都會舀蜂蜜() async throws {
        Core.shared.act("ingest", Notice(app: "示範銀行", title: "消費通知", body: "消費新臺幣85元，商店:路易莎咖啡", at: Date.now.timeIntervalSince1970 * 1000).dict)
        let s = Store(); s.record(s.home!.cards[0]); try await Task.sleep(for: .seconds(0.3)); XCTAssertEqual(s.scoop.count, 1, "沒設預算也要有")
        s.act("add", ["amount": 50, "merchant": "全聯", "cat": "生活用品"], beep: true, quiet: true); try await Task.sleep(for: .seconds(1)); XCTAssertEqual(s.scoop.count, 2)
        s.act("budgets", ["list": [["name": "餐飲", "value": 1000]] as [[String: Any]]]); XCTAssertEqual(s.scoop.count, 2, "設預算不用舀")
        try await Task.sleep(for: .seconds(2.2)); s.act("add", ["amount": 500, "merchant": "阿義小館", "cat": "餐飲"], beep: true); try await Task.sleep(for: .seconds(0.3))
        XCTAssertEqual(s.scoop.count, 3); XCTAssertTrue(s.flying); XCTAssertEqual(s.honey, 1, accuracy: 0.01, "小嗶還沒到，蜂蜜先不要降")
        try await Task.sleep(for: .seconds(2.2)); XCTAssertFalse(s.flying); XCTAssertEqual(s.honey, 0.5, accuracy: 0.01)
    }
    func test記一筆就能分帳() throws {
        let r = Core.shared.act("add", ["amount": 900, "merchant": "阿義小館", "cat": "餐飲", "split": ["people": [["name": "小美", "paid": false], ["name": "", "paid": false]]]])
        XCTAssertNil(r?.error); XCTAssertEqual(home.spent, "300")
        let d: Debts = try XCTUnwrap(Core.shared.screen("debts")); XCTAssertEqual(d.people.count, 2); XCTAssertEqual(home.owed, "$600")
    }
    @MainActor func test每個人分不同的錢_還了和復原() throws {
        let s = Store(), people = [Person(name: "小美", amount: 400), Person(name: "阿哲")]
        XCTAssertNotNil(s.act("add", ["amount": 300, "merchant": "阿義小館", "cat": "餐飲", "split": ["people": people.map(\.dict)]]).error, "分出去的比總額多")
        XCTAssertNil(s.act("add", ["amount": 900, "merchant": "阿義小館", "cat": "餐飲", "split": ["people": people.map(\.dict)]]).error); XCTAssertEqual(s.home?.spent, "250")
        func debts() throws -> Debts { try XCTUnwrap(Core.shared.screen("debts")) }
        XCTAssertEqual(try debts().people.map(\.cash), ["$400", "$250"])
        // 打開來再存一次，金額要還在
        let x = try XCTUnwrap(try debts().people.first?.open.first), e: Entry = try XCTUnwrap(Core.shared.screen("row", ["id": x.id])); XCTAssertEqual(e.people, people)
        s.act("paid", ["id": x.id, "i": x.i]); XCTAssertEqual(try debts().total, "$250"); XCTAssertEqual(try debts().people.last?.back.count, 1)
        s.undo(try XCTUnwrap(s.toast?.undo)); XCTAssertEqual(try debts().total, "$650")
        s.act("settle", ["name": "小美"]); Core.shared.reopen(); XCTAssertEqual(try debts().total, "$250")
    }
    func test用AltStore裝也找得到共用的櫃子() {
        let base = Shelf.base, id = "com.gut2003817.beep"
        XCTAssertEqual(Shelf.names([], id), [base]); XCTAssertEqual(Shelf.names([], id + ".widget"), [base]); XCTAssertEqual(Shelf.group, base)
        XCTAssertEqual(Shelf.names([], id + ".AB12CD34EF"), [base, base + ".AB12CD34EF"])
        XCTAssertEqual(Shelf.names([], id + ".AB12CD34EF.widget"), [base, base + ".AB12CD34EF"])
        XCTAssertEqual(Shelf.names([base + ".AB12CD34EF", "group.other"], "x"), [base, base + ".AB12CD34EF"])
    }
    func test小工具拿得到數字_換月會歸零() async throws {
        XCTAssertNotNil(FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Shelf.group), "App Group 沒有設好，小工具會讀不到")
        Sample.fill()
        let b = try XCTUnwrap(GlanceBook.load()), h = home
        XCTAssertEqual(b.now.spent, h.spent); XCTAssertEqual(b.now.budget, h.budget); XCTAssertEqual(b.now.waiting, h.waiting); XCTAssertTrue(b.now.capped); XCTAssertGreaterThan(b.now.waiting, 0)
        XCTAssertEqual(b.at(b.turn.addingTimeInterval(-1)), b.now); XCTAssertEqual(b.at(b.turn), b.next); XCTAssertEqual(b.next.spent, "0"); XCTAssertEqual(b.next.jar, 1); XCTAssertEqual(b.next.waiting, b.now.waiting)
        // 記掉一筆，小工具的待記錄也要少一筆
        await Ask.answer("skip", id: h.cards[0].id, note: nil); XCTAssertEqual(GlanceBook.load()?.now.waiting, h.waiting - 1)
    }
    func test小工具會在換月和戴睡帽的時間更新() {
        let cal = Calendar.current, noon = cal.date(bySettingHour: 12, minute: 0, second: 0, of: .now)!, turn = noon.addingTimeInterval(3600)
        let m = GlanceBook.moments(from: noon, turn: turn); XCTAssertEqual(m.first, noon); XCTAssertEqual(m, m.sorted()); XCTAssertTrue(m.contains(turn))
        XCTAssertEqual(m.dropFirst(2).map { cal.component(.hour, from: $0) }, [23, 5])
    }
    @MainActor func test記錄之後可以復原() {
        Core.shared.act("ingest", Notice(app: "示範銀行", title: "消費通知", body: "消費新臺幣85元，商店:路易莎咖啡", at: Date.now.timeIntervalSince1970 * 1000).dict)
        let s = Store(); s.record(s.home!.cards[0]); XCTAssertEqual(s.home?.waiting, 0)
        s.undo(s.toast!.undo!); XCTAssertEqual(s.home?.waiting, 1)
    }
}
