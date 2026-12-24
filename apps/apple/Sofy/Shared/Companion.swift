import SwiftUI

/// 会出现在顶部胶囊、灵动岛和锁屏上的角色：Sofy 自己，和它的朋友们。
/// App 和小组件扩展共用这一份外观定义，两边画出来的是同一个角色。
enum Companion: String, Codable, Hashable, Sendable, CaseIterable {
    case sofy
    case liBai
    case yanZi

    var name: String {
        switch self {
        case .sofy: "Sofy"
        // 历史人物的名字：中文版就写汉字，别的语言按通行的写法音译（李白 → Li Bai，晏子 → Yanzi），不意译。
        case .liBai: String(localized: "companion.liBai", defaultValue: "李白", comment: "人物名：唐代诗人李白。音译成当地通行写法（英文 Li Bai），不意译")
        case .yanZi: String(localized: "companion.yanZi", defaultValue: "晏子", comment: "人物名：春秋时齐国的晏子（晏婴）。音译成当地通行写法（英文 Yanzi），不意译")
        }
    }

    var shape: SofyShape {
        switch self {
        case .sofy: .current
        case .liBai:
            SofyShape(id: "libai", name: "李白", a: 62, b: 66, topExponent: 2.0, bottomExponent: 3.0, taper: 0.22, eyeY: -12, eyeScale: 0.95)
        case .yanZi:
            // 晏子出了名的矮，所以身形又矮又宽。
            SofyShape(id: "yanzi", name: "晏子", a: 76, b: 46, topExponent: 2.2, bottomExponent: 3.6, taper: 0.18, eyeY: -2, eyeScale: 0.9)
        }
    }

    /// 身体的颜色。Sofy 用界面的墨色，朋友们用各自世界的颜色。
    var ink: Color {
        switch self {
        case .sofy: .ink
        case .liBai: Color(light: 0x3B7F78, dark: 0x4E9C94)
        case .yanZi: Color(light: 0x8C6A3F, dark: 0xA88559)
        }
    }

    var costume: SofyCostume? {
        switch self {
        case .sofy: nil
        case .liBai: .liBai
        case .yanZi: .yanZi
        }
    }
}
