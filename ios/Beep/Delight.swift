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

/// 預算罐。每記一筆，小嗶就飛來舀走一口，蜂蜜降下來
struct HoneyJar: View {
    var left: Double; var scoop: Int
    @State private var slosh = Slosh()
    @Environment(\.accessibilityReduceMotion) private var still
    private struct Fly { var x = 60.0, y = 150.0, show = 0.0, tilt = 0.0 }
    var body: some View {
        Jar(left: left, angle: slosh.angle).animation(.smooth(duration: 0.9).delay(0.45), value: left)
            .overlay(alignment: .top) {
                if !still {
                    Bee(mood: .beep).frame(width: 34).keyframeAnimator(initialValue: Fly(), trigger: scoop) { v, f in v.offset(x: f.x, y: f.y).rotationEffect(.degrees(f.tilt)).opacity(f.show) } keyframes: { _ in
                        KeyframeTrack(\.x) { CubicKeyframe(4, duration: 0.45); CubicKeyframe(2, duration: 0.45); CubicKeyframe(-150, duration: 0.55); MoveKeyframe(60) }
                        KeyframeTrack(\.y) { CubicKeyframe(-30, duration: 0.45); SpringKeyframe(-12, duration: 0.22); SpringKeyframe(-32, duration: 0.23); CubicKeyframe(-120, duration: 0.55); MoveKeyframe(150) }
                        KeyframeTrack(\.show) { LinearKeyframe(1, duration: 0.12); LinearKeyframe(1, duration: 1.05); LinearKeyframe(0, duration: 0.28) }
                        KeyframeTrack(\.tilt) { CubicKeyframe(-10, duration: 0.45); CubicKeyframe(24, duration: 0.22); CubicKeyframe(0, duration: 0.23); CubicKeyframe(-16, duration: 0.55) }
                    }.allowsHitTesting(false)
                }
            }
            .onAppear { slosh.start() }.onDisappear { slosh.stop() }
    }
}
