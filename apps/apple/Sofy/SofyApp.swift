import SwiftUI
import os
import SofyLog

private let appLog = Logger.sofy("app")

@main
struct SofyApp: App {
    @UIApplicationDelegateAdaptor(SofyAppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            root
        }
    }

    @ViewBuilder
    private var root: some View {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if let index = arguments.firstIndex(of: "-exportIcon"), index + 1 < arguments.count {
            let written = appLog.attempt("export app icon") { try SofyIcon.pngData()?.write(to: URL(fileURLWithPath: arguments[index + 1])) } != nil
            Text(written ? "图标已导出" : "图标导出失败")
        } else if let index = arguments.firstIndex(of: "-shapeLab") {
            SofyShapeLab(mode: arguments.dropFirst(index + 1).first.flatMap(SofyShapeLab.Mode.init) ?? .rows)
        } else if let index = arguments.firstIndex(of: "-faceLab"), index + 3 < arguments.count {
            FaceLab(samples: URL(fileURLWithPath: arguments[index + 1]), composed: URL(fileURLWithPath: arguments[index + 2]), folder: URL(fileURLWithPath: arguments[index + 3]))
        } else if let index = arguments.firstIndex(of: "-reportLab"), index + 1 < arguments.count {
            let rest = Array(arguments.dropFirst(index + 2).prefix { !$0.hasPrefix("-") })
            ReportLab(folder: URL(fileURLWithPath: arguments[index + 1]), old: rest.first == "old", screen: rest.dropFirst().first.flatMap(Int.init) ?? 0)
        } else if arguments.contains("-screenActivityLab") {
            ScreenActivityLab()
        } else if arguments.contains("-avatarLab") {
            ClayAvatarLab()
        } else if arguments.contains("-roomLab") {
            SofyRoomLab()
        } else if let index = arguments.firstIndex(of: "-clayExport"), index + 1 < arguments.count {
            let rest = arguments.dropFirst(index + 2).prefix { !$0.hasPrefix("-") }
            ClayExport(folder: URL(fileURLWithPath: arguments[index + 1]),
                       specFile: rest.first { Double($0) == nil }.map { URL(fileURLWithPath: $0) },
                       size: rest.compactMap(Double.init).first.map { CGFloat($0) } ?? 120)
        } else if arguments.contains("-clayLab") {
            ClayLab()
        } else if let index = arguments.firstIndex(of: "-cardLab") {
            CardLab(server: arguments.dropFirst(index + 1).first.flatMap { $0.hasPrefix("-") ? nil : $0 })
        } else {
            GatedRoot()
        }
        #else
        GatedRoot()
        #endif
    }
}
