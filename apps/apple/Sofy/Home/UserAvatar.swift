import PhotosUI
import SwiftUI
import os
import SofyWire
import SofyCore
import SofyLog

private let avatarLog = Logger.sofy("avatar")

/// 他自己的头像：主控台刊头上那个（ModulesView 的 Masthead），点了推进头像页。
/// 从相册挑一张（裁成正方形缩到 512 存进 Application Support），或者挑一个默认头像；都没挑就是一个素净的人形。
/// 头像、他的名字、给 Sofy 起的名字都存在服务端，每台设备一样：连上时后端发一份 profile，
/// 这里照着改；他在这台上改了就 set_profile 发上去。没发出去的（离线时改的）记着，下次连上先发。
/// 升级上来第一次连上、服务端还什么都没有时，把这台手机上原来的发上去一次。
@MainActor
@Observable
final class UserAvatarStore {
    static let shared = UserAvatarStore()

    private(set) var image: UIImage?
    /// 挑的默认头像；有照片时照片优先。
    private(set) var preset: AvatarPreset?

    /// 他的名字，主控台的标题。用苹果账号第一次登录时拿到的名，或者他自己填的。改用 rename。
    private(set) var name: String {
        didSet { UserDefaults.standard.set(name, forKey: Self.nameKey) }
    }

    /// 连着后端时由 HomeStores.startInApp 设上：发一条消息，发出去了返回 true。
    @ObservationIgnored var send: ((ClientMessage) async -> Bool)?

    private enum Field: String, CaseIterable { case name, sofyName, avatar }

    private let fileURL = URL.applicationSupportDirectory.appending(path: "user-avatar.jpg")
    private static let presetKey = "userAvatarPreset"
    private static let nameKey = "userName"
    /// 给 Sofy 起的名字，HomeView 里的 @AppStorage("sofy-name") 读同一个。
    static let sofyNameKey = "sofy-name"
    /// 现在这张照片在服务端的 id：一样就不用再下。
    private static let photoIdKey = "userAvatarPhotoId"
    /// 改了还没发上去的几样。
    private static let unsyncedKey = "profileUnsynced"
    /// 第一次连上时已经把这台手机上原来的名字、头像发过了。
    private static let adoptedKey = "profileAdopted"

    private var photoId: String? {
        didSet { UserDefaults.standard.set(photoId, forKey: Self.photoIdKey) }
    }
    private var unsynced: Set<Field> {
        didSet { UserDefaults.standard.set(unsynced.map(\.rawValue), forKey: Self.unsyncedKey) }
    }
    /// 刚把一张照片发上去：服务端回的 profile 里那个新 id 就是它，记下 id 不用再下回来。
    @ObservationIgnored private var uploadingPhoto = false

    private init() {
        // 离线演示（-offline，商店截图用）：免得真名截进商店图里。
        guard !ProcessInfo.processInfo.arguments.contains("-offline") else {
            name = ""
            unsynced = []
            return
        }
        if let data = Data.readIfPresent(fileURL, log: avatarLog) { image = UIImage(data: data) }
        preset = UserDefaults.standard.string(forKey: Self.presetKey).flatMap(AvatarPreset.init(rawValue:))
        name = UserDefaults.standard.string(forKey: Self.nameKey) ?? ""
        photoId = UserDefaults.standard.string(forKey: Self.photoIdKey)
        unsynced = Set((UserDefaults.standard.stringArray(forKey: Self.unsyncedKey) ?? []).compactMap(Field.init(rawValue:)))
    }

    /// 他给 Sofy 起的名字，没起过是空串。
    var sofyName: String {
        let stored = (UserDefaults.standard.string(forKey: Self.sofyNameKey) ?? "").trimmingCharacters(in: .whitespaces)
        return stored == "Sofy" ? "" : stored
    }

    /// 苹果登录给的名字：他还没填过才用。苹果只在第一次授权时给。
    func adoptAppleName(_ appleName: String) {
        let trimmed = appleName.trimmingCharacters(in: .whitespaces)
        guard name.isEmpty, !trimmed.isEmpty else { return }
        rename(trimmed)
    }

    static let nameLimit = 16

    func rename(_ newName: String) {
        let trimmed = String(newName.trimmingCharacters(in: .whitespaces).prefix(Self.nameLimit))
        guard trimmed != name else { return }
        name = trimmed
        publish(.name)
    }

    /// 给 Sofy 起的名字改完了（ProfileSheet 收起时）：输入框已经直接写进了 sofy-name，这里只管发上去。
    func sofyNameEdited(from old: String) {
        guard sofyName != old else { return }
        publish(.sofyName)
    }

    func choose(_ preset: AvatarPreset) {
        setPreset(preset)
        publish(.avatar)
    }

    /// 相册里选的原图：取中间的正方形，缩到 512，存下来。
    func set(from data: Data) {
        guard let original = UIImage(data: data) else { return }
        let side = min(original.size.width, original.size.height)
        let origin = CGPoint(x: (original.size.width - side) / 2, y: (original.size.height - side) / 2)
        let target = CGSize(width: 512, height: 512)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let squared = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            let scale = target.width / side
            original.draw(in: CGRect(x: -origin.x * scale, y: -origin.y * scale, width: original.size.width * scale, height: original.size.height * scale))
        }
        guard let jpeg = squared.jpegData(compressionQuality: 0.85), savePhoto(jpeg) else { return }
        photoId = nil
        publish(.avatar)
    }

    func clear() {
        setPreset(nil)
        publish(.avatar)
    }

    /// 退出登录、删号、清空数据：只扔掉这台设备上的，不动服务端。下次登录照服务端的来。
    func forget() {
        setPreset(nil)
        name = ""
        UserDefaults.standard.removeObject(forKey: Self.sofyNameKey)
        unsynced = []
        UserDefaults.standard.removeObject(forKey: Self.adoptedKey)
    }

    // MARK: 和服务端同步

    /// 连上后服务端发来的、或者别的设备改了以后转来的那一份。还没发上去的那几样以这台为准，先发上去；其余照服务端改。
    func apply(_ profile: WireProfile) async {
        if !UserDefaults.standard.bool(forKey: Self.adoptedKey) {
            // 升级上来第一次连上：服务端没有、这台有的，发上去一次。
            if profile.name == nil, !name.isEmpty { unsynced.insert(.name) }
            if profile.sofyName == nil, !sofyName.isEmpty { unsynced.insert(.sofyName) }
            if profile.avatar == nil, image != nil || preset != nil { unsynced.insert(.avatar) }
            UserDefaults.standard.set(true, forKey: Self.adoptedKey)
        }
        if !unsynced.contains(.name) { name = profile.name ?? "" }
        if !unsynced.contains(.sofyName) {
            if let sofyName = profile.sofyName {
                UserDefaults.standard.set(sofyName, forKey: Self.sofyNameKey)
            } else {
                UserDefaults.standard.removeObject(forKey: Self.sofyNameKey)
            }
        }
        if !unsynced.contains(.avatar) { await applyAvatar(profile.avatar) }
        if !unsynced.isEmpty { await flush() }
    }

    private func applyAvatar(_ avatar: WireProfile.Avatar?) async {
        if let id = avatar?.photo {
            if uploadingPhoto, image != nil {
                // 自己刚发上去的那张。
                uploadingPhoto = false
                photoId = id
                return
            }
            guard id != photoId || image == nil, let data = await Self.download(photo: id), savePhoto(data) else { return }
            photoId = id
        } else {
            setPreset(avatar?.preset.flatMap(AvatarPreset.init(rawValue:)))
        }
    }

    private func publish(_ field: Field) {
        unsynced.insert(field)
        Task { await flush() }
    }

    /// 把改了还没发上去的几样发上去；没连着就等下次连上。
    private func flush() async {
        guard let send, !unsynced.isEmpty else { return }
        let fields = unsynced
        var avatar: OutgoingAvatar?
        if fields.contains(.avatar) {
            if image != nil, let jpeg = Data.readIfPresent(fileURL, log: avatarLog) {
                avatar = OutgoingAvatar(photo: jpeg.base64EncodedString())
            } else {
                avatar = OutgoingAvatar(preset: preset?.rawValue)
            }
        }
        let message = ClientMessage.setProfile(name: fields.contains(.name) ? name : nil,
                                               sofyName: fields.contains(.sofyName) ? sofyName : nil,
                                               avatar: avatar)
        if avatar?.photo != nil { uploadingPhoto = true }
        guard await send(message) else {
            uploadingPhoto = false
            return
        }
        unsynced.subtract(fields)
    }

    private func setPreset(_ preset: AvatarPreset?) {
        removePhoto()
        self.preset = preset
        if let preset {
            UserDefaults.standard.set(preset.rawValue, forKey: Self.presetKey)
        } else {
            UserDefaults.standard.removeObject(forKey: Self.presetKey)
        }
    }

    /// 存一张已经是正方形的头像 JPEG，换掉默认头像。
    private func savePhoto(_ jpeg: Data) -> Bool {
        guard let decoded = UIImage(data: jpeg) else { return false }
        do {
            try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try jpeg.write(to: fileURL, options: .atomic)
            image = decoded
            preset = nil
            UserDefaults.standard.removeObject(forKey: Self.presetKey)
            return true
        } catch {
            avatarLog.error("avatar not saved: \(error.logReason, privacy: .public)")
            return false
        }
    }

    private func removePhoto() {
        FileManager.default.removeIfPresent(fileURL, log: avatarLog)
        image = nil
        photoId = nil
    }

    /// 别的设备上换的照片：GET /images/<id>，要登录。
    private static func download(photo id: String) async -> Data? {
        guard let baseURL = AccountGate.shared.baseURL, let token = SofyAccount.currentToken else { return nil }
        var request = URLRequest(url: baseURL.appending(path: "images/\(id)"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = await avatarLog.attempt("download avatar photo", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return data
    }
}

/// 默认头像：8 个人物 + 8 只小动物，代码黏土画的（见 ClayAvatars.swift）。
/// 存的是 rawValue（person-3、animal-5）。旧版黏土小人也叫 person-N，选过的人会顺延到同一格的新人物。以后加新的往后排，不改旧的名字。
struct AvatarPreset: Hashable, Identifiable {
    enum Kind: String, CaseIterable {
        case person, animal
    }

    static let countPerKind = 8

    let kind: Kind
    /// 从 1 开始。
    let number: Int

    var id: String { rawValue }
    var rawValue: String { "\(kind.rawValue)-\(number)" }
    var label: String {
        kind == .person
            ? String(localized: "默认头像 人物 \(number)", comment: "读屏念的默认头像名字：第几个人物")
            : String(localized: "默认头像 动物 \(number)", comment: "读屏念的默认头像名字：第几个动物")
    }

    init(kind: Kind, number: Int) {
        self.kind = kind
        self.number = number
    }

    init?(rawValue: String) {
        let parts = rawValue.split(separator: "-", maxSplits: 1)
        guard parts.count == 2,
              let kind = Kind(rawValue: String(parts[0])),
              let number = Int(parts[1]),
              (1...Self.countPerKind).contains(number)
        else { return nil }
        self.init(kind: kind, number: number)
    }

    /// 人物在前，动物在后；选头像页四个一排，正好人物两排、动物两排。
    static let all = Kind.allCases.flatMap { kind in (1...countPerKind).map { AvatarPreset(kind: kind, number: $0) } }
}

/// 一个默认头像画出来的样子。
struct AvatarPresetView: View {
    let preset: AvatarPreset
    var size: CGFloat

    var body: some View {
        ClayAvatar(portrait: preset.portrait, tint: preset.tint, size: size)
    }
}

/// 圆形头像：照片、默认头像，都没有就是白底上一个灰色的泥人。
struct UserAvatarView: View {
    var size: CGFloat
    private let store = UserAvatarStore.shared

    var body: some View {
        Group {
            if let image = store.image {
                Image(uiImage: image).resizable().scaledToFill()
            } else if let preset = store.preset {
                AvatarPresetView(preset: preset, size: size)
            } else {
                // 白底：放在主控台的磨砂上，浅灰底的人形几乎看不见。人形是一个灰色的泥人。
                ClayAvatar(portrait: AvatarPreset.blank, tint: .card, size: size)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

/// 选头像：上面是现在的头像，下面一排默认的，最后是从相册选。点了立刻生效。主控台的头像页推进来用。
struct AvatarPicker: View {
    @State private var picked: PhotosPickerItem?
    @State private var picksPhoto = false
    private let store = UserAvatarStore.shared
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 14), count: 4)

    var body: some View {
        VStack(spacing: 22) {
            UserAvatarView(size: 88)
                .padding(.top, 28)
            LazyVGrid(columns: columns, spacing: 14) {
                ForEach(AvatarPreset.all) { preset in
                    presetButton(preset)
                }
            }
            .padding(.horizontal, 8)
            // 相册是一个只有文字的按钮。
            // 点了才去建系统的相册选择器：页面里直接放 PhotosPicker，一推进来就要先把它建好，进页面会卡一下。
            Button { picksPhoto = true } label: {
                Text("从相册选一张")
                    .sofyText(.label)
                    .frame(maxWidth: .infinity)
                    .frame(height: 48)
                    .contentShape(.capsule)
            }
            .buttonStyle(PressableStyle())
            .glassSurface(in: .capsule)
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
        .photosPicker(isPresented: $picksPhoto, selection: $picked, matching: .images)
        .haptic(.select, trigger: store.preset)
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = await avatarLog.attempt("load picked photo", { try await item.loadTransferable(type: Data.self) }) ?? nil {
                    store.set(from: data)
                }
                picked = nil
            }
        }
    }
}

extension AvatarPicker {
    private static let tileSize: CGFloat = 60

    private func presetButton(_ preset: AvatarPreset) -> some View {
        let selected = store.image == nil && store.preset == preset
        return Button { withAnimation(Motion.quick) { store.choose(preset) } } label: {
            AvatarPresetView(preset: preset, size: Self.tileSize)
                .overlay {
                    if selected {
                        Circle().strokeBorder(Color.ink, lineWidth: 2.5).padding(-5)
                    }
                }
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(preset.label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
