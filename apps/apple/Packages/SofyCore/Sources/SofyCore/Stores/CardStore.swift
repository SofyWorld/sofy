import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let cardLog = Logger.sofy("cards")

/// 卡的详情报告，和他对卡的动作（点开、收起、好看不好看、加进日历），对话和抽屉里的卡共用。
/// 收起卡要让对话里那张过期，所以接着 chat。
/// 原来的 HubStore 拆开：摆着的卡和提醒归 TodayStore，在追的事和在看的数归 LongTermStore，成就归 ReviewStore；
/// 近期的各期（早晚编一期）随近期页一起撤掉，这里只剩卡本身的事。
@MainActor
@Observable
public final class CardStore {
    /// 点开过的卡的详情报告，按卡的 key（card_report 每次是到目前为止的全文）。
    public var cardReports: [String: WireCardReport] = [:]

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let chat: ChatStore
    @ObservationIgnored private let services: StoreServices
    @ObservationIgnored private let motion: StoreMotion
    /// 点开、划走这种隐式的反应，一张卡只报一次。
    @ObservationIgnored private var reportedPageSignals: Set<String> = []
    /// 报过放不了的视频的卡：一张卡这次打开 App 只报一次。
    @ObservationIgnored private var reportedGoneMedia: Set<String> = []
    /// 上次交给 Sofy 的小组件观看记录：没变就不再发。
    @ObservationIgnored private var sentAttention: [WireCardAttention]?

    public init(connection: ConnectionController, chat: ChatStore, services: StoreServices, motion: StoreMotion) {
        self.connection = connection
        self.chat = chat
        self.services = services
        self.motion = motion
    }

    // MARK: 给界面看的

    /// 交给卡片界面的拿报告、要报告（环境值 cardReports）。在界面的 body 里读 cardReports，报告来了界面跟着换。
    public var reportAccess: CardReports {
        CardReports(report: { [weak self] key in self?.cardReports[key] }, read: { [weak self] key in self?.readCard(key) })
    }

    // MARK: 去取

    /// 要一张卡的报告：正在写的不再要；写完的、没写成的再要一次（服务端写好了直接回，卡改过就重写）。
    public func readCard(_ key: String) {
        if let report = cardReports[key], !report.done { return }
        connection.post(.readCard(key: key))
    }

    // MARK: 他对卡的动作

    /// 他对 Sofy 排的一张卡的反应，交给后端调他的模板架。点开、划走这种隐式的，一张卡只报一次。
    public func pageSignal(_ itemId: String, _ signal: PageSignal, distilled: JSONValue?) {
        guard connection.isLive else { return }
        if signal == .open || signal == .dismiss {
            guard !reportedPageSignals.contains("\(itemId)|\(signal.rawValue)") else { return }
            reportedPageSignals.insert("\(itemId)|\(signal.rawValue)")
        }
        if signal == .like || signal == .dislike { motion.feel(.tap) }
        connection.post(.pageSignal(itemId: itemId, signal: signal.rawValue, distilled: distilled))
    }

    /// 他在近期里收起一张卡：先从这台手机上拿掉，再告诉 Sofy（她记下来，当天不再出、以后少给这类）。
    /// 不给撤销：收起要先拖开再点一下「收起」，点了就是他确认过了。
    public func dismissCard(_ key: String) {
        motion.feel(.tap)
        chat.expireCards(key: key)
        connection.post(.dismissCard(key: key))
    }

    /// 卡上的视频连备选都放不了（手机上问到 B 站下架、不存在）：报上这张卡和放不了的那几个，
    /// Sofy 以后不再挑它们，并给这张卡重找、重套（media_gone）。一张卡只报一次。
    public func mediaGone(key: String, ids: [String]) {
        guard !ids.isEmpty, !reportedGoneMedia.contains(key) else { return }
        reportedGoneMedia.insert(key)
        connection.post(.mediaGone(key: key, ids: Array(ids.prefix(8))))
    }

    /// 他点开一张卡：告诉 Sofy（她按这个学他对什么感兴趣）。
    public func cardOpened(_ key: String) {
        connection.post(.openCard(key: key))
    }

    /// 日程卡已经加进了手机日历，告诉后端，别的设备上的卡片也一起标成已添加。
    /// 发不出去也不要紧：日程已经在他的日历里了，只是别的设备上暂时还显示"加进日历"。
    public func eventAdded(_ itemId: String) {
        connection.post(.eventAdded(itemId: itemId))
    }

    /// 他在小组件上看了哪些卡、点没点：连上或回到前台时交给 Sofy，她排近期时看得到（card_attention）。
    public func sendWidgetAttention() {
        guard connection.isOnline else { return }
        Task {
            let (placed, cards) = await services.widgetAttention()
            guard cards != sentAttention || sentAttention == nil else { return }
            // 先记上，发着的时候又回到前台不重复发；没发出去就退回去，下次连上再交。
            let previous = sentAttention
            sentAttention = cards
            do {
                try await connection.send(.cardAttention(widget: placed, cards: cards))
            } catch {
                sentAttention = previous
                cardLog.notice("widget attention not sent: \(error.logReason, privacy: .public)")
            }
        }
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    public func applyCardReport(_ report: WireCardReport) { cardReports[report.key] = report }

    #if DEBUG
    /// -demoSnapshot：离线时点开卡直接看导出的详情。
    public func loadDemo(reports: [WireCardReport]) {
        for report in reports { cardReports[report.key] = report }
    }
    #endif

    // MARK: 换号

    /// 离开首页、换号时清掉：报告是上一个号的；这一回报过的（点开划走、小组件的观看记录）清零，换上的号要从头报。
    public func clear() {
        cardReports = [:]
        reportedPageSignals = []
        sentAttention = nil
    }
}
