import Foundation
import Observation
import os
import SofyLog
import SofyWire

private let composerLog = Logger.sofy("composer")

/// 输入框里待发的东西：字、照片、文件（选好就开始传），和要输入框聚焦、开相机的信号。
/// 发出去由 ChatStore 来拿（`take()`）；Sofy 的表情跟着框里有没有字变，由 ChatStore.draftChanged 管，这里改了内容会叫 onEdit。
@MainActor
@Observable
public final class ComposerStore {
    /// 框里的字。界面直接绑在这上面，每打一个字界面另外叫一次 ChatStore.draftChanged。
    public var draft = ""
    /// 输入框上方待发的照片（选好了还没发）。
    public private(set) var photos: [DraftPhoto] = []
    /// 输入框上方待发的文件。选好就开始传，传完拿到 id 才能发。
    public private(set) var files: [DraftFile] = []
    /// 加一：输入框要拿到焦点（用了一张道具牌、小组件上点了「跟 Sofy 说」）。Composer 看到它变了就聚焦。
    public private(set) var focusTick = 0
    /// 加一：输入框要打开相机拍一张（人物页「拍一道题」）。
    public private(set) var cameraTick = 0
    /// 拍一张（加号菜单）：开相机，拍完直接出能操作的识别结果（菜单能点菜），不进对话。界面关掉全屏时设回 false。
    public var scanOpen = false

    /// 框里的东西变了（选了、拿掉文件，牌把开头写进来）：ChatStore 跟着换 Sofy 的表情。
    @ObservationIgnored var onEdit: () -> Void = {}

    /// 选好的文件怎么拷、怎么传（App 的 FileTransfer）。正式跑用 `.live`。
    public struct Files {
        /// 一个文件最大多少字节。
        public var maxBytes: Int
        /// 把他选的文件拷进 App 自己的临时目录，给拷好的地方和大小。
        public var importCopy: @MainActor (URL) throws -> (url: URL, size: Int)
        /// 传上去，拿到服务端的文件。
        public var upload: @MainActor (_ localURL: URL, _ name: String) async throws -> WireFile

        public init(maxBytes: Int, importCopy: @escaping @MainActor (URL) throws -> (url: URL, size: Int),
                    upload: @escaping @MainActor (_ localURL: URL, _ name: String) async throws -> WireFile) {
            self.maxBytes = maxBytes
            self.importCopy = importCopy
            self.upload = upload
        }
    }

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let toast: ToastCenter
    @ObservationIgnored private let motion: StoreMotion
    @ObservationIgnored private let fileTransfer: Files
    @ObservationIgnored private let words: StoreWords

    public init(connection: ConnectionController, toast: ToastCenter, motion: StoreMotion, files: Files, words: StoreWords) {
        self.connection = connection
        self.toast = toast
        self.motion = motion
        self.fileTransfer = files
        self.words = words
    }

    /// 框里有要发的：字（去掉空白）、照片、文件，有一样就算。
    public var hasContent: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !photos.isEmpty || !files.isEmpty
    }

    // MARK: 照片和文件

    public func addPhoto(_ photo: DraftPhoto) {
        guard photos.count < 4 else {
            toast.show(.tooManyPhotos)
            return
        }
        motion.animate(.attachment) { photos.append(photo) }
    }

    public func removePhoto(_ id: UUID) {
        motion.animate(.attachment) { photos.removeAll { $0.id == id } }
    }

    /// 从"文件"里选了一个：拷一份、马上开始传。照片走 addPhoto，不走这里。
    public func addFile(at url: URL) {
        guard files.count < 4 else {
            toast.show(.tooManyFiles)
            return
        }
        guard connection.isLive else {
            toast.show(.filesNeedConnection)
            return
        }
        let copy: (url: URL, size: Int)
        do {
            copy = try fileTransfer.importCopy(url)
        } catch {
            toast.show(.fileUnreadable)
            return
        }
        guard copy.size <= fileTransfer.maxBytes else {
            FileManager.default.removeIfPresent(copy.url, log: composerLog)
            toast.show(.fileTooLarge)
            return
        }
        let name = url.lastPathComponent
        let file = DraftFile(name: name, kind: FileKind(fileName: name), size: copy.size, localURL: copy.url)
        motion.animate(.attachment) { files.append(file) }
        onEdit()
        Task {
            let state: DraftFile.State
            do {
                state = .ready(try await fileTransfer.upload(copy.url, name))
            } catch {
                state = .failed(error.localizedDescription)
            }
            guard let index = files.firstIndex(where: { $0.id == file.id }) else { return }
            motion.animate(.attachment) { files[index].state = state }
        }
    }

    public func removeFile(_ id: UUID) {
        motion.animate(.attachment) { files.removeAll { $0.id == id } }
        onEdit()
    }

    // MARK: 往框里写

    /// 道具牌：把开头写进输入框，他接着说完。
    public func startWith(_ prompt: String) {
        draft = prompt
        onEdit()
        focusTick += 1
    }

    /// 拍一道题（人物页）：开头写进输入框，再打开相机，拍好的照片放进待发的那排。
    public func startWithPhoto(_ prompt: String) {
        draft = prompt
        onEdit()
        cameraTick += 1
    }

    /// 工具箱里点一件东西：插进输入框，接着说要拿它做什么。
    public func insertTool(_ title: String) {
        draft += words(.toolMention(title))
    }

    /// 要输入框拿到焦点、键盘弹起。
    public func requestFocus() {
        focusTick += 1
    }

    // MARK: 发出去

    /// 文件还在传。
    public var isUploading: Bool { files.contains { if case .uploading = $0.state { true } else { false } } }
    /// 有文件没传上去。
    public var hasFailedUpload: Bool { files.contains { if case .failed = $0.state { true } else { false } } }

    /// 发出去：拿走框里的字（去掉首尾空白）、照片、传好的文件，框清空。
    public func take() -> (text: String, photos: [DraftPhoto], files: [WireFile]) {
        let taken = (draft.trimmingCharacters(in: .whitespacesAndNewlines), photos, files.compactMap(\.uploaded))
        draft = ""
        photos = []
        files = []
        return taken
    }

    /// 框里的东西先收起来，body 发完别的再原样放回去（Mac 快捷键框交过来的一句）。
    public func keepingContents(_ body: () -> Void) {
        let kept = (draft, photos, files)
        photos = []
        files = []
        body()
        (draft, photos, files) = kept
    }

    /// 换号、退出：框里的字清掉（照片、文件照原样留着，和拆 store 之前一样）。
    public func reset() {
        draft = ""
    }
}
