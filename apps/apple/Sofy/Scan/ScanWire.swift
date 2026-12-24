import Foundation
import UIKit
import Vision
import os
import SofyLog

private let scanLog = Logger.sofy("scan")

/// 拍照识别的请求和结果。定义以 `packages/protocol/schema/protocol.schema.json` 里的 ScanRequest / ScanResult 为准，
/// 这里是 Swift 一侧的对照；改的时候两边一起改。
struct ScanLine: Codable, Equatable, Sendable {
    let id: String
    let text: String
    /// 在照片上的位置：[x, y, 宽, 高]，按照片宽高归一化，原点在左上角。
    let box: [Double]
    /// 这一行真实的样子（只在手机上用，不发给后端）：照片拍歪了，字是斜的，译文要跟着斜才像印上去的。
    var shape: LineShape?

    private enum CodingKeys: String, CodingKey { case id, text, box }

    var rect: CGRect { CGRect(x: box[0], y: box[1], width: box[2], height: box[3]) }
}

/// 一行字在照片上的中心、长、高（像素）和倾斜角（弧度，顺时针为正）。
struct LineShape: Equatable, Sendable {
    let center: CGPoint
    let length: CGFloat
    let thickness: CGFloat
    let angle: CGFloat
}

struct ScanLineResult: Decodable, Equatable, Sendable {
    enum Role: String, Decodable, Sendable { case heading, dish, note }
    let id: String
    let text: String
    let role: Role
    let dishId: String?
}

struct ScanDish: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let name: String
    let original: String
    let price: String?
    let priceLocal: String?
    let caution: String?
    /// 下面三项由 /scan/dish 后补，没回来之前是空的。
    var description: String?
    var tastes: [String]?
    /// 用菜单那种语言跟服务员点这道菜的一句话。
    var order: String?
}

/// 点了一道菜后查回来的样子，对照协议里的 ScanDishInfo。
struct ScanDishInfo: Decodable, Equatable, Sendable {
    let name: String
    let price: String?
    let priceLocal: String?
    let caution: String?
    let description: String
    let tastes: [String]
    let order: String
}

struct ScanResult: Decodable, Equatable, Sendable {
    enum Scene: String, Decodable, Sendable { case menu, text, other }
    let scene: Scene
    let title: String
    let summary: String
    let lines: [ScanLineResult]
    let dishes: [ScanDish]
    let orderTitle: String?
}

enum ScanFailure: Error, Equatable {
    case offline
    case noText
    case unreadable(String)

    var message: String {
        switch self {
        case .offline: String(localized: "现在连不上 Sofy，等会儿再拍")
        case .noText: String(localized: "没看到字，换个角度再拍一张")
        case .unreadable(let message): message
        }
    }
}

/// 照片上的字在手机本机识别（苹果的 Vision），不花钱也不用等网络；只把文字行和位置发给后端。
enum TextReader {
    static func lines(in image: CGImage) async throws -> [ScanLine] {
        try await Task.detached(priority: .userInitiated) {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.automaticallyDetectsLanguage = true
            request.usesLanguageCorrection = true
            try VNImageRequestHandler(cgImage: image).perform([request])
            var lines: [ScanLine] = []
            for observation in request.results ?? [] {
                guard let candidate = observation.topCandidates(1).first else { continue }
                let text = candidate.string.trimmingCharacters(in: .whitespaces)
                guard !text.isEmpty else { continue }
                // Vision 的坐标原点在左下角，换成左上角。
                let box = observation.boundingBox
                lines.append(ScanLine(id: "l\(lines.count + 1)", text: String(text.prefix(300)), box: [box.minX, 1 - box.maxY, box.width, box.height],
                                      shape: shape(of: observation, width: CGFloat(image.width), height: CGFloat(image.height))))
                if lines.count == 200 { break }
            }
            return lines
        }.value
    }

    /// 用四个角算出这一行的真实朝向：外接矩形是正的，歪着拍的菜单字是斜的。
    private static func shape(of observation: VNRecognizedTextObservation, width: CGFloat, height: CGFloat) -> LineShape {
        func pixel(_ point: CGPoint) -> CGPoint { CGPoint(x: point.x * width, y: (1 - point.y) * height) }
        let topLeft = pixel(observation.topLeft), topRight = pixel(observation.topRight)
        let bottomLeft = pixel(observation.bottomLeft), bottomRight = pixel(observation.bottomRight)
        let center = CGPoint(x: (topLeft.x + topRight.x + bottomLeft.x + bottomRight.x) / 4, y: (topLeft.y + topRight.y + bottomLeft.y + bottomRight.y) / 4)
        let length = (hypot(topRight.x - topLeft.x, topRight.y - topLeft.y) + hypot(bottomRight.x - bottomLeft.x, bottomRight.y - bottomLeft.y)) / 2
        let thickness = (hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y) + hypot(bottomRight.x - topRight.x, bottomRight.y - topRight.y)) / 2
        let angle = atan2(topRight.y - topLeft.y, topRight.x - topLeft.x)
        return LineShape(center: center, length: length, thickness: thickness, angle: abs(angle) < 0.6 ? angle : 0)
    }
}

@MainActor
enum ScanClient {
    private struct Body: Encodable { let lines: [ScanLine]; let locale: String }

    private struct StreamEvent: Decodable {
        let type: String
        let line: ScanLineResult?
        let result: ScanResult?
        let message: String?
    }

    /// 流式识别：后端写完一行译文就推过来（一行一个 JSON），每来一行调一次 onLine，最后返回完整结果。
    static func recognizeStreaming(_ lines: [ScanLine], onLine: (ScanLineResult) -> Void) async throws(ScanFailure) -> ScanResult {
        guard let baseURL = SofyVoice.shared.baseURL, let token = SofyVoice.shared.token() else { throw .offline }
        var request = URLRequest(url: baseURL.appending(path: "scan/stream"))
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        do {
            request.httpBody = try JSONEncoder().encode(Body(lines: lines, locale: localeIdentifier))
        } catch {
            throw .unreadable(String(localized: "这张没看明白，再拍一次试试"))
        }
        let bytes: URLSession.AsyncBytes
        let response: URLResponse
        do {
            (bytes, response) = try await URLSession.shared.bytes(for: request)
        } catch {
            throw .offline
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw .unreadable(String(localized: "这张没看明白，再拍一次试试")) }
        do {
            for try await text in bytes.lines {
                guard let event = scanLog.attempt("decode scan event", { try JSONDecoder().decode(StreamEvent.self, from: Data(text.utf8)) }) else { continue }
                switch event.type {
                case "line": if let line = event.line { onLine(line) }
                case "result": if let result = event.result { return result }
                default: throw ScanFailure.unreadable(event.message ?? String(localized: "这张没看明白，再拍一次试试"))
                }
            }
        } catch let failure as ScanFailure {
            throw failure
        } catch {
            throw .offline
        }
        throw .unreadable(String(localized: "这张没看明白，再拍一次试试"))
    }

    private struct LookupBody: Encodable { let locale: String; let original: String; let translated: String; let context: [String] }

    /// 他点了一道菜：这时才去认这道菜（价格、说明、提醒）。查不到返回 nil，卡片上就只有菜名。
    static func lookupDish(original: String, translated: String, context: [String]) async -> ScanDishInfo? {
        guard let baseURL = SofyVoice.shared.baseURL, let token = SofyVoice.shared.token() else { return nil }
        var request = URLRequest(url: baseURL.appending(path: "scan/dish"))
        request.httpMethod = "POST"
        request.timeoutInterval = 30
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let body = scanLog.attempt("encode dish lookup", {
            try JSONEncoder().encode(LookupBody(locale: localeIdentifier, original: original, translated: translated, context: context))
        }) else { return nil }
        request.httpBody = body
        guard let (data, response) = await scanLog.attempt("look up dish", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return scanLog.attempt("decode dish") { try JSONDecoder().decode(ScanDishInfo.self, from: data) }
    }

    /// 设备语言加地区（zh-Hans-CN）：语言定译文用什么话，地区定价格换算成哪种钱。
    private static var localeIdentifier: String {
        let language = Locale.preferredLanguages.first ?? "zh-Hans"
        guard let region = Locale.current.region?.identifier, !language.hasSuffix("-\(region)") else { return language }
        return "\(language)-\(region)"
    }
}

/// 译文盖在原文上时用的底色：取那行字上下方一条纸的颜色，盖上去像印在纸上，不是贴了块白补丁。
/// 一行字周围的纸色（左、中、右三段，纸张有明暗渐变）和印刷的墨色。译文照着它们画，才像印在原来的位置上。
struct InkAndPaper: Equatable {
    let paper: [UIColor]
    let ink: UIColor
}

enum PaperTone {
    static func inkAndPaper(_ image: CGImage, around box: CGRect) -> InkAndPaper {
        let thirds = (0..<3).map { index in
            sample(image, around: CGRect(x: box.minX + box.width * CGFloat(index) / 3, y: box.minY, width: box.width / 3, height: box.height))
        }
        return InkAndPaper(paper: thirds, ink: ink(image, in: box, paper: thirds[1]))
    }

    /// 墨色：框里最暗的那些像素的平均（字本身），比纸亮不了多少时说明是浅字深底，取最亮的。
    private static func ink(_ image: CGImage, in box: CGRect, paper: UIColor) -> UIColor {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        let pixels = CGRect(x: box.minX * width, y: box.minY * height, width: box.width * width, height: box.height * height)
            .integral.intersection(CGRect(x: 0, y: 0, width: width, height: height))
        let fallback = isDark(paper) ? UIColor(white: 0.96, alpha: 1) : UIColor(red: 0.14, green: 0.12, blue: 0.1, alpha: 1)
        // 下面算字的颜色时只信差得够多的；差不多时用这个保底。
        guard pixels.width >= 2, pixels.height >= 2, let crop = image.cropping(to: pixels) else { return fallback }
        let columns = 64, rows = 8
        var buffer = [UInt8](repeating: 0, count: columns * rows * 4)
        let drawn = buffer.withUnsafeMutableBytes { raw -> Bool in
            guard let context = CGContext(data: raw.baseAddress, width: columns, height: rows, bitsPerComponent: 8, bytesPerRow: columns * 4,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            context.draw(crop, in: CGRect(x: 0, y: 0, width: columns, height: rows))
            return true
        }
        guard drawn else { return fallback }
        var samples: [(l: CGFloat, r: CGFloat, g: CGFloat, b: CGFloat)] = []
        for index in stride(from: 0, to: buffer.count, by: 4) {
            let r = CGFloat(buffer[index]) / 255, g = CGFloat(buffer[index + 1]) / 255, b = CGFloat(buffer[index + 2]) / 255
            samples.append((luminance(r, g, b), r, g, b))
        }
        // 字比纸深还是比纸浅：看框里平均亮度落在纸的哪一边（昏暗照片里的浅色纸也可能偏暗，不能只看纸本身）。
        var paperR: CGFloat = 0, paperG: CGFloat = 0, paperB: CGFloat = 0, paperA: CGFloat = 0
        paper.getRed(&paperR, green: &paperG, blue: &paperB, alpha: &paperA)
        // 深色底浅色字的餐牌很少，昏暗照片里的白纸也只有 0.3 左右的亮度；只有纸真的很暗才当成浅色字。
        let darkPaper = luminance(paperR, paperG, paperB) < 0.12
        samples.sort { darkPaper ? $0.l > $1.l : $0.l < $1.l }
        let picked = samples.prefix(max(4, samples.count / 8))
        let count = CGFloat(picked.count)
        let color = UIColor(red: picked.map(\.r).reduce(0, +) / count, green: picked.map(\.g).reduce(0, +) / count, blue: picked.map(\.b).reduce(0, +) / count, alpha: 1)
        // 字太细、取出来和纸差不多时，用默认的墨色保证看得清。
        var pr: CGFloat = 0, pg: CGFloat = 0, pb: CGFloat = 0, pa: CGFloat = 0
        paper.getRed(&pr, green: &pg, blue: &pb, alpha: &pa)
        let contrast = abs(luminance(pr, pg, pb) - picked.map(\.l).reduce(0, +) / count)
        guard contrast > 0.25 else { return fallback }
        // 浅色纸上的字一定要比纸深一截；取到的颜色不够深（细字、反光）就用默认墨色。
        if !darkPaper, picked.map(\.l).reduce(0, +) / count > luminance(pr, pg, pb) - 0.3 { return fallback }
        return color
    }


    static func sample(_ image: CGImage, around box: CGRect) -> UIColor {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        let band = max(box.height * 0.5, 0.004)
        let strips = [
            CGRect(x: box.minX, y: box.minY - band, width: box.width, height: band * 0.7),
            CGRect(x: box.minX, y: box.maxY + band * 0.3, width: box.width, height: band * 0.7),
        ]
        var total: (r: CGFloat, g: CGFloat, b: CGFloat, n: CGFloat) = (0, 0, 0, 0)
        for strip in strips {
            let pixels = CGRect(x: strip.minX * width, y: strip.minY * height, width: strip.width * width, height: strip.height * height)
                .integral.intersection(CGRect(x: 0, y: 0, width: width, height: height))
            guard pixels.width >= 1, pixels.height >= 1, let crop = image.cropping(to: pixels), let color = paperColor(crop) else { continue }
            total = (total.r + color.r, total.g + color.g, total.b + color.b, total.n + 1)
        }
        guard total.n > 0 else { return UIColor(white: 0.96, alpha: 1) }
        // 原样的纸色：译文要和纸融在一起，不能提亮或去色，否则又成了一块贴片。
        return UIColor(red: total.r / total.n, green: total.g / total.n, blue: total.b / total.n, alpha: 1)
    }

    static func luminance(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> CGFloat { 0.299 * r + 0.587 * g + 0.114 * b }

    /// 底色偏暗（深色餐牌）就用浅色字。
    static func isDark(_ color: UIColor) -> Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        color.getRed(&r, green: &g, blue: &b, alpha: &a)
        return luminance(r, g, b) < 0.12
    }

    /// 纸色：取一条里最亮的四成像素。直接平均会把旁边的笔画、横线也算进去，毛笔字菜单上就成了一块灰。
    private static func paperColor(_ image: CGImage) -> (r: CGFloat, g: CGFloat, b: CGFloat)? {
        let columns = 32, rows = 4
        var buffer = [UInt8](repeating: 0, count: columns * rows * 4)
        let drawn = buffer.withUnsafeMutableBytes { raw -> Bool in
            guard let context = CGContext(data: raw.baseAddress, width: columns, height: rows, bitsPerComponent: 8, bytesPerRow: columns * 4,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: columns, height: rows))
            return true
        }
        guard drawn else { return nil }
        var pixels: [(l: CGFloat, r: CGFloat, g: CGFloat, b: CGFloat)] = []
        for index in stride(from: 0, to: buffer.count, by: 4) {
            let r = CGFloat(buffer[index]) / 255, g = CGFloat(buffer[index + 1]) / 255, b = CGFloat(buffer[index + 2]) / 255
            pixels.append((luminance(r, g, b), r, g, b))
        }
        pixels.sort { $0.l > $1.l }
        let bright = pixels.prefix(max(1, pixels.count * 2 / 5))
        let count = CGFloat(bright.count)
        return (bright.map(\.r).reduce(0, +) / count, bright.map(\.g).reduce(0, +) / count, bright.map(\.b).reduce(0, +) / count)
    }
}
