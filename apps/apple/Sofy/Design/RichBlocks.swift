import SwiftUI
import SofyWire

/// 信息多、要一眼抓住的两种内容块：书（封面、评分、页数）和在追的事（倒计时、下一次）。
/// 书要看得到封面和分数，在追的事要看得到还剩几天、下一次做什么。

/// 设计系统：书卡和目标卡也守"一张卡，一个主角"——第一本书是主角（大封面、强调色的「最推荐」），
/// 其余的只用墨色；星不再是琥珀色。目标卡的倒计时上移成关键数字，时间走了多少画成进度图（CardAnatomy）。

// MARK: 书

struct BooksBlock: View {
    let books: [WireCardBlock.Book]
    var folded = true
    var onReply: (String) -> Void = { _ in }
    var onMore: () -> Void = {}

    var body: some View {
        let shown = folded ? Array(books.prefix(3)) : books
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(shown.enumerated()), id: \.offset) { index, book in
                BookRow(book: book, featured: index == 0, recommended: index == 0 && books.count > 1, folded: folded) {
                    onReply(String(localized: "就读《\(book.title)》", comment: "点了书单里「就读这本」时替他对 Sofy 说的话，中间是书名"))
                }
                .padding(.vertical, Space.row)
                .overlay(alignment: .top) { if index > 0 { Hairline() } }
            }
            if books.count > shown.count { MoreRow(text: String(localized: "全部 \(books.count) 本"), action: onMore) }
        }
    }
}

private struct BookRow: View {
    let book: WireCardBlock.Book
    /// 第一本大一号，带推荐理由。
    let featured: Bool
    let recommended: Bool
    let folded: Bool
    let onPick: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: Space.row) {
            BookCover(book: book, width: featured ? 76 : 52)
            VStack(alignment: .leading, spacing: 0) {
                if recommended {
                    Text("最推荐")
                        .font(.eyebrow)
                        .foregroundStyle(Color.accent)
                        .padding(.bottom, Space.pair)
                }
                Text(book.title)
                    .font(.sofySerif(featured ? 18 : 16, relativeTo: .headline))
                    .foregroundStyle(Color.ink)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                if let byline {
                    Text(byline)
                        .sofyText(.caption)
                        .lineLimit(1)
                        .padding(.top, Space.pair)
                }
                if book.rating != nil || book.pages != nil {
                    BookStats(book: book)
                        .padding(.top, Space.inline)
                }
                if featured, let note = book.note {
                    Text(note)
                        .font(.body15)
                        .lineSpacing(3)
                        .foregroundStyle(Color.inkSoft)
                        .lineLimit(folded ? 4 : nil)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, Space.inline)
                }
                PickButton(primary: featured, action: onPick)
                    .padding(.top, featured ? Space.row : Space.inline)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }

    private var byline: String? {
        guard let author = book.author else { return book.year.map { String(localized: "\($0) 年", comment: "书出版的年份") } }
        return book.year.map { String(localized: "\(author)，\($0) 年", comment: "书的作者和出版年份") } ?? author
    }
}

/// 评分（五颗星 + 分数 + 多少人评）和篇幅（页数、大概几小时读完）。
private struct BookStats: View {
    let book: WireCardBlock.Book

    var body: some View {
        VStack(alignment: .leading, spacing: Space.pair) {
            if let rating = book.rating {
                HStack(spacing: Space.inline) {
                    Stars(value: rating / 2, size: 11)
                    Text(rating.formatted(.number.precision(.fractionLength(1))))
                        .font(.ratingNumber)
                        .monospacedDigit()
                        .foregroundStyle(Color.ink)
                    // 窄的时候放不下就不写多少人评，不截成"14.8 万…"。
                    if let count = book.ratingCount {
                        ViewThatFits(in: .horizontal) {
                            Text("\(Self.people(count))人评", comment: "书有多少人评过分，前面是「14.8 万」这样的人数").fixedSize()
                            Color.clear.frame(width: 0, height: 0)
                        }
                        .sofyText(.caption)
                    }
                }
            }
            if let pages = book.pages {
                // 窄的时候放不下就不写几小时读完，不折成两行。
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Space.inline) {
                        Label(book.minutes.map { String(localized: "\(pages) 页，\(Self.duration($0))", comment: "书的页数和大概多久读完") }
                              ?? String(localized: "\(pages) 页"), systemImage: "book.pages")
                    }
                    .fixedSize()
                    Label(String(localized: "\(pages) 页"), systemImage: "book.pages")
                }
                .sofyText(.caption)
                .labelStyle(CompactLabelStyle())
            }
        }
    }

    /// 多少人：中文、日文按万数（「14.8 万」），别的语言按千、百万缩写（14.8K）。
    static func people(_ count: Int) -> String {
        let code = Locale.current.language.languageCode
        guard code == .chinese || code == .japanese else {
            return count.formatted(.number.notation(.compactName).precision(.fractionLength(0...1))) + " "
        }
        return count >= 10_000 ? "\((Double(count) / 10_000).formatted(.number.precision(.fractionLength(0...1)))) 万" : "\(count) "
    }

    static func duration(_ minutes: Int) -> String {
        if minutes < 60 { return String(localized: "约 \(minutes) 分钟读完") }
        let hours = Int((Double(minutes) / 60).rounded())
        return String(localized: "约 \(hours) 小时读完")
    }
}

/// 五颗星，按分数填到半颗。
struct Stars: View {
    let value: Double
    var size: CGFloat = 11

    var body: some View {
        HStack(spacing: 1.5) {
            ForEach(0..<5, id: \.self) { index in
                let fill = min(max(value - Double(index), 0), 1)
                Image(systemName: fill >= 0.75 ? "star.fill" : fill >= 0.25 ? "star.leadinghalf.filled" : "star")
                    .font(.starGlyph(size))
                    .foregroundStyle(fill >= 0.25 ? Color.ink : Color.line)
            }
        }
        .accessibilityLabel(Text("\(value * 2, format: .number.precision(.fractionLength(1))) 分", comment: "读屏念的书的评分，满 10 分（8.5 分），不是分钟"))
    }
}

private struct PickButton: View {
    let primary: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("就读这本")
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, Space.row + Space.pair)
            .frame(height: Control.chip)
            .foregroundStyle(primary ? Color.canvas : Color.ink)
            .background(Capsule().fill(primary ? Color.ink : Color.panel))
            .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle())
    }
}

/// 封面：书脊一侧有一道折痕的高光，带投影，像一本立着的书。没有封面时按书名配色画一本。
struct BookCover: View {
    let book: WireCardBlock.Book
    var width: CGFloat = 84

    private var height: CGFloat { (width * 1.45).rounded() }

    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: Radius.bookSpine, bottomLeadingRadius: Radius.bookSpine, bottomTrailingRadius: Radius.bookEdge, topTrailingRadius: Radius.bookEdge, style: .continuous)
        ZStack {
            PlaceholderCover(title: book.title, author: book.author, width: width)
            if let url = coverURL {
                AsyncImage(url: url, transaction: Transaction(animation: Motion.rise)) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    }
                }
            }
            // 书脊：左边一道暗、一道亮，书就立起来了。
            LinearGradient(stops: [
                .init(color: .black.opacity(0.22), location: 0),
                .init(color: .white.opacity(0.18), location: 0.05),
                .init(color: .black.opacity(0.06), location: 0.09),
                .init(color: .clear, location: 0.16),
            ], startPoint: .leading, endPoint: .trailing)
        }
        .frame(width: width, height: height)
        .clipShape(shape)
        .pasted(shape)
        .accessibilityHidden(true)
    }

    private var coverURL: URL? {
        guard let cover = book.cover else { return nil }
        if cover.hasPrefix("http") { return URL(string: cover) }
        return SofyVoice.shared.baseURL?.appending(path: cover)
    }
}

/// 没有封面时的书：按书名挑一种书皮颜色，宋体竖排书名。
private struct PlaceholderCover: View {
    let title: String
    let author: String?
    let width: CGFloat

    private static let jackets: [(Color, Color)] = [
        (Color(light: 0x2F4A3A, dark: 0x2F4A3A), Color(light: 0x1F3328, dark: 0x1F3328)),
        (Color(light: 0x23314F, dark: 0x23314F), Color(light: 0x161F35, dark: 0x161F35)),
        (Color(light: 0xB4532F, dark: 0xB4532F), Color(light: 0x8A3D21, dark: 0x8A3D21)),
        (Color(light: 0xD9A441, dark: 0xD9A441), Color(light: 0xB7842B, dark: 0xB7842B)),
        (Color(light: 0x6B4E71, dark: 0x6B4E71), Color(light: 0x4E3853, dark: 0x4E3853)),
    ]

    var body: some View {
        let jacket = Self.jackets[Int(title.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }) % Self.jackets.count]
        ZStack(alignment: .topLeading) {
            LinearGradient(colors: [jacket.0, jacket.1], startPoint: .top, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 4) {
                Rectangle().fill(Color.paper.opacity(0.7)).frame(width: width * 0.24, height: 1)
                Text(title)
                    .font(.sofySerif(width > 70 ? 13 : 10))
                    .foregroundStyle(Color.paper)
                    .lineLimit(4)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
                if let author, width > 70 {
                    // 画在封面上的字，不是要读的字。
                    Text(author)
                        .font(.coverAuthor)
                        .foregroundStyle(Color.paper.opacity(0.75))
                        .lineLimit(1)
                }
            }
            .padding(.leading, width * 0.16)
            .padding(.trailing, 8)
            .padding(.vertical, 10)
        }
    }
}

// MARK: 在追的事

/// 在追的事画在卡片里的字的部分：约好的下一次、现在到哪、卡在哪。
/// 还有几天是卡片的关键数字，时间走了多少是画布上的进度图，都由 CardAnatomy 读出来，不在这里画。
struct GoalBlock: View {
    let goal: WireCardBlock.Goal
    var folded = true

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            if goal.daysLeft.map({ $0 <= 0 }) ?? false {
                Text(goal.daysLeft == 0 ? String(localized: "就是今天") : String(localized: "已经过了", comment: "倒计时的日子已经过去了"))
                    .font(.cardHeadline)
                    .foregroundStyle(goal.daysLeft == 0 ? Color.ink : Color.mute)
            }
            if let next = goal.next {
                NextUp(next: next)
            }
            if goal.level != nil || goal.sticking != nil {
                VStack(alignment: .leading, spacing: Space.inline) {
                    if let level = goal.level {
                        GoalNote(label: String(localized: "goal.level", defaultValue: "现在", comment: "在追的事卡片里的名目：现在到哪了"), text: level, folded: folded)
                    }
                    if let sticking = goal.sticking {
                        GoalNote(label: String(localized: "goal.sticking", defaultValue: "卡在", comment: "在追的事卡片里的名目：卡在哪儿"), text: sticking, folded: folded)
                    }
                }
            }
        }
        .padding(.vertical, Space.row)
    }
}

extension WireCardBlock.Goal.Next {
    /// 没约时间：后端在 when 里只写「下一步」（中文）或「Next」（别的语言），App 换成自己语言的说法，不拼成"下一次在…"。
    var isUntimed: Bool { when == "下一步" || when == "Next" }

    static var untimedLabel: String { String(localized: "hub.goal.nextStep", defaultValue: "下一步", comment: "在追的事没约时间时的小标签：后面是接下来要做的一步") }
}

/// 约好的下一次：一个白色的小物件，柔和投影；左边墨色圆里一只闹钟，右边时间和要做的事。
private struct NextUp: View {
    let next: WireCardBlock.Goal.Next

    var body: some View {
        HStack(alignment: .center, spacing: Space.row) {
            ZStack {
                Circle().fill(Color.ink)
                Image(systemName: "alarm.fill")
                    .font(.glyph(.regular))
                    .foregroundStyle(Color.card)
            }
            .frame(width: ChartMetrics.step, height: ChartMetrics.step)
            VStack(alignment: .leading, spacing: 2) {
                // 没约时间时后端只给"下一步"：不再拼成"下一次 · 下一步"。
                Text(next.isUntimed ? WireCardBlock.Goal.Next.untimedLabel : String(localized: "下一次在\(next.when)", comment: "在追的事约好的下一次，后面是 Sofy 写的时间（「周四晚上」）"))
                    .sofyText(.caption)
                if let what = next.what {
                    Text(what)
                        .sofyText(.name)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(Space.row)
        .background(RoundedRectangle(cornerRadius: Radius.inset + Space.inline, style: .continuous).fill(Color.card))
    }
}

/// 「现在」「卡在」：左边 13 灰的名目，右边正文。
private struct GoalNote: View {
    let label: String
    let text: String
    let folded: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
            Text(label)
                .sofyText(.caption)
                // 中文两个字是 32 宽；别的语言的名目长一点就按字撑开，不折行。
                .fixedSize()
                .frame(minWidth: 32, alignment: .leading)
            Text(text)
                .font(.body15)
                .foregroundStyle(Color.ink2)
                .lineLimit(folded ? 2 : nil)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
