import Foundation
import os
import SofyLog
import SofyWire

private let metricLog = Logger.sofy("long")

// 长期里在看的数：一个数一张卡（原来几个数并成一张「身体状况」，上面只有几行数）。
// 后端按数据的形状给每个数挑了图表样子（apps/api/src/domains/shelf/cards/long-envelope.ts，71d89e0），信封并在 compose.layout 里：
// 今天还在涨的累计数 1.1.1、有目标往上长 1.1.3、做没做 1.7.3、能拆成几部分 1.5.1、一段时间的走势 1.3.1。
// 读得出信封就照卡片库那个样子画（和对话、今天里同一套 CardForm），点开的详情头部画的是同一张卡（同一个 face），方块和点开是同一张图；
// 读不出（老后端、点太少、字放不下、信封写坏了）就是原来的画法：一个数加这块数的名字。

extension ThingCard {
    /// 一个在看的数的卡。来源还是 tracked（只装这一个数），点开的详情照旧列这个数；卡面在这里算好存下（resolvedFace），不走对话卡的那套解析。
    public init(metric: WireMetric, connected: Bool = true, lastSyncAt: Date? = nil) {
        self.init(id: "metric-\(metric.id)", title: metric.title, topic: ThingTopic(metric: metric), middle: .metrics([metric]),
                  corner: .object(metric.object), quote: metric.line,
                  source: .tracked(WireTracked(connected: connected, lastSyncAt: lastSyncAt, metrics: [metric])))
        resolvedFace = .some(Self.face(metric: metric, ground: ground))
    }

    /// 后端排好的这一块的样子（compose.layout）里的样子信封；没有、读不出、字段不齐都是 nil。
    static func envelope(_ metric: WireMetric) -> CardFormEnvelope? {
        guard let data = metric.composeData else { return nil }
        // composeData 是 SofyWire 从 compose.layout 原样转存的 JSON，读不出只可能是那边存坏了：记一行，退回原来的画法。
        guard let layout = metricLog.attempt("read metric layout", { try JSONDecoder().decode(JSONValue.self, from: data) }) else { return nil }
        return CardFormEnvelope.decode(layout)
    }

    /// 大数后面的单位：long-envelope.ts 的标题只写数，单位在 data 里；卡片库的样张大数后面都带单位（8,200 步、64 %）。
    /// 1.1.3 的大数是走到了几成，单位是 %。标题自己写了单位的照它。
    static func titled(_ envelope: CardFormEnvelope, name: String) -> ThingFace.Title {
        guard let title = envelope.title else { return .words(name) }
        guard case .figure(let eyebrow, let value, nil) = title else { return title }
        let unit: String? = switch envelope.form.body {
        case .progress: "%"
        case .spark(let spark): spark.unit
        case .line(let line): line.unit
        default: nil
        }
        return .figure(eyebrow: eyebrow, value: value, unit: unit?.trimmed.nonEmpty)
    }

    static func face(metric: WireMetric, ground: ThingGround) -> ThingFace {
        let why = ThingFace.why(metric.line, besideButton: false)
        if let envelope = envelope(metric) {
            // 后端说不贴就不贴；说了贴哪件、或者没说，贴这个数自己的物件。
            let corner: ThingFace.Corner = switch envelope.corner {
            case .sticker(let name)?: .sticker(name ?? metric.object)
            case CardFormEnvelope.Corner.none?: .none
            case nil: .sticker(metric.object)
            }
            return ThingFace(ground: envelope.ground, title: titled(envelope, name: metric.title), why: envelope.label.map(ThingFace.Why.said) ?? why,
                             corner: corner, form: envelope.form)
        }
        // 原来的画法：这块数的名字在上面，最新一天的数做大数；还没有数的（刚说要看、手表还没同步）只写名字。物件当内容，右下角空着。
        let title: ThingFace.Title = if let latest = metric.latest {
            .figure(eyebrow: metric.title, value: latest.formatted(.number.precision(.fractionLength(0...1))), unit: metric.unitLabel?.trimmed.nonEmpty)
        } else {
            .words(metric.title)
        }
        return ThingFace(ground: .color(ground), title: title, content: [.object(metric.object)], why: why, corner: .none)
    }
}

extension ThingTopic {
    /// 在看的数归哪个文件夹：手表、手机的健康数据归健康；他自己报的数（c_ 开头）按名字认，记钱的归理财，认不出按它的类型色。
    init(metric: WireMetric) {
        guard metric.unit == .custom else {
            self = .health
            return
        }
        let unit = metric.unitLabel ?? ""
        if unit.contains("元") || unit.contains("¥") || unit.contains("$") {
            self = .money
            return
        }
        let guessed = ThingTopic.guess(metric.title, metric.unitLabel)
        guard guessed == .other else {
            self = guessed
            return
        }
        switch metric.toneName {
        case "study": self = .study
        case "sport", "rest": self = .health
        case "life": self = .life
        default: self = .other
        }
    }
}
