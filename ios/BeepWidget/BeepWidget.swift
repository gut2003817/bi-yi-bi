import SwiftUI
import WidgetKit

struct Moment: TimelineEntry { var date: Date; var glance: Glance? }

/// 只讀 App 放好的數字，不碰帳本
struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Moment { Moment(date: .now, glance: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (Moment) -> Void) {
        let g = GlanceBook.load()?.at(.now)
        completion(Moment(date: .now, glance: g ?? (context.isPreview ? .sample : nil)))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Moment>) -> Void) {
        let now = Date.now
        guard let b = GlanceBook.load() else {
            // 手機重開機後還沒解鎖，或還沒打開過新版 App，晚點再看
            completion(Timeline(entries: [Moment(date: now, glance: nil)], policy: .after(now.addingTimeInterval(900))))
            return
        }
        let all = GlanceBook.moments(from: now, turn: b.turn).map { Moment(date: $0, glance: b.at($0)) }
        completion(Timeline(entries: all, policy: .atEnd))
    }
}

struct MomentView: View {
    var moment: Moment
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    var body: some View {
        GlanceFace(glance: moment.glance, wide: family == .systemMedium, plain: mode != .fullColor, wear: Bee.at(moment.date))
            .containerBackground(for: .widget) { Color.box }
            .typesettingLanguage(Locale.Language(identifier: "zh-Hant"))
            .widgetURL(URL(string: "beep://book"))
    }
}

@main
struct BeepWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "glance", provider: Provider()) { MomentView(moment: $0) }
            .configurationDisplayName("這個月的蜂蜜")
            .description("這個月花多少、預算還剩多少、幾筆待記錄。")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
