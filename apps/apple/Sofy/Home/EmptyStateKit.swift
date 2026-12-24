import SwiftUI
import SofyCore

/// 页面空着时的样子（现在只剩记忆页用），一个组件，各页只喂自己的内容
///
/// 新用户第一次点开一页，只想知道三件事，空态就按这个顺序回答，不多说：
/// 1. 这页替我做什么：一句宋体大字，照 hub v2 的定义写成人话。
/// 2. 以后这里长什么样：一小幅样例，用这页真会出现的卡和行拼出来，上面坐一件这页的黏土物件。看一眼就懂，不用文字解释。
/// 3. 现在做哪一步能让它不空：一两个按钮，按下去一定落到能把这页填起来的地方。
///    跟 Sofy 说的，收起主控台、打开对话、输入框里写好开头、键盘弹起，不替他发；回来时这页已经按他说的长出来了。
///    要连、要配的，在主控台里直接推进那一页。
/// 第 2 句灰字只讲怎么填进来，不把大字再说一遍。
struct HubEmptyState<Sample: View>: View {
    let headline: String
    let line: String
    var actions: [EmptyAction] = []
    @ViewBuilder var sample: Sample

    var body: some View {
        VStack(spacing: 0) {
            sample
                .frame(height: 216)
                .frame(maxWidth: .infinity)
            Text(headline)
                .sofyText(.pageTitle)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, Space.card)
                .accessibilityAddTraits(.isHeader)
            Text(line)
                .font(.body15)
                .lineSpacing(5)
                .foregroundStyle(Color.ink2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, Space.row)
            if !actions.isEmpty {
                VStack(spacing: Space.inline) {
                    ForEach(actions) { action in
                        CardButton(title: action.title, symbol: action.symbol, primary: action.primary, size: .large, action: action.run)
                    }
                }
                .frame(maxWidth: 300)
                .padding(.top, Space.card + Space.inline)
            }
        }
        .padding(.horizontal, Space.row)
        .frame(maxWidth: .infinity)
        .padding(.top, Space.row)
        .padding(.bottom, Space.group)
    }
}

// MARK: 记忆

/// 记忆：Sofy 对他的全部了解，他能看、能改、能删。样例是一张「关于你」的清单；物件是一叠照片。
/// 聊过了只是还没整理：不说"一无所知"，告诉他一会儿就出现，不给按钮。
struct MemoryEmpty: View {
    var settling = false
    let onStart: (String) -> Void

    var body: some View {
        HubEmptyState(
            headline: String(localized: "我对你的了解，都摊开在这里"),
            line: settling
                ? String(localized: "刚才聊的还在整理，过一会儿就出现在这儿。哪条不对，点开就能改、能删。")
                : String(localized: "你是什么样的人、在意什么、喜欢怎么来，都记在这儿，你随时能改、能删。"),
            actions: settling ? [] : [
                EmptyAction(title: String(localized: "先跟 Sofy 说说你"), primary: true) {
                    onStart(String(localized: "先介绍一下我自己："))
                },
            ]
        ) {
            ZStack {
                StageSticker(order: 0, angle: 3) {
                    SampleList(rows: [
                        (nil, String(localized: "不吃香菜，咖啡不加糖")),
                        (nil, String(localized: "养了只猫叫年糕")),
                        (nil, String(localized: "回答先给结论")),
                    ])
                    .frame(width: 252)
                }
                .offset(x: -12, y: 24)
                StageSticker(order: 1, angle: -8) {
                    ClayObjectView(object: .photos, size: 92)
                }
                .offset(x: 104, y: -66)
            }
        }
    }
}

// MARK: 样例

/// 样例里的一张清单卡：和主控台真的清单卡同一个底、同一种行，只是不能点。
private struct SampleList: View {
    let rows: [(time: String?, text: String)]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                SofyRow(text: row.text, time: row.time)
                    .overlay(alignment: .top) {
                        if index > 0 { Hairline().padding(.horizontal, Space.card) }
                    }
            }
        }
        .padding(.vertical, Space.pair)
        .background { CardBackground() }
    }
}

#Preview("记忆空态") {
    ScrollView {
        VStack(spacing: Space.group) {
            MemoryEmpty(onStart: { _ in })
        }
        .padding(PageLayout.margin)
    }
    .background(Color.canvas)
}

// 线上主控台今天、长期两页的空态（从 HubEmptyStates 恢复：新框架的今天、长期空着时照旧用它们）。

// MARK: 近期

/// 近期：打开 App 那一刻该知道的。不只是日程：Sofy 自己留意到的事（他等的东西有了动静、昨晚睡少了、明早有事该早点睡）也排在这里。
/// 样例照这页真会出现的样子画，但内容是 Sofy 主动递来的，不是一串约会。
/// 按钮：跟 Sofy 说说最近在忙什么，Sofy 记成提醒、日程和要盯的事，回来就排在这页。
struct NowEmpty: View {
    let onStart: (String) -> Void

    /// 样例色场上的钟点：今晚 23:00，照手机的 12/24 小时制写。
    private static var bedtime: String {
        let date = Calendar.current.date(bySettingHour: 23, minute: 0, second: 0, of: .now) ?? .now
        return date.formatted(date: .omitted, time: .shortened)
    }

    var body: some View {
        HubEmptyState(
            headline: String(localized: "要紧的事，我先替你留意"),
            line: String(localized: "关于你今天最重要的信息，最近在意的事"),
            actions: [
                EmptyAction(title: String(localized: "说说最近在忙什么"), primary: true) {
                    onStart(String(localized: "最近我在忙："))
                },
            ]
        ) {
            ZStack {
                StageSticker(order: 0, angle: 3) {
                    SampleList(rows: [
                        (String(localized: "刚刚", comment: "近期空态样例里一行左边的时间：刚才"), String(localized: "你等的那双鞋降价了")),
                        (String(localized: "昨晚", comment: "近期空态样例里一行左边的时间：昨天晚上"), String(localized: "比平常少睡了 2 小时")),
                    ])
                    .frame(width: 236)
                }
                .offset(x: 26, y: 62)
                StageSticker(order: 1, angle: -4) {
                    SampleField(tone: .rest,
                                eyebrow: String(localized: "明早 9 点有面试"),
                                number: Self.bedtime,
                                title: String(localized: "该睡了"))
                }
                .offset(x: -24, y: -44)
                StageSticker(order: 2, angle: 8) {
                    ClayObjectView(object: .moon, size: 78)
                }
                .offset(x: 118, y: -86)
            }
        }
    }
}

// MARK: 长期

/// 长期：一段很长时间都要跟踪的，计划写进度，在看的数（手表的睡眠、步数）带走势。
/// 样例是一行计划和一块睡眠方块；物件是一盆慢慢长的植物。
/// 按钮：定一件想坚持的事（去对话），连上手表（在主控台里推进健康数据那页，连上后睡眠步数就摆在这页）。
struct LongEmpty: View {
    let stores: HomeStores
    let onStart: (String) -> Void
    @State private var showsWatch = false

    var body: some View {
        HubEmptyState(
            headline: String(localized: "长期的计划和数据，都在这里"),
            line: String(localized: "想坚持的习惯、备考的目标、你的健康等"),
            actions: [
                EmptyAction(title: String(localized: "定一个长期计划"), primary: true) {
                    onStart(String(localized: "我想长期坚持一件事，帮我跟进："))
                },
                EmptyAction(title: String(localized: "连接手表")) {
                    stores.toolkit.requestConnectors()
                    showsWatch = true
                },
            ]
        ) {
            ZStack {
                StageSticker(order: 0, angle: -3) {
                    SampleList(rows: [(nil, String(localized: "雅思口语 6.5，还有 45 天"))])
                        .frame(width: 250)
                }
                .offset(x: -14, y: 62)
                StageSticker(order: 1, angle: 4) {
                    SampleBars(tone: .rest, value: 7.5.formatted(), unit: String(localized: "小时", comment: "长期空态样例：睡眠时长的单位（7.5 小时）"),
                               name: String(localized: "睡眠", comment: "长期空态样例：一块睡眠数据的名字"))
                }
                .offset(x: -40, y: -32)
                StageSticker(order: 2, angle: -6) {
                    ClayObjectView(object: .plant, size: 96)
                }
                .offset(x: 86, y: -40)
            }
        }
        .navigationDestination(isPresented: $showsWatch) {
            if let health = stores.toolkit.connectors?.first(where: { $0.pairsDevice }) {
                HealthConnectorPage(connector: health)
            } else {
                SofyWorking().padding(PageLayout.margin).task { stores.toolkit.requestConnectors() }
            }
        }
    }
}


/// 样例里最要紧的那件：近期最前面那块色场，眉上写还有多久，大数是钟点，旁边宋体写事。
private struct SampleField: View {
    let tone: TaskTone
    let eyebrow: String
    let number: String
    let title: String

    var body: some View {
        VStack(alignment: .leading, spacing: Space.inline) {
            Text(eyebrow)
                .font(.small14.weight(.semibold))
                .foregroundStyle(tone.onField.opacity(0.8))
            HStack(alignment: .lastTextBaseline, spacing: Space.row) {
                Text(number)
                    .font(.sampleNumber)
                    .foregroundStyle(tone.onField)
                    .fixedSize()
                Text(title)
                    .font(.sampleTitle)
                    .foregroundStyle(tone.onField)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .padding(Space.card)
        .frame(width: 252, alignment: .leading)
        .background(tone.field, in: .rect(cornerRadius: Radius.tileLarge, style: .continuous))
        .shadow(color: tone.color.opacity(0.32), radius: 16, y: 10)
    }
}

/// 样例里一块在看的数：一周七根柱子，最后一根（昨晚）用这类的颜色，下面是大数和名字。
private struct SampleBars: View {
    let tone: TaskTone
    let value: String
    let unit: String
    let name: String
    private let heights: [CGFloat] = [0.55, 0.8, 0.62, 0.9, 0.48, 0.72, 0.86]

    var body: some View {
        VStack(alignment: .leading, spacing: Space.inline) {
            HStack(alignment: .bottom, spacing: 6) {
                ForEach(Array(heights.enumerated()), id: \.offset) { index, height in
                    Capsule()
                        .fill(index == heights.count - 1 ? AnyShapeStyle(tone.color) : AnyShapeStyle(tone.color.opacity(0.16)))
                        .frame(width: 10, height: 52 * height)
                }
            }
            .frame(height: 52, alignment: .bottom)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.sampleValue).foregroundStyle(Color.ink)
                Text(unit).font(.small14.weight(.semibold)).foregroundStyle(Color.ink)
            }
            Text(name).font(.small14.weight(.semibold)).foregroundStyle(Color.mute)
        }
        .padding(Space.row + Space.pair)
        .frame(width: 140, alignment: .leading)
        .background { CardBackground(cornerRadius: Radius.tile) }
    }
}

