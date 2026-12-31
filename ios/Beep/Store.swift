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
    var scoop = 0
    var typing = false
    @ObservationIgnored private var hush: Task<Void, Never>?
    @ObservationIgnored private var player: AVAudioPlayer?

    init() { reload() }

    func reload(step: Int = 0) {
        let was = home?.waiting ?? 0
        guard let h: Home = Core.shared.screen("home", ["day": day, "monthly": monthly, "step": step]) else { return }
        day = h.day; home = h; tick += 1
        if h.waiting > was, tick > 1 { hop += 1 }
    }
    func go(day d: String) { day = d; reload() }

    /// 做一件事、說一聲、可以的話給復原
    @discardableResult
    func act(_ name: String, _ a: [String: Any] = [:], beep: Bool = false, quiet: Bool = false) -> Core.Out {
        let r = Core.shared.act(name, a) ?? Core.Out(error: "帳本還打不開，解鎖手機後再試一次")
        if let e = r.error { if !quiet { say(e) }; UINotificationFeedbackGenerator().notificationOccurred(.warning); return r }
        reload()
        var ids: [String] = []
        if let id = a["id"] as? String { ids = [id] }
        for g in a["list"] as? [[String: Any]] ?? [] { ids += g["ids"] as? [String] ?? [] }
        Ask.clear(ids, left: r.waiting ?? 0)
        if !Core.shared.saved { say("手機空間不夠，剛剛的沒有存到") } else if let s = r.say { say(s, undo: r.undo) }
        if beep { self.beep() } else { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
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
        if act("confirm", ["id": c.id, "patch": p], beep: true).error == nil { drafts[c.id] = nil; if c.spend, (home?.jar ?? 0) > 0 { scoop += 1 } }
    }
    func skip(_ id: String) { if act("drop", ["id": id]).error == nil { drafts[id] = nil } }

    /// 短短一聲「嗶」，靜音模式時不出聲
    func beep() {
        hop += 1; UINotificationFeedbackGenerator().notificationOccurred(.success)
        guard UserDefaults.standard.object(forKey: "sound") as? Bool ?? true else { return }
        if player == nil { player = try? AVAudioPlayer(data: Self.tone()); try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers) }
        player?.currentTime = 0; player?.play()
    }
    private static func tone() -> Data {
        let rate = 44100.0, n = Int(rate * 0.15); var pcm = Data()
        for i in 0..<n {
            let t = Double(i) / rate, edge = min(1, min(t / 0.01, (0.15 - t) / 0.03))
            withUnsafeBytes(of: Int16(sin(2 * .pi * 1760 * t) * edge * 5000).littleEndian) { pcm.append(contentsOf: $0) }
        }
        var d = Data("RIFF".utf8)
        func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        put(UInt32(36 + pcm.count)); d.append(Data("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(UInt32(44100)); put(UInt32(88200)); put(UInt16(2)); put(UInt16(16))
        d.append(Data("data".utf8)); put(UInt32(pcm.count)); d.append(pcm)
        return d
    }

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
