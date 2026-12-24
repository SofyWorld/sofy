import SwiftUI
import MapKit
import SofyCore

// 第九批（一）：地图上的照片、走的点、日程加地点、位置卡、运动记录。

/// 卡底的真地图：去兴趣点、去色、不能拖；上面一层按坐标画东西（路线、点、照片），不跟着去色。
struct FormMapBase<Marks: View>: View {
    let points: [CardForm.Coordinate]
    /// 四边留多少（按框住的范围算）。
    var pad = 0.35
    /// 上面给标题让出多少（按框住的高度算）：点都落在标题下面。
    var titleRoom = 0.0
    @ViewBuilder let marks: (MapProxy) -> Marks

    var body: some View {
        MapReader { proxy in
            Map(initialPosition: .rect(Self.rect(points, pad: pad, titleRoom: titleRoom)), interactionModes: [])
                .mapStyle(.standard(emphasis: .muted, pointsOfInterest: .excludingAll))
                .saturation(0)
                .overlay { GeometryReader { _ in marks(proxy) } }
        }
    }

    static func rect(_ points: [CardForm.Coordinate], pad: Double, titleRoom: Double = 0) -> MKMapRect {
        let box = points.map { MKMapPoint($0.location) }.reduce(MKMapRect.null) { $0.union(MKMapRect(origin: $1, size: MKMapSize(width: 0, height: 0))) }
        let margin = max(box.size.width, box.size.height, 600) * pad
        let padded = box.insetBy(dx: -margin, dy: -margin)
        // 地图坐标 y 往南变大：往北多框一截。
        let room = padded.size.height * titleRoom
        return MKMapRect(x: padded.origin.x, y: padded.origin.y - room, width: padded.size.width, height: padded.size.height + room)
    }
}

/// 一串坐标换成屏幕上的线。
@MainActor func mapPath(_ route: [CardForm.Coordinate], _ proxy: MapProxy) -> Path {
    Path { path in
        let points = route.compactMap { proxy.convert($0.location, to: .local) }
        guard let first = points.first else { return }
        path.move(to: first)
        points.dropFirst().forEach { path.addLine(to: $0) }
    }
}

/// 终点的红针（白芯）。
struct FormDestPin: View {
    @Environment(\.thingAccent) private var accent

    var body: some View {
        Image(systemName: "mappin.circle.fill")
            .font(.glyph(.regular, weight: .heavy))
            .symbolRenderingMode(.palette)
            .foregroundStyle(.white, accent)
            .frame(width: FormMetrics.pin, height: FormMetrics.pin)
    }
}

/// 地图压在纸色卡上：上面一截渐白托住标题，下面一截托住左下角。
private struct PaperVeil: View {
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            LinearGradient(colors: [paper, paper.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: Space.card)
            Spacer(minLength: 0)
            LinearGradient(colors: [paper.opacity(0), paper.opacity(Fill.soft), paper], startPoint: .top, endPoint: .bottom).frame(height: ThingCardMetrics.button * 1.5)
        }
        .allowsHitTesting(false)
    }
}

// MARK: 3.5.1 照片地图

/// 简化的地图上几张带地点的照片，要说的那张放大带红圈。
struct PhotoMapForm: View {
    let map: CardForm.PhotoMap
    let state: FormState
    @Environment(\.thingAccent) private var accent

    private var lit: Int { map.highlight }

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .background {
            FormMapBase(points: map.photos.map(\.place), pad: 0.3, titleRoom: 0.15) { proxy in
                ForEach(Array(map.photos.enumerated()), id: \.offset) { index, photo in
                    if let point = proxy.convert(photo.place.location, to: .local) {
                        let side = index == lit ? FormMetrics.mapPhotoLit : FormMetrics.mapPhoto
                        FormPhoto(src: photo.image)
                            .frame(width: side, height: side)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).strokeBorder(index == lit ? accent : .white, lineWidth: index == lit ? 2.5 : 2))
                            .shadow(color: .black.opacity(Fill.strong), radius: Space.pair, y: 2)
                            .zIndex(index == lit ? 1 : 0)
                            .position(point)
                    }
                }
            }
            .overlay(PaperVeil())
            // 标题在卡的通用标题层里：地图从标题下面铺到卡边，不压字。
            .padding(.horizontal, -ThingCardMetrics.padding)
            .padding(.bottom, -ThingCardMetrics.padding)
        }
    }
}

// MARK: 6.3.1 地图上走的点

/// 地图上一条虚线路线、终点一个黑方块，红点是正在走的人（外卖、车、包裹）。
struct MoverForm: View {
    let tracker: CardForm.Tracker
    let state: FormState
    @State private var pulse = false
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .background {
            FormMapBase(points: tracker.route + [tracker.mover] + [tracker.dest].compactMap { $0 }, titleRoom: 0.15) { proxy in
                mapPath(remaining, proxy)
                    .stroke(ink, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round, dash: [1, 6]))
                if let dest = tracker.dest, let point = proxy.convert(dest.location, to: .local) {
                    RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(ink).frame(width: Space.row + 4, height: Space.row + 4).position(point)
                }
                if let point = proxy.convert(tracker.mover.location, to: .local) {
                    ZStack {
                        Circle().fill(accent.opacity(Fill.regular + Fill.subtle)).frame(width: FormMetrics.mover * 2, height: FormMetrics.mover * 2)
                            .scaleEffect(pulse ? 1.2 : 0.85)
                        Circle().fill(accent).overlay(Circle().strokeBorder(.white, lineWidth: 2)).frame(width: FormMetrics.mover, height: FormMetrics.mover)
                    }
                    .position(point)
                }
            }
            .overlay(PaperVeil())
            // 标题在卡的通用标题层里：地图从标题下面铺到卡边，不压字。
            .padding(.horizontal, -ThingCardMetrics.padding)
            .padding(.bottom, -ThingCardMetrics.padding)
            .onAppear { withAnimation(Motion.breath(seconds: 1).repeatForever(autoreverses: true)) { pulse = true } }
        }
    }

    /// 从红点最近的那一段往后到终点。
    private var remaining: [CardForm.Coordinate] {
        let path = tracker.route + [tracker.dest].compactMap { $0 }
        guard let nearest = path.indices.min(by: { distance(path[$0], tracker.mover) < distance(path[$1], tracker.mover) }) else { return path }
        return [tracker.mover] + path[min(nearest + 1, path.count)...]
    }

    private func distance(_ lhs: CardForm.Coordinate, _ rhs: CardForm.Coordinate) -> Double { hypot(lhs.lat - rhs.lat, lhs.lng - rhs.lng) }
}

// MARK: 6.3.2 日程加地点

/// 左上日期块（红条星期、大字几号），右边事名和钟点；下面一小块地图画路线和终点、右下角地点名。右下角「导航」交给地图填好终点。
struct AppointmentForm: View {
    let appointment: CardForm.Appointment
    let state: FormState
    @State private var drawn = false
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 什么事、几点在卡框的标题里；下面日子的小日历和去那儿的路线并排。
            HStack(alignment: .top, spacing: Space.inline) {
                VStack(spacing: 0) {
                    Text(appointment.weekday).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(.white)
                        .frame(maxWidth: .infinity).frame(height: Space.row + 2).background(accent)
                    Text("\(appointment.day)").font(.thingDigits(FormType.middle - 3, weight: .heavy)).foregroundStyle(ink).frame(height: Space.card + 6)
                }
                .frame(width: FormMetrics.dayBlock)
                .clipShape(RoundedRectangle(cornerRadius: Radius.slip + 1, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.slip + 1, style: .continuous).strokeBorder(ink.opacity(Fill.regular), lineWidth: 1.5))
                FormMapBase(points: appointment.route + [appointment.dest], pad: 0.2) { proxy in
                    mapPath(appointment.route + [appointment.dest], proxy)
                        .trim(from: 0, to: drawn ? 1 : 0)
                        .stroke(ink, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    if let point = proxy.convert(appointment.dest.location, to: .local) { FormDestPin().position(point) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: Radius.slip + 2, style: .continuous))
                .overlay(alignment: .bottomTrailing) {
                    Text(appointment.place).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(Color.inkOnWhite).lineLimit(1)
                        .padding(.horizontal, Space.pair + 2).padding(.vertical, 2)
                        .background(RoundedRectangle(cornerRadius: Radius.mark + 1, style: .continuous).fill(.white).shadow(color: .black.opacity(Fill.regular), radius: 3, y: 2))
                        .padding(Space.pair + 1)
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .padding(.vertical, ThingCardMetrics.gap)
            FormFooter(label: state.label) {
                HandoffButton(handoff: .init(kind: .navigate, text: "", place: appointment.dest, placeName: appointment.place,
                                             doneLabel: String(localized: "终点填好了", comment: "日程加地点点了导航：左下角说地图里终点填好了")),
                              state: state, label: String(localized: "导航", comment: "卡片右下角：交给地图导航过去"),
                              doneLabel: String(localized: "已打开", comment: "卡片右下角的按钮点过：交给别的 App 了"))
            }
        }
        .onAppear { withAnimation(Motion.page.delay(Motion.sceneSeconds)) { drawn = true } }
    }
}

// MARK: 6.3.3 位置卡

/// 标题下面一块圆角地图；最下面第一种走法要几分钟，右边箭头交给地图导航。
/// 卡上不切走法。
struct LocateForm: View {
    let locate: CardForm.Locate
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var current: CardForm.TravelMode { locate.modes[0] }

    var body: some View {
        // 去哪在卡框的标题里；下面一块圆角的地图；最下面这种走法要几分钟，右边交给地图导航。
        VStack(alignment: .leading, spacing: 0) {
            FormMapBase(points: current.route + [locate.dest], pad: 0.3) { proxy in
                mapPath(current.route, proxy)
                    .stroke(ThingGround.klein.fill, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round, dash: [0.1, 6]))
                if let point = proxy.convert(locate.dest.location, to: .local) { FormDestPin().position(point) }
            }
            // 地图按浅色画，深色模式里不变黑。
            .environment(\.colorScheme, .light)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
            HStack(alignment: .center, spacing: Space.inline) {
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    Text("\(current.minutes)").font(.thingSerif(FormType.middle))
                    Text(String(localized: "分钟", comment: "位置卡大数后面的单位")).font(.thingText(FormType.note, weight: .heavy))
                    Text(lead(current.kind)).font(.thingText(FormType.tiny, weight: .heavy)).thingInk(.tertiary).lineLimit(1).padding(.leading, Space.pair)
                }
                .foregroundStyle(ink)
                Spacer(minLength: 0)
                HandoffButton(handoff: .init(kind: .navigate, text: "", place: locate.dest, placeName: locate.place), state: state)
            }
            .padding(.top, ThingCardMetrics.gap)
        }
    }

    private func lead(_ kind: CardForm.TravelMode.Kind) -> String {
        switch kind {
        case .walk: String(localized: "form.locate.walk", defaultValue: "走到\(locate.place)", comment: "位置卡左上：走路去某地")
        case .bike: String(localized: "form.locate.bike", defaultValue: "骑到\(locate.place)", comment: "位置卡左上：骑车去某地")
        case .taxi: String(localized: "form.locate.taxi", defaultValue: "打车到\(locate.place)", comment: "位置卡左上：打车去某地")
        }
    }
}

// MARK: 6.3.4 运动记录

/// 上面一截地图画红色路线、起点白圈，下面三个数（距离、配速、用时）。按住地图沿路线划，黑点跟着走，左下角报那一段；松手复原。
struct WorkoutForm: View {
    let workout: CardForm.Workout
    let state: FormState
    @State private var scrub: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            FormMapBase(points: workout.route, pad: 0.15) { proxy in
                mapPath(workout.route, proxy).stroke(accent, style: StrokeStyle(lineWidth: 3.5, lineCap: .round, lineJoin: .round))
                if let start = workout.route.first, let point = proxy.convert(start.location, to: .local) {
                    Circle().fill(paper).overlay(Circle().strokeBorder(ink, lineWidth: 2.5)).frame(width: Space.inline + 2, height: Space.inline + 2).position(point)
                }
                if let scrub, let point = proxy.convert(workout.route[scrub].location, to: .local) {
                    Circle().fill(ink).overlay(Circle().strokeBorder(paper, lineWidth: 2)).frame(width: Space.row - 1, height: Space.row - 1).position(point)
                }
                Color.clear.contentShape(Rectangle())
                    .scrub(onChanged: { follow($0, proxy) }, onEnded: release)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
            HStack {
                ForEach(Array(workout.stats.enumerated()), id: \.offset) { index, stat in
                    if index > 0 { Spacer(minLength: 0) }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(stat.value).font(.thingDigits(FormType.value, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                        Text(stat.label).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                    }
                }
            }
            .padding(.top, Space.inline)
            FormFooter(label: state.label, state: state)
                .padding(.top, Space.pair)
        }
    }

    private func follow(_ location: CGPoint, _ proxy: MapProxy) {
        let points = workout.route.map { proxy.convert($0.location, to: .local) }
        guard let nearest = points.indices.min(by: { gap(points[$0], location) < gap(points[$1], location) }) else { return }
        if scrub != nearest { Haptics.play(.select) }
        scrub = nearest
        guard !workout.segments.isEmpty else { return }
        let segment = workout.segments[min(nearest * workout.segments.count / max(workout.route.count, 1), workout.segments.count - 1)]
        state.note = String(localized: "form.workout.segment", defaultValue: "\(segment.label) \(segment.value)", comment: "运动记录按住路线：左下角报这一段的名字和值")
    }

    private func gap(_ point: CGPoint?, _ location: CGPoint) -> CGFloat {
        guard let point else { return .infinity }
        return hypot(point.x - location.x, point.y - location.y)
    }

    private func release() {
        withAnimation(Motion.small) { scrub = nil }
        state.reset()
    }
}
