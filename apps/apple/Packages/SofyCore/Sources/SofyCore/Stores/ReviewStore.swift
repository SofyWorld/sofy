import Foundation
import Observation
import SofyWire

/// 回顾：做到的一段。一页一枚成就，右边竖时间轴一个点一页。
/// 成就是回顾的数据，四种（做完、攒到、坚持、第一次）；后端还没有成就数据，先由长期里他结束的事生成「做完」。
/// 一件事一周最多一枚，没做成、放弃的不发，所以只认做成结束的（LongTermStore.finished），删掉的不算。
@MainActor
@Observable
public final class ReviewStore {
    @ObservationIgnored private let long: LongTermStore

    public init(long: LongTermStore) {
        self.long = long
    }

    /// 成就，新的在前（时间轴从上往下是从新到旧）。
    public var achievements: [Achievement] {
        long.finished.map { Achievement(kind: .finished, goal: $0.goal, at: $0.at) }.sorted { $0.at > $1.at }
    }

    /// 每枚成就的卡。
    public var cards: [ThingCard] { achievements.map(ThingCard.init(achievement:)).filter { $0.face != nil } }

    /// 一枚成就的相关卡片：同一个话题里还在追的事。
    public func related(to card: ThingCard) -> [ThingCard] { long.related(to: card) }
}
