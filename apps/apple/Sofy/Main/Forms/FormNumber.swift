import Foundation

/// 卡上图表的数怎么写：同一张图上的数用同一套写法
/// 这组数本身全是整数、或者跨度不小于 10，就都取整；只有跨度小又带小数的（体重、睡眠几小时）写一位小数，整张图一样。
/// 千位照用户的语言加分隔（「5,289」），不缩写成「万」「K」：缩写只在过万时生效，同一列里就会一半缩一半不缩。
struct ChartNumber {
    let digits: Int

    init(_ values: [Double]) {
        let finite = values.filter(\.isFinite)
        let span = (finite.max() ?? 0) - (finite.min() ?? 0)
        let whole = finite.allSatisfy { $0 == $0.rounded() }
        digits = whole || span >= 10 ? 0 : 1
    }

    func text(_ value: Double) -> String {
        value.formatted(.number.grouping(.automatic).precision(.fractionLength(digits)))
    }
}
