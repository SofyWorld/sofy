import SwiftUI
import Translation
import UIKit
import os
import SofyLog

private let scanFlowLog = Logger.sofy("scan")

/// 拍照翻译。
/// 先拍，手机本机识字，再一次请求换回界面：菜单把译文盖在原文上、点菜名看是什么、点好了给服务员看。
/// 黑底取景，纸色的卡片从下面升上来。
/// 入口在「拍一张」的相机里（Composer 的 ScanEntryButton），加号里的拍一张是拍了发给 Sofy。
struct ScanFlow: View {
    @Environment(\.dismiss) private var dismiss
    /// 截图和自测用：直接拿这张图，不开相机。
    var preset: UIImage?

    private enum Phase {
        case picking
        case reading(UIImage)
        /// pending：照片上已经盖了手机自带翻译的译文，菜品说明还在等 Sofy。
        case ready(UIImage, [ScanLine], ScanResult, pending: Bool)
        case failed(UIImage?, String)
    }

    @State private var phase: Phase = .picking
    /// 交给手机自带翻译的那一次识别。设上值就开始翻。
    @State private var translation: TranslationSession.Configuration?
    @State private var reading: (image: UIImage, lines: [ScanLine])?
    @State private var attempt = 0

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch phase {
            case .picking:
                CameraPicker { image in
                    if let image { start(image) } else { dismiss() }
                }
                .ignoresSafeArea()
            case .reading(let image):
                ReadingView(image: image, onClose: { dismiss() })
            case .ready(let image, let lines, let result, let pending):
                ScanResultView(image: image, lines: lines, result: result, pending: pending, onClose: { dismiss() }, onRetake: retake)
            case .failed(let image, let message):
                FailedView(image: image, message: message, onClose: { dismiss() }, onRetake: retake)
            }
        }
        .statusBarHidden()
        .translationTask(translation) { session in
            guard let reading else { return }
            let current = attempt
            // 这个 session 只在这次闭包里用、不会被别处同时碰到，Swift 6 的区域检查认不出来，这里明说。
            // TranslationSession 没标 Sendable，它的方法又都不在主线程上跑：从主线程的闭包里用它，编译器一律算成"送出去"，
            // 换成 actor 或锁也绕不开，只能在这一处标 nonisolated(unsafe)。
            nonisolated(unsafe) let session = session
            let translated = await Self.translate(reading.lines, with: session)
            showOnDevice(translated, for: reading, attempt: current)
        }
        .task {
            if let preset, case .picking = phase { start(preset) }
        }
    }

    private func retake() {
        attempt += 1
        translation = nil
        reading = nil
        phase = .picking
    }

    /// 两路同时走：手机自带翻译一两秒就把译文盖上去；Sofy 那边认出哪些是菜、补说明，回来后换成完整的结果。
    private func start(_ picked: UIImage) {
        let image = picked.uprightForReading()
        attempt += 1
        let current = attempt
        phase = .reading(image)
        Task {
            guard let cgImage = image.cgImage else { phase = .failed(image, ScanFailure.noText.message); return }
            let lines: [ScanLine]
            do {
                lines = try await TextReader.lines(in: cgImage)
            } catch {
                phase = .failed(image, ScanFailure.noText.message)
                return
            }
            guard current == attempt else { return }
            guard !lines.isEmpty else { phase = .failed(image, ScanFailure.noText.message); return }
            reading = (image, lines)
            if let configuration = await Self.onDeviceTranslation(for: lines) { translation = configuration }
            do throws(ScanFailure) {
                let result = try await ScanClient.recognizeStreaming(lines) { line in
                    guard current == attempt else { return }
                    showStreamed(line, image: image, lines: lines)
                }
                guard current == attempt else { return }
                // 这一步只有译文；菜的价格、说明等他点了再查（ScanResultView 里）。
                withAnimation(Motion.reveal) { phase = .ready(image, lines, result, pending: false) }
            } catch {
                guard current == attempt else { return }
                // 手机自己的译文已经盖上了，就留着，只是菜点不开；什么都没有才算失败。
                if case .ready(let image, let lines, let quick, true) = phase {
                    phase = .ready(image, lines, ScanResult(scene: quick.scene, title: String(localized: "菜的说明没查到"), summary: error.message, lines: quick.lines, dishes: [], orderTitle: nil), pending: false)
                } else {
                    phase = .failed(image, error.message)
                }
            }
        }
    }

    /// 流过来的一行译文：先盖上去（菜还点不开），整份结果回来再换成完整的。
    private func showStreamed(_ line: ScanLineResult, image: UIImage, lines: [ScanLine]) {
        let plain = ScanLineResult(id: line.id, text: line.text, role: line.role, dishId: nil)
        switch phase {
        case .reading:
            phase = .ready(image, lines, ScanResult(scene: .other, title: String(localized: "正在看这是什么"), summary: String(localized: "译文一行行出来了。点菜名看是什么、什么味道。"), lines: [plain], dishes: [], orderTitle: nil), pending: true)
        case .ready(let image, let lines, let shown, true):
            // 手机自带翻译已经盖过的行，以 Sofy 的译文为准替换掉。
            var merged = shown.lines.filter { $0.id != plain.id }
            merged.append(plain)
            phase = .ready(image, lines, ScanResult(scene: shown.scene, title: shown.title, summary: shown.summary, lines: merged, dishes: [], orderTitle: nil), pending: true)
        default:
            break
        }
    }

    /// 手机自带翻译（iOS 18 的 Translation，离线也能用）的译文先盖上去。只翻有字母或文字的行，价格和数字不动。
    /// 翻不了（没下语言包、模拟器不支持）就什么都不做，等 Sofy 那边的结果。
    private func showOnDevice(_ translated: [ScanLineResult], for reading: (image: UIImage, lines: [ScanLine]), attempt current: Int) {
        guard current == attempt, !translated.isEmpty, case .reading = phase else { return }
        let quick = ScanResult(scene: .other, title: String(localized: "正在看这是什么"), summary: String(localized: "译文先盖上了，Sofy 正在查每一项是什么。"), lines: translated, dishes: [], orderTitle: nil)
        withAnimation(Motion.reveal) { phase = .ready(reading.image, reading.lines, quick, pending: true) }
    }

    /// 这台手机能不能马上离线翻：语言包已经装好才用，没装就不弹系统的下载窗口打断他，直接等 Sofy 的结果。
    /// 模拟器不支持系统翻译（会弹一个"不受支持"的窗口），也跳过。
    private static func onDeviceTranslation(for lines: [ScanLine]) async -> TranslationSession.Configuration? {
        #if targetEnvironment(simulator)
        return nil
        #else
        let target = Locale.Language(identifier: Locale.preferredLanguages.first ?? "zh-Hans")
        let sample = lines.map(\.text).joined(separator: "\n").prefix(500)
        guard let status = await scanFlowLog.attempt("check translation language", { try await LanguageAvailability().status(for: String(sample), to: target) }),
              status == .installed else { return nil }
        return TranslationSession.Configuration(target: target)
        #endif
    }

    private nonisolated static func translate(_ lines: [ScanLine], with session: TranslationSession) async -> [ScanLineResult] {
        let wordy = lines.filter { line in line.text.unicodeScalars.contains { CharacterSet.letters.contains($0) } }
        guard !wordy.isEmpty else { return [] }
        let requests = wordy.map { TranslationSession.Request(sourceText: $0.text, clientIdentifier: $0.id) }
        guard let responses = await scanFlowLog.attempt("translate on device", { try await session.translations(from: requests) }) else { return [] }
        return responses.compactMap { response in
            guard let id = response.clientIdentifier, response.targetText != response.sourceText else { return nil }
            return ScanLineResult(id: id, text: response.targetText, role: .note, dishId: nil)
        }
    }
}

private extension UIImage {
    /// 转正（相机拍的图带方向标记），缩到长边 2048：够本机识小字，又不至于太慢。
    func uprightForReading() -> UIImage {
        let longest = max(size.width, size.height)
        let scale = min(1, 2048 / longest)
        let target = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        // 相机拍的是 HDR，按默认的扩展色域画出来再显示会发灰发暗；转成普通色域。
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
    }
}

// MARK: 相机

/// 系统相机。没有相机的设备（模拟器）退回到相册选一张。
struct CameraPicker: UIViewControllerRepresentable {
    let onPick: (UIImage?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onPick: onPick) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onPick: (UIImage?) -> Void
        init(onPick: @escaping (UIImage?) -> Void) { self.onPick = onPick }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onPick(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onPick(nil) }
    }
}

// MARK: 正在看

private struct ReadingView: View {
    let image: UIImage
    let onClose: () -> Void
    @State private var sweep = false

    var body: some View {
        VStack(spacing: 0) {
            ScanTopBar(onClose: onClose)
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .overlay {
                    GeometryReader { geometry in
                        LinearGradient(colors: [.clear, Color(white: 1, opacity: 0.22), Color(white: 1, opacity: 0.7), .clear], startPoint: .top, endPoint: .bottom)
                            .frame(height: geometry.size.height * 0.14)
                            .offset(y: sweep ? geometry.size.height : -geometry.size.height * 0.14)
                            .blendMode(.screen)
                    }
                    .clipped()
                    .allowsHitTesting(false)
                }
                .clipShape(.rect(cornerRadius: Radius.card))
                .overlay { BusyCapsule(text: String(localized: "正在看", comment: "拍照翻译时识字中的提示")) }
                .padding(.horizontal, 16)
                .frame(maxHeight: .infinity)
        }
        .onAppear {
            withAnimation(Motion.scanSweep) { sweep = true }
        }
    }
}

private struct BusyCapsule: View {
    let text: String

    var body: some View {
        HStack(spacing: 9) {
            ProgressView().tint(.white).controlSize(.small)
            Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(.white)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial, in: .capsule)
        .environment(\.colorScheme, .dark)
    }
}

private struct FailedView: View {
    let image: UIImage?
    let message: String
    let onClose: () -> Void
    let onRetake: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            ScanTopBar(onClose: onClose)
            ZStack {
                if let image {
                    Image(uiImage: image).resizable().scaledToFit().clipShape(.rect(cornerRadius: Radius.card)).opacity(0.45)
                }
                VStack(spacing: 14) {
                    Text(message).font(.body.weight(.semibold)).foregroundStyle(.white).multilineTextAlignment(.center)
                    Button("再拍一张", action: onRetake)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color(white: 0.07))
                        .padding(.horizontal, 20)
                        .padding(.vertical, 12)
                        .background(Color(white: 0.95), in: .capsule)
                }
                .padding(24)
            }
            .padding(.horizontal, 16)
            .frame(maxHeight: .infinity)
        }
    }
}

struct ScanTopBar<Trailing: View>: View {
    let onClose: () -> Void
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack {
            Button(action: onClose) {
                SofyGlyphView(.close)
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .contentShape(.circle)
            }
            .accessibilityLabel(Text("返回", comment: "拍照翻译顶栏的关闭按钮"))
            Spacer()
            trailing
        }
        .padding(.horizontal, 8)
        .frame(height: 52)
    }
}

extension ScanTopBar where Trailing == EmptyView {
    init(onClose: @escaping () -> Void) {
        self.init(onClose: onClose) { EmptyView() }
    }
}
