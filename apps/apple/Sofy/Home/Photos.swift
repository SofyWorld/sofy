import PhotosUI
import SwiftUI
import os
import SofyCore
import SofyLog

private let photoLog = Logger.sofy("photos")

extension DraftPhoto {
    /// 从相册选的原图缩到长边 1280、压成 JPEG。太大的图模型看不过来，也会把消息撑爆。
    static func make(from data: Data) -> DraftPhoto? {
        guard let original = UIImage(data: data) else { return nil }
        let longest = max(original.size.width, original.size.height)
        let scale = min(1, 1280 / longest)
        let size = CGSize(width: (original.size.width * scale).rounded(), height: (original.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in original.draw(in: CGRect(origin: .zero, size: size)) }
        guard let jpeg = resized.jpegData(compressionQuality: 0.7), let image = resized.cgImage else { return nil }
        return DraftPhoto(image: image, jpeg: jpeg, width: Int(size.width), height: Int(size.height))
    }
}

extension DraftPhoto {
    /// 已经缩好、压好的 JPEG（ScreenInbox 里存的那种）。解不出图就是 nil。
    init?(jpeg: Data, width: Int, height: Int) {
        guard let image = UIImage(data: jpeg)?.cgImage else { return nil }
        self.init(image: image, jpeg: jpeg, width: width, height: height)
    }
}

/// 对话里的一张照片：手里有就直接显示，没有就带登录 token 从后端取，取过的记在内存里。
/// 取的时候是一块轻轻的加载态；取不到写「图片暂时打不开」，点一下再取（原来一直是一块空灰，看不出是在加载还是坏了）。
struct FeedPhotoView: View {
    let photo: FeedPhoto
    @State private var loaded: UIImage?
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        let ratio = CGFloat(max(photo.width, 1)) / CGFloat(max(photo.height, 1))
        ZStack {
            Color.panel
            if let local = photo.local {
                Image(decorative: local, scale: 1).resizable().scaledToFill()
            } else if let loaded {
                Image(uiImage: loaded).resizable().scaledToFill()
            } else if failed {
                Button { failed = false; attempt += 1 } label: {
                    VStack(spacing: Space.pair) {
                        Image(systemName: "arrow.clockwise")
                        Text("图片暂时打不开")
                    }
                    .font(.small14.weight(.medium))
                    .foregroundStyle(Color.mute)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(.rect)
                }
                .buttonStyle(PressableStyle())
                .accessibilityHint(Text("点一下重试"))
            } else if photo.remoteId != nil {
                ProgressView().controlSize(.small).tint(Color.mute)
            }
        }
        .aspectRatio(ratio, contentMode: .fit)
        .frame(maxWidth: 220, maxHeight: 260)
        .clipShape(.rect(cornerRadius: Radius.bubble, style: .continuous))
        .task(id: "\(photo.remoteId ?? "")#\(attempt)") {
            guard photo.local == nil, loaded == nil, let id = photo.remoteId else { return }
            let image = await PhotoStore.shared.image(id: id)
            // 划出屏幕被取消的不算打不开，回来再取。
            if Task.isCancelled { return }
            loaded = image
            failed = image == nil
        }
    }
}

/// 从后端取他发过的照片（/images/<id>，要登录），内存里留一份。
@MainActor
final class PhotoStore {
    static let shared = PhotoStore()
    private let cache = NSCache<NSString, UIImage>()

    func image(id: String) async -> UIImage? {
        if let cached = cache.object(forKey: id as NSString) { return cached }
        guard let baseURL = SofyVoice.shared.baseURL else { return nil }
        var request = URLRequest(url: baseURL.appending(path: "images/\(id)"))
        if let token = SofyVoice.shared.token() { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        guard let (data, response) = await photoLog.attempt("download photo", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let image = UIImage(data: data)
        else { return nil }
        cache.setObject(image, forKey: id as NSString)
        return image
    }
}

/// 输入框上方待发的照片，右上角一个叉可以拿掉。
struct DraftPhotoStrip: View {
    let photos: [DraftPhoto]
    let onRemove: (UUID) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(photos) { photo in
                    Image(decorative: photo.image, scale: 1)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 64, height: 64)
                        .clipShape(.rect(cornerRadius: Radius.media, style: .continuous))
                        .overlay(alignment: .topTrailing) {
                            Button { onRemove(photo.id) } label: {
                                SofyGlyphView(.close, size: 11)
                                    .foregroundStyle(Color.canvas)
                                    .frame(width: 20, height: 20)
                                    .background(Color.ink.opacity(Fill.soft), in: .circle)
                            }
                            .padding(4)
                            .accessibilityLabel("不发这张")
                        }
                        .transition(.scale(scale: 0.8).combined(with: .opacity))
                }
            }
            .padding(.horizontal, 4)
        }
    }
}
