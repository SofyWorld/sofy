// 从 iPhone 的 AppIcon.png 生成 Mac 图标（SofyMac/Assets.xcassets/AppIconMac.appiconset）。
// Mac 的图标自己带形状：1024 画布里居中一块 824 的圆角方形（苹果图标网格），下面一层投影；
// iPhone 那张是白底的方图，系统会自己切圆角，Mac 不会，直接用就是一张方块。
//
//   swift apps/apple/scripts/make-mac-icon.swift
import AppKit

let root = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "apps/apple")
let source = root.appending(path: "Sofy/Assets.xcassets/AppIcon.appiconset/AppIcon.png")
let output = root.appending(path: "SofyMac/Assets.xcassets/AppIconMac.appiconset")
guard let art = NSImage(contentsOf: source)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fatalError("读不到 \(source.path)") }

/// 形象占圆角方形宽度的多少：0.8 在 Dock 里显小、0.92 又太满，0.86。
let figureShare: CGFloat = 0.86

/// 原图里不是白的那一块（形象和它底下的影子），坐标按 CGContext 的左下角原点。
let figure: CGRect = {
    let width = art.width, height = art.height
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.draw(art, in: CGRect(x: 0, y: 0, width: width, height: height))
    let pixels = context.data!.bindMemory(to: UInt8.self, capacity: width * height * 4)
    var minX = width, maxX = 0, minY = height, maxY = 0
    for row in 0..<height {
        for column in 0..<width {
            let offset = (row * width + column) * 4
            // 比纯白暗一截才算形象，压掉 JPEG 式的白底噪点。
            guard min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) < 235 else { continue }
            minX = min(minX, column); maxX = max(maxX, column)
            minY = min(minY, row); maxY = max(maxY, row)
        }
    }
    // 内存里第 0 行是图的最上面，换成左下角原点。
    return CGRect(x: minX, y: height - 1 - maxY, width: maxX - minX + 1, height: maxY - minY + 1)
}()
print("形象范围：\(figure)")

func render(_ pixels: Int) -> Data {
    let scale = CGFloat(pixels) / 1024
    let context = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.scaleBy(x: scale, y: scale)
    let body = CGRect(x: 100, y: 100, width: 824, height: 824)
    let shape = CGPath(roundedRect: body, cornerWidth: 185, cornerHeight: 185, transform: nil)
    // 投影：往下一点、散开，和系统图标一样落在桌面上。
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -10), blur: 28, color: NSColor.black.withAlphaComponent(0.28).cgColor)
    context.addPath(shape)
    context.setFillColor(NSColor.white.cgColor)
    context.fillPath()
    context.restoreGState()
    // 底：白到很浅的灰，上面亮一点。
    context.saveGState()
    context.addPath(shape)
    context.clip()
    let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [
        NSColor(white: 1, alpha: 1).cgColor, NSColor(white: 0.93, alpha: 1).cgColor] as CFArray, locations: [0, 1])!
    context.drawLinearGradient(gradient, start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100), options: [])
    // Sofy：原图是白底，形象只占中间一块。按形象本身（不含白边）的宽度放：占圆角方形宽度的 figureShare，
    // 和 iPhone 上看着一样大（原来按整张图缩到八成，形象只剩三分之二，Dock 里比别人小一圈）。
    // multiply 让原图的白透出底下的渐变，图的方边被圆角方形切掉，看不出来。
    context.setBlendMode(.multiply)
    let scaleToBody = body.width * figureShare / figure.width
    let side = CGFloat(art.width) * scaleToBody
    // 形象（含底下的影子）的中心对准圆角方形的中心，再往下压一点，视觉上才居中。
    let figureCenter = CGPoint(x: figure.midX * scaleToBody, y: figure.midY * scaleToBody)
    context.interpolationQuality = .high
    context.draw(art, in: CGRect(x: 512 - figureCenter.x, y: 512 - figureCenter.y - 12, width: side, height: side))
    context.restoreGState()
    // 一圈很细的描边，浅色桌面上也看得出边。
    context.addPath(shape)
    context.setStrokeColor(NSColor.black.withAlphaComponent(0.08).cgColor)
    context.setLineWidth(2)
    context.strokePath()
    return NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
}

var images: [[String: String]] = []
for point in [16, 32, 128, 256, 512] {
    for factor in [1, 2] {
        let name = "icon_\(point)x\(point)\(factor == 2 ? "@2x" : "").png"
        try! render(point * factor).write(to: output.appending(path: name))
        images.append(["filename": name, "idiom": "mac", "scale": "\(factor)x", "size": "\(point)x\(point)"])
    }
}
let contents: [String: Any] = ["images": images, "info": ["author": "xcode", "version": 1]]
try! JSONSerialization.data(withJSONObject: contents, options: [.prettyPrinted, .sortedKeys]).write(to: output.appending(path: "Contents.json"))
print("写好 \(images.count) 张：\(output.path)")
