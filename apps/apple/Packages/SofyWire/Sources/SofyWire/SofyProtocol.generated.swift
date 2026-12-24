// 由 packages/protocol/scripts/swift.mjs 从 packages/protocol/schema/protocol.schema.json 生成，别手改：改 schema，跑 pnpm gen。
// 怎么叫、怎么解写在 schema 的 "x-swift" 里；生成不了的那几处手写解法在同一个包的 WireSupport.swift，
// 给界面的便利写法（算出来的属性、第一版卡片的换算、映射成 FeedItem）在 App 的 Sofy/Network/SofyProtocol.swift。

import Foundation

// MARK: ClientMessage

public enum ClientMessage: Encodable, Equatable, Sendable {
    /// 连上之后第一条：我手里最后一条的序号，服务端补发后面的。顺带报上设备的时区和语言，Sofy 按它们理解和说出时间；新的客户端还报上自己是什么设备、他在不在看。
    case hello(lastSeq: Int, timezone: String, locale: String, tools: [String])
    case say(text: String, clientId: String, images: [OutgoingImage], files: [String], card: String?, voiceSeconds: Int? = nil, via: String? = nil)
    case choose(choiceId: String)
    /// 打开世界页时要列表。
    case listWorlds
    case openWorld(requestId: String, request: OpenWorldRequest)
    case acceptInvite(inviteId: String, requestId: String)
    /// 从世界回到现实。Sofy 留一张旅程卡片，再说一两句。
    case returned(worldId: String)
    /// 他把一张日程卡加进了手机日历。服务端把卡片标成已添加，推给所有设备。
    case eventAdded(itemId: String)
    /// 这台设备的推送 token。Sofy 主动找他、他又没开着 App 时，用它发推送。
    case pushToken(token: String, environment: String)
    /// 他点了停止：Sofy 正在说的这一句停下，已经说出来的留着。
    case stop
    /// 上一句没回上来，他点了重试：按现在的对话重新回一遍。最后一条不是他说的话时忽略。
    case retry
    /// 打开"接下来"时要还没到点的提醒。日程、计划在对话流里，客户端自己有。
    case listUpcoming
    /// 打开本子"记得的"一页时要 Sofy 记得的事。
    case listMemories
    /// 手机执行完一个工具，把结果交回来。没做成时 error 写原因：permission_denied、unsupported、failed。
    case deviceResult(callId: String, ok: Bool, error: String?, detail: String?)
    /// 打开主控台的工具页时要能力目录。
    case listTools
    /// 添加或移除一项能力。服务端存下来，回一条 toolkit。
    case setTool(id: String, enabled: Bool)
    /// 往上翻到头了，要 beforeSeq 之前的一页。
    case history(beforeSeq: Int)
    /// 他对一张卡（page）的反应。like、dislike 是长按选的「好看」「不要这样」；open 是第一次点开或动手玩，save 是收起来，dismiss 是看过没碰就划走了。服务端记下，调他的模板架。
    case pageSignal(itemId: String, signal: String, distilled: JSONValue?)
    /// 打开主控台的工具页时要 Sofy 学到的东西（偏好和卡片口味）。
    case listLearned
    /// 他在工具页改一条学到的东西：rewrite 改说法（只有偏好能改），confirm 认下一条猜的偏好，remove 删掉。服务端回一条 learned。
    case editLearned(id: String, action: String, text: String?)
    /// 他在记忆页改一条关于他的记忆：rewrite 改说法（改过的算他亲口说的），remove 忘掉。服务端回一条 memories，那一类的概述随后在后台重写。
    case editMemory(id: Int, action: String, text: String?)
    /// 暂停或恢复学习；reset 为 true 时忘掉所有偏好和卡片口味（技能和关于他的记忆不动）。服务端回一条 learned。
    case setLearning(paused: Bool?, reset: Bool)
    /// 打开主控台的工具页时要他的技能。
    case listSkills
    /// 新建或改一个技能，或者只开关它（只给 id 和 enabled）。服务端回一条 skills。
    case setSkill(id: String?, name: String, when: String, steps: String, enabled: Bool)
    /// 只开关一个技能。
    case toggleSkill(id: String, enabled: Bool)
    /// 删掉一个技能。服务端回一条 skills。
    case removeSkill(id: String)
    /// 删掉技能账本里的一笔（记错了）。服务端回一条 skills。
    case removeSkillNote(skillId: String, noteId: Int)
    /// 打开主控台的长期页时要他在看的数（睡眠、步数这些）。服务端回一条 tracked。
    case listTracked
    /// 打开主控台的长期页时要他在追的事。服务端回一条 goals。
    case listGoals
    /// 他在长期页改一件在追的事：update 改给的那几格（空字符串是清掉），done 结束，remove 删掉（日历、定时一起撤）。改过的格子记成他定的，Sofy 不再改。服务端回一条 goals。
    case editGoal(id: String, action: String, title: String?, deadline: String?, rhythm: String?, nextStep: String?, nextAt: String?)
    /// 他在长期页改一块在看的数：rename 改名字（只限他自己报的数），alert 改多少算不对劲（below、above，都不给是撤掉），style 照他的话换个看法（request，不给是恢复默认），remove 不看了。服务端回一条 tracked。
    case editMetric(id: String, action: String, name: String?, below: Double?, above: Double?, request: String?)
    /// 他长按 Sofy 的一条消息点了个表情，或者点同一个取消。只是个轻回应：服务端记进对话，不回话、不进已读和输入中。
    case react(itemId: String, emoji: String?)
    /// 他在主控台上左滑划掉一张卡：收起这张卡，记一笔，Sofy 以后少给这类
    case dismissCard(key: String)
    /// 卡上的视频在手机上放不了（删了、下架了，B 站回 62002 这类）：报上这张卡和试过放不了的视频号。B 站视频服务器验不了，只有 App 知道；Sofy 记下来以后不再挑这些，卡上的视频连备选都放不了就重找、重套这张卡
    case mediaGone(key: String, ids: [String])
    /// 他双击顶栏的 Sofy 拍了她一下。服务端记一行「你拍了拍 Sofy」，Sofy 自己看着办：多数时候不出声，有时拍回去，偶尔回一句很短的话。不进已读和正在输入。
    case nudge
    /// 他在小组件上看了哪些卡：每张在小组件最前面挂了多久（醒着的分钟）、点了几次、最后一次点完做了什么。App 连上或回到前台时交一份完整的，Sofy 排近期时看得到
    case cardAttention(widget: Bool, cards: [WireCardAttention])
    /// App 连上或回到前台时交一份手机此刻的情况，不用弹权限的部分每次都有；位置只在他给过定位权限以后才有（只到城市，坐标截到 0.1 度）。Sofy 想事情时看得到他在哪、那里的天气、手机快没电了这类事
    case deviceContext(battery: Double?, charging: Bool?, lowPower: Bool, place: WirePlace?, calendar: [WireCalendarEvent]?)
    /// 他在近期里点开一张卡看全文：Sofy 记下来，知道这类东西他在意（她替他留意的兴趣靠这个变强变弱）
    case openCard(key: String)
    /// 他点开一张卡看详情（近期、对话、长期都算）：要这张卡的报告。写好了的直接回，没写的开始写、边写边回 card_report（见 apps/api/src/card-report.ts）。
    case readCard(key: String)
    /// 近期页把这一期摆到他眼前了（一期一次）：Sofy 知道他在看，前几期都没看的话到点先不编，等他打开再编
    case editionSeen(id: String)
    /// 他在记忆页说这个不感兴趣了：Sofy 不再照它去找
    case dropInterest(id: String)
    /// 他在这台设备上关掉或打开了 Sofy 的通知。关掉：服务端忘掉这台的推送 token（带了 token 就忘那个，没带就忘这条连接报过的），这条连接也不再弹 notify；打开：这条连接又能弹，推送 token 照常用 push_token、push_register 报。设备自己记住他的选择：关着的时候连上不报推送 token，hello 的 features 里也不报 notify。
    case notifications(on: Bool, token: String?)
    /// 他改了自己的名字、头像，或者给 Sofy 起的名字（每台设备看到的一样）。只带改了的那几样；改完服务端把 profile 发给他连着的每一台设备。
    case setProfile(name: String?, sofyName: String?, avatar: OutgoingAvatar?)

    enum CodingKeys: String, CodingKey { case type, lastSeq, timezone, locale, tools, client, text, clientId, images, files, card, voiceSeconds, via, choiceId, requestId, request, inviteId, worldId, itemId, token, environment, platform, callId, ok, error, detail, id, enabled, beforeSeq, signal, distilled, action, paused, reset, name, when, steps, skillId, noteId, title, deadline, rhythm, nextStep, nextAt, below, above, emoji, key, ids, widget, cards, battery, charging, lowPower, place, calendar, on, sofyName, avatar }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .hello(let lastSeq, let timezone, let locale, let tools):
            try c.encode("hello", forKey: .type)
            try c.encode(lastSeq, forKey: .lastSeq)
            try c.encode(timezone, forKey: .timezone)
            try c.encode(locale, forKey: .locale)
            try c.encode(tools, forKey: .tools)
            try c.encodeIfPresent(ClientMessage.helloClient, forKey: .client)
        case .say(let text, let clientId, let images, let files, let card, let voiceSeconds, let via):
            try c.encode("say", forKey: .type)
            try c.encode(text, forKey: .text)
            try c.encode(clientId, forKey: .clientId)
            if images != [] { try c.encode(images, forKey: .images) }
            if files != [] { try c.encode(files, forKey: .files) }
            try c.encodeIfPresent(card, forKey: .card)
            try c.encodeIfPresent(voiceSeconds, forKey: .voiceSeconds)
            try c.encodeIfPresent(via, forKey: .via)
        case .choose(let choiceId):
            try c.encode("choose", forKey: .type)
            try c.encode(choiceId, forKey: .choiceId)
        case .listWorlds:
            try c.encode("list_worlds", forKey: .type)
        case .openWorld(let requestId, let request):
            try c.encode("open_world", forKey: .type)
            try c.encode(requestId, forKey: .requestId)
            try c.encode(request, forKey: .request)
        case .acceptInvite(let inviteId, let requestId):
            try c.encode("accept_invite", forKey: .type)
            try c.encode(inviteId, forKey: .inviteId)
            try c.encode(requestId, forKey: .requestId)
        case .returned(let worldId):
            try c.encode("returned", forKey: .type)
            try c.encode(worldId, forKey: .worldId)
        case .eventAdded(let itemId):
            try c.encode("event_added", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
        case .pushToken(let token, let environment):
            try c.encode("push_token", forKey: .type)
            try c.encode(token, forKey: .token)
            try c.encode(environment, forKey: .environment)
            try c.encodeIfPresent(ClientMessage.platform, forKey: .platform)
        case .stop:
            try c.encode("stop", forKey: .type)
        case .retry:
            try c.encode("retry", forKey: .type)
        case .listUpcoming:
            try c.encode("list_upcoming", forKey: .type)
        case .listMemories:
            try c.encode("list_memories", forKey: .type)
        case .deviceResult(let callId, let ok, let error, let detail):
            try c.encode("device_result", forKey: .type)
            try c.encode(callId, forKey: .callId)
            try c.encode(ok, forKey: .ok)
            try c.encodeIfPresent(error, forKey: .error)
            try c.encodeIfPresent(detail, forKey: .detail)
        case .listTools:
            try c.encode("list_tools", forKey: .type)
        case .setTool(let id, let enabled):
            try c.encode("set_tool", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(enabled, forKey: .enabled)
        case .history(let beforeSeq):
            try c.encode("history", forKey: .type)
            try c.encode(beforeSeq, forKey: .beforeSeq)
        case .pageSignal(let itemId, let signal, let distilled):
            try c.encode("page_signal", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
            try c.encode(signal, forKey: .signal)
            try c.encodeIfPresent(distilled, forKey: .distilled)
        case .listLearned:
            try c.encode("list_learned", forKey: .type)
        case .editLearned(let id, let action, let text):
            try c.encode("edit_learned", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(action, forKey: .action)
            try c.encodeIfPresent(text, forKey: .text)
        case .editMemory(let id, let action, let text):
            try c.encode("edit_memory", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(action, forKey: .action)
            try c.encodeIfPresent(text, forKey: .text)
        case .setLearning(let paused, let reset):
            try c.encode("set_learning", forKey: .type)
            try c.encodeIfPresent(paused, forKey: .paused)
            if reset != false { try c.encode(reset, forKey: .reset) }
        case .listSkills:
            try c.encode("list_skills", forKey: .type)
        case .setSkill(let id, let name, let when, let steps, let enabled):
            try c.encode("set_skill", forKey: .type)
            try c.encodeIfPresent(id, forKey: .id)
            try c.encode(name, forKey: .name)
            try c.encode(when, forKey: .when)
            try c.encode(steps, forKey: .steps)
            try c.encode(enabled, forKey: .enabled)
        case .toggleSkill(let id, let enabled):
            try c.encode("set_skill", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(enabled, forKey: .enabled)
        case .removeSkill(let id):
            try c.encode("remove_skill", forKey: .type)
            try c.encode(id, forKey: .id)
        case .removeSkillNote(let skillId, let noteId):
            try c.encode("remove_skill_note", forKey: .type)
            try c.encode(skillId, forKey: .skillId)
            try c.encode(noteId, forKey: .noteId)
        case .listTracked:
            try c.encode("list_tracked", forKey: .type)
        case .listGoals:
            try c.encode("list_goals", forKey: .type)
        case .editGoal(let id, let action, let title, let deadline, let rhythm, let nextStep, let nextAt):
            try c.encode("edit_goal", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(action, forKey: .action)
            try c.encodeIfPresent(title, forKey: .title)
            try c.encodeIfPresent(deadline, forKey: .deadline)
            try c.encodeIfPresent(rhythm, forKey: .rhythm)
            try c.encodeIfPresent(nextStep, forKey: .nextStep)
            try c.encodeIfPresent(nextAt, forKey: .nextAt)
        case .editMetric(let id, let action, let name, let below, let above, let request):
            try c.encode("edit_metric", forKey: .type)
            try c.encode(id, forKey: .id)
            try c.encode(action, forKey: .action)
            try c.encodeIfPresent(name, forKey: .name)
            try c.encodeIfPresent(below, forKey: .below)
            try c.encodeIfPresent(above, forKey: .above)
            try c.encodeIfPresent(request, forKey: .request)
        case .react(let itemId, let emoji):
            try c.encode("react", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
            try c.encodeIfPresent(emoji, forKey: .emoji)
        case .dismissCard(let key):
            try c.encode("dismiss_card", forKey: .type)
            try c.encode(key, forKey: .key)
        case .mediaGone(let key, let ids):
            try c.encode("media_gone", forKey: .type)
            try c.encode(key, forKey: .key)
            try c.encode(ids, forKey: .ids)
        case .nudge:
            try c.encode("nudge", forKey: .type)
        case .cardAttention(let widget, let cards):
            try c.encode("card_attention", forKey: .type)
            try c.encode(widget, forKey: .widget)
            try c.encode(cards, forKey: .cards)
        case .deviceContext(let battery, let charging, let lowPower, let place, let calendar):
            try c.encode("device_context", forKey: .type)
            try c.encodeIfPresent(battery, forKey: .battery)
            try c.encodeIfPresent(charging, forKey: .charging)
            try c.encode(lowPower, forKey: .lowPower)
            try c.encodeIfPresent(place, forKey: .place)
            try c.encodeIfPresent(calendar, forKey: .calendar)
        case .openCard(let key):
            try c.encode("open_card", forKey: .type)
            try c.encode(key, forKey: .key)
        case .readCard(let key):
            try c.encode("read_card", forKey: .type)
            try c.encode(key, forKey: .key)
        case .editionSeen(let id):
            try c.encode("edition_seen", forKey: .type)
            try c.encode(id, forKey: .id)
        case .dropInterest(let id):
            try c.encode("drop_interest", forKey: .type)
            try c.encode(id, forKey: .id)
        case .notifications(let on, let token):
            try c.encode("notifications", forKey: .type)
            try c.encode(on, forKey: .on)
            try c.encodeIfPresent(token, forKey: .token)
        case .setProfile(let name, let sofyName, let avatar):
            try c.encode("set_profile", forKey: .type)
            try c.encodeIfPresent(name, forKey: .name)
            try c.encodeIfPresent(sofyName, forKey: .sofyName)
            try c.encodeIfPresent(avatar, forKey: .avatar)
        }
    }
}

// MARK: OpenWorldRequest

/// 开一个新世界：选了推荐里的一项，或者一句话描述想去哪。
public struct OpenWorldRequest: Encodable, Equatable, Sendable {
    public var genreId: String?
    public var presetTitle: String?
    public var wish: String?

    public init(genreId: String? = nil, presetTitle: String? = nil, wish: String? = nil) {
        self.genreId = genreId
        self.presetTitle = presetTitle
        self.wish = wish
    }
}

extension OpenWorldRequest {
    enum CodingKeys: String, CodingKey { case genreId, presetTitle, wish }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(genreId, forKey: .genreId)
        try c.encodeIfPresent(presetTitle, forKey: .presetTitle)
        try c.encodeIfPresent(wish, forKey: .wish)
    }
}

// MARK: OutgoingAvatar

/// set_profile 里换的头像：preset 是挑的默认头像，photo 是相册里挑的照片（正方形、边长 512 以内的 JPEG，base64）。两样都不带是换回素净的人形。
public struct OutgoingAvatar: Encodable, Equatable, Sendable {
    public var preset: String?
    public var photo: String?

    public init(preset: String? = nil, photo: String? = nil) {
        self.preset = preset
        self.photo = photo
    }
}

extension OutgoingAvatar {
    enum CodingKeys: String, CodingKey { case preset, photo }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(preset, forKey: .preset)
        try c.encodeIfPresent(photo, forKey: .photo)
    }
}

// MARK: OutgoingImage

/// 随一句话发出去的照片：缩到长边 1280 的 JPEG，base64。
public struct OutgoingImage: Encodable, Equatable, Sendable {
    public let data: String
    public let width: Int
    public let height: Int

    public init(data: String, width: Int, height: Int) {
        self.data = data
        self.width = width
        self.height = height
    }
}

extension OutgoingImage {
    enum CodingKeys: String, CodingKey { case data, width, height }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(data, forKey: .data)
        try c.encode(width, forKey: .width)
        try c.encode(height, forKey: .height)
    }
}

// MARK: ScreenActivityState

/// 灵动岛和锁屏上「交给 Sofy」那个实时活动的样子（ActivityKit 推送更新里的 aps.content-state）。App 按下操作按钮时以 looking 开始，后端回完话推 answered（apps/api/src/domains/channels/service.ts），过几分钟推 end 收掉。App 的 ScreenActivityAttributes.ContentState 就是这个类型，字段只加不改：老 App 解不开新字段时这条推送会被系统丢掉，岛就停在「正在看」。
public struct ScreenActivityState: Codable, Equatable, Sendable, Hashable {
    /// looking：截图传上去了，Sofy 正在看；answered：办完了。认不得的当 answered。
    public var phase: ScreenActivityState.Phase = .answered
    /// 她的回话（没调 screen_result 时岛上只有这一句），后端截到 160 字。
    public let reply: String
    /// 开始看的时刻（App 开活动时写）：岛上的进度从这时候起走，系统自己动，不用推送。
    public var startedAt: Date?
    /// 这一屏是哪种场景（screen_result 写的），决定岛上的图标和颜色。App 存成字符串，认不得的当 other。
    public var scene: String?
    /// 一句短标题（记了一笔午饭）。
    public var headline: String?
    /// 一眼要看到的数或码（¥38、A12、18:30）。
    public var value: String?
    /// 一行补充（在哪取、几点前）。
    public var detail: String?
    /// 对话里交过来的那一条。
    public var itemId: String?

    public init(phase: ScreenActivityState.Phase = .answered, reply: String, startedAt: Date? = nil, scene: String? = nil, headline: String? = nil, value: String? = nil, detail: String? = nil, itemId: String? = nil) {
        self.phase = phase
        self.reply = reply
        self.startedAt = startedAt
        self.scene = scene
        self.headline = headline
        self.value = value
        self.detail = detail
        self.itemId = itemId
    }
}

extension ScreenActivityState {
    enum CodingKeys: String, CodingKey { case phase, reply, startedAt, scene, headline, value, detail, itemId }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        phase = c.lenient(ScreenActivityState.Phase.self, forKey: .phase) ?? .answered
        reply = try c.decode(String.self, forKey: .reply)
        startedAt = c.wireDateIfPresent(forKey: .startedAt)
        scene = try c.decodeIfPresent(String.self, forKey: .scene)
        headline = try c.decodeIfPresent(String.self, forKey: .headline)
        value = try c.decodeIfPresent(String.self, forKey: .value)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        itemId = try c.decodeIfPresent(String.self, forKey: .itemId)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(phase, forKey: .phase)
        try c.encode(reply, forKey: .reply)
        try c.encodeIfPresent(startedAt.map { wireDateString($0) }, forKey: .startedAt)
        try c.encodeIfPresent(scene, forKey: .scene)
        try c.encodeIfPresent(headline, forKey: .headline)
        try c.encodeIfPresent(value, forKey: .value)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(itemId, forKey: .itemId)
    }
}

extension ScreenActivityState {
    /// looking：截图传上去了，Sofy 正在看；answered：办完了。认不得的当 answered。
    public enum Phase: String, Codable, Sendable, Hashable {
        case looking
        case answered
    }
}

// MARK: ServerMessage

public enum ServerMessage: Codable, Equatable, Sendable {
    /// 回应 hello：lastSeq 之后的条目，加上当前状态。lastSeq 是 0（刚打开，手里没有）或者落下太多时，只给最近一页，replace 为 true。
    case sync(items: [WireItem], replace: Bool, hasMore: Bool, flags: [String: Bool])
    /// 新的一条。正在生成的回复先以空内容出现，随后用 delta 补字，done 收尾。
    case item(WireItem)
    /// 正在生成的那条追加的文字，接在最后一段后面。
    case delta(itemId: String, text: String)
    /// 生成结束，带上这一条的最终内容，客户端以它为准。
    case done(WireItem)
    /// 撤掉一条，并结束这一轮回复。用于 Sofy 只做了事、没说话时留下的空气泡。
    case remove(itemId: String)
    case state(thinking: Bool, replying: Bool?)
    /// 出错了。带 itemId 时表示那条正在生成的回复作废，客户端把它移除。
    case error(code: String, message: String, itemId: String?)
    case worlds(worlds: [WireWorldSummary], catalog: [WireCatalogEntry])
    /// 世界开好了（或者开始生成了），客户端去连它。
    case worldOpened(requestId: String, worldId: String)
    /// 还没到点的提醒，按时间先后。
    case upcoming([WireReminder])
    /// 记忆页：Sofy 对他的了解（关于他的事实和他生活里正在进行的事），按类分好；每类有一段 Sofy 写的概述。偏好另走 learned。
    case memories([WireMemory], sections: [WireMemorySection], people: [WirePerson])
    /// 请这台手机执行一个工具（日历这类只有手机能做的事），执行完回 device_result。input 的形状由工具决定：calendar.add_event 是一个日程（title、start、end、allDay、timezone、location、notes）。
    case deviceCall(DeviceCall)
    /// 能力目录：Sofy 能接上的每一项能力，以及他开了哪些。
    case toolkit([WireConnector])
    /// 他点了连接一个要登录账号的插件（Notion、滴答清单）：url 是对方的登录授权页，App 用系统登录窗口打开，登录完跳回 sofy://connected?connector=<id>&ok=1|0；连不了时给 error（按他的界面语言写好的一句）。连上以后服务端照常发 toolkit。
    case accountAuth(connector: String, url: URL?, error: String?)
    /// 回应 history：beforeSeq 之前的一页，按时间正序。
    case history(items: [WireItem], hasMore: Bool)
    /// Sofy 学到的东西，记忆页「你的偏好」那一段。
    case learned([WireLearned], paused: Bool)
    /// 他的技能，工具页「技能」一段。
    case skills([WireSkill], starters: [WireSkillStarter])
    /// 他在长期里看的数：一个数一块方块。改了要看什么（track_metric）、手表推了新数据都会再发一次。
    case tracked(WireTracked)
    /// 他在追的事（还没结束的），新的在前。Sofy 记下、改了、他在页面上改了都会再发一次。
    case goals([WireGoal])
    /// 近期最近几天的各期，新的在前。连上时发一次，编好新的一期再发一次。
    case editions([WireEdition], watching: [String], interests: [WireInterest])
    /// 他的名字、头像和给 Sofy 起的名字。连上时发一次，哪台设备改了再发给每一台。没设过的不带。
    case profile(WireProfile)
    /// 连上时先发：主控台上所有还摆着的卡（每个 key 只给最新那张），不管写在多早。主控台不再只靠对话最近那一页拼。之后卡的改动照旧逐条推 item、remove。
    case shelf([WireItem])
    /// 一张卡的详情报告（Markdown）。写的时候每隔一会儿发一次到目前为止的全文（done 为 false），写完发一次 done 为 true 的；写不了时 done 为 true、带 error（按他的语言写好的一句），App 退回显示卡上的内容块。
    case cardReport(WireCardReport)
    /// 新版后端多了 App 还不认识的 type：认出来的名字，交给调用的一方跳过。
    case unknown(String)

    enum CodingKeys: String, CodingKey { case type, items, replace, hasMore, flags, item, itemId, text, state, code, message, worlds, catalog, requestId, worldId, reminders, sections, people, input, connectors, connector, url, error, paused, starters, goals, editions, watching, interests }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "sync": self = .sync(items: try c.decode([Lenient<WireItem>].self, forKey: .items).compactMap(\.value), replace: try c.decodeIfPresent(Bool.self, forKey: .replace) ?? false, hasMore: try c.decodeIfPresent(Bool.self, forKey: .hasMore) ?? false, flags: c.lenient([String: Bool].self, forKey: .flags) ?? [:])
        case "item": self = .item(try c.decode(WireItem.self, forKey: .item))
        case "delta": self = .delta(itemId: try c.decode(String.self, forKey: .itemId), text: try c.decode(String.self, forKey: .text))
        case "done": self = .done(try c.decode(WireItem.self, forKey: .item))
        case "remove": self = .remove(itemId: try c.decode(String.self, forKey: .itemId))
        case "state": self = .state(thinking: try Self.decodeThinking(decoder), replying: try Self.decodeReplying(decoder))
        case "error": self = .error(code: try c.decode(String.self, forKey: .code), message: try c.decode(String.self, forKey: .message), itemId: try c.decodeIfPresent(String.self, forKey: .itemId))
        case "worlds": self = .worlds(worlds: try c.decode([WireWorldSummary].self, forKey: .worlds), catalog: try c.decode([WireCatalogEntry].self, forKey: .catalog))
        case "world_opened": self = .worldOpened(requestId: try c.decode(String.self, forKey: .requestId), worldId: try c.decode(String.self, forKey: .worldId))
        case "upcoming": self = .upcoming(try c.decode([WireReminder].self, forKey: .reminders))
        case "memories": self = .memories(try c.decode([WireMemory].self, forKey: .items), sections: try c.decodeIfPresent([WireMemorySection].self, forKey: .sections) ?? [], people: try c.decodeIfPresent([WirePerson].self, forKey: .people) ?? [])
        case "device_call": self = .deviceCall(try Self.decodeDeviceCall(decoder))
        case "toolkit": self = .toolkit(try c.decode([WireConnector].self, forKey: .connectors))
        case "account_auth": self = .accountAuth(connector: try c.decode(String.self, forKey: .connector), url: try c.decodeIfPresent(String.self, forKey: .url).flatMap { URL(string: $0) }, error: try c.decodeIfPresent(String.self, forKey: .error))
        case "history": self = .history(items: try c.decode([Lenient<WireItem>].self, forKey: .items).compactMap(\.value), hasMore: try c.decode(Bool.self, forKey: .hasMore))
        case "learned": self = .learned(try c.decode([WireLearned].self, forKey: .items), paused: try c.decodeIfPresent(Bool.self, forKey: .paused) ?? false)
        case "skills": self = .skills(try c.decode([WireSkill].self, forKey: .items), starters: c.lenient([WireSkillStarter].self, forKey: .starters) ?? [])
        case "tracked": self = .tracked(try WireTracked(from: decoder))
        case "goals": self = .goals(try c.decode([Lenient<WireGoal>].self, forKey: .goals).compactMap(\.value))
        case "editions": self = .editions(c.lenient([Lenient<WireEdition>].self, forKey: .editions)?.compactMap(\.value) ?? [], watching: c.lenient([String].self, forKey: .watching) ?? [], interests: c.lenient([WireInterest].self, forKey: .interests) ?? [])
        case "profile": self = .profile(try WireProfile(from: decoder))
        case "shelf": self = .shelf(try c.decode([Lenient<WireItem>].self, forKey: .items).compactMap(\.value))
        case "card_report": self = .cardReport(try WireCardReport(from: decoder))
        case let other: self = .unknown(other)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .sync(let items, let replace, let hasMore, let flags):
            try c.encode("sync", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(replace, forKey: .replace)
            try c.encode(hasMore, forKey: .hasMore)
            try c.encode(flags, forKey: .flags)
        case .item(let item):
            try c.encode("item", forKey: .type)
            try c.encode(item, forKey: .item)
        case .delta(let itemId, let text):
            try c.encode("delta", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
            try c.encode(text, forKey: .text)
        case .done(let item):
            try c.encode("done", forKey: .type)
            try c.encode(item, forKey: .item)
        case .remove(let itemId):
            try c.encode("remove", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
        case .state:
            try c.encode("state", forKey: .type)
            // state：手写解码，编码时不写
        case .error(let code, let message, let itemId):
            try c.encode("error", forKey: .type)
            try c.encode(code, forKey: .code)
            try c.encode(message, forKey: .message)
            try c.encodeIfPresent(itemId, forKey: .itemId)
        case .worlds(let worlds, let catalog):
            try c.encode("worlds", forKey: .type)
            try c.encode(worlds, forKey: .worlds)
            try c.encode(catalog, forKey: .catalog)
        case .worldOpened(let requestId, let worldId):
            try c.encode("world_opened", forKey: .type)
            try c.encode(requestId, forKey: .requestId)
            try c.encode(worldId, forKey: .worldId)
        case .upcoming(let reminders):
            try c.encode("upcoming", forKey: .type)
            try c.encode(reminders, forKey: .reminders)
        case .memories(let items, let sections, let people):
            try c.encode("memories", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(sections, forKey: .sections)
            try c.encode(people, forKey: .people)
        case .deviceCall:
            try c.encode("device_call", forKey: .type)
            // input：手写解码，编码时不写
        case .toolkit(let connectors):
            try c.encode("toolkit", forKey: .type)
            try c.encode(connectors, forKey: .connectors)
        case .accountAuth(let connector, let url, let error):
            try c.encode("account_auth", forKey: .type)
            try c.encode(connector, forKey: .connector)
            try c.encodeIfPresent(url?.absoluteString, forKey: .url)
            try c.encodeIfPresent(error, forKey: .error)
        case .history(let items, let hasMore):
            try c.encode("history", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(hasMore, forKey: .hasMore)
        case .learned(let items, let paused):
            try c.encode("learned", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(paused, forKey: .paused)
        case .skills(let items, let starters):
            try c.encode("skills", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(starters, forKey: .starters)
        case .tracked(let payload):
            try c.encode("tracked", forKey: .type)
            try payload.encode(to: encoder)
        case .goals(let goals):
            try c.encode("goals", forKey: .type)
            try c.encode(goals, forKey: .goals)
        case .editions(let editions, let watching, let interests):
            try c.encode("editions", forKey: .type)
            try c.encode(editions, forKey: .editions)
            try c.encode(watching, forKey: .watching)
            try c.encode(interests, forKey: .interests)
        case .profile(let payload):
            try c.encode("profile", forKey: .type)
            try payload.encode(to: encoder)
        case .shelf(let items):
            try c.encode("shelf", forKey: .type)
            try c.encode(items, forKey: .items)
        case .cardReport(let payload):
            try c.encode("card_report", forKey: .type)
            try payload.encode(to: encoder)
        case .unknown(let other):
            try c.encode(other, forKey: .type)
        }
    }
}

// MARK: WireAttribute

public struct WireAttribute: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let value: Int
    public let max: Int

    public init(id: String, name: String, value: Int, max: Int) {
        self.id = id
        self.name = name
        self.value = value
        self.max = max
    }
}

extension WireAttribute {
    enum CodingKeys: String, CodingKey { case id, name, value, max }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        value = try c.decode(Int.self, forKey: .value)
        max = try c.decode(Int.self, forKey: .max)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(value, forKey: .value)
        try c.encode(max, forKey: .max)
    }
}

// MARK: WireBlock

/// Sofy 气泡里的一段内容。
public enum WireBlock: Codable, Equatable, Sendable {
    case heading(String)
    case paragraph(String)
    case numbered([String])
    case source(symbol: String, title: String)

    enum CodingKeys: String, CodingKey { case type, text, items, symbol, title }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "heading": self = .heading(try c.decode(String.self, forKey: .text))
        case "paragraph": self = .paragraph(try c.decode(String.self, forKey: .text))
        case "numbered": self = .numbered(try c.decode([String].self, forKey: .items))
        case "source": self = .source(symbol: try c.decode(String.self, forKey: .symbol), title: try c.decode(String.self, forKey: .title))
        case let other: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "不认识的 type \(other)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .heading(let text):
            try c.encode("heading", forKey: .type)
            try c.encode(text, forKey: .text)
        case .paragraph(let text):
            try c.encode("paragraph", forKey: .type)
            try c.encode(text, forKey: .text)
        case .numbered(let items):
            try c.encode("numbered", forKey: .type)
            try c.encode(items, forKey: .items)
        case .source(let symbol, let title):
            try c.encode("source", forKey: .type)
            try c.encode(symbol, forKey: .symbol)
            try c.encode(title, forKey: .title)
        }
    }
}

// MARK: WireBody

/// 对话流里一条的内容，按 type 区分。
public enum WireBody: Codable, Equatable, Sendable {
    case timestamp(String)
    /// 换场景时居中的一行地点。
    case scene(String)
    case sofy([WireBlock], userReaction: String?)
    /// 世界里主持人说的话。
    case host(host: String, text: String)
    case user(text: String, clientId: String?, images: [WireImage], files: [WireFile], reaction: String?, voiceSeconds: Int?)
    case choices([WireChoice])
    /// 系统动作（设了提醒、收下了东西），一行小灰字。symbol 是 SF Symbols 名。
    case note(symbol: String, text: String)
    /// 任意门：Sofy 掏出的一扇门，通往一个故事世界。点"去看看"时客户端发 accept_invite。去过之后这张卡就是那个世界的存档，status 写着停在哪。
    case invite(WireInvite)
    /// 从世界回来后，现实对话里留下的旅程卡片。
    case journey(WireJourney)
    /// Sofy 替他写好的一段话（消息、邮件、帖子），卡片上能复制和分享，由他自己发出去。
    case draft(WireDraft)
    /// Sofy 整理好递给他的一份资料（Markdown 文件），对话里是一张文件卡，点开全屏读，能分享出去。
    case document(file: WireFile, summary: String?)
    /// Sofy 列好的一个日程，点"加进日历"时客户端用系统的日历界面加进去，成功后发 event_added。
    case event(WireEvent)
    /// 道具·做计划：把一件事拆成几步，每步可以带时间。
    case plan(WirePlan)
    /// 道具·整理信息：把一堆零散的信息理成几条要点。
    case notes(WireNotes)
    /// AUI 卡片：Sofy 递给他的一件事。只能用这里列出的贴纸、内容块和动作来拼，样式和折叠由客户端按设计规范决定。完整规范
    case card(WireCard)
    /// Sofy 排的一张卡（卡片 1.6）：模型按模板库写的版面，App 的卡片容器用同一个引擎清洗、绘制。先出文字回复，卡随后补上：先是 making，排好了换成 ready。
    case page(WirePage)
    /// 拍一拍，一行居中的小灰字（像微信）。from 是谁拍的：他拍 Sofy，或者 Sofy 拍回他。
    case nudge(fromSofy: Bool)

    enum CodingKeys: String, CodingKey { case type, text, blocks, userReaction, host, clientId, images, files, reaction, voiceSeconds, choices, symbol, file, summary, from }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "timestamp": self = .timestamp(try c.decode(String.self, forKey: .text))
        case "scene": self = .scene(try c.decode(String.self, forKey: .text))
        case "sofy": self = .sofy(try c.decode([Lenient<WireBlock>].self, forKey: .blocks).compactMap(\.value), userReaction: c.lenient(String.self, forKey: .userReaction))
        case "host": self = .host(host: try c.decode(String.self, forKey: .host), text: try c.decode(String.self, forKey: .text))
        case "user": self = .user(text: try c.decode(String.self, forKey: .text), clientId: try c.decodeIfPresent(String.self, forKey: .clientId), images: c.lenient([WireImage].self, forKey: .images) ?? [], files: c.lenient([WireFile].self, forKey: .files) ?? [], reaction: c.lenient(String.self, forKey: .reaction), voiceSeconds: c.lenient(Int.self, forKey: .voiceSeconds))
        case "choices": self = .choices(try c.decode([WireChoice].self, forKey: .choices))
        case "note": self = .note(symbol: try c.decode(String.self, forKey: .symbol), text: try c.decode(String.self, forKey: .text))
        case "invite": self = .invite(try WireInvite(from: decoder))
        case "journey": self = .journey(try WireJourney(from: decoder))
        case "draft": self = .draft(try WireDraft(from: decoder))
        case "document": self = .document(file: try c.decode(WireFile.self, forKey: .file), summary: try c.decodeIfPresent(String.self, forKey: .summary))
        case "event": self = .event(try WireEvent(from: decoder))
        case "plan": self = .plan(try WirePlan(from: decoder))
        case "notes": self = .notes(try WireNotes(from: decoder))
        case "card": self = .card(try WireCard(from: decoder))
        case "page": self = .page(try WirePage(from: decoder))
        case "nudge": self = .nudge(fromSofy: try c.decode(String.self, forKey: .from) == "sofy")
        case let other: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "不认识的 type \(other)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .timestamp(let text):
            try c.encode("timestamp", forKey: .type)
            try c.encode(text, forKey: .text)
        case .scene(let text):
            try c.encode("scene", forKey: .type)
            try c.encode(text, forKey: .text)
        case .sofy(let blocks, let userReaction):
            try c.encode("sofy", forKey: .type)
            try c.encode(blocks, forKey: .blocks)
            try c.encodeIfPresent(userReaction, forKey: .userReaction)
        case .host(let host, let text):
            try c.encode("host", forKey: .type)
            try c.encode(host, forKey: .host)
            try c.encode(text, forKey: .text)
        case .user(let text, let clientId, let images, let files, let reaction, let voiceSeconds):
            try c.encode("user", forKey: .type)
            try c.encode(text, forKey: .text)
            try c.encodeIfPresent(clientId, forKey: .clientId)
            try c.encode(images, forKey: .images)
            try c.encode(files, forKey: .files)
            try c.encodeIfPresent(reaction, forKey: .reaction)
            try c.encodeIfPresent(voiceSeconds, forKey: .voiceSeconds)
        case .choices(let choices):
            try c.encode("choices", forKey: .type)
            try c.encode(choices, forKey: .choices)
        case .note(let symbol, let text):
            try c.encode("note", forKey: .type)
            try c.encode(symbol, forKey: .symbol)
            try c.encode(text, forKey: .text)
        case .invite(let payload):
            try c.encode("invite", forKey: .type)
            try payload.encode(to: encoder)
        case .journey(let payload):
            try c.encode("journey", forKey: .type)
            try payload.encode(to: encoder)
        case .draft(let payload):
            try c.encode("draft", forKey: .type)
            try payload.encode(to: encoder)
        case .document(let file, let summary):
            try c.encode("document", forKey: .type)
            try c.encode(file, forKey: .file)
            try c.encodeIfPresent(summary, forKey: .summary)
        case .event(let payload):
            try c.encode("event", forKey: .type)
            try payload.encode(to: encoder)
        case .plan(let payload):
            try c.encode("plan", forKey: .type)
            try payload.encode(to: encoder)
        case .notes(let payload):
            try c.encode("notes", forKey: .type)
            try payload.encode(to: encoder)
        case .card(let payload):
            try c.encode("card", forKey: .type)
            try payload.encode(to: encoder)
        case .page(let payload):
            try c.encode("page", forKey: .type)
            try payload.encode(to: encoder)
        case .nudge(let fromSofy):
            try c.encode("nudge", forKey: .type)
            try c.encode(fromSofy ? "sofy" : "user", forKey: .from)
        }
    }
}

// MARK: WireCalendarEvent

/// 手机日历里的一件事
public struct WireCalendarEvent: Encodable, Equatable, Sendable {
    public let title: String
    /// 开始时间（ISO 8601）
    public let start: String
    /// 结束时间（ISO 8601）
    public let end: String
    public let allDay: Bool
    public var location: String?

    public init(title: String, start: String, end: String, allDay: Bool, location: String? = nil) {
        self.title = title
        self.start = start
        self.end = end
        self.allDay = allDay
        self.location = location
    }
}

extension WireCalendarEvent {
    enum CodingKeys: String, CodingKey { case title, start, end, allDay, location }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encode(start, forKey: .start)
        try c.encode(end, forKey: .end)
        try c.encode(allDay, forKey: .allDay)
        try c.encodeIfPresent(location, forKey: .location)
    }
}

// MARK: WireCard

/// AUI 卡片：Sofy 递给他的一件事。只能用这里列出的贴纸、内容块和动作来拼，样式和折叠由客户端按设计规范决定。完整规范
public struct WireCard: Codable, Equatable, Sendable {
    /// 可选。同一个 key 再发一次就是更新这张卡（比如计划勾掉一步），客户端按 key 只留最新的一张
    public var key: String?
    /// card 卡片（默认）；tile 方块，只有贴纸、名字和一行详情。大卡只由系统给世界用，不在这里
    public var size: WireCard.Size = .card
    /// 结论，最多两行，建议不超过 16 字
    public var title: String
    /// 在哪、什么时候、为什么，最多两行，建议不超过 40 字
    public var detail: String?
    public var sticker: WireSticker?
    /// 最多 3 块；每块最多 20 项，卡片上按规范折叠，点开详情页看全部
    public var blocks: [WireCardBlock] = []
    /// 最多 2 个，最多一个 primary
    public var actions: [WireCardAction] = []
    /// 除了对话，还放到主控台哪一页。不给就只在对话里
    public var shelf: WireCard.Shelf?
    /// 这件事发生的时间。近期按它分成今天、明天、之后，并排序
    public var at: Date?
    /// 重要程度，1 最重要。rank 3 在近期里折进一行一件的列表
    public var rank: Int?
    /// 在主控台留到什么时候，过了就只留在对话里。放在主控台的卡由服务端补上：有时间的事过了那天就收，没时间的 7 天没动静就收
    public var keepUntil: Date?
    /// 这张卡最后一次新建或更新的时间，主控台上写「几点更新」
    public var updatedAt: Date?
    /// Sofy 在后台自己写的卡：只放主控台，不在对话里出现
    public var hubOnly: Bool = false
    /// 卡上那件黏土物件：name 是物件表里的名字（小写英文，比如 moon、trophy），hint 是中文说法帮着认。App 按名字去物件表取描述、用代码渲染；取不到就不放。
    public var object: WireCard.CardObject?
    /// 卡面的版式：Sofy 写这张卡的同一次生成里顺手挑的卡片 skill 模板和空位，App 的卡片容器用同一个引擎画成卡面（和 page 卡同一套）。没有就按 blocks 画固定样式。整个对象原样交给引擎（Sofy.clean），assets 由 App 当作 page 卡的 assets 交进去。
    public var layout: JSONValue?
    /// 近期卡面：一期编好以后模型把每张卡拆成信息块，后端按用途排成排版描述（apps/api/src/domains/shelf/cards/arrange.ts）；卡的内容变了只重排这一张。layout 是排版描述（纸、大小、积木、贴纸，还有 assets：这张卡取到的图，每张 key、name、kind、src、ratio，网页的另带可选的 icon，是方的站点图标，一期的行里用它、封面用 src），at 是排的时候；卡的 updatedAt 比 at 新就是过期的，App 先画规则卡面。
    public var compose: JSONValue?
    /// 点开有一篇详情报告：后端按这张卡的用途定，外面发生的事（know）、替他挑（decide）、留着看的东西（keep）才写；到点要做的事（do）和他自己的数（track）点开是卡面没放下的内容块，不写报告。
    public var report: Bool = false
    /// 同一轮连着出的几张卡：同一个值、在对话里挨着的卡，客户端排成能左右滑的一组，每张还是完整的一张卡。只出一张时也有，客户端照单张画。
    public var group: String?
    public var event: WireEvent?
    /// 到点在他手机上弹一条本机通知，不用推送服务。只由系统给在追的事用：约好的下一次
    public var remind: WireCard.Remind?
    /// compose 里排卡面的时间。
    public var composedAt: Date?

    public init(key: String? = nil, size: WireCard.Size = .card, title: String, detail: String? = nil, sticker: WireSticker? = nil, blocks: [WireCardBlock] = [], actions: [WireCardAction] = [], shelf: WireCard.Shelf? = nil, at: Date? = nil, rank: Int? = nil, keepUntil: Date? = nil, updatedAt: Date? = nil, hubOnly: Bool = false, object: WireCard.CardObject? = nil, layout: JSONValue? = nil, compose: JSONValue? = nil, report: Bool = false, group: String? = nil, event: WireEvent? = nil, remind: WireCard.Remind? = nil, composedAt: Date? = nil) {
        self.key = key
        self.size = size
        self.title = title
        self.detail = detail
        self.sticker = sticker
        self.blocks = blocks
        self.actions = actions
        self.shelf = shelf
        self.at = at
        self.rank = rank
        self.keepUntil = keepUntil
        self.updatedAt = updatedAt
        self.hubOnly = hubOnly
        self.object = object
        self.layout = layout
        self.compose = compose
        self.report = report
        self.group = group
        self.event = event
        self.remind = remind
        self.composedAt = composedAt
    }
}

extension WireCard {
    enum CodingKeys: String, CodingKey { case key, size, title, detail, subtitle, sticker, blocks, actions, shelf, at, rank, keepUntil, updatedAt, hubOnly, object, layout, compose, report, group, event, remind }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decodeIfPresent(String.self, forKey: .key)
        size = c.lenient(WireCard.Size.self, forKey: .size) ?? .card
        title = try c.decode(String.self, forKey: .title)
        detail = try c.decodeIfPresent(String.self, forKey: .detail) ?? c.decodeIfPresent(String.self, forKey: .subtitle)
        sticker = c.lenient(WireSticker.self, forKey: .sticker)
        blocks = c.lenient([Lenient<WireCardBlock>].self, forKey: .blocks)?.compactMap(\.value) ?? []
        actions = c.lenient([Lenient<WireCardAction>].self, forKey: .actions)?.compactMap(\.value) ?? []
        shelf = try Self.decodeShelf(decoder)
        at = c.wireDateIfPresent(forKey: .at)
        rank = c.lenient(Int.self, forKey: .rank)
        keepUntil = c.wireDateIfPresent(forKey: .keepUntil)
        updatedAt = c.wireDateIfPresent(forKey: .updatedAt)
        hubOnly = c.lenient(Bool.self, forKey: .hubOnly) ?? false
        object = try Self.decodeObject(decoder)
        layout = c.lenient(JSONValue.self, forKey: .layout)
        compose = try Self.decodeCompose(decoder)
        report = c.lenient(Bool.self, forKey: .report) ?? false
        group = c.lenient(String.self, forKey: .group)
        event = c.lenient(WireEvent.self, forKey: .event)
        remind = c.lenient(WireCard.Remind.self, forKey: .remind)
        composedAt = try Self.decodeComposedAt(decoder)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(key, forKey: .key)
        try c.encode(size, forKey: .size)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(sticker, forKey: .sticker)
        try c.encode(blocks, forKey: .blocks)
        try c.encode(actions, forKey: .actions)
        // shelf：手写解码，编码时不写
        try c.encodeIfPresent(at.map { wireDateString($0) }, forKey: .at)
        try c.encodeIfPresent(rank, forKey: .rank)
        try c.encodeIfPresent(keepUntil.map { wireDateString($0) }, forKey: .keepUntil)
        try c.encodeIfPresent(updatedAt.map { wireDateString($0) }, forKey: .updatedAt)
        try c.encode(hubOnly, forKey: .hubOnly)
        // object：手写解码，编码时不写
        try c.encodeIfPresent(layout, forKey: .layout)
        // compose：手写解码，编码时不写
        try c.encode(report, forKey: .report)
        try c.encodeIfPresent(group, forKey: .group)
        try c.encodeIfPresent(event, forKey: .event)
        try c.encodeIfPresent(remind, forKey: .remind)
        // composedAt：手写解码，编码时不写
    }
}

extension WireCard {
    /// 卡上那件黏土物件：name 是物件表里的名字（小写英文，比如 moon、trophy），hint 是中文说法帮着认。App 按名字去物件表取描述、用代码渲染；取不到就不放。
    public struct CardObject: Codable, Equatable, Sendable {
        public let name: String
        public var hint: String?

        public init(name: String, hint: String? = nil) {
            self.name = name
            self.hint = hint
        }
    }

    /// 到点在他手机上弹一条本机通知，不用推送服务。只由系统给在追的事用：约好的下一次
    public struct Remind: Codable, Equatable, Sendable {
        public let at: Date
        /// 通知里 Sofy 说的那句话
        public let text: String

        public init(at: Date, text: String) {
            self.at = at
            self.text = text
        }
    }

    /// 除了对话，还放到主控台哪一页。不给就只在对话里
    public enum Shelf: String, Codable, Sendable {
        case now
        case memory
        case tools
    }

    /// card 卡片（默认）；tile 方块，只有贴纸、名字和一行详情。大卡只由系统给世界用，不在这里
    public enum Size: String, Codable, Sendable {
        case card
        case tile
    }
}

extension WireCard.CardObject {
    enum CodingKeys: String, CodingKey { case name, hint }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        hint = try c.decodeIfPresent(String.self, forKey: .hint)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encodeIfPresent(hint, forKey: .hint)
    }
}

extension WireCard.Remind {
    enum CodingKeys: String, CodingKey { case at, text }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        at = try c.wireDate(forKey: .at)
        text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(wireDateString(at), forKey: .at)
        try c.encode(text, forKey: .text)
    }
}

// MARK: WireCardAction

public struct WireCardAction: Codable, Equatable, Sendable, Identifiable {
    public var id: String
    /// 按钮上的字，不超过 6 字
    public var title: String
    /// 一张卡最多一个 primary，墨色实心
    public var primary: Bool = false
    /// reply：当作他说了 value（不给就说 title）；open：打开 value 里的链接；copy：复制 value；calendar：把卡片的 event 放进系统日历；world：打开 value 指的世界
    public var verb: WireCardAction.Verb
    public var value: String?

    public init(id: String, title: String, primary: Bool = false, verb: WireCardAction.Verb, value: String? = nil) {
        self.id = id
        self.title = title
        self.primary = primary
        self.verb = verb
        self.value = value
    }
}

extension WireCardAction {
    enum CodingKeys: String, CodingKey { case id, title, primary = "style", verb = "do", value }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        primary = try c.decodeIfPresent(String.self, forKey: .primary).map { $0 == "primary" } ?? false
        verb = try c.decode(WireCardAction.Verb.self, forKey: .verb)
        value = try c.decodeIfPresent(String.self, forKey: .value)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encode(primary ? "primary" : "secondary", forKey: .primary)
        try c.encode(verb, forKey: .verb)
        try c.encodeIfPresent(value, forKey: .value)
    }
}

extension WireCardAction {
    /// reply：当作他说了 value（不给就说 title）；open：打开 value 里的链接；copy：复制 value；calendar：把卡片的 event 放进系统日历；world：打开 value 指的世界
    public enum Verb: String, Codable, Sendable {
        case reply
        case `open`
        case copy
        case calendar
        case world
    }
}

// MARK: WireCardAttention

/// 一张卡在小组件上的样子
public struct WireCardAttention: Encodable, Equatable, Sendable {
    public let key: String
    public let title: String
    /// 在小组件最前面挂了多少分钟，夜里不算
    public let shownMinutes: Int
    public let taps: Int
    /// 他在小组件上把它翻过去了几次（右边那串小点）
    public let flips: Int
    /// ISO 8601
    public var lastTapAt: Date?
    /// 最后一次点完：chatted 十分钟内跟 Sofy 说了话，done 做完了
    public var after: String?
    /// 这会儿小组件最前面就是它
    public let leading: Bool

    public init(key: String, title: String, shownMinutes: Int, taps: Int, flips: Int, lastTapAt: Date? = nil, after: String? = nil, leading: Bool) {
        self.key = key
        self.title = title
        self.shownMinutes = shownMinutes
        self.taps = taps
        self.flips = flips
        self.lastTapAt = lastTapAt
        self.after = after
        self.leading = leading
    }
}

extension WireCardAttention {
    enum CodingKeys: String, CodingKey { case key, title, shownMinutes, taps, flips, lastTapAt, after, leading }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(key, forKey: .key)
        try c.encode(title, forKey: .title)
        try c.encode(shownMinutes, forKey: .shownMinutes)
        try c.encode(taps, forKey: .taps)
        try c.encode(flips, forKey: .flips)
        try c.encodeIfPresent(lastTapAt.map { $0.ISO8601Format() }, forKey: .lastTapAt)
        try c.encodeIfPresent(after, forKey: .after)
        try c.encode(leading, forKey: .leading)
    }
}

// MARK: WireCardBlock

/// 卡片里标题下面的内容块。
public enum WireCardBlock: Codable, Equatable, Sendable {
    /// 一段话，卡片上最多 4 行
    case text(String)
    /// 时间行，卡片上最多 4 行
    case rows([WireCardBlock.Row])
    /// 列表，卡片上最多 4 条
    case list([WireCardBlock.ListItem])
    /// 步骤，做完的合成一行，接着显示没做的前 3 步
    case steps([WireCardBlock.Step])
    /// 事实，最多 5 行
    case facts([WireCardBlock.Fact])
    /// 一个大数字
    case figure(value: String, unit: String?, caption: String?)
    /// 别人的原话
    case quote(who: String, text: String)
    /// 几本书：封面、作者、评分、页数，每本一个「选这本」。卡片上最多 3 本
    case books([WireCardBlock.Book])
    /// 在追的事：倒计时、时间走了多少、约好的下一次、现在到哪了、卡在哪。只由系统给在追的事用
    case goal(WireCardBlock.Goal)

    enum CodingKeys: String, CodingKey { case type, text, rows, items, value, unit, caption, who }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "text": self = .text(try c.decode(String.self, forKey: .text))
        case "rows", "times": self = .rows(try c.decode([WireCardBlock.Row].self, forKey: .rows))
        case "list": self = .list(try c.decode([WireCardBlock.ListItem].self, forKey: .items))
        case "steps": self = .steps(try c.decode([WireCardBlock.Step].self, forKey: .items))
        case "facts": self = .facts(try c.decode([WireCardBlock.Fact].self, forKey: .rows))
        case "figure": self = .figure(value: try c.decode(String.self, forKey: .value), unit: try c.decodeIfPresent(String.self, forKey: .unit), caption: try c.decodeIfPresent(String.self, forKey: .caption))
        case "quote": self = .quote(who: try c.decode(String.self, forKey: .who), text: try c.decode(String.self, forKey: .text))
        case "books": self = .books(try c.decode([WireCardBlock.Book].self, forKey: .items))
        case "goal": self = .goal(try WireCardBlock.Goal(from: decoder))
        case let other: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "不认识的 type \(other)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .text(let text):
            try c.encode("text", forKey: .type)
            try c.encode(text, forKey: .text)
        case .rows(let rows):
            try c.encode("rows", forKey: .type)
            try c.encode(rows, forKey: .rows)
        case .list(let items):
            try c.encode("list", forKey: .type)
            try c.encode(items, forKey: .items)
        case .steps(let items):
            try c.encode("steps", forKey: .type)
            try c.encode(items, forKey: .items)
        case .facts(let rows):
            try c.encode("facts", forKey: .type)
            try c.encode(rows, forKey: .rows)
        case .figure(let value, let unit, let caption):
            try c.encode("figure", forKey: .type)
            try c.encode(value, forKey: .value)
            try c.encodeIfPresent(unit, forKey: .unit)
            try c.encodeIfPresent(caption, forKey: .caption)
        case .quote(let who, let text):
            try c.encode("quote", forKey: .type)
            try c.encode(who, forKey: .who)
            try c.encode(text, forKey: .text)
        case .books(let items):
            try c.encode("books", forKey: .type)
            try c.encode(items, forKey: .items)
        case .goal(let payload):
            try c.encode("goal", forKey: .type)
            try payload.encode(to: encoder)
        }
    }
}

extension WireCardBlock {
    public struct Book: Codable, Equatable, Sendable {
        public let title: String
        public var author: String?
        /// 封面图：https 链接，或相对后端地址的路径，比如 covers/s33828853.jpg
        public var cover: String?
        /// 豆瓣评分，满分 10
        public var rating: Double?
        /// 多少人评过
        public var ratingCount: Int?
        public var pages: Int?
        /// 估计读完要多少分钟
        public var minutes: Int?
        public var year: String?
        /// 为什么推荐给他，一两句
        public var note: String?
        /// 豆瓣页面
        public var url: String?

        public init(title: String, author: String? = nil, cover: String? = nil, rating: Double? = nil, ratingCount: Int? = nil, pages: Int? = nil, minutes: Int? = nil, year: String? = nil, note: String? = nil, url: String? = nil) {
            self.title = title
            self.author = author
            self.cover = cover
            self.rating = rating
            self.ratingCount = ratingCount
            self.pages = pages
            self.minutes = minutes
            self.year = year
            self.note = note
            self.url = url
        }
    }

    public struct Fact: Codable, Equatable, Sendable {
        /// 名目，不超过 4 字
        public let label: String
        public let value: String

        public init(label: String, value: String) {
            self.label = label
            self.value = value
        }
    }

    /// 在追的事：倒计时、时间走了多少、约好的下一次、现在到哪了、卡在哪。只由系统给在追的事用
    public struct Goal: Codable, Equatable, Sendable {
        /// 离截止还有几天，0 是今天，负数是已经过了
        public var daysLeft: Int?
        /// 截止那天给人看的说法，比如 12月6日 周六
        public var deadline: String?
        /// 从记下到截止，时间已经走了多少，0 到 1
        public var elapsed: Double?
        public var next: WireCardBlock.Goal.Next?
        /// 现在到哪了
        public var level: String?
        /// 卡在哪
        public var sticking: String?
        /// 这件事是谁的：他替别人在追（孩子、家人、伴侣、学生）时写那个人的名字，和记忆里那个人的名字一致；他自己的事没有这个字段
        public var who: String?

        public init(daysLeft: Int? = nil, deadline: String? = nil, elapsed: Double? = nil, next: WireCardBlock.Goal.Next? = nil, level: String? = nil, sticking: String? = nil, who: String? = nil) {
            self.daysLeft = daysLeft
            self.deadline = deadline
            self.elapsed = elapsed
            self.next = next
            self.level = level
            self.sticking = sticking
            self.who = who
        }
    }

    public struct ListItem: Codable, Equatable, Sendable {
        public let text: String
        /// 一行详情，可选
        public var detail: String?
        /// 这一条配的图：卡上取到的图里同名的那张（点开的详情每条配一张小图）
        public var image: String?

        public init(text: String, detail: String? = nil, image: String? = nil) {
            self.text = text
            self.detail = detail
            self.image = image
        }
    }

    public struct Row: Codable, Equatable, Sendable {
        /// HH:mm，或 周六、27 日 这类短时间
        public let time: String
        public let title: String
        /// 一行详情，可选
        public var detail: String?

        public init(time: String, title: String, detail: String? = nil) {
            self.time = time
            self.title = title
            self.detail = detail
        }
    }

    public struct Step: Codable, Equatable, Sendable {
        public let text: String
        /// 一行详情，可选
        public var detail: String?
        public var done: Bool?

        public init(text: String, detail: String? = nil, done: Bool? = nil) {
            self.text = text
            self.detail = detail
            self.done = done
        }
    }
}

extension WireCardBlock.Book {
    enum CodingKeys: String, CodingKey { case title, author, cover, rating, ratingCount, pages, minutes, year, note, url }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decode(String.self, forKey: .title)
        author = try c.decodeIfPresent(String.self, forKey: .author)
        cover = try c.decodeIfPresent(String.self, forKey: .cover)
        rating = try c.decodeIfPresent(Double.self, forKey: .rating)
        ratingCount = try c.decodeIfPresent(Int.self, forKey: .ratingCount)
        pages = try c.decodeIfPresent(Int.self, forKey: .pages)
        minutes = try c.decodeIfPresent(Int.self, forKey: .minutes)
        year = try c.decodeIfPresent(String.self, forKey: .year)
        note = try c.decodeIfPresent(String.self, forKey: .note)
        url = try c.decodeIfPresent(String.self, forKey: .url)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(author, forKey: .author)
        try c.encodeIfPresent(cover, forKey: .cover)
        try c.encodeIfPresent(rating, forKey: .rating)
        try c.encodeIfPresent(ratingCount, forKey: .ratingCount)
        try c.encodeIfPresent(pages, forKey: .pages)
        try c.encodeIfPresent(minutes, forKey: .minutes)
        try c.encodeIfPresent(year, forKey: .year)
        try c.encodeIfPresent(note, forKey: .note)
        try c.encodeIfPresent(url, forKey: .url)
    }
}

extension WireCardBlock.Fact {
    enum CodingKeys: String, CodingKey { case label, value }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = try c.decode(String.self, forKey: .label)
        value = try c.decode(String.self, forKey: .value)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(label, forKey: .label)
        try c.encode(value, forKey: .value)
    }
}

extension WireCardBlock.Goal {
    enum CodingKeys: String, CodingKey { case daysLeft, deadline, elapsed, next, level, sticking, who }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        daysLeft = try c.decodeIfPresent(Int.self, forKey: .daysLeft)
        deadline = try c.decodeIfPresent(String.self, forKey: .deadline)
        elapsed = try c.decodeIfPresent(Double.self, forKey: .elapsed)
        next = try c.decodeIfPresent(WireCardBlock.Goal.Next.self, forKey: .next)
        level = try c.decodeIfPresent(String.self, forKey: .level)
        sticking = try c.decodeIfPresent(String.self, forKey: .sticking)
        who = try c.decodeIfPresent(String.self, forKey: .who)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(daysLeft, forKey: .daysLeft)
        try c.encodeIfPresent(deadline, forKey: .deadline)
        try c.encodeIfPresent(elapsed, forKey: .elapsed)
        try c.encodeIfPresent(next, forKey: .next)
        try c.encodeIfPresent(level, forKey: .level)
        try c.encodeIfPresent(sticking, forKey: .sticking)
        try c.encodeIfPresent(who, forKey: .who)
    }
}

extension WireCardBlock.Goal {
    public struct Next: Codable, Equatable, Sendable {
        /// 给人看的时间，比如 明晚 8:00
        public let when: String
        public var what: String?

        public init(when: String, what: String? = nil) {
            self.when = when
            self.what = what
        }
    }
}

extension WireCardBlock.Goal.Next {
    enum CodingKeys: String, CodingKey { case when, what }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        when = try c.decode(String.self, forKey: .when)
        what = try c.decodeIfPresent(String.self, forKey: .what)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(when, forKey: .when)
        try c.encodeIfPresent(what, forKey: .what)
    }
}

extension WireCardBlock.ListItem {
    enum CodingKeys: String, CodingKey { case text, detail, image }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        text = try c.decode(String.self, forKey: .text)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        image = try c.decodeIfPresent(String.self, forKey: .image)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(image, forKey: .image)
    }
}

extension WireCardBlock.Row {
    enum CodingKeys: String, CodingKey { case time, title, detail }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        time = try c.decode(String.self, forKey: .time)
        title = try c.decode(String.self, forKey: .title)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(time, forKey: .time)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(detail, forKey: .detail)
    }
}

extension WireCardBlock.Step {
    enum CodingKeys: String, CodingKey { case text, detail, when, done }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        text = try c.decode(String.self, forKey: .text)
        detail = try c.decodeIfPresent(String.self, forKey: .detail) ?? c.decodeIfPresent(String.self, forKey: .when)
        done = try c.decodeIfPresent(Bool.self, forKey: .done)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(done, forKey: .done)
    }
}

// MARK: WireCardReport

/// 一张卡的详情报告（Markdown）。写的时候每隔一会儿发一次到目前为止的全文（done 为 false），写完发一次 done 为 true 的；写不了时 done 为 true、带 error（按他的语言写好的一句），App 退回显示卡上的内容块。
public struct WireCardReport: Codable, Equatable, Sendable {
    public let key: String
    /// 到目前为止的全文。正文里用 [1] 这样的编号标出处。
    public var markdown: String = ""
    /// 写着的时候（done 为 false）这一次比上一次多出来的那一截，接在 offset 处（App 可以只往后接、不用每次重画全文）。不认识的 App 照旧用 markdown。
    public var delta: String?
    /// delta 接在 markdown 的第几个字（UTF-16 的长度）以后。
    public var offset: Int?
    /// 正文里引用到的出处，按编号排；写完那一次才齐。
    public var sources: [WireCardReport.Source] = []
    /// 正文里的图（```plate 段），按出现的顺序：每块是一张小卡面（和 CardBody.compose.layout 同一种排版描述，带自己的 assets），App 用画卡面的同一个渲染器画；排不出来、还在取图的是 null，那一处先不画。
    public var plates: [JSONValue?] = []
    public var done: Bool = false
    public var error: String?

    public init(key: String, markdown: String = "", delta: String? = nil, offset: Int? = nil, sources: [WireCardReport.Source] = [], plates: [JSONValue?] = [], done: Bool = false, error: String? = nil) {
        self.key = key
        self.markdown = markdown
        self.delta = delta
        self.offset = offset
        self.sources = sources
        self.plates = plates
        self.done = done
        self.error = error
    }
}

extension WireCardReport {
    enum CodingKeys: String, CodingKey { case key, markdown, delta, offset, sources, plates, done, error }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        markdown = try c.decode(String.self, forKey: .markdown)
        delta = try c.decodeIfPresent(String.self, forKey: .delta)
        offset = try c.decodeIfPresent(Int.self, forKey: .offset)
        sources = c.lenient([Lenient<WireCardReport.Source>].self, forKey: .sources)?.compactMap(\.value) ?? []
        plates = c.lenient([JSONValue?].self, forKey: .plates) ?? []
        done = try c.decode(Bool.self, forKey: .done)
        error = try c.decodeIfPresent(String.self, forKey: .error)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(key, forKey: .key)
        try c.encode(markdown, forKey: .markdown)
        try c.encodeIfPresent(delta, forKey: .delta)
        try c.encodeIfPresent(offset, forKey: .offset)
        try c.encode(sources, forKey: .sources)
        try c.encode(plates, forKey: .plates)
        try c.encode(done, forKey: .done)
        try c.encodeIfPresent(error, forKey: .error)
    }
}

extension WireCardReport {
    public struct Source: Codable, Equatable, Sendable {
        public let n: Int
        public let title: String
        public let url: URL
        public var site: String?
        /// 发布日期 YYYY-MM-DD
        public var date: String?

        public init(n: Int, title: String, url: URL, site: String? = nil, date: String? = nil) {
            self.n = n
            self.title = title
            self.url = url
            self.site = site
            self.date = date
        }
    }
}

extension WireCardReport.Source {
    enum CodingKeys: String, CodingKey { case n, title, url, site, date }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        n = try c.decode(Int.self, forKey: .n)
        title = try c.decode(String.self, forKey: .title)
        url = try c.decode(URL.self, forKey: .url)
        site = try c.decodeIfPresent(String.self, forKey: .site)
        date = try c.decodeIfPresent(String.self, forKey: .date)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(n, forKey: .n)
        try c.encode(title, forKey: .title)
        try c.encode(url.absoluteString, forKey: .url)
        try c.encodeIfPresent(site, forKey: .site)
        try c.encodeIfPresent(date, forKey: .date)
    }
}

// MARK: WireCatalogEntry

/// 世界页"推荐"里的一项：一个题材下的预设剧本，或者题材本身。
public struct WireCatalogEntry: Codable, Equatable, Sendable {
    public let genreId: String
    public let genreName: String
    public var presetTitle: String?
    public let title: String
    public let description: String
    public let tags: [String]
    public let host: WireHost

    public init(genreId: String, genreName: String, presetTitle: String? = nil, title: String, description: String, tags: [String], host: WireHost) {
        self.genreId = genreId
        self.genreName = genreName
        self.presetTitle = presetTitle
        self.title = title
        self.description = description
        self.tags = tags
        self.host = host
    }
}

extension WireCatalogEntry {
    enum CodingKeys: String, CodingKey { case genreId, genreName, presetTitle, title, description, tags, host }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        genreId = try c.decode(String.self, forKey: .genreId)
        genreName = try c.decode(String.self, forKey: .genreName)
        presetTitle = try c.decodeIfPresent(String.self, forKey: .presetTitle)
        title = try c.decode(String.self, forKey: .title)
        description = try c.decode(String.self, forKey: .description)
        tags = try c.decode([String].self, forKey: .tags)
        host = try c.decode(WireHost.self, forKey: .host)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(genreId, forKey: .genreId)
        try c.encode(genreName, forKey: .genreName)
        try c.encodeIfPresent(presetTitle, forKey: .presetTitle)
        try c.encode(title, forKey: .title)
        try c.encode(description, forKey: .description)
        try c.encode(tags, forKey: .tags)
        try c.encode(host, forKey: .host)
    }
}

// MARK: WireCharacter

/// 玩家魂穿成的那个人。
public struct WireCharacter: Codable, Equatable, Sendable {
    public let name: String
    public let identity: String
    public let background: String
    public let attributes: [WireAttribute]
    public let healthName: String
    public let hp: Int
    public let maxHp: Int
    public let energyName: String
    public let energy: Int
    public let maxEnergy: Int
    public let currencyName: String
    public let money: Int
    public let level: String
    public let reputation: Int
    public let statusEffects: [String]
    public let relationships: [WireRelationship]
    public let inventory: [WireItemView]

    public init(name: String, identity: String, background: String, attributes: [WireAttribute], healthName: String, hp: Int, maxHp: Int, energyName: String, energy: Int, maxEnergy: Int, currencyName: String, money: Int, level: String, reputation: Int, statusEffects: [String], relationships: [WireRelationship], inventory: [WireItemView]) {
        self.name = name
        self.identity = identity
        self.background = background
        self.attributes = attributes
        self.healthName = healthName
        self.hp = hp
        self.maxHp = maxHp
        self.energyName = energyName
        self.energy = energy
        self.maxEnergy = maxEnergy
        self.currencyName = currencyName
        self.money = money
        self.level = level
        self.reputation = reputation
        self.statusEffects = statusEffects
        self.relationships = relationships
        self.inventory = inventory
    }
}

extension WireCharacter {
    enum CodingKeys: String, CodingKey { case name, identity, background, attributes, healthName, hp, maxHp, energyName, energy, maxEnergy, currencyName, money, level, reputation, statusEffects, relationships, inventory }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        identity = try c.decode(String.self, forKey: .identity)
        background = try c.decode(String.self, forKey: .background)
        attributes = try c.decode([WireAttribute].self, forKey: .attributes)
        healthName = try c.decode(String.self, forKey: .healthName)
        hp = try c.decode(Int.self, forKey: .hp)
        maxHp = try c.decode(Int.self, forKey: .maxHp)
        energyName = try c.decode(String.self, forKey: .energyName)
        energy = try c.decode(Int.self, forKey: .energy)
        maxEnergy = try c.decode(Int.self, forKey: .maxEnergy)
        currencyName = try c.decode(String.self, forKey: .currencyName)
        money = try c.decode(Int.self, forKey: .money)
        level = try c.decode(String.self, forKey: .level)
        reputation = try c.decode(Int.self, forKey: .reputation)
        statusEffects = try c.decode([String].self, forKey: .statusEffects)
        relationships = try c.decode([WireRelationship].self, forKey: .relationships)
        inventory = try c.decode([WireItemView].self, forKey: .inventory)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(identity, forKey: .identity)
        try c.encode(background, forKey: .background)
        try c.encode(attributes, forKey: .attributes)
        try c.encode(healthName, forKey: .healthName)
        try c.encode(hp, forKey: .hp)
        try c.encode(maxHp, forKey: .maxHp)
        try c.encode(energyName, forKey: .energyName)
        try c.encode(energy, forKey: .energy)
        try c.encode(maxEnergy, forKey: .maxEnergy)
        try c.encode(currencyName, forKey: .currencyName)
        try c.encode(money, forKey: .money)
        try c.encode(level, forKey: .level)
        try c.encode(reputation, forKey: .reputation)
        try c.encode(statusEffects, forKey: .statusEffects)
        try c.encode(relationships, forKey: .relationships)
        try c.encode(inventory, forKey: .inventory)
    }
}

// MARK: WireChoice

public struct WireChoice: Codable, Equatable, Sendable {
    public let id: String
    public let title: String
    /// 一句话说清这个方案（几点、多久、做什么）。选项是几个方案、他挑一个带走时才有，App 把它们画成一排票根。
    public var detail: String?
    public let emphasis: String

    public init(id: String, title: String, detail: String? = nil, emphasis: String) {
        self.id = id
        self.title = title
        self.detail = detail
        self.emphasis = emphasis
    }
}

extension WireChoice {
    enum CodingKeys: String, CodingKey { case id, title, detail, emphasis }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        emphasis = try c.decode(String.self, forKey: .emphasis)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encode(emphasis, forKey: .emphasis)
    }
}

// MARK: WireClientInfo

/// hello 里报的设备信息。iPhone 报平台、App 版本和这个包从哪来（WireClientInfo.iPhone，BuildChannel）；Mac 先不报，后端照旧当成 iPhone。
public struct WireClientInfo: Encodable, Equatable, Sendable {
    public let platform: String
    /// App 的版本号；网页版是构建号。排查用。
    public let app: String
    /// 客户端认得的协议版本（@sofy/protocol 的 PROTOCOL_VERSION）。后端按它决定发不发新东西。
    public var `protocol`: Int?
    /// 客户端会的新东西。notify：开着但没在看的时候，能自己弹系统通知（收 notify 消息）。
    public var features: [String]?
    /// 设备的名字，比如「Windows 电脑」「Chrome 网页版」，给他在设置里认。
    public var device: String?
    /// 这个包从哪来：debug 是 Xcode 装的，testflight 是 TestFlight 的，appstore 是 App Store 正式版。一个号只要有一次从 appstore 连上，后端就永久记成正式版用户，管理口不能看他的内容。不报（老包、网页、安卓、电脑版）当成测试包。
    public var channel: String?

    public init(platform: String, app: String, `protocol`: Int? = nil, features: [String]? = nil, device: String? = nil, channel: String? = nil) {
        self.platform = platform
        self.app = app
        self.`protocol` = `protocol`
        self.features = features
        self.device = device
        self.channel = channel
    }
}

extension WireClientInfo {
    enum CodingKeys: String, CodingKey { case platform, app, `protocol`, features, device, channel }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(platform, forKey: .platform)
        try c.encode(app, forKey: .app)
        try c.encodeIfPresent(`protocol`, forKey: .`protocol`)
        try c.encodeIfPresent(features, forKey: .features)
        try c.encodeIfPresent(device, forKey: .device)
        try c.encodeIfPresent(channel, forKey: .channel)
    }
}

// MARK: WireConnector

/// 一个插件（连接器）：要连接或授权的外部能力，像 MCP。以后加新的插件只加目录，不改页面。
public struct WireConnector: Codable, Equatable, Sendable, Hashable, Identifiable {
    public let id: String
    public let title: String
    /// 一句话说它能帮你做什么。
    public let blurb: String
    /// 谁提供的，比如 DeepSeek、iPhone。
    public let by: String
    /// SF Symbol 名。
    public let symbol: String
    /// 它能做的几件事，一条一句。
    public let abilities: [String]
    /// 它会碰到你的什么、碰不到什么。
    public var privacy: String?
    /// on 已打开；off 没打开；soon 还没做好；builtin Sofy 自带、一直开着，不用连也断不开（节假日、资料库、词典）。要授权的，on 了还要看手机或账号连没连上。
    public var status: WireConnector.Status
    /// 要手机授权的：手机自己查授权状态。
    public var permission: String?
    /// 怎么连：service 开了就能用（Sofy 接好的服务，比如联网搜索）；device 要手机系统授权；account 要登录对方的账号（OAuth，比如飞书，背后是远程 MCP）。link 配一台设备（手表），设备拿一个设备令牌把数据推上来，比如健康数据。
    public var via: String?
    /// 按管什么分组：time 时间和安排，lookup 查资料，around 身体和身边，accounts 你的账号。工具页和插件市场按目录的先后分组排。
    public var group: String?
    /// 这一组的名字，跟着手机的语言。
    public var groupTitle: String?
    /// 工具页上画的黏土物件名（App 的 ClayObject）。App 认不出这个名字时按插件 id 和名字自己挑。
    public var objectName: String?

    public init(id: String, title: String, blurb: String, by: String, symbol: String, abilities: [String], privacy: String? = nil, status: WireConnector.Status, permission: String? = nil, via: String? = nil, group: String? = nil, groupTitle: String? = nil, objectName: String? = nil) {
        self.id = id
        self.title = title
        self.blurb = blurb
        self.by = by
        self.symbol = symbol
        self.abilities = abilities
        self.privacy = privacy
        self.status = status
        self.permission = permission
        self.via = via
        self.group = group
        self.groupTitle = groupTitle
        self.objectName = objectName
    }
}

extension WireConnector {
    enum CodingKeys: String, CodingKey { case id, title, blurb, by, symbol, abilities, privacy, status, permission, via, group, groupTitle, objectName = "object" }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        blurb = try c.decode(String.self, forKey: .blurb)
        by = try c.decode(String.self, forKey: .by)
        symbol = try c.decode(String.self, forKey: .symbol)
        abilities = try c.decode([String].self, forKey: .abilities)
        privacy = try c.decodeIfPresent(String.self, forKey: .privacy)
        status = try c.decode(WireConnector.Status.self, forKey: .status)
        permission = try c.decodeIfPresent(String.self, forKey: .permission)
        via = try c.decodeIfPresent(String.self, forKey: .via)
        group = try c.decodeIfPresent(String.self, forKey: .group)
        groupTitle = try c.decodeIfPresent(String.self, forKey: .groupTitle)
        objectName = try c.decodeIfPresent(String.self, forKey: .objectName)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encode(blurb, forKey: .blurb)
        try c.encode(by, forKey: .by)
        try c.encode(symbol, forKey: .symbol)
        try c.encode(abilities, forKey: .abilities)
        try c.encodeIfPresent(privacy, forKey: .privacy)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(permission, forKey: .permission)
        try c.encodeIfPresent(via, forKey: .via)
        try c.encodeIfPresent(group, forKey: .group)
        try c.encodeIfPresent(groupTitle, forKey: .groupTitle)
        try c.encodeIfPresent(objectName, forKey: .objectName)
    }
}

extension WireConnector {
    /// on 已打开；off 没打开；soon 还没做好；builtin Sofy 自带、一直开着，不用连也断不开（节假日、资料库、词典）。要授权的，on 了还要看手机或账号连没连上。
    public enum Status: String, Codable, Sendable, Hashable {
        case on
        case off
        case builtin
        case soon
    }
}

// MARK: WireDailyMetrics

/// 一天的指标（MXMetricPayload 里取的）。都是这台设备这一天的。
public struct WireDailyMetrics: Encodable, Equatable, Sendable {
    /// 那一天，YYYY-MM-DD。
    public var day: String?
    /// 冷启动到第一帧的中位数。
    public var launchMs: Double?
    /// 从后台回来的中位数。
    public var resumeMs: Double?
    /// 卡了几次。
    public var hangs: Int?
    /// 卡得最久的那一成有多久。
    public var hangP90Ms: Double?
    /// 峰值内存。
    public var peakMemoryMB: Double?
    /// 前台正常退出几次。
    public var exitsNormal: Int?
    /// 前台异常退出几次（崩溃、被系统杀掉加起来）。
    public var exitsAbnormal: Int?
    /// 异常退出按原因各几次。
    public var exitReasons: WireDailyMetrics.ExitReasons?

    public init(day: String? = nil, launchMs: Double? = nil, resumeMs: Double? = nil, hangs: Int? = nil, hangP90Ms: Double? = nil, peakMemoryMB: Double? = nil, exitsNormal: Int? = nil, exitsAbnormal: Int? = nil, exitReasons: WireDailyMetrics.ExitReasons? = nil) {
        self.day = day
        self.launchMs = launchMs
        self.resumeMs = resumeMs
        self.hangs = hangs
        self.hangP90Ms = hangP90Ms
        self.peakMemoryMB = peakMemoryMB
        self.exitsNormal = exitsNormal
        self.exitsAbnormal = exitsAbnormal
        self.exitReasons = exitReasons
    }
}

extension WireDailyMetrics {
    enum CodingKeys: String, CodingKey { case day, launchMs, resumeMs, hangs, hangP90Ms, peakMemoryMB, exitsNormal, exitsAbnormal, exitReasons }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(day, forKey: .day)
        try c.encodeIfPresent(launchMs, forKey: .launchMs)
        try c.encodeIfPresent(resumeMs, forKey: .resumeMs)
        try c.encodeIfPresent(hangs, forKey: .hangs)
        try c.encodeIfPresent(hangP90Ms, forKey: .hangP90Ms)
        try c.encodeIfPresent(peakMemoryMB, forKey: .peakMemoryMB)
        try c.encodeIfPresent(exitsNormal, forKey: .exitsNormal)
        try c.encodeIfPresent(exitsAbnormal, forKey: .exitsAbnormal)
        try c.encodeIfPresent(exitReasons, forKey: .exitReasons)
    }
}

extension WireDailyMetrics {
    /// 异常退出按原因各几次。
    public struct ExitReasons: Encodable, Equatable, Sendable {
        public var memoryLimit: Int?
        public var memoryPressure: Int?
        public var watchdog: Int?
        public var badAccess: Int?
        public var illegalInstruction: Int?
        public var cpuLimit: Int?
        public var lockedFile: Int?
        public var backgroundTimeout: Int?
        public var other: Int?

        public init(memoryLimit: Int? = nil, memoryPressure: Int? = nil, watchdog: Int? = nil, badAccess: Int? = nil, illegalInstruction: Int? = nil, cpuLimit: Int? = nil, lockedFile: Int? = nil, backgroundTimeout: Int? = nil, other: Int? = nil) {
            self.memoryLimit = memoryLimit
            self.memoryPressure = memoryPressure
            self.watchdog = watchdog
            self.badAccess = badAccess
            self.illegalInstruction = illegalInstruction
            self.cpuLimit = cpuLimit
            self.lockedFile = lockedFile
            self.backgroundTimeout = backgroundTimeout
            self.other = other
        }
    }
}

extension WireDailyMetrics.ExitReasons {
    enum CodingKeys: String, CodingKey { case memoryLimit, memoryPressure, watchdog, badAccess, illegalInstruction, cpuLimit, lockedFile, backgroundTimeout, other }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(memoryLimit, forKey: .memoryLimit)
        try c.encodeIfPresent(memoryPressure, forKey: .memoryPressure)
        try c.encodeIfPresent(watchdog, forKey: .watchdog)
        try c.encodeIfPresent(badAccess, forKey: .badAccess)
        try c.encodeIfPresent(illegalInstruction, forKey: .illegalInstruction)
        try c.encodeIfPresent(cpuLimit, forKey: .cpuLimit)
        try c.encodeIfPresent(lockedFile, forKey: .lockedFile)
        try c.encodeIfPresent(backgroundTimeout, forKey: .backgroundTimeout)
        try c.encodeIfPresent(other, forKey: .other)
    }
}

// MARK: WireDeviceToken

/// 一个设备令牌（明文只在生成时给一次）。
public struct WireDeviceToken: Codable, Equatable, Sendable, Hashable, Identifiable {
    public let id: String
    public let label: String
    public let createdAt: String
    public var lastUsedAt: String?

    public init(id: String, label: String, createdAt: String, lastUsedAt: String? = nil) {
        self.id = id
        self.label = label
        self.createdAt = createdAt
        self.lastUsedAt = lastUsedAt
    }
}

extension WireDeviceToken {
    enum CodingKeys: String, CodingKey { case id, label, createdAt, lastUsedAt }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = try c.decode(String.self, forKey: .label)
        createdAt = try c.decode(String.self, forKey: .createdAt)
        lastUsedAt = try c.decodeIfPresent(String.self, forKey: .lastUsedAt)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(label, forKey: .label)
        try c.encode(createdAt, forKey: .createdAt)
        try c.encodeIfPresent(lastUsedAt, forKey: .lastUsedAt)
    }
}

// MARK: WireDiagnosticReport

/// 一条诊断。crash、hang、cpu、disk、launch 带调用栈；daily 是一天的指标。不收异常的说明文字（里面可能夹着他的数据）。
public struct WireDiagnosticReport: Encodable, Equatable, Sendable {
    /// 排队时起的 id（UUID），重交时服务端按它去重。
    public let id: String
    public let kind: String
    /// MetricKit 那一包的结束时间。
    public let at: Date
    /// 出事时的版本号（MetricKit 的 metaData），和现在的不一样时带。
    public var app: String?
    public var build: String?
    public var os: String?
    public var device: String?
    /// 崩溃的 Mach 异常类型（1 是 EXC_BAD_ACCESS……）。
    public var exceptionType: Int?
    public var exceptionCode: Int?
    /// 崩溃的信号（11 是 SIGSEGV……）。
    public var signal: Int?
    /// ObjC 异常的名字，比如 NSInvalidArgumentException。
    public var exceptionName: String?
    /// 系统给的退出原因，比如 Namespace SIGNAL, Code 0x5。
    public var terminationReason: String?
    /// 卡了多久、启动用了多久。
    public var durationMs: Double?
    /// CPU 异常：用了多少 CPU 时间。
    public var cpuMs: Double?
    /// CPU 异常：采样了多久。
    public var sampledMs: Double?
    /// 写盘异常：写了多少字节。
    public var writesBytes: Double?
    /// MXCallStackTree.jsonRepresentation() 原样，只留出问题的那条线程（threadAttributed）。
    public var callStack: JSONValue?
    public var daily: WireDailyMetrics?

    public init(id: String, kind: String, at: Date, app: String? = nil, build: String? = nil, os: String? = nil, device: String? = nil, exceptionType: Int? = nil, exceptionCode: Int? = nil, signal: Int? = nil, exceptionName: String? = nil, terminationReason: String? = nil, durationMs: Double? = nil, cpuMs: Double? = nil, sampledMs: Double? = nil, writesBytes: Double? = nil, callStack: JSONValue? = nil, daily: WireDailyMetrics? = nil) {
        self.id = id
        self.kind = kind
        self.at = at
        self.app = app
        self.build = build
        self.os = os
        self.device = device
        self.exceptionType = exceptionType
        self.exceptionCode = exceptionCode
        self.signal = signal
        self.exceptionName = exceptionName
        self.terminationReason = terminationReason
        self.durationMs = durationMs
        self.cpuMs = cpuMs
        self.sampledMs = sampledMs
        self.writesBytes = writesBytes
        self.callStack = callStack
        self.daily = daily
    }
}

extension WireDiagnosticReport {
    enum CodingKeys: String, CodingKey { case id, kind, at, app, build, os, device, exceptionType, exceptionCode, signal, exceptionName, terminationReason, durationMs, cpuMs, sampledMs, writesBytes, callStack, daily }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(kind, forKey: .kind)
        try c.encode(wireDateString(at), forKey: .at)
        try c.encodeIfPresent(app, forKey: .app)
        try c.encodeIfPresent(build, forKey: .build)
        try c.encodeIfPresent(os, forKey: .os)
        try c.encodeIfPresent(device, forKey: .device)
        try c.encodeIfPresent(exceptionType, forKey: .exceptionType)
        try c.encodeIfPresent(exceptionCode, forKey: .exceptionCode)
        try c.encodeIfPresent(signal, forKey: .signal)
        try c.encodeIfPresent(exceptionName, forKey: .exceptionName)
        try c.encodeIfPresent(terminationReason, forKey: .terminationReason)
        try c.encodeIfPresent(durationMs, forKey: .durationMs)
        try c.encodeIfPresent(cpuMs, forKey: .cpuMs)
        try c.encodeIfPresent(sampledMs, forKey: .sampledMs)
        try c.encodeIfPresent(writesBytes, forKey: .writesBytes)
        try c.encodeIfPresent(callStack, forKey: .callStack)
        try c.encodeIfPresent(daily, forKey: .daily)
    }
}

// MARK: WireDiagnosticsUpload

/// POST /me/diagnostics 的请求体（要登录）：iPhone 用 MetricKit 收到的崩溃、卡顿、CPU 和写盘异常、启动诊断，和每天一份的指标。先存在手机上，登录后一批批交，一次最多 50 条、256 KB。回 200（不管认没认出每一条）、400、413 手机就删掉这一批；401、5xx、断网留着下次再交。
public struct WireDiagnosticsUpload: Encodable, Equatable, Sendable {
    /// 现在这个 App 的版本号（CFBundleShortVersionString）。每条没写自己的版本时用它。
    public var app: String?
    /// 构建号（CFBundleVersion）。
    public var build: String?
    /// 系统版本，比如 iPhone OS 26.1 (23B85)。
    public var os: String?
    /// 机型代号，比如 iPhone17,1。
    public var device: String?
    public let reports: [WireDiagnosticReport]

    public init(app: String? = nil, build: String? = nil, os: String? = nil, device: String? = nil, reports: [WireDiagnosticReport]) {
        self.app = app
        self.build = build
        self.os = os
        self.device = device
        self.reports = reports
    }
}

extension WireDiagnosticsUpload {
    enum CodingKeys: String, CodingKey { case app, build, os, device, reports }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(app, forKey: .app)
        try c.encodeIfPresent(build, forKey: .build)
        try c.encodeIfPresent(os, forKey: .os)
        try c.encodeIfPresent(device, forKey: .device)
        try c.encode(reports, forKey: .reports)
    }
}

// MARK: WireDraft

/// Sofy 替他写好的一段话（消息、邮件、帖子），卡片上能复制和分享，由他自己发出去。
public struct WireDraft: Codable, Equatable, Sendable {
    /// 卡片标题，比如"给房东的消息"
    public let title: String
    /// 发给谁，比如"房东"，可选
    public var to: String?
    /// 邮件主题，只有邮件才有
    public var subject: String?
    /// 正文，用他的口吻
    public let text: String

    public init(title: String, to: String? = nil, subject: String? = nil, text: String) {
        self.title = title
        self.to = to
        self.subject = subject
        self.text = text
    }
}

extension WireDraft {
    enum CodingKeys: String, CodingKey { case title, to, subject, text }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decode(String.self, forKey: .title)
        to = try c.decodeIfPresent(String.self, forKey: .to)
        subject = try c.decodeIfPresent(String.self, forKey: .subject)
        text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(to, forKey: .to)
        try c.encodeIfPresent(subject, forKey: .subject)
        try c.encode(text, forKey: .text)
    }
}

// MARK: WireEdition

/// 近期的一期：Sofy 早上或晚上替他编的一份。
public struct WireEdition: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: String
    /// 他的本地日期 YYYY-MM-DD
    public let day: String
    public let slot: WireEdition.Slot
    /// 开头一句，也是推送出去的那句
    public let lead: String
    /// 按分量排好的卡，最重的在前
    public let items: [WireEdition.Item]
    public let publishedAt: Date

    public init(id: String, day: String, slot: WireEdition.Slot, lead: String, items: [WireEdition.Item], publishedAt: Date) {
        self.id = id
        self.day = day
        self.slot = slot
        self.lead = lead
        self.items = items
        self.publishedAt = publishedAt
    }
}

extension WireEdition {
    enum CodingKeys: String, CodingKey { case id, day, slot, lead, items, publishedAt }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        day = try c.decode(String.self, forKey: .day)
        slot = try c.decode(WireEdition.Slot.self, forKey: .slot)
        lead = try c.decode(String.self, forKey: .lead)
        items = try c.decode([WireEdition.Item].self, forKey: .items)
        publishedAt = try c.wireDate(forKey: .publishedAt)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(day, forKey: .day)
        try c.encode(slot, forKey: .slot)
        try c.encode(lead, forKey: .lead)
        try c.encode(items, forKey: .items)
        try c.encode(wireDateString(publishedAt), forKey: .publishedAt)
    }
}

extension WireEdition {
    /// 一期里的一件：卡的 key，和编这一期那一刻卡上的字（卡收了以后往回翻还看得到）。
    public struct Item: Codable, Equatable, Sendable, Hashable {
        public let key: String
        public let title: String
        public var detail: String?
        /// Sofy 自己从他的兴趣和近况延伸出去挑的
        public var pick: Bool?
        /// 这件来自哪条线头：App 按兴趣分组用。对话里给的卡、线头已经没了的没有
        public var thread: WireEdition.Thread?

        public init(key: String, title: String, detail: String? = nil, pick: Bool? = nil, thread: WireEdition.Thread? = nil) {
            self.key = key
            self.title = title
            self.detail = detail
            self.pick = pick
            self.thread = thread
        }
    }

    public enum Slot: String, Codable, Sendable, Hashable {
        case morning
        case evening
    }

    /// 一期里一件的来处：线头的 id 和编这一期那一刻它的名字
    public struct Thread: Codable, Equatable, Sendable, Hashable {
        public let id: String
        public let name: String

        public init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }
}

extension WireEdition.Item {
    enum CodingKeys: String, CodingKey { case key, title, detail, pick, thread }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        title = try c.decode(String.self, forKey: .title)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        pick = try c.decodeIfPresent(Bool.self, forKey: .pick)
        thread = c.lenient(WireEdition.Thread.self, forKey: .thread)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(key, forKey: .key)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(pick, forKey: .pick)
        try c.encodeIfPresent(thread, forKey: .thread)
    }
}

extension WireEdition.Thread {
    enum CodingKeys: String, CodingKey { case id, name }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
    }
}

// MARK: WireEvent

/// Sofy 列好的一个日程，点"加进日历"时客户端用系统的日历界面加进去，成功后发 event_added。
public struct WireEvent: Codable, Equatable, Sendable {
    public let title: String
    /// 开始的绝对时间。全天的日程是他所在时区那天的零点
    public let start: Date
    /// 结束的绝对时间。全天的日程是最后一天的零点
    public let end: Date
    public let allDay: Bool
    /// 他的时区（IANA 名），全天的日程按它取日期
    public let timezone: String
    /// 给人看的时间，比如"周三 15:00"，语言跟着对话走
    public var when: String?
    public var location: String?
    public var notes: String?
    /// 他已经加进日历了
    public var added: Bool = false

    public init(title: String, start: Date, end: Date, allDay: Bool, timezone: String, when: String? = nil, location: String? = nil, notes: String? = nil, added: Bool = false) {
        self.title = title
        self.start = start
        self.end = end
        self.allDay = allDay
        self.timezone = timezone
        self.when = when
        self.location = location
        self.notes = notes
        self.added = added
    }
}

extension WireEvent {
    enum CodingKeys: String, CodingKey { case title, start, end, allDay, timezone, when, location, notes, added }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decode(String.self, forKey: .title)
        start = try c.wireDate(forKey: .start)
        end = try c.wireDate(forKey: .end)
        allDay = try c.decode(Bool.self, forKey: .allDay)
        timezone = try c.decode(String.self, forKey: .timezone)
        when = try c.decodeIfPresent(String.self, forKey: .when)
        location = try c.decodeIfPresent(String.self, forKey: .location)
        notes = try c.decodeIfPresent(String.self, forKey: .notes)
        added = try c.decodeIfPresent(Bool.self, forKey: .added) ?? false
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encode(wireDateString(start), forKey: .start)
        try c.encode(wireDateString(end), forKey: .end)
        try c.encode(allDay, forKey: .allDay)
        try c.encode(timezone, forKey: .timezone)
        try c.encodeIfPresent(when, forKey: .when)
        try c.encodeIfPresent(location, forKey: .location)
        try c.encodeIfPresent(notes, forKey: .notes)
        try c.encode(added, forKey: .added)
    }
}

// MARK: WireGoal

/// 他在追的一件事，长期页的「计划」一行（不再从对话流里的卡拼）。
public struct WireGoal: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: String
    public let title: String
    /// 替谁追的（孩子、爸妈）；他自己的没有
    public var who: String?
    /// 截止，他的本地日期 YYYY-MM-DD，有钟点的 YYYY-MM-DDTHH:mm
    public var deadline: String?
    /// 节奏，给人看的说法：每周 3 次，每次 20 分钟
    public var rhythm: String?
    /// 现在到哪了
    public var level: String?
    /// 下一次做的事
    public var nextStep: String?
    /// 约好的下一次，绝对时间
    public var nextAt: Date?
    /// 归哪个话题（长期页的文件夹）：study、interest、life、health、money、work、other。后端定了就照它，没有时 App 按标题猜
    public var topic: String?
    /// 这件事给过他的卡（key），新的在前，最多 6 张：详情页「相关」把它们挂上。从线头来的事才有，按待办里记的线头归属
    public var cards: [String] = []
    public let status: String
    public var createdAt: Date?
    /// 他自己在页面上改过的字段（title、deadline、rhythm、nextStep、nextAt）：Sofy 不再改，只能提议
    public var userSet: [String] = []

    public init(id: String, title: String, who: String? = nil, deadline: String? = nil, rhythm: String? = nil, level: String? = nil, nextStep: String? = nil, nextAt: Date? = nil, topic: String? = nil, cards: [String] = [], status: String, createdAt: Date? = nil, userSet: [String] = []) {
        self.id = id
        self.title = title
        self.who = who
        self.deadline = deadline
        self.rhythm = rhythm
        self.level = level
        self.nextStep = nextStep
        self.nextAt = nextAt
        self.topic = topic
        self.cards = cards
        self.status = status
        self.createdAt = createdAt
        self.userSet = userSet
    }
}

extension WireGoal {
    enum CodingKeys: String, CodingKey { case id, title, who, deadline, rhythm, level, nextStep, nextAt, topic, cards, status, createdAt, userSet }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        who = try c.decodeIfPresent(String.self, forKey: .who)
        deadline = try c.decodeIfPresent(String.self, forKey: .deadline)
        rhythm = try c.decodeIfPresent(String.self, forKey: .rhythm)
        level = try c.decodeIfPresent(String.self, forKey: .level)
        nextStep = try c.decodeIfPresent(String.self, forKey: .nextStep)
        nextAt = c.wireDateIfPresent(forKey: .nextAt)
        topic = try c.decodeIfPresent(String.self, forKey: .topic)
        cards = c.lenient([String].self, forKey: .cards) ?? []
        status = try c.decode(String.self, forKey: .status)
        createdAt = c.wireDateIfPresent(forKey: .createdAt)
        userSet = c.lenient([String].self, forKey: .userSet) ?? []
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(who, forKey: .who)
        try c.encodeIfPresent(deadline, forKey: .deadline)
        try c.encodeIfPresent(rhythm, forKey: .rhythm)
        try c.encodeIfPresent(level, forKey: .level)
        try c.encodeIfPresent(nextStep, forKey: .nextStep)
        try c.encodeIfPresent(nextAt.map { wireDateString($0) }, forKey: .nextAt)
        try c.encodeIfPresent(topic, forKey: .topic)
        try c.encode(cards, forKey: .cards)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(createdAt.map { wireDateString($0) }, forKey: .createdAt)
        try c.encode(userSet, forKey: .userSet)
    }
}

// MARK: WireHealthPairClaimed

public struct WireHealthPairClaimed: Codable, Equatable, Sendable {
    public let device: WireDeviceToken

    public init(device: WireDeviceToken) {
        self.device = device
    }
}

extension WireHealthPairClaimed {
    enum CodingKeys: String, CodingKey { case device }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        device = try c.decode(WireDeviceToken.self, forKey: .device)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(device, forKey: .device)
    }
}

// MARK: WireHealthSource

public struct WireHealthSource: Codable, Equatable, Sendable, Hashable {
    public let source: String
    public var device: String?
    public let lastSyncAt: String
    public var lastSampleAt: String?
    public let samples: Int

    public init(source: String, device: String? = nil, lastSyncAt: String, lastSampleAt: String? = nil, samples: Int) {
        self.source = source
        self.device = device
        self.lastSyncAt = lastSyncAt
        self.lastSampleAt = lastSampleAt
        self.samples = samples
    }
}

extension WireHealthSource {
    enum CodingKeys: String, CodingKey { case source, device, lastSyncAt, lastSampleAt, samples }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        source = try c.decode(String.self, forKey: .source)
        device = try c.decodeIfPresent(String.self, forKey: .device)
        lastSyncAt = try c.decode(String.self, forKey: .lastSyncAt)
        lastSampleAt = try c.decodeIfPresent(String.self, forKey: .lastSampleAt)
        samples = try c.decode(Int.self, forKey: .samples)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(source, forKey: .source)
        try c.encodeIfPresent(device, forKey: .device)
        try c.encode(lastSyncAt, forKey: .lastSyncAt)
        try c.encodeIfPresent(lastSampleAt, forKey: .lastSampleAt)
        try c.encode(samples, forKey: .samples)
    }
}

// MARK: WireHealthStatus

/// GET /v1/health/status：连没连、最近一次同步。
public struct WireHealthStatus: Codable, Equatable, Sendable, Hashable {
    public let connected: Bool
    public let tokens: [WireDeviceToken]
    public let sources: [WireHealthSource]
    public var lastSyncAt: String?
    /// 存着的原始数据，按类型数。
    public let counts: [String: Int]

    public init(connected: Bool, tokens: [WireDeviceToken], sources: [WireHealthSource], lastSyncAt: String? = nil, counts: [String: Int]) {
        self.connected = connected
        self.tokens = tokens
        self.sources = sources
        self.lastSyncAt = lastSyncAt
        self.counts = counts
    }
}

extension WireHealthStatus {
    enum CodingKeys: String, CodingKey { case connected, tokens, sources, lastSyncAt, counts }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        connected = try c.decode(Bool.self, forKey: .connected)
        tokens = try c.decode([WireDeviceToken].self, forKey: .tokens)
        sources = try c.decode([WireHealthSource].self, forKey: .sources)
        lastSyncAt = try c.decodeIfPresent(String.self, forKey: .lastSyncAt)
        counts = try c.decode([String: Int].self, forKey: .counts)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(connected, forKey: .connected)
        try c.encode(tokens, forKey: .tokens)
        try c.encode(sources, forKey: .sources)
        try c.encodeIfPresent(lastSyncAt, forKey: .lastSyncAt)
        try c.encode(counts, forKey: .counts)
    }
}

// MARK: WireHealthTokenCreated

/// POST /v1/health/tokens 的回应：令牌明文（只给这一次）和推数据的地址。
public struct WireHealthTokenCreated: Codable, Equatable, Sendable {
    public let token: String
    public let device: WireDeviceToken
    public let ingestUrl: String

    public init(token: String, device: WireDeviceToken, ingestUrl: String) {
        self.token = token
        self.device = device
        self.ingestUrl = ingestUrl
    }
}

extension WireHealthTokenCreated {
    enum CodingKeys: String, CodingKey { case token, device, ingestUrl }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        token = try c.decode(String.self, forKey: .token)
        device = try c.decode(WireDeviceToken.self, forKey: .device)
        ingestUrl = try c.decode(String.self, forKey: .ingestUrl)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(token, forKey: .token)
        try c.encode(device, forKey: .device)
        try c.encode(ingestUrl, forKey: .ingestUrl)
    }
}

// MARK: WireHost

/// 主持人：Sofy 的朋友。costume 是客户端的造型 id，没有就画通用团子。
public struct WireHost: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let identity: String
    public let costume: String
    /// 十六进制颜色
    public let color: String
    /// Sofy 进这个世界的装扮：原版身体加一件头饰、一件道具，颜色用 color。客户端不认识的件当没有
    public var outfit: WireOutfit?

    public init(id: String, name: String, identity: String, costume: String, color: String, outfit: WireOutfit? = nil) {
        self.id = id
        self.name = name
        self.identity = identity
        self.costume = costume
        self.color = color
        self.outfit = outfit
    }
}

extension WireHost {
    enum CodingKeys: String, CodingKey { case id, name, identity, costume, color, outfit }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        identity = try c.decode(String.self, forKey: .identity)
        costume = try c.decode(String.self, forKey: .costume)
        color = try c.decode(String.self, forKey: .color)
        outfit = try c.decodeIfPresent(WireOutfit.self, forKey: .outfit)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(identity, forKey: .identity)
        try c.encode(costume, forKey: .costume)
        try c.encode(color, forKey: .color)
        try c.encodeIfPresent(outfit, forKey: .outfit)
    }
}

// MARK: WireImage

/// 他发的一张照片：服务端存着，按 id 从 /images/<id> 取。
public struct WireImage: Codable, Equatable, Sendable {
    public let id: String
    public let width: Int
    public let height: Int

    public init(id: String, width: Int, height: Int) {
        self.id = id
        self.width = width
        self.height = height
    }
}

extension WireImage {
    enum CodingKeys: String, CodingKey { case id, width, height }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        width = try c.decode(Int.self, forKey: .width)
        height = try c.decode(Int.self, forKey: .height)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(width, forKey: .width)
        try c.encode(height, forKey: .height)
    }
}

// MARK: WireInterest

/// Sofy 记下的一个兴趣：她照它去找东西放进近期
public struct WireInterest: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: String
    public let title: String
    /// 凭什么觉得他感兴趣
    public var why: String?
    /// said 他说过；seen Sofy 看出来的
    public var origin: String?

    public init(id: String, title: String, why: String? = nil, origin: String? = nil) {
        self.id = id
        self.title = title
        self.why = why
        self.origin = origin
    }
}

extension WireInterest {
    enum CodingKeys: String, CodingKey { case id, title, why, origin }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        why = try c.decodeIfPresent(String.self, forKey: .why)
        origin = try c.decodeIfPresent(String.self, forKey: .origin)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(why, forKey: .why)
        try c.encodeIfPresent(origin, forKey: .origin)
    }
}

// MARK: WireInvite

/// 任意门：Sofy 掏出的一扇门，通往一个故事世界。点"去看看"时客户端发 accept_invite。去过之后这张卡就是那个世界的存档，status 写着停在哪。
public struct WireInvite: Codable, Equatable, Sendable {
    public let inviteId: String
    /// 去哪，比如"长安 · 宰相府的三句话"
    public let title: String
    /// 为什么是现在、为什么是那里
    public let reason: String
    public let host: WireHost
    /// 回到已有世界时才有
    public var worldId: String?
    public let accepted: Bool
    /// 去过之后：停在哪、或者这一段走完了。没去过时没有
    public var status: String?

    public init(inviteId: String, title: String, reason: String, host: WireHost, worldId: String? = nil, accepted: Bool, status: String? = nil) {
        self.inviteId = inviteId
        self.title = title
        self.reason = reason
        self.host = host
        self.worldId = worldId
        self.accepted = accepted
        self.status = status
    }
}

extension WireInvite {
    enum CodingKeys: String, CodingKey { case inviteId, title, reason, host, worldId, accepted, status }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        inviteId = try c.decode(String.self, forKey: .inviteId)
        title = try c.decode(String.self, forKey: .title)
        reason = try c.decode(String.self, forKey: .reason)
        host = try c.decode(WireHost.self, forKey: .host)
        worldId = try c.decodeIfPresent(String.self, forKey: .worldId)
        accepted = try c.decode(Bool.self, forKey: .accepted)
        status = try c.decodeIfPresent(String.self, forKey: .status)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(inviteId, forKey: .inviteId)
        try c.encode(title, forKey: .title)
        try c.encode(reason, forKey: .reason)
        try c.encode(host, forKey: .host)
        try c.encodeIfPresent(worldId, forKey: .worldId)
        try c.encode(accepted, forKey: .accepted)
        try c.encodeIfPresent(status, forKey: .status)
    }
}

// MARK: WireItem

public struct WireItem: Codable, Equatable, Sendable {
    public let id: String
    /// 服务端分配的递增序号，断线重连时按它补发。
    public let seq: Int
    public let at: String
    public let body: WireBody
    /// 收到时的原样 JSON：首页最近一页存在本机（FeedCache），下次冷启动原样解回来，不用给每种条目都写一遍编码。
    public var raw: JSONValue

    public init(id: String, seq: Int, at: String, body: WireBody, raw: JSONValue) {
        self.id = id
        self.seq = seq
        self.at = at
        self.body = body
        self.raw = raw
    }
}

extension WireItem {
    enum CodingKeys: String, CodingKey { case id, seq, at, body }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        seq = try c.decode(Int.self, forKey: .seq)
        at = try c.decode(String.self, forKey: .at)
        body = try c.decode(WireBody.self, forKey: .body)
        raw = try Self.decodeRaw(decoder)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(seq, forKey: .seq)
        try c.encode(at, forKey: .at)
        try c.encode(body, forKey: .body)
        // raw：手写解码，编码时不写
    }
}

// MARK: WireItemView

public struct WireItemView: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let description: String
    public let symbol: String

    public init(id: String, name: String, description: String, symbol: String) {
        self.id = id
        self.name = name
        self.description = description
        self.symbol = symbol
    }
}

extension WireItemView {
    enum CodingKeys: String, CodingKey { case id, name, description, symbol }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        description = try c.decode(String.self, forKey: .description)
        symbol = try c.decode(String.self, forKey: .symbol)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(description, forKey: .description)
        try c.encode(symbol, forKey: .symbol)
    }
}

// MARK: WireJourney

/// 从世界回来后，现实对话里留下的旅程卡片。
public struct WireJourney: Codable, Equatable, Sendable {
    public let worldId: String
    public let worldTitle: String
    public let host: WireHost
    public let episodeIndex: Int
    public let summary: String
    public let ended: Bool
    /// 这一趟待了多少分钟
    public let minutes: Int

    public init(worldId: String, worldTitle: String, host: WireHost, episodeIndex: Int, summary: String, ended: Bool, minutes: Int) {
        self.worldId = worldId
        self.worldTitle = worldTitle
        self.host = host
        self.episodeIndex = episodeIndex
        self.summary = summary
        self.ended = ended
        self.minutes = minutes
    }
}

extension WireJourney {
    enum CodingKeys: String, CodingKey { case worldId, worldTitle, host, episodeIndex, summary, ended, minutes }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        worldId = try c.decode(String.self, forKey: .worldId)
        worldTitle = try c.decode(String.self, forKey: .worldTitle)
        host = try c.decode(WireHost.self, forKey: .host)
        episodeIndex = try c.decode(Int.self, forKey: .episodeIndex)
        summary = try c.decode(String.self, forKey: .summary)
        ended = try c.decode(Bool.self, forKey: .ended)
        minutes = try c.decode(Int.self, forKey: .minutes)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(worldId, forKey: .worldId)
        try c.encode(worldTitle, forKey: .worldTitle)
        try c.encode(host, forKey: .host)
        try c.encode(episodeIndex, forKey: .episodeIndex)
        try c.encode(summary, forKey: .summary)
        try c.encode(ended, forKey: .ended)
        try c.encode(minutes, forKey: .minutes)
    }
}

// MARK: WireLearned

/// 学到的一条。said：他明说的偏好；guessed：Sofy 从他的话里猜的偏好，他确认之前不用；taste：从他对卡片的反应（好看、不要这样、点开、划走）里学的口味。
public struct WireLearned: Codable, Equatable, Sendable, Identifiable {
    /// 偏好是 p 加记忆 id，口味是 t 加模板架 id
    public let id: String
    public let source: WireLearned.Source
    /// 管说话做事，还是管卡片长什么样
    public var scope: WireLearned.Scope = .chat
    public var text: String
    /// 一句话说从哪来，比如「你说好看的一张卡」
    public var detail: String?
    /// 口味的把握，0 到 1，随时间淡掉
    public var strength: Double?
    /// 什么时候记下或最近一次被印证
    public var at: Date?

    public init(id: String, source: WireLearned.Source, scope: WireLearned.Scope = .chat, text: String, detail: String? = nil, strength: Double? = nil, at: Date? = nil) {
        self.id = id
        self.source = source
        self.scope = scope
        self.text = text
        self.detail = detail
        self.strength = strength
        self.at = at
    }
}

extension WireLearned {
    enum CodingKeys: String, CodingKey { case id, source, scope, text, detail, strength, at }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        source = try c.decode(WireLearned.Source.self, forKey: .source)
        scope = c.lenient(WireLearned.Scope.self, forKey: .scope) ?? .chat
        text = try c.decode(String.self, forKey: .text)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        strength = try c.decodeIfPresent(Double.self, forKey: .strength)
        at = c.wireDateIfPresent(forKey: .at)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(source, forKey: .source)
        try c.encode(scope, forKey: .scope)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(detail, forKey: .detail)
        try c.encodeIfPresent(strength, forKey: .strength)
        try c.encodeIfPresent(at.map { wireDateString($0) }, forKey: .at)
    }
}

extension WireLearned {
    /// 管说话做事，还是管卡片长什么样
    public enum Scope: String, Codable, Sendable {
        case chat
        case card
    }

    public enum Source: String, Codable, Sendable {
        case said
        case guessed
        case taste
    }
}

// MARK: WireMemory

public struct WireMemory: Codable, Equatable, Sendable, Identifiable {
    public let id: Int
    public let kind: String
    public var text: String
    public var observedAt: Date?
    public var section: String?
    /// 这一条说的是他身边的哪个人（见 memories 的 people）；说他自己的没有这个字段
    public var personId: Int?

    public init(id: Int, kind: String, text: String, observedAt: Date? = nil, section: String? = nil, personId: Int? = nil) {
        self.id = id
        self.kind = kind
        self.text = text
        self.observedAt = observedAt
        self.section = section
        self.personId = personId
    }
}

extension WireMemory {
    enum CodingKeys: String, CodingKey { case id, kind, text, observedAt, section, personId }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        kind = try c.decode(String.self, forKey: .kind)
        text = try c.decode(String.self, forKey: .text)
        observedAt = c.wireDateIfPresent(forKey: .observedAt)
        section = try c.decodeIfPresent(String.self, forKey: .section)
        personId = try c.decodeIfPresent(Int.self, forKey: .personId)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(kind, forKey: .kind)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(observedAt.map { wireDateString($0) }, forKey: .observedAt)
        try c.encodeIfPresent(section, forKey: .section)
        try c.encodeIfPresent(personId, forKey: .personId)
    }
}

// MARK: WireMemorySection

public struct WireMemorySection: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    /// Sofy 写的一段话，把这一类合起来讲他是什么样的人。还没写好时没有这个字段。
    public var summary: String?

    public init(id: String, summary: String? = nil) {
        self.id = id
        self.summary = summary
    }
}

extension WireMemorySection {
    enum CodingKeys: String, CodingKey { case id, summary }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        summary = try c.decodeIfPresent(String.self, forKey: .summary)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encodeIfPresent(summary, forKey: .summary)
    }
}

// MARK: WireMetric

/// 长期里的一块数。value 都按 unit 存：minutes 是分钟（睡眠、运动），meters 是米，其余照字面。
public struct WireMetric: Codable, Equatable, Sendable, Identifiable, Hashable {
    /// sleep、steps、resting_heart_rate 这类，和 health_daily 的类型一样；他自己报的数是 c_ 开头
    public let id: String
    public let title: String
    /// custom 是他自己报的数，单位写在 unitLabel
    public var unit: WireMetric.Unit = .steps
    /// 最新一天的值
    public var latest: Double?
    /// 最新那天，YYYY-MM-DD，他的本地日期
    public var latestDay: String?
    /// 平常的样子：最新那天之前 30 天的中位数，少于 3 天是 null
    public var usual: Double?
    /// 近 30 天每天的值，按日期先后，没数据的天不给
    public let days: [WireMetric.Day]
    /// 什么时候算不对劲
    public var alert: WireMetric.Alert?
    /// 最新一天（昨天或今天）有没有越过 alert
    public var status: WireMetric.Status = .normal
    /// 睡眠的分期（deep、light、rem、awake 分钟，bedtime、wake ISO 时间）
    public var sleep: Sleep?
    /// 哪一种数据：total 一天累加、今天还在涨；level 一段时间的平均；reading 隔一阵量一次；session 一天一整段、能拆成几部分；activity 做没做、做了多久。App 按它和数据本身挑信息形状。
    public var kind: WireMetric.Kind = .total
    /// 最新那天能拆成的几部分（睡眠分期），值和 latest 同一个单位
    public var parts: [WireMetric.Part] = []
    /// 平均类的数平常的区间：之前每天从低往高数的两成到八成
    public var band: WireMetric.Span?
    /// 平均类的数最新那天的最低和最高
    public var range: WireMetric.Span?
    /// 这件事属于哪一类，和事卡的类型色同一套：作息、运动、生活、学习。App 按它配色、挑贴纸。
    public var toneName: String?
    /// 他自己怎么数它：页、元、杯、分、天。unit 是 custom 时才有
    public var unitLabel: String?
    /// 往哪边好：越多越好、越少越好、没有好坏。决定偏少偏多怎么说、进度往哪长
    public var better: WireMetric.Better = .none
    /// 终点：目标值，按天、周、月算一次，或一次性到 by 那天为止；current 是这一期到现在的值，share 是走到了几成（越少越好的数超过 1 是超了）
    public var target: WireMetric.Target?
    /// 做没做的数：连续做了几天
    public var streak: Int?
    /// 能一眼认出它的黏土物件名（book、cup、wallet……），App 找不到就不放
    public var object: String?
    /// 方块最底下那句大白话，后端按信息写好（离 3 万还差 1.8 万、连续 41 天了）。没有时 App 自己写
    public var line: String?
    /// 模型排的这一块的样子（见 apps/api/src/cards/compose-long.ts）：和近期卡同一套排版描述，App 用 ComposedCard 画；没有就画规则方块。at 是排的时候。
    public var composeData: Data?
    /// 他对这一块的样子提的要求（在对话里说的，比如「步数做详细点，看几点走得多」），排的时候照着来。
    public var request: String?

    public init(id: String, title: String, unit: WireMetric.Unit = .steps, latest: Double? = nil, latestDay: String? = nil, usual: Double? = nil, days: [WireMetric.Day], alert: WireMetric.Alert? = nil, status: WireMetric.Status = .normal, sleep: Sleep? = nil, kind: WireMetric.Kind = .total, parts: [WireMetric.Part] = [], band: WireMetric.Span? = nil, range: WireMetric.Span? = nil, toneName: String? = nil, unitLabel: String? = nil, better: WireMetric.Better = .none, target: WireMetric.Target? = nil, streak: Int? = nil, object: String? = nil, line: String? = nil, composeData: Data? = nil, request: String? = nil) {
        self.id = id
        self.title = title
        self.unit = unit
        self.latest = latest
        self.latestDay = latestDay
        self.usual = usual
        self.days = days
        self.alert = alert
        self.status = status
        self.sleep = sleep
        self.kind = kind
        self.parts = parts
        self.band = band
        self.range = range
        self.toneName = toneName
        self.unitLabel = unitLabel
        self.better = better
        self.target = target
        self.streak = streak
        self.object = object
        self.line = line
        self.composeData = composeData
        self.request = request
    }
}

extension WireMetric {
    enum CodingKeys: String, CodingKey { case id, title, unit, latest, latestDay, usual, days, alert, status, sleep = "detail", kind, parts, band, range, toneName = "tone", unitLabel, better, target, streak, object, line, composeData = "compose", request }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        unit = c.lenient(WireMetric.Unit.self, forKey: .unit) ?? .steps
        latest = try c.decodeIfPresent(Double.self, forKey: .latest)
        latestDay = try c.decodeIfPresent(String.self, forKey: .latestDay)
        usual = try c.decodeIfPresent(Double.self, forKey: .usual)
        days = try c.decode([WireMetric.Day].self, forKey: .days)
        alert = try c.decodeIfPresent(WireMetric.Alert.self, forKey: .alert)
        status = c.lenient(WireMetric.Status.self, forKey: .status) ?? .normal
        sleep = try Self.decodeSleep(decoder)
        kind = c.lenient(WireMetric.Kind.self, forKey: .kind) ?? .total
        parts = c.lenient([WireMetric.Part].self, forKey: .parts) ?? []
        band = c.lenient(WireMetric.Span.self, forKey: .band)
        range = c.lenient(WireMetric.Span.self, forKey: .range)
        toneName = c.lenient(String.self, forKey: .toneName)
        unitLabel = c.lenient(String.self, forKey: .unitLabel)
        better = c.lenient(WireMetric.Better.self, forKey: .better) ?? .none
        target = c.lenient(WireMetric.Target.self, forKey: .target)
        streak = c.lenient(Int.self, forKey: .streak)
        object = c.lenient(String.self, forKey: .object)
        line = c.lenient(String.self, forKey: .line)
        composeData = try Self.decodeComposeData(decoder)
        request = c.lenient(String.self, forKey: .request)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encode(unit, forKey: .unit)
        try c.encodeIfPresent(latest, forKey: .latest)
        try c.encodeIfPresent(latestDay, forKey: .latestDay)
        try c.encodeIfPresent(usual, forKey: .usual)
        try c.encode(days, forKey: .days)
        try c.encodeIfPresent(alert, forKey: .alert)
        try c.encode(status, forKey: .status)
        // sleep：手写解码，编码时不写
        try c.encode(kind, forKey: .kind)
        try c.encode(parts, forKey: .parts)
        try c.encodeIfPresent(band, forKey: .band)
        try c.encodeIfPresent(range, forKey: .range)
        try c.encodeIfPresent(toneName, forKey: .toneName)
        try c.encodeIfPresent(unitLabel, forKey: .unitLabel)
        try c.encode(better, forKey: .better)
        try c.encodeIfPresent(target, forKey: .target)
        try c.encodeIfPresent(streak, forKey: .streak)
        try c.encodeIfPresent(object, forKey: .object)
        try c.encodeIfPresent(line, forKey: .line)
        // composeData：手写解码，编码时不写
        try c.encodeIfPresent(request, forKey: .request)
    }
}

extension WireMetric {
    /// 什么时候算不对劲
    public struct Alert: Codable, Equatable, Sendable, Hashable {
        public var below: Double?
        public var above: Double?

        public init(below: Double? = nil, above: Double? = nil) {
            self.below = below
            self.above = above
        }
    }

    /// 往哪边好：越多越好、越少越好、没有好坏。决定偏少偏多怎么说、进度往哪长
    public enum Better: String, Codable, Sendable, Hashable {
        case up
        case down
        case none
    }

    public struct Day: Codable, Equatable, Sendable, Hashable {
        public let day: String
        public let value: Double

        public init(day: String, value: Double) {
            self.day = day
            self.value = value
        }
    }

    /// 哪一种数据：total 一天累加、今天还在涨；level 一段时间的平均；reading 隔一阵量一次；session 一天一整段、能拆成几部分；activity 做没做、做了多久。App 按它和数据本身挑信息形状。
    public enum Kind: String, Codable, Sendable, Hashable {
        case total
        case level
        case reading
        case session
        case activity
    }

    public struct Part: Codable, Equatable, Sendable, Hashable {
        public let label: String
        public let value: Double

        public init(label: String, value: Double) {
            self.label = label
            self.value = value
        }
    }

    /// 平均类的数平常的区间：之前每天从低往高数的两成到八成
    public struct Span: Codable, Equatable, Sendable, Hashable {
        public let low: Double
        public let high: Double

        public init(low: Double, high: Double) {
            self.low = low
            self.high = high
        }
    }

    /// 最新一天（昨天或今天）有没有越过 alert
    public enum Status: String, Codable, Sendable, Hashable {
        case normal
        case low
        case high
    }

    /// 终点：目标值，按天、周、月算一次，或一次性到 by 那天为止；current 是这一期到现在的值，share 是走到了几成（越少越好的数超过 1 是超了）
    public struct Target: Codable, Equatable, Sendable, Hashable {
        public let value: Double
        public let per: WireMetric.Target.Period
        public var by: String?
        public let current: Double
        public let share: Double

        public init(value: Double, per: WireMetric.Target.Period, by: String? = nil, current: Double, share: Double) {
            self.value = value
            self.per = per
            self.by = by
            self.current = current
            self.share = share
        }
    }

    /// custom 是他自己报的数，单位写在 unitLabel
    public enum Unit: String, Codable, Sendable, Hashable {
        case minutes
        case steps
        case bpm
        case kcal
        case meters
        case floors
        case ms
        case percent
        case kg
        case custom
    }
}

extension WireMetric.Alert {
    enum CodingKeys: String, CodingKey { case below, above }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        below = try c.decodeIfPresent(Double.self, forKey: .below)
        above = try c.decodeIfPresent(Double.self, forKey: .above)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(below, forKey: .below)
        try c.encodeIfPresent(above, forKey: .above)
    }
}

extension WireMetric.Day {
    enum CodingKeys: String, CodingKey { case day, value }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        day = try c.decode(String.self, forKey: .day)
        value = try c.decode(Double.self, forKey: .value)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(day, forKey: .day)
        try c.encode(value, forKey: .value)
    }
}

extension WireMetric.Part {
    enum CodingKeys: String, CodingKey { case label, value }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = try c.decode(String.self, forKey: .label)
        value = try c.decode(Double.self, forKey: .value)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(label, forKey: .label)
        try c.encode(value, forKey: .value)
    }
}

extension WireMetric.Span {
    enum CodingKeys: String, CodingKey { case low, high }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        low = try c.decode(Double.self, forKey: .low)
        high = try c.decode(Double.self, forKey: .high)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(low, forKey: .low)
        try c.encode(high, forKey: .high)
    }
}

extension WireMetric.Target {
    enum CodingKeys: String, CodingKey { case value, per, by, current, share }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        value = try c.decode(Double.self, forKey: .value)
        per = try c.decode(WireMetric.Target.Period.self, forKey: .per)
        by = try c.decodeIfPresent(String.self, forKey: .by)
        current = try c.decode(Double.self, forKey: .current)
        share = try c.decode(Double.self, forKey: .share)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(value, forKey: .value)
        try c.encode(per, forKey: .per)
        try c.encodeIfPresent(by, forKey: .by)
        try c.encode(current, forKey: .current)
        try c.encode(share, forKey: .share)
    }
}

extension WireMetric.Target {
    public enum Period: String, Codable, Sendable, Hashable {
        case day
        case week
        case month
        case once
    }
}

// MARK: WireNotes

/// 道具·整理信息：把一堆零散的信息理成几条要点。
public struct WireNotes: Codable, Equatable, Sendable {
    public let title: String
    /// 一句话结论，可选
    public var summary: String?
    public let points: [WireNotes.Point]
    public var sticker: WireSticker?

    public init(title: String, summary: String? = nil, points: [WireNotes.Point], sticker: WireSticker? = nil) {
        self.title = title
        self.summary = summary
        self.points = points
        self.sticker = sticker
    }
}

extension WireNotes {
    enum CodingKeys: String, CodingKey { case title, summary, points, sticker }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decode(String.self, forKey: .title)
        summary = try c.decodeIfPresent(String.self, forKey: .summary)
        points = try c.decode([WireNotes.Point].self, forKey: .points)
        sticker = try c.decodeIfPresent(WireSticker.self, forKey: .sticker)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(summary, forKey: .summary)
        try c.encode(points, forKey: .points)
        try c.encodeIfPresent(sticker, forKey: .sticker)
    }
}

extension WireNotes {
    public struct Point: Codable, Equatable, Sendable {
        /// 名目，比如"地址""预算"，可选
        public var label: String?
        public let text: String

        public init(label: String? = nil, text: String) {
            self.label = label
            self.text = text
        }
    }
}

extension WireNotes.Point {
    enum CodingKeys: String, CodingKey { case label, text }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = try c.decodeIfPresent(String.self, forKey: .label)
        text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(label, forKey: .label)
        try c.encode(text, forKey: .text)
    }
}

// MARK: WireOutfit

/// Sofy 进这个世界的装扮：原版身体加一件头饰、一件道具，颜色用 color。客户端不认识的件当没有
public struct WireOutfit: Codable, Equatable, Sendable {
    public var hat: String?
    public var prop: String?

    public init(hat: String? = nil, prop: String? = nil) {
        self.hat = hat
        self.prop = prop
    }
}

extension WireOutfit {
    enum CodingKeys: String, CodingKey { case hat, prop }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        hat = try c.decodeIfPresent(String.self, forKey: .hat)
        prop = try c.decodeIfPresent(String.self, forKey: .prop)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(hat, forKey: .hat)
        try c.encodeIfPresent(prop, forKey: .prop)
    }
}

// MARK: WirePage

/// Sofy 排的一张卡（卡片 1.6）：模型按模板库写的版面，App 的卡片容器用同一个引擎清洗、绘制。先出文字回复，卡随后补上：先是 making，排好了换成 ready。
public struct WirePage: Codable, Equatable, Sendable {
    /// 这张卡排的是什么事，一两句
    public let ask: String
    /// making：还在排，App 画一块占位；ready：spec 有了
    public let status: WirePage.Status
    /// 模型交回来的版面写法（模板 id、空位、改写区、从零的 HTML、可玩），原样交给卡片容器里的引擎
    public var spec: JSONValue?
    /// 卡上讲到的真东西取回来的图，引擎按 key（find|q）认；网页的（page、video）另带可选的 icon：方的站点图标，行里用它，封面用 src
    public var assets: JSONValue?
    /// 用了他模板架上的模板时，那个模板的骨架
    public var mine: JSONValue?
    /// 类型色：study move rest life done
    public var kind: String?

    public init(ask: String, status: WirePage.Status, spec: JSONValue? = nil, assets: JSONValue? = nil, mine: JSONValue? = nil, kind: String? = nil) {
        self.ask = ask
        self.status = status
        self.spec = spec
        self.assets = assets
        self.mine = mine
        self.kind = kind
    }
}

extension WirePage {
    enum CodingKeys: String, CodingKey { case ask, status, spec, assets, mine, kind }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ask = try c.decode(String.self, forKey: .ask)
        status = try c.decode(WirePage.Status.self, forKey: .status)
        spec = try c.decodeIfPresent(JSONValue.self, forKey: .spec)
        assets = try c.decodeIfPresent(JSONValue.self, forKey: .assets)
        mine = try c.decodeIfPresent(JSONValue.self, forKey: .mine)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(ask, forKey: .ask)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(spec, forKey: .spec)
        try c.encodeIfPresent(assets, forKey: .assets)
        try c.encodeIfPresent(mine, forKey: .mine)
        try c.encodeIfPresent(kind, forKey: .kind)
    }
}

extension WirePage {
    /// making：还在排，App 画一块占位；ready：spec 有了
    public enum Status: String, Codable, Sendable {
        case making
        case ready
    }
}

// MARK: WirePerson

public struct WirePerson: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: Int
    public let name: String
    /// 别的叫法，比如「女儿」「闺女」
    public var aliases: [String]?
    /// 和他的关系，比如 女儿、妈妈、同事
    public var relation: String?
    /// Sofy 把这个人归在哪一类，比如 家人、同事、学生；主控台按它给人分组
    public var circle: String?

    public init(id: Int, name: String, aliases: [String]? = nil, relation: String? = nil, circle: String? = nil) {
        self.id = id
        self.name = name
        self.aliases = aliases
        self.relation = relation
        self.circle = circle
    }
}

extension WirePerson {
    enum CodingKeys: String, CodingKey { case id, name, aliases, relation, circle }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        aliases = try c.decodeIfPresent([String].self, forKey: .aliases)
        relation = try c.decodeIfPresent(String.self, forKey: .relation)
        circle = try c.decodeIfPresent(String.self, forKey: .circle)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encodeIfPresent(aliases, forKey: .aliases)
        try c.encodeIfPresent(relation, forKey: .relation)
        try c.encodeIfPresent(circle, forKey: .circle)
    }
}

// MARK: WirePlace

/// 手机报的大致位置：只到城市。location.here 做成时 detail 也是这个形状的 JSON
public struct WirePlace: Codable, Equatable, Sendable {
    /// 纬度，截到 0.1 度（约 10 公里）
    public let lat: Double
    /// 经度，截到 0.1 度
    public let lon: Double
    /// 城市名，手机上反查的，用手机的语言
    public var city: String?
    /// 省、州、都道府县
    public var region: String?
    /// 国家或地区代码，比如 JP、US
    public var country: String?
    /// 定位的时间（ISO 8601）
    public let at: String

    public init(lat: Double, lon: Double, city: String? = nil, region: String? = nil, country: String? = nil, at: String) {
        self.lat = lat
        self.lon = lon
        self.city = city
        self.region = region
        self.country = country
        self.at = at
    }
}

extension WirePlace {
    enum CodingKeys: String, CodingKey { case lat, lon, city, region, country, at }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        lat = try c.decode(Double.self, forKey: .lat)
        lon = try c.decode(Double.self, forKey: .lon)
        city = try c.decodeIfPresent(String.self, forKey: .city)
        region = try c.decodeIfPresent(String.self, forKey: .region)
        country = try c.decodeIfPresent(String.self, forKey: .country)
        at = try c.decode(String.self, forKey: .at)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(lat, forKey: .lat)
        try c.encode(lon, forKey: .lon)
        try c.encodeIfPresent(city, forKey: .city)
        try c.encodeIfPresent(region, forKey: .region)
        try c.encodeIfPresent(country, forKey: .country)
        try c.encode(at, forKey: .at)
    }
}

// MARK: WirePlan

/// 道具·做计划：把一件事拆成几步，每步可以带时间。
public struct WirePlan: Codable, Equatable, Sendable {
    /// 计划叫什么，比如"二面前这一周"
    public let title: String
    /// 一句话说清要达成什么
    public var goal: String?
    public let steps: [WirePlan.Step]
    public var sticker: WireSticker?

    public init(title: String, goal: String? = nil, steps: [WirePlan.Step], sticker: WireSticker? = nil) {
        self.title = title
        self.goal = goal
        self.steps = steps
        self.sticker = sticker
    }
}

extension WirePlan {
    enum CodingKeys: String, CodingKey { case title, goal, steps, sticker }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try c.decode(String.self, forKey: .title)
        goal = try c.decodeIfPresent(String.self, forKey: .goal)
        steps = try c.decode([WirePlan.Step].self, forKey: .steps)
        sticker = try c.decodeIfPresent(WireSticker.self, forKey: .sticker)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encodeIfPresent(goal, forKey: .goal)
        try c.encode(steps, forKey: .steps)
        try c.encodeIfPresent(sticker, forKey: .sticker)
    }
}

extension WirePlan {
    public struct Step: Codable, Equatable, Sendable {
        public let text: String
        /// 给人看的时间，比如"周五晚上"，可选
        public var when: String?

        public init(text: String, when: String? = nil) {
            self.text = text
            self.when = when
        }
    }
}

extension WirePlan.Step {
    enum CodingKeys: String, CodingKey { case text, when }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        text = try c.decode(String.self, forKey: .text)
        when = try c.decodeIfPresent(String.self, forKey: .when)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(when, forKey: .when)
    }
}

// MARK: WireProfile

/// 他的名字、头像和给 Sofy 起的名字。连上时发一次，哪台设备改了再发给每一台。没设过的不带。
public struct WireProfile: Codable, Equatable, Sendable {
    public var name: String?
    /// 没起过就不带，显示 Sofy
    public var sofyName: String?
    /// 没挑过就不带，显示素净的人形
    public var avatar: WireProfile.Avatar?

    public init(name: String? = nil, sofyName: String? = nil, avatar: WireProfile.Avatar? = nil) {
        self.name = name
        self.sofyName = sofyName
        self.avatar = avatar
    }
}

extension WireProfile {
    enum CodingKeys: String, CodingKey { case name, sofyName, avatar }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decodeIfPresent(String.self, forKey: .name)
        sofyName = try c.decodeIfPresent(String.self, forKey: .sofyName)
        avatar = try c.decodeIfPresent(WireProfile.Avatar.self, forKey: .avatar)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(name, forKey: .name)
        try c.encodeIfPresent(sofyName, forKey: .sofyName)
        try c.encodeIfPresent(avatar, forKey: .avatar)
    }
}

extension WireProfile {
    /// 没挑过就不带，显示素净的人形
    public struct Avatar: Codable, Equatable, Sendable {
        /// 默认头像，person-3、animal-5 这样
        public var preset: String?
        /// 照片的 id，用 GET /images/<id> 取（要登录）。换一张照片 id 就变，可以按 id 缓存
        public var photo: String?

        public init(preset: String? = nil, photo: String? = nil) {
            self.preset = preset
            self.photo = photo
        }
    }
}

extension WireProfile.Avatar {
    enum CodingKeys: String, CodingKey { case preset, photo }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        preset = try c.decodeIfPresent(String.self, forKey: .preset)
        photo = try c.decodeIfPresent(String.self, forKey: .photo)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(preset, forKey: .preset)
        try c.encodeIfPresent(photo, forKey: .photo)
    }
}

// MARK: WireRelationship

public struct WireRelationship: Codable, Equatable, Sendable {
    public let name: String
    public let value: Int
    public var note: String?

    public init(name: String, value: Int, note: String? = nil) {
        self.name = name
        self.value = value
        self.note = note
    }
}

extension WireRelationship {
    enum CodingKeys: String, CodingKey { case name, value, note }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        value = try c.decode(Int.self, forKey: .value)
        note = try c.decodeIfPresent(String.self, forKey: .note)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(value, forKey: .value)
        try c.encodeIfPresent(note, forKey: .note)
    }
}

// MARK: WireReminder

public struct WireReminder: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    /// 到点的绝对时间
    public let at: Date
    public let text: String
    /// 重复的提醒（到点说一句的技能）：多久一次，不带钟点，比如「每个工作日」「每周一、三」
    public var repeats: String?

    public init(id: String, at: Date, text: String, repeats: String? = nil) {
        self.id = id
        self.at = at
        self.text = text
        self.repeats = repeats
    }
}

extension WireReminder {
    enum CodingKeys: String, CodingKey { case id, at, text, repeats = "repeat" }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        at = try c.wireDate(forKey: .at)
        text = try c.decode(String.self, forKey: .text)
        repeats = try c.decodeIfPresent(String.self, forKey: .repeats)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(wireDateString(at), forKey: .at)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(repeats, forKey: .repeats)
    }
}

// MARK: WireSkill

/// 他的一个技能：一件事的固定做法，可以带一个小账本、可以到点自己跑（Sofy 给他拼的专属技能）。
public struct WireSkill: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: String
    /// 叫什么，比如「周报」
    public var name: String
    /// 什么时候用
    public var when: String
    /// 怎么做
    public var steps: String
    public var enabled: Bool
    /// 到点自己跑的时间，给人看的一句，比如「每个工作日 09:00」；没有就是不自己跑
    public var schedule: String?
    /// 到点原样发给他的那句话（只是提醒一句的技能）
    public var say: String?
    /// 下一次自己跑的时间
    public var nextAt: String?
    /// 上一次自己跑的结果
    public var lastRun: WireSkill.Run?
    /// 账本，新的在前，最多 30 笔
    public var notes: [WireSkill.Note]?

    public init(id: String, name: String, when: String, steps: String, enabled: Bool, schedule: String? = nil, say: String? = nil, nextAt: String? = nil, lastRun: WireSkill.Run? = nil, notes: [WireSkill.Note]? = nil) {
        self.id = id
        self.name = name
        self.when = when
        self.steps = steps
        self.enabled = enabled
        self.schedule = schedule
        self.say = say
        self.nextAt = nextAt
        self.lastRun = lastRun
        self.notes = notes
    }
}

extension WireSkill {
    enum CodingKeys: String, CodingKey { case id, name, when, steps, enabled, schedule, say, nextAt, lastRun, notes }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        when = try c.decode(String.self, forKey: .when)
        steps = try c.decode(String.self, forKey: .steps)
        enabled = try c.decode(Bool.self, forKey: .enabled)
        schedule = try c.decodeIfPresent(String.self, forKey: .schedule)
        say = try c.decodeIfPresent(String.self, forKey: .say)
        nextAt = try c.decodeIfPresent(String.self, forKey: .nextAt)
        lastRun = try c.decodeIfPresent(WireSkill.Run.self, forKey: .lastRun)
        notes = try c.decodeIfPresent([WireSkill.Note].self, forKey: .notes)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(when, forKey: .when)
        try c.encode(steps, forKey: .steps)
        try c.encode(enabled, forKey: .enabled)
        try c.encodeIfPresent(schedule, forKey: .schedule)
        try c.encodeIfPresent(say, forKey: .say)
        try c.encodeIfPresent(nextAt, forKey: .nextAt)
        try c.encodeIfPresent(lastRun, forKey: .lastRun)
        try c.encodeIfPresent(notes, forKey: .notes)
    }
}

extension WireSkill {
    public struct Note: Codable, Equatable, Sendable, Identifiable, Hashable {
        public let id: Int
        public let at: String
        public let text: String

        public init(id: Int, at: String, text: String) {
            self.id = id
            self.at = at
            self.text = text
        }
    }

    /// 上一次自己跑的结果
    public struct Run: Codable, Equatable, Sendable, Hashable {
        public let at: String
        /// said 说了话，quiet 办了但没打扰他，failed 没办成，skipped 没去办
        public let outcome: String
        public let summary: String

        public init(at: String, outcome: String, summary: String) {
            self.at = at
            self.outcome = outcome
            self.summary = summary
        }
    }
}

extension WireSkill.Note {
    enum CodingKeys: String, CodingKey { case id, at, text }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int.self, forKey: .id)
        at = try c.decode(String.self, forKey: .at)
        text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(at, forKey: .at)
        try c.encode(text, forKey: .text)
    }
}

extension WireSkill.Run {
    enum CodingKeys: String, CodingKey { case at, outcome, summary }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        at = try c.decode(String.self, forKey: .at)
        outcome = try c.decode(String.self, forKey: .outcome)
        summary = try c.decode(String.self, forKey: .summary)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(at, forKey: .at)
        try c.encode(outcome, forKey: .outcome)
        try c.encode(summary, forKey: .summary)
    }
}

// MARK: WireSkillStarter

/// 一个技能模板摆在工具页上的样子（后端 skill-templates.ts）
public struct WireSkillStarter: Codable, Equatable, Sendable, Identifiable, Hashable {
    public let id: String
    /// 一句大白话，比如「到点提醒一件事」
    public let title: String
    /// 一行灰字
    public let detail: String
    /// 点了写进输入框的开头
    public let prompt: String
    /// 黏土物件名
    public let object: String

    public init(id: String, title: String, detail: String, prompt: String, object: String) {
        self.id = id
        self.title = title
        self.detail = detail
        self.prompt = prompt
        self.object = object
    }
}

extension WireSkillStarter {
    enum CodingKeys: String, CodingKey { case id, title, detail, prompt, object }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        detail = try c.decode(String.self, forKey: .detail)
        prompt = try c.decode(String.self, forKey: .prompt)
        object = try c.decode(String.self, forKey: .object)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encode(detail, forKey: .detail)
        try c.encode(prompt, forKey: .prompt)
        try c.encode(object, forKey: .object)
    }
}

// MARK: WireSticker

/// 卡片右上角的贴纸：那件事本身的样子，只留大形状。每张卡最多一张。
public enum WireSticker: Codable, Equatable, Sendable {
    /// 一页撕下来的日历
    case calendar(date: String)
    /// 黄色便利贴
    case note(text: String)
    /// 吊牌
    case ticket(code: String)
    /// 一只钟
    case clock(time: String)
    /// 一页文件
    case doc(title: String)
    /// 勾选清单
    case checklist(done: Int, total: Int)
    /// 拍立得
    case photo(symbol: String)
    /// 圆徽章
    case badge(symbol: String, tone: String)
    /// 朱红印章
    case stamp(text: String)

    enum CodingKeys: String, CodingKey { case kind, date, text, code, time, title, done, total, symbol, tone }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .kind) {
        case "calendar": self = .calendar(date: try c.decode(String.self, forKey: .date))
        case "note": self = .note(text: try c.decode(String.self, forKey: .text))
        case "ticket": self = .ticket(code: try c.decode(String.self, forKey: .code))
        case "clock": self = .clock(time: try c.decode(String.self, forKey: .time))
        case "doc": self = .doc(title: try c.decode(String.self, forKey: .title))
        case "checklist": self = .checklist(done: try c.decode(Int.self, forKey: .done), total: try c.decode(Int.self, forKey: .total))
        case "photo": self = .photo(symbol: try c.decode(String.self, forKey: .symbol))
        case "badge": self = .badge(symbol: try c.decode(String.self, forKey: .symbol), tone: try c.decode(String.self, forKey: .tone))
        case "stamp": self = .stamp(text: try c.decode(String.self, forKey: .text))
        case let other: throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "不认识的 kind \(other)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .calendar(let date):
            try c.encode("calendar", forKey: .kind)
            try c.encode(date, forKey: .date)
        case .note(let text):
            try c.encode("note", forKey: .kind)
            try c.encode(text, forKey: .text)
        case .ticket(let code):
            try c.encode("ticket", forKey: .kind)
            try c.encode(code, forKey: .code)
        case .clock(let time):
            try c.encode("clock", forKey: .kind)
            try c.encode(time, forKey: .time)
        case .doc(let title):
            try c.encode("doc", forKey: .kind)
            try c.encode(title, forKey: .title)
        case .checklist(let done, let total):
            try c.encode("checklist", forKey: .kind)
            try c.encode(done, forKey: .done)
            try c.encode(total, forKey: .total)
        case .photo(let symbol):
            try c.encode("photo", forKey: .kind)
            try c.encode(symbol, forKey: .symbol)
        case .badge(let symbol, let tone):
            try c.encode("badge", forKey: .kind)
            try c.encode(symbol, forKey: .symbol)
            try c.encode(tone, forKey: .tone)
        case .stamp(let text):
            try c.encode("stamp", forKey: .kind)
            try c.encode(text, forKey: .text)
        }
    }
}

// MARK: WireTracked

/// 他在长期里看的数：一个数一块方块。改了要看什么（track_metric）、手表推了新数据都会再发一次。
public struct WireTracked: Codable, Equatable, Sendable {
    /// 连着手表或手机的健康数据
    public let connected: Bool
    /// 最近一次同步，ISO 时间
    public var lastSyncAt: Date?
    public let metrics: [WireMetric]

    public init(connected: Bool, lastSyncAt: Date? = nil, metrics: [WireMetric]) {
        self.connected = connected
        self.lastSyncAt = lastSyncAt
        self.metrics = metrics
    }
}

extension WireTracked {
    enum CodingKeys: String, CodingKey { case connected, lastSyncAt, metrics }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        connected = try c.decode(Bool.self, forKey: .connected)
        lastSyncAt = c.wireDateIfPresent(forKey: .lastSyncAt)
        metrics = try c.decode([WireMetric].self, forKey: .metrics)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(connected, forKey: .connected)
        try c.encodeIfPresent(lastSyncAt.map { wireDateString($0) }, forKey: .lastSyncAt)
        try c.encode(metrics, forKey: .metrics)
    }
}

// MARK: WireWorld

/// 一个世界此刻的样子，进世界和状态变化时下发。
public struct WireWorld: Codable, Equatable, Sendable {
    public let id: String
    public let status: String
    public let title: String
    public let genreId: String
    public let genreName: String
    public let host: WireHost
    public let scene: String
    public let time: String
    public var character: WireCharacter?

    public init(id: String, status: String, title: String, genreId: String, genreName: String, host: WireHost, scene: String, time: String, character: WireCharacter? = nil) {
        self.id = id
        self.status = status
        self.title = title
        self.genreId = genreId
        self.genreName = genreName
        self.host = host
        self.scene = scene
        self.time = time
        self.character = character
    }
}

extension WireWorld {
    enum CodingKeys: String, CodingKey { case id, status, title, genreId, genreName, host, scene, time, character }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        status = try c.decode(String.self, forKey: .status)
        title = try c.decode(String.self, forKey: .title)
        genreId = try c.decode(String.self, forKey: .genreId)
        genreName = try c.decode(String.self, forKey: .genreName)
        host = try c.decode(WireHost.self, forKey: .host)
        scene = try c.decode(String.self, forKey: .scene)
        time = try c.decode(String.self, forKey: .time)
        character = try c.decodeIfPresent(WireCharacter.self, forKey: .character)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(status, forKey: .status)
        try c.encode(title, forKey: .title)
        try c.encode(genreId, forKey: .genreId)
        try c.encode(genreName, forKey: .genreName)
        try c.encode(host, forKey: .host)
        try c.encode(scene, forKey: .scene)
        try c.encode(time, forKey: .time)
        try c.encodeIfPresent(character, forKey: .character)
    }
}

// MARK: WireWorldSummary

/// 世界页"继续"里的一项。
public struct WireWorldSummary: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let genreName: String
    public let host: WireHost
    public var characterName: String?
    public let scene: String
    public let episodeIndex: Int
    public let phase: String

    public init(id: String, title: String, genreName: String, host: WireHost, characterName: String? = nil, scene: String, episodeIndex: Int, phase: String) {
        self.id = id
        self.title = title
        self.genreName = genreName
        self.host = host
        self.characterName = characterName
        self.scene = scene
        self.episodeIndex = episodeIndex
        self.phase = phase
    }
}

extension WireWorldSummary {
    enum CodingKeys: String, CodingKey { case id, title, genreName, host, characterName, scene, episodeIndex, phase }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        genreName = try c.decode(String.self, forKey: .genreName)
        host = try c.decode(WireHost.self, forKey: .host)
        characterName = try c.decodeIfPresent(String.self, forKey: .characterName)
        scene = try c.decode(String.self, forKey: .scene)
        episodeIndex = try c.decode(Int.self, forKey: .episodeIndex)
        phase = try c.decode(String.self, forKey: .phase)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(title, forKey: .title)
        try c.encode(genreName, forKey: .genreName)
        try c.encode(host, forKey: .host)
        try c.encodeIfPresent(characterName, forKey: .characterName)
        try c.encode(scene, forKey: .scene)
        try c.encode(episodeIndex, forKey: .episodeIndex)
        try c.encode(phase, forKey: .phase)
    }
}

// MARK: WorldServerMessage

/// WorldAgent 发给客户端的消息。
public enum WorldServerMessage: Codable, Equatable, Sendable {
    case sync(items: [WireItem], world: WireWorld)
    /// 新的一条。正在生成的回复先以空内容出现，随后用 delta 补字，done 收尾。
    case item(WireItem)
    /// 正在生成的那条追加的文字，接在最后一段后面。
    case delta(itemId: String, text: String)
    /// 生成结束，带上这一条的最终内容，客户端以它为准。
    case done(WireItem)
    /// 撤掉一条，并结束这一轮回复。用于 Sofy 只做了事、没说话时留下的空气泡。
    case remove(itemId: String)
    /// 出错了。带 itemId 时表示那条正在生成的回复作废，客户端把它移除。
    case error(code: String, message: String, itemId: String?)
    case world(WireWorld)
    /// 顶部胶囊展开一条动态，seconds 后收回。
    case activity(kind: String, symbol: String, text: String, seconds: Double)
    /// 新版后端多了 App 还不认识的 type：认出来的名字，交给调用的一方跳过。
    case unknown(String)

    enum CodingKeys: String, CodingKey { case type, items, world, item, itemId, text, code, message, kind, symbol, seconds }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "sync": self = .sync(items: try c.decode([Lenient<WireItem>].self, forKey: .items).compactMap(\.value), world: try c.decode(WireWorld.self, forKey: .world))
        case "item": self = .item(try c.decode(WireItem.self, forKey: .item))
        case "delta": self = .delta(itemId: try c.decode(String.self, forKey: .itemId), text: try c.decode(String.self, forKey: .text))
        case "done": self = .done(try c.decode(WireItem.self, forKey: .item))
        case "remove": self = .remove(itemId: try c.decode(String.self, forKey: .itemId))
        case "error": self = .error(code: try c.decode(String.self, forKey: .code), message: try c.decode(String.self, forKey: .message), itemId: try c.decodeIfPresent(String.self, forKey: .itemId))
        case "world": self = .world(try c.decode(WireWorld.self, forKey: .world))
        case "activity": self = .activity(kind: try c.decode(String.self, forKey: .kind), symbol: try c.decode(String.self, forKey: .symbol), text: try c.decode(String.self, forKey: .text), seconds: try c.decode(Double.self, forKey: .seconds))
        case let other: self = .unknown(other)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .sync(let items, let world):
            try c.encode("sync", forKey: .type)
            try c.encode(items, forKey: .items)
            try c.encode(world, forKey: .world)
        case .item(let item):
            try c.encode("item", forKey: .type)
            try c.encode(item, forKey: .item)
        case .delta(let itemId, let text):
            try c.encode("delta", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
            try c.encode(text, forKey: .text)
        case .done(let item):
            try c.encode("done", forKey: .type)
            try c.encode(item, forKey: .item)
        case .remove(let itemId):
            try c.encode("remove", forKey: .type)
            try c.encode(itemId, forKey: .itemId)
        case .error(let code, let message, let itemId):
            try c.encode("error", forKey: .type)
            try c.encode(code, forKey: .code)
            try c.encode(message, forKey: .message)
            try c.encodeIfPresent(itemId, forKey: .itemId)
        case .world(let world):
            try c.encode("world", forKey: .type)
            try c.encode(world, forKey: .world)
        case .activity(let kind, let symbol, let text, let seconds):
            try c.encode("activity", forKey: .type)
            try c.encode(kind, forKey: .kind)
            try c.encode(symbol, forKey: .symbol)
            try c.encode(text, forKey: .text)
            try c.encode(seconds, forKey: .seconds)
        case .unknown(let other):
            try c.encode(other, forKey: .type)
        }
    }
}
