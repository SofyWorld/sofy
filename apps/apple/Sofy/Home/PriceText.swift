import SwiftUI

/// 一处价格：有就写出来；还在等 App Store（本机也没存过）摆一道和字一样高的纸面骨架，不写「—」也不转圈；取不到写「—」。
struct PriceText: View {
    let price: String?
    let loading: Bool

    var body: some View {
        if let price {
            Text(verbatim: price)
        } else if loading {
            PaperSkeleton(lines: 1)
                .frame(width: 64)
        } else {
            Text(verbatim: "—")
        }
    }
}
