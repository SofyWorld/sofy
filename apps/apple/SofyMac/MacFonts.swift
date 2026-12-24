import AppKit

/// 宋体（iPhone 那份是 Typography.swift 里的 UIFont.sofySerif，做法一样）：思源宋体 Black 管中日韩文字、假名和全角标点，
/// 英文和数字回退到 New York heavy。主字体跟着界面语言挑简、繁、日、韩哪个文件，字的范围也在那边（SofySerifFace）。
/// Mac 没有"动态字体"，不按文字样式缩放。
extension NSFont {
    static func sofySerif(_ size: CGFloat) -> NSFont {
        let newYork = NSFont.systemFont(ofSize: size, weight: .heavy).fontDescriptor.withDesign(.serif)
        let otherFaces = SofySerifFace.fallbacks.map { NSFontDescriptor(name: $0, size: size) }
        let mincho = NSFontDescriptor(name: "HiraMinProN-W6", size: size)
        let cascade = [newYork].compactMap { $0 } + otherFaces + [mincho]
        let serif = NSFontDescriptor(name: SofySerifFace.primary, size: size)
            .addingAttributes([.characterSet: SofySerifFace.characters, .cascadeList: cascade])
        return NSFont(descriptor: serif, size: size) ?? .systemFont(ofSize: size, weight: .heavy)
    }
}

extension NSFont {
    /// 和 iPhone 那份同样的写法；Mac 不跟文字样式缩放。
    static func sofySerif(_ size: CGFloat, relativeTo style: NSFont.TextStyle?) -> NSFont { sofySerif(size) }
}
