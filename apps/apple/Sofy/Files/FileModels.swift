import Foundation
import SofyWire
import SwiftUI
import UniformTypeIdentifiers
import os
import SofyLog

private let fileLog = Logger.sofy("files")

/// 文件类型的图标和类型名（类型本身在 SofyWire 包里，和后端 files.ts 的 FileKind 一一对应）。
extension FileKind {
    var symbol: String {
        switch self {
        case .pdf: "doc.richtext"
        case .markdown, .text, .rtf, .word: "doc.text"
        case .html: "globe"
        case .code: "chevron.left.forwardslash.chevron.right"
        case .csv, .excel: "tablecells"
        case .powerpoint: "rectangle.on.rectangle"
        case .epub: "book.closed"
        case .other: "doc"
        }
    }

    /// 文件卡上的类型名。
    var label: String {
        switch self {
        case .pdf: "PDF"
        case .markdown: "Markdown"
        case .html: String(localized: "网页", comment: "文件类型名")
        case .text: String(localized: "文本", comment: "文件类型名：纯文本")
        case .code: String(localized: "代码", comment: "文件类型名：源代码")
        case .csv: String(localized: "表格", comment: "文件类型名：CSV / Excel 表格")
        case .rtf: "RTF"
        case .word: String(localized: "文档", comment: "文件类型名：Word 文档")
        case .excel: String(localized: "表格", comment: "文件类型名：CSV / Excel 表格")
        case .powerpoint: String(localized: "演示文稿", comment: "文件类型名：PowerPoint")
        case .epub: String(localized: "电子书", comment: "文件类型名：EPUB")
        case .other: String(localized: "文件", comment: "文件类型名：认不出的类型")
        }
    }
}

/// 文件卡上要翻译的那句（文件本身在 SofyWire 包里）。
extension WireFile {
    /// 文件卡第二行："PDF，12 页，2.3 MB"。整句一个本地化串，分隔符跟着语言走。
    var subtitle: String {
        let officeExt = kind == .word || kind == .excel || kind == .powerpoint ? ext.uppercased() : ""
        let type = officeExt.isEmpty ? kind.label : officeExt
        let bytes = Int64(size).formatted(.byteCount(style: .file))
        guard let pages, pages > 0 else { return String(localized: "\(type)，\(bytes)", comment: "文件卡第二行：类型、大小") }
        return kind == .powerpoint
            ? String(localized: "\(type)，\(pages) 页幻灯片，\(bytes)", comment: "文件卡第二行：类型、幻灯片页数、大小")
            : String(localized: "\(type)，\(pages) 页，\(bytes)", comment: "文件卡第二行：类型、页数、大小")
    }
}

/// 点文件卡打开阅读器。HomeView 在最外层接住，全屏弹出来。
struct OpenFileAction: Sendable {
    let handler: @MainActor @Sendable (WireFile) -> Void

    @MainActor func callAsFunction(_ file: WireFile) { handler(file) }
}

extension EnvironmentValues {
    @Entry var openFile = OpenFileAction { _ in }
}

// MARK: 传文件、取文件

enum FileTransferError: LocalizedError {
    case offline
    case tooLarge
    case server(String)

    var errorDescription: String? {
        switch self {
        case .offline: String(localized: "没连上 Sofy")
        case .tooLarge: String(localized: "文件太大了，最多 \(Int64(20 * 1024 * 1024).formatted(.byteCount(style: .memory)))")
        case .server(let message): message
        }
    }
}

/// 文件的上传和下载。下载过的原件留在缓存目录里，按文件 id 分开放，下次打开不用再取。
@MainActor
enum FileTransfer {
    static let maxBytes = 20 * 1024 * 1024

    /// 他选的文件传上去：请求体就是原件，文件名放在 x-file-name 头里。
    static func upload(_ localURL: URL, name: String) async throws -> WireFile {
        guard let baseURL = SofyVoice.shared.baseURL else { throw FileTransferError.offline }
        var request = URLRequest(url: baseURL.appending(path: "files"))
        request.httpMethod = "POST"
        request.timeoutInterval = 120
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.setValue(name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "file", forHTTPHeaderField: "x-file-name")
        if let token = SofyVoice.shared.token() { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await URLSession.shared.upload(for: request, fromFile: localURL)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 413 { throw FileTransferError.tooLarge }
        guard status == 200 else {
            let message = fileLog.attempt("decode upload error") { try JSONDecoder().decode([String: String].self, from: data) }?["error"]
            throw FileTransferError.server(message ?? String(localized: "没传上去（\(status)）"))
        }
        let file = try JSONDecoder().decode(WireFile.self, from: data)
        // 刚传的原件手里就有，放进缓存，点开时不用再下一遍。
        fileLog.attempt("cache uploaded file") { try adopt(localURL, as: file) }
        return file
    }

    /// 打开一个文件要用的本地副本：缓存里有就直接用，没有就带登录 token 去取。
    static func localCopy(of file: WireFile) async throws -> URL {
        let destination = cacheURL(for: file)
        if FileManager.default.fileExists(atPath: destination.path) { return destination }
        guard let baseURL = SofyVoice.shared.baseURL else { throw FileTransferError.offline }
        var request = URLRequest(url: baseURL.appending(path: "files/\(file.id)"))
        if let token = SofyVoice.shared.token() { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (temporary, response) = try await URLSession.shared.download(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw FileTransferError.server(status == 404 ? String(localized: "这个文件找不到了") : String(localized: "没取到文件（\(status)）")) }
        try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.removeIfPresent(destination, log: fileLog)
        try FileManager.default.moveItem(at: temporary, to: destination)
        return destination
    }

    #if DEBUG
    /// 截图、看排版用：本机的一个文件直接放进缓存，当成对话里的文件打开，不经过后端。
    static func demoFile(at url: URL) throws -> WireFile {
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        let file = WireFile(id: "demo-\(url.lastPathComponent.hashValue)", name: url.lastPathComponent, kind: FileKind(fileName: url.lastPathComponent), size: size)
        try adopt(url, as: file)
        return file
    }
    #endif

    private static func adopt(_ localURL: URL, as file: WireFile) throws {
        let destination = cacheURL(for: file)
        try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.removeIfPresent(destination, log: fileLog)
        try FileManager.default.copyItem(at: localURL, to: destination)
    }

    /// 缓存里按 id 一个文件夹，里面用原来的文件名：分享出去、系统预览都靠扩展名认类型。
    private static func cacheURL(for file: WireFile) -> URL {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let safeName = file.name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        return caches.appending(path: "SofyFiles/\(file.id)/\(safeName)")
    }

    /// 从"文件"里选的文件拷一份到临时目录：原地址只在安全作用域里能读，传完、发完都还要用。
    nonisolated static func importCopy(of url: URL) throws -> (url: URL, size: Int) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        let folder = FileManager.default.temporaryDirectory.appending(path: "SofyDrafts/\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let copy = folder.appending(path: url.lastPathComponent)
        try FileManager.default.copyItem(at: url, to: copy)
        return (copy, size)
    }
}

/// 文件里的文字：UTF-8（带不带 BOM），不是就按 GB18030 读，国内的老文本多是这个。
func decodeFileText(_ data: Data) -> String {
    if let text = String(data: data, encoding: .utf8) { return text }
    let gb18030 = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
    return String(data: data, encoding: gb18030) ?? String(decoding: data, as: UTF8.self)
}
