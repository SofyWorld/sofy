import SwiftUI

/// 付费墙顶上的一段短片：你的一天，第一视角。
/// 镜头就是你的眼睛，人不出镜；Sofy 一整天跟着你，替你做事、看着你。一种画风（黏土）、光只往前走、动作平滑；
/// 镜头一直像人的头一样在动（抬头、低头、转头、走路一颠一颠、手持的轻晃），场景跟着一天换，转场都由动作引出来。约 16 秒一圈：
/// 07:30 床上（0–4.5）：眼皮睁开，视线从被子抬到 Sofy；被子上一堆信封报纸，它往两边丢，镜头跟着转；最后举着三样凑到你眼前。你起身，镜头甩向右边。
/// 08:30 街上（4.5–8.3）：走在路上，镜头往前推、一颠一颠；下起雨，Sofy 在你头顶啪地撑开一把伞，它昨晚就记着。伞朝镜头罩下来盖满画面。
/// 18:30 书桌（8.3–12.4）：伞挪开已经坐在桌前；低头看口语卡，困了视线下沉、眼皮合拢；Sofy 冲过来顶你一下。抬头看窗，天黑下来，推进窗里。
/// 22:30 床上（12.4–16）：从床边那扇窗拉出来，台灯亮着；Sofy 把明天的事摆上床头柜和书架；你躺下，视线后仰，眼皮合上，接回早上。
struct SofyFilm: View {
    var ground: Color = .canvas

    static let length = 16.0

    @State private var start = Date.now
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Beat {
        let from: Double
        let to: Double
        let clock: String
        let line: String
    }

    private static let beats = [
        Beat(from: 0.8, to: 4.2, clock: "07:30", line: String(localized: "替你挑出今天值得看的", comment: "付费墙短片早上那段的字幕")),
        Beat(from: 4.8, to: 8.0, clock: "08:30", line: String(localized: "下雨了，它早替你记着", comment: "付费墙短片出门那段的字幕")),
        Beat(from: 8.6, to: 11.6, clock: "18:30", line: String(localized: "想偷懒的时候，拉你一把", comment: "付费墙短片傍晚那段的字幕")),
        Beat(from: 13.0, to: 15.4, clock: "22:30", line: String(localized: "明天的事，都安排好了", comment: "付费墙短片夜里那段的字幕")),
    ]

    var body: some View {
        // 三十帧一秒：每一帧都要在主线程上把整张场景图按镜头重新合成，六十帧时主线程被它占满，
        // 打开 Sofy Plus 那几秒价格、钱包的回调都排队等它。
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion)) { timeline in
            // 减弱动态效果时停在早上 Sofy 举着三样东西的那一帧。
            let t = reduceMotion ? 3.6 : timeline.date.timeIntervalSince(start).truncatingRemainder(dividingBy: Self.length)
            GeometryReader { proxy in
                let size = proxy.size
                ZStack {
                    if t < 4.5 { bedMorning(t, size) }
                    if t >= 4.2, t < 8.6 { street(t, size) }
                    if t >= 8.2, t < 12.4 { desk(t, size) }
                    if t >= 12.4 { bedNight(t, size) }
                    caption(t)
                        .padding(.top, 58)
                        .frame(maxHeight: .infinity, alignment: .top)
                    Eyelids(open: Self.eyesOpen(t))
                }
                .frame(width: size.width, height: size.height)
                .clipShape(Dome())
                .task(id: Int(size.width)) { await Self.prewarm(width: size.width) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(Self.beats.map(\.line).joined(separator: "\n")))
    }

    /// 三个场景、所有物件一开始就在后台按片子里的尺寸算好放进 GoopCache：中途第一次出现不会「啪」地冒出来。
    /// 原来是把它们都摆进画面、透明度 0.001 藏着：看不见，可每一帧都跟着整张画面重新合成一遍，主线程被占住。
    /// 尺寸和 key 要和 GoopScene、Prop 自己取图时一样，不然存了也对不上。
    private static func prewarm(width: CGFloat) async {
        var jobs: [(spec: String, size: CGFloat, scale: CGFloat)] = [SofyRoom.bed, SofyRoom.street, SofyRoom.desk].map { ($0, width, 7) }
        for object in Film.allProps {
            jobs.append((object.goopSpec, Prop.renderSize(width * Film.propSize), 5))
            jobs.append((object.goopSpec, Prop.renderSize(width * Film.propSize * 1.5), 5))
        }
        jobs.append((ClayObject.umbrella.goopSpec, Prop.renderSize(width * 1.5), 5))
        for job in jobs {
            let key = GoopScene.key(job.spec, scale: job.scale)
            guard GoopCache.cached(key, size: job.size) == nil else { continue }
            guard let rendered = await Task.detached(priority: .utility, operation: { GoopRenderer.scene(job.spec, size: job.size, scale: job.scale) }).value,
                  !Task.isCancelled else { return }
            GoopCache.store(rendered, spec: key, size: job.size)
        }
    }

    /// 你的眼睛睁开多少：开头睁眼，傍晚困了半合、被 Sofy 一顶睁开，夜里慢慢合上。
    private static func eyesOpen(_ t: Double) -> Double {
        let wake = easeOut(seg(t, 0, 0.7))
        let drowsy = 0.55 * easeInOut(seg(t, 9.6, 10.4)) * (1 - easeOut(seg(t, 10.55, 10.7)))
        let sleep = easeInOut(seg(t, 15.0, 16.0))
        return max(0, wake - drowsy - sleep)
    }

    @ViewBuilder
    private func caption(_ t: Double) -> some View {
        ZStack {
            ForEach(Self.beats.indices, id: \.self) { index in
                let beat = Self.beats[index]
                let shown = easeOut(seg(t, beat.from, beat.from + 0.4)) * (1 - easeIn(seg(t, beat.to - 0.35, beat.to)))
                let dark = index == 3
                VStack(spacing: 4) {
                    Text(verbatim: beat.clock)
                        .font(.filmClock)
                        .monospacedDigit()
                        .foregroundStyle(dark ? Color.white.opacity(0.7) : Film.ink.opacity(Fill.faded))
                    Text(beat.line)
                        .font(.cardHeadline)
                        .foregroundStyle(dark ? Color.white : Film.ink)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: Radius.filmCaption, style: .continuous).fill(dark ? Color.white.opacity(0.1) : Color.white.opacity(0.75)))
                .opacity(shown)
                .offset(y: -6 * (1 - shown))
            }
        }
    }

    // MARK: 镜头

    /// 一个镜头：对准场景图里的哪一点、放大多少、转了多少（躺下时歪一点）。
    private struct Camera {
        var focus: CGPoint
        var zoom: Double
        var roll = 0.0
    }

    /// 关键帧之间缓动；再叠一层手持的轻晃（几个慢的正弦叠在一起），镜头永远不会完全静止。
    private static func track(_ t: Double, _ keys: [(Double, Double, Double, Double)], handheld: Double = 1) -> Camera {
        let next = keys.firstIndex(where: { $0.0 > t }) ?? keys.count - 1
        let (a, b) = (keys[max(next - 1, 0)], keys[next])
        let p = easeInOut(seg(t, a.0, b.0))
        let sway = handheld * 0.004
        return Camera(focus: CGPoint(x: lerp(a.1, b.1, p) + sway * (sin(t * 0.9) + 0.5 * sin(t * 2.3)),
                                     y: lerp(a.2, b.2, p) + sway * (sin(t * 1.3 + 1) + 0.5 * cos(t * 2.9))),
                      zoom: lerp(a.3, b.3, p))
    }

    /// 把一张场景图和上面的东西按镜头摆进画面：场景图边长等于画面宽，focus 那一点放在画面中心。
    private func shot<Cast: View>(_ spec: String, camera: Camera, size: CGSize, sky: [Color]? = nil, window: CGRect? = nil,
                                  @ViewBuilder cast: (Double) -> Cast) -> some View {
        let side = size.width
        return ZStack(alignment: .topLeading) {
            if let sky, let window {
                // 窗外的天：画在窗框里面（场景里那块蓝就是玻璃），跟着一天变。
                LinearGradient(colors: sky, startPoint: .top, endPoint: .bottom)
                    .frame(width: window.width * side, height: window.height * side)
                    .position(x: window.midX * side, y: window.midY * side)
            }
            GoopScene(spec: spec, size: side, scale: 7)
                .mask {
                    Rectangle().overlay {
                        if let window {
                            RoundedRectangle(cornerRadius: side * 0.008)
                                .frame(width: (window.width - 0.016) * side, height: (window.height - 0.016) * side)
                                .position(x: window.midX * side, y: window.midY * side)
                                .blendMode(.destinationOut)
                        }
                    }
                    .compositingGroup()
                }
            cast(side)
        }
        .frame(width: side, height: side, alignment: .topLeading)
        .scaleEffect(camera.zoom, anchor: .topLeading)
        .offset(x: size.width / 2 - camera.focus.x * side * camera.zoom, y: size.height / 2 - camera.focus.y * side * camera.zoom)
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .rotationEffect(.degrees(camera.roll))
    }

    // MARK: 07:30 床上

    private enum Bed {
        static let window = CGRect(x: 0.393, y: 0.322, width: 0.21, height: 0.137)
        static let lamp = CGPoint(x: 0.32, y: 0.45)
        static let nightstand = CGPoint(x: 0.315, y: 0.52)
        static let sofy = CGPoint(x: 0.5, y: 0.6)
        static let shelves: [CGPoint] = [CGPoint(x: 0.63, y: 0.4), CGPoint(x: 0.7, y: 0.4), CGPoint(x: 0.63, y: 0.46), CGPoint(x: 0.7, y: 0.46),
                                         CGPoint(x: 0.29, y: 0.5), CGPoint(x: 0.34, y: 0.5)]
    }

    private func bedMorning(_ t: Double, _ size: CGSize) -> some View {
        // 先低头看着被子，抬眼看到 Sofy，跟着它丢的东西左右转头，最后凑近它举着的三样。
        var camera = Self.track(t, [
            (0.0, 0.5, 0.66, 2.3), (1.0, 0.5, 0.64, 2.25), (1.8, 0.5, 0.54, 1.9),
            (2.2, 0.45, 0.54, 1.9), (2.6, 0.55, 0.54, 1.9), (3.0, 0.5, 0.56, 2.0), (3.8, 0.5, 0.6, 2.35), (4.5, 0.5, 0.6, 2.4),
        ])
        let whip = easeIn(seg(t, 4.2, 4.5))
        camera.focus.x += 0.5 * whip
        return shot(SofyRoom.bed, camera: camera, size: size, sky: [Color(rgb: 0xFFC9A0), Color(rgb: 0xFFE9D2)], window: Bed.window) { side in
            bedMorningCast(t, side: side)
        }
        .overlay { Color(rgb: 0xFFC79A).blendMode(.multiply).opacity(0.16) }
        .blur(radius: 14 * whip)
        .background(Color(rgb: 0xF6E6D6))
    }

    @ViewBuilder
    private func bedMorningCast(_ t: Double, side: Double) -> some View {
        let at = { (p: CGPoint) in CGPoint(x: p.x * side, y: p.y * side) }
        let prop = side * Film.propSize
        ForEach(0..<Film.heapCount, id: \.self) { index in
            let item = Film.heapItem(index, around: Bed.sofy)
            let toss = easeIn(seg(t, item.toss, item.toss + 0.4))
            let away = index.isMultiple(of: 2) ? -0.3 : 0.3
            Prop(object: item.object, size: prop)
                .rotationEffect(.degrees(item.rest + 240 * toss * (away > 0 ? 1 : -1)))
                .position(x: (item.spot.x + away * toss) * side, y: (item.spot.y - 0.12 * sin(toss * .pi)) * side)
                .opacity(1 - toss)
        }
        // 留下的三样：从那堆里升起来，凑到你眼前。
        ForEach(Film.keepers.indices, id: \.self) { index in
            let come = easeInOut(seg(t, 2.8 + Double(index) * 0.12, 3.4 + Double(index) * 0.12))
            let x = Bed.sofy.x + Double(index - 1) * 0.08
            Prop(object: Film.keepers[index], size: prop * 1.5)
                .scaleEffect(lerp(0.6, 1, come) + 0.06 * bump(t, 3.4 + Double(index) * 0.12, 0.3))
                .position(x: x * side, y: lerp(Bed.sofy.y, Bed.sofy.y + 0.06, come) * side)
                .opacity(easeOut(seg(t, 2.8, 3.0)))
        }
        let hop = bump(t, 0.95, 0.4) + bump(t, 3.5, 0.4) + Self.tossingHops(t)
        SofyView(mood: t < 0.9 ? .idle : (t < 2.8 ? .think : .happy), ink: Film.ink)
            .frame(width: side * 0.13)
            .offset(y: side * (0.03 * (1 - easeOut(seg(t, 0.8, 1.2))) - 0.025 * hop))
            .position(at(Bed.sofy))
    }

    private static func tossingHops(_ t: Double) -> Double {
        (0..<Film.heapCount).reduce(0) { sum, index in sum + 0.5 * bump(t, Film.heapItem(index, around: Bed.sofy).toss - 0.05, 0.22) }
    }

    // MARK: 08:30 街上

    private func street(_ t: Double, _ size: CGSize) -> some View {
        // 走路：往前推，一步一颠，身子微微左右晃。
        let walk = t - 4.5
        var camera = Self.track(t, [(4.2, 0.5, 0.46, 1.75), (8.6, 0.5, 0.47, 2.35)], handheld: 0.6)
        camera.focus.y += 0.006 * abs(sin(walk * 5.5))
        camera.focus.x += 0.004 * sin(walk * 2.75)
        // 甩进来：从右边甩过来，带动态模糊。
        let whipIn = 1 - easeOut(seg(t, 4.2, 4.6))
        camera.focus.x -= 0.5 * whipIn
        let rain = easeInOut(seg(t, 5.7, 6.1))
        let open = backOut(seg(t, 6.35, 6.7))
        // 伞朝镜头罩下来，盖满画面，接到书桌。
        let cover = easeIn(seg(t, 7.9, 8.4))
        let sky = [Color(rgb: 0x9FD0FF).mix(with: Color(rgb: 0x8C97A8), by: rain), Color(rgb: 0xE2F1FF).mix(with: Color(rgb: 0xC3CAD4), by: rain)]
        return ZStack {
            LinearGradient(colors: sky, startPoint: .top, endPoint: .bottom)
            shot(SofyRoom.street, camera: camera, size: size) { side in
                // Sofy 在前面的人行道上一蹦一跳地带路；下雨了它转过身来。
                let step = bump((walk * 2.75).truncatingRemainder(dividingBy: 1), 0, 1)
                SofyView(mood: t < 5.9 ? .happy : (t < 6.35 ? .listen : .happy), ink: Film.ink)
                    .frame(width: side * 0.1)
                    .offset(y: -side * 0.014 * step * (1 - rain))
                    .position(x: 0.5 * side, y: (0.6 - 0.02 * easeInOut(seg(t, 6.0, 6.35))) * side)
            }
            .overlay { Color(rgb: 0x8C97A8).blendMode(.multiply).opacity(0.22 * rain) }
            Rain(amount: rain, t: t, shelter: open)
            // 头顶的伞：从上面啪地撑开，最后罩下来盖满画面。
            // 伞面罩在头顶：伞把子在画面外，看见的是一大片伞面从上面撑开。
            Prop(object: .umbrella, size: size.width * 1.5)
                .scaleEffect(max(0.001, open) * lerp(1, 2.6, cover), anchor: .top)
                // 伞杆偏到右边，不挡住前面的 Sofy。
                .position(x: lerp(size.width * 0.78, size.width / 2, cover), y: lerp(size.height * 0.36, size.height * 0.62, cover))
                .opacity(t < 6.35 ? 0 : 1)
        }
        .blur(radius: 14 * whipIn)
    }

    // MARK: 18:30 书桌

    private enum Desk {
        static let window = CGRect(x: 0.315, y: 0.268, width: 0.2, height: 0.136)
        static let plant = CGPoint(x: 0.7, y: 0.5)
        static let sofy = CGPoint(x: 0.5, y: 0.53)
    }

    private func desk(_ t: Double, _ size: CGSize) -> some View {
        // 低头看卡，困了往下沉，被顶一下抬头，转头看绿植，再抬头看窗、推进窗里。
        var camera = Self.track(t, [
            (8.2, 0.5, 0.5, 2.0), (8.9, 0.47, 0.56, 2.15), (9.6, 0.47, 0.57, 2.2), (10.4, 0.47, 0.62, 2.25),
            (10.7, 0.5, 0.52, 2.0), (11.1, 0.6, 0.5, 2.0), (11.5, 0.6, 0.48, 2.0), (12.4, Desk.window.midX, Desk.window.midY, 5.2),
        ])
        let hit = bump(t, 10.55, 0.35)
        camera.focus.x += 0.012 * hit * sin(t * 70)
        camera.focus.y += 0.01 * hit * cos(t * 55)
        // 伞挪开：一开始画面被伞盖着，往上收走。
        let uncover = easeOut(seg(t, 8.3, 8.75))
        let dusk = easeInOut(seg(t, 8.3, 11.4))
        let fall = easeInOut(seg(t, 11.4, 12.3))
        let sky = [Color(rgb: 0xFF8A5C).mix(with: Color(rgb: 0x1B2052), by: fall), Color(rgb: 0xFFC98A).mix(with: Color(rgb: 0x3A3F80), by: fall)]
        return ZStack {
            shot(SofyRoom.desk, camera: camera, size: size, sky: sky, window: Desk.window) { side in
                deskCast(t, side: side)
            }
            .overlay { Color(rgb: 0xFFF3E2).mix(with: Color(rgb: 0xFF9F5A), by: dusk).blendMode(.multiply).opacity(lerp(0.08, 0.24, dusk)) }
            .blur(radius: 3 * easeInOut(seg(t, 9.7, 10.4)) * (1 - easeOut(seg(t, 10.55, 10.7))))
            .background(Color(rgb: 0xF5EFE6))
            Prop(object: .umbrella, size: size.width * 1.5)
                .scaleEffect(2.6, anchor: .top)
                .position(x: size.width / 2, y: lerp(size.height * 0.62, -size.height * 3.2, uncover))
                .opacity(t < 8.75 ? 1 : 0)
        }
    }

    @ViewBuilder
    private func deskCast(_ t: Double, side: Double) -> some View {
        let at = { (p: CGPoint) in CGPoint(x: p.x * side, y: p.y * side) }
        let prop = side * Film.propSize
        Prop(object: .plant, size: side * 0.075)
            .scaleEffect(lerp(0.75, 1.25, easeInOut(seg(t, 10.7, 11.3))), anchor: .bottom)
            .position(at(Desk.plant))
        Prop(object: .cards, size: prop * 1.5)
            .rotationEffect(.degrees(-6))
            .position(at(CGPoint(x: 0.43, y: 0.6)))
        let lunge = easeIn(seg(t, 10.2, 10.5)) * (1 - easeOut(seg(t, 10.55, 11.0)))
        let hop = bump(t, 9.0, 0.4) + bump(t, 10.9, 0.4)
        SofyView(mood: t < 9.6 ? .happy : (t < 10.2 ? .listen : .happy), ink: Film.ink)
            .frame(width: side * 0.14)
            .scaleEffect(1 + 1.6 * lunge, anchor: .bottom)
            .offset(y: side * (-0.025 * hop + 0.08 * lunge))
            .position(at(Desk.sofy))
    }

    // MARK: 22:30 床上

    private func bedNight(_ t: Double, _ size: CGSize) -> some View {
        // 从窗里拉出来，落到被子上的 Sofy；最后躺下：视线往后仰，画面歪一点。
        var camera = Self.track(t, [
            (12.4, Bed.window.midX, Bed.window.midY, 5.2), (13.2, 0.5, 0.53, 1.9), (14.6, 0.5, 0.52, 2.0), (15.6, 0.5, 0.4, 2.15), (16.0, 0.5, 0.38, 2.2),
        ])
        camera.roll = -7 * easeInOut(seg(t, 14.6, 15.6))
        return shot(SofyRoom.bed, camera: camera, size: size, sky: [Color(rgb: 0x1B2052), Color(rgb: 0x3A3F80)], window: Bed.window) { side in
            bedNightCast(t, side: side)
        }
        .overlay { Color(rgb: 0x3B3F8C).blendMode(.multiply).opacity(0.55) }
        .overlay {
            // 床头柜上的台灯一圈暖光。
            RadialGradient(colors: [Color(rgb: 0xFFC46B).opacity(0.75), .clear], center: UnitPoint(x: 0.18, y: 0.4), startRadius: 0, endRadius: size.width * 0.6)
                .blendMode(.screen)
        }
        .background(Color(rgb: 0x1E2140))
    }

    @ViewBuilder
    private func bedNightCast(_ t: Double, side: Double) -> some View {
        let prop = side * Film.propSize
        ForEach(Film.tomorrow.indices, id: \.self) { index in
            let begin = 13.3 + 1.1 * sqrt(Double(index) / Double(Film.tomorrow.count))
            let arc = easeInOut(seg(t, begin, begin + 0.5))
            let to = Bed.shelves[index % Bed.shelves.count]
            Prop(object: Film.tomorrow[index], size: prop * 0.9)
                .scaleEffect(0.6 + 0.4 * arc + 0.08 * bump(t, begin + 0.5, 0.25))
                .position(x: lerp(Bed.sofy.x, to.x, arc) * side, y: (lerp(Bed.sofy.y - 0.04, to.y - 0.02, arc) - 0.12 * sin(arc * .pi)) * side)
                .opacity(t < begin ? 0 : easeOut(seg(t, begin, begin + 0.12)))
        }
        let hop = Film.tomorrow.indices.reduce(0.0) { sum, index in sum + bump(t, 13.25 + 1.1 * sqrt(Double(index) / Double(Film.tomorrow.count)), 0.3) }
        SofyView(mood: t < 14.6 ? .think : .idle, ink: Film.ink)
            .frame(width: side * 0.13)
            .offset(y: -side * 0.025 * hop)
            .position(x: Bed.sofy.x * side, y: Bed.sofy.y * side)
    }
}

// MARK: 片子里的零件

/// 片子里固定的颜色和道具：片子有自己的光，不跟系统的深浅色走。
private enum Film {
    static let ink = Color(rgb: 0x111114)
    /// 一件物件占场景边长的多少。
    static let propSize = 0.045

    struct HeapItem {
        let object: ClayObject
        let spot: CGPoint
        let rest: Double
        /// 什么时候被丢出去：越来越快。
        let toss: Double
    }

    static let heapCount = 14
    private static let heapKinds: [ClayObject] = [.envelope, .document, .phone, .bell, .ticket, .envelope, .calendar, .checklist]

    /// 那堆的第几件：散在 Sofy 前后左右。位置按序号算，每次都一样。
    static func heapItem(_ index: Int, around center: CGPoint) -> HeapItem {
        let seed = Double(index)
        let x = center.x + 0.12 * sin(seed * 2.399)
        let y = center.y + 0.02 + 0.035 * cos(seed * 1.7) - 0.003 * seed
        let toss = 1.4 + 1.1 * sqrt(Double((index * 5) % heapCount) / Double(heapCount))
        return HeapItem(object: heapKinds[index % heapKinds.count], spot: CGPoint(x: x, y: y), rest: 25 * sin(seed * 5.3), toss: toss)
    }

    /// 早上留下的三样：报纸（新模型）、耳机（降价）、口语卡（口语新题）。
    static let keepers: [ClayObject] = [.document, .headphones, .cards]

    /// 夜里替你摆好的明天的事：妈妈生日、航班、体检、健身、要读的书、闹钟。只放 Sofy 现在真能做的。
    static let tomorrow: [ClayObject] = [.gift, .plane, .heart, .dumbbell, .book, .clock]

    /// 片子里出现的所有物件：开头一起画好。
    static let allProps: [ClayObject] = Array(Set(heapKinds + keepers + tomorrow + [.cards, .plant, .umbrella]))
}

/// 场景里的黏土物件：和场景一样不带白边，按 5 倍画，镜头推近也不发虚。
private struct Prop: View {
    let object: ClayObject
    let size: Double

    /// 场景取景按包围圈，物件在框里比贴纸版小一圈：画大三成五再收回原来的框。
    static func renderSize(_ size: Double) -> CGFloat { (size * 1.35).rounded() }

    var body: some View {
        GoopScene(spec: object.goopSpec, size: Self.renderSize(size), scale: 5)
            .frame(width: size, height: size)
    }
}

/// 雨：一道道斜着落下的细线。shelter 是伞撑开了多少，撑开以后画面中间上方没有雨（被伞挡住）。
private struct Rain: View {
    let amount: Double
    let t: Double
    let shelter: Double

    var body: some View {
        Canvas { context, size in
            guard amount > 0 else { return }
            for drop in 0..<70 {
                let seed = Double(drop)
                let x = (abs(sin(seed * 12.9898)) * 1.2 - 0.1) * size.width
                let speed = 900 + 300 * abs(sin(seed * 3.7))
                let y = (t * speed + abs(sin(seed * 78.233)) * 2000).truncatingRemainder(dividingBy: size.height + 60) - 30
                let underUmbrella = shelter > 0.5 && abs(x - size.width / 2) < size.width * 0.45 && y < size.height * 0.45
                if underUmbrella { continue }
                var line = Path()
                line.move(to: CGPoint(x: x, y: y))
                line.addLine(to: CGPoint(x: x - 4, y: y + 16))
                context.stroke(line, with: .color(.white.opacity(0.55 * amount)), lineWidth: 1.4)
            }
        }
        .allowsHitTesting(false)
    }
}

/// 你的眼皮：上下两片黑，边缘是弧形，open 是睁开多少。
private struct Eyelids: View {
    let open: Double

    var body: some View {
        GeometryReader { proxy in
            let height = proxy.size.height
            let cover = (1 - open) * height * 0.56
            ZStack {
                Ellipse().fill(.black)
                    .frame(width: proxy.size.width * 1.6, height: height * 0.9)
                    .position(x: proxy.size.width / 2, y: -height * 0.45 + cover)
                Ellipse().fill(.black)
                    .frame(width: proxy.size.width * 1.6, height: height * 0.9)
                    .position(x: proxy.size.width / 2, y: height * 1.45 - cover)
            }
        }
        .allowsHitTesting(false)
    }
}

/// 短片的下沿：两边低、中间略高的一道缓弧，弧下面露出页面。
private struct Dome: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            let edge = rect.height * 0.92
            path.move(to: .zero)
            path.addLine(to: CGPoint(x: rect.maxX, y: 0))
            path.addLine(to: CGPoint(x: rect.maxX, y: edge))
            path.addQuadCurve(to: CGPoint(x: 0, y: edge), control: CGPoint(x: rect.midX, y: rect.height * 0.8))
            path.closeSubpath()
        }
    }
}

// MARK: 时间轴的小工具

/// t 在 [from, to] 之间走到哪了，0 到 1。
private func seg(_ t: Double, _ from: Double, _ to: Double) -> Double {
    min(max((t - from) / (to - from), 0), 1)
}

private func lerp(_ from: Double, _ to: Double, _ progress: Double) -> Double {
    from + (to - from) * progress
}

private func easeIn(_ x: Double) -> Double { x * x * x }
private func easeOut(_ x: Double) -> Double { 1 - pow(1 - x, 3) }
private func easeInOut(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }

/// 冲过头一点再回来：东西落定时的那一下弹。
private func backOut(_ x: Double) -> Double {
    let overshoot = 1.70158
    return 1 + (overshoot + 1) * pow(x - 1, 3) + overshoot * pow(x - 1, 2)
}

/// 在 at 那一刻鼓一下：0 → 1 → 0，持续 length 秒。
private func bump(_ t: Double, _ at: Double, _ length: Double) -> Double {
    let x = seg(t, at, at + length)
    return x <= 0 || x >= 1 ? 0 : sin(x * .pi)
}
