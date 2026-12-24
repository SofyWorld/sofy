import Foundation
import os

/// Sofy 的日志（代替 print）：subsystem 都是 com.example.sofy，按模块分 category。
/// 在 Console.app 里按 subsystem 筛，或者 `log stream --predicate 'subsystem == "com.example.sofy"'`，正式包里也有。
/// 他说的话、卡上的字、token、文件名不进日志：插值默认是 private，标 public 的只放种类、数量和 logReason。
extension Logger {
    public static func sofy(_ category: String) -> Logger {
        Logger(subsystem: "com.example.sofy", category: category)
    }
}

extension Error {
    /// 写进日志的出错原因：错误的种类和代码（URLError 的 code、NSError 的 domain 和 code、自己定义的错误的 case 名），
    /// 解码错误写到哪个字段、什么毛病。不带错误自己的说明文字和附带的值，那里面可能夹着他的数据。
    public var logReason: String {
        if let error = self as? DecodingError { return Self.decodingReason(error) }
        if let error = self as? URLError { return "URLError \(error.code.rawValue)" }
        if self is CancellationError { return "cancelled" }
        let type = String(reflecting: Swift.type(of: self))
        // 自己定义的 enum 错误：只要 case 名，附带的值不要。
        if Mirror(reflecting: self).displayStyle == .enum {
            let name = Mirror(reflecting: self).children.first?.label ?? String(describing: self)
            return "\(type).\(name)"
        }
        let error = self as NSError
        return "\(type) \(error.domain) \(error.code)"
    }

    private static func decodingReason(_ error: DecodingError) -> String {
        let path: (DecodingError.Context) -> String = { $0.codingPath.map(\.stringValue).joined(separator: ".") }
        return switch error {
        case .keyNotFound(let key, let context): "missing \(path(context)).\(key.stringValue)"
        case .typeMismatch(_, let context): "type mismatch at \(path(context))"
        case .valueNotFound(_, let context): "null at \(path(context))"
        case .dataCorrupted(let context): "bad value at \(path(context))"
        @unknown default: "decoding error"
        }
    }
}

extension Logger {
    /// 试一下，不成就记一行、给 nil：代替 try?。失败照样往下走，但线上看得到是哪一步没成、为什么。
    /// step 只能是写死的一句（StaticString），日志里只有它和 logReason，不会带进他的内容。
    /// 画界面时每次都会走到、认不出是常事的（比如新版后端的排版）记成 .debug，别的用默认的那一级。
    @discardableResult
    public func attempt<T>(_ step: StaticString, level: OSLogType = .default, _ body: () throws -> T) -> T? {
        do {
            return try body()
        } catch is CancellationError {
            return nil // 他停下、页面关了：本来就该停，不记。
        } catch {
            log(level: level, "\(String(describing: step), privacy: .public) failed: \(error.logReason, privacy: .public)")
            return nil
        }
    }

    /// 同上，等得起的那种（发消息、网络、系统权限）。在调用的那条 actor 上跑（nonsending），闭包里可以直接碰它的状态。
    @discardableResult
    public nonisolated(nonsending) func attempt<T>(_ step: StaticString, level: OSLogType = .default, _ body: () async throws -> T) async -> T? {
        do {
            return try await body()
        } catch is CancellationError {
            return nil // 他停下、页面关了：本来就该停，不记。
        } catch {
            log(level: level, "\(String(describing: step), privacy: .public) failed: \(error.logReason, privacy: .public)")
            return nil
        }
    }
}

extension FileManager {
    /// 删掉一个文件或目录：本来就没有不算错，别的错记一行。代替 try? removeItem。
    public func removeIfPresent(_ url: URL, log: Logger) {
        do {
            try removeItem(at: url)
        } catch let error as CocoaError where error.code == .fileNoSuchFile {
            // 本来就没有。
        } catch {
            log.notice("remove failed: \(error.logReason, privacy: .public)")
        }
    }

    /// 建一个目录（中间的一起建）：已经有了不算错，别的错记一行，返回建没建成。
    @discardableResult
    public func makeDirectory(_ url: URL, log: Logger) -> Bool {
        do {
            try createDirectory(at: url, withIntermediateDirectories: true)
            return true
        } catch {
            log.notice("create directory failed: \(error.logReason, privacy: .public)")
            return false
        }
    }
}

extension Data {
    /// 读一个本机文件：还没有这个文件（缓存、草稿常常还没写过）给 nil 不算错，别的错记一行。代替 try? Data(contentsOf:)。
    public static func readIfPresent(_ url: URL, log: Logger) -> Data? {
        do {
            return try Data(contentsOf: url)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return nil
        } catch {
            log.notice("read failed: \(error.logReason, privacy: .public)")
            return nil
        }
    }
}
