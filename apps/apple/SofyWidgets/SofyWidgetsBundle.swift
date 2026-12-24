import SwiftUI
import WidgetKit

@main
struct SofyWidgetsBundle: WidgetBundle {
    var body: some Widget {
        // 只有一块：Sofy 此刻的建议。「在看的数」「Sofy」两种 并进来了，原来放了的会在桌面上变空，删掉再加这块就行。
        NowWidget()
        SofyLiveActivity()
        // 操作按钮上的「交给 Sofy」：她在看、回了什么，显示在灵动岛上（Sofy/Handoff）。
        ScreenLiveActivity()
    }
}
