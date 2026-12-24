import Foundation

/// 文件按怎么读、怎么排版分的类，和后端 files.ts 的 FileKind 一一对应。
/// 图标和类型名（要翻译）在 App 的 Files/FileModels.swift。
public enum FileKind: String, Codable, Sendable, CaseIterable {
    case pdf, markdown, html, text, code, csv, rtf, word, excel, powerpoint, epub, other

    /// 后端以后加了新的类，老版本 App 当普通文件，用系统预览打开。
    public init(from decoder: Decoder) throws {
        self = FileKind(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .other
    }

    /// 按扩展名认，规则和后端一样。还没传上去的文件在输入框上方就要显示类型。
    public init(fileName: String) {
        self = Self.byExtension[(fileName as NSString).pathExtension.lowercased()] ?? .other
    }

    private static let byExtension: [String: FileKind] = {
        var map: [String: FileKind] = ["pdf": .pdf, "rtf": .rtf, "epub": .epub]
        for ext in ["md", "markdown", "mdown", "mkd"] { map[ext] = .markdown }
        for ext in ["html", "htm", "xhtml"] { map[ext] = .html }
        for ext in ["txt", "text", "log"] { map[ext] = .text }
        for ext in ["csv", "tsv"] { map[ext] = .csv }
        for ext in ["doc", "docx", "pages", "odt"] { map[ext] = .word }
        for ext in ["xls", "xlsx", "numbers", "ods"] { map[ext] = .excel }
        for ext in ["ppt", "pptx", "key", "odp"] { map[ext] = .powerpoint }
        for ext in ["json", "xml", "yaml", "yml", "toml", "ini", "sql", "js", "mjs", "ts", "tsx", "jsx", "py", "swift", "kt", "java",
                    "c", "h", "cpp", "hpp", "cs", "go", "rs", "rb", "php", "sh", "zsh", "css", "scss", "vue", "svelte", "lua", "r", "dart"] {
            map[ext] = .code
        }
        return map
    }()
}

/// 对话里的一个文件：他发来的，或者 Sofy 整理给他的资料。原件从 GET /files/<id> 取（要登录）。
/// 文件卡第二行那句（要翻译）在 App 的 Files/FileModels.swift。
public struct WireFile: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let kind: FileKind
    public let size: Int
    public var pages: Int?

    public init(id: String, name: String, kind: FileKind, size: Int, pages: Int? = nil) {
        self.id = id
        self.name = name
        self.kind = kind
        self.size = size
        self.pages = pages
    }

    private enum CodingKeys: String, CodingKey { case id, name, kind, size, pages }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        kind = try c.decode(FileKind.self, forKey: .kind)
        size = try c.decode(Int.self, forKey: .size)
        pages = try c.decodeIfPresent(Int.self, forKey: .pages)
    }

    /// 编回去（样本对照用）：没有页数就不写。
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(kind, forKey: .kind)
        try c.encode(size, forKey: .size)
        try c.encodeIfPresent(pages, forKey: .pages)
    }

    /// 不带扩展名的名字，Sofy 写的资料卡上当标题。
    public var title: String { (name as NSString).deletingPathExtension }

    public var ext: String { (name as NSString).pathExtension.lowercased() }
}
