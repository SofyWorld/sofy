// swift-tools-version: 6.2
// 日志和代替 try? 的几个帮手（从 App 的 Shared/Log.swift 拆出来）：App、小组件、SofyCore 都用，所以单独一个最底层的包。
// 只靠 Foundation 和 os，不碰界面。测试：swift test --package-path apps/apple/Packages/SofyLog（Xcode 里的 SofyTests 方案也会跑）。
import PackageDescription

let package = Package(
    name: "SofyLog",
    platforms: [.iOS(.v18), .macOS(.v26)],
    products: [
        .library(name: "SofyLog", targets: ["SofyLog"]),
    ],
    targets: [
        .target(name: "SofyLog"),
        .testTarget(name: "SofyLogTests", dependencies: ["SofyLog"]),
    ]
)
