import SwiftUI

private func number(_ t: String) -> Double? {
    let s = (t.applyingTransform(.fullwidthToHalfwidth, reverse: false) ?? t).filter { !",$ ".contains($0) }
    return Double(s)
}
private func plain(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(v) }

/// 記一筆。打店名時就先把分類選好，看得到為什麼
struct AddSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var amount = ""
    @State private var shop = ""
    @State private var note = ""
    @State private var picked = ""
    @State private var pasting = false
    @State private var text = ""
    @State private var wrong = ""
    @State private var people: [Person] = []
    @State private var share = Share()
    @State private var hint = Hint(cat: "", why: "", usual: [])
    @FocusState private var on: Bool

    var body: some View {
        NavigationStack {
            Page { if pasting { paste } else { hero; form } }
                .safeAreaInset(edge: .bottom) { bottom }
                .navigationTitle("記一筆").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("關閉") { dismiss() } }
                    ToolbarItem(placement: .primaryAction) { Button(pasting ? "改用打字" : "貼上通知") { pasting.toggle(); wrong = "" } }
                }
        }
        .presentationDetents([.large]).presentationBackground(Color.paper)
        .onAppear { look(); on = true; demo() }.onChange(of: shop) { _, _ in look() }
        .onChange(of: people) { _, _ in split() }.onChange(of: amount) { _, _ in split() }
    }
    private var cat: String { picked.isEmpty ? hint.cat : picked }

    /// 上面這隻小嗶，記好後會飛去預算罐
    private var hero: some View {
        HStack(alignment: .center, spacing: 6) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text("$").font(.title.weight(.heavy)).opacity(0.6)
                    TextField("0", text: $amount, prompt: Text("0").foregroundStyle(Color.onHoney.opacity(0.35)))
                        .keyboardType(.decimalPad).font(.system(size: 46, weight: .heavy)).monospacedDigit().minimumScaleFactor(0.5).focused($on).tint(Color.onHoney).accessibilityLabel("金額")
                }
                if !store.day.isEmpty, let h = store.home { Text("會記在 \(h.dayTitle)").font(.footnote.weight(.semibold)) }
            }
            Bee(wear: Bee.of(cat)).frame(width: 74).spot(.sheet, store)
        }
        .foregroundStyle(Color.onHoney).padding(.leading, 20).padding(.trailing, 14).padding(.vertical, 12)
        .background(Color.honey, in: .rect(cornerRadius: 24))
    }
    @ViewBuilder private var form: some View {
        line("storefront", "在哪裡花的", $shop)
        if !hint.usual.isEmpty, shop.isEmpty { Flow { ForEach(hint.usual, id: \.self) { x in Chip(text: x, on: false, rest: .sky) { shop = x } } } }
        VStack(alignment: .leading, spacing: 10) {
            SplitRows(people: $people, share: share)
            if !share.text.isEmpty { Text(share.text).font(.subheadline.weight(.semibold)).foregroundStyle(share.over ? Color.bad : .mark) }
        }
        .padding(.horizontal, 16).padding(.vertical, 11).background(Color.sky, in: .rect(cornerRadius: 20))
        VStack(alignment: .leading, spacing: 10) {
            CatChips(cat: Binding(get: { cat }, set: { picked = $0 }))
            if !hint.why.isEmpty || !picked.isEmpty { Note(text: picked.isEmpty ? hint.why : "你選的") }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(Color.box, in: .rect(cornerRadius: 20))
        line("pencil", "備註，可以不填", $note)
    }
    private func line(_ icon: String, _ hint: String, _ text: Binding<String>) -> some View {
        HStack(spacing: 10) { Image(systemName: icon).foregroundStyle(Color.mark).frame(width: 22); TextField(hint, text: text) }.modifier(Field())
    }
    @ViewBuilder private var paste: some View {
        HStack(spacing: 14) { Bee(mood: .beep).frame(width: 62).spot(.sheet, store); Text("把通知文字貼進來，好幾則一起貼也可以。") }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(Color.sky, in: .rect(cornerRadius: 20))
        TextEditor(text: $text).frame(minHeight: 160).padding(8).scrollContentBackground(.hidden).background(Color.box, in: .rect(cornerRadius: 14))
        PasteButton(payloadType: String.self) { t in text = t.joined(separator: "\n") }.tint(.mark)
    }
    /// 固定在鍵盤上面，不用捲也按得到
    private var bottom: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !wrong.isEmpty { Text(wrong).font(.subheadline.weight(.medium)).foregroundStyle(Color.bad) }
            Button(pasting ? "嗶，讀進來" : "嗶，記下來", action: save).buttonStyle(MainButton(wide: true))
        }.padding(.horizontal, 16).padding(.vertical, 10).background(Color.paper)
    }
    private func split() { share = people.share(number(amount) ?? 0, "TWD") }
    private func demo() {
        #if DEBUG
        let a = ProcessInfo.processInfo.arguments; guard a.contains("-filled") || a.contains("-scoop") else { return }
        amount = "520"; shop = "阿義小館"; people = [Person(name: "小美", amount: 200), Person()]
        if a.contains("-scoop") { Task { try? await Task.sleep(for: .seconds(1.5)); save() } }
        #endif
    }
    private func look() { if let h: Hint = Core.shared.screen("add", ["name": shop]) { hint = h } }
    private func save() {
        wrong = ""
        let r: Core.Out
        if pasting {
            guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { wrong = "先把通知文字貼進來"; return }
            r = store.act("bring", ["text": text], beep: true, quiet: true)
        } else {
            var a: [String: Any] = ["amount": number(amount) ?? 0, "merchant": shop, "cat": picked, "note": note, "day": store.day]
            if !people.isEmpty { a["split"] = ["people": people.map(\.dict)] as [String: Any] }
            r = store.act("add", a, beep: true, quiet: true)
        }
        if let e = r.error { wrong = e } else { store.tab = .book; dismiss() }
    }
}
private extension [Person] {
    /// 每人分多少由核心算，這裡只拿來顯示
    func share(_ amount: Double, _ cur: String) -> Share { Core.shared.screen("share", ["amount": amount, "people": map(\.dict), "cur": cur]) ?? Share() }
}
/// 幾個人分、每個人分多少。「記一筆」和「修改這一筆」共用
struct SplitRows: View {
    @Binding var people: [Person]
    var share: Share
    private var head: Binding<Int> {
        Binding(get: { people.count + 1 }, set: { n in if n > people.count + 1 { people.append(Person()) } else if !people.isEmpty { people.removeLast() } })
    }
    private func name(_ i: Int) -> Binding<String> { Binding(get: { i < people.count ? people[i].name : "" }, set: { if i < people.count { people[i].name = String($0.prefix(12)) } }) }
    private func part(_ i: Int) -> Binding<Double?> { Binding(get: { i < people.count ? people[i].amount : nil }, set: { if i < people.count { people[i].amount = $0 } }) }
    private func paid(_ i: Int) -> Binding<Bool> {
        Binding(get: { i < people.count && people[i].paid },
                set: { on in if i < people.count { people[i].paid = on; people[i].back = on ? (Date.now.timeIntervalSince1970 * 1000).rounded() : nil } })
    }
    var body: some View {
        Stepper(value: head, in: 1...20) { HStack { Text("幾個人分"); Spacer(); Text(people.isEmpty ? "自己" : "\(people.count + 1) 人").foregroundStyle(Color.soft) } }
        ForEach(people.indices, id: \.self) { i in person(i) }
        if !share.friends.isEmpty { Flow { ForEach(share.friends, id: \.self) { n in Chip(text: n, on: false, rest: .paper) { fill(n) } } } }
        if !people.isEmpty { Text("金額空著就平分，填了其他人會自動重算。").font(.footnote).foregroundStyle(Color.soft) }
    }
    private func person(_ i: Int) -> some View {
        HStack(spacing: 10) {
            TextField("朋友 \(i + 1)", text: name(i)).accessibilityLabel("第 \(i + 1) 位朋友的名字")
            PartField(value: part(i), auto: share.auto).accessibilityLabel("第 \(i + 1) 位朋友要分的錢")
            Toggle("還了", isOn: paid(i)).fixedSize()
        }
    }
    /// 點常一起分的人，填進第一個還沒寫名字的
    private func fill(_ n: String) { if let i = people.firstIndex(where: { $0.name.trimmingCharacters(in: .whitespaces).isEmpty }) { people[i].name = n } }
}
/// 一個人要分的錢。打字時留著原本的字，不然小數點會被吃掉
private struct PartField: View {
    @Binding var value: Double?
    var auto: String
    @State private var text = ""
    var body: some View {
        TextField(auto, text: $text).keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
            .padding(.horizontal, 10).frame(width: 84, height: 38).background(Color.paper, in: .rect(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.rule, lineWidth: 1.5))
            .onAppear(perform: pull).onChange(of: value) { _, _ in pull() }
            .onChange(of: text) { _, t in let n = number(t); if n != value { value = n } }
    }
    private func pull() { if number(text) != value { text = value.map(plain) ?? "" } }
}
struct Field: ViewModifier {
    func body(content: Content) -> some View { content.padding(.horizontal, 14).frame(minHeight: 50).overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Color.rule, lineWidth: 1.5)) }
}

/// 看一筆、改一筆
struct EditSheet: View {
    var id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var row: Entry?
    @State private var shop = ""
    @State private var cat = ""
    @State private var amount = ""
    @State private var type = "spend"
    @State private var at = Date.now
    @State private var claim = false
    @State private var note = ""
    @State private var people: [Person] = []
    @State private var share = Share()
    @State private var wrong = ""
    @State private var raw = false
    private var spendish: Bool { type == "spend" || type == "refund" }

    var body: some View {
        NavigationStack {
            Form { if let r = row { if r.wait { about(r) }; basics(r); if type == "spend" { splitting }; extras(r); buttons(r) } }
            .scrollContentBackground(.hidden).background(Color.box.opacity(0.55)).scrollDismissesKeyboard(.interactively)
            .navigationTitle(row?.wait == true ? "記錄這一筆" : "修改這一筆").navigationBarTitleDisplayMode(.inline).toolbar { ToolbarItem(placement: .cancellationAction) { Button("關閉") { dismiss() } } }
        }
        .presentationBackground(Color.paper)
        .onAppear(perform: load).onChange(of: people) { _, _ in split() }.onChange(of: amount) { _, _ in split() }
    }
    private func about(_ r: Entry) -> some View {
        Section {
            Text(r.head).foregroundStyle(Color.soft)
            if !r.flag.isEmpty { Text(r.flag).foregroundStyle(Color.bad) }
            ForEach(r.same) { x in VStack(alignment: .leading, spacing: 8) { Text(x.text); Button("是同一筆，併起來") { join(x.id) }.buttonStyle(PlainBox()) } }
        }
    }
    private func join(_ other: String) { if store.act("join", ["id": id, "into": other]).error == nil { dismiss() } }
    private func basics(_ r: Entry) -> some View {
        Section {
            LabeledContent("哪一家") { TextField("自己補上店名", text: $shop).multilineTextAlignment(.trailing) }
            LabeledContent("金額") { HStack(spacing: 4) { Text(r.cur == "TWD" ? "$" : r.cur).foregroundStyle(Color.soft); TextField("0", text: $amount).keyboardType(.decimalPad).fixedSize() } }
            Picker("這是", selection: $type) { ForEach(TYPES, id: \.0) { Text($0.1).tag($0.0) } }
            if spendish { Picker("分類", selection: $cat) { if cat.isEmpty { Text("選分類").tag("") }; ForEach(CATS, id: \.self) { Text($0).tag($0) } } }
            DatePicker("什麼時候", selection: $at)
            TextField("備註，可以不填", text: $note)
        }
    }
    private var splitting: some View {
        Section {
            SplitRows(people: $people, share: share)
            Toggle("之後要報帳，先不算我的花費", isOn: $claim).toggleStyle(BeeToggle())
        } footer: { Text(share.text).foregroundStyle(share.over ? Color.bad : .soft) }
    }
    @ViewBuilder private func extras(_ r: Entry) -> some View {
        if !r.items.isEmpty { Section("買了什麼") { ForEach(Array(r.items.enumerated()), id: \.offset) { _, x in LabeledContent(x.name, value: x.cash) } } }
        if r.wait, !r.raw.isEmpty { Section { DisclosureGroup("看通知原文", isExpanded: $raw) { Text(r.raw).font(.subheadline).textSelection(.enabled) } } footer: { Text("記錄後原文就會刪掉。") } }
    }
    @ViewBuilder private func buttons(_ r: Entry) -> some View {
        Section {
            if !wrong.isEmpty { Text(wrong).foregroundStyle(Color.bad) }
            Button(r.wait ? "記錄" : "存起來", action: save).buttonStyle(MainButton(wide: true)).listRowInsets(EdgeInsets())
        }.listRowBackground(Color.clear)
        Section { Button(r.wait ? "略過這筆" : "刪掉這筆", role: .destructive) { store.skip(id); dismiss() }.frame(maxWidth: .infinity) }
    }
    private func load() {
        guard row == nil, let r: Entry = Core.shared.screen("row", ["id": id]) else { return }
        let d = store.drafts[id]
        shop = r.merchant; cat = d?.cat ?? r.cat; amount = r.amount > 0 ? plain(r.amount) : ""; type = r.type; at = Date(timeIntervalSince1970: r.at / 1000); claim = r.claim; note = d?.note ?? r.note; people = r.people; row = r; split()
    }
    private func split() { share = people.share(number(amount) ?? 0, row?.cur ?? "TWD") }
    private func save() {
        guard let r = row else { return }
        guard let n = number(amount), n > 0 else { wrong = "金額要大於 0"; return }
        var p: [String: Any] = ["merchant": shop, "cat": spendish ? cat : "", "amount": n, "type": type, "claim": type == "spend" && claim, "note": note]
        p["split"] = people.isEmpty || type != "spend" ? NSNull() : ["people": people.map(\.dict)] as [String: Any]
        // 沒動過時間就不要送，不然只有日期的帳會被當成有時間
        let ms = (at.timeIntervalSince1970 * 1000).rounded(); if abs(ms - r.at) >= 1000 { p["at"] = ms; p["noTime"] = false }
        let out = store.act("confirm", ["id": id, "patch": p], beep: r.wait, quiet: true)
        if let e = out.error { wrong = e } else { store.drafts[id] = nil; dismiss() }
    }
}

struct BudgetSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var values: [String: String] = [:]
    @State private var wrong = ""
    var body: some View {
        NavigationStack {
            Form {
                Section { ForEach(CATS, id: \.self) { c in LabeledContent(c) { TextField("不設", text: Binding(get: { values[c] ?? "" }, set: { values[c] = $0 })).keyboardType(.numberPad).multilineTextAlignment(.trailing) } } } footer: { Text("空著就是不設。每個月都一樣。") }
                if !wrong.isEmpty { Text(wrong).foregroundStyle(Color.bad) }
            }
            .scrollContentBackground(.hidden).background(Color.box.opacity(0.55))
            .navigationTitle("每月預算").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }; ToolbarItem(placement: .confirmationAction) { Button("存起來", action: save).bold() } }
        }.presentationBackground(Color.paper)
            .onAppear { if let b: Budgets = Core.shared.screen("budgets") { for x in b.list where x.value > 0 { values[x.name] = String(x.value) } } }
    }
    private func save() {
        var list: [[String: Any]] = []
        for c in CATS { let t = values[c] ?? ""; guard let n = t.isEmpty ? 0 : number(t), n >= 0, n <= 1e7 else { wrong = "\(c)要填數字"; return }; list.append(["name": c, "value": Int(n)]) }
        if let e = store.act("budgets", ["list": list], quiet: true).error { wrong = e } else { dismiss() }
    }
}

struct CatChips: View {
    @Binding var cat: String
    var body: some View { Flow { ForEach(CATS, id: \.self) { c in Chip(text: c, on: c == cat, rest: .paper) { cat = c } } } }
}
