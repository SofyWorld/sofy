import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 长期里一个数一张卡：compose.layout 里有后端按数据形状挑的样子信封（long-envelope.ts）就照卡片库的样子画，读不出退回原来的画法。
struct MetricCardTests {
    private func metric(layout: String?) throws -> WireMetric {
        let compose = layout.map { #","compose":{"layout":\#($0),"at":"2026-11-08T10:00:00.000Z"}"# } ?? ""
        let json = #"{"id":"sleep","title":"睡眠","unit":"minutes","kind":"session","latest":378,"latestDay":"2026-11-08","line":"比平常少50分钟","days":[]\#(compose)}"#
        return try JSONDecoder().decode(WireMetric.self, from: Data(json.utf8))
    }

    private let lineLayout = #"{"size":"square","blocks":[],"form":"1.3.1","background":"white","title":{"style":"big","lead":"睡眠","text":"6.3"},"label":"比平常少50分钟","corner":{"type":"none"},"data":{"value":6.3,"unit":"小时","series":[7.2,7.4,7,6.8,7.3,7.1,6.3],"seriesEnd":"2026-11-08"}}"#

    @Test func aMetricWithAnEnvelopeUsesThatForm() throws {
        let face = try #require(ThingCard(metric: try metric(layout: lineLayout)).face)
        #expect(face.form?.id == "1.3.1")
        guard case .line(let line)? = face.form?.body else {
            Issue.record("1.3.1 should draw a line")
            return
        }
        #expect(line.series.last == 6.3)
        #expect(line.unit == "小时")
        #expect(face.ground == .color(.paper))
        // 单位在 data 里，补到大数后面（和卡片库一样）。
        #expect(face.title == .figure(eyebrow: "睡眠", value: "6.3", unit: "小时"))
        #expect(face.why == "比平常少50分钟")
        // 后端说不贴。
        #expect(face.corner == .none)
    }

    @Test func eachShapeOfDataPicksItsForm() throws {
        let envelopes = [
            ("1.1.1", #"{"form":"1.1.1","title":{"style":"big","lead":"步数","text":"6,700"},"data":{"value":6700,"unit":"步","series":[0,300,1500,2100,2300,2650,6700],"seriesStart":"00:00","seriesStep":"1 小时"}}"#),
            ("1.1.3", #"{"form":"1.1.3","background":"black","title":{"style":"big","lead":"存钱","text":"40"},"data":{"current":12000,"target":30000,"format":"integer","unit":"元","remainingLead":"还差","remainingText":"18000","paceText":"还差1.8万元"}}"#),
            ("1.7.3", #"{"form":"1.7.3","title":{"style":"big","lead":"连着","text":"7"},"data":{"streak":7,"history":[true,false,true],"doneToday":true,"pendingLabel":"今天还没做","doneLabel":"今天做到了"}}"#),
            ("1.5.1", #"{"form":"1.5.1","title":{"style":"small","text":"花销"},"data":{"totalText":"186元","segments":[{"label":"吃饭","share":51,"valueText":"96元"},{"label":"交通","share":49,"valueText":"90元"}]}}"#),
        ]
        for (id, layout) in envelopes {
            #expect(ThingCard(metric: try metric(layout: layout)).face?.form?.id == id, "\(id)")
        }
    }

    @Test func aBrokenOrMissingEnvelopeFallsBackToTheNumber() throws {
        // 1.3.1 少了 series：不是这种样子，退回原来的画法。
        let broken = #"{"size":"square","blocks":[],"form":"1.3.1","background":"white","title":{"style":"big","lead":"睡眠","text":"6.3"},"data":{"unit":"小时"}}"#
        for layout in [broken, #"{"size":"square","blocks":[]}"#, #"{"form":"9.9.9","data":{}}"#, nil] {
            let face = try #require(ThingCard(metric: try metric(layout: layout)).face)
            #expect(face.form == nil)
            #expect(face.title == .figure(eyebrow: "睡眠", value: "378", unit: nil))
            #expect(face.why == "比平常少50分钟")
        }
    }

    @Test func aMetricWithNoNumberYetShowsItsName() throws {
        let metric = try JSONDecoder().decode(WireMetric.self, from: Data(#"{"id":"steps","title":"步数","days":[]}"#.utf8))
        let face = try #require(ThingCard(metric: metric).face)
        #expect(face.title == .words("步数"))
        #expect(face.form == nil)
    }
}
