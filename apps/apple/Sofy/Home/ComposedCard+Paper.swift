import SwiftUI
import SofyWire

extension ComposedCard {
    // MARK: 纸和贴纸

    var paper: some View {
        let kind: StickerPaper.Kind = switch paperKind {
        case .field: .field(tone)
        case .ink: .ink
        case .white: .white
        }
        return StickerPaper(kind: kind, dieCut: budget.dieCut)
    }

    /// 卡角那一张和胶带各贴各的位置（叠在一个 ZStack 里）；以前排成上下两行，胶带掉到卡中间压住字。
    var stickers: some View {
        ZStack(alignment: .topTrailing) {
            corner
            tape
        }
    }

    @ViewBuilder
    private var corner: some View {
        if let sticker = cornerStickerSpec {
            switch sticker.type {
            case "ticket":
                VStack(alignment: .leading, spacing: 2) {
                    Text(sticker.top ?? "").font(.numeral(FaceType.ticket))
                    // 下面一行现场算（明天早上、周五），卡留几天也不会写错；算出来和上面一样就用存的那行。
                    Text(at.map { Self.when($0) }.flatMap { $0 == sticker.top ? nil : $0 } ?? sticker.bottom ?? "").font(.eyebrow).foregroundStyle(Color.ink2).lineLimit(2)
                }
                .foregroundStyle(Color.ink)
                .padding(EdgeInsets(top: Space.inline, leading: Space.row, bottom: Space.inline, trailing: Space.inline))
                .frame(width: 100, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).fill(Color.slip))
                .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                .rotationEffect(.degrees(7))
                // 票根待在这张卡里：上下不出卡（上面可能是别的卡、标签栏），只往右边的页边距探出一点（layout.md 3.1）。
                .offset(x: Space.inline, y: layout.wide ? Space.row : -Space.row)
                .frame(maxHeight: .infinity, alignment: layout.wide ? .top : .bottom)
            case "stamp":
                Text(sticker.text ?? "")
                    .font(.small14.weight(.black))
                    .foregroundStyle(TaskTone.done.color)
                    .padding(.horizontal, Space.inline).padding(.vertical, Space.pair)
                    .overlay(RoundedRectangle(cornerRadius: Radius.mark).strokeBorder(TaskTone.done.color, lineWidth: 2.5))
                    .background(RoundedRectangle(cornerRadius: Radius.mark).fill(Color.slip.opacity(Fill.soft)))
                    .rotationEffect(.degrees(-8))
                    .offset(x: -14, y: 14)
            default:
                VStack(spacing: 0) {
                    Text(sticker.big ?? "").font(.numeral(FaceType.badge))
                    Text(sticker.small ?? "").font(.eyebrow)
                }
                // 铬黄的圆章是实物，深色模式下也是墨色字。
                .foregroundStyle(TaskTone.life.onField)
                .frame(width: 56, height: 56)
                .background(Circle().fill(TaskTone.life.color))
                .overlay(Circle().strokeBorder(Color.slip, lineWidth: 3))
                .rotationEffect(.degrees(12))
                .offset(x: Space.inline, y: Space.inline)
            }
        }
    }

    @ViewBuilder
    private var tape: some View {
        if budget.tape, layout.stickers?.contains(where: { $0.type == "tape" }) == true {
            Rectangle().fill(TaskTone.life.color.opacity(Fill.soft)).frame(width: 64, height: 20).rotationEffect(.degrees(-4))
                .frame(maxWidth: .infinity).offset(y: -10)
        }
    }
}
