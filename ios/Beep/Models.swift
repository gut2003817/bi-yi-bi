import Foundation

// 每一頁要顯示的東西，由 core/screens.js 算好。欄位名稱要一樣

struct Line: Codable, Identifiable { var id, cash, shop: String; var wait: Bool; var sub: String }
struct Card: Codable, Identifiable { var id, cash: String; var hasAmount: Bool; var shop, when, flag, cat, why, note: String; var spend: Bool; var kind: String }
struct Pile: Codable, Identifiable { var id, name: String; var ids: [String]; var cat: String; var known: Bool; var cash: String }
struct Day: Codable, Identifiable { var id: String; var n: Int; var out, now, on, later, done, wait: Bool; var label: String }
struct Home: Codable {
    var day, ym, title: String; var isToday, canNext: Bool
    var spentTitle, spent: String; var mix: [Double]; var mixText: String
    var budget, budgetText: String; var jar: Double; var over, capped: Bool
    var days: [Day]; var dayTitle, daySum: String; var lines: [Line]; var any, used: Bool; var owed, owedSub: String
    var waiting: Int; var cards: [Card]; var groups: [Pile]; var sure: Int
}
/// 分帳的一個人。amount 是自己填的金額，沒填就平分；back 是哪天還的
struct Person: Codable, Equatable {
    var name = "", paid = false; var amount: Double?; var back: Double?
    var dict: [String: Any] {
        var d: [String: Any] = ["name": name, "paid": paid]
        if let amount { d["amount"] = amount }; if let back { d["back"] = back }
        return d
    }
}
struct Share: Codable { var text = "", over = false, auto = "0"; var friends: [String] = [] }
struct Debts: Codable {
    struct D: Codable, Identifiable { var id: String; var i: Int; var shop, cash, sub: String; var key: String { "\(id)#\(i)" } }
    struct Friend: Codable, Identifiable { var id, name: String; var named, clear: Bool; var cash: String; var open, back: [D]; var backText: String }
    var empty: Bool; var total, sub: String; var people: [Friend]
}
struct Item: Codable { var name, cash: String }
struct Same: Codable, Identifiable { var id, text: String }
struct Entry: Codable {
    var id: String; var wait: Bool; var head, flag, merchant, cat: String; var amount: Double; var cur, type: String; var at: Double; var noTime, claim: Bool; var note, raw: String
    var people: [Person]; var items: [Item]; var same: [Same]
}
struct Hint: Codable { var cat, why: String; var usual: [String] }
struct Words: Codable { var text: String }
struct Top: Codable { var name, count, cash: String }
struct Spend: Codable {
    struct Cat: Codable, Identifiable { var name, cash: String; var now, before: Double; var diff: String; var id: String { name } }
    struct D: Codable, Identifiable { var day: Int; var sum: Double; var text: String; var id: Int { day } }
    struct Meter: Codable, Identifiable { var name: String; var part: Double; var over: Bool; var left, sub: String; var id: String { name } }
    struct Move: Codable { var name, cash, sub: String }
    var ym, title: String; var canNext, empty: Bool; var emptyText, total, sub: String; var says: [String]; var why: String; var extra: [String]
    var compare: Bool; var cats: [Cat]; var days: [D]; var peak, fixed: String; var budgets: [Meter]; var shops, goods: [Top]; var basket: String; var moves: [Move]
}
struct Budgets: Codable { struct B: Codable, Identifiable { var name: String; var value: Int; var id: String { name } }; var list: [B] }
struct Listing: Codable {
    struct D: Codable, Identifiable { var title: String; var lines: [Line]; var id: String { title } }
    var ym, title: String; var canNext: Bool; var found: String; var days: [D]; var owed, owedSub: String
}
struct Fixed: Codable {
    struct Rise: Codable { var name, sub: String }
    struct F: Codable, Identifiable { var id, name, cash: String; var late: Bool; var sub, more: String }
    var empty: Bool; var year, month, stopped: String; var rises: [Rise]; var list: [F]
}
struct Rules: Codable {
    struct R: Codable, Identifiable { var word, cat: String; var id: String { word } }
    struct H: Codable, Identifiable { var key, cat, times: String; var id: String { key } }
    var probe: String; var rules: [R]; var habits: [H]
}
struct Phone: Codable { struct S: Codable, Identifiable { var id: Int; var when, app, why: String }; var skipped: [S] }
struct Bill: Codable {
    struct Map: Codable, Equatable { var head, date, desc, amount, credit: Int; var flip: Bool; var width: Int
        var dict: [String: Any] { ["head": head, "date": date, "desc": desc, "amount": amount, "credit": credit, "flip": flip, "width": width] } }
    struct Due: Codable, Identifiable { var id, text, cash: String }
    struct Add: Codable { var id: String; var at: Double; var desc: String; var amount: Double }
    struct Diff: Codable, Identifiable { var id: String; var amount: Double; var text, sub: String }
    struct Result: Codable { var ok: Bool; var billOnly: [Due]; var add: [Add]; var diff: [Diff]; var mineOnly: [Due]; var matched: String }
    var ready: Bool; var map: Map?; var cards: [String]; var width: Int; var cols: [String]; var read: String?; var info: [String]; var result: Result?
}
struct Count: Codable { var count: Int }

let CATS = ["餐飲", "咖啡飲料", "超商", "生活用品", "交通", "購物", "娛樂訂閱", "醫療", "學習", "住家帳單", "其他"]
let TYPES = [("spend", "支出"), ("refund", "退款"), ("transfer", "轉帳"), ("income", "收入")]
