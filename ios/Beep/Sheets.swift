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
    @State private var hint = Hint(cat: "", why: "", usual: [])
    @FocusState private var on: Bool

    var body: some View {
        NavigationStack {
            Page {
                if pasting {
                    Note(text: "把通知文字貼進來，好幾則一起貼也可以。")
                    TextEditor(text: $text).frame(minHeight: 160).padding(8).scrollContentBackground(.hidden).background(Color.box, in: .rect(cornerRadius: 14))
                    PasteButton(payloadType: String.self) { t in text = t.joined(separator: "\n") }.tint(.mark)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("$").font(.title.weight(.heavy)).foregroundStyle(Color.soft)
                        TextField("0", text: $amount).keyboardType(.decimalPad).font(.system(size: 46, weight: .heavy)).monospacedDigit().focused($on).accessibilityLabel("金額")
                    }
                    if !store.day.isEmpty, let h = store.home { Note(text: "會記在 \(h.dayTitle)") }
                    TextField("在哪裡花的", text: $shop).modifier(Field())
                    if !hint.usual.isEmpty, shop.isEmpty { Flow { ForEach(hint.usual, id: \.self) { x in Chip(text: x, on: false) { shop = x } } } }
                    CatChips(cat: Binding(get: { picked.isEmpty ? hint.cat : picked }, set: { picked = $0 }))
                    if !hint.why.isEmpty || !picked.isEmpty { Note(text: picked.isEmpty ? hint.why : "你選的") }
                    TextField("備註，可以不填", text: $note).modifier(Field())
                }
                if !wrong.isEmpty { Text(wrong).font(.subheadline.weight(.medium)).foregroundStyle(Color.bad) }
                Button(pasting ? "嗶，讀進來" : "嗶，記下來", action: save).buttonStyle(MainButton(wide: true))
                Button(pasting ? "改用打字" : "改用貼上通知") { pasting.toggle(); wrong = "" }.frame(maxWidth: .infinity, minHeight: 44)
            }
            .navigationTitle("記一筆").navigationBarTitleDisplayMode(.inline).toolbar { ToolbarItem(placement: .cancellationAction) { Button("關閉") { dismiss() } } }
        }
        .presentationDetents([.large]).presentationBackground(Color.paper)
        .onAppear { look(); on = true }.onChange(of: shop) { _, _ in look() }
    }
    private func look() { if let h: Hint = Core.shared.screen("add", ["name": shop]) { hint = h } }
    private func save() {
        wrong = ""
        let r: Core.Out
        if pasting {
            guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { wrong = "先把通知文字貼進來"; return }
            r = store.act("bring", ["text": text], beep: true, quiet: true)
        } else {
            r = store.act("add", ["amount": number(amount) ?? 0, "merchant": shop, "cat": picked, "note": note, "day": store.day], beep: true, quiet: true)
        }
        if let e = r.error { wrong = e } else { store.tab = .book; dismiss() }
    }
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
    @State private var share = ""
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
        .onAppear(perform: load).onChange(of: people.count) { _, _ in split() }.onChange(of: amount) { _, _ in split() }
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
    private var head: Binding<Int> {
        Binding(get: { people.count + 1 }, set: { n in if n > people.count + 1 { people.append(Person(name: "", paid: false)) } else if !people.isEmpty { people.removeLast() } })
    }
    private func name(_ i: Int) -> Binding<String> { Binding(get: { i < people.count ? people[i].name : "" }, set: { if i < people.count { people[i].name = String($0.prefix(12)) } }) }
    private func paid(_ i: Int) -> Binding<Bool> { Binding(get: { i < people.count && people[i].paid }, set: { if i < people.count { people[i].paid = $0 } }) }
    private var splitting: some View {
        Section {
            Stepper(value: head, in: 1...20) { HStack { Text("幾個人分"); Spacer(); Text(people.isEmpty ? "自己" : "\(people.count + 1) 人").foregroundStyle(Color.soft) } }
            ForEach(people.indices, id: \.self) { i in HStack { TextField("朋友 \(i + 1)", text: name(i)); Toggle("還了", isOn: paid(i)).fixedSize() } }
            Toggle("之後要報帳，先不算我的花費", isOn: $claim).toggleStyle(BeeToggle())
        } footer: { Text(share) }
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
    private func split() { if let w: Words = Core.shared.screen("share", ["amount": number(amount) ?? 0, "people": people.count, "cur": row?.cur ?? "TWD"]) { share = w.text } }
    private func save() {
        guard let r = row else { return }
        guard let n = number(amount), n > 0 else { wrong = "金額要大於 0"; return }
        var p: [String: Any] = ["merchant": shop, "cat": spendish ? cat : "", "amount": n, "type": type, "claim": type == "spend" && claim, "note": note]
        p["split"] = people.isEmpty || type != "spend" ? NSNull() : ["people": people.map { ["name": $0.name, "paid": $0.paid] as [String: Any] }] as [String: Any]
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
    var body: some View { Flow { ForEach(CATS, id: \.self) { c in Chip(text: c, on: c == cat) { cat = c } } } }
}
