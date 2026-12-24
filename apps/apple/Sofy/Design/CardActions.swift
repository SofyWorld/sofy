import EventKit
#if canImport(EventKitUI)
import EventKitUI
#endif
import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 按钮

/// 卡片上的按钮。图卡的脚是 32 高的胶囊：主按钮墨色实心，其余浅灰实心，都没有边。
/// 事卡底下是 44 高、17 号字的一对：一个墨色主按钮，一个浅灰次按钮，平分一行。
struct CardButton: View {
    enum Size { case chip, large }

    let title: String
    var symbol: String?
    var primary = false
    var size: Size = .chip
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Space.inline) {
                if let symbol { Image(systemName: symbol).font(.glyph(size == .chip ? .small : .regular)) }
                Text(title)
            }
        }
        // 次按钮是卡里凹进去的一块，主按钮是墨色实底：和全 App 的按钮同一个家族。
        .buttonStyle(.sofy(primary ? .primary : .recessed, size: size == .chip ? .chip : .regular, fill: size == .large))
    }
}

/// 一张卡的按钮，最多两个。reply 交给外面（当作他说了那句话）；open、copy 就地处理；
/// calendar 弹出系统的新建日程界面，他确认后才真的加进去；world 打开那个世界。
struct CardActions: View {
    enum Style { case chips, event }

    let card: WireCard
    var style: Style = .chips
    let onReply: (String) -> Void
    let onEventAdded: () -> Void
    let onOpenWorld: (String) -> Void
    @Environment(\.openURL) private var openURL
    @State private var copiedId: String?
    @State private var editing = false
    /// 在这台设备上刚加好、服务端还没回显的时候先显示成已添加。
    @State private var addedHere = false

    /// 主按钮排在最前；图卡的脚里「换个看法」这类再问一次的按钮排第一个。
    private var shown: [WireCardAction] {
        let ordered = card.actions.sorted { ($0.primary ? 0 : 1) < ($1.primary ? 0 : 1) }
        return Array(ordered.prefix(2))
    }

    var body: some View {
        HStack(spacing: Space.inline) {
            ForEach(shown) { action in
                if action.verb == .calendar && (card.event?.added == true || addedHere) {
                    Label("已加进日历", systemImage: "checkmark")
                        .sofyText(.caption)
                        .labelStyle(CompactLabelStyle())
                        .frame(maxWidth: style == .event ? .infinity : nil)
                        .frame(height: style == .event ? Control.button : Control.chip)
                } else {
                    CardButton(title: copiedId == action.id ? String(localized: "已复制") : action.title,
                               symbol: copiedId == action.id ? "checkmark" : (action.verb == .calendar ? "calendar" : nil),
                               primary: action.primary,
                               size: style == .event ? .large : .chip) { perform(action) }
                }
            }
        }
        .sheet(isPresented: $editing) {
            if let event = card.event {
                EventEditor(event: event) { saved in
                    editing = false
                    guard saved else { return }
                    withAnimation(Motion.quick) { addedHere = true }
                    onEventAdded()
                }
                .ignoresSafeArea()
            }
        }
    }

    private func perform(_ action: WireCardAction) {
        switch action.verb {
        case .reply:
            onReply(action.value ?? action.title)
        case .open:
            if let value = action.value, let url = URL(string: value) { openURL(url) }
        case .copy:
            UIPasteboard.general.string = action.value
            withAnimation(Motion.quick) { copiedId = action.id }
            Task {
                try? await Task.sleep(for: .seconds(1.6))
                withAnimation(Motion.quick) { copiedId = nil }
            }
        case .calendar:
            if card.event != nil { editing = true }
        case .world:
            if let value = action.value { onOpenWorld(value) }
        }
    }
}

#if os(iOS)
/// 系统的新建日程界面。iOS 17 起用它加日程不需要申请日历权限：界面跑在系统进程里，他点"添加"才写进日历。
struct EventEditor: UIViewControllerRepresentable {
    let event: WireEvent
    let onFinish: (_ saved: Bool) -> Void

    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let store = EKEventStore()
        let draft = EKEvent(eventStore: store)
        draft.title = event.title
        draft.location = event.location
        draft.notes = event.notes
        if event.allDay {
            // 全天的日程是"哪一天"，不是某个时刻：按他的时区取日期，再放到这台设备的日历里。
            draft.isAllDay = true
            draft.startDate = localDay(event.start)
            draft.endDate = localDay(event.end)
        } else {
            draft.startDate = event.start
            draft.endDate = event.end
        }
        let controller = EKEventEditViewController()
        controller.eventStore = store
        controller.event = draft
        controller.editViewDelegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: EKEventEditViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    private func localDay(_ date: Date) -> Date {
        var source = Calendar(identifier: .gregorian)
        source.timeZone = TimeZone(identifier: event.timezone) ?? .current
        let day = source.dateComponents([.year, .month, .day], from: date)
        var local = Calendar(identifier: .gregorian)
        local.timeZone = .current
        return local.date(from: day) ?? date
    }

    // EventKitUI 的代理协议没有标注 actor，实际总在主线程回调：只在主线程上遵从它（Swift 6.2 的隔离遵从），别处拿不到这份遵从。
    @MainActor
    final class Coordinator: NSObject, @MainActor EKEventEditViewDelegate {
        let onFinish: (Bool) -> Void

        init(onFinish: @escaping (Bool) -> Void) {
            self.onFinish = onFinish
        }

        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
            onFinish(action == .saved)
        }
    }
}
#endif
