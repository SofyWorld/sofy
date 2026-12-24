import Foundation

// 4.1.2 一段短片、5.1.2 一段节目的数据（从 CardForm.swift 挪出来，那个文件快到 600 行了）。

extension CardForm {
    public struct Clip: Equatable, Sendable {
        public var title: String
        /// 能直接放的视频文件，或者 YouTube、B 站官方嵌入播放器的地址（isEmbed）。
        public var url: String
        public var poster: String
        public var duration: Double
        /// 原视频那一页：嵌入播放器放不了时点了打开它。
        public var page: String?
        /// B 站视频服务器确认不了还在不在（被风控 412）时，后端按标题一起找来的几个（data.media.bvids，第一个就是 url 那个）：
        /// 手机上按顺序问，第一个下架了换下一个，全下架了卡才退回别的样子。
        public var bvids: [String]
        public init(title: String, url: String, poster: String, duration: Double, page: String? = nil, bvids: [String] = []) {
            self.title = title
            self.url = url
            self.poster = poster
            self.duration = duration
            self.page = page
            self.bvids = bvids
        }

        /// 这条视频的所有 B 站候选，按顺序、不重复：url（或原页）里那个在前，后端给的备选跟在后面。
        public var bilibiliCandidates: [String] {
            var ids: [String] = []
            for id in [Self.bilibiliID(url) ?? page.flatMap(Self.bilibiliID)].compactMap({ $0 }) + bvids where id.hasPrefix("BV") && !ids.contains(id) { ids.append(id) }
            return ids
        }

        /// 换成另一个 B 站视频：嵌入地址和原页都按那个 bvid 重写，封面交给手机取。
        public func bilibili(_ id: String) -> Clip {
            guard id != Self.bilibiliID(url) else { return self }
            var clip = self
            clip.url = "https://player.bilibili.com/player.html?bvid=\(id)&autoplay=0&high_quality=1&danmaku=0"
            clip.page = "https://www.bilibili.com/video/\(id)/"
            clip.poster = ""
            clip.duration = 0
            return clip
        }

        /// 地址是官方嵌入播放器（网页），不是视频文件：要在网页里放，不能交给 AVPlayer。
        public var isEmbed: Bool {
            guard let host = URL(string: url)?.host()?.lowercased() else { return false }
            return Self.embedHosts.contains { host == $0 || host.hasSuffix(".\($0)") } && !Self.fileExtensions.contains(URL(string: url)?.pathExtension.lowercased() ?? "")
        }
        /// B 站视频的 bvid（嵌入地址的 bvid=，或者视频页 /video/BV…）：封面要在手机上按它去取。
        public static func bilibiliID(_ address: String) -> String? {
            guard let parts = URLComponents(string: address), let host = parts.host?.lowercased(), host.hasSuffix("bilibili.com") else { return nil }
            if let id = parts.queryItems?.first(where: { $0.name == "bvid" })?.value, id.hasPrefix("BV") { return id }
            return parts.path.split(separator: "/").first { $0.hasPrefix("BV") }.map(String.init)
        }

        private static let embedHosts = ["youtube.com", "youtube-nocookie.com", "player.bilibili.com", "bilibili.com"]
        private static let fileExtensions: Set<String> = ["mp4", "m4v", "mov", "m3u8"]
    }

    public struct Episode: Equatable, Sendable {
        public var url: String
        public var duration: Double
        public var position: Double
        /// 0...100，不给按地址算一串稳定的起伏。
        public var waveform: [Double]
        /// 只是一段试听（比如 Apple Music 的 30 秒）。
        public var preview: Bool
        /// 完整版在哪儿听：试听放完、点了「完整版」打开它。
        public var openURL: String?
        public init(url: String, duration: Double, position: Double = 0, waveform: [Double] = [], preview: Bool = false, openURL: String? = nil) {
            self.url = url
            self.duration = duration
            self.position = position
            self.waveform = waveform
            self.preview = preview
            self.openURL = openURL
        }
    }
}
