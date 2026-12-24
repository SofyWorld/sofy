import CoreImage.CIFilterBuiltins
import MapKit
import SwiftUI
import os
import SofyWire
import SofyLog

private let mapLog = Logger.sofy("map")

/// 近期卡面上看得见的东西：
/// 后端取好的标志和照片、手机上现场画的小地图、号码生成的二维码和条形码。都是真东西，取不到就不画，不拿别的凑。

extension WireCard {
    /// 版式里取到了的图，带上它是什么（后端 layout.assets：key 是 find|q，name 是显示的名字）。
    @MainActor var layoutAssetList: [(name: String, key: String, url: URL)] {
        guard case .object(let fields) = layout, let assets = fields["assets"]?.arrayValue else { return [] }
        let urls = layoutImages
        let found = assets.filter { $0["found"] == .bool(true) }
        return zip(found, urls).map { asset, url in (asset["name"]?.stringValue ?? "", asset["key"]?.stringValue ?? "", url) }
    }

    /// 对阵里一方的标志：名字或者取图时的条目名对得上的那张（RED 对 org|Red Club 里的 name「RED」）。
    @MainActor func logo(for side: String) -> URL? {
        let wanted = side.lowercased()
        return layoutAssetList.first { asset in
            asset.name.lowercased() == wanted || asset.key.lowercased().hasSuffix("|\(wanted)") || asset.key.lowercased().contains(wanted) && asset.key.hasPrefix("org|")
        }?.url
    }
}

/// 对阵里的一方：白色圆片，有标志放标志（留一圈白边，不裁切），没有写名字。
struct SideBadge: View {
    let name: String
    var logo: URL?
    var size: CGFloat = 70

    var body: some View {
        ZStack {
            Circle().fill(.white)
            if let logo {
                AsyncImage(url: logo) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFit()
                    } else {
                        initials
                    }
                }
                .padding(size * 0.16)
            } else {
                initials
            }
        }
        .frame(width: size, height: size)
        .pasted(Circle())
        .accessibilityLabel(name)
    }

    private var initials: some View {
        Text(name)
            .font(.numeral(name.count > 3 ? size * 0.22 : size * 0.3))
            // 圆片永远是白的（队标原本就是印在白底上的），字也就永远是墨色。
            .foregroundStyle(Color.inkOnWhite)
            .minimumScaleFactor(0.5)
            .lineLimit(1)
            .padding(8)
    }
}

/// 一个地方的小地图：在手机上按地名找到位置，系统地图拍一张快照，中间一个类型色的点。找不到就不画。
struct PlaceMap: View {
    let place: String
    var tint: Color = TaskTone.study.color
    var height: CGFloat = 120
    /// 铺满外面给的高度（卡上地图积木要占满剩下的高度）；height 只用来拍快照。
    var fills = false

    @State private var image: UIImage?
    /// 找过了没找到：整块不画（以前留着一块灰底，像图没加载出来）。
    @State private var missing = false
    /// 地图跟着深浅色：浅色下浅色地图，深色下深色地图，切换外观时换一张（深色下拍的那张在浅色里复用了）。
    @Environment(\.colorScheme) private var scheme

    private struct Shot: Equatable {
        let place: String
        let dark: Bool
    }

    var body: some View {
        if !missing { map }
    }

    private var map: some View {
        // 照片铺在一块定好大小的底上（overlay），不让照片的尺寸把卡撑宽。
        Color.panel
            .frame(maxWidth: .infinity)
            .frame(height: fills ? nil : height)
            .frame(maxHeight: fills ? .infinity : nil)
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill()
                }
            }
            .overlay {
                if image != nil {
                    Circle().fill(tint).frame(width: 14, height: 14).overlay(Circle().strokeBorder(.white, lineWidth: 3))
                }
            }
        .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
        .task(id: Shot(place: place, dark: scheme == .dark)) {
            image = await PlaceMaps.shared.snapshot(place: place, size: CGSize(width: 360, height: height), dark: scheme == .dark)
            missing = image == nil
        }
        .accessibilityLabel(place)
    }
}

/// 地图快照拍一次记住：同一个地方、同一个大小、同一种深浅色不再拍第二次；地点只找一次（换深浅色不重新搜）。
@MainActor
final class PlaceMaps {
    static let shared = PlaceMaps()
    private var cache: [String: UIImage] = [:]
    private var located: [String: CLLocationCoordinate2D] = [:]

    func snapshot(place: String, size: CGSize, dark: Bool) async -> UIImage? {
        let key = "\(place)|\(Int(size.width))x\(Int(size.height))|\(dark ? "dark" : "light")"
        if let cached = cache[key] { return cached }
        let found: CLLocationCoordinate2D?
        if let known = located[place] { found = known } else { found = await locate(place) }
        guard let coordinate = found else { return nil }
        located[place] = coordinate
        let options = MKMapSnapshotter.Options()
        options.region = MKCoordinateRegion(center: coordinate, latitudinalMeters: 2200, longitudinalMeters: 2200)
        options.size = size
        options.pointOfInterestFilter = .excludingAll
        // 快照不跟着 App 的外观走，要自己说是浅色还是深色。
        #if os(iOS)
        options.traitCollection = UITraitCollection(userInterfaceStyle: dark ? .dark : .light)
        #else
        options.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        #endif
        do {
            let shot = try await MKMapSnapshotter(options: options).start()
            cache[key] = shot.image
            return shot.image
        } catch {
            mapLog.notice("map snapshot failed for \(place): \(error.logReason, privacy: .public)")
            return nil
        }
    }

    /// 按地点搜（不是按地址解析）：地址解析找不到时会退到城市中心，地图看着对、点却标错了地方
    /// （城北郊野公园标到了市中心）。搜到的地点名字和要找的对得上才算，否则不画。
    private func locate(_ place: String) async -> CLLocationCoordinate2D? {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = place
        request.resultTypes = [.pointOfInterest, .address]
        do {
            let items = try await MKLocalSearch(request: request).start().mapItems
            let name = Self.core(place)
            let hit = items.first { item in
                let found = Self.core(item.name ?? "")
                return !found.isEmpty && (found.contains(name) || name.contains(found) || Self.overlap(found, name) >= 0.6)
            }
            if hit == nil { mapLog.notice("no matching place for \(place) among \(items.prefix(3).compactMap(\.name))") }
            #if os(macOS)
            // Mac 的最低版本是 26，那里 placemark 已经废弃，用 26 起的 location。
            return hit?.location.coordinate
            #else
            return hit?.placemark.coordinate
            #endif
        } catch {
            mapLog.notice("place search failed for \(place): \(error.logReason, privacy: .public)")
            return nil
        }
    }

    /// 地名的主干：去掉逗号后面的城市、空格和标点。
    private static func core(_ text: String) -> String {
        // 逗号和间隔号（U+00B7）都算地名的分隔。
        let head = text.split(whereSeparator: { "，,\u{00B7}".contains($0) }).first.map(String.init) ?? text
        return head.filter { !$0.isWhitespace && !$0.isPunctuation }.lowercased()
    }

    /// 两个名字有多少字是共有的（按短的那个算）。
    private static func overlap(_ a: String, _ b: String) -> Double {
        let shorter = a.count <= b.count ? a : b
        let longer = Set(a.count <= b.count ? b : a)
        guard !shorter.isEmpty else { return 0 }
        return Double(shorter.filter { longer.contains($0) }.count) / Double(shorter.count)
    }
}

/// 一天的天气（卡面的 sky 积木）：一块天空色的底，左上写哪儿，左下大字气温和一行降水，右边天气的图标。
/// 天气画成天气的样子：地点是一座城的时候，地图什么也说明不了（「明天成都有大雨」画成了一张成都市区地图）。
struct WeatherNow: View {
    let sky: Sky
    var place: String?
    var temperature: String?
    var line: String?
    var height: CGFloat = FaceMetrics.hero.wide

    var body: some View {
        ZStack(alignment: .topLeading) {
            LinearGradient(colors: sky.colors, startPoint: .top, endPoint: .bottom)
            // 灯在正上方：天空上沿亮一线，和纸、色场同一盏灯。
            LinearGradient(colors: [.white.opacity(Fill.regular), .white.opacity(0)], startPoint: .top, endPoint: .center)
            HStack(alignment: .bottom, spacing: Space.row) {
                VStack(alignment: .leading, spacing: Space.pair) {
                    if let place { Text(place).font(.eyebrow).foregroundStyle(.white.opacity(Fill.soft)).lineLimit(1) }
                    Spacer(minLength: 0)
                    if let temperature {
                        Text(temperature).font(.numeral(FaceType.display.wide)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.5)
                    }
                    if let line { Text(line).font(.small14).foregroundStyle(.white.opacity(Fill.soft)).lineLimit(1).minimumScaleFactor(0.85) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: sky.symbol)
                    .font(.skyGlyph(for: height))
                    .symbolRenderingMode(.hierarchical)
                    .foregroundStyle(.white)
                    .frame(maxHeight: .infinity, alignment: .center)
                    .accessibilityHidden(true)
            }
            .padding(Space.row)
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    /// 一段话里的气温：「23 到 31 度」「23–31°C」「-2℃」都写成「23–31°」「-2°」。
    nonisolated static func temperature(in text: String) -> String? {
        if let range = text.firstMatch(of: /(-?\d{1,2})\s*(?:°[CF]?|℃|度)?\s*(?:–|—|-|~|～|到|至|to|a)\s*(-?\d{1,2})\s*(?:°[CF]?|℃|度)/) {
            return "\(range.1)–\(range.2)°"
        }
        if let one = text.firstMatch(of: /(-?\d{1,2})\s*(?:°[CF]?|℃|度)/) { return "\(one.1)°" }
        return nil
    }

    /// 一段话里除了气温以外的那一截（降水、风、体感），照原文的说法，不另写。
    nonisolated static func remainder(of text: String) -> String? {
        let parts = text.split(whereSeparator: { "，,；;。".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }
        let rest = parts.filter { !$0.isEmpty && temperature(in: $0) == nil }
        return rest.first
    }
}

/// 要出示的号码：二维码或条形码，按像素放大不糊，下面写号码本身（扫不了就念）。
struct CodeImage: View {
    enum Kind { case qr, bar }

    let text: String
    var kind: Kind = .qr
    var ink: Color = .ink

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let image = Self.render(text, kind: kind) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: kind == .qr ? 80 : .infinity, maxHeight: kind == .qr ? 80 : 44, alignment: .leading)
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).fill(.white))
            }
            Text(text).font(.numeral(FaceType.was.wide)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.5)
        }
    }

    static func render(_ text: String, kind: Kind) -> UIImage? {
        let context = CIContext()
        let output: CIImage?
        switch kind {
        case .qr:
            let filter = CIFilter.qrCodeGenerator()
            filter.message = Data(text.utf8)
            filter.correctionLevel = "M"
            output = filter.outputImage
        case .bar:
            let filter = CIFilter.code128BarcodeGenerator()
            filter.message = Data(text.utf8)
            filter.quietSpace = 0
            output = filter.outputImage
        }
        guard let output, let cg = context.createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

/// 比分板：两方的标志和得分，赢的那方亮、输的退后，中间一句状态（终场、决胜局）。
struct Scoreboard: View {
    let a: (name: String, score: String, logo: URL?)
    let b: (name: String, score: String, logo: URL?)
    var status: String?
    var ink: Color = .ink
    var accent: Color = .ink

    var body: some View {
        let left = Double(a.score), right = Double(b.score)
        let leftWon = left.flatMap { l in right.map { l > $0 } } ?? false
        let rightWon = left.flatMap { l in right.map { $0 > l } } ?? false
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                side(a, won: leftWon, lost: rightWon)
                Text(":").font(.scoreColon).foregroundStyle(ink.opacity(Fill.faded))
                side(b, won: rightWon, lost: leftWon)
            }
            if let status {
                Text(status).font(.eyebrow).foregroundStyle(ink.opacity(Fill.soft))
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func side(_ side: (name: String, score: String, logo: URL?), won: Bool, lost: Bool) -> some View {
        HStack(spacing: 10) {
            SideBadge(name: side.name, logo: side.logo, size: 48)
            Text(side.score)
                .font(.numeral(FaceType.score))
                .foregroundStyle(won ? accent : ink)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
        .opacity(lost ? 0.45 : 1)
        .frame(maxWidth: .infinity)
    }
}

/// 几天的天气：最高温连成一条线，每天上面写温度、下面写星期和天气图标。图标按「晴、雨、雪……」认，认不出就不画。
struct WeatherStrip: View {
    let days: [(label: String, high: Double, note: String?)]
    var ink: Color = .ink
    var accent: Color = TaskTone.life.color

    var body: some View {
        let highs = days.map(\.high)
        let low = (highs.min() ?? 0) - 1, top = (highs.max() ?? 1) + 1
        VStack(spacing: 6) {
            GeometryReader { box in
                let step = box.size.width / CGFloat(max(days.count, 1))
                let point = { (index: Int) -> CGPoint in
                    CGPoint(x: step * (CGFloat(index) + 0.5), y: 22 + (box.size.height - 30) * CGFloat(1 - (highs[index] - low) / max(top - low, 1)))
                }
                Path { path in
                    for index in highs.indices {
                        if index == 0 { path.move(to: point(index)) } else { path.addLine(to: point(index)) }
                    }
                }
                .stroke(accent, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                ForEach(highs.indices, id: \.self) { index in
                    let at = point(index)
                    Circle().fill(accent).frame(width: 8, height: 8).position(at)
                    Text("\(Int(highs[index].rounded()))°").font(.small14.weight(.bold)).foregroundStyle(ink).position(x: at.x, y: at.y - 14)
                }
            }
            .frame(height: 84)
            HStack(spacing: 0) {
                ForEach(Array(days.enumerated()), id: \.offset) { _, day in
                    VStack(spacing: 3) {
                        if let symbol = Self.symbol(day.note) {
                            // 阴天、雾、风的多色图标是白的，白纸上看不见：这几样用灰色的层次画法。
                            if ["cloud.fill", "cloud.fog.fill", "wind"].contains(symbol) {
                                Image(systemName: symbol).font(.glyph(.regular)).symbolRenderingMode(.hierarchical).foregroundStyle(ink.opacity(Fill.faded))
                            } else {
                                Image(systemName: symbol).font(.glyph(.regular)).symbolRenderingMode(.multicolor)
                            }
                        }
                        Text(day.label).font(.chartLabel).foregroundStyle(ink.opacity(Fill.soft))
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
    }

    static func symbol(_ note: String?) -> String? {
        guard let note else { return nil }
        if note.contains("雷") { return "cloud.bolt.rain.fill" }
        if note.contains("雪") { return "cloud.snow.fill" }
        if note.contains("雨") { return "cloud.rain.fill" }
        if note.contains("雾") || note.contains("霾") { return "cloud.fog.fill" }
        if note.contains("风") { return "wind" }
        if note.contains("阴") || note.contains("云") { return note.contains("多云") ? "cloud.sun.fill" : "cloud.fill" }
        if note.contains("晴") { return "sun.max.fill" }
        return nil
    }
}
