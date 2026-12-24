import StoreKit
import SwiftUI
import SofyCore
import os
import SofyLog

private let plusLog = Logger.sofy("plus")

// MARK: 会员卡

/// 设置页和 Sofy Plus 页顶上的那张会员卡：左上写 Sofy Plus，右上一只 Sofy，下面是这会儿最要紧的那个数
/// （试用还剩几成、这个月还剩几成、加量包还够多久）和一条进度。尺寸是 2×1 的横条（353×170），和主控台的方块同一套栅格。
/// 音量跟着急不急走：平时是安静的白卡；快用完、用完了、订阅停了只剩加量包时换成墨色（深色模式下反过来是浅色），
/// 设置页不是推销会员的地方。同一张卡在设置页能点（推进 Sofy Plus），在 Sofy Plus 页上是静的。
struct PlusCard: View {
    enum Accessory {
        /// 右下角一个胶囊（「订阅」），说明点了去买。
        case chip(String)
        /// 右下角一个箭头，说明点了能往里看。
        case chevron
    }

    let wallet: PlusWallet?
    var accessory: Accessory?

    var body: some View {
        let face = PlusFace(wallet: wallet)
        let ink: Color = face.loud ? .canvas : .ink
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: Space.inline) {
                Text(verbatim: "Sofy Plus").font(.cardHeadline).foregroundStyle(ink)
                Spacer(minLength: 0)
                // 墨色卡上是白色的 Sofy，眼睛镂空透出卡的颜色；白卡上就是平常的墨色 Sofy。
                SofyView(mood: .idle, style: .badge, ink: ink)
                    .frame(width: 44)
                    .accessibilityHidden(true)
            }
            Spacer(minLength: Space.row)
            HStack(alignment: .bottom, spacing: Space.row) {
                VStack(alignment: .leading, spacing: Space.pair) {
                    if let figure = face.figure {
                        Text(Self.styled(figure))
                            .monospacedDigit()
                            .foregroundStyle(ink)
                    }
                    // 没有数的时候（不限量）这一句就是主角，字大一号。
                    Text(face.caption)
                        .font(face.figure == nil ? .body.weight(.semibold) : .small14.weight(.medium))
                        .foregroundStyle(face.figure == nil ? ink : (face.loud ? Color.canvas.opacity(0.72) : Color.mute))
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                switch accessory {
                case .chip(let title):
                    Text(title)
                        .font(.small14.weight(.semibold))
                        .foregroundStyle(face.loud ? Color.ink : Color.canvas)
                        .padding(.horizontal, 14)
                        .frame(height: Control.chip)
                        .background(Capsule().fill(face.loud ? Color.canvas : Color.ink))
                case .chevron:
                    Image(systemName: "chevron.right")
                        .font(.glyph(.small))
                        .foregroundStyle(face.loud ? Color.canvas.opacity(0.6) : Color.mute.opacity(0.7))
                        .frame(height: Control.chip)
                case nil:
                    EmptyView()
                }
            }
            if let fraction = face.fraction {
                GeometryReader { proxy in
                    ZStack(alignment: .leading) {
                        if face.loud {
                            Capsule().fill(Color.canvas.opacity(0.18))
                        } else {
                            RecessedBackground(shape: Capsule())
                        }
                        // 用完了就是一条空轨道，不留一个点（一个点看着像还剩一点）。
                        if fraction > 0 {
                            Capsule().fill(ink).frame(width: max(6, proxy.size.width * fraction))
                        }
                    }
                }
                .frame(height: 6)
                .padding(.top, Space.row)
            }
        }
        .padding(Space.card)
        // 有数才撑成 2×1 的高度；只有一句话就按内容的高度（layout.md 3.1：内容少就是小卡）。
        .frame(maxWidth: .infinity, minHeight: face.figure == nil ? nil : ModuleGrid.unit, alignment: .topLeading)
        .background {
            if face.loud {
                InkField(color: .ink)
            } else {
                CardBackground(cornerRadius: Radius.tileLarge)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// 大字那一行：数是 40 的宋体，单位是 14 半粗，同一个 Text 里排，基线自然对齐，语序跟着语言走。
    private static func styled(_ figure: PlusFace.Figure) -> AttributedString {
        var line = AttributedString(figure.text)
        line.font = Font.small14.weight(.semibold)
        if let range = line.range(of: figure.number) {
            line[range].font = Font.plusCardFigure
        }
        return line
    }
}

/// 卡上那个数怎么说：按钱包挑这会儿最要紧的一样。一件事只说一次：大字是数，下面一句说它是什么。
struct PlusFace {
    /// 大字那一行。百分比整行是大字；加量包还够多久是一整句（「1.5 个月的用量」），只有数是大字，单位跟着语言的语序。
    var figure: Figure?
    var caption: String
    /// 进度条走到哪（0 到 1），nil 是不画。
    var fraction: Double?
    /// 要他留意的时候卡才是墨色：快用完（一成以内）、用完了、订阅停了只剩加量包。
    var loud = false

    struct Figure {
        let text: String
        /// text 里要写成大字的那一段（就是那个数）。
        let number: String
    }

    init(wallet: PlusWallet?) {
        guard let wallet else {
            caption = String(localized: "订阅以后每月都有一份用量")
            return
        }
        let lapsed = wallet.lapsed == true
        switch wallet.tier {
        case "exempt":
            // 审核号也是不限量的，这里不能写「测试号」。
            caption = String(localized: "这个账号不限量")
        case "plus":
            let left = max(0, 1 - (wallet.periodUsed ?? 0))
            let refill = Self.refillDay(wallet)
            if left > 0.005 {
                figure = Self.percentFigure(left)
                fraction = left
                caption = refill.map { String(localized: "这个月还剩，\($0)补满", comment: "会员卡大字百分比下面那句，后面是几月几日") }
                    ?? String(localized: "这个月还剩", comment: "会员卡大字百分比下面那句")
                loud = left <= 0.1
            } else if wallet.packMonths > 0 {
                // 这个月的用完了、正接着用加量包：大字换成加量包还够多久，不摆一个看着像不能用了的 0%。
                figure = PackSpan(months: wallet.packMonths).figure
                caption = String(localized: "这个月的用完了，正在用加量包")
                loud = true
            } else {
                figure = Self.percentFigure(0)
                fraction = 0
                caption = refill.map { String(localized: "这个月的用完了，\($0)补满", comment: "后面是几月几日") }
                    ?? String(localized: "这个月的用完了")
                loud = true
            }
        case "trial":
            let left = min(1, max(0, wallet.trialLeft ?? 0))
            figure = Self.percentFigure(left)
            fraction = left
            caption = String(localized: "试用额度还剩", comment: "会员卡大字百分比下面那句")
            loud = left <= 0.1
        case "pack":
            figure = PackSpan(months: wallet.packMonths).figure
            caption = lapsed ? String(localized: "Sofy Plus 到期了，正在用加量包") : String(localized: "正在用加量包")
            loud = true
        default:
            figure = Self.percentFigure(0)
            fraction = 0
            caption = lapsed ? String(localized: "Sofy Plus 到期了") : String(localized: "试用额度用完了")
            loud = true
        }
    }

    /// 这个月的用量哪天补满（年付也按月算，见 wallet-book.ts 的 usageWindow）。按手机的语言写月日。
    static func refillDay(_ wallet: PlusWallet?) -> String? {
        guard let end = wallet?.periodEnd.flatMap({ text in plusLog.attempt("parse refill day") { try Date(text, strategy: .iso8601) } }) else { return nil }
        return end.formatted(.dateTime.month().day())
    }

    static func percent(_ value: Double) -> String {
        value.formatted(.percent.precision(.fractionLength(0)))
    }

    private static func percentFigure(_ value: Double) -> Figure {
        let text = percent(value)
        return Figure(text: text, number: text)
    }
}

/// 加量包还够多久：不到一个月按周算，够一个月按月算（带一位小数）。整数走复数变体，小数在英文西语里本来就是复数。
struct PackSpan {
    private enum Amount {
        case weeks(Int)
        case months(Int)
        case fractionalMonths(String)
    }

    private let amount: Amount

    init(months value: Double) {
        if value < 1 {
            amount = .weeks(max(1, Int((value * 4).rounded())))
            return
        }
        let tenths = (value * 10).rounded() / 10
        if tenths == tenths.rounded() {
            amount = .months(Int(tenths))
        } else {
            amount = .fractionalMonths(tenths.formatted(.number.precision(.fractionLength(1))))
        }
    }

    /// 「3 周」「1.5 个月」：放进「加量包还够用大约……」那句。
    var length: String {
        switch amount {
        case .weeks(let count): String(localized: "plus.span.weeks", defaultValue: "\(count) 周", comment: "加量包还够用多久：几周")
        case .months(let count): String(localized: "plus.span.months", defaultValue: "\(count) 个月", comment: "加量包还够用多久：几个月")
        case .fractionalMonths(let number): String(localized: "plus.span.fractionalMonths", defaultValue: "\(number) 个月", comment: "加量包还够用多久：带小数的月数，如 1.5")
        }
    }

    /// 「3 周的用量」「1.5 个月的用量」。
    var usage: String {
        switch amount {
        case .weeks(let count): String(localized: "plus.usage.weeks", defaultValue: "\(count) 周的用量", comment: "加量包还剩多少：几周的用量")
        case .months(let count): String(localized: "plus.usage.months", defaultValue: "\(count) 个月的用量", comment: "加量包还剩多少：几个月的用量")
        case .fractionalMonths(let number): String(localized: "plus.usage.fractionalMonths", defaultValue: "\(number) 个月的用量", comment: "加量包还剩多少：带小数的月数，如 1.5")
        }
    }

    /// 会员卡上的大字：整句是 usage，数单独写大。
    var figure: PlusFace.Figure {
        let number = switch amount {
        case .weeks(let count), .months(let count): count.formatted()
        case .fractionalMonths(let number): number
        }
        return PlusFace.Figure(text: usage, number: number)
    }
}

/// 墨色的色场：和类型色的色场（ToneField）同一盏灯，上面亮一点、上沿一道亮线，影子笔直往下。
struct InkField: View {
    let color: Color
    var cornerRadius: CGFloat = Radius.tileLarge

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        ZStack {
            shape.inset(by: 10)
                .fill(color)
                .shadow(color: Depth.neutralShadow.opacity(0.34), radius: 14, y: 12)
            shape
                .fill(color)
                .overlay(shape.fill(LinearGradient(stops: [.init(color: .white.opacity(0.10), location: 0),
                                                           .init(color: .white.opacity(0.04), location: 0.3),
                                                           .init(color: .white.opacity(0), location: 0.5)],
                                                   startPoint: .top, endPoint: .bottom)))
                .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.24), .white.opacity(0)], startPoint: .top, endPoint: .center),
                                            lineWidth: 1))
        }
        .compositingGroup()
    }
}
