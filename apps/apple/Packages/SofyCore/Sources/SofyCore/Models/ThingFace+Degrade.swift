import Foundation
import SofyWire

// 卡面降级：一样内容不达标，就换下一档，不留空壳。
// App 这层只管画的时候才知道的事：底图取不到。

extension ThingFace {
    /// 底图取不到时的样子：照片做底的字样子换回它自己的纯色底，版式不变；照片本身是主角的（铺满、完整显示的图）
    /// 退成纯色底加大标题，左下角那句留着。
    public func withoutPicture() -> ThingFace {
        var face = self
        let keepsForm = form.map { CardForm.photoBackground[$0.id] != nil } ?? false
        face.ground = .color(form.flatMap { CardForm.photoBackground[$0.id] } ?? .ink)
        if !keepsForm { face.form = nil }
        return face
    }
}

extension ThingCard {
    /// 底图取不到时这张卡重新排一遍：卡上去掉这张图（素材里、样子信封里、「照片做底」的标记），按剩下的内容重挑样子，
    /// 要点、事实、原话照样画出来，不只剩一个标题。不是对话来的卡，退回只换底的画法。
    public func faceWithoutPicture(_ src: String, now: Date = .now) -> ThingFace? {
        faceWithoutPictures([src], now: now)
    }

    /// 去掉好几样再排：视频下架了退回的那张底图也打不开，
    /// 两样一起去掉，不在第二档上又剩个空壳。
    public func faceWithoutPictures(_ srcs: [String], now: Date = .now) -> ThingFace? {
        guard case .card(let itemId, var wire) = source else { return face?.withoutPicture() }
        for src in srcs {
            wire.compose = wire.compose.map { Self.dropping(src, from: $0) }
            wire.layout = wire.layout.map { Self.dropping(src, from: $0) }
        }
        var copy = self
        copy.source = .card(itemId: itemId, card: wire)
        copy.resolvedFace = nil
        return copy.computedFace(now: now)
    }

    /// 从排版描述里拿掉这张图：素材列表里那一项、写着这张图的字段；底写着照片的不再算照片底。
    static func dropping(_ src: String, from value: JSONValue) -> JSONValue {
        switch value {
        case .object(let fields):
            var kept: [String: JSONValue] = [:]
            for (key, field) in fields {
                if field == .string(src) { continue }
                if key == "background", field == .string("photo") { continue }
                kept[key] = dropping(src, from: field)
            }
            return .object(kept)
        case .array(let items):
            return .array(items.filter { item in
                guard case .object(let fields) = item else { return true }
                return fields["src"] != .string(src)
            }.map { dropping(src, from: $0) })
        default:
            return value
        }
    }
}
