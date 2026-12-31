import Foundation
import WidgetKit

/// App 和小工具共用的櫃子。帳本留在 App 裡，這裡只放小工具要顯示的那幾個數字
enum Shelf {
    static let group = "group.com.gut2003817.beep"
    static var box: UserDefaults? { UserDefaults(suiteName: group) }
    static var green: Bool { box?.bool(forKey: "green") ?? false }
    #if WIDGET
    static let inWidget = true
    #else
    static let inWidget = false
    #endif
}

/// 小工具上的字，由 core/screens.js 的首頁算好
struct Glance: Codable, Equatable {
    var title, spent, budget, total: String
    var jar: Double
    var over, capped: Bool
    var waiting: Int
    static let sample = Glance(title: "這個月花了", spent: "2,812", budget: "2,660", total: "一共 3,800", jar: 0.7, over: false, capped: true, waiting: 2)
}

struct GlanceBook: Codable, Equatable {
    var now, next: Glance
    /// 下個月一號零點（台灣時間），過了就換成 next
    var turn: Date
    var green: Bool

    func at(_ d: Date) -> Glance { d < turn ? now : next }

    static func load() -> GlanceBook? { Shelf.box?.data(forKey: "glance").flatMap { try? JSONDecoder().decode(GlanceBook.self, from: $0) } }
    /// 內容真的變了才叫小工具重畫，系統每天給的次數有限
    func put() {
        guard self != Self.load(), let d = try? JSONEncoder().encode(self) else { return }
        Shelf.box?.set(d, forKey: "glance"); Shelf.box?.set(green, forKey: "green")
        WidgetCenter.shared.reloadAllTimelines()
    }
    static func monthEnd(after d: Date) -> Date {
        var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return c.dateInterval(of: .month, for: d)!.end
    }
    /// 小工具要重畫的時間：現在、小嗶戴上和拿下睡帽、換月
    static func moments(from d: Date, turn: Date?) -> [Date] {
        var out: [Date] = [d]
        for hour in [23, 5] {
            if let x = Calendar.current.nextDate(after: d, matching: DateComponents(hour: hour, minute: 0), matchingPolicy: .nextTime) { out.append(x) }
        }
        if let turn, let last = out.max(), turn > d, turn <= last { out.append(turn) }
        return out.sorted()
    }
}
