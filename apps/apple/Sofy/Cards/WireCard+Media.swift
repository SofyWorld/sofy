import SwiftUI
import SofyWire

extension WireCard {
    /// 版式里选的模板名（news、trend、gallery……）。
    var layoutTemplate: String? {
        guard case .object(let fields) = layout, case .string(let name) = fields["t"] else { return nil }
        return name
    }

    /// 版式里取到的图，按后端给的顺序（只算取到了的，和交给排版那一步的序号对得上）。
    @MainActor var layoutImages: [URL] {
        guard case .object(let fields) = layout, let assets = fields["assets"]?.arrayValue else { return [] }
        return Self.mediaURLs(assets.filter { $0["found"] == .bool(true) }.compactMap { $0["src"]?.stringValue })
    }

    /// 排好的卡面用的图：排的时候新取过图就用它那份，没有就用卡上的。
    @MainActor func images(for layout: ComposedLayout) -> [URL] {
        layout.assets.map { Self.mediaURLs($0.map(\.src)) } ?? layoutImages
    }

    /// 取到的图按名字：详情里清单每条配图用。
    @MainActor func namedImages(for layout: ComposedLayout) -> [String: URL] {
        guard let assets = layout.assets else { return [:] }
        return Dictionary(zip(assets, Self.mediaURLs(assets.map(\.src))).compactMap { asset, url in asset.name.map { ($0, url) } }, uniquingKeysWith: { first, _ in first })
    }

    /// Apple 目录（App、游戏、播客）的图是完整地址，直接取；别的是后端 /media/、/covers/ 下的路径。
    @MainActor static func mediaURLs(_ sources: [String]) -> [URL] {
        guard let base = SofyVoice.shared.baseURL ?? offlineMediaBase else { return [] }
        return sources.compactMap { src in src.hasPrefix("https://") ? URL(string: src) : base.appending(path: src) }
    }

    /// 离线演示（-demoSnapshot）没有后端连接，图照样从线上的 /media/ 取。
    private static var offlineMediaBase: URL? {
        #if DEBUG
        URL(string: "https://api.example.com/")
        #else
        nil
        #endif
    }

    var layoutSlots: JSONValue? {
        guard case .object(let fields) = layout else { return nil }
        return fields["slots"]
    }
}

extension JSONValue {
    subscript(key: String) -> JSONValue? {
        guard case .object(let fields) = self else { return nil }
        return fields[key]
    }

    var stringValue: String? {
        guard case .string(let value) = self else { return nil }
        return value
    }

    var numberValue: Double? {
        guard case .number(let value) = self else { return nil }
        return value
    }

    var arrayValue: [JSONValue]? {
        guard case .array(let values) = self else { return nil }
        return values
    }
}
