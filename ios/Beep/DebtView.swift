import SwiftUI

/// 有人還沒還錢時才出現的一條，點了就到欠款頁
struct OwedRow: View {
    var cash: String; var sub: String
    @Environment(Store.self) private var store
    var body: some View {
        Button { store.path.append(.debts) } label: {
            HStack(spacing: 10) {
                Image(systemName: "person.2").foregroundStyle(Color.mark)
                VStack(alignment: .leading, spacing: 2) { Text("別人還欠我 \(cash)").font(.headline).monospacedDigit(); Text(sub).font(.footnote).foregroundStyle(Color.soft) }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.soft)
            }
            .multilineTextAlignment(.leading).padding(.horizontal, 16).padding(.vertical, 12)
            .background(Color.box, in: .rect(cornerRadius: 20)).contentShape(.rect)
        }.buttonStyle(.plain)
    }
}

/// 誰欠我多少、還了哪幾筆。一個人一張卡片，還清的排在後面
struct DebtPage: View {
    @Environment(Store.self) private var store
    @State private var d: Debts?
    var body: some View {
        Page {
            if let d { if d.empty { none } else { total(d); list(d) } }
        }
        .navigationTitle("誰還沒還我").onAppear(perform: load).onChange(of: store.tick) { _, _ in load() }
    }
    private func load() { d = Core.shared.screen("debts") }
    private var none: some View {
        VStack(alignment: .leading, spacing: 10) {
            Bee(mood: .sleep).frame(width: 110)
            Text("沒有人欠你錢").font(.title3.weight(.heavy))
            Note(text: "記一筆時選「幾個人分」，寫上名字和金額，就會整理在這裡。")
        }.padding(.top, 14)
    }
    private func total(_ d: Debts) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Note(text: "別人一共還欠我")
            Text(d.total).font(.system(size: 46, weight: .black)).monospacedDigit().minimumScaleFactor(0.4).lineLimit(1)
            Note(text: d.sub)
        }.card(.sky)
    }
    @ViewBuilder private func list(_ d: Debts) -> some View {
        ForEach(d.people.filter { !$0.clear }) { FriendCard(friend: $0) }
        let done = d.people.filter(\.clear)
        if !done.isEmpty { Head(text: "都還清了"); ForEach(done) { FriendCard(friend: $0) } }
    }
}

private struct FriendCard: View {
    var friend: Debts.Friend
    @Environment(Store.self) private var store
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(friend.name).font(.title3.weight(.heavy)); Spacer()
                Text(friend.cash).font(.title3.weight(.heavy)).monospacedDigit().foregroundStyle(friend.clear ? Color.soft : .ink)
            }
            ForEach(friend.open, id: \.key) { owing($0) }
            if friend.open.count > 1, friend.named { Button("\(friend.open.count) 筆都還了") { store.act("settle", ["name": friend.id]) }.buttonStyle(PlainBox(wide: true)) }
            if !friend.back.isEmpty { returned }
        }.card()
    }
    private func owing(_ x: Debts.D) -> some View {
        HStack(spacing: 12) {
            entry(x); Text(x.cash).fontWeight(.semibold).monospacedDigit()
            Button("還了") { store.act("paid", ["id": x.id, "i": x.i]) }.buttonStyle(PlainBox()).fixedSize().accessibilityLabel("\(x.shop) \(x.cash) 還了")
        }
    }
    private var returned: some View {
        DisclosureGroup {
            VStack(spacing: 12) { ForEach(friend.back, id: \.key) { given($0) } }.padding(.top, 10)
        } label: {
            Label(friend.backText, systemImage: "checkmark.circle").font(.subheadline.weight(.semibold)).foregroundStyle(Color.mark)
        }
    }
    private func given(_ x: Debts.D) -> some View {
        HStack(spacing: 12) {
            entry(x); Text(x.cash).monospacedDigit().foregroundStyle(Color.soft)
            Button("還沒還") { store.act("paid", ["id": x.id, "i": x.i, "on": false]) }.buttonStyle(PlainBox()).fixedSize().accessibilityLabel("\(x.shop) \(x.cash) 改回還沒還")
        }
    }
    /// 點店名可以打開那筆帳，改名字或金額
    private func entry(_ x: Debts.D) -> some View {
        Button { store.editing = x.id } label: {
            VStack(alignment: .leading, spacing: 2) { Text(x.shop).fontWeight(.semibold); Text(x.sub).font(.footnote).foregroundStyle(Color.soft) }
                .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
        }.buttonStyle(.plain)
    }
}
