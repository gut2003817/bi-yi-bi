import AVFoundation

/// 記好一筆的聲音「舀一口」，和刪掉時的「放回去」。舀是先嗡一下再一滴，放回去只有滴的聲音。用算的，不用音檔
struct Chirp {
    /// 滴下去的那一刻，動畫要對準它
    let drip: Double
    let wav: Data

    static let scoop = Chirp(drip: 0.33, length: 0.62, buzz: 0.3, wing: (310, 420), drops: [Drop(at: 0.33, from: 340, to: 800, loud: 1, fade: 0.07)])
    /// 一滴掉進罐子，後面跟一小滴
    static let pour = Chirp(drip: 0.01, length: 0.32, buzz: nil, drops: [Drop(at: 0.01, from: 330, to: 760, loud: 1, fade: 0.06), Drop(at: 0.13, from: 480, to: 900, loud: 0.35, fade: 0.035)])

    private struct Drop { var at, from, to, loud, fade: Double }
    private static let rate = 44100.0

    private init(drip: Double, length: Double, buzz: Double?, wing pitch: (Double, Double) = (0, 0), drops: [Drop]) {
        let rate = Chirp.rate, n = Int(rate * length)
        var out = [Double](repeating: 0, count: n), wing = 0.0, turn = drops.map { _ in 0.0 }
        for i in 0..<n {
            let t = Double(i) / rate
            var hum = 0.0
            if let long = buzz {
                // 高的諧波比較小聲，才不刺耳
                let f = pitch.0 + (pitch.1 - pitch.0) * min(1, t / long)
                wing += 2 * .pi * f / rate
                for k in 1...8 where Double(k) * f < 2600 { hum += sin(Double(k) * wing) / pow(Double(k), 1.2) }
                hum *= 0.7 + 0.3 * sin(2 * .pi * 34 * t)
                hum *= min(1, t / 0.04) * max(0, min(1, (long - t) / 0.1))
            }
            var plop = 0.0
            for (j, d) in drops.enumerated() where t > d.at {
                let s = t - d.at
                turn[j] += 2 * .pi * (d.to + (d.from - d.to) * exp(-s / 0.03)) / rate
                plop += d.loud * sin(turn[j]) * min(1, s / 0.004) * exp(-s / d.fade)
            }
            let tail = min(1, Double(n - 1 - i) / (rate * 0.015))
            out[i] = (0.55 * hum + plop) * tail
        }
        let peak = out.map(abs).max() ?? 1
        self.drip = drip; wav = Chirp.pack(out.map { Int16($0 / peak * 9800) })
    }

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
    enum Sound { case scoop, pour }
    static let shared = Speaker()
    private let line = DispatchQueue(label: "beep.speaker", qos: .userInitiated)
    private var players: [Sound: AVAudioPlayer] = [:]

    func warm() { line.async { _ = self.ready(.scoop); _ = self.ready(.pour) } }
    func play(_ sound: Sound, after wait: Double) {
        guard UserDefaults.standard.object(forKey: "sound") as? Bool ?? true else { return }
        let due = Date.now.addingTimeInterval(wait)
        line.async {
            guard let p = self.ready(sound) else { return }
            self.players.values.forEach { $0.stop() }; p.currentTime = 0
            p.play(atTime: p.deviceCurrentTime + max(0, due.timeIntervalSinceNow))
        }
    }
    private func ready(_ sound: Sound) -> AVAudioPlayer? {
        if let p = players[sound] { return p }
        if players.isEmpty { try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers) }
        let p = try? AVAudioPlayer(data: sound == .scoop ? Chirp.scoop.wav : Chirp.pour.wav); p?.prepareToPlay()
        players[sound] = p; return p
    }
}
