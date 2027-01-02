import SwiftUI
import UniformTypeIdentifiers

/// 設好流程的捷徑分享連結，以 bundle ID 對應，因為捷徑認的是它。分享的那份只選 Beep，不要帶自己的銀行
private let recipes = ["com.gut2003817.beep.7R2DW4LMC7": "https://www.icloud.com/shortcuts/610a656ef72142f2a48782e6ac70867d"]
/// 沒有對應的連結就是 nil，改帶手動步驟
private func recipe(_ id: String) -> URL? { recipes[id].flatMap { URL(string: $0) } }

struct MoreView: View {
    var body: some View {
        Page {
            Text("更多").font(.title2.weight(.heavy))
            VStack(spacing: 0) {
                row(.debts, "誰還沒還我", "每個人欠多少、還了哪幾筆", "person.2")
                row(.phone, "自動收付款通知", "設定捷徑、看有沒有通", "bell.badge")
                row(.bring, "從載具發票帶進來", "付現的也有，連買了什麼都知道", "doc.text")
                row(.bill, "跟帳單對帳", "貼上信用卡或銀行明細，找出漏記和記錯的", "checklist")
                row(.rules, "分類怎麼猜的", "看你教過它什麼，自己加規則", "tag")
                row(.data, "資料和外觀", backup, "externaldrive", last: true)
            }.padding(.horizontal, 16).padding(.vertical, 4).background(Color.box, in: .rect(cornerRadius: 20))
        }
    }
    private var backup: String {
        guard let p = Backup.plan else { return "自動備份還沒開，點進來設定" }
        return p.failed ? "自動備份沒有存成功，點進來看看" : "備份、還原、輔色、清除全部"
    }
    private func row(_ r: Route, _ a: String, _ b: String, _ icon: String, last: Bool = false) -> some View {
        NavigationLink(value: r) {
            HStack(spacing: 14) { Image(systemName: icon).font(.title3).foregroundStyle(Color.mark).frame(width: 44, height: 44).background(Color.sky, in: .rect(cornerRadius: 13)); VStack(alignment: .leading, spacing: 3) { Text(a).font(.headline); Text(b).font(.footnote).foregroundStyle(Color.soft) }; Spacer(); Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.soft) }
                .multilineTextAlignment(.leading).padding(.vertical, 15).contentShape(.rect)
        }.buttonStyle(.plain).overlay(alignment: .bottom) { if !last { Color.ink.opacity(0.1).frame(height: 1) } }
    }
}

struct PhonePage: View {
    @Environment(Store.self) private var store
    @AppStorage("ask") private var ask = true
    @State private var p: Phone?
    @State private var text = ""
    @State private var tried = ""
    private var link: URL? { recipe(ProcessInfo.processInfo.arguments.contains("-altstore") ? "com.gut2003817.beep.7R2DW4LMC7" : Bundle.main.bundleIdentifier ?? "") }
    private var fine: Bool { store.trial == .passed || (store.trial == .idle && store.everPassed) }
    private var said: String {
        switch store.trial {
        case .idle, .passed: ""
        case .back: "回來了！按一下，看看有沒有通。"
        case .wait: "現在就回到主畫面，5 秒後會跳出「消費通知」。看到後再打開 Beep，待記錄會多一筆 $1。"
        case .denied: "要先允許通知，才能測試。到手機的設定 → 通知 → Beep，把通知和橫幅都打開。"
        case .timeout: "沒有等到。先確認按完有馬上回主畫面，也有看到「消費通知」跳出來。有跳出來卻沒通，就到捷徑看自動化的開關有沒有打開、App 有沒有加入 Beep。"
        }
    }
    var body: some View {
        Page {
            HStack(spacing: 14) { Bee(mood: fine ? .beep : store.trial == .timeout ? .sleep : .hi).frame(width: 78); VStack(alignment: .leading, spacing: 4) { Text(fine ? "通了，之後付款會自己記" : "讓小嗶自己記帳").font(.title3.weight(.heavy)); Note(text: fine ? "下次付款後，回來看看待記錄。" : link == nil ? "照下面做一次，之後都不用管。" : "兩步就好，設定一次之後都不用管。") } }
            if let link { oneTap(link) } else { byHand }
            box(.sky) { Text("2　測試").font(.headline); Text("按下去之後馬上回到主畫面。小嗶會發一則通知給自己，走完整條路回來才算通。")
                let b = Button(store.trial == .wait ? "等待中" : fine ? "再測一次" : "測試一下") { store.test() }.disabled(store.trial == .wait)
                if store.trial == .back { b.buttonStyle(MainButton()) } else { b.buttonStyle(PlainBox()) }
                if !said.isEmpty { Text(said).font(.subheadline).foregroundStyle(store.trial == .denied || store.trial == .timeout ? Color.bad : .soft) }
            }
            box(.paper) { Toggle(isOn: $ask) { VStack(alignment: .leading, spacing: 3) { Text("收到付款就問我要不要記").font(.headline); Text("長按那則通知，可以直接記錄、寫備註或略過，不用打開 App。").font(.footnote).foregroundStyle(Color.soft) } }.toggleStyle(BeeToggle()) }
            if link != nil { more("想自己設定，或要多加 App") { manual } }
            more("測試通了，但付款沒有進來") {
                step(1, "那家銀行的 App 要加進自動化。"); step(2, "App 如果用 Face ID 鎖住，通知不會交給捷徑，要先解除。"); step(3, "通知要顯示預覽，不然讀不到金額。"); step(4, "把那則通知複製，貼在這裡看讀不讀得到，只試讀不會記。")
                TextField("您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡", text: $text, axis: .vertical).lineLimit(3...8).padding(.vertical, 10).modifier(Field())
                if !tried.isEmpty { Text(tried).bold() }
            }
            more("哪些不會記") {
                Text("驗證碼、交易失敗、帳單提醒、廣告、LINE 聊天都會略過，而且內文不會存進手機。")
                ForEach(p?.skipped ?? []) { s in HStack(alignment: .top) { Text(s.when).foregroundStyle(Color.soft).frame(width: 52, alignment: .leading); Text(s.app).frame(maxWidth: .infinity, alignment: .leading); Text(s.why).foregroundStyle(Color.soft) }.font(.subheadline) }
            }
            more("還沒升級 iOS 27") { Text("自動化改選**交易**，動作選**收下 Apple Pay 付款**。只有感應 Apple Pay 會觸發，LINE Pay 和掃碼付款抓不到。") }
        }
        .navigationTitle("自動收付款通知").onAppear(perform: load).onChange(of: store.tick) { _, _ in load() }
        .onChange(of: text) { _, t in if let w: Words = Core.shared.screen("tryout", ["text": t]) { tried = w.text } }
    }
    private func load() { p = Core.shared.screen("phone") }
    private func oneTap(_ link: URL) -> some View {
        box { Text("1　加入捷徑").font(.headline); Text("會打開捷徑，流程都設好了。按「加入捷徑」，把你的銀行和支付 App 加進去，再打開上面的自動化。")
            let b = Button("一鍵加入捷徑") { UserDefaults.standard.set(true, forKey: "wentOut"); UIApplication.shared.open(link) }
            if fine || store.trial == .back { b.buttonStyle(PlainBox()) } else { b.buttonStyle(MainButton()) }
        }
    }
    /// 用別的帳號重新簽署後是另一個 App，分享的捷徑加了也收不到，所以直接帶著設定
    private var byHand: some View {
        box {
            Text("1　設定自動化").font(.headline)
            Text(fine ? "已經設定好了，不用再動。要重設時再照下面做。" : "照下面設定一次就好。以前加過、連到舊 App 的自動化先刪掉。")
            manual
            let b = Button("打開捷徑") { UserDefaults.standard.set(true, forKey: "wentOut"); UIApplication.shared.open(URL(string: "shortcuts://")!) }
            if fine || store.trial == .back { b.buttonStyle(PlainBox()) } else { b.buttonStyle(MainButton()) }
        }
    }
    @ViewBuilder private var manual: some View {
        Note(text: "需要 iOS 27。各版本的按鈕名稱可能略有差異。")
        step(1, "點**自動化**，選**通知**。App 加入 **Beep**（測試要用）、你的銀行、支付 App 和 LINE，文字篩選都留空。")
        step(2, "在最下面搜尋 **Beep**，選**收下付款通知**。")
        step(3, "每一格都先放進**通知**（Notification），再點一下那顆藍色的字，選這格要的部分。「收下」後面選 **App**，「通知：」後面選**標題**（Title），最後一格選**內文**（Body）。")
        step(4, "點自動化旁邊的箭頭，把**啟用**（Enabled）打開。")
    }
    private func box<C: View>(_ tone: Color = .box, @ViewBuilder _ c: () -> C) -> some View { VStack(alignment: .leading, spacing: 10, content: c).card(tone) }
    private func more<C: View>(_ t: String, @ViewBuilder _ c: @escaping () -> C) -> some View { DisclosureGroup { VStack(alignment: .leading, spacing: 12, content: c).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10) } label: { Text(t).font(.headline).foregroundStyle(Color.ink).multilineTextAlignment(.leading).padding(.vertical, 8) } }
}
private func step(_ n: Int, _ t: LocalizedStringKey) -> some View { HStack(alignment: .top, spacing: 10) { Text("\(n)").font(.footnote.weight(.bold)).foregroundStyle(Color.onHoney).frame(width: 24, height: 24).background(Color.honey, in: Hexagon()); Text(t).fixedSize(horizontal: false, vertical: true) } }

/// 讀使用者選的檔案。銀行的 CSV 常是 Big5
private func read(_ r: Result<URL, Error>) -> String? {
    guard case let .success(u) = r else { return nil }
    let ok = u.startAccessingSecurityScopedResource(); defer { if ok { u.stopAccessingSecurityScopedResource() } }
    guard let d = try? Data(contentsOf: u), d.count < 30_000_000 else { return nil }
    let big5 = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.big5_HKSCS_1999.rawValue)))
    return String(data: d, encoding: .utf8) ?? String(data: d, encoding: big5)
}
private let texts: [UTType] = [.commaSeparatedText, .plainText, .json, .tabSeparatedText, .data]

struct BringPage: View {
    @Environment(Store.self) private var store
    @State private var choosing = false
    var body: some View {
        Page {
            Text("結帳時存進載具的發票，付現的也算。一次把幾個月補齊，還會知道每次買了什麼。")
            Button("選發票檔案") { choosing = true }.buttonStyle(MainButton())
            Head(text: "檔案怎麼拿")
            step(1, "登入[財政部電子發票整合服務平台](https://www.einvoice.nat.gov.tw/)。"); step(2, "在**通知設定**打開寄送消費資訊，選每月或每期寄一次。"); step(3, "收到「消費發票彙整通知」後，存下信裡附的 CSV，回來這裡選它。")
            Head(text: "帶進來之後")
            Text("已經記過的會自動配對，不會變兩筆。沒記過的先放在待記錄，可以一家店一次按完。同一個檔案再帶一次也不會重複。作廢的不記，之前記過、後來才作廢的會提醒你。")
            Note(text: "載具號碼和統編不會存。檔案只在這支手機裡讀，不會傳到別的地方。")
        }
        .navigationTitle("從載具發票帶進來")
        .fileImporter(isPresented: $choosing, allowedContentTypes: texts) { r in
            if let t = read(r) { if store.act("bring", ["text": t], beep: true).error == nil { store.tab = .book } } else if case .success = r { store.say("這個檔案讀不出來") }
        }
    }
}

struct BillPage: View {
    @Environment(Store.self) private var store
    @State private var text = ""
    @State private var card = ""
    @State private var map: Bill.Map?
    @State private var b: Bill?
    @State private var choosing = false
    var body: some View {
        Page {
            Text("打開網路銀行的明細，全選複製後貼在這裡，或選 CSV 檔。帳單只在這裡比對，不會存起來。")
            TextField("12/03　統一超商　85", text: $text, axis: .vertical).lineLimit(4...8).padding(.vertical, 10).modifier(Field())
            HStack { Button("選 CSV 檔") { choosing = true }.buttonStyle(PlainBox()); if !text.isEmpty { Button("清空") { text = ""; map = nil }.buttonStyle(PlainBox()) } }
            if let b, b.ready {
                DisclosureGroup(b.read ?? "") {
                    VStack(spacing: 4) { col("日期", \.date, b); col("店家或說明", \.desc, b); col("金額", \.amount, b); col("存入金額", \.credit, b)
                        Toggle("負數才是花掉的錢", isOn: Binding(get: { b.map?.flip ?? false }, set: { v in map = b.map; map?.flip = v; load() }))
                    }.padding(.vertical, 8)
                }
                ForEach(b.info, id: \.self) { Note(text: $0) }
                if !b.cards.isEmpty { HStack { Text("只比這張卡"); Spacer(); Picker("只比這張卡", selection: $card) { Text("全部都比").tag(""); ForEach(b.cards, id: \.self) { Text($0).tag($0) } } } }
                if let r = b.result { result(r) }
            }
        }
        .navigationTitle("跟帳單對帳").onChange(of: text) { _, _ in map = nil; load() }.onChange(of: card) { _, _ in load() }.onChange(of: store.tick) { _, _ in load() }
        .fileImporter(isPresented: $choosing, allowedContentTypes: texts) { r in if let t = read(r) { text = t } else if case .success = r { store.say("這個檔案讀不出來") } }
    }
    private func load() { var q: [String: Any] = ["text": text, "card": card]; if let map { q["map"] = map.dict }; b = Core.shared.screen("bill", q) }
    private func col(_ name: String, _ k: WritableKeyPath<Bill.Map, Int>, _ b: Bill) -> some View {
        HStack { Text(name); Spacer(); Picker(name, selection: Binding(get: { b.map?[keyPath: k] ?? -1 }, set: { v in map = b.map; map?[keyPath: k] = v; load() })) { Text("沒有這一欄").tag(-1); ForEach(Array(b.cols.enumerated()), id: \.offset) { i, t in Text(t).tag(i) } } }
    }
    @ViewBuilder private func result(_ r: Bill.Result) -> some View {
        if r.ok { HStack(spacing: 12) { Bee().frame(width: 60); Text("全部對得起來").font(.title3.weight(.heavy)) } }
        if !r.billOnly.isEmpty { Head(text: "帳單有，我沒記（\(r.billOnly.count)）"); ForEach(r.billOnly.prefix(80)) { due($0) }
            Button("\(r.billOnly.count) 筆都補進待記錄") { store.act("lines", ["lines": r.add.map { ["id": $0.id, "at": $0.at, "desc": $0.desc, "amount": $0.amount] as [String: Any] }]) }.buttonStyle(MainButton()) }
        if !r.diff.isEmpty { Head(text: "金額不同（\(r.diff.count)）"); ForEach(r.diff) { d in HStack { VStack(alignment: .leading) { Text(d.text); Note(text: d.sub) }; Spacer(); Button("改成帳單的") { store.act("fix", ["id": d.id, "amount": d.amount]) }.buttonStyle(PlainBox()) } } }
        if !r.mineOnly.isEmpty { Head(text: "我記了，帳單沒有（\(r.mineOnly.count)）"); Note(text: "付現金、用別張卡，或還沒入帳的都會在這裡。"); ForEach(r.mineOnly.prefix(80)) { x in Button { store.editing = x.id } label: { due(x) }.buttonStyle(.plain) } }
        Note(text: r.matched)
    }
    private func due(_ d: Bill.Due) -> some View { HStack { Text(d.text); Spacer(); Text(d.cash).bold().monospacedDigit() }.padding(.vertical, 6).contentShape(.rect) }
}

struct RulesPage: View {
    @Environment(Store.self) private var store
    @State private var r: Rules?
    @State private var probe = ""
    @State private var word = ""
    @State private var cat = ""
    @State private var all = false
    @State private var choosing = false
    @State private var share: ShareFile?
    var body: some View {
        Page {
            Text("由上往下看，先中的先用。沒有用 AI，也不會把店名傳出去。")
            step(1, "你確認過的店，照你上次選的。"); step(2, "你自己寫的規則。"); step(3, "內建的 \(CATS.count) 類常見店家。"); step(4, "都沒有的話，看用字像哪一類。不夠像就留給你選。")
            TextField("打一個店名試試，例如巷口咖啡", text: $probe).modifier(Field())
            if let t = r?.probe, !t.isEmpty { Text(t).bold() }
            Head(text: "你的規則")
            ForEach(r?.rules ?? []) { x in HStack { Text("店名有「\(x.word)」就算**\(x.cat)**"); Spacer(); Button("刪掉") { store.act("unrule", ["word": x.word]) }.buttonStyle(PlainBox()) } }
            if r?.rules.isEmpty ?? true { Note(text: "還沒有。") }
            HStack { TextField("店名裡有", text: $word).modifier(Field()); CatMenu(cat: cat) { cat = $0 } }
            Button("加規則") { if store.act("rule", ["word": word, "cat": cat]).error == nil { word = ""; cat = "" } }.buttonStyle(MainButton())
            Head(text: "記住的習慣")
            let H = r?.habits ?? []
            if H.isEmpty { Note(text: "記錄第一筆之後，就會開始記。") }
            ForEach(all ? H : Array(H.prefix(12))) { h in
                HStack { VStack(alignment: .leading, spacing: 2) { Text(h.key); Text(h.times).font(.footnote).foregroundStyle(Color.soft) }; Spacer(); CatMenu(cat: h.cat) { store.act("habit", ["key": h.key, "cat": $0]) }.frame(width: 140); Button("忘掉") { store.act("habit", ["key": h.key, "cat": ""]) }.buttonStyle(PlainBox()).fixedSize() }
            }
            if H.count > 12, !all { Button("看全部 \(H.count) 家") { all = true }.buttonStyle(PlainBox()) }
            Head(text: "帶走或帶進來"); Note(text: "只有規則和習慣，不含任何一筆帳，可以分享給朋友。")
            HStack { Button("匯出規則") { share = ShareFile("rules") }.buttonStyle(PlainBox()); Button("匯入規則") { choosing = true }.buttonStyle(PlainBox()) }
        }
        .navigationTitle("分類怎麼猜的").onAppear(perform: load).onChange(of: probe) { _, _ in load() }.onChange(of: store.tick) { _, _ in load() }
        .sheet(item: $share) { ShareSheet(file: $0) }
        .fileImporter(isPresented: $choosing, allowedContentTypes: texts) { x in if let t = read(x) { store.act("restore", ["text": t]) } }
    }
    private func load() { r = Core.shared.screen("rules", ["probe": probe]) }
}

struct DataPage: View {
    @Environment(Store.self) private var store
    @AppStorage("sound") private var sound = true
    @AppStorage("tint") private var tint = ""
    @State private var count = 0
    @State private var choosing = false
    @State private var sure = false
    @State private var share: ShareFile?
    var body: some View {
        Page {
            Text(Core.shared.saved ? "存在這支手機裡。" : "手機空間不夠，剛剛的沒有存到。").font(.headline)
            Text("除了你自己選的備份資料夾，不會傳到別的地方。通知原文留到你按記錄為止，九碼以上的數字會先遮掉。")
            Head(text: "自動備份"); BackupBox().card()
            Head(text: "手動備份"); Text("目前有 \(count) 筆。備份檔包含所有帳目、規則和預算，請自己收好。")
            HStack { Button("匯出全部") { share = ShareFile("backup") }.buttonStyle(PlainBox()); Button("從備份還原") { choosing = true }.buttonStyle(PlainBox()) }
            Head(text: "外觀和聲音")
            VStack(spacing: 12) {
                Toggle("記帳時出聲音", isOn: $sound).toggleStyle(BeeToggle())
                HStack { Text("輔色"); Spacer(); Chip(text: "灰藍", on: tint != "green") { tint = "" }; Chip(text: "綠色", on: tint == "green") { tint = "green" } }
            }.card(.sky)
            Head(text: "清除全部"); Text("帳目、規則、習慣和預算都會刪掉，不能復原。")
            Button("清除全部") { sure = true }.buttonStyle(PlainBox()).foregroundStyle(Color.bad)
        }
        .navigationTitle("資料和外觀").onAppear(perform: load).onChange(of: store.tick) { _, _ in load() }
        .sheet(item: $share) { ShareSheet(file: $0) }
        .fileImporter(isPresented: $choosing, allowedContentTypes: texts) { x in if let t = read(x) { store.act("restore", ["text": t]) } }
        .confirmationDialog("真的要全部清掉嗎？\(count) 筆帳都會刪掉，不能復原。", isPresented: $sure, titleVisibility: .visible) { Button("全部清掉", role: .destructive) { store.act("wipe"); Task { await Backup.shared.forget() }; store.tab = .book }; Button("先不要", role: .cancel) {} }
    }
    private func load() { if let c: Count = Core.shared.screen("data") { count = c.count } }
}
