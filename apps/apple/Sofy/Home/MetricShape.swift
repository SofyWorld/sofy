import SwiftUI
import SofyWire

// MARK: 形状

/// 一块数画成什么形状：只看数据报出的信息，按约定的规则挑（InfoForm），不看是哪个数。
/// 部分和整体（睡眠分期）、进度（今天的步数）、范围（心率）、起伏线（体重）、打卡（运动）、起伏柱（别的）。
typealias MetricShape = InfoFigure

extension InfoFigure {
    static func of(_ metric: WireMetric) -> InfoFigure { InfoForm.figure(InfoFacets(metric: metric)) }
}
