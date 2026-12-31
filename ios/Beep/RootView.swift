import SwiftUI

struct RootView: View {
    @Environment(Store.self) private var store
    @State private var tall: CGFloat = 800

    var body: some View {
        frame
            .sheet(isPresented: bind(\.adding)) { AddSheet() }
            .sheet(isPresented: bind(\.budgeting)) { BudgetSheet() }
            .sheet(item: Binding(get: { store.editing.map(ID.init) }, set: { store.editing = $0?.id })) { EditSheet(id: $0.id) }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in store.typing = true }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in store.typing = false }
            .tint(.mark).onAppear(perform: jump)
            // 從小工具點進來，直接看今天和待記錄
            .onOpenURL { _ in store.tab = .book; store.go(day: "") }
    }
    private func bind(_ k: ReferenceWritableKeyPath<Store, Bool>) -> Binding<Bool> { Binding(get: { store[keyPath: k] }, set: { store[keyPath: k] = $0 }) }

    private var frame: some View {
        VStack(spacing: 0) {
            stack
            if store.tab == .book, store.path.isEmpty, let h = store.home, h.waiting > 0 {
                PilePanel(home: h, tall: tall).zIndex(1).transition(.move(edge: .bottom))
            }
            if !store.typing { Bar().zIndex(2) }
        }
        .background(Color.paper.ignoresSafeArea())
        .background(GeometryReader { g in Color.clear.onAppear { tall = g.size.height }.onChange(of: g.size.height) { _, h in if !store.typing { tall = h } } })
        .animation(.snappy, value: store.home?.waiting)
        .overlay { ScoopFlight() }
        .overlay(alignment: .top) { if let t = store.toast { ToastView(toast: t).padding(.top, 6).transition(.move(edge: .top).combined(with: .opacity)) } }
    }
    private var stack: some View {
        NavigationStack(path: Binding(get: { store.path }, set: { store.path = $0 })) {
            root.toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: Route.self) { r in page(r).navigationBarTitleDisplayMode(.inline).toolbarBackground(Color.paper, for: .navigationBar) }
        }
    }
    @ViewBuilder private var root: some View {
        switch store.tab {
        case .book: HomeView()
        case .spend: SpendView()
        case .fixed: FixedView()
        case .more: MoreView()
        }
    }
    @ViewBuilder private func page(_ r: Route) -> some View {
        switch r {
        case let .list(ym, cat): ListPage(ym: ym, cat: cat)
        case .phone: PhonePage()
        case .bring: BringPage()
        case .bill: BillPage()
        case .rules: RulesPage()
        case .data: DataPage()
        }
    }
    private func jump() {
        #if DEBUG
        let a = ProcessInfo.processInfo.arguments
        if a.contains("-spend") { store.tab = .spend }; if a.contains("-fixed") { store.tab = .fixed }; if a.contains("-more") { store.tab = .more }
        if a.contains("-phone") { store.tab = .more; store.path = [.phone] }; if a.contains("-data") { store.tab = .more; store.path = [.data] }
        if a.contains("-backup") { store.tab = .more; store.path = [.data]; Task { _ = try? await Backup.shared.choose(.documentsDirectory); await Backup.shared.run(.now) } }
        if a.contains("-scoop") { Task {
            try? await Task.sleep(for: .seconds(6)); if let l = store.home?.lines.first(where: { !$0.wait }) { store.skip(l.id) }
            try? await Task.sleep(for: .seconds(22)); for c in store.home?.cards ?? [] { Core.shared.act("drop", ["id": c.id]) }; store.reload()
            try? await Task.sleep(for: .seconds(2)); store.act("add", ["amount": 1200, "merchant": "阿義小館", "cat": "餐飲"])
            try? await Task.sleep(for: .seconds(2)); if let l = store.home?.lines.first(where: { !$0.wait }) { store.skip(l.id) }
        } }
        if a.contains("-add") { store.adding = true }; if a.contains("-month") { store.monthly = true; store.reload() }; if a.contains("-edit") { store.editing = store.home?.cards.last?.id }
        #endif
    }
    struct ID: Identifiable { var id: String }
}

struct ToastView: View {
    var toast: Toast
    @Environment(Store.self) private var store
    var body: some View {
        HStack(spacing: 16) {
            Text(toast.text).font(.subheadline.weight(.medium))
            if let u = toast.undo { Button("復原") { store.undo(u) }.font(.subheadline.weight(.bold)).foregroundStyle(Color.honey).frame(minHeight: 32) }
        }
        .foregroundStyle(.white).padding(.horizontal, 18).padding(.vertical, 9).background(Color(UIColor(hex: 0x22313d)), in: .rect(cornerRadius: 16)).shadow(color: .black.opacity(0.18), radius: 14, y: 5).padding(.horizontal, 16)
    }
}

/// 底下那排。中間的六邊形是記一筆
struct Bar: View {
    @Environment(Store.self) private var store
    var body: some View {
        HStack(alignment: .bottom, spacing: 0) {
            item(.book, "帳本", "list.bullet.rectangle.portrait", badge: store.home?.waiting ?? 0)
            item(.spend, "花費", "chart.bar.xaxis")
            Button { store.adding = true } label: {
                Image(systemName: "plus").font(.title2.weight(.heavy)).foregroundStyle(Color.onHoney).frame(width: 62, height: 70).background(Color.honey, in: Hexagon())
            }.offset(y: -4).padding(.top, -20).accessibilityLabel("記一筆").frame(maxWidth: .infinity)
            item(.fixed, "固定", "arrow.clockwise")
            item(.more, "更多", "ellipsis")
        }
        .padding(.top, 6).frame(maxWidth: 640).frame(maxWidth: .infinity)
        .background(alignment: .top) { Color.rule.frame(height: 1.5) }.background(Color.paper.ignoresSafeArea(edges: .bottom))
    }
    private func item(_ t: Tab, _ name: String, _ icon: String, badge: Int = 0) -> some View {
        Button { store.tab = t; if t == .book { store.reload() } } label: {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 21)).frame(height: 24)
                    .overlay(alignment: .topTrailing) { if badge > 0 { Text("\(badge)").font(.caption2.weight(.bold)).foregroundStyle(Color.onHoney).padding(.horizontal, 6).frame(minWidth: 20, minHeight: 20).background(Color.honey, in: .capsule).offset(x: 15, y: -7) } }
                Text(name).font(.caption)
            }
            .fontWeight(store.tab == t ? .bold : .regular).foregroundStyle(store.tab == t ? Color.ink : .soft).frame(maxWidth: .infinity, minHeight: 50).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(store.tab == t ? .isSelected : []).accessibilityValue(badge > 0 ? "\(badge) 筆待記錄" : "")
    }
}
