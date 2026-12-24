import SwiftUI
import SofyWire

// MARK: 标签

/// 系统的分段切换（iOS 26 上自带液态玻璃）。原来的宋体标签加下划线换成 iOS 原生的切换。
/// 字还是宋体：系统分段切换的字体只能经 UIKit 的外观设，
/// 在第一次建这个视图前设好。App 里只有这一处分段切换，设全局外观不影响别处。
struct TabStrip: View {
    @Binding var selection: MainDrawer.Tab

    init(selection: Binding<MainDrawer.Tab>) {
        _selection = selection
        Self.useSerifTitles
    }

    private static let useSerifTitles: Void = {
        #if os(iOS)
        let appearance = UISegmentedControl.appearance()
        // 拉丁字母的词比两个汉字宽得多，小一号。
        let latin = !["zh", "ja", "ko"].contains(Locale.current.language.languageCode?.identifier ?? "")
        let serif = UIFont.sofySerif(latin ? 14 : 16)
        appearance.setTitleTextAttributes([.font: serif, .foregroundColor: UIColor(Color.faint)], for: .normal)
        appearance.setTitleTextAttributes([.font: serif, .foregroundColor: UIColor(Color.ink)], for: .selected)
        // 中文每段两个字，别的语言（「A largo plazo」「Herramientas」）放不下时字往小里收，不截成「…」。
        let label = UILabel.appearance(whenContainedInInstancesOf: [UISegmentedControl.self])
        label.adjustsFontSizeToFitWidth = true
        label.minimumScaleFactor = 0.6
        #endif
    }()

    var body: some View {
        Picker("分类", selection: $selection.animation(Motion.quick)) {
            ForEach(MainDrawer.Tab.allCases, id: \.self) { tab in
                Text(tab.title).tag(tab)
            }
        }
        .pickerStyle(.segmented)
        .controlSize(.large)
        #if os(macOS)
        // Mac 的分段切换选中那段默认是系统蓝，Sofy 只用黑白灰；前面也不摆「分类」两个字（iPhone 上本来就不显示）。
        .tint(Color.mute)
        .labelsHidden()
        #endif
        .haptic(.select, trigger: selection)
    }
}
