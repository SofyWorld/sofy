import Foundation
import os
import SofyCore
import SofyLog

private let uploadLog = Logger.sofy("screen-upload")

/// 交给后台传的那几屏：每一张要发的请求体先写成一个文件（后台会话只认文件），传完（成没成）就删。
/// 文件还在、而且是刚写的，就是还在传：打开 App 时先不补发它，免得同一张发两遍（真发了两遍后端也只认一次）。
enum ScreenUploads {
    /// 传多久还没传完就算了：灵动岛上的「在看」不能一直挂着，没传成的留给打开 App 时补发。
    static let giveUpAfter: TimeInterval = 60

    static var folder: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("screen-upload", isDirectory: true)
    }

    static func bodyFile(_ id: String) -> URL? {
        folder?.appendingPathComponent("\(id).json")
    }

    /// 这一屏还在后台传着。
    static func inFlight(_ id: String) -> Bool {
        guard let file = bodyFile(id) else { return false }
        do {
            let modified = try file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            return modified.map { Date.now.timeIntervalSince($0) < giveUpAfter + 30 } ?? false
        } catch {
            // 没有这个文件：不在传。
            return false
        }
    }

    static func removeBody(_ id: String) {
        guard let file = bodyFile(id) else { return }
        do {
            try FileManager.default.removeItem(at: file)
        } catch CocoaError.fileNoSuchFile {
            return
        } catch {
            uploadLog.error("remove upload body failed: \(error.localizedDescription, privacy: .public)")
        }
    }
}

/// 灵动岛上那个实时活动的推送 token，后端回完话靠它把回话推上岛。
enum ScreenHandoff {
    struct ActivityPush: Codable, Sendable {
        let token: String
        let environment: String
    }
}

#if os(iOS)
/// 「交给 Sofy」的那一屏在后台传：
/// 以前快捷指令要等整张图传完、后端回了 200 才结束，转圈转好几秒；现在灵动岛上出现「在看」、交给系统去传就结束。
/// 传的是系统的进程，App 被挂起、被收掉照样传完，传完叫醒 App 收尾：传成了删掉收件箱里那张；
/// 没传成（没网、超时）收掉灵动岛，那张留在收件箱，下次打开 App 连上由对话补发（同一个 id，后端只认一次）。
final class ScreenUploader: NSObject, URLSessionTaskDelegate, Sendable {
    static let shared = ScreenUploader()
    static let sessionIdentifier = "com.example.sofy.screen-upload"

    enum Failure: Error {
        case notSignedIn
        case noFolder
    }

    /// 发给 POST /handoff/screen 的：和对话里发照片同一个格式（缩到长边 1280 的 JPEG，base64），带这一屏的 id 和灵动岛的推送 token。
    private struct Body: Encodable {
        let id: String
        let data: String
        let width: Int
        let height: Int
        let activity: ScreenHandoff.ActivityPush?
        let ask: String?
    }

    /// 同一个 identifier 一个进程里只能建一次。系统为它叫醒 App 时（AppDelegate 收到 handleEventsForBackgroundURLSession）也用这一个。
    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.background(withIdentifier: ScreenUploader.sessionIdentifier)
        configuration.isDiscretionary = false
        configuration.sessionSendsLaunchEvents = true
        configuration.timeoutIntervalForResource = ScreenUploads.giveUpAfter
        return URLSession(configuration: configuration, delegate: ScreenUploader.shared, delegateQueue: nil)
    }()

    /// 交给后台传，马上返回。没登录、写不了文件就抛错（那一屏还在收件箱里，打开 App 时补发）。
    @MainActor
    func send(_ screen: ScreenInbox.Pending, activity: ScreenActivity?, ask: String?) throws {
        guard let baseURL = RealityConnection.fromLaunchArguments()?.baseURL, let token = SofyAccount.currentToken else { throw Failure.notSignedIn }
        guard let folder = ScreenUploads.folder, let file = ScreenUploads.bodyFile(screen.id) else { throw Failure.noFolder }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let body = Body(id: screen.id, data: screen.jpeg.base64EncodedString(), width: screen.width, height: screen.height, activity: activity?.push, ask: ask)
        try JSONEncoder().encode(body).write(to: file, options: .atomic)
        var request = URLRequest(url: baseURL.appending(path: "handoff/screen"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let task = Self.session.uploadTask(with: request, fromFile: file)
        // 传完的回调里只拿得到 task：这一屏的 id 和灵动岛的 id 记在它身上。
        task.taskDescription = Self.describe(screen: screen.id, activity: activity?.id)
        task.resume()
    }

    /// 系统为传完的这几屏叫醒了 App：建好会话接着收回调。
    func reconnect() {
        _ = Self.session
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        guard let parsed = Self.parse(task.taskDescription) else { return }
        ScreenUploads.removeBody(parsed.screen)
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        if error == nil, status == 200 {
            ScreenInbox.remove(ids: [parsed.screen])
            return
        }
        let reason = error?.localizedDescription ?? "no error"
        uploadLog.error("screen upload failed (status \(status, privacy: .public)): \(reason, privacy: .public); kept for later")
        // 后端没收到，不会来收灵动岛：这边收掉，别让「在看」一直挂着。
        guard let activity = parsed.activity else { return }
        Task { await ScreenActivity.end(id: activity) }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        Task { @MainActor in BackgroundUploadWake.finish() }
    }

    private static func describe(screen: String, activity: String?) -> String {
        [screen, activity ?? ""].joined(separator: "\n")
    }

    private static func parse(_ description: String?) -> (screen: String, activity: String?)? {
        let parts = (description ?? "").split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        guard let screen = parts.first, !screen.isEmpty else { return nil }
        let activity = parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil
        return (screen, activity)
    }
}

/// 系统为后台传完叫醒 App 时给的那个回调：收完这批回调要在主线程上调它，系统才知道可以再把 App 挂起。
@MainActor
enum BackgroundUploadWake {
    private static var pending: (() -> Void)?

    static func woke(_ completion: @escaping () -> Void) {
        pending = completion
        ScreenUploader.shared.reconnect()
    }

    static func finish() {
        pending?()
        pending = nil
    }
}
#endif
