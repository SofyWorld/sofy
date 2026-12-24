import SwiftUI
import os
import SofyLog

#if DEBUG
/// 调试页：`-clayLab`。物件库每件的原图和代码黏土并排对照，最后一排是后端物件表里 DeepSeek 写的（库里没有的东西）。
struct ClayLab: View {
    @State private var timing = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("物件库：左边原图，右边代码").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.mute)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 3), spacing: 2) {
                    ForEach(ClayObject.allCases, id: \.self) { object in
                        HStack(spacing: 0) {
                            Group { if let image = object.image { Image(uiImage: image).resizable().scaledToFit().frame(width: 50, height: 50) } }
                                .frame(width: 58, height: 64)
                            GoopObject(spec: object.goopSpec, size: 62)
                        }
                    }
                }
                Text("库里没有的：后端物件表里 DeepSeek 写的").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.mute)
                HStack(spacing: 12) {
                    ForEach(Self.fromLibrary, id: \.self) { spec in GoopObject(spec: spec, size: 84) }
                }
                Text(timing).font(.system(size: 14)).foregroundStyle(Color.mute)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
        }
        .background(Color(rgb: 0xFAF9F6))
        .task {
            let spec = ClayObject.globe.goopSpec + "\n"
            let start = CFAbsoluteTimeGetCurrent()
            _ = GoopCache.image(spec, size: 92)
            let fresh = (CFAbsoluteTimeGetCurrent() - start) * 1000
            let again = CFAbsoluteTimeGetCurrent()
            _ = GoopCache.image(spec, size: 92)
            timing = String(format: "渲染一件 92pt：%.0f 毫秒；再取一次：%.2f 毫秒", fresh, (CFAbsoluteTimeGetCurrent() - again) * 1000)
        }
    }

    /// 本机沙盒后端 /objects 返回的原样（钱包、吉他、汉堡）。
    private static let fromLibrary = [
        """
        # 认得出靠：扁长方包身、前盖上翻的翻盖、翻盖中央的按扣
        box 1.5 0.95 0.34 round 0.12 brown
        box 1.36 0.5 0.16 round 0.08 at 0 0.28 0.2 brown melt 0.12
        box 1.1 0.16 0.1 round 0.05 at 0 -0.22 0.24 brown melt 0.08
        cylinder 0.24 0.1 round 0.04 at 0 0.16 0.29 yellow turn 90 0 0 melt 0.02
        """,
        """
        # 认得出靠：大葫芦形的音箱、细长琴颈和琴头、中间的圆音孔
        blob 0.78 0.62 0.4 brown at 0 -0.55 0
        blob 0.62 0.52 0.4 brown at 0 0.02 0 melt 0.14
        box 0.24 1.05 0.22 round 0.09 brown at 0 0.74 0 melt 0.12
        box 0.26 0.3 0.2 round 0.08 ink at 0 1.37 0 melt 0.1
        ring 0.2 0.05 at 0 0.02 0.2 ink melt 0.01
        box 0.09 0.62 0.06 round 0.02 cream at 0 0.7 0.14 melt 0.02
        """,
        """
        # 认得出靠：圆顶面包盖、中间露出的肉饼和生菜层、底下平面包
        @stack layers=brown,green,brown,yellow,brown shape=bun
        """,
    ]
}
#endif

#if DEBUG
/// 导出页：`-clayExport <目录> [描述文件] [尺寸]`，每件黏土单独渲染成透明底 PNG 存进目录，看完就能改描述再跑，不用重新编译。
/// 不给描述文件就导出物件库全部；描述文件里每件以一行 `== 名字` 开头，下面是这件的描述。尺寸默认 120pt，按三倍图出。
struct ClayExport: View {
    let folder: URL
    let specFile: URL?
    let size: CGFloat
    @State private var written: [String] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.inline) {
                Text(verbatim: "黏土导出：\(folder.path)").sofyText(.label)
                ForEach(written, id: \.self) { Text(verbatim: $0).sofyText(.caption) }
            }
            .padding()
        }
        .task { await export() }
    }

    private var entries: [(name: String, spec: String)] {
        guard let specFile else { return ClayObject.allCases.map { ($0.rawValue, $0.goopSpec) } }
        guard let text = Data.readIfPresent(specFile, log: goopLabLog).flatMap({ String(data: $0, encoding: .utf8) }) else { return [] }
        var entries: [(name: String, spec: String)] = []
        for line in text.split(whereSeparator: \.isNewline) {
            if line.hasPrefix("== ") {
                entries.append((String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces), ""))
            } else if !entries.isEmpty {
                entries[entries.count - 1].spec += line.trimmingCharacters(in: .whitespaces) + "\n"
            }
        }
        return entries
    }

    private func export() async {
        FileManager.default.makeDirectory(folder, log: goopLabLog)
        for entry in entries {
            let spec = entry.spec, side = size
            let image = await Task.detached { GoopRenderer.image(spec, size: side) }.value
            guard let png = image?.pngData() else {
                written.append("\(entry.name)：渲染失败")
                continue
            }
            let saved = goopLabLog.attempt("write clay export") { try png.write(to: folder.appendingPathComponent("\(entry.name).png")) } != nil
            written.append(saved ? entry.name : "\(entry.name)：写入失败")
        }
        written.append("完成")
    }
}

private let goopLabLog = Logger.sofy("goop-lab")
#endif
