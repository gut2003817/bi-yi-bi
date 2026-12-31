import CoreMotion
import SwiftUI

// 小巧思都放在這裡。原則：只在你碰到的時候動、不讓人多等、系統開了「減少動態效果」就安靜切換

/// 小嗶開關。關著是一顆縮成一團睡覺的黃點，打開會長出翅膀飛到花上，天也亮了
struct BeeToggle: ToggleStyle {
    @Environment(\.accessibilityReduceMotion) private var still
    func makeBody(configuration c: Configuration) -> some View {
        Button { withAnimation(still ? nil : .spring(duration: 0.75, bounce: 0.22)) { c.isOn.toggle() }; UIImpactFeedbackGenerator(style: c.isOn ? .soft : .light).impactOccurred() } label: {
            HStack(spacing: 14) { c.label; Spacer(minLength: 0); Meadow(t: c.isOn ? 1 : 0).frame(width: 84, height: 44) }.contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityRepresentation { Toggle(isOn: c.$isOn) { c.label } }
    }
}
private struct Meadow: View, Animatable {
    var t: Double
    var animatableData: Double { get { t } set { t = newValue } }
    var body: some View {
        Canvas { c, size in
            let on = max(0, min(1, t)), track = Path(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: size.height / 2)
            c.clip(to: track)
            c.fill(track, with: .color(Color(UIColor(hex: 0x3a4b5c)))); c.fill(track, with: .color(Color(UIColor(hex: 0xcfe6f2)).opacity(on)))
            // 夜裡的星星和月亮
            for (x, y, r) in [(46.0, 12.0, 1.5), (58, 26, 1.1), (69, 13, 1.7), (50, 33, 1.1)] { c.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r - on * 14, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.85 * (1 - on)))) }
            // 草地從底下長上來，花跟著開
            var hill = Path(); hill.move(to: CGPoint(x: 0, y: size.height)); hill.addLine(to: CGPoint(x: 0, y: size.height + 6 - 16 * on)); hill.addQuadCurve(to: CGPoint(x: size.width, y: size.height + 4 - 18 * on), control: CGPoint(x: size.width * 0.5, y: size.height - 18 * on)); hill.addLine(to: CGPoint(x: size.width, y: size.height)); hill.closeSubpath()
            c.fill(hill, with: .color(Color(UIColor(hex: 0x8cc79a))))
            flower(&c, CGPoint(x: 15, y: 34), 0.62 * on, 0xffffff); flower(&c, CGPoint(x: 71, y: 34), 0.95 * on, 0xffffff)
            // 小嗶：一路飛成一道弧線
            c.translateBy(x: 21 + 34 * t, y: 22 - sin(on * .pi) * 7 + 2.5 * on); c.scaleBy(x: 1 - 0.1 * on, y: 1 - 0.1 * on); c.rotate(by: .degrees(sin(on * .pi) * 16))
            bee(&c, on)
        }
        .overlay(Capsule().strokeBorder(Color.line.opacity(0.18), lineWidth: 1.5))
    }
    private func flower(_ c: inout GraphicsContext, _ p: CGPoint, _ k: Double, _ hex: UInt32) {
        guard k > 0.02 else { return }
        c.drawLayer { l in
            l.translateBy(x: p.x, y: p.y); l.scaleBy(x: k, y: k)
            for i in 0..<5 { let a = Double(i) * .pi * 2 / 5 - .pi / 2; l.fill(Path(ellipseIn: CGRect(x: cos(a) * 4.6 - 3.7, y: sin(a) * 4.6 - 3.7, width: 7.4, height: 7.4)), with: .color(Color(UIColor(hex: hex)))) }
            l.fill(Path(ellipseIn: CGRect(x: -3, y: -3, width: 6, height: 6)), with: .color(Color(UIColor(hex: 0xf5a623))))
        }
    }
    private func bee(_ c: inout GraphicsContext, _ on: Double) {
        let ink = Color(UIColor(hex: 0x22313d)), yellow = Color(UIColor(hex: 0xffd84f)), r = 14.5 - 2 * on
        // 翅膀和觸角是慢慢長出來的
        for side in [-1.0, 1] {
            c.drawLayer { l in l.translateBy(x: side * 5, y: -r * 0.75); l.rotate(by: .degrees(side * (12 + 26 * on))); l.scaleBy(x: max(0.01, on), y: max(0.01, on)); let w = Path(ellipseIn: CGRect(x: -5, y: -13, width: 10, height: 15)); l.fill(w, with: .color(.white.opacity(0.95))); l.stroke(w, with: .color(ink), lineWidth: 1.6) }
        }
        let body = Path(ellipseIn: CGRect(x: -r, y: -r * (1 - 0.1 * on), width: r * 2, height: r * 2 * (1 - 0.1 * on)))
        c.fill(body, with: .color(yellow))
        c.drawLayer { l in l.clip(to: body); for x in [-9.0, -3.2] { l.fill(Path(CGRect(x: x, y: -16, width: 3.2, height: 32)), with: .color(ink.opacity(on))) } }
        c.stroke(body, with: .color(ink.opacity(0.25 + 0.75 * on)), lineWidth: 1.8)
        let pen = StrokeStyle(lineWidth: 1.7, lineCap: .round)
        // 睡著的眼睛彎彎的，醒來變成圓圓的
        if on < 0.5 { c.stroke(Path(svg: "M-7 1q2.5 2.5 5 0M2 1q2.5 2.5 5 0"), with: .color(ink.opacity(1 - on * 2)), style: pen) }
        else { for x in [3.0, 8.4] { c.fill(Path(ellipseIn: CGRect(x: x - 1.3, y: -2.8, width: 2.6, height: 2.6)), with: .color(ink.opacity(on * 2 - 1))) }; c.stroke(Path(svg: "M4.2 2.2q1.6 1.6 3.2 0"), with: .color(ink.opacity(on * 2 - 1)), style: pen) }
        c.fill(Path(ellipseIn: CGRect(x: -9 + 8 * on, y: 3, width: 4, height: 2.6)), with: .color(Color(UIColor(hex: 0xff9f63)).opacity(0.8)))
        c.fill(Path(ellipseIn: CGRect(x: 5 + 4 * on, y: 3 - 0.6 * on, width: 4 - 1.2 * on, height: 2.6)), with: .color(Color(UIColor(hex: 0xff9f63)).opacity(0.8)))
    }
}

/// 手機一傾斜，罐子裡的蜂蜜也跟著晃。只在首頁看得到時才讀動作感測，看不到就停
@MainActor @Observable
final class Slosh {
    var angle = 0.0
    @ObservationIgnored private let m = CMMotionManager()
    @ObservationIgnored private var v = 0.0
    func start() {
        guard m.isDeviceMotionAvailable, !m.isDeviceMotionActive, !UIAccessibility.isReduceMotionEnabled else { return }
        m.deviceMotionUpdateInterval = 1 / 30
        m.startDeviceMotionUpdates(to: .main) { [weak self] d, _ in
            guard let d else { return }
            let goal = max(-0.5, min(0.5, d.gravity.x * 0.9)), push = d.userAcceleration.x * 0.22
            MainActor.assumeIsolated { self?.move(goal, push) }
        }
    }
    func stop() { m.stopDeviceMotionUpdates() }
    private func move(_ goal: Double, _ push: Double) {
        v += (goal - angle) * 0.13 + push; v *= 0.88
        let next = max(-0.8, min(0.8, angle + v)); if abs(next - angle) > 0.002 { angle = next }
    }
}

/// 首頁的預算罐，手機傾斜時蜂蜜會晃
struct HoneyJar: View {
    var left: Double
    @State private var slosh = Slosh()
    var body: some View {
        Jar(left: left, angle: slosh.angle).onAppear { slosh.start() }.onDisappear { slosh.stop() }
    }
}

/// 小嗶會從哪裡出發、飛去哪裡。畫面排好後把位置記下來
enum Spot { case jar, perch, sheet }
extension View {
    func spot(_ s: Spot, _ store: Store) -> some View { background(Finder(spot: s, store: store)) }
}
private struct Finder: View {
    var spot: Spot
    var store: Store
    @State private var mine = CGRect.zero
    var body: some View {
        GeometryReader { g in
            Color.clear
                .onAppear { mark(g.frame(in: .global)) }
                .onChange(of: g.frame(in: .global)) { _, f in mark(f) }
                // 換畫面時新的可能先出現，只收掉自己留的
                .onDisappear { if store.spots[spot] == mine { store.spots[spot] = nil } }
        }
    }
    private func mark(_ f: CGRect) { mine = f; store.spots[spot] = f }
}

/// 每記好一筆，上面那隻小嗶就飛去預算罐舀一口。
/// 罐子捲到外面或被蓋住時，畫面上方會先跳出一個罐子，所以不管從哪裡記都看得到
struct Scoop: Equatable {
    var count = 0
    var start = CGRect.zero
    /// 舀完飛回原位，不然就往左上飛走
    var returns = false
    var floating = false
    /// 刪掉紀錄：帶著蜂蜜飛回來，倒回罐子
    var pour = false
}
struct ScoopFlight: View {
    /// 低頭舀的那一刻，聲音的「滴」和蜂蜜下降都對準這裡
    static let pace = 8.0
    static let dip = 0.62 * pace
    static let length = 1.7 * pace
    /// 倒回去時，蜂蜜掉進罐子的那一刻
    static let land = 0.82 * pace
    @Environment(Store.self) private var store
    @Environment(\.accessibilityReduceMotion) private var still

    struct Act: Sendable { var go = 0.0, dive = 0.0, leave = 0.0, tilt = 0.0, show = 0.0, pop = 0.0, fall = 0.0 }

    var body: some View {
        GeometryReader { g in
            if !still {
                let size = g.size, origin = g.frame(in: .global).origin, store = store
                Color.clear.keyframeAnimator(initialValue: Act(), trigger: store.scoop.count) { _, a in FlightStage(a: a, area: size, o: origin, store: store) } keyframes: { _ in
                    KeyframeTrack(\.go) { MoveKeyframe(0); CubicKeyframe(1, duration: 0.5 * Self.pace) }
                    KeyframeTrack(\.dive) { MoveKeyframe(0); LinearKeyframe(0, duration: 0.5 * Self.pace); CubicKeyframe(1, duration: 0.18 * Self.pace); CubicKeyframe(1, duration: 0.12 * Self.pace); CubicKeyframe(0, duration: 0.25 * Self.pace) }
                    KeyframeTrack(\.leave) { MoveKeyframe(0); LinearKeyframe(0, duration: 1.05 * Self.pace); CubicKeyframe(1, duration: 0.6 * Self.pace) }
                    KeyframeTrack(\.tilt) { MoveKeyframe(0); CubicKeyframe(-12, duration: 0.3 * Self.pace); CubicKeyframe(0, duration: 0.2 * Self.pace); CubicKeyframe(24, duration: 0.18 * Self.pace); CubicKeyframe(20, duration: 0.12 * Self.pace); CubicKeyframe(0, duration: 0.25 * Self.pace); CubicKeyframe(-10, duration: 0.3 * Self.pace); CubicKeyframe(0, duration: 0.3 * Self.pace) }
                    KeyframeTrack(\.fall) { MoveKeyframe(0); LinearKeyframe(0, duration: 0.6 * Self.pace); CubicKeyframe(1, duration: 0.22 * Self.pace) }
                    KeyframeTrack(\.show) { MoveKeyframe(1); LinearKeyframe(1, duration: 1.4 * Self.pace); LinearKeyframe(0, duration: 0.25 * Self.pace) }
                    KeyframeTrack(\.pop) { MoveKeyframe(0); SpringKeyframe(1, duration: 0.3 * Self.pace, spring: .bouncy); LinearKeyframe(1, duration: 1.1 * Self.pace); CubicKeyframe(0, duration: 0.25 * Self.pace) }
                }
            }
        }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}
/// 飛行途中的某一刻
private struct FlightStage: View {
    let a: ScoopFlight.Act, area: CGSize, o: CGPoint, store: Store
    nonisolated init(a: ScoopFlight.Act, area: CGSize, o: CGPoint, store: Store) { self.a = a; self.area = area; self.o = o; self.store = store }
    private func mix(_ a: CGFloat, _ b: CGFloat, _ t: Double) -> CGFloat { a + (b - a) * t }

    var body: some View {
        let s = store.scoop
        let jar: CGRect = s.floating ? CGRect(x: area.width / 2 - 33, y: 150, width: 66, height: 82) : (store.spots[.jar] ?? .zero).offsetBy(dx: -o.x, dy: -o.y)
        let start = CGPoint(x: s.start.midX - o.x, y: s.start.midY - o.y)
        let over = s.pour ? CGPoint(x: jar.midX - 12, y: jar.minY - 30) : CGPoint(x: jar.midX, y: jar.minY - 18)
        let perch = store.spots[.perch].map { CGPoint(x: $0.midX - o.x, y: $0.midY - o.y) } ?? start
        let end = s.returns ? perch : CGPoint(x: -50, y: 40)
        // 去的時候往上拱一點，才像用飛的
        let hump = CGFloat(sin(a.go * .pi)) * 34
        let x = mix(mix(start.x, over.x, a.go), end.x, a.leave)
        let y = mix(mix(start.y, over.y, a.go), end.y, a.leave) - hump + CGFloat(a.dive) * (s.pour ? 4 : 22)
        let near = CGFloat(a.go * (1 - a.leave))
        let size: CGFloat = 1 - near * (s.floating ? 0.1 : 0.32)
        return ZStack {
            if s.floating {
                ZStack {
                    RoundedRectangle(cornerRadius: 32).fill(Color.box).shadow(color: .black.opacity(0.18), radius: 16, y: 6)
                    Jar(left: store.honey, width: 66).offset(y: 20)
                }
                .frame(width: 150, height: 150).scaleEffect(0.6 + 0.4 * a.pop).opacity(a.pop).position(x: jar.midX, y: jar.midY - 20)
            }
            if s.pour, a.go > 0, a.fall < 1 { drop(from: CGPoint(x: x + 17 * size, y: y + 26 * size), to: CGPoint(x: jar.midX, y: jar.midY)) }
            Bee(mood: .beep).frame(width: 62).rotationEffect(.degrees(a.tilt)).scaleEffect(size)
                .opacity(s.returns && a.leave >= 1 ? 0 : (s.returns ? (a.go > 0 ? 1 : 0) : (a.go > 0 ? a.show : 0)))
                .position(x: x, y: y)
        }
    }
    /// 小嗶抱著的那滴蜂蜜。fall 到 1 就進罐子了
    private func drop(from: CGPoint, to: CGPoint) -> some View {
        Honey().fill(Color.honey).overlay { Honey().stroke(Color.line, lineWidth: 2.4) }
            .frame(width: 19, height: 25).scaleEffect(1 - 0.35 * a.fall).opacity(min(1, (1 - a.fall) * 5))
            .position(x: mix(from.x, to.x, a.fall), y: mix(from.y, to.y, a.fall))
    }
}
private struct Honey: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path(); p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addCurve(to: CGPoint(x: r.midX, y: r.maxY), control1: CGPoint(x: r.maxX * 1.05, y: r.midY), control2: CGPoint(x: r.maxX * 1.05, y: r.maxY))
        p.addCurve(to: CGPoint(x: r.midX, y: r.minY), control1: CGPoint(x: -r.maxX * 0.05, y: r.maxY), control2: CGPoint(x: -r.maxX * 0.05, y: r.midY))
        p.closeSubpath(); return p
    }
}
