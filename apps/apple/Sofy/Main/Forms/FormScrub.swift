import SwiftUI
import os
import SofyLog

/// 点卡、点图的日志（category cards）：`log stream --predicate 'subsystem == "com.example.sofy" AND category == "cards"'` 看单击落到了哪。
private let tapLog = Logger.sofy("cards")

extension View {
    /// 卡上的图怎么看数：按住片刻再拖。
    /// 所有卡片样子里能拖着看的图都走这一个，别再各自挂 minimumDistance 为 0 的拖动。
    func scrub(onChanged: @escaping (CGPoint) -> Void, onEnded: @escaping () -> Void) -> some View {
        modifier(ChartScrub(onChanged: onChanged, onEnded: onEnded))
    }

    /// 整张卡点了打开：卡本身是按钮，卡里能按住看数的图短按也打开（见 ChartScrub）。凡是「点卡进详情」的地方都用它，不自己包 Button。
    func opensThing(_ open: @escaping () -> Void) -> some View {
        modifier(OpensThing(open: open))
    }
}

/// 卡是按钮；同一个打开也往下传给卡里的图（thingOpen）。按钮和图都可能接到同一下单击，过一道闸：半秒内只开一次，不会推两页。
private struct OpensThing: ViewModifier {
    let open: () -> Void
    @State private var gate = OpenGate()

    func body(content: Content) -> some View {
        Button {
            tapLog.notice("tap: card button")
            gate.run(open)
        } label: {
            content.environment(\.thingOpen, {
                tapLog.notice("tap: chart passed it to the card")
                gate.run(open)
            })
        }
        .buttonStyle(PressableStyle())
    }
}

@MainActor
private final class OpenGate {
    private var last: Date?

    func run(_ open: () -> Void) {
        let now = Date()
        if let last, now.timeIntervalSince(last) < 0.5 {
            tapLog.notice("tap: dropped, opened \(now.timeIntervalSince(last), format: .fixed(precision: 2))s ago")
            return
        }
        last = now
        open()
    }
}

/// 图上两个手势同时挂着：
/// - 看数：按住 FormMetrics.scrubHold 以后拖到哪读到哪，松手复原；
/// - 单击：和看数同时认（simultaneousGesture），松手时调卡往下传的打开（thingOpen）；这一下按满了、在看数，就不打开。
/// 第一版是长按排在单击前面（exclusively before）：长按要等手指抬起才算失败，那时单击已经没有触摸可认，所以永远打不开；
/// 外面那层按钮又被图上的手势挡住，单击哪都没落到（点睡眠、步数的图都没反应）。
/// 详情页头部那张卡没有 thingOpen，单击什么都不做。
private struct ChartScrub: ViewModifier {
    let onChanged: (CGPoint) -> Void
    let onEnded: () -> Void
    @Environment(\.thingOpen) private var open
    @State private var scrubbing = false
    @State private var scrubEnded: Date?

    func body(content: Content) -> some View {
        content
            .gesture(
                LongPressGesture(minimumDuration: FormMetrics.scrubHold, maximumDistance: Space.row)
                    .sequenced(before: DragGesture(minimumDistance: 0))
                    .onChanged { value in
                        guard case .second(true, let drag) = value else { return }
                        if !scrubbing {
                            scrubbing = true
                            tapLog.notice("chart: scrub started")
                        }
                        if let drag { onChanged(drag.location) }
                    }
                    .onEnded { _ in
                        scrubbing = false
                        scrubEnded = Date()
                        onEnded()
                    }
            )
            .simultaneousGesture(
                TapGesture().onEnded {
                    let justScrubbed = scrubbing || scrubEnded.map { Date().timeIntervalSince($0) < 0.4 } ?? false
                    tapLog.notice("chart: tap, open \(open == nil ? "missing" : "present", privacy: .public), scrubbed \(justScrubbed, privacy: .public)")
                    guard !justScrubbed else { return }
                    open?()
                }
            )
    }
}
