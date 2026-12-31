import Foundation

/// 記帳時的聲音，用算的，不用音檔。都壓在 900 Hz 以下，起音放軟，聽起來才不刺耳
enum Tone: String, CaseIterable, Identifiable {
    case wood = "木琴", bubble = "泡泡", bell = "小鈴"
    var id: String { rawValue }
    static var picked: Tone { Tone(rawValue: UserDefaults.standard.string(forKey: "tone") ?? "") ?? .wood }

    private static let rate = 44100.0
    private var length: Double { switch self { case .wood: 0.55; case .bubble: 0.22; case .bell: 0.7 } }

    /// 第 t 秒的波形，大約在 -1 到 1 之間
    func wave(_ t: Double) -> Double {
        switch self {
        case .wood: return Self.bar(t, 523.25) * 0.8 + Self.bar(t - 0.1, 783.99)
        case .bubble:
            // 音高往上滑一下，像泡泡冒出來
            let sweep = 340 * t + 420 * (t - 0.045 * (1 - exp(-t / 0.045)))
            return sin(2 * .pi * sweep) * min(1, t / 0.008) * exp(-t / 0.055)
        case .bell:
            let main = sin(2 * .pi * 659.25 * t) * exp(-t / 0.2)
            let low = sin(2 * .pi * 329.63 * t) * exp(-t / 0.14) * 0.35
            return (main + low) * min(1, t / 0.015)
        }
    }
    private static func bar(_ t: Double, _ hz: Double) -> Double {
        guard t > 0 else { return 0 }
        let body = sin(2 * .pi * hz * t) * exp(-t / 0.11)
        let knock = sin(2 * .pi * hz * 2 * t) * exp(-t / 0.025) * 0.18
        return (body + knock) * min(1, t / 0.006)
    }

    var wav: Data {
        let n = Int(Self.rate * length)
        let raw = (0..<n).map { wave(Double($0) / Self.rate) }
        let peak = raw.map(abs).max() ?? 1
        var pcm = Data(capacity: n * 2)
        for (i, v) in raw.enumerated() {
            // 最後 20 毫秒收乾淨，不要有喀一聲
            let tail = min(1, Double(n - 1 - i) / (Self.rate * 0.02))
            Self.put(Int16(v / peak * tail * 9000), &pcm)
        }
        var d = Data("RIFF".utf8)
        Self.put(UInt32(36 + pcm.count), &d); d.append(Data("WAVEfmt ".utf8)); Self.put(UInt32(16), &d); Self.put(UInt16(1), &d); Self.put(UInt16(1), &d)
        Self.put(UInt32(44100), &d); Self.put(UInt32(88200), &d); Self.put(UInt16(2), &d); Self.put(UInt16(16), &d)
        d.append(Data("data".utf8)); Self.put(UInt32(pcm.count), &d); d.append(pcm)
        return d
    }
    private static func put<T: FixedWidthInteger>(_ v: T, _ d: inout Data) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
}
