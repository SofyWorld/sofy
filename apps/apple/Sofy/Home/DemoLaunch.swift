import Foundation
import SofyCore
import SofyWire

/// 截图、演示用的启动参数里，iPhone 首页和 Mac 主窗口共用的那几样（Mac 商店截图）。
@MainActor
enum DemoLaunch {
    /// -demoReview：摆上几件结束了的事，回顾页有东西可看；常和 -demoHub review 一起用。商店截图也用它（packages/appstore 的 review 那屏），字进字表、各语言按当地换。
    static func loadFinished(into stores: HomeStores) {
        // 演示数据的入口（LongTermStore.loadDemoFinished）只在调试版有；Release 里这里什么都不做。
        // 以前没包住，Release 编译找不到它，报成「类型检查超时」。
        #if DEBUG
        let day: TimeInterval = 86_400
        let exam = LongTermStore.FinishedGoal(goal: WireGoal(id: "demo-n3",
                                               title: String(localized: "demo.review.exam.title", defaultValue: "日语 N3 过了", comment: "演示：回顾页一件做成的事的标题（一场语言考试过了），各语言换成当地常考的"),
                                               level: String(localized: "demo.review.exam.level", defaultValue: "142 / 180，比线高 47 分", comment: "演示：上面那场考试的成绩，比及格线高多少"),
                                               status: "done"), at: Date.now.addingTimeInterval(-2 * day))
        let sleep = LongTermStore.FinishedGoal(goal: WireGoal(id: "demo-sleep",
                                                title: String(localized: "demo.review.sleep.title", defaultValue: "连着 30 天 12 点前睡", comment: "演示：回顾页一件做成的事的标题（连着 30 天半夜 12 点以前睡）"),
                                                level: String(localized: "demo.review.sleep.level", defaultValue: "第一次连着一个月早睡", comment: "演示：上面那件事的一句说明"),
                                                status: "done"), at: Date.now.addingTimeInterval(-9 * day))
        let save = LongTermStore.FinishedGoal(goal: WireGoal(id: "demo-save",
                                               title: String(localized: "demo.review.save.title", defaultValue: "存够一万", comment: "演示：回顾页一件做成的事的标题（存够一笔钱，各语言换成当地说得通的整数）"),
                                               level: String(localized: "demo.review.save.level", defaultValue: "比计划早了两周", comment: "演示：上面那件事的一句说明"),
                                               status: "done"), at: Date.now.addingTimeInterval(-20 * day))
        stores.long.loadDemoFinished([exam, sleep, save])
        #endif
    }

    /// -demoHub today|long|review：一打开停在主控台的哪一段（没给就是 nil）。
    static var hubTab: MainDrawer.Tab? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoHub") else { return nil }
        return switch arguments.dropFirst(index + 1).first {
        case "long": .long
        case "review": .review
        default: .today
        }
    }
}
