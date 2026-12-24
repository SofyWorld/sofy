import Foundation
import os
import SofyCore
import SofyLog

private let inboxLog = Logger.sofy("screen-inbox")

/// 「交给 Sofy」交过来的截图：缩好先存在本机，再交给后台传（ScreenUploader），传成了删掉；
/// 没传成（没网、没登录、超时）的留着，App 下次连上由 ChatStore 发出去，发完删掉。
/// 存在 Application Support 里而不是内存：快捷指令是在 App 没开的时候跑的，App 被系统收掉也不丢。
enum ScreenInbox {
    /// 收件箱里的一张：缩到长边 1280 的 JPEG（和对话里发照片一样，见 DraftPhoto.make）。
    struct Pending: Equatable, Sendable {
        /// 这一屏的 id（文件名去掉 .jpg）：后台传和打开 App 补发都带它，后端同一个 id 只认一次。
        let id: String
        let url: URL
        let jpeg: Data
        let width: Int
        let height: Int
    }

    /// 一次最多留几张。按得太快、一直没连上时只留最新的几张，旧的丢掉。
    static let capacity = 4

    private static var folder: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("screen-inbox", isDirectory: true)
    }

    enum AddError: Error {
        case noFolder
    }

    /// 存一张已经缩好的截图，返回收件箱里的这一张。
    static func add(_ photo: DraftPhoto) throws -> Pending {
        guard let folder else { throw AddError.noFolder }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // 文件名带上宽高，读的时候不用再解一遍图。时间戳在前，按名字排就是先后；中间一段随机的，同一毫秒按两下也不撞。
        let tag = UUID().uuidString.prefix(8).lowercased()
        let id = "\(Int(Date.now.timeIntervalSince1970 * 1000))-\(tag)-\(photo.width)x\(photo.height)"
        let url = folder.appendingPathComponent("\(id).jpg")
        try photo.jpeg.write(to: url, options: .atomic)
        let overflow = pending().dropLast(capacity)
        remove(Array(overflow))
        return Pending(id: id, url: url, jpeg: photo.jpeg, width: photo.width, height: photo.height)
    }

    /// 还没发出去的，先收的在前。
    static func pending() -> [Pending] {
        guard let folder else { return [] }
        let names: [String]
        do {
            names = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        } catch CocoaError.fileReadNoSuchFile {
            return []
        } catch {
            inboxLog.error("list inbox failed: \(error.localizedDescription, privacy: .public)")
            return []
        }
        return names.filter { $0.hasSuffix(".jpg") }.sorted().compactMap { name in
            let url = folder.appendingPathComponent(name)
            guard let size = dimensions(in: name), let jpeg = FileManager.default.contents(atPath: url.path) else { return nil }
            return Pending(id: String(name.dropLast(".jpg".count)), url: url, jpeg: jpeg, width: size.width, height: size.height)
        }
    }

    /// 发出去了（或丢掉）：删文件。
    static func remove(_ items: [Pending]) {
        for item in items {
            do {
                try FileManager.default.removeItem(at: item.url)
            } catch CocoaError.fileNoSuchFile {
                continue
            } catch {
                inboxLog.error("remove inbox item failed: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    /// 按 id 删（后台传成了、App 补发了）。
    static func remove(ids: Set<String>) {
        remove(pending().filter { ids.contains($0.id) })
    }

    /// 「1730790000000-3f9a2c1b-590x1280.jpg」（以前没有中间那段）里的宽高。
    static func dimensions(in name: String) -> (width: Int, height: Int)? {
        guard let sizePart = name.split(separator: "-").last?.split(separator: ".").first else { return nil }
        let numbers = sizePart.split(separator: "x").compactMap { Int($0) }
        guard numbers.count == 2, numbers[0] > 0, numbers[1] > 0 else { return nil }
        return (numbers[0], numbers[1])
    }
}
