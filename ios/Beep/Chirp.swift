import AVFoundation

/// 記好一筆的聲音「舀一口」：小嗶嗡一下飛過來，再滴一滴蜂蜜。用算的，不用音檔。
/// drip 是滴下去的那一刻，動畫要對準它
enum Chirp {
    static let drip = 0.33
    private static let rate = 44100.0, length = 0.62

    static let wav: Data = {
        let n = Int(rate * length)
        var out = [Double](repeating: 0, count: n), wing = 0.0, drop = 0.0
        for i in 0..<n {
            let t = Double(i) / rate
            // 翅膀：音高從 310 往上到 420 Hz，高的諧波比較小聲，才不刺耳
            let f = 310 + 110 * min(1, t / 0.3)
            wing += 2 * .pi * f / rate
            var buzz = 0.0
            for k in 1...8 where Double(k) * f < 2600 { buzz += sin(Double(k) * wing) / pow(Double(k), 1.2) }
            buzz *= 0.7 + 0.3 * sin(2 * .pi * 34 * t)
            buzz *= min(1, t / 0.04) * max(0, min(1, (0.3 - t) / 0.1))
            // 蜂蜜：音高很快往上滑，聽起來就是「啵」
            let s = t - drip
            var plop = 0.0
            if s > 0 {
                drop += 2 * .pi * (800 - 460 * exp(-s / 0.03)) / rate
                plop = sin(drop) * min(1, s / 0.004) * exp(-s / 0.07)
            }
            let tail = min(1, Double(n - 1 - i) / (rate * 0.015))
            out[i] = (0.55 * buzz + plop) * tail
        }
        let peak = out.map(abs).max() ?? 1
        return pack(out.map { Int16($0 / peak * 9800) })
    }()

    private static func pack(_ s: [Int16]) -> Data {
        var d = Data("RIFF".utf8)
        func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        put(UInt32(36 + s.count * 2)); d.append(Data("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
        put(UInt32(44100)); put(UInt32(88200)); put(UInt16(2)); put(UInt16(16))
        d.append(Data("data".utf8)); put(UInt32(s.count * 2)); s.forEach { put($0) }
        return d
    }
}

/// 準備和播放聲音都不在主執行緒，第一次播要等系統開喇叭，放在主執行緒動畫會停住
final class Speaker: @unchecked Sendable {
    static let shared = Speaker()
    private let line = DispatchQueue(label: "beep.speaker", qos: .userInitiated)
    private var player: AVAudioPlayer?

    func warm() { line.async { self.ready() } }
    func play(after wait: Double) {
        guard UserDefaults.standard.object(forKey: "sound") as? Bool ?? true else { return }
        let due = Date.now.addingTimeInterval(wait)
        line.async {
            guard let p = self.ready() else { return }
            p.stop(); p.currentTime = 0
            p.play(atTime: p.deviceCurrentTime + max(0, due.timeIntervalSinceNow))
        }
    }
    @discardableResult private func ready() -> AVAudioPlayer? {
        if player == nil {
            try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
            player = try? AVAudioPlayer(data: Chirp.wav); player?.prepareToPlay()
        }
        return player
    }
}
