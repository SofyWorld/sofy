import Metal
import simd
import SwiftUI
import os
import SofyLog

private let goopLog = Logger.sofy("goop")

/// 软泥物件（Goop.metal）的一块形状。
struct GoopPart {
    enum Shape {
        /// 圆角方块：半宽、半高、半深、圆角。
        case box(Float, Float, Float, round: Float)
        /// 椭球：三个半径。
        case blob(Float, Float, Float)
        /// 圆柱：半径、半高、圆角。
        case cylinder(radius: Float, half: Float, round: Float)
        /// 圆环：环半径、管半径（平放）。
        case ring(Float, pipe: Float)
        /// 胶囊：半径、半长（竖着）。
        case capsule(radius: Float, half: Float)
        /// 弯管：环半径、管半径、张开的角度（度），开口朝下。
        case arc(Float, pipe: Float, degrees: Float)
        /// 圆锥台：底半径、顶半径、半高、圆角。
        case cone(bottom: Float, top: Float, half: Float, round: Float)
    }

    var shape: Shape
    var paint: Paint
    var at: SIMD3<Float> = .zero
    var turn: SIMD3<Float> = .zero
    /// 和前面那些融多少：0 是硬接，0.1 左右像泥捏在一起；负数是从前面挖掉。
    var blend: Float = 0.08

    enum Paint: String, CaseIterable {
        case red, yellow, blue, purple, green, cream, ink, brown, white
        /// 头像里用的：肤色、橙、粉、银灰。
        case skin, orange, pink, gray

        /// 每个颜色一组设计好的三色色阶：亮面偏奶油，本色，暗面更饱和、往暖或往深偏，不往灰里压。
        /// 五个颜料色跟设计系统的 l / 本色 / d 走，黏土比印刷色亮一档。
        var ramp: (light: SIMD3<Float>, base: SIMD3<Float>, deep: SIMD3<Float>) {
            switch self {
            case .red: (Self.hex(0xF8865A), Self.hex(0xE8552A), Self.hex(0xB02F14))
            case .yellow: (Self.hex(0xFFDB6E), Self.hex(0xF7B90F), Self.hex(0xD5860A))
            case .blue: (Self.hex(0x5A80EE), Self.hex(0x2650D2), Self.hex(0x172F96))
            case .purple: (Self.hex(0x9C7BE6), Self.hex(0x6B45C8), Self.hex(0x43248C))
            case .green: (Self.hex(0x4CC292), Self.hex(0x17956B), Self.hex(0x0A644B))
            case .cream: (Self.hex(0xFFF9EE), Self.hex(0xF1E6D2), Self.hex(0xC9B08F))
            case .ink: (Self.hex(0x55514C), Self.hex(0x2A2724), Self.hex(0x121110))
            case .brown: (Self.hex(0xB47A50), Self.hex(0x82512F), Self.hex(0x522D17))
            case .white: (Self.hex(0xFFFFFF), Self.hex(0xF5F2EC), Self.hex(0xCFC6B8))
            case .skin: (Self.hex(0xFFE2CB), Self.hex(0xF0BF9C), Self.hex(0xC48660))
            case .orange: (Self.hex(0xFFB26E), Self.hex(0xF27F2C), Self.hex(0xB5501A))
            case .pink: (Self.hex(0xFFC6D2), Self.hex(0xF390A7), Self.hex(0xC05A76))
            case .gray: (Self.hex(0xF4F3F0), Self.hex(0xCAC7C2), Self.hex(0x8D8984))
            }
        }

        private static func hex(_ value: UInt32) -> SIMD3<Float> {
            SIMD3(Float((value >> 16) & 0xFF), Float((value >> 8) & 0xFF), Float(value & 0xFF)) / 255
        }
    }

    var encoded: [Float] {
        let (type, dims, round): (Float, SIMD3<Float>, Float) = switch shape {
        case .box(let x, let y, let z, let r): (0, SIMD3(x, y, z), r)
        case .blob(let x, let y, let z): (1, SIMD3(x, y, z), 0)
        case .cylinder(let r, let h, let round): (2, SIMD3(r, h, 0), round)
        case .ring(let r, let pipe): (3, SIMD3(r, pipe, 0), 0)
        case .capsule(let r, let h): (4, SIMD3(r, h, 0), 0)
        case .arc(let r, let pipe, let degrees): (5, SIMD3(r, pipe, degrees), 0)
        case .cone(let bottom, let top, let h, let round): (6, SIMD3(bottom, top, h), round)
        }
        let ramp = paint.ramp
        return [type, dims.x, dims.y, dims.z, round, at.x, at.y, at.z, turn.x, turn.y, turn.z,
                ramp.base.x, ramp.base.y, ramp.base.z, blend, ramp.light.x, ramp.light.y, ramp.light.z,
                ramp.deep.x, ramp.deep.y, ramp.deep.z, 0, 0, 0]
    }

    /// 这块形状最远够到哪（不管怎么转），用来取景。
    var reach: Float {
        switch shape {
        case .box(let x, let y, let z, _): (x * x + y * y + z * z).squareRoot()
        case .blob(let x, let y, let z): max(x, y, z)
        case .cylinder(let r, let h, _): (r * r + h * h).squareRoot()
        case .ring(let r, let pipe): r + pipe
        case .capsule(let r, let h): r + h
        case .arc(let r, let pipe, _): r + pipe
        case .cone(let bottom, let top, let h, _): (max(bottom, top) * max(bottom, top) + h * h).squareRoot()
        }
    }

    /// 没转的时候往下够到哪；转过的按最远算。
    var bottom: Float {
        guard turn == .zero else { return at.y - reach }
        return switch shape {
        case .box(_, let y, _, _): at.y - y
        case .blob(_, let y, _): at.y - y
        case .cylinder(_, let h, _): at.y - h
        case .ring(_, let pipe): at.y - pipe
        case .capsule(let r, let h): at.y - r - h
        case .arc(let r, let pipe, _): at.y - r - pipe
        case .cone(_, _, let h, _): at.y - h
        }
    }
}

/// 模型写物件用的格式：一行一块，写错的一行跳过，物件照样出来。
/// 尺寸都是全长（直径、全高），整件东西大约放在 2 个单位见方的盒子里，取景由代码自己算。
///
///     box 1.2 1.0 1.2 round 0.25 red
///     box 1.24 1.02 0.24 yellow melt 0.02
///     ring 0.4 0.17 at -0.2 0.62 0 turn 90 0 30 yellow
///
/// 形状：box 宽 高 深、blob 宽 高 深、cylinder 直径 高、ring 直径 粗、capsule 粗 长、arc 直径 粗 角度、cone 底径 顶径 高。
/// 可选：round 圆角、at x y z、turn x y z（度）、melt 融合（默认 0.08）、carve 挖掉。颜色：red yellow blue purple green cream ink brown white。
enum GoopSpec {
    /// 一件东西：几块形状，加上整件怎么摆（`pose x y z`，度）。
    struct Object {
        var parts: [GoopPart]
        var pose: SIMD3<Float> = .zero
        /// 相机的水平角和俯角（度）：每类东西有自己最好认的角度。车从侧前方看，吉他几乎正面。
        var view = SIMD2<Float>(30, -20)
    }

    static func parse(_ text: String) -> Object {
        var object = Object(parts: [])
        // 模板行先展开成普通行，再和后面模型加的几行一起解析。
        let lines = text.split(whereSeparator: \.isNewline).flatMap { line -> [Substring] in
            guard let expanded = GoopTemplates.expand(String(line)) else { return [line] }
            return expanded.split(whereSeparator: \.isNewline)
        }
        for line in lines {
            let words = line.split(separator: " ")
            if words.first == "pose" {
                let values = words.dropFirst().compactMap { Float($0) }
                if values.count == 3 { object.pose = SIMD3(values[0], values[1], values[2]) }
            } else if words.first == "view" {
                let values = words.dropFirst().compactMap { Float($0) }
                if values.count == 2 { object.view = SIMD2(min(max(values[0], -80), 80), min(max(values[1], -45), 10)) }
            } else if let part = parseLine(String(line)) {
                object.parts.append(part)
            }
        }
        return chunky(object)
    }

    /// 不细碎：最大一边不到 0.24 的小零件（眼睛、鼻子、芝麻、旋钮）整件最多留 4 个，挑大的留；
    /// 再多就成了一堆碎渣，质感就散了。挖掉用的形状不算。
    static let smallLimit = 4

    static func chunky(_ object: Object) -> Object {
        let small = object.parts.indices.filter { object.parts[$0].blend >= 0 && object.parts[$0].reach * 2 < 0.24 }
        guard small.count > smallLimit else { return object }
        let dropped = Set(small.sorted { object.parts[$0].reach > object.parts[$1].reach }.dropFirst(smallLimit))
        var kept = object
        kept.parts = object.parts.indices.filter { !dropped.contains($0) }.map { object.parts[$0] }
        return kept
    }

    static func parseLine(_ line: String) -> GoopPart? {
        var words = line.split(separator: " ").map(String.init)
        guard let kind = words.first else { return nil }
        words.removeFirst()
        var numbers: [Float] = []
        while let first = words.first, let value = Float(first) { numbers.append(value); words.removeFirst() }

        var paint: GoopPart.Paint?
        var at = SIMD3<Float>.zero, turn = SIMD3<Float>.zero
        var round: Float = 0, blend: Float = 0.08
        var index = 0
        func take(_ count: Int) -> [Float]? {
            guard index + count < words.count else { return nil }
            let values = words[(index + 1)...(index + count)].compactMap(Float.init)
            return values.count == count ? values : nil
        }
        while index < words.count {
            let word = words[index]
            switch word {
            case "at": if let v = take(3) { at = SIMD3(v[0], v[1], v[2]); index += 3 }
            case "turn": if let v = take(3) { turn = SIMD3(v[0], v[1], v[2]); index += 3 }
            case "round": if let v = take(1) { round = v[0]; index += 1 }
            case "melt": if let v = take(1) { blend = max(0, v[0]); index += 1 }
            case "carve": blend = -0.03; if let v = take(1) { blend = -abs(v[0]); index += 1 }
            default: if let color = GoopPart.Paint(rawValue: word) { paint = color }
            }
            index += 1
        }
        guard let paint else { return nil }
        // 手捏的东西没有细到一根线的零件：任何尺寸不小于 0.1，模型写的琴弦、胡须会被加粗成泥条。
        func n(_ i: Int, _ fallback: Float) -> Float { max(i < numbers.count ? numbers[i] : fallback, 0.1) }

        let shape: GoopPart.Shape
        switch kind {
        case "box": shape = .box(n(0, 1) / 2, n(1, 1) / 2, n(2, n(0, 1)) / 2, round: min(round, min(n(0, 1), n(1, 1), n(2, n(0, 1))) / 2))
        case "blob": shape = .blob(n(0, 1) / 2, n(1, n(0, 1)) / 2, n(2, n(0, 1)) / 2)
        case "cylinder": shape = .cylinder(radius: n(0, 1) / 2, half: n(1, 1) / 2, round: min(round, n(0, 1) / 2, n(1, 1) / 2))
        case "ring": shape = .ring(n(0, 1) / 2, pipe: n(1, 0.15) / 2)
        case "capsule": shape = .capsule(radius: n(0, 0.3) / 2, half: max(0, n(1, 1) - n(0, 0.3)) / 2)
        case "arc": shape = .arc(n(0, 1) / 2, pipe: n(1, 0.2) / 2, degrees: min(max(n(2, 180), 10), 360))
        case "cone": shape = .cone(bottom: n(0, 1) / 2, top: n(1, 0) / 2, half: n(2, 1) / 2, round: round)
        default: return nil
        }
        return GoopPart(shape: shape, paint: paint, at: at, turn: turn, blend: blend)
    }
}

enum GoopView {
    /// 白边宽度，按包围半径算。
    nonisolated static let edge: Float = 0.085

    /// 给着色器的数：开头一段是整件东西（摆法、相机、缩放），后面每块形状一段。
    /// fine：颗粒的细度，1 是物件贴纸的颗粒；头像拉得近，用更细的。
    nonisolated static func encode(_ object: GoopSpec.Object, pivot: SIMD3<Float>, zoom: Float, fine: Float = 1) -> [Float] {
        var header = [Float](repeating: 0, count: 24)
        header[0] = object.pose.x; header[1] = object.pose.y; header[2] = object.pose.z
        header[3] = pivot.x; header[4] = pivot.y; header[5] = pivot.z
        header[6] = object.view.x; header[7] = object.view.y; header[8] = zoom; header[9] = fine
        return header + object.parts.flatMap(\.encoded)
    }

    /// 取景：所有形状的包围盒中心和半径，地面放在最低点；摆过的按摆好以后算。
    nonisolated static func framing(_ object: GoopSpec.Object) -> (center: SIMD3<Float>, radius: Float, floor: Float, pivot: SIMD3<Float>) {
        // 挖掉用的形状不算进取景：碗口那块用来切的大方块会把取景撑大，碗就显得很小。
        let parts = object.parts.filter { $0.blend >= 0 }
        guard !parts.isEmpty else { return (.zero, 1, -1, .zero) }
        func bounds(_ points: [(SIMD3<Float>, Float)]) -> (SIMD3<Float>, SIMD3<Float>) {
            var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
            for (at, reach) in points { low = simd_min(low, at - reach); high = simd_max(high, at + reach) }
            return (low, high)
        }
        let raw = bounds(parts.map { ($0.at, $0.reach) })
        let pivot = (raw.0 + raw.1) / 2
        let posed = object.pose == .zero
        let rotation = posed ? matrix_identity_float3x3 : Self.rotation(object.pose)
        let placed = parts.map { (pivot + rotation * ($0.at - pivot), $0.reach) }
        let (low, high) = bounds(placed)
        let center = (low + high) / 2
        let radius = placed.map { simd_length($0.0 - center) + $0.1 * 0.8 }.max() ?? 1
        let floor = posed ? (parts.map(\.bottom).min() ?? -1) : placed.map { $0.0.y - $0.1 * 0.75 }.min() ?? -1
        return (center, radius, floor - 0.004, pivot)
    }

    /// 和着色器里 goopRotation 一样的转法：先 x、再 y、再 z。
    nonisolated static func rotation(_ degrees: SIMD3<Float>) -> simd_float3x3 {
        let r = degrees * .pi / 180
        let rx = simd_float3x3(SIMD3(1, 0, 0), SIMD3(0, cos(r.x), sin(r.x)), SIMD3(0, -sin(r.x), cos(r.x)))
        let ry = simd_float3x3(SIMD3(cos(r.y), 0, -sin(r.y)), SIMD3(0, 1, 0), SIMD3(sin(r.y), 0, cos(r.y)))
        let rz = simd_float3x3(SIMD3(cos(r.z), sin(r.z), 0), SIMD3(-sin(r.z), cos(r.z), 0), SIMD3(0, 0, 1))
        return rz * ry * rx
    }
}

/// 渲染一次存成图：同一件物件、同一个尺寸只算一遍（Goop.metal 的 goopKernel），列表里滑动不再跑着色器。
/// SwiftUI 的 ImageRenderer 接不住着色器，所以自己开一条 Metal 计算管线。
enum GoopRenderer {
    private static let device = MTLCreateSystemDefaultDevice()
    private static let queue = device?.makeCommandQueue()
    private static let pipeline: MTLComputePipelineState? = {
        guard let device, let function = device.makeDefaultLibrary()?.makeFunction(name: "goopKernel") else { return nil }
        return goopLog.attempt("build goop pipeline") { try device.makeComputePipelineState(function: function) }
    }()

    private struct Params {
        var frame: SIMD4<Float>
        var edge: Float
        var count: Int32
    }

    /// 所有物件看上去一样大：先用一张很小的图量出它占了画面多少，再按目标面积推远或拉近。
    /// 细长的吉他和圆滚滚的汉堡按包围圈取景，看着一个小一个大；按面积取景才齐。
    nonisolated static let targetCoverage: Float = 0.40

    /// 不在主线程上跑：列表第一次出现时一屏十几件同时渲染，放主线程会卡一下。
    /// bare：不加白边和投影（事卡上的物件，卡片规范不要模切的贴纸边）。
    nonisolated static func image(_ spec: String, size: CGFloat, scale: CGFloat = 3, bare: Bool = false) -> UIImage? {
        let object = GoopSpec.parse(spec)
        guard !object.parts.isEmpty else { return nil }
        let framing = GoopView.framing(object)
        var zoom: Float = 1
        if let probe = render(object, framing: framing, zoom: 1, pixels: 40) {
            let covered = stride(from: 3, to: probe.count, by: 4).filter { probe[$0] > 128 }.count
            let coverage = Float(covered) / Float(40 * 40)
            if coverage > 0.02 { zoom = min(max((coverage / targetCoverage).squareRoot(), 0.75), 1.5) }
        }
        // 拉近以后不能出框：离画面边缘两个像素以内还有东西，就往回退一点，最多退六次。
        for _ in 0..<6 {
            guard let probe = render(object, framing: framing, zoom: zoom, pixels: 40), touchesEdge(probe, pixels: 40) else { break }
            zoom = min(zoom * 1.07, 1.8)
        }
        return makeImage(render(object, framing: framing, zoom: zoom, pixels: Int(size * scale), edge: bare ? 0 : nil), pixels: Int(size * scale), scale: scale)
    }

    /// 头像用：取景由调用方定（看向哪一点、取景半径），不量面积，也不加白边和投影，每个头像的头才一样大、一样高。
    nonisolated static func portrait(_ spec: String, size: CGFloat, center: SIMD3<Float>, radius: Float, scale: CGFloat = 3) -> UIImage? {
        let object = GoopSpec.parse(spec)
        guard !object.parts.isEmpty else { return nil }
        var framing = GoopView.framing(object)
        framing.center = center
        framing.radius = radius
        let pixels = Int(size * scale)
        return makeImage(render(object, framing: framing, zoom: 1, pixels: pixels, edge: 0, fine: 3), pixels: pixels, scale: scale)
    }

    /// 一整幅场景用（付费墙短片里的小房间）：按包围圈取景，不量面积，不加白边和投影，看着是一个场景而不是一张贴纸。
    nonisolated static func scene(_ spec: String, size: CGFloat, scale: CGFloat = 3) -> UIImage? {
        let object = GoopSpec.parse(spec)
        guard !object.parts.isEmpty else { return nil }
        let pixels = Int(size * scale)
        return makeImage(render(object, framing: GoopView.framing(object), zoom: 1, pixels: pixels, edge: 0), pixels: pixels, scale: scale)
    }

    nonisolated private static func makeImage(_ bytes: [UInt8]?, pixels: Int, scale: CGFloat) -> UIImage? {
        guard let bytes,
              let provider = CGDataProvider(data: Data(bytes) as CFData),
              let cgImage = CGImage(width: pixels, height: pixels, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: pixels * 4,
                                    space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                    provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        return UIImage(cgImage: cgImage, scale: scale, orientation: .up)
    }

    nonisolated private static func touchesEdge(_ bytes: [UInt8], pixels: Int) -> Bool {
        for i in 0..<pixels {
            for (x, y) in [(i, 2), (i, pixels - 3), (2, i), (pixels - 3, i)] where bytes[(y * pixels + x) * 4 + 3] > 8 {
                return true
            }
        }
        return false
    }

    nonisolated private static func render(_ object: GoopSpec.Object, framing: (center: SIMD3<Float>, radius: Float, floor: Float, pivot: SIMD3<Float>),
                               zoom: Float, pixels: Int, edge: Float? = nil, fine: Float = 1) -> [UInt8]? {
        guard let device, let queue, let pipeline else { return nil }
        let descriptor = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: pixels, height: pixels, mipmapped: false)
        descriptor.usage = [.shaderWrite, .shaderRead]
        descriptor.storageMode = .shared
        guard let texture = device.makeTexture(descriptor: descriptor),
              let commands = queue.makeCommandBuffer(), let encoder = commands.makeComputeCommandEncoder() else { return nil }
        let encoded = GoopView.encode(object, pivot: framing.pivot, zoom: zoom, fine: fine)
        var params = Params(frame: SIMD4(framing.center, framing.radius), edge: edge ?? framing.radius * GoopView.edge, count: Int32(encoded.count))
        encoder.setComputePipelineState(pipeline)
        encoder.setTexture(texture, index: 0)
        encoder.setBytes(&params, length: MemoryLayout<Params>.stride, index: 0)
        encoder.setBytes(encoded, length: encoded.count * MemoryLayout<Float>.stride, index: 1)
        encoder.dispatchThreadgroups(MTLSize(width: (pixels + 7) / 8, height: (pixels + 7) / 8, depth: 1),
                                     threadsPerThreadgroup: MTLSize(width: 8, height: 8, depth: 1))
        encoder.endEncoding()
        commands.commit()
        commands.waitUntilCompleted()
        var bytes = [UInt8](repeating: 0, count: pixels * pixels * 4)
        texture.getBytes(&bytes, bytesPerRow: pixels * 4, from: MTLRegionMake2D(0, 0, pixels, pixels), mipmapLevel: 0)
        return bytes
    }
}

/// 渲染好的图按物件和尺寸存着，同一件同一个尺寸只算一遍。
@MainActor
enum GoopCache {
    private static var images: [String: UIImage] = [:]

    static func cached(_ spec: String, size: CGFloat, bare: Bool = false) -> UIImage? { images[key(spec, size, bare)] }

    static func store(_ image: UIImage, spec: String, size: CGFloat, bare: Bool = false) { images[key(spec, size, bare)] = image }

    /// 同步拿一张（调试页计时用），没有就当场算。
    static func image(_ spec: String, size: CGFloat) -> UIImage? {
        if let cached = cached(spec, size: size) { return cached }
        guard let image = GoopRenderer.image(spec, size: size) else { return nil }
        store(image, spec: spec, size: size)
        return image
    }

    private static func key(_ spec: String, _ size: CGFloat, _ bare: Bool = false) -> String { "\(Int(size))|\(bare ? "bare|" : "")\(spec)" }
}

/// 列表里用的：有存好的图直接用；没有就在后台算，算好淡入，不卡滑动。
struct GoopObject: View {
    let spec: String
    var size: CGFloat
    /// 不加白边和投影。
    var bare = false
    @State private var image: UIImage?

    init(spec: String, size: CGFloat, bare: Bool = false) {
        self.spec = spec
        self.size = size
        self.bare = bare
        _image = State(initialValue: GoopCache.cached(spec, size: size, bare: bare))
    }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().transition(.opacity)
            } else {
                Color.clear
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
        .task(id: "\(Int(size))|\(bare)|\(spec)") {
            if let cached = GoopCache.cached(spec, size: size, bare: bare) { image = cached; return }
            let spec = spec, size = size, bare = bare
            guard let rendered = await Task.detached(priority: .userInitiated, operation: { GoopRenderer.image(spec, size: size, bare: bare) }).value else { return }
            GoopCache.store(rendered, spec: spec, size: size, bare: bare)
            withAnimation(.easeOut(duration: 0.2)) { image = rendered }
        }
    }
}

/// 物件库里几件写在这里的（GoopLibrary 引用）：礼物、电话、杯子。
enum GoopModels {
    static let gift = """
    box 1.3 1.06 1.3 round 0.17 red
    box 1.34 1.09 0.26 round 0.06 yellow melt 0.01
    box 0.26 1.09 1.34 round 0.06 yellow melt 0.01
    ring 0.5 0.2 at -0.25 0.7 0 turn 90 0 30 yellow melt 0.04
    ring 0.5 0.2 at 0.25 0.7 0 turn 90 0 -30 yellow melt 0.04
    blob 0.3 0.24 0.3 at 0 0.6 0 yellow melt 0.05
    """

    static let phone = """
    arc 1.3 0.34 150 turn 0 0 135 red
    box 0.82 0.4 0.62 round 0.2 red at -0.44 0.25 0.03 turn 0 0 60 melt 0.05
    box 0.82 0.4 0.62 round 0.2 red at 0.25 -0.44 0.03 turn 0 0 -150 melt 0.05
    """

    static let cup = """
    cylinder 1.0 0.78 round 0.2 cream at 0 0.06 0
    cylinder 0.8 0.78 round 0.1 cream at 0 0.2 0 carve 0.03
    cylinder 0.84 0.03 brown at 0 0.28 0 melt 0
    ring 0.98 0.09 at 0 0.2 0 blue melt 0
    ring 0.36 0.12 at 0.54 0.08 0 turn 90 0 0 cream melt 0.05
    cylinder 1.65 0.09 round 0.04 cream at 0 -0.34 0 melt 0.06
    ring 1.5 0.1 at 0 -0.31 0 blue melt 0.01
    """
}
