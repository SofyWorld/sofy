import Foundation
import SofyCore
import SofyWire

extension SofyConnection where Incoming == ServerMessage {
    /// 调试构建默认连本机的 `pnpm dev:api`，发布构建连 Info.plist 里的 `SofyAPIBaseURL`。
    /// 启动参数 `-api <地址>` 指定别的，`-offline` 只跑本地模拟。
    static func fromLaunchArguments() -> RealityConnection? {
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-offline") { return nil }
        if let index = arguments.firstIndex(of: "-api"), index + 1 < arguments.count,
           let url = URL(string: arguments[index + 1]) {
            return RealityConnection(baseURL: url, deviceTools: DeviceTools.supported)
        }
        #if DEBUG
        return RealityConnection(baseURL: URL(string: "http://127.0.0.1:8795")!, deviceTools: DeviceTools.supported)
        #else
        // 测试包和正式包连打包时写进 Info.plist 的地址；没写就是离线模式。
        guard let configured = Bundle.main.object(forInfoDictionaryKey: "SofyAPIBaseURL") as? String,
              !configured.isEmpty, let url = URL(string: configured) else { return nil }
        return RealityConnection(baseURL: url, deviceTools: DeviceTools.supported)
        #endif
    }
}
