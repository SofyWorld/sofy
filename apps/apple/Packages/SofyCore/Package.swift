// swift-tools-version: 6.2
// 首页的数据和逻辑（从 App 的 Stores/、Network/ 拆出来）：各个 store、和后端的连接、账号，对话流的模型和规则。
// 只靠 Foundation（加上 Observation、Security 存钥匙串、CoreGraphics 存待发的照片），不 import SwiftUI、UIKit：
// 要翻译的字、系统能力（推送、语音、小组件、实时活动、钱包）由 App 通过注入点接进来（HomeStores.Outside）。
// 测试：swift test --package-path apps/apple/Packages/SofyCore（Xcode 里的 SofyTests 方案也会跑）。
import PackageDescription

let package = Package(
    name: "SofyCore",
    platforms: [.iOS(.v18), .macOS(.v26)],
    products: [
        .library(name: "SofyCore", targets: ["SofyCore"]),
    ],
    dependencies: [
        .package(path: "../SofyWire"),
        .package(path: "../SofyLog"),
    ],
    targets: [
        .target(name: "SofyCore", dependencies: ["SofyWire", "SofyLog"]),
        .testTarget(name: "SofyCoreTests", dependencies: ["SofyCore"]),
    ]
)
