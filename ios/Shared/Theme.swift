import SwiftUI

/// 三個顏色照 60／30／10 分：米白當底，蜂蜜黃是卡片和主要按鈕，灰藍（或綠）只放在每頁最該看的一塊
enum Tint {
    #if WIDGET
    static var green: Bool { Shelf.green }
    #else
    static var green: Bool { UserDefaults.standard.string(forKey: "tint") == "green" }
    #endif
    static func pick(_ blue: (UInt32, UInt32), _ leaf: (UInt32, UInt32)) -> Color {
        let (l, d) = green ? leaf : blue
        return Color(UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? d : l) })
    }
}
extension UIColor {
    convenience init(hex: UInt32) { self.init(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1) }
}
extension Color {
    static let honey = Color(UIColor(hex: 0xffd040))
    static var onHoney: Color { Tint.pick((0x22313d, 0x22313d), (0x17332a, 0x17332a)) }
    static var paper: Color { Tint.pick((0xfffefa, 0x12181d), (0xfffefa, 0x111d18)) }
    static var ink: Color { Tint.pick((0x22313d, 0xeef2f5), (0x17332a, 0xeef5ec)) }
    static var soft: Color { Tint.pick((0x66727c, 0xa3b0ba), (0x66736b, 0xa4b7ac)) }
    static var rule: Color { Tint.pick((0xebe7da, 0x2b363f), (0xebe7d8, 0x2a3d34)) }
    static var box: Color { Tint.pick((0xfff6d9, 0x2b2617), (0xfff6d9, 0x2b2617)) }
    static var sky: Color { Tint.pick((0xd9e7f0, 0x21394a), (0xd8ebdf, 0x1b4031)) }
    static var bad: Color { Tint.pick((0xb5341c, 0xff9d85), (0xb5341c, 0xff9d85)) }
    static var mark: Color { Tint.pick((0x4d6a80, 0xa9c3d5), (0x227353, 0x86d3ab)) }
    static var onMark: Color { Tint.pick((0xffffff, 0x12181d), (0xffffff, 0x111d18)) }
    static var prev: Color { Tint.pick((0xcbd6de, 0x4b5a66), (0xc9d8cd, 0x4a5f54)) }
    static var comb: Color { Tint.pick((0xffeaa6, 0x40371b), (0xffeaa6, 0x40371b)) }
    static var phones: Color { Tint.pick((0x8db4cc, 0x8db4cc), (0x57c99b, 0x57c99b)) }
    static var line: Color { Tint.pick((0x22313d, 0x0b1216), (0x17332a, 0x0b1216)) }
}

struct Hexagon: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: CGPoint(x: r.midX, y: r.minY))
            for (x, y) in [(1.0, 0.25), (1, 0.75), (0.5, 1), (0, 0.75), (0, 0.25)] { p.addLine(to: CGPoint(x: r.minX + r.width * x, y: r.minY + r.height * y)) }
            p.closeSubpath()
        }
    }
}

struct MainButton: ButtonStyle {
    var wide = false
    @Environment(\.isEnabled) private var on
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.body.weight(.bold)).foregroundStyle(Color.onHoney).padding(.horizontal, 18).frame(maxWidth: wide ? .infinity : nil, minHeight: 46)
            .background(Color.honey, in: .rect(cornerRadius: 13)).opacity(on ? (c.isPressed ? 0.7 : 1) : 0.4)
    }
}
struct PlainBox: ButtonStyle {
    var wide = false
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.body).foregroundStyle(Color.ink).padding(.horizontal, 15).frame(maxWidth: wide ? .infinity : nil, minHeight: 46)
            .background(Color.paper, in: .rect(cornerRadius: 13)).overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Color.rule, lineWidth: 1.5)).contentShape(.rect(cornerRadius: 13)).opacity(c.isPressed ? 0.6 : 1)
    }
}
struct Chip: View {
    var text: String; var on: Bool; var rest: Color = .clear; var act: () -> Void
    var body: some View {
        Button(action: act) {
            Text(text).font(.subheadline.weight(on ? .bold : .regular)).foregroundStyle(on ? Color.onMark : .ink).padding(.horizontal, 14).frame(minHeight: 40)
                .background(on ? Color.mark : rest, in: .capsule).overlay(Capsule().strokeBorder(on ? .clear : Color.rule, lineWidth: 1.5)).contentShape(.capsule)
        }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }
}
/// 一排放不下就換行
struct Flow: Layout {
    var gap: CGFloat = 8
    private func place(_ width: CGFloat, _ subs: Subviews) -> (CGSize, [CGPoint]) {
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, out: [CGPoint] = [], most: CGFloat = 0
        for s in subs {
            let z = s.sizeThatFits(.unspecified)
            if x > 0, x + z.width > width { x = 0; y += row + gap; row = 0 }
            out.append(CGPoint(x: x, y: y)); x += z.width + gap; row = max(row, z.height); most = max(most, x - gap)
        }
        return (CGSize(width: most, height: y + row), out)
    }
    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { place(p.width ?? .infinity, subviews).0 }
    func placeSubviews(in b: CGRect, proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let at = place(b.width, subviews).1
        for (s, q) in zip(subviews, at) { s.place(at: CGPoint(x: b.minX + q.x, y: b.minY + q.y), proposal: .unspecified) }
    }
}
/// 每一頁共用的外框
struct Page<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView { VStack(alignment: .leading, spacing: 14) { content }.frame(maxWidth: 640, alignment: .leading).padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 48).frame(maxWidth: .infinity) }
            .background(Color.paper).foregroundStyle(Color.ink).scrollDismissesKeyboard(.interactively)
    }
}
extension View {
    /// 一塊有底色的卡片。平常用 box，一頁只留一塊 sky
    func card(_ c: Color = .box) -> some View { padding(16).frame(maxWidth: .infinity, alignment: .leading).background(c, in: .rect(cornerRadius: 20)) }
}
struct Head: View { var text: String; var body: some View { Text(text).font(.title3.weight(.heavy)).padding(.top, 12).accessibilityAddTraits(.isHeader) } }
struct Note: View { var text: String; var body: some View { Text(text).font(.subheadline).foregroundStyle(Color.soft).fixedSize(horizontal: false, vertical: true) } }
struct MonthBar: View {
    var title: String; var canNext: Bool; var step: (Int) -> Void
    var body: some View {
        HStack(spacing: 0) {
            Text(title).font(.title2.weight(.heavy)); Spacer()
            Button { step(-1) } label: { Image(systemName: "chevron.left").frame(width: 44, height: 44) }.accessibilityLabel("上個月")
            Button { step(1) } label: { Image(systemName: "chevron.right").frame(width: 44, height: 44) }.disabled(!canNext).opacity(canNext ? 1 : 0.3).accessibilityLabel("下個月")
        }.font(.body.weight(.bold)).foregroundStyle(Color.ink)
    }
}
