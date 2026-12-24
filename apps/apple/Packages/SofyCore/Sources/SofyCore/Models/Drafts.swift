import CoreGraphics
import Foundation
import SofyWire

/// 选好待发的一张照片：已经缩到长边 1280、压成 JPEG（一两百 KB），发给 Sofy 看。缩、压在 App 那边做（DraftPhoto.make）。
public struct DraftPhoto: Identifiable, Equatable, Sendable {
    public let id = UUID()
    /// 缩好的那张，输入框上方和刚发出去的气泡直接画它。
    public let image: CGImage
    public let jpeg: Data
    public let width: Int
    public let height: Int

    public init(image: CGImage, jpeg: Data, width: Int, height: Int) {
        self.image = image
        self.jpeg = jpeg
        self.width = width
        self.height = height
    }
}

/// 选好待发的一个文件：先拷进 App 自己的临时目录，再传上去；传完拿到服务端的 id 才能发。
public struct DraftFile: Identifiable, Equatable, Sendable {
    public enum State: Equatable, Sendable { case uploading, ready(WireFile), failed(String) }

    public let id = UUID()
    public let name: String
    public let kind: FileKind
    public let size: Int
    public let localURL: URL
    public var state: State = .uploading

    public init(name: String, kind: FileKind, size: Int, localURL: URL, state: State = .uploading) {
        self.name = name
        self.kind = kind
        self.size = size
        self.localURL = localURL
        self.state = state
    }

    public var uploaded: WireFile? {
        if case .ready(let file) = state { file } else { nil }
    }
}
