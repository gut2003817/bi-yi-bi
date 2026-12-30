import UserNotifications

/// 收到付款後問一聲「要記嗎」。長按通知就能記錄、寫備註或略過，不用打開 App
enum Ask {
    static let title = "小嗶聽到一筆付款"
    private static let hint = "長按就能直接記錄"
    static var on: Bool { UserDefaults.standard.object(forKey: "ask") as? Bool ?? true }

    static func isOurs(_ n: Notice) -> Bool { [n.title, n.body, n.app].contains { $0.contains(title) || $0.contains(hint) } }

    static func post(_ r: Core.Out) async {
        let center = UNUserNotificationCenter.current()
        try? await center.setBadgeCount(r.waiting ?? 0)
        guard on, r.ask == true, let id = r.id, !id.isEmpty else { return }
        let skip = UNNotificationAction(identifier: "skip", title: "略過", options: [.destructive])
        let cat = r.cat ?? "", offer = r.offer ?? []
        let category: UNNotificationCategory
        if cat.isEmpty {
            // 沒看過的店猜不到分類，就把你最常用的三類直接做成按鈕
            category = UNNotificationCategory(identifier: "pick-" + offer.joined(separator: "-"), actions: offer.map { UNNotificationAction(identifier: "cat:" + $0, title: "記成\($0)") } + [skip], intentIdentifiers: [])
        } else {
            category = UNNotificationCategory(identifier: "known", actions: [UNNotificationAction(identifier: "rec", title: "記錄"), UNTextInputNotificationAction(identifier: "note", title: "寫備註再記", options: [], textInputButtonTitle: "記錄", textInputPlaceholder: "備註"), skip], intentIdentifiers: [])
        }
        var all = await center.notificationCategories()
        all = all.filter { $0.identifier != category.identifier }; all.insert(category)
        center.setNotificationCategories(all)

        let c = UNMutableNotificationContent()
        c.title = title
        c.body = [(r.said ?? "") + (cat.isEmpty ? "" : "，\(cat)"), r.flag ?? "", hint].filter { !$0.isEmpty }.joined(separator: "\n")
        c.categoryIdentifier = category.identifier; c.threadIdentifier = "pay"; c.userInfo = ["id": id]
        c.badge = NSNumber(value: r.waiting ?? 0)
        // 用帳目的編號當通知編號：銀行和行動支付各來一則、併成一筆時，通知也只留一則
        try? await center.add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
    }

    /// 處理好的那筆，通知中心裡的也一起收掉
    static func clear(_ ids: [String], left: Int) {
        let center = UNUserNotificationCenter.current()
        if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        center.setBadgeCount(left)
    }

    /// 按了通知上的按鈕
    static func answer(_ action: String, id: String, note: String?) async {
        var out: Core.Out?
        switch action {
        case "rec": out = Core.shared.act("confirm", ["id": id, "patch": [String: Any]()])
        case "note": out = Core.shared.act("confirm", ["id": id, "patch": ["note": note ?? ""]])
        case "skip": out = Core.shared.act("drop", ["id": id])
        case let a where a.hasPrefix("cat:"): out = Core.shared.act("confirm", ["id": id, "patch": ["cat": String(a.dropFirst(4))]])
        default: return
        }
        if let n = out?.waiting { try? await UNUserNotificationCenter.current().setBadgeCount(n) }
    }
}

final class Desk: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Desk()
    static let opened = Notification.Name("beep.opened")
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        // App 開在眼前時，下方的待記錄已經會跳出來，不用再疊一則
        n.request.content.title == Ask.title ? [.list] : [.banner, .list]
    }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        guard let id = r.notification.request.content.userInfo["id"] as? String else { return }
        if r.actionIdentifier == UNNotificationDefaultActionIdentifier { await MainActor.run { NotificationCenter.default.post(name: Self.opened, object: nil) }; return }
        await Ask.answer(r.actionIdentifier, id: id, note: (r as? UNTextInputNotificationResponse)?.userText)
    }
}
