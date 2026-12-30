import SwiftUI

/// 吉祥物小嗶。戴著耳機在聽付款的「嗶」聲。全部用程式畫，形狀和 web/bee.js 同一份
struct Bee: View {
    enum Mood { case hi, beep, sleep }
    var mood: Mood = .hi
    @State private var flap = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        GeometryReader { g in
            let k = g.size.width / 120
            ZStack {
                wing(22, 24).rotationEffect(.degrees(flap ? 16 : 0), anchor: UnitPoint(x: 40 / 120, y: 100 / 128))
                wing(98, -24).rotationEffect(.degrees(flap ? -16 : 0), anchor: UnitPoint(x: 80 / 120, y: 100 / 128))
                Canvas { c, _ in c.scaleBy(x: k, y: k); c.translateBy(x: 0, y: 8); draw(&c) }
            }
        }
        .aspectRatio(120 / 128, contentMode: .fit)
        .onAppear { if !still, mood != .sleep { withAnimation(.easeInOut(duration: mood == .beep ? 0.2 : 0.75).repeatForever(autoreverses: true)) { flap = true } } }
        .accessibilityHidden(true)
    }

    private func wing(_ x: CGFloat, _ deg: Double) -> some View {
        Canvas { c, size in
            let k = size.width / 120; c.scaleBy(x: k, y: k); c.translateBy(x: x, y: 94); c.rotate(by: .degrees(deg))
            let p = Path(ellipseIn: CGRect(x: -19, y: -13, width: 38, height: 26))
            c.fill(p, with: .color(.white.opacity(0.9))); c.stroke(p, with: .color(.line), lineWidth: 4)
        }
    }
    private func oval(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - rx, y: y - ry, width: rx * 2, height: ry * 2)) }

    private func draw(_ c: inout GraphicsContext) {
        let o = GraphicsContext.Shading.color(.line), dark = GraphicsContext.Shading.color(.onHoney), body = GraphicsContext.Shading.color(Color(UIColor(hex: 0xffd84f)))
        func pen(_ w: CGFloat) -> StrokeStyle { StrokeStyle(lineWidth: w, lineCap: .round, lineJoin: .round) }
        c.stroke(Path(svg: "M52 111v6M68 111v6"), with: o, style: pen(4.4))
        let tummy = oval(60, 90, 25, 23)
        c.drawLayer { l in l.clip(to: tummy); l.fill(tummy, with: body); l.fill(Path(svg: "M30 87q30 9 60 0v8q-30 9-60 0zM30 102q30 8 60 0v7q-30 8-60 0z"), with: dark) }
        c.stroke(tummy, with: o, style: pen(4.4))
        if mood == .beep {
            c.stroke(Path(svg: "M82 97q4 1 7-1"), with: o, style: pen(4.4))
            c.fill(oval(96, 95, 10, 10), with: .color(Color(UIColor(hex: 0xfff3b8)))); c.stroke(oval(96, 95, 10, 10), with: o, style: pen(3.6))
            c.stroke(Path(svg: "M96 90.5v9"), with: dark, style: pen(3.2))
        }
        c.stroke(Path(svg: "M48 13q-1-9-6-12M72 13q1-9 6-12"), with: o, style: pen(4.4))
        for x in [41.0, 79] { c.fill(oval(x, 0, 4.8, 4.8), with: body); c.stroke(oval(x, 0, 4.8, 4.8), with: o, style: pen(3.6)) }
        let head = Path(svg: "M60 13c25 0 40 14 40 34S84 80 60 80 20 67 20 47s15-34 40-34z")
        c.fill(head, with: body); c.stroke(head, with: o, style: pen(4.4))
        let band = Path(svg: "M18 47C17 21 34 10 60 10s43 11 42 37")
        c.stroke(band, with: o, style: pen(10.5)); c.stroke(band, with: .color(.phones), style: pen(3.6))
        for x in [9.0, 96] { let p = Path(roundedRect: CGRect(x: x, y: 38, width: 15, height: 25), cornerRadius: 7.5); c.fill(p, with: .color(.phones)); c.stroke(p, with: o, style: pen(4)) }
        if mood == .beep { c.stroke(Path(svg: "M2 43q-5 8 0 16M118 43q5 8 0 16"), with: .color(.mark), style: pen(4)) }
        for x in [39.0, 81] { c.fill(oval(x, 60, 7, 5), with: .color(Color(UIColor(hex: 0xff9f63)).opacity(0.72))) }
        switch mood {
        case .hi: c.fill(oval(51, 50, 3.3, 3.3), with: dark); c.fill(oval(69, 50, 3.3, 3.3), with: dark); c.stroke(Path(svg: "M54 57q6 6.5 12 0"), with: dark, style: pen(3.2))
        case .beep: c.fill(oval(51, 49, 3.5, 3.5), with: dark); c.fill(oval(69, 49, 3.5, 3.5), with: dark); c.fill(oval(60, 59, 4, 4.6), with: dark)
        case .sleep: c.stroke(Path(svg: "M46 50q5 4 9 0M65 50q5 4 9 0M56 58q4 2.5 8 0"), with: dark, style: pen(3.2))
        }
    }
}

/// 預算是一罐蜂蜜，left 是還剩幾成
struct Jar: View {
    var left: Double
    var body: some View {
        Canvas { c, size in
            let k = size.width / 44; c.scaleBy(x: k, y: k)
            let jar = Path(svg: "M7 14h30q3 2 3 7v22q0 7-7 7H11q-7 0-7-7V21q0-5 3-7z"), y = 46 - 34 * max(0, min(1, left))
            c.drawLayer { l in
                l.clip(to: jar); l.fill(jar, with: .color(Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: 0x11181d) : .white })))
                l.fill(Path(svg: "M0 \(y + 4)q11-5 22 0t22 0V54H0z"), with: .color(.honey))
            }
            c.stroke(jar, with: .color(.mark), lineWidth: 2.4); c.fill(Path(roundedRect: CGRect(x: 7, y: 5, width: 30, height: 8), cornerRadius: 3), with: .color(.mark))
        }.frame(width: 42, height: 52).accessibilityHidden(true)
    }
}

extension Path {
    /// 讀 SVG 的路徑文字，只支援小嗶用到的指令
    init(svg d: String) {
        self.init()
        var tokens: [String] = [], cur = ""
        func flush() { if !cur.isEmpty { tokens.append(cur); cur = "" } }
        for ch in d {
            if ch.isLetter { flush(); tokens.append(String(ch)) } else if ch == " " || ch == "," { flush() } else if ch == "-" { flush(); cur = "-" } else if ch == ".", cur.contains(".") { flush(); cur = "." } else { cur.append(ch) }
        }
        flush()
        var i = 0, op: Character = "M", p = CGPoint.zero, start = CGPoint.zero, ctrl = CGPoint.zero, was: Character = " "
        func num() -> CGFloat { defer { i += 1 }; return i < tokens.count ? CGFloat(Double(tokens[i]) ?? 0) : 0 }
        while i < tokens.count {
            if let c = tokens[i].first, c.isLetter { op = c; i += 1 }
            let rel = op.isLowercase, o = rel ? p : .zero
            func pt() -> CGPoint { let x = num(), y = num(); return CGPoint(x: o.x + x, y: o.y + y) }
            let kind = Character(op.uppercased())
            switch kind {
            case "M": p = pt(); start = p; move(to: p); op = rel ? "l" : "L"
            case "L": p = pt(); addLine(to: p)
            case "H": p.x = o.x + num(); addLine(to: p)
            case "V": p.y = o.y + num(); addLine(to: p)
            case "Q": ctrl = pt(); p = pt(); addQuadCurve(to: p, control: ctrl)
            case "T": ctrl = was == "Q" || was == "T" ? CGPoint(x: 2 * p.x - ctrl.x, y: 2 * p.y - ctrl.y) : p; p = pt(); addQuadCurve(to: p, control: ctrl)
            case "C": let a = pt(); ctrl = pt(); p = pt(); addCurve(to: p, control1: a, control2: ctrl)
            case "S": let a = was == "C" || was == "S" ? CGPoint(x: 2 * p.x - ctrl.x, y: 2 * p.y - ctrl.y) : p; ctrl = pt(); p = pt(); addCurve(to: p, control1: a, control2: ctrl)
            case "Z": closeSubpath(); p = start
            default: i += 1
            }
            was = kind
        }
    }
}
