import SwiftUI

struct HomeView: View {
    @Environment(Store.self) private var store
    var body: some View {
        Page {
            HStack(spacing: 8) {
                HStack(spacing: 8) { hopping; Text("嗶一筆").font(.title.weight(.black)).fixedSize() }
                    .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if let h = store.home, !h.owed.isEmpty { owed(h) }
            }
            if let h = store.home { Cards(home: h); Week(home: h); Today(home: h) }
        }
    }
    /// 有人還沒還錢才出現。放在標題旁邊，不把週曆往下擠
    private func owed(_ h: Home) -> some View {
        Button { store.path = [.debts] } label: {
            HStack(spacing: 6) { Image(systemName: "person.2"); Text("欠我 \(h.owed)").monospacedDigit().lineLimit(1).minimumScaleFactor(0.7) }
                .font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink).padding(.horizontal, 14).frame(minHeight: 44)
                .background(Color.box, in: .capsule).contentShape(.capsule)
        }.buttonStyle(.plain).accessibilityLabel("別人還欠我 \(h.owed)，\(h.owedSub)")
    }
    private var hopping: some View {
        let ys: [CGFloat] = [0, -9, 0]
        return Bee(wear: Bee.now).frame(width: 44).phaseAnimator(ys, trigger: store.hop) { v, y in v.offset(y: y) } animation: { _ in Animation.bouncy(duration: 0.18) }
    }
}

private struct Cards: View {
    var home: Home
    @Environment(Store.self) private var store
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Button { store.tab = .spend } label: { spent }
            Button { store.budgeting = true } label: { budget }
        }.buttonStyle(.plain).fixedSize(horizontal: false, vertical: true)
    }
    private var spent: some View {
        VStack(alignment: .leading, spacing: 6) {
            small(home.spentTitle)
            big(home.spent, .ink)
            GeometryReader { g in bar(g.size.width) }.frame(height: 8)
            small(home.mixText)
        }.modifier(Box(tone: .box))
    }
    private func bar(_ width: CGFloat) -> some View {
        let gaps = CGFloat(home.mix.count - 1) * 2
        return HStack(spacing: 2) {
            if home.mix.isEmpty { Capsule().fill(Color.rule) }
            ForEach(Array(home.mix.enumerated()), id: \.offset) { i, part in
                piece(i, (width - gaps) * CGFloat(part))
            }
        }.clipShape(.capsule)
    }
    private func piece(_ i: Int, _ width: CGFloat) -> some View {
        let fade: Double = 1 - Double(i) * 0.15
        return Color.mark.opacity(fade).frame(width: max(3, width))
    }
    private var budget: some View {
        VStack(alignment: .leading, spacing: 6) {
            small("預算還剩")
            big(home.budget, home.over ? Color.bad : Color.ink)
            small(home.budgetText)
            Spacer(minLength: 0)
        }
        .modifier(Box(tone: .sky))
        .overlay(alignment: .bottomTrailing) { HoneyJar(left: store.honey).spot(.jar, store).padding(12) }
    }
    private func small(_ t: String) -> some View { Text(t).font(.footnote).foregroundStyle(Color.soft).lineLimit(1) }
    private func big(_ t: String, _ c: Color) -> some View { Text(t).font(.title.weight(.heavy)).foregroundStyle(c).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6) }
    private struct Box: ViewModifier { var tone: Color; func body(content: Content) -> some View { content.padding(16).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).background(tone, in: .rect(cornerRadius: 20)).contentShape(.rect(cornerRadius: 20)) } }
}

/// 週曆和月曆。左右滑也能換
private struct Week: View {
    var home: Home
    @Environment(Store.self) private var store
    var body: some View {
        VStack(spacing: 4) { bar; grid }
            .simultaneousGesture(DragGesture(minimumDistance: 30).onEnded { swiped($0.translation) })
    }
    private func swiped(_ w: CGSize) {
        guard abs(w.width) > abs(w.height) * 2 else { return }
        if w.width > 0 { step(-1) } else if home.canNext { step(1) }
    }
    private var bar: some View {
        HStack(spacing: 0) {
            Text(home.title).font(.title3.weight(.heavy)).fixedSize()
            if !home.isToday { back }
            Spacer(minLength: 0)
            Button { step(-1) } label: { icon("chevron.left", 38) }.accessibilityLabel("往前")
            Button { step(1) } label: { icon("chevron.right", 38) }
                .disabled(!home.canNext).opacity(home.canNext ? 1 : 0.35).accessibilityLabel("往後")
            HStack(spacing: 0) { mode("週", false); mode("月", true) }
                .padding(3).background(Color.sky, in: .rect(cornerRadius: 13))
            Button { store.path = [.list(ym: home.ym, cat: "")] } label: { icon("magnifyingglass", 40) }.accessibilityLabel("搜尋和整月明細")
        }.font(.body.weight(.semibold)).foregroundStyle(Color.ink)
    }
    private var back: some View {
        Button("返回今天") { withAnimation(.snappy) { store.go(day: "") } }
            .font(.subheadline.weight(.bold)).foregroundStyle(Color.mark)
            .padding(.horizontal, 8).frame(minHeight: 44).fixedSize()
    }
    private func icon(_ name: String, _ width: CGFloat) -> some View { Image(systemName: name).frame(width: width, height: 44) }

    private static let names: [String] = ["日", "一", "二", "三", "四", "五", "六"]
    private static let columns: [GridItem] = Array(repeating: GridItem(.flexible(), spacing: 0), count: 7)
    private var grid: some View {
        LazyVGrid(columns: Self.columns, spacing: 2) {
            ForEach(Self.names, id: \.self) { Text($0).font(.footnote).foregroundStyle(Color.soft).accessibilityHidden(true) }
            ForEach(Array(home.days.enumerated()), id: \.element.id) { i, d in
                dayButton(d).transition(grow(i))
            }
        }
    }
    private func dayButton(_ d: Day) -> some View {
        Button { store.go(day: d.now ? "" : d.id) } label: { face(d) }
            .buttonStyle(.plain).disabled(d.later).accessibilityLabel(d.label)
            .accessibilityAddTraits(d.on ? .isSelected : [])
    }
    private func face(_ d: Day) -> some View {
        let weight: Font.Weight = d.on || d.now ? .heavy : .regular
        let color: Color = d.on ? .onHoney : (d.now ? .mark : .ink)
        return Text("\(d.n)").font(.body.weight(weight)).monospacedDigit().foregroundStyle(color)
            .frame(maxWidth: .infinity, minHeight: 56)
            .overlay { dots(d) }
            .background { cell(d).frame(width: 49, height: 55) }
            .opacity(d.out || d.later ? 0.38 : 1)
            .contentShape(.rect)
    }
    private func dots(_ d: Day) -> some View {
        let color: Color = d.on ? .onHoney : .ink
        return HStack(spacing: 3) {
            if d.done { Circle().frame(width: 5, height: 5) }
            if d.wait { Circle().strokeBorder(lineWidth: 1.5).frame(width: 6, height: 6) }
        }.foregroundStyle(color).offset(y: 16)
    }
    /// 換成月曆時，一列一列像蜂巢蓋出來
    private func grow(_ i: Int) -> AnyTransition {
        let delay: Double = Double(i / 7) * 0.05 + Double(i % 7) * 0.015
        let pop: Animation = Animation.bouncy(duration: 0.4).delay(delay)
        let come: AnyTransition = AnyTransition.scale(scale: 0.3).combined(with: .opacity).animation(pop)
        let go: AnyTransition = AnyTransition.opacity.animation(.easeOut(duration: 0.1))
        return .asymmetric(insertion: come, removal: go)
    }
    /// 月曆是一片蜂巢：記過帳的那格填滿，還沒記的只有框，沒到的是淡淡的
    @ViewBuilder private func cell(_ d: Day) -> some View {
        if d.on { Hexagon().fill(Color.honey) } else if store.monthly, !d.out {
            if d.done { Hexagon().fill(Color.comb) } else if d.wait { Hexagon().stroke(Color.honey, style: StrokeStyle(lineWidth: 1.6, dash: [4, 3])) } else { Hexagon().stroke(Color.rule, lineWidth: 1.2) }
        }
    }
    private func step(_ n: Int) { withAnimation(.snappy) { store.reload(step: n) } }
    private func mode(_ name: String, _ on: Bool) -> some View {
        let picked = store.monthly == on
        return Button { withAnimation(.snappy) { store.monthly = on; store.reload() } } label: {
            Text(name).font(.subheadline.weight(.semibold)).foregroundStyle(picked ? Color.onMark : Color.ink)
                .frame(width: 34, height: 38)
                .background(picked ? Color.mark : Color.clear, in: .rect(cornerRadius: 10))
                .contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(picked ? .isSelected : [])
    }
}

private struct Today: View {
    var home: Home
    @Environment(Store.self) private var store
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) { Text(home.dayTitle).font(.title3.weight(.heavy)); Spacer(); Text(home.daySum).foregroundStyle(Color.soft).monospacedDigit() }.padding(.bottom, 4)
            ForEach(home.lines) { LineRow(line: $0) }
            if home.lines.isEmpty, home.any { Note(text: "這天沒有紀錄").padding(.vertical, 14) }
            if !home.any { calm } else if home.waiting == 0 { HStack(spacing: 14) { Bee(mood: .sleep).frame(width: 62); Note(text: "都記完了，小嗶在等下一聲嗶。") }.padding(.top, 24) }
        }
    }
    @ViewBuilder private var calm: some View {
        VStack(alignment: .leading, spacing: 12) {
            Bee(wear: Bee.now).frame(width: 138)
            if home.used || store.everPassed { Note(text: "小嗶在聽，付款就會嗶一聲。") } else {
                Text("讓小嗶幫你記").font(.title2.weight(.heavy))
                Text("付款通知一來就會出現在下面的「待記錄」，你只要按記錄或略過。")
                Button("設定自動記帳") { store.tab = .more; store.path = [.phone] }.buttonStyle(MainButton())
                Button("從載具發票帶進來") { store.tab = .more; store.path = [.bring] }.buttonStyle(PlainBox())
            }
        }.padding(.top, 20)
    }
}

/// 一筆帳。金額在左，還沒記的是灰色
struct LineRow: View {
    var line: Line
    @Environment(Store.self) private var store
    var body: some View {
        Button { store.editing = line.id } label: {
            row
        }.buttonStyle(.plain).overlay(alignment: .bottom) { Color.rule.frame(height: 1) }
            .contextMenu { Button("修改", systemImage: "pencil") { store.editing = line.id }; Button(line.wait ? "略過" : "刪掉", systemImage: "trash", role: .destructive) { store.skip(line.id) } }
    }
    private var row: some View {
        HStack(spacing: 14) {
            Text(line.cash).font(.body.weight(.heavy)).monospacedDigit().frame(minWidth: 84, alignment: .leading)
            VStack(alignment: .leading, spacing: 3) {
                Text(line.shop).font(.body.weight(.semibold))
                if !line.sub.isEmpty { Text(line.sub).font(.footnote).foregroundStyle(Color.soft) }
            }
            Spacer(minLength: 0)
            if line.wait { waiting }
        }
        .foregroundStyle(line.wait ? Color.soft : Color.ink).multilineTextAlignment(.leading)
        .padding(.vertical, 12).contentShape(.rect)
    }
    private var waiting: some View {
        Text("待記錄").font(.footnote).padding(.horizontal, 11).padding(.vertical, 5)
            .overlay(Capsule().strokeBorder(style: StrokeStyle(lineWidth: 1.4, dash: [4, 4])))
    }
}

/// 下方固定的待記錄。只有記錄和略過能讓一筆離開
struct PilePanel: View {
    var home: Home; var tall: CGFloat
    enum Size: Int { case peek, half, full }
    @State private var size = Size.half
    @State private var byShop = false
    @State private var inside: CGFloat = 220
    @Environment(Store.self) private var store
    private var room: CGFloat { switch size { case .peek: 0; case .half: min(inside, min(tall * 0.4, 380)); case .full: min(inside, tall * 0.66) } }

    var body: some View {
        VStack(spacing: 0) { handle; list }
        .background(Color.comb, in: UnevenRoundedRectangle(topLeadingRadius: 26, topTrailingRadius: 26))
        .overlay(alignment: .topTrailing) { bee }
        .shadow(color: .black.opacity(0.07), radius: 12, y: -5).padding(.top, -24).frame(maxWidth: 640)
        .accessibilityElement(children: .contain)
        // 看月曆時先讓開，切回週再打開
        .onAppear { if store.monthly { size = .peek } }
        .onChange(of: store.monthly) { _, m in withAnimation(.snappy) { size = m ? .peek : .half } }
    }
    private var next: Size { switch size { case .peek: .half; case .half: .full; case .full: .peek } }
    private var hint: String { switch size { case .peek: "打開"; case .half: "拉高"; case .full: "收起來" } }
    private func dragged(_ up: Bool) {
        let n = max(0, min(2, size.rawValue + (up ? 1 : -1)))
        withAnimation(.snappy) { size = Size(rawValue: n)! }
    }
    private var handle: some View {
        Button { withAnimation(.snappy) { size = next } } label: {
            HStack {
                Text("\(home.waiting) 筆待記錄").font(.title3.weight(.heavy))
                Spacer()
                Text(hint).font(.subheadline.weight(.semibold))
            }.padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 12).contentShape(.rect)
        }
        .buttonStyle(.plain).foregroundStyle(Color.ink)
        .overlay(alignment: .top) { Capsule().fill(Color.ink.opacity(0.2)).frame(width: 40, height: 4).padding(.top, 7) }
        .highPriorityGesture(DragGesture(minimumDistance: 14).onEnded { dragged($0.translation.height < 0) })
    }
    private var list: some View {
        ScrollView {
            VStack(spacing: 10) {
                if home.sure > 2 { Button("認得的 \(home.sure) 筆，一次記錄") { saveKnown() }.buttonStyle(MainButton(wide: true)) }
                if home.waiting > 5, !home.groups.isEmpty { chips }
                if byShop, home.waiting > 5 { shops } else { cards }
            }.padding(.horizontal, 12).padding(.bottom, 14).background(measure)
        }.frame(height: room).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
    }
    private var chips: some View {
        HStack {
            Chip(text: "一筆一筆", on: !byShop) { byShop = false }
            Chip(text: "依店家", on: byShop) { byShop = true }
            Spacer()
        }
    }
    private var left: Int {
        var n = home.waiting
        for g in home.groups { n -= g.ids.count }
        return n
    }
    @ViewBuilder private var shops: some View {
        ForEach(home.groups) { ShopCard(pile: $0) { save([$0]) } }
        if left > 0 { Note(text: "還有 \(left) 筆要一筆一筆看，可能重複、是退款，或沒寫店名。") }
    }
    @ViewBuilder private var cards: some View {
        ForEach(home.cards) { CardView(card: $0) }
        if home.waiting > 60 { Note(text: "先列 60 筆，處理幾筆就會往下補。") }
    }
    private var measure: some View {
        GeometryReader { g in
            Color.clear.onAppear { inside = g.size.height }
                .onChange(of: g.size.height) { _, h in withAnimation(.snappy) { inside = h } }
        }
    }
    private var bee: some View {
        let first: Card? = home.cards.first
        var cat = first?.cat ?? ""
        if let id = first?.id, let mine = store.drafts[id]?.cat { cat = mine }
        return Bee(mood: .beep, wear: Bee.of(cat)).frame(width: 62).opacity(store.leaving ? 0 : 1).id(first?.id).spot(.perch, store).offset(x: -84, y: -33).allowsHitTesting(false)
    }
    private func saveKnown() { save(home.groups.filter { !$0.cat.isEmpty && $0.known }) }
    private func save(_ g: [Pile]) { 
        let list: [[String: Any]] = g.map { p -> [String: Any] in ["id": p.id, "ids": p.ids, "cat": p.cat] }
        store.act("group", ["list": list], beep: true)
    }
}

struct CatMenu: View {
    var cat: String; var pick: (String) -> Void
    var body: some View {
        Menu {
            Picker("分類", selection: Binding(get: { cat }, set: pick)) { ForEach(CATS, id: \.self) { Text($0).tag($0) } }
        } label: {
            HStack { Text(cat.isEmpty ? "是哪一類？" : cat).lineLimit(1); Spacer(minLength: 4); Image(systemName: "chevron.up.chevron.down").font(.footnote.weight(.semibold)) }
                .foregroundStyle(Color.ink).padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 46).overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Color.rule, lineWidth: 1.5)).contentShape(.rect)
        }.accessibilityLabel("分類").accessibilityValue(cat.isEmpty ? "還沒選" : cat)
    }
}

private struct CardView: View {
    var card: Card
    @Environment(Store.self) private var store
    private var cat: String { store.drafts[card.id]?.cat ?? card.cat }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button { store.editing = card.id } label: { head }.buttonStyle(.plain)
            if !card.flag.isEmpty { Text(card.flag).font(.subheadline.weight(.medium)).foregroundStyle(Color.bad).fixedSize(horizontal: false, vertical: true) }
            memo
            actions
            if card.spend, !cat.isEmpty { Text(cat == card.cat ? card.why : "你剛剛選的").font(.footnote).foregroundStyle(Color.soft) }
        }.padding(16).background(Color.paper, in: .rect(cornerRadius: 20)).foregroundStyle(Color.ink)
    }
    private var head: some View {
        HStack {
            Text(card.cash).font(.title.weight(.heavy)).monospacedDigit()
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(card.shop).font(.headline)
                Text(card.when).font(.footnote).foregroundStyle(Color.soft)
            }.multilineTextAlignment(.trailing)
        }.contentShape(.rect)
    }
    private var note: Binding<String> {
        Binding(get: { store.drafts[card.id]?.note ?? card.note },
                set: { store.drafts[card.id, default: Draft()].note = String($0.prefix(80)) })
    }
    private var memo: some View {
        TextField("備註，可以不填", text: note)
            .submitLabel(.done).padding(.horizontal, 14).frame(minHeight: 46)
            .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Color.rule, lineWidth: 1.5))
    }
    private var actions: some View {
        HStack(spacing: 8) {
            if card.spend { CatMenu(cat: cat) { c in store.drafts[card.id, default: Draft()].cat = c } } else { Note(text: "\(card.kind)，不算花費").frame(maxWidth: .infinity, alignment: .leading) }
            Button("略過") { store.skip(card.id) }.buttonStyle(PlainBox()).fixedSize()
            Button("記錄") { store.record(card) }.buttonStyle(MainButton()).fixedSize()
        }
    }
}
private struct ShopCard: View {
    var pile: Pile; var save: (Pile) -> Void
    @State private var cat: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack { Text(pile.name).font(.headline); Spacer(); Text("\(pile.ids.count) 筆，\(pile.cash)").foregroundStyle(Color.soft).monospacedDigit() }
            HStack { CatMenu(cat: cat ?? pile.cat) { cat = $0 }; Button(pile.ids.count > 1 ? "都記錄" : "記錄") { var p = pile; p.cat = cat ?? pile.cat; save(p) }.buttonStyle(MainButton()).fixedSize().disabled((cat ?? pile.cat).isEmpty) }
        }.padding(16).background(Color.paper, in: .rect(cornerRadius: 20)).foregroundStyle(Color.ink)
    }
}
