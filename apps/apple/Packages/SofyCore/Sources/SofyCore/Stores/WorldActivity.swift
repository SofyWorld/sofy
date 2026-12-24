import Foundation

extension WorldStore {
    /// 在世界里时灵动岛和锁屏上的实时活动（App 的 LiveActivityController，Mac 上什么都不做）。正式跑用 `.live`（App 里）。
    public struct Activity {
        /// 岛上此刻的样子。
        public struct State: Sendable {
            public var mood: MoodCue
            /// 主持人说的话、发生的事，或者到了哪。
            public var headline: String
            public var symbol: String?
            public var place: String?

            public init(mood: MoodCue, headline: String, symbol: String?, place: String?) {
                self.mood = mood
                self.headline = headline
                self.symbol = symbol
                self.place = place
            }
        }

        public var start: @MainActor (_ world: World, _ state: State) -> Void
        /// alert：App 不在前台时岛自动展开一下（剧情里发生的事）。
        public var update: @MainActor (_ state: State, _ alert: Bool) -> Void
        public var end: @MainActor () -> Void

        public init(start: @escaping @MainActor (World, State) -> Void, update: @escaping @MainActor (State, Bool) -> Void,
                    end: @escaping @MainActor () -> Void) {
            self.start = start
            self.update = update
            self.end = end
        }

        /// 测试、离屏用：什么都不做。
        public static var none: Activity { Activity(start: { _, _ in }, update: { _, _ in }, end: {}) }
    }
}
