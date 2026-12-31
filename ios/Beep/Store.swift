import AVFoundation
import SwiftUI
import UserNotifications

enum Tab { case book, spend, fixed, more }
enum Route: Hashable { case list(ym: String, cat: String), phone, bring, bill, rules, data }
struct Toast: Equatable { var text: String; var undo: String? }
struct Draft { var cat: String?; var note: String? }

/// 畫面的狀態。帳本本身在 Core，這裡只記「現在看到哪裡」
@MainActor @Observable
final class Store {
    var tab = Tab.book { didSet { path = [] } }
    var path: [Route] = []
    var home: Home?
    var day = ""
    var monthly = false
    var toast: Toast?
    var adding = false
    var editing: String?
    var budgeting = false
    /// 待記錄還沒按記錄前，先選好的分類和打好的備註
    var drafts: [String: Draft] = [:]
    /// 帳本每改一次就加一，其他頁看到它變了就重新讀
    var tick = 0
    var hop = 0
    var scoop = Scoop()
    /// 罐子現在畫多滿。平常等於 home.jar，舀的時候要等小嗶到了才降
    var honey = 0.0
    /// 小嗶飛出去時，原本停的地方要空著
    var flying = false
    /// 從按下記錄就算，待記錄上面那隻先收起來，不然會同時有兩隻
    var leaving = false
    @ObservationIgnored private var holding = false
    @ObservationIgnored private var show: Task<Void, Never>?
    @ObservationIgnored var spots: [Spot: CGRect] = [:]
    var typing = false
    @ObservationIgnored private var hush: Task<Void, Never>?

    init() { reload(); Speaker.shared.warm() }

    func reload(step: Int = 0) {
        let was = home?.waiting ?? 0
        guard let h: Home = Core.shared.screen("home", ["day": day, "monthly": monthly, "step": step]) else { return }
        day = h.day; home = h; tick += 1
        if !holding, honey != h.jar { withAnimation(.smooth) { honey = h.jar } }
        if h.waiting > was, tick > 1 { hop += 1 }
    }
    func go(day d: String) { day = d; reload() }

    /// 做一件事、說一聲、可以的話給復原
    @discardableResult
    func act(_ name: String, _ a: [String: Any] = [:], beep: Bool = false, quiet: Bool = false) -> Core.Out {
        let r = Core.shared.act(name, a) ?? Core.Out(error: "帳本還打不開，解鎖手機後再試一次")
        if let e = r.error { if !quiet { say(e) }; UINotificationFeedbackGenerator().notificationOccurred(.warning); return r }
        let was = honey, sheet = spots[.sheet], start = sheet.map { CGRect(x: $0.midX - 80, y: UIScreen.main.bounds.maxY - 70, width: 60, height: 60) } ?? spots[.perch]
        // 1 是放回去，-1 是舀走
        let way = beep ? -1 : r.honey ?? 0, slow = quiet || name == "bring" || name == "drop" || editing != nil
        if way != 0 { holding = true; leaving = !UIAccessibility.isReduceMotionEnabled }
        reload()
        var ids: [String] = []
        if let id = a["id"] as? String { ids = [id] }
        for g in a["list"] as? [[String: Any]] ?? [] { ids += g["ids"] as? [String] ?? [] }
        Ask.clear(ids, left: r.waiting ?? 0)
        if !Core.shared.saved { say("手機空間不夠，剛剛的沒有存到") } else if let s = r.say { say(s, undo: r.undo) }
        if way != 0 { celebrate(start, pour: way > 0, from: was, wait: slow ? 0.35 : 0) } else { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
        return r
    }
    func say(_ text: String, undo: String? = nil) {
        withAnimation(.snappy) { toast = Toast(text: text, undo: undo) }
        hush?.cancel()
        hush = Task { try? await Task.sleep(for: .seconds(undo == nil ? 3 : 6)); if !Task.isCancelled { withAnimation { toast = nil } } }
    }
    func undo(_ list: String) { toast = nil; act("undo", ["list": list]) }

    func record(_ c: Card) {
        guard c.hasAmount else { editing = c.id; return }
        let d = drafts[c.id]; var p: [String: Any] = ["note": (d?.note ?? c.note).trimmingCharacters(in: .whitespacesAndNewlines)]
        if c.spend { p["cat"] = d?.cat ?? c.cat }
        if act("confirm", ["id": c.id, "patch": p], beep: true).error == nil { drafts[c.id] = nil }
    }
    func skip(_ id: String) { if act("drop", ["id": id]).error == nil { drafts[id] = nil } }

    /// 記好了：小嗶從 start 飛去舀一口蜂蜜。刪掉了：帶著蜂蜜飛回來倒回去。都配上聲音。wait 是等上面那頁先收起來
    private func celebrate(_ start: CGRect?, pour: Bool, from: Double, wait: Double) {
        show?.cancel()
        show = Task {
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            if Task.isCancelled { return }
            scoop = plan(start, pour: pour); flying = !UIAccessibility.isReduceMotionEnabled; hop += 1
            if !pour { UINotificationFeedbackGenerator().notificationOccurred(.success) }
            Speaker.shared.play(pour ? .pour : .scoop, after: pour ? ScoopFlight.land - Chirp.pour.drip : ScoopFlight.dip - Chirp.scoop.drip)
            // 沒設預算時罐子是空的，先裝一點示意，演完再收掉
            let capped = home?.capped == true, full = capped ? from : (pour ? 0.48 : 0.6), end = capped ? home?.jar ?? 0 : (pour ? 0.6 : 0.48)
            withAnimation(.smooth(duration: 0.3)) { honey = full }
            let hit = pour ? ScoopFlight.land : ScoopFlight.dip
            guard await nap(hit) else { return }
            if pour { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
            withAnimation(.easeOut(duration: 0.22)) { honey = pour ? min(1, end + 0.08) : max(0, end - 0.1) }
            guard await nap(0.24 * ScoopFlight.pace) else { return }
            withAnimation(.spring(duration: 0.6, bounce: 0.4)) { honey = end }
            guard await nap(ScoopFlight.length - hit - 0.24 * ScoopFlight.pace) else { return }
            flying = false; leaving = false; holding = false
            withAnimation(.smooth(duration: 0.4)) { honey = home?.jar ?? 0 }
        }
    }
    /// 從哪裡起飛、要不要飛回待記錄、看不看得到預算罐
    private func plan(_ start: CGRect?, pour: Bool) -> Scoop {
        let screen = UIScreen.main.bounds, perch = tab == .book && (home?.waiting ?? 0) > 0 ? spots[.perch] : nil
        let top = perch.map { $0.midY } ?? screen.maxY - 120
        let seen = tab == .book && path.isEmpty && spots[.jar].map { $0.minY > 90 && $0.maxY < top } == true
        var s = Scoop(count: scoop.count + 1, floating: !seen, pour: pour)
        if pour {
            // 舀完往哪裡飛走，就從哪裡飛回來
            s.start = perch ?? CGRect(x: -80, y: 70, width: 60, height: 60); s.returns = perch != nil
        } else if let start {
            s.start = start.midY > 70 && start.midY < screen.maxY ? start : CGRect(x: screen.maxX - 110, y: 100, width: 60, height: 60); s.returns = perch != nil
        } else {
            s.start = CGRect(x: screen.maxX, y: screen.midY, width: 60, height: 60)
        }
        return s
    }
    private func nap(_ s: Double) async -> Bool { try? await Task.sleep(for: .seconds(s)); return !Task.isCancelled }

    // MARK: 測試捷徑
    enum Trial { case idle, back, wait, passed, denied, timeout }
    var trial = Trial.idle
    @ObservationIgnored private var began = 0.0
    @ObservationIgnored private var testing: Task<Void, Never>?
    var everPassed: Bool { UserDefaults.standard.double(forKey: "passed") > 0 }
    private var came: Bool { began > 0 && UserDefaults.standard.double(forKey: "passed") >= began }

    /// 真的發一則通知，讓捷徑接到、再送回來。等 5 秒才發，讓人先回主畫面：
    /// App 開在眼前時，系統不一定會把它的通知交給捷徑
    func test() {
        testing?.cancel()
        testing = Task {
            let center = UNUserNotificationCenter.current()
            guard (try? await center.requestAuthorization(options: [.alert, .badge, .sound])) == true else { trial = .denied; return }
            let s = await center.notificationSettings()
            guard s.alertSetting == .enabled || s.notificationCenterSetting == .enabled || s.lockScreenSetting == .enabled else { trial = .denied; return }
            trial = .wait; began = Date.now.timeIntervalSince1970
            let c = UNMutableNotificationContent(); c.title = "消費通知"; c.body = "消費 NT$1，商店:\(Inbox.testShop)"
            try? await center.add(UNNotificationRequest(identifier: "test-\(UUID().uuidString)", content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)))
            try? await Task.sleep(for: .seconds(30))
            if !Task.isCancelled { if came { done() } else { trial = .timeout; began = 0 } }
        }
    }
    private func done() { testing?.cancel(); began = 0; trial = .passed; tab = .book; day = ""; reload(); say("通了！多了一筆 $1 的測試，按略過就好") }

    /// App 回到眼前
    func woke() {
        Inbox.catchUp(); reload(); Core.shared.publish()
        Task { await Backup.shared.run(.daily); if Backup.plan?.failed == true, toast == nil { say("自動備份沒有存成功，到「更多」看看") } }
        if came { done() } else if UserDefaults.standard.bool(forKey: "wentOut") { UserDefaults.standard.set(false, forKey: "wentOut"); trial = .back }
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-sample") { return }
        #endif
        if let n = home?.waiting, n > 0 { Task { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]); Ask.clear([], left: n) } }
    }
    func heard() { if came, UIApplication.shared.applicationState == .active { done() } }
}
