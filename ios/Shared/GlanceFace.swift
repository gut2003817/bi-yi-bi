import SwiftUI
import WidgetKit

/// 小工具的畫面。小的和中的共用，App 裡的截圖頁也用同一份
struct GlanceFace: View {
    var glance: Glance?
    var wide = false
    /// 主畫面設成單色或透明時，圖案會糊成一塊，改用一條線表示
    var plain = false
    var wear: Bee.Wear = .none

    var body: some View {
        Group {
            if let g = glance { if wide { medium(g) } else { small(g) } } else { empty }
        }
        .foregroundStyle(Color.ink)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func small(_ g: Glance) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            soft(g.title)
            money(g.spent, .ink)
            Spacer(minLength: 4)
            HStack(alignment: .bottom, spacing: 6) {
                VStack(alignment: .leading, spacing: 5) {
                    if g.capped { soft(left(g)).privacySensitive() }
                    pill(g)
                }.layoutPriority(1)
                Spacer(minLength: 0)
                if !plain { honey(g, 36) }
            }
            if plain { line(g) }
        }
    }
    private func medium(_ g: Glance) -> some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                soft(g.title)
                money(g.spent, .ink)
                Spacer(minLength: 4)
                pill(g)
            }.frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 0) {
                soft("預算還剩")
                money(g.budget, g.over ? .bad : .ink)
                Spacer(minLength: 4)
                soft(g.capped ? g.total : "打開 App 設定")
                if plain { line(g) }
            }.frame(maxWidth: .infinity, alignment: .leading)
            if !plain { honey(g, 62).frame(maxHeight: .infinity, alignment: .bottom) }
        }
    }
    private var empty: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !plain { Bee(wear: wear).frame(width: 56) }
            Text("打開 Beep，這裡就會有數字").font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// 還有沒記的，小嗶就醒著等你；都記完了，牠趴在罐子上睡覺
    private func honey(_ g: Glance, _ width: CGFloat) -> some View {
        Jar(left: g.jar, width: width)
            .overlay(alignment: .top) {
                Bee(mood: g.waiting > 0 ? .beep : .sleep, wear: wear).frame(width: width * 0.86).offset(y: width * -0.84)
            }
    }
    private func left(_ g: Glance) -> String { g.over ? "超過預算了" : "還剩 \(g.budget)" }
    private func soft(_ t: String) -> some View { Text(t).font(.footnote).foregroundStyle(Color.soft).lineLimit(1).minimumScaleFactor(0.7) }
    private func money(_ t: String, _ c: Color) -> some View {
        Text(t).font(.title.weight(.heavy)).foregroundStyle(c).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5).privacySensitive().widgetAccentable()
    }
    @ViewBuilder private func pill(_ g: Glance) -> some View {
        if g.waiting == 0 { soft("都記完了") } else {
            let text = Text("\(g.waiting) 筆待記錄").font(.caption.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
            if plain { text } else {
                text.foregroundStyle(Color.onHoney).padding(.horizontal, 8).padding(.vertical, 4).background(Color.honey, in: .capsule)
            }
        }
    }
    private func line(_ g: Glance) -> some View {
        GeometryReader { r in
            Capsule().fill(Color.ink.opacity(0.2))
            Capsule().fill(Color.ink).frame(width: r.size.width * g.jar).widgetAccentable()
        }.frame(height: 5).padding(.top, 6)
    }
}
