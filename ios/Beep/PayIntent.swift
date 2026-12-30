import AppIntents

/// 出現在「捷徑」裡的動作。搭配 iOS 27 的「通知」自動化，付款通知一到就在背景執行，不會打開 App
struct ReceiveNotice: AppIntent {
    static let title: LocalizedStringResource = "收下付款通知"
    static let description = IntentDescription("把通知放進嗶一筆的待記錄。驗證碼、廣告和聊天會自動略過，也不會留下內文。")
    static let openAppWhenRun = false
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @Parameter(title: "App") var app: String?
    @Parameter(title: "標題") var heading: String?
    @Parameter(title: "內文") var message: String
    @Parameter(title: "時間") var date: Date?

    static var parameterSummary: some ParameterSummary { Summary("收下 \(\.$app) 的通知：\(\.$heading) \(\.$message)") { \.$date } }

    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let said = await Inbox.receive(Notice(app: app ?? "", title: heading ?? "", body: message, at: (date ?? .now).timeIntervalSince1970 * 1000))
        return .result(value: said)
    }
}

/// 還沒有 iOS 27 時，可以用「交易」自動化，感應 Apple Pay 就會觸發
struct ReceiveApplePay: AppIntent {
    static let title: LocalizedStringResource = "收下 Apple Pay 付款"
    static let description = IntentDescription("搭配捷徑的「交易」自動化使用。")
    static let openAppWhenRun = false
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @Parameter(title: "商家") var merchant: String?
    @Parameter(title: "金額") var amount: String
    @Parameter(title: "卡片") var card: String?

    static var parameterSummary: some ParameterSummary { Summary("收下 \(\.$merchant) 的 \(\.$amount)") { \.$card } }

    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let said = await Inbox.receive(Notice(app: "錢包", merchant: merchant ?? "", amount: amount, card: card ?? "", at: Date.now.timeIntervalSince1970 * 1000))
        return .result(value: said)
    }
}
