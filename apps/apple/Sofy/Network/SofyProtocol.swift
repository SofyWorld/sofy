import Foundation
import SofyWire

// 协议的类型在本地 Swift 包 SofyWire 里（由 pnpm gen 从 packages/protocol/schema 生成，加上生成不了的几处手写解法）。
// 这里只放 App 自己的便利写法：要翻译的字、界面的颜色类型。映射成对话流的 FeedItem 在 SofyCore（FeedItem+Wire.swift）。改协议改 schema。

// MARK: 给界面的便利写法

extension WireMetric {
    /// 这件事属于哪一类（类型色）：后端给的认得就用，没给、给了不认识的按标题猜（和事卡同一个猜法）。
    var tone: TaskTone {
        toneName.flatMap(TaskTone.init(rawValue:)) ?? TaskTone.guess(title)
    }
}

extension WireConnector {
    /// 详情页里"怎么连"那半句。
    var viaText: String? {
        switch via {
        case "device": String(localized: "要手机授权", comment: "能力详情：怎么连")
        case "account": String(localized: "登录账号连接", comment: "能力详情：怎么连")
        case "service": String(localized: "打开就能用", comment: "能力详情：怎么连")
        case "link": String(localized: "配对设备连接", comment: "能力详情：怎么连")
        default: nil
        }
    }
}

extension WirePerson {
    /// 这个名字说的是不是这个人。
    func answers(to name: String) -> Bool {
        let needle = name.trimmingCharacters(in: .whitespaces).lowercased()
        return ([self.name] + (aliases ?? [])).contains { $0.lowercased() == needle }
    }
}

extension WireCard {
    /// 版式里 Sofy 选的类型（study / move / rest / life / done），和事卡同一套类型色；不认识的当没选。
    var layoutTone: TaskTone? {
        guard case .object(let fields) = layout, case .string(let kind) = fields["kind"] else { return nil }
        return kind == "move" ? .sport : TaskTone(rawValue: kind)
    }
}
