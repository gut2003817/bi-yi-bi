import Charts
import SwiftUI

struct SpendView: View {
    @Environment(Store.self) private var store
    @State private var s: Spend?
    @State private var ym = ""
    @State private var picked: Int?

    var body: some View {
        Page {
            if let s {
                MonthBar(title: s.title, canNext: s.canNext) { load($0) }
                if s.empty { VStack(alignment: .leading, spacing: 10) { Bee(mood: .sleep).frame(width: 110); Text("這個月還沒有紀錄").font(.title2.weight(.heavy)); Note(text: s.emptyText) }.padding(.top, 20) } else { report(s) }
            }
        }.onAppear { load(0) }.onChange(of: store.tick) { _, _ in load(0) }
    }
    private func load(_ step: Int) { if let x: Spend = Core.shared.screen("spend", ["ym": ym, "step": step]) { s = x; if x.ym != ym { picked = nil }; ym = x.ym } }

    @ViewBuilder private func report(_ s: Spend) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) { Text("NT$").font(.headline).foregroundStyle(Color.soft); Text(s.total).font(.system(size: 46, weight: .black)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1) }
            Note(text: s.sub)
        }.card(.sky)
        if s.says.isEmpty { if !s.why.isEmpty { Note(text: s.why) } } else { VStack(alignment: .leading, spacing: 8) { ForEach(s.says, id: \.self) { Text($0) } }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color.box, in: .rect(cornerRadius: 18)) }
        ForEach(s.extra, id: \.self) { Note(text: $0) }

        Head(text: "花在哪一類")
        VStack(alignment: .leading, spacing: 2) {
            if s.compare { HStack(spacing: 14) { key(.mark, "這個月"); key(.prev, "上個月") }.font(.footnote).foregroundStyle(Color.soft) }
            ForEach(s.cats) { c in Button { store.path = [.list(ym: s.ym, cat: c.name)] } label: { CatBar(c: c, compare: s.compare) }.buttonStyle(.plain) }
        }.card()

        Head(text: "每天花多少")
        Text(picked.flatMap { d in s.days.first { $0.day == d }?.text } ?? s.peak).font(.subheadline.weight(.semibold)).frame(minHeight: 22)
        Chart(s.days) { d in
            BarMark(x: .value("日期", d.day), y: .value("花費", d.sum), width: .fixed(7)).foregroundStyle(picked == nil || picked == d.day ? Color.mark : Color.prev).cornerRadius(3).accessibilityLabel(d.text)
        }
        .chartXScale(domain: 0.4...(Double(s.days.count) + 0.6)).chartXSelection(value: $picked)
        .chartXAxis { AxisMarks(values: [1, 10, 20, 30].filter { $0 <= s.days.count }) { _ in AxisValueLabel().foregroundStyle(Color.soft) } }
        .chartYAxis { AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) { _ in AxisGridLine().foregroundStyle(Color.rule); AxisValueLabel().foregroundStyle(Color.soft) } }
        .frame(height: 160)
        if !s.fixed.isEmpty { Note(text: s.fixed) }

        HStack { Head(text: "每月預算"); Spacer(); Button(s.budgets.isEmpty ? "設定" : "調整") { store.budgeting = true }.buttonStyle(PlainBox()) }
        if s.budgets.isEmpty { Note(text: "可以只設一兩類，例如餐飲。") }
        ForEach(s.budgets) { b in
            VStack(alignment: .leading, spacing: 6) {
                HStack { Text(b.name).bold(); Spacer(); Text(b.left).foregroundStyle(b.over ? Color.bad : .ink) }
                GeometryReader { g in ZStack(alignment: .leading) { Capsule().fill(Color.rule); Capsule().fill(b.over ? Color.bad : .honey).frame(width: max(8, g.size.width * b.part)) } }.frame(height: 10)
                Note(text: b.sub)
            }.accessibilityElement(children: .combine)
        }
        if !s.basket.isEmpty || !s.moves.isEmpty {
            Head(text: "你的物價"); if !s.basket.isEmpty { Text(s.basket) }
            ForEach(Array(s.moves.enumerated()), id: \.offset) { _, m in VStack(alignment: .leading, spacing: 2) { HStack { Text(m.name).bold(); Spacer(); Text(m.cash).monospacedDigit() }; Note(text: m.sub) } }
            Note(text: "最近 60 天和再往前 60 天比，新舊價格都看過兩次才算。")
        }
        tops("買了什麼", s.goods); tops("最常去的店", s.shops)
    }
    private func key(_ c: Color, _ t: String) -> some View { HStack(spacing: 5) { RoundedRectangle(cornerRadius: 3).fill(c).frame(width: 12, height: 12); Text(t) } }
    @ViewBuilder private func tops(_ title: String, _ list: [Top]) -> some View {
        if !list.isEmpty { Head(text: title); ForEach(Array(list.enumerated()), id: \.offset) { i, t in HStack(spacing: 12) { Text("\(i + 1)").foregroundStyle(Color.soft).monospacedDigit().frame(width: 20, alignment: .leading); Text(t.name).fontWeight(.semibold); Spacer(); Text(t.count).foregroundStyle(Color.soft); Text(t.cash).monospacedDigit().frame(minWidth: 70, alignment: .trailing) } } }
    }
}
private struct CatBar: View {
    var c: Spend.Cat; var compare: Bool
    var body: some View {
        VStack(spacing: 6) {
            HStack { Text(c.name).fontWeight(.semibold); Spacer(); if !c.diff.isEmpty { Text(c.diff).font(.footnote).foregroundStyle(Color.soft) }; Text(c.cash).fontWeight(.bold).monospacedDigit().frame(minWidth: 64, alignment: .trailing); Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Color.soft) }
            GeometryReader { g in VStack(alignment: .leading, spacing: 3) { if c.now > 0 { bar(.mark, g.size.width * c.now) } else { Color.clear.frame(height: 8) }; if compare, c.before > 0 { bar(.prev, g.size.width * c.before) } } }.frame(height: compare ? 19 : 8)
        }.padding(.vertical, 8).contentShape(.rect).accessibilityElement(children: .combine)
    }
    private func bar(_ color: Color, _ w: CGFloat) -> some View { Capsule().fill(color).frame(width: max(4, w), height: 8) }
}

struct ListPage: View {
    @State var ym: String; @State var cat: String
    @Environment(Store.self) private var store
    @State private var l: Listing?
    @State private var q = ""
    @State private var kind = ""
    @State private var share: ShareFile?
    private var query: [String: Any] { ["ym": ym, "q": q, "kind": kind, "cat": cat] }

    var body: some View {
        Page {
            if let l {
                if !l.owed.isEmpty, q.isEmpty { debts(l) }
                if l.found.isEmpty { MonthBar(title: l.title, canNext: l.canNext) { load($0) }; filters } else { Text(l.found).font(.headline) }
                LazyVStack(alignment: .leading, spacing: 0) { ForEach(l.days) { d in day(d) } }
                if l.days.isEmpty { Note(text: "這裡沒有紀錄。") }
            }
        }
        .searchable(text: $q, placement: .navigationBarDrawer(displayMode: .always), prompt: "店家、買過的東西或備註").navigationTitle("明細")
        .toolbar { Menu("更多", systemImage: "square.and.arrow.up") {
            Button("存成 CSV", systemImage: "tablecells") { share = ShareFile("csv", query) }
            Button("複製到試算表", systemImage: "doc.on.doc") { if let f = Core.shared.file("tsv", query) { UIPasteboard.general.string = f.text; store.say("複製好了，到試算表貼上就可以") } }
        } }
        .sheet(item: $share) { ShareSheet(file: $0) }
        .onAppear { load(0) }.onChange(of: q) { _, _ in load(0) }.onChange(of: store.tick) { _, _ in load(0) }
    }
    private func day(_ d: Listing.D) -> some View { VStack(alignment: .leading, spacing: 0) { Text(d.title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.soft).padding(.top, 14); ForEach(d.lines) { LineRow(line: $0) } } }
    private var filters: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack {
                kindChip("", "全部"); kindChip("claim", "要報帳"); kindChip("split", "還沒還我")
                if !cat.isEmpty { Chip(text: "\(cat) ×", on: true) { cat = ""; load(0) } }
            }
        }
    }
    private func kindChip(_ k: String, _ name: String) -> some View { Chip(text: name, on: kind == k) { kind = k; load(0) } }
    private func debts(_ l: Listing) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(l.owed).font(.headline)
            ForEach(l.people) { p in
                DisclosureGroup { ForEach(p.items) { i in debt(i) } } label: { HStack { Text(p.name).bold(); Spacer(); Text(p.cash).monospacedDigit() } }
            }
        }.padding(16).background(Color.box, in: .rect(cornerRadius: 18))
    }
    private func debt(_ i: Listing.Debt) -> some View { HStack { Text(i.text).font(.subheadline); Spacer(); Button("還了") { store.act("paid", ["id": i.id, "i": i.i]) }.buttonStyle(PlainBox()) } }
    private func load(_ step: Int) { var a = query; a["step"] = step; if let x: Listing = Core.shared.screen("list", a) { l = x; ym = x.ym } }
}

struct FixedView: View {
    @Environment(Store.self) private var store
    @State private var f: Fixed?
    var body: some View {
        Page {
            Text("固定扣款").font(.title2.weight(.heavy))
            if let f {
                if f.empty { VStack(alignment: .leading, spacing: 10) { Bee().frame(width: 110); Text("還沒看到固定扣款").font(.title3.weight(.heavy)); Note(text: "同一家店每個月差不多日子、差不多金額扣兩次，就會出現在這裡。訂閱和帳單都算。") }.padding(.top, 14) } else {
                    VStack(alignment: .leading, spacing: 6) {
                        Note(text: "固定要付的，照最近一次的金額，一年約")
                        HStack(alignment: .firstTextBaseline, spacing: 6) { Text("NT$").font(.headline).foregroundStyle(Color.soft); Text(f.year).font(.system(size: 46, weight: .black)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5) }
                        Note(text: f.month)
                    }.card(.sky)
                    ForEach(f.rises, id: \.name) { r in VStack(alignment: .leading, spacing: 4) { Text(r.name).font(.headline); Text(r.sub).font(.subheadline) }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color.comb, in: .rect(cornerRadius: 18)) }
                    Head(text: "接下來")
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(f.list) { x in
                            DisclosureGroup {
                                VStack(alignment: .leading, spacing: 10) { Text(x.more).font(.subheadline); Button("這不是固定扣款") { store.act("ignore", ["name": x.name]) }.buttonStyle(PlainBox()) }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 8)
                            } label: { VStack(alignment: .leading, spacing: 3) { HStack { Text(x.name).bold(); Spacer(); Text(x.cash).bold().monospacedDigit() }; Text(x.sub).font(.footnote).foregroundStyle(x.late ? Color.bad : .soft) }.padding(.vertical, 8).foregroundStyle(Color.ink) }
                            if x.id != f.list.last?.id { Color.ink.opacity(0.1).frame(height: 1) }
                        }
                    }.card()
                    if !f.stopped.isEmpty { Note(text: f.stopped) }
                }
            }
        }.onAppear(perform: load).onChange(of: store.tick) { _, _ in load() }
    }
    private func load() { if let x: Fixed = Core.shared.screen("fixed") { f = x } }
}

/// 要交出去的檔案：先寫到暫存區，再打開系統的分享畫面
struct ShareFile: Identifiable {
    let id = UUID(); let url: URL
    init?(_ name: String, _ q: [String: Any] = [:]) {
        guard let f = Core.shared.file(name, q) else { return nil }
        url = FileManager.default.temporaryDirectory.appending(path: f.name)
        guard (try? f.text.write(to: url, atomically: true, encoding: .utf8)) != nil else { return nil }
    }
}
struct ShareSheet: UIViewControllerRepresentable {
    var file: ShareFile
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [file.url], applicationActivities: nil) }
    func updateUIViewController(_ v: UIActivityViewController, context: Context) {}
}
