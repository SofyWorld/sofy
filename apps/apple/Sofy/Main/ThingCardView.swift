import SwiftUI
import SofyCore
import SofyWire

extension ThingTopic {
    /// 话题名：长期的文件夹名、卡左下角的标签。
    var title: String {
        switch self {
        case .study: String(localized: "topic.study", defaultValue: "学习", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .interest: String(localized: "topic.interest", defaultValue: "兴趣", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .life: String(localized: "topic.life", defaultValue: "生活", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .health: String(localized: "topic.health", defaultValue: "健康", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .money: String(localized: "topic.money", defaultValue: "理财", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .work: String(localized: "topic.work", defaultValue: "工作", comment: "事的话题：长期里的文件夹名、卡左下角的标签")
        case .other: String(localized: "topic.other", defaultValue: "其他", comment: "事的话题：认不出是哪类的事放这里")
        }
    }

    /// 这个话题用线上五种类型色里的哪一种：文件夹的后片、没有卡面的事的纸。
    var tone: TaskTone {
        switch self {
        case .study: .study
        case .health: .sport
        case .interest: .rest
        case .life, .money: .life
        case .work, .other: .done
        }
    }
}

extension ThingCard {
    /// 左下角的字：挂了人写人，没有写话题。
    var tag: String { person ?? topic.title }
}

/// 一张事卡：今天、长期、回顾、详情头部、对话里都是它。
/// 五层骨架（卡片设计规范「一张卡由什么组成」）：底、标题、内容、左下角、右下角，数据怎么套进来见 ThingFace。
/// 正方形（两张一排约 174×174，一页一张放大到 280×280）、圆角 26、内边距 14，标题衬线；内容放不下先缩到 9.5、再减条数，
/// 不撑高、不溢出、不截断；没有模切、胶带、票根这些装饰。
/// 一张卡最多一处红：红底的卡上按钮、置顶点都不再用红。
struct ThingCardView: View {
    let card: ThingCard
    var scale: Scale = .tile
    /// 右下角按钮点了以后做什么；返回 true 是事办完了，按钮变成办完的样子。没给就只是个样子，点到的是整张卡。
    var onAction: ((ThingAction) -> Bool)?

    enum Scale {
        /// 两张一排的一张（今天、长期展开、相关卡片）。
        case tile
        /// 一页一张（回顾、详情头部、对话里）。
        case large
        /// 长期文件夹里探出来的一张：只有底和物件，字留给文件夹的前片。
        case peek
    }

    @State private var images = ImageStore.shared
    @State private var bilibili = BilibiliVideos.shared
    @Environment(\.reportGoneMedia) private var reportGoneMedia

    var body: some View {
        if let picked = card.face {
            // 发卡前的最后一道：底图取不到时退回纯色底加大标题，不留空壳。
            let face = degraded(picked)
            ThingFaceView(face: face, title: card.title, scale: scale, onAction: onAction)
                .onChange(of: goneVideo(picked) != nil, initial: true) { _, gone in if gone { reportGone(picked) } }
                // 一页一张的放大到 token 的大小为止，照样是正方形。
                .frame(maxWidth: scale == .large ? ThingCardMetrics.large : nil)
                .overlay(alignment: .top) { if card.pinned { pin(on: face) } }
                .accessibilityElement(children: .combine)
        }
    }

    /// 一档一档往下退：底图取不到、视频下架了就去掉它重排；重排出来的那一档的图也取不到，再去掉再排，最多退三档。
    private func degraded(_ picked: ThingFace) -> ThingFace {
        var dropped: [String] = []
        var face = picked
        for _ in 0..<3 {
            guard let src = failedPicture(face) ?? goneVideo(face), !dropped.contains(src),
                  let redrawn = card.faceWithoutPictures(dropped + [src]) else { break }
            dropped.append(src)
            face = redrawn
        }
        return face
    }

    /// 卡上的 B 站视频已经下架、不公开了（BilibiliVideos 在手机上问到的）：返回它的播放地址，卡去掉这段视频重排，不留一张点了放不了的视频卡。
    private func goneVideo(_ face: ThingFace) -> String? {
        // 后端给了几个备选的，全下架了才算（EmbedClipForm 一个个换着放）。
        guard case .clip(let clip)? = face.form?.body, !clip.bilibiliCandidates.isEmpty,
              bilibili.live(clip.bilibiliCandidates) == nil else { return nil }
        return clip.url
    }

    /// 视频连备选都下架了：告诉 Sofy 是哪几个（只报手机上问到下架的），她换一个、重套这张卡；这边先照常退回别的样子。
    private func reportGone(_ face: ThingFace) {
        guard case .clip(let clip)? = face.form?.body, case .card(_, let wire) = card.source, let key = wire.key else { return }
        reportGoneMedia?(key, clip.bilibiliCandidates.filter { bilibili.state($0) == .gone })
    }

    /// 这张卡的底图（照片做底、完整显示的图）取过了、没取到：是哪一张。
    private func failedPicture(_ face: ThingFace) -> String? {
        let src: String? = switch face.ground {
        case .photo(let src), .picture(let src): src
        case .color: nil
        }
        guard let src, let url = WireCard.mediaURLs([src]).first else { return nil }
        if case .failed = images.state(url) { return src }
        return nil
    }

    /// 置顶的卡顶上一颗点：平常是红的；卡上已经有红（红底）时换成白点，一张卡只一处红。
    private func pin(on face: ThingFace) -> some View {
        let red = if case .color(let ground) = face.ground { ground.isRed } else { false }
        return Circle()
            .fill(red ? Color.white : TaskTone.sport.color)
            .frame(width: ThingCardMetrics.pin, height: ThingCardMetrics.pin)
            .overlay(Circle().strokeBorder(Color.slip, lineWidth: 2))
            .offset(y: -Space.pair)
            .accessibilityLabel(String(localized: "已置顶", comment: "读屏：这张卡置顶了"))
    }
}

extension ThingAction {
    var title: String {
        switch self {
        case .calendar: String(localized: "加到日历", comment: "事卡右下角的按钮：把这件事放进手机日历")
        case .card(let action): action.title
        }
    }
}
