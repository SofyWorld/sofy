import SwiftUI
import SofyWire
import SofyCore

/// 文件在对话里的样子：一页纸的小图标、文件名、类型和大小。点一下全屏读。
struct FileTile: View {
    let file: WireFile
    @Environment(\.openFile) private var openFile

    var body: some View {
        Button { openFile(file) } label: {
            FileRowLabel(name: file.name, kind: file.kind, subtitle: file.subtitle)
                .padding(.leading, Space.row)
                .padding(.trailing, Space.card)
                .padding(.vertical, Space.row)
                .frame(maxWidth: 280, alignment: .leading)
                .background(Color.panel, in: .rect(cornerRadius: Radius.attachment, style: .continuous))
                .contentShape(.rect(cornerRadius: Radius.attachment, style: .continuous))
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(Text("\(file.name)，\(file.subtitle)", comment: "文件卡读屏：文件名，类型和大小"))
        .accessibilityHint(Text("打开", comment: "读屏提示：点一下打开文件"))
    }
}

/// 图标加两行字，对话里的文件和输入框上方待发的文件共用。
struct FileRowLabel: View {
    let name: String
    let kind: FileKind
    let subtitle: String

    var body: some View {
        HStack(spacing: Space.row) {
            FileGlyph(kind: kind)
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                    .sofyText(.label)
                    .lineLimit(2)
                    .truncationMode(.middle)
                    .multilineTextAlignment(.leading)
                Text(subtitle)
                    .sofyText(.caption)
                    .lineLimit(1)
            }
        }
    }
}

/// 一页折了角的纸，中间是类型的符号。
struct FileGlyph: View {
    let kind: FileKind
    var size: CGFloat = 40

    var body: some View {
        ZStack {
            FoldedPage()
                .fill(Color.card)
            Image(systemName: kind.symbol)
                .font(.fileGlyph(for: size))
                .foregroundStyle(Color.ink2)
                .offset(y: size * 0.04)
        }
        .frame(width: size * 0.8, height: size)
        .accessibilityHidden(true)
    }
}

private struct FoldedPage: Shape {
    func path(in rect: CGRect) -> Path {
        let fold = rect.width * 0.28
        let radius = rect.width * 0.12
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + radius, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - fold, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + fold))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - radius, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - radius), control: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + radius))
        path.addQuadCurve(to: CGPoint(x: rect.minX + radius, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        path.closeSubpath()
        return path
    }
}

/// Sofy 整理好递给他的资料：一张卡，标题是资料名，下面一句是什么，点卡或"打开"全屏读。
struct DocumentCard: View {
    let file: WireFile
    let summary: String?
    @Environment(\.openFile) private var openFile

    var body: some View {
        CardShell(eyebrow: String(localized: "整理好的", comment: "Sofy 整理给他的资料卡角标"), title: file.title, detail: summary) {
            HStack(spacing: Space.row) {
                FileGlyph(kind: file.kind, size: 34)
                Text(file.subtitle)
                    .sofyText(.caption)
            }
        } actions: {
            CardButton(title: String(localized: "打开", comment: "资料卡上打开文件的按钮"), symbol: "doc.text.magnifyingglass", primary: true) { openFile(file) }
        }
        .contentShape(.rect)
        .onTapGesture { openFile(file) }
        .accessibilityAddTraits(.isButton)
    }
}

/// 输入框上方待发的文件：传的时候转圈，传坏了标红，右上角的叉拿掉。
struct DraftFileStrip: View {
    let files: [DraftFile]
    let onRemove: (UUID) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Space.inline) {
                ForEach(files) { file in
                    HStack(spacing: Space.inline) {
                        FileRowLabel(name: file.name, kind: file.kind, subtitle: status(file))
                        if case .uploading = file.state {
                            ProgressView().controlSize(.small).tint(Color.mute)
                        }
                    }
                    .padding(.leading, Space.row)
                    .padding(.trailing, Space.card + Space.row)
                    .padding(.vertical, 10)
                    .frame(maxWidth: 240, alignment: .leading)
                    .background(Color.panel, in: .rect(cornerRadius: Radius.draftAttachment, style: .continuous))
                    .overlay(alignment: .topTrailing) {
                        Button { onRemove(file.id) } label: {
                            SofyGlyphView(.close, size: 11)
                                .foregroundStyle(Color.canvas)
                                .frame(width: 20, height: 20)
                                .background(Color.ink.opacity(Fill.soft), in: .circle)
                        }
                        .padding(4)
                        .accessibilityLabel("不发这个文件")
                    }
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
                }
            }
            .padding(.horizontal, 4)
        }
    }

    private func status(_ file: DraftFile) -> String {
        switch file.state {
        case .uploading: String(localized: "正在传…", comment: "待发文件正在上传")
        case .ready(let uploaded): uploaded.subtitle
        case .failed(let message): message
        }
    }
}
