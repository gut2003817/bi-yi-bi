import CryptoKit
import SwiftUI
import UniformTypeIdentifiers

/// 自動備份。你選一次資料夾（建議 iCloud 雲碟），之後有變動就每天存一份，刪掉 App 也還在。
/// 用「選資料夾」而不是 iCloud 權限，免費的簽署帳號也能用
actor Backup {
    static let shared = Backup()
    static let changed = Notification.Name("beep.backup")
    static let keep = 14
    /// 等 iCloud 可能會卡住，用自己的一條線，不要佔住其他背景工作
    private let queue = DispatchSerialQueue(label: "beep.backup")
    nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

    struct Plan: Codable, Equatable {
        var mark: Data
        var place: String
        var cloud: Bool
        /// 這次安裝自己存過的檔名。只會覆蓋和清掉這裡面的，不碰別的檔案
        var mine: [String] = []
        var digest = ""
        var last: Date?
        var failed = false
    }
    struct Found: Equatable { var name, text: String }
    enum When { case daily, changed, now }

    private static let key = "backup"
    static var plan: Plan? { UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(Plan.self, from: $0) } }
    private func set(_ p: Plan?) {
        if let p, let d = try? JSONEncoder().encode(p) { UserDefaults.standard.set(d, forKey: Self.key) } else { UserDefaults.standard.removeObject(forKey: Self.key) }
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    /// 記住資料夾。裡面已經有備份（例如重裝 App）就回傳最新的一份，問要不要還原
    func choose(_ dir: URL) throws -> Found? {
        let ok = dir.startAccessingSecurityScopedResource(); defer { if ok { dir.stopAccessingSecurityScopedResource() } }
        let mark = try dir.bookmarkData()
        let mine = Self.plan?.mine ?? []
        let cloud = dir.path.contains("Mobile Documents") || (try? dir.resourceValues(forKeys: [.isUbiquitousItemKey]))?.isUbiquitousItem == true
        set(Plan(mark: mark, place: dir.lastPathComponent == "com~apple~CloudDocs" ? "iCloud 雲碟" : dir.lastPathComponent, cloud: cloud, mine: mine))
        return newest(in: dir, except: mine)
    }
    func stop() { set(nil) }
    /// 清除全部之後，舊的備份留著當最後的保險，不再覆蓋也不再清
    func forget() { if var p = Self.plan { p.mine = []; p.digest = ""; set(p) } }

    /// daily：今天存過就不再存。changed：帳有變才存。now：一定存
    @discardableResult
    func run(_ when: When) -> Bool {
        guard var p = Self.plan else { return false }
        if when == .daily, let last = p.last, !p.failed, Calendar.current.isDateInToday(last) { return true }
        // 空的帳本不備份，才不會蓋掉有內容的
        guard let c: Count = Core.shared.screen("data"), c.count > 0, let f = Core.shared.file("backup") else { return false }
        let data = Data(f.text.utf8), digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        if when != .now, digest == p.digest, !p.failed { return true }
        let done = write(data, f.name, &p)
        if done { p.digest = digest; p.last = .now }
        p.failed = !done
        set(p)
        return done
    }

    private func write(_ data: Data, _ name: String, _ p: inout Plan) -> Bool {
        var stale = false
        guard let dir = try? URL(resolvingBookmarkData: p.mark, bookmarkDataIsStale: &stale), !dir.path.contains("/.Trash") else { return false }
        let ok = dir.startAccessingSecurityScopedResource(); defer { if ok { dir.stopAccessingSecurityScopedResource() } }
        if stale, let m = try? dir.bookmarkData() { p.mark = m }
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path).map(Self.plain) else { return false }
        // 同一天的檔案如果不是自己存的，換個名字，不蓋掉它
        var file = name, n = 2
        while names.contains(file), !p.mine.contains(file) { file = name.replacingOccurrences(of: ".json", with: "-\(n).json"); n += 1 }
        var wrote = false, e: NSError?
        NSFileCoordinator().coordinate(writingItemAt: dir.appending(path: file), options: .forReplacing, error: &e) { u in
            do { try data.write(to: u, options: .atomic); wrote = try Data(contentsOf: u) == data } catch { wrote = false }
        }
        guard wrote else { return false }
        p.mine.removeAll { $0 == file }; p.mine.append(file)
        while p.mine.count > Self.keep {
            let old = dir.appending(path: p.mine.removeFirst())
            NSFileCoordinator().coordinate(writingItemAt: old, options: .forDeleting, error: nil) { u in try? FileManager.default.removeItem(at: u) }
        }
        return true
    }

    /// 還沒下載的 iCloud 檔案，名字會變成 .檔名.icloud
    private static func plain(_ n: String) -> String { n.hasPrefix(".") && n.hasSuffix(".icloud") ? String(n.dropFirst().dropLast(7)) : n }
    private func newest(in dir: URL, except mine: [String]) -> Found? {
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).map(Self.plain)
        let ours = names.filter { $0.hasPrefix("嗶一筆-備份-") && $0.hasSuffix(".json") && !mine.contains($0) }
        // 檔名裡是日期；同一天有好幾份時，-2 比沒有編號的新
        guard let name = ours.max(by: { $0.dropLast(5) < $1.dropLast(5) }) else { return nil }
        var text: String?
        NSFileCoordinator().coordinate(readingItemAt: dir.appending(path: name), options: [], error: nil) { u in text = try? String(contentsOf: u, encoding: .utf8) }
        return text.map { Found(name: name, text: $0) }
    }
}

extension Backup {
    /// 離開 App 時存一份。跟系統多要幾秒，存完才睡
    @MainActor static func leaving() {
        guard plan != nil else { return }
        var id = UIBackgroundTaskIdentifier.invalid
        id = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(id); id = .invalid }
        Task { await shared.run(.changed); if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
    }
}

/// 「資料和外觀」裡的自動備份
struct BackupBox: View {
    @Environment(Store.self) private var store
    @State private var plan = Backup.plan
    @State private var choosing = false
    @State private var found: Backup.Found?
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let plan { on(plan) } else { off }
        }
        .onReceive(NotificationCenter.default.publisher(for: Backup.changed).receive(on: DispatchQueue.main)) { _ in plan = Backup.plan }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.folder]) { r in if case let .success(u) = r { picked(u) } }
        .confirmationDialog("這個資料夾裡已經有備份，要還原嗎？只會把少的帳補回來，現在的不會不見。", isPresented: Binding(get: { found != nil }, set: { if !$0 { found = nil } }), titleVisibility: .visible, presenting: found) { f in
            Button("還原 \(f.name)") { store.act("restore", ["text": f.text]); save() }
            Button("不用", role: .cancel) { save() }
        }
    }
    private var off: some View {
        Group {
            Text("選一次資料夾，之後有新的帳就每天自動存一份，刪掉 App 或換手機都找得回來。")
            Note(text: "建議在 iCloud 雲碟開一個新資料夾來放。備份檔沒有加密，不要放在和別人共用的資料夾。")
            Button("選備份資料夾") { choosing = true }.buttonStyle(MainButton())
        }
    }
    private func on(_ p: Backup.Plan) -> some View {
        Group {
            HStack(spacing: 14) {
                Bee(mood: p.failed ? .hi : .sleep).frame(width: 54)
                VStack(alignment: .leading, spacing: 3) {
                    Text(p.failed ? "這次沒有存成功" : "小嗶會自己備份").font(.headline)
                    Text(when(p)).font(.footnote).foregroundStyle(Color.soft)
                }
            }
            if p.failed { Text("資料夾可能被刪掉、改了位置，或空間不夠。重新選一次就好。").foregroundStyle(Color.bad) }
            if !p.cloud { Note(text: "這個資料夾看起來不在 iCloud 雲碟。如果是存在手機裡，手機掉了就找不回來。") }
            HStack {
                Button(busy ? "備份中" : "馬上備份") { save(tell: true) }.disabled(busy)
                Button("換資料夾") { choosing = true }
                Button("關掉") { Task { await Backup.shared.stop() } }
            }.buttonStyle(PlainBox())
            Note(text: "留最近 \(Backup.keep) 份，更舊的會自動清掉。")
        }
    }
    private func when(_ p: Backup.Plan) -> String {
        guard let d = p.last else { return "存在「\(p.place)」，還沒有備份過" }
        let t = d.formatted(.dateTime.month().day().hour().minute().locale(Locale(identifier: "zh-Hant-TW")))
        return "上次 \(t)，存在「\(p.place)」"
    }
    private func picked(_ u: URL) {
        Task {
            do { if let f = try await Backup.shared.choose(u) { found = f } else { save() } } catch { store.say("這個資料夾不能用，換一個試試") }
        }
    }
    private func save(tell: Bool = false) {
        busy = true
        Task {
            let ok = await Backup.shared.run(.now); busy = false
            if ok { store.say("備份好了") } else if tell { store.say(Backup.plan?.failed == true ? "沒有存成功" : "還沒有帳可以備份") }
        }
    }
}
