// swift-tools-version: 6.2
// 和后端之间传的消息（从 App 里拆出来）：类型由 pnpm gen 从 packages/protocol/schema 生成，加上生成不了的几处手写解法。
// 只靠 Foundation（hello 里报包从哪来要 StoreKit），不碰界面；App、Mac 版、测试都从这里拿。
// 样本对照测试：swift test --package-path apps/apple/Packages/SofyWire（Xcode 里的 SofyTests 方案也会跑）。
import PackageDescription

let package = Package(
    name: "SofyWire",
    platforms: [.iOS(.v18), .macOS(.v26)],
    products: [
        .library(name: "SofyWire", targets: ["SofyWire"]),
    ],
    targets: [
        .target(name: "SofyWire"),
        .testTarget(name: "SofyWireTests", dependencies: ["SofyWire"]),
    ]
)
