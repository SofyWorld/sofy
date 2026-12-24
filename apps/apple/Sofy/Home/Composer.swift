import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import os
import SofyCore
import SofyLog

private let composerViewLog = Logger.sofy("composer")

/// 底部：独立的加号玻璃圆按钮，加一个玻璃输入框。右边的黑色实心按钮有字时是发送；没字时是麦克风，
/// 点一下整条输入框换成「按住 说话」，按钮变成键盘，再点切回打字，和微信一样。
/// 连续的语音对话是加号里的「打电话」。
struct Composer: View {
    let stores: HomeStores
    let name: String
    /// 世界模块里的输入框：左边是这个世界的工具箱。首页永远是加号。
    var inWorld = false
    @State private var focused = false
    @State private var picksPhotos = false
    @State private var pickedItems: [PhotosPickerItem] = []
    @State private var picksFiles = false
    /// 人物页点了「拍一道题」：弹系统相机，没有相机的设备是相册。
    @State private var shootsPhoto = false
    @State private var showsAttach = false
    /// 托盘收起以后再弹的那个选择器：托盘还没退场就弹，系统会吞掉。
    @State private var pendingAttach: AttachSource?
    /// 输入框是「按住 说话」而不是打字。记住上次用的，和微信一样。
    @AppStorage("composer-voice-input") private var voiceInput = false

    var body: some View {
        VStack(spacing: 12) {
            if stores.voice.phase != nil {
                VoiceCaption(text: stores.voice.caption, onSend: stores.voice.sendVoiceNow)
                    .transition(.opacity)
            }
            if !stores.composer.photos.isEmpty, !inWorld {
                DraftPhotoStrip(photos: stores.composer.photos, onRemove: stores.composer.removePhoto)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if !stores.composer.files.isEmpty, !inWorld {
                DraftFileStrip(files: stores.composer.files, onRemove: stores.composer.removeFile)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            HStack(alignment: .bottom, spacing: Space.inline) {
                Group {
                    if inWorld, let world = stores.world.world {
                        toolbox(world)
                    } else {
                        attachMenu
                    }
                }
                .transition(.scale(scale: 0.6).combined(with: .opacity))
                field
            }
            .animation(Motion.page, value: inWorld)
            .glassGroup(spacing: Space.inline)
        }
        .padding(.horizontal, Space.row)
        .padding(.bottom, 8)
        .haptic(.press, trigger: stores.chat.arrivalTick)
        .onAppear { if voiceInput { HoldToTalk.prewarm() } }
        .onChange(of: stores.composer.focusTick) {
            // 点了道具牌、卡片要他接着写：切回打字。
            voiceInput = false
            focused = true
        }
        .onChange(of: stores.composer.cameraTick) {
            voiceInput = false
            #if os(iOS)
            shootsPhoto = true
            #else
            picksPhotos = true
            #endif
        }
        #if os(iOS)
        // 拍一张。
        .fullScreenCover(isPresented: $shootsPhoto) {
            PhotoCamera { image in
                shootsPhoto = false
                guard let image else { return }
                guard let data = image.jpegData(compressionQuality: 0.9), let photo = DraftPhoto.make(from: data) else {
                    stores.toasts.show("这张照片读不出来")
                    return
                }
                stores.composer.addPhoto(photo)
                focused = true
            } onScan: {
                shootsPhoto = false
                Task {
                    try? await Task.sleep(for: .seconds(0.35))
                    stores.composer.scanOpen = true
                }
            }
        }
        #endif
        .fileImporter(isPresented: $picksFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            for url in urls.prefix(4) { attach(url) }
        }
        .photosPicker(isPresented: $picksPhotos, selection: $pickedItems, maxSelectionCount: 4, matching: .images)
        .onChange(of: pickedItems) {
            let items = pickedItems
            guard !items.isEmpty else { return }
            pickedItems = []
            Task {
                for item in items {
                    guard let data = await composerViewLog.attempt("load picked photo", { try await item.loadTransferable(type: Data.self) }) ?? nil,
                          let photo = DraftPhoto.make(from: data) else {
                        stores.toasts.show(String(localized: "这张照片读不出来"))
                        continue
                    }
                    stores.composer.addPhoto(photo)
                }
            }
        }
    }

    /// 黑圆按钮：有字就发；Sofy 正在回话就是停止（打了字仍然是发送，可以接着说）；都不是就切换打字和按住说话。
    private var primaryAction: PrimaryAction {
        if voiceInput { return stores.chat.canStop ? .stop : .keyboard }
        if stores.composer.hasContent { return .send }
        if stores.chat.canStop { return .stop }
        return .voice
    }

    private enum PrimaryAction {
        case send, stop, voice, keyboard

        var symbol: String {
            switch self {
            case .send: "arrow.up"
            case .stop: "stop.fill"
            // 声波比麦克风好看，留着声波。
            case .voice: "waveform"
            case .keyboard: "keyboard"
            }
        }

        var label: String {
            switch self {
            case .send: String(localized: "发送", comment: "输入框右边的发送按钮（读屏）")
            case .stop: String(localized: "停下", comment: "输入框右边的按钮（读屏）：停下 Sofy 正在说的这句")
            case .voice: String(localized: "切换到按住说话")
            case .keyboard: String(localized: "切换到打字")
            }
        }
    }

    /// 上滑多远算取消。
    /// 手指滑出底下那块弧（滑到叉那里）就算取消。
    private static let cancelDistance: CGFloat = 100

    /// 「按住 说话」：整条输入框都是按的地方。按下就开始录，上滑过线是取消，松手发出；点一下太短，提示说话时间太短。
    private var holdBar: some View {
        ZStack {
            if let holdTalk = stores.voice.holdTalk {
                HoldTalkStrip(holdTalk: holdTalk)
                    .transition(.opacity)
            } else {
                Text("按住 说话")
                    .sofyText(.label)
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 40)
        .background(Color.ink.opacity(stores.voice.holdTalk == nil ? 0 : 0.06), in: .capsule)
        .contentShape(.rect)
        // 用 UIKit 的按压识别：手指一碰就触发。SwiftUI 的 DragGesture 放在滚动视图的底栏里会被滚动手势压着，
        // 要等一会儿才回调。
        #if os(iOS)
        .overlay {
            PressTracker(
                onBegan: { stores.voice.beginHoldTalk() },
                onMoved: { dy in stores.voice.setHoldTalkCancelling(dy < -Self.cancelDistance) },
                onEnded: { dy in stores.voice.endHoldTalk(send: dy >= -Self.cancelDistance) }
            )
        }
        #endif
        .animation(Motion.small, value: stores.voice.holdTalk == nil)
        .accessibilityLabel("按住说话")
        .accessibilityHint("按住说，松手发出去，往上滑取消")
    }

    /// 发出去就收起键盘：底下腾出地方看 Sofy 回话，不让键盘和流式的字挤在一起。
    private func send() {
        focused = false
        stores.chat.send()
    }

    /// 加号点开一个玻璃托盘，四件黏土物件：照片、拍一张、文件、打电话。
    private var attachMenu: some View {
        Button { showsAttach = true } label: {
            SofyGlyphView(.plus, size: 22)
                .foregroundStyle(Color.ink)
                .frame(width: 50, height: 50)
                .contentShape(.circle)
        }
        .buttonStyle(PressableStyle())
        .glassSurface(in: .circle)
        .accessibilityLabel("添加")
        .popover(isPresented: $showsAttach, attachmentAnchor: .point(.top), arrowEdge: .bottom) {
            AttachTray { source in
                pendingAttach = source
                showsAttach = false
            }
            .presentationCompactAdaptation(.popover)
        }
        .onChange(of: showsAttach) {
            guard !showsAttach, let source = pendingAttach else { return }
            pendingAttach = nil
            Task {
                try? await Task.sleep(for: .seconds(0.3))
                switch source {
                case .photos: picksPhotos = true
                case .camera: voiceInput = false; shootsPhoto = true
                case .files: picksFiles = true
                case .call: focused = false; stores.voice.startVoice()
                }
            }
        }
        .task {
            #if DEBUG
            // -demoAttach：一打开就点开加号，截图用。
            if ProcessInfo.processInfo.arguments.contains("-demoAttach") {
                try? await Task.sleep(for: .seconds(1))
                showsAttach = true
            }
            #endif
        }
    }

    /// 从"文件"里选的：图片当照片发（Sofy 直接看图），其余的当文件传。
    private func attach(_ url: URL) {
        let isImage = UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
        guard isImage else {
            stores.composer.addFile(at: url)
            return
        }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = composerViewLog.attempt("read dropped image", { try Data(contentsOf: url) }), let photo = DraftPhoto.make(from: data) else {
            stores.toasts.show(String(localized: "这张图读不出来"))
            return
        }
        stores.composer.addPhoto(photo)
    }

    /// 一句整的：名字前后空不空格交给各语言的译文。
    private var placeholder: String {
        String(localized: "跟 \(name) 说", comment: "输入框的占位字，name 是 Sofy 或世界里主持人的名字")
    }

    /// 世界里，加号换成工具箱：这个世界给你的东西（点一件，插进输入框接着说），以及回到 Sofy 的出口。
    private func toolbox(_ world: World) -> some View {
        Menu {
            ForEach(world.tools) { tool in
                Button(tool.title, systemImage: tool.symbol) {
                    if world.detail != nil {
                        stores.composer.insertTool(tool.title)
                        focused = true
                    } else {
                        stores.toasts.show(String(localized: "把「\(tool.title)」拿给\(world.host.name)看，下一步做"))
                    }
                }
            }
            Divider()
            Button("回到 Sofy", systemImage: "arrow.uturn.backward") { stores.world.leaveWorld() }
        } label: {
            Image(systemName: "bag")
                .font(.glyph(.large, weight: .medium))
                .foregroundStyle(Color.ink)
                .frame(width: Control.large, height: Control.large)
                .contentShape(.circle)
        }
        .menuOrder(.fixed)
        .glassSurface(in: .circle)
        .accessibilityLabel("工具箱")
    }

    private var field: some View {
        HStack(alignment: .bottom, spacing: 2) {
            if stores.voice.phase != nil {
                // 语音对话的状态只在这一条上：听（声波跟着你的声音）、想、念（点一下打断）。
                let phase = stores.voice.phase ?? .listening
                VoiceWave(phase: phase)
                    .frame(height: Control.button)
                    .contentShape(.rect)
                    .onTapGesture {
                        if phase == .listening { stores.voice.sendVoiceNow() } else { stores.voice.interruptVoice() }
                    }
                    .accessibilityLabel(phase.accessibilityLabel)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint(phase == .listening ? Text("说完了点一下马上发出") : Text("点一下打断"))
                Button("挂断") { stores.voice.endVoice() }
                    .font(.label15)
                    .foregroundStyle(Color.canvas)
                    .padding(.horizontal, Space.card)
                    .frame(height: Control.button)
                    .background(Color.ink, in: .capsule)
                    .buttonStyle(PressableStyle())
            } else {
                if voiceInput {
                    holdBar
                        .padding(.trailing, 6)
                } else {
                    ComposerTextView(text: Bindable(stores.composer).draft, focused: $focused, placeholder: placeholder, onSubmit: send)
                        .padding(.vertical, 10)
                        .frame(minHeight: 40)
                        .onChange(of: stores.composer.draft) { stores.chat.draftChanged() }
                }

                Button {
                    switch primaryAction {
                    case .send: send()
                    case .stop: stores.chat.stop()
                    case .voice:
                        focused = false
                        HoldToTalk.prewarm()
                        withAnimation(Motion.small) { voiceInput = true }
                    case .keyboard:
                        withAnimation(Motion.small) { voiceInput = false }
                        focused = true
                    }
                } label: {
                    // 首页唯一一块实心黑：40 的圆，不压过输入框。
                    Image(systemName: primaryAction.symbol)
                        .font(.glyph(primaryAction == .stop ? .small : .regular))
                        .contentTransition(.symbolEffect(.replace))
                        .foregroundStyle(Color.canvas)
                        .frame(width: 40, height: 40)
                        .background(Color.ink, in: .circle)
                }
                .buttonStyle(PressableStyle())
                .accessibilityLabel(primaryAction.label)
            }
        }
        .padding(.leading, stores.voice.phase != nil ? Space.row : voiceInput ? (Control.large - 40) / 2 : Space.card)
        // 发送圆钮 40，四周各让 6，输入框一行时正好 52 高。
        .padding([.trailing, .vertical], (Control.large - 40) / 2)
        .frame(minHeight: Control.large)
        .animation(Motion.small, value: primaryAction)
        .glassSurface(in: .rect(cornerRadius: Control.large / 2, style: .continuous), interactive: false)
    }
}

/// 加号上方的托盘：一排四件物件，下面一行字，点哪件就去哪。
private struct AttachTray: View {
    let onPick: (AttachSource) -> Void

    var body: some View {
        HStack(spacing: Space.row) {
            ForEach(AttachSource.allCases, id: \.self) { source in
                Button { onPick(source) } label: {
                    VStack(spacing: Space.inline) {
                        ClayObjectView(object: source.object, size: 52)
                        Text(source.title).sofyText(.item)
                    }
                    .frame(width: 72)
                    .padding(.vertical, Space.inline)
                    .contentShape(.rect)
                }
                .buttonStyle(PressableStyle())
            }
        }
        .padding(.horizontal, Space.card)
        .padding(.vertical, Space.row)
    }
}

/// 连续语音时输入框里的这一条。
/// 听：声波跟着麦克风真实的音量走，没收到声音就是平的，一看就知道它听没听到。
/// 想：几根短条慢慢呼吸，旁边写"在想"。念：声波退成淡色，写"点一下打断"：她念的时候你说话不算，得点。
struct VoiceWave: View {
    let phase: VoiceController.Phase
    private let meter = VoiceMeter.shared
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            TimelineView(.animation(paused: reduceMotion || phase == .listening)) { timeline in
                let t = timeline.date.timeIntervalSinceReferenceDate
                // 在 Canvas 外面读，音量一变声波就跟着重画。
                let levels = meter.history
                Canvas { context, size in
                    let count = max(12, Int(size.width / 8))
                    let step = size.width / CGFloat(count)
                    let history = levels.suffix(count)
                    let padding = count - history.count
                    // 写着字的时候，中间空出一段给字，声波不从字上穿过去。
                    let gap = phase.label == nil ? 0 : 120.0
                    for i in 0..<count {
                        let x = (CGFloat(i) + 0.5) * step
                        if abs(x - size.width / 2) < gap / 2 { continue }
                        let u = Double(i) / Double(count)
                        let amplitude: Double = switch phase {
                        case .listening: i < padding ? 0 : Double(history[history.startIndex + i - padding])
                        case .thinking: 0.08 + 0.06 * (0.5 + 0.5 * sin(t * 2.4 - u * 5))
                        case .speaking: 0.1 + 0.3 * abs(sin(t * 7 + Double(i) * 0.5)) * (0.5 + 0.5 * sin(t * 2 - u * 6))
                        }
                        let height = max(3, amplitude * size.height * 0.75)
                        let bar = CGRect(x: x - 1.4, y: (size.height - height) / 2, width: 2.8, height: height)
                        context.fill(Path(roundedRect: bar, cornerRadius: bar.width / 2),
                                     with: .color(.ink.opacity(phase == .listening ? 1 : 0.18)))
                    }
                }
            }
            if let label = phase.label {
                Text(label)
                    .sofyText(.caption)
                    .transition(.opacity)
            }
        }
        .animation(Motion.fade, value: phase)
    }
}

/// 语音对话里他正在说的话，显示在输入框上方。他停顿下来以后，字后面走一圈进度，走完自动发出；点一下字马上发。
private struct VoiceCaption: View {
    let text: String
    let onSend: () -> Void
    private let meter = VoiceMeter.shared

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(text.isEmpty ? " " : text)
                .bubbleText()
                .multilineTextAlignment(.center)
                .foregroundStyle(Color.ink)
                .contentTransition(.opacity)
            if let started = meter.sendCountdown, !text.isEmpty {
                SendCountdown(started: started)
                    .frame(width: 14, height: 14)
                    .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity)
        .contentShape(.rect)
        .onTapGesture(perform: onSend)
        .accessibilityAddTraits(text.isEmpty ? [] : .isButton)
        .accessibilityHint(text.isEmpty ? Text(verbatim: "") : Text("点一下马上发出"))
        .animation(Motion.fade, value: meter.sendCountdown)
    }
}

/// 停顿后到自动发出这段时间的一圈进度。
private struct SendCountdown: View {
    let started: Date

    var body: some View {
        TimelineView(.animation) { timeline in
            let total = Double(VoiceSession.endOfUtterance.components.seconds) + Double(VoiceSession.endOfUtterance.components.attoseconds) / 1e18
            let progress = min(max(timeline.date.timeIntervalSince(started) / total, 0), 1)
            ZStack {
                Circle().stroke(Color.line, lineWidth: 2)
                Circle()
                    .trim(from: 0, to: progress)
                    .stroke(Color.ink, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
        }
    }
}

extension VoiceController.Phase {
    /// 声波上写的字：听的时候不写，声波自己说明。
    var label: String? {
        switch self {
        case .listening: nil
        case .thinking: String(localized: "在想", comment: "语音对话时声波下的小字：Sofy 在想")
        case .speaking: String(localized: "点一下打断")
        }
    }

    var accessibilityLabel: String {
        switch self {
        case .listening: String(localized: "在听你说")
        case .thinking: String(localized: "Sofy 在想")
        case .speaking: String(localized: "Sofy 在说")
        }
    }
}
