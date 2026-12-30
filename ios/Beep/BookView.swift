import SwiftUI
import UserNotifications
import WebKit

struct BookView: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> WKWebView { context.coordinator.make() }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// 網頁和手機之間只有幾件事：存帳本、收通知、分享檔案、打開捷徑
@MainActor
final class Bridge: NSObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private(set) var web: WKWebView!
    private var ready = false

    func make() -> WKWebView {
        let c = WKWebViewConfiguration()
        c.userContentController.add(Weak(self), name: "beep")
        c.userContentController.addUserScript(WKUserScript(source: "window.__beepBook=\(Self.quoted(Inbox.loadBook()));window.__beepLast=\(Self.last());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: c)
        web.uiDelegate = self; web.navigationDelegate = self
        web.isOpaque = false; web.backgroundColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.067, green: 0.114, blue: 0.094, alpha: 1) : UIColor(red: 0.984, green: 0.992, blue: 0.973, alpha: 1) }
        web.scrollView.contentInsetAdjustmentBehavior = .never
        if let u = Bundle.main.url(forResource: "index", withExtension: "html") { web.loadFileURL(u, allowingReadAccessTo: u) }
        NotificationCenter.default.addObserver(forName: Inbox.changed, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.push() } }
        return web
    }

    /// JSON 文字可以直接當成 JavaScript 字串，換行符號另外處理
    static func quoted(_ s: String?) -> String {
        guard let s, let d = try? JSONEncoder().encode(s), let t = String(data: d, encoding: .utf8) else { return "null" }
        return t.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
    static func last() -> String {
        guard let o = UserDefaults.standard.dictionary(forKey: "last"), let d = try? JSONSerialization.data(withJSONObject: o) else { return "null" }
        return String(data: d, encoding: .utf8) ?? "null"
    }

    func push() {
        guard ready else { return }
        let list = Inbox.waiting()
        guard let d = try? JSONEncoder().encode(list), let text = String(data: d, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.beepInbox(JSON.parse(\(Self.quoted(text))),\(Self.last()))")
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, let b = m.body as? [String: Any], let op = b["op"] as? String else { return }
        switch op {
        case "ready": ready = true; push()
        case "save":
            guard let text = b["text"] as? String else { return }
            // 帳本寫成功了，才能把通知刪掉
            if Inbox.saveBook(text) { Inbox.done(b["took"] as? [String] ?? []) } else { web.evaluateJavaScript("window.beepFull&&window.beepFull()") }
            badge(b["wait"] as? Int ?? 0)
        case "sample": Inbox.receive(Notice(app: "測試", title: "消費通知", body: "您的信用卡末四碼1234消費新臺幣1元，商店:嗶一筆測試", at: Date.now.timeIntervalSince1970 * 1000))
        case "shortcuts": if let u = URL(string: "shortcuts://") { UIApplication.shared.open(u) }
        case "share": share(b["name"] as? String ?? "嗶一筆.txt", b["text"] as? String ?? "")
        default: break
        }
    }

    private func badge(_ n: Int) {
        if n > 0, !UserDefaults.standard.bool(forKey: "askedBadge") {
            UserDefaults.standard.set(true, forKey: "askedBadge")
            // 只要圖示上的數字，不要通知橫幅，因為銀行已經通知過一次了
            UNUserNotificationCenter.current().requestAuthorization(options: [.badge]) { _, _ in Inbox.badge(n) }
        } else { Inbox.badge(n) }
    }
    private func share(_ name: String, _ text: String) {
        let u = FileManager.default.temporaryDirectory.appending(path: name.replacingOccurrences(of: "/", with: "-"))
        guard (try? text.write(to: u, atomically: true, encoding: .utf8)) != nil else { return }
        let v = UIActivityViewController(activityItems: [u], applicationActivities: nil)
        v.popoverPresentationController?.sourceView = web
        web.window?.rootViewController?.present(v, animated: true)
    }

    // 外部連結交給 Safari，App 裡只開自己的頁面
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let u = a.request.url, !u.isFileURL, u.scheme != "about" else { return .allow }
        if u.scheme == "https" { await UIApplication.shared.open(u) }
        return .cancel
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, u.scheme == "https" { UIApplication.shared.open(u) }
        return nil
    }
    /// 系統收走網頁的記憶體時重新載入，帳本要用最新存的那份
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        ready = false
        let c = w.configuration.userContentController; c.removeAllUserScripts()
        c.addUserScript(WKUserScript(source: "window.__beepBook=\(Self.quoted(Inbox.loadBook()));window.__beepLast=\(Self.last());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        w.reload()
    }
}

/// WKUserContentController 會一直抓著處理者，隔一層才放得掉
private final class Weak: NSObject, WKScriptMessageHandler {
    weak var to: Bridge?
    init(_ b: Bridge) { to = b }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
}
