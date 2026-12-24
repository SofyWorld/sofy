import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 复制

extension WireCard {
    /// 长按复制用的纯文本：标题、详情，再一块块列出内容。
    var plainText: String {
        var lines = [title]
        if let detail { lines.append(detail) }
        for block in blocks {
            switch block {
            case .text(let text): lines.append(text)
            case .rows(let rows): lines += rows.map { "\($0.time) \($0.title)\($0.detail.map { "，\($0)" } ?? "")" }
            case .list(let items): lines += items.map { "- \($0.text)" }
            case .steps(let steps): lines += steps.map { "\($0.done == true ? "✓" : "○") \($0.text)" }
            case .facts(let rows): lines += rows.map { String(localized: "copy.labelValue", defaultValue: "\($0.label)：\($0.value)", comment: "复制卡片时一条事实：标签、冒号、值") }
            case .figure(let value, let unit, let caption): lines.append([value + (unit ?? ""), caption].compactMap { $0 }.joined(separator: "，"))
            case .quote(let who, let text): lines.append(String(localized: "copy.labelValue", defaultValue: "\(who)：\(text)", comment: "复制卡片时一条事实：标签、冒号、值"))
            case .books(let books):
                lines += books.map { book in
                    String(localized: "《\(book.title)》", comment: "复制书单时的书名号；用别的引号的语言换掉") +
                        [book.author, book.rating.map { String(localized: "豆瓣 \($0)", comment: "书的豆瓣评分") }, book.pages.map { String(localized: "\($0) 页", comment: "书有几页") }]
                        .compactMap { $0 }.map { " \($0)" }.joined()
                }
            case .goal(let goal):
                if let days = goal.daysLeft { lines.append(days > 0 ? String(localized: "还有 \(days) 天") : days == 0 ? String(localized: "就是今天") : String(localized: "已经过了", comment: "倒计时的日子已经过去了")) }
                if let next = goal.next { lines.append("\(next.when)\(next.what.map { "：\($0)" } ?? "")") }
                if let level = goal.level { lines.append(String(localized: "现在：\(level)", comment: "在追的事现在到哪了，后面是 Sofy 写的")) }
                if let sticking = goal.sticking { lines.append(String(localized: "卡在：\(sticking)", comment: "在追的事卡在哪，后面是 Sofy 写的")) }
            }
        }
        return lines.joined(separator: "\n")
    }
}
